-- ==============================================================================
-- Migration 0008: Supabase Cron & Edge Function Cloud Execution Security Layer
-- Prompt 09/10 — Depends on 0001–0007
--
-- Security & Architecture Guarantees:
--   - Enables Supabase pg_cron (pg_catalog) and pg_net (extensions) without touching
--     existing migrations 0001–0007 or the protected n8n schema/role.
--   - Creates a dedicated non-BYPASSRLS worker role (`scheduler_executor`, initially NOLOGIN)
--     with zero direct table privileges on public, auth, vault, or internal tables.
--   - Isolates all scheduler RPCs, settings, and cron logs inside private non-exposed
--     schema `scheduler_internal` (`REVOKE ALL FROM PUBLIC, anon, authenticated`).
--   - Protects internal settings/logs with FORCE ROW LEVEL SECURITY + USING (FALSE).
--   - Preserves atomic FOR UPDATE SKIP LOCKED claiming, idempotency, retry bounds,
--     explicit OPTED_IN/OPTED_OUT checks, active connection verification, APPROVED
--     template verification, and 24-hour customer service window enforcement.
-- ==============================================================================

-- 1. Enable Supabase Cron & async HTTP extensions in recommended schemas (idempotent guard)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    CREATE EXTENSION pg_cron WITH SCHEMA pg_catalog;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    CREATE EXTENSION pg_net WITH SCHEMA extensions;
  END IF;
END
$$;

-- 2. Dedicated least-privilege PostgreSQL execution role (initially NOLOGIN; password set cleanly out-of-band)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scheduler_executor') THEN
    CREATE ROLE scheduler_executor
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS;
  END IF;
END
$$;

DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO scheduler_executor', current_database());
END
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM scheduler_executor;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM scheduler_executor;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM scheduler_executor;

-- 3. Non-exposed internal schema for scheduler RPCs, settings, and cron dispatch logs
CREATE SCHEMA IF NOT EXISTS scheduler_internal;

REVOKE ALL ON SCHEMA scheduler_internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA scheduler_internal TO postgres, scheduler_executor;

-- 4. Runtime control settings & cron dispatch audit logs (strictly denied to client roles)
CREATE TABLE IF NOT EXISTS scheduler_internal.scheduler_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  batch_limit INTEGER NOT NULL DEFAULT 10 CHECK (batch_limit BETWEEN 1 AND 25),
  stale_lock_minutes INTEGER NOT NULL DEFAULT 5 CHECK (stale_lock_minutes BETWEEN 2 AND 60),
  edge_function_path VARCHAR(200) NOT NULL DEFAULT '/functions/v1/dispatch-scheduled-messages',
  updated_reason TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO scheduler_internal.scheduler_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_scheduler_settings_updated_at ON scheduler_internal.scheduler_settings;
CREATE TRIGGER trg_scheduler_settings_updated_at
  BEFORE UPDATE ON scheduler_internal.scheduler_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at_timestamp();

ALTER TABLE scheduler_internal.scheduler_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduler_internal.scheduler_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduler_settings_deny_client ON scheduler_internal.scheduler_settings;
CREATE POLICY scheduler_settings_deny_client ON scheduler_internal.scheduler_settings
  FOR ALL USING (FALSE);

CREATE TABLE IF NOT EXISTS scheduler_internal.cron_dispatch_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pg_net_request_id BIGINT NULL,
  due_jobs_detected INTEGER NOT NULL DEFAULT 0,
  stale_locks_detected INTEGER NOT NULL DEFAULT 0,
  outcome VARCHAR(40) NOT NULL CHECK (
    outcome IN ('DISPATCHED', 'SKIPPED_DISABLED', 'SKIPPED_UNCONFIGURED', 'ERROR')
  ),
  detail TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cron_dispatch_runs_created_at
  ON scheduler_internal.cron_dispatch_runs (created_at DESC);

ALTER TABLE scheduler_internal.cron_dispatch_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduler_internal.cron_dispatch_runs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cron_dispatch_runs_deny_client ON scheduler_internal.cron_dispatch_runs;
CREATE POLICY cron_dispatch_runs_deny_client ON scheduler_internal.cron_dispatch_runs
  FOR ALL USING (FALSE);

REVOKE ALL ON ALL TABLES IN SCHEMA scheduler_internal FROM PUBLIC, anon, authenticated, scheduler_executor;

-- 5. Internal campaign status rollup helper (not directly callable by worker or client roles)
CREATE OR REPLACE FUNCTION scheduler_internal.recompute_campaign_status(p_campaign_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
DECLARE
  v_total INTEGER;
  v_scheduled INTEGER;
  v_processing INTEGER;
  v_sent INTEGER;
  v_delivered INTEGER;
  v_read INTEGER;
  v_failed INTEGER;
  v_cancelled INTEGER;
  v_next_status VARCHAR(30);
BEGIN
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status = 'SCHEDULED'),
    COUNT(*) FILTER (WHERE status = 'PROCESSING'),
    COUNT(*) FILTER (WHERE status = 'SENT'),
    COUNT(*) FILTER (WHERE status = 'DELIVERED'),
    COUNT(*) FILTER (WHERE status = 'READ'),
    COUNT(*) FILTER (WHERE status = 'FAILED'),
    COUNT(*) FILTER (WHERE status = 'CANCELLED')
  INTO
    v_total,
    v_scheduled,
    v_processing,
    v_sent,
    v_delivered,
    v_read,
    v_failed,
    v_cancelled
  FROM public.scheduled_messages
  WHERE campaign_id = p_campaign_id;

  IF COALESCE(v_total, 0) = 0 THEN
    RETURN;
  END IF;

  IF v_cancelled = v_total THEN
    v_next_status := 'CANCELLED';
  ELSIF v_scheduled = v_total THEN
    v_next_status := 'SCHEDULED';
  ELSIF v_processing > 0 OR v_scheduled > 0 THEN
    v_next_status := 'PROCESSING';
  ELSIF v_failed = v_total THEN
    v_next_status := 'FAILED';
  ELSIF v_read = v_total THEN
    v_next_status := 'READ';
  ELSIF v_delivered + v_read = v_total THEN
    v_next_status := 'DELIVERED';
  ELSIF v_sent + v_delivered + v_read = v_total THEN
    v_next_status := 'SENT';
  ELSE
    v_next_status := 'PARTIALLY_COMPLETED';
  END IF;

  UPDATE public.message_campaigns
  SET status = v_next_status,
      cancelled_at = CASE
        WHEN v_next_status = 'CANCELLED' THEN COALESCE(cancelled_at, NOW())
        ELSE cancelled_at
      END
  WHERE id = p_campaign_id;
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.recompute_campaign_status(UUID)
  FROM PUBLIC, anon, authenticated, scheduler_executor;

-- 6. Release stale processing locks left by crashed or timed-out Edge invocations
CREATE OR REPLACE FUNCTION scheduler_internal.release_stale_locks()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
DECLARE
  v_released INTEGER := 0;
BEGIN
  UPDATE public.scheduled_messages
  SET status = 'SCHEDULED',
      claimed_by = NULL,
      claimed_at = NULL,
      lock_expires_at = NULL
  WHERE status = 'PROCESSING'
    AND meta_message_id IS NULL
    AND lock_expires_at IS NOT NULL
    AND lock_expires_at < NOW();

  GET DIAGNOSTICS v_released = ROW_COUNT;
  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.release_stale_locks() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION scheduler_internal.release_stale_locks() TO postgres, scheduler_executor;

-- 7. Atomically claim due scheduled messages using FOR UPDATE SKIP LOCKED
CREATE OR REPLACE FUNCTION scheduler_internal.claim_due_jobs(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE (
  scheduled_message_id UUID,
  user_id UUID,
  idempotency_key VARCHAR(128),
  scheduled_for_utc TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
DECLARE
  v_worker TEXT := NULLIF(BTRIM(p_worker_id), '');
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 10), 1), 25);
  v_lock_minutes INTEGER := 5;
BEGIN
  IF v_worker IS NULL OR CHAR_LENGTH(v_worker) > 100 THEN
    RAISE EXCEPTION 'Invalid worker identifier for claim_due_jobs';
  END IF;

  SELECT COALESCE(stale_lock_minutes, 5)
  INTO v_lock_minutes
  FROM scheduler_internal.scheduler_settings
  WHERE id = 1;

  v_lock_minutes := LEAST(GREATEST(COALESCE(v_lock_minutes, 5), 2), 60);

  RETURN QUERY
  WITH due AS (
    SELECT sm.id
    FROM public.scheduled_messages sm
    WHERE sm.status = 'SCHEDULED'
      AND sm.meta_message_id IS NULL
      AND sm.scheduled_for_utc <= NOW()
      AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
      AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
    ORDER BY sm.scheduled_for_utc ASC
    FOR UPDATE OF sm SKIP LOCKED
    LIMIT v_limit
  ),
  upd AS (
    UPDATE public.scheduled_messages target
    SET status = 'PROCESSING',
        claimed_by = v_worker,
        claimed_at = NOW(),
        lock_expires_at = NOW() + make_interval(mins => v_lock_minutes)
    FROM due
    WHERE target.id = due.id
    RETURNING
      target.id,
      target.user_id,
      target.campaign_id,
      target.idempotency_key,
      target.scheduled_for_utc
  ),
  camp_upd AS (
    UPDATE public.message_campaigns mc
    SET status = 'PROCESSING'
    WHERE mc.id IN (SELECT DISTINCT upd.campaign_id FROM upd)
      AND mc.status = 'SCHEDULED'
    RETURNING mc.id
  )
  SELECT upd.id, upd.user_id, upd.idempotency_key, upd.scheduled_for_utc
  FROM upd
  ORDER BY upd.scheduled_for_utc ASC;
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.claim_due_jobs(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION scheduler_internal.claim_due_jobs(TEXT, INTEGER) TO postgres, scheduler_executor;

-- 8. Begin single claimed job execution with full compliance precheck + strict lease validation
CREATE OR REPLACE FUNCTION scheduler_internal.begin_job_execution(
  p_scheduled_message_id UUID,
  p_worker_id TEXT
)
RETURNS TABLE (
  action TEXT,
  scheduled_message_id UUID,
  user_id UUID,
  campaign_id UUID,
  whatsapp_connection_id UUID,
  message_type VARCHAR(30),
  status VARCHAR(30),
  recipient_phone_e164 VARCHAR(20),
  rendered_body TEXT,
  template_name VARCHAR(200),
  template_language VARCHAR(20),
  template_variables_json JSONB,
  idempotency_key VARCHAR(128),
  retry_count INTEGER,
  max_retries INTEGER,
  meta_message_id VARCHAR(128),
  user_account_status TEXT,
  user_deleted_at TIMESTAMPTZ,
  connection_status VARCHAR(30),
  connection_disconnected_at TIMESTAMPTZ,
  phone_number_id VARCHAR(64),
  encrypted_access_token TEXT,
  token_iv TEXT,
  token_auth_tag TEXT,
  key_version VARCHAR(32),
  contact_exists BOOLEAN,
  contact_is_active BOOLEAN,
  contact_validation_status VARCHAR(30),
  contact_consent_status VARCHAR(30),
  contact_last_inbound_at TIMESTAMPTZ,
  template_status VARCHAR(30),
  block_code VARCHAR(64),
  block_reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
DECLARE
  v_worker TEXT := NULLIF(BTRIM(p_worker_id), '');
  v_row RECORD;
  v_block_code VARCHAR(64) := NULL;
  v_block_reason TEXT := NULL;
  v_next_attempt INTEGER := 1;
BEGIN
  IF v_worker IS NULL OR CHAR_LENGTH(v_worker) > 100 THEN
    RAISE EXCEPTION 'Invalid worker identifier for begin_job_execution';
  END IF;

  SELECT
    sm.id,
    sm.user_id,
    sm.campaign_id,
    sm.contact_id,
    sm.whatsapp_connection_id,
    sm.template_id,
    sm.message_type,
    sm.status,
    sm.recipient_phone_e164,
    sm.rendered_body,
    sm.template_name,
    sm.template_language,
    sm.template_variables_json,
    sm.idempotency_key,
    sm.retry_count,
    sm.max_retries,
    sm.meta_message_id,
    sm.claimed_by,
    sm.lock_expires_at,
    u.account_status::text AS user_account_status,
    u.deleted_at AS user_deleted_at,
    wc.connection_status,
    wc.disconnected_at AS connection_disconnected_at,
    wc.phone_number_id,
    wcc.encrypted_access_token,
    wcc.token_iv,
    wcc.token_auth_tag,
    wcc.key_version,
    (c.id IS NOT NULL) AS contact_exists,
    c.is_active AS contact_is_active,
    c.validation_status AS contact_validation_status,
    c.consent_status AS contact_consent_status,
    c.last_inbound_message_at AS contact_last_inbound_at,
    tpl.status AS template_status,
    tpl.waba_account_id AS template_waba_account_id,
    wc.waba_account_id AS conn_waba_account_id
  INTO v_row
  FROM public.scheduled_messages sm
  JOIN public.users u ON u.id = sm.user_id
  JOIN public.whatsapp_connections wc ON wc.id = sm.whatsapp_connection_id
  LEFT JOIN public.whatsapp_connection_credentials wcc ON wcc.connection_id = wc.id
  LEFT JOIN public.contacts c ON c.id = sm.contact_id AND c.user_id = sm.user_id
  LEFT JOIN public.whatsapp_message_templates tpl ON tpl.id = sm.template_id AND tpl.user_id = sm.user_id
  WHERE sm.id = p_scheduled_message_id
  FOR UPDATE OF sm;

  IF NOT FOUND THEN
    RETURN QUERY SELECT
      'NOT_FOUND'::text, p_scheduled_message_id, NULL::uuid, NULL::uuid, NULL::uuid,
      NULL::varchar(30), NULL::varchar(30), NULL::varchar(20), NULL::text, NULL::varchar(200),
      NULL::varchar(20), NULL::jsonb, NULL::varchar(128), NULL::integer, NULL::integer,
      NULL::varchar(128), NULL::text, NULL::timestamptz, NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(64), NULL::text, NULL::text, NULL::text, NULL::varchar(32),
      NULL::boolean, NULL::boolean, NULL::varchar(30), NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(30), NULL::varchar(64), NULL::text;
    RETURN;
  END IF;

  IF v_row.meta_message_id IS NOT NULL
     OR v_row.status IN ('SENT', 'DELIVERED', 'READ', 'CANCELLED')
     OR (v_row.status = 'FAILED' AND v_row.retry_count >= v_row.max_retries) THEN
    RETURN QUERY SELECT
      'ALREADY_HANDLED'::text, v_row.id, v_row.user_id, v_row.campaign_id, v_row.whatsapp_connection_id,
      v_row.message_type, v_row.status, NULL::varchar(20), NULL::text, NULL::varchar(200),
      NULL::varchar(20), NULL::jsonb, v_row.idempotency_key, v_row.retry_count, v_row.max_retries,
      v_row.meta_message_id, NULL::text, NULL::timestamptz, NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(64), NULL::text, NULL::text, NULL::text, NULL::varchar(32),
      NULL::boolean, NULL::boolean, NULL::varchar(30), NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(30), NULL::varchar(64), NULL::text;
    RETURN;
  END IF;

  -- Reject attempts to load credentials for jobs not actively locked by this worker
  IF v_row.status <> 'PROCESSING'
     OR v_row.claimed_by IS DISTINCT FROM v_worker
     OR (v_row.lock_expires_at IS NOT NULL AND v_row.lock_expires_at < NOW()) THEN
    RETURN QUERY SELECT
      'NOT_CLAIMED_BY_WORKER'::text, v_row.id, v_row.user_id, v_row.campaign_id, NULL::uuid,
      v_row.message_type, v_row.status, NULL::varchar(20), NULL::text, NULL::varchar(200),
      NULL::varchar(20), NULL::jsonb, v_row.idempotency_key, v_row.retry_count, v_row.max_retries,
      NULL::varchar(128), NULL::text, NULL::timestamptz, NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(64), NULL::text, NULL::text, NULL::text, NULL::varchar(32),
      NULL::boolean, NULL::boolean, NULL::varchar(30), NULL::varchar(30), NULL::timestamptz,
      NULL::varchar(30), 'JOB_NOT_LOCKED_BY_WORKER'::varchar(64),
      'Scheduled message is not actively locked by the invoking worker.'::text;
    RETURN;
  END IF;

  -- Enforce mandatory compliance invariants before releasing encrypted access token to worker
  IF v_row.user_account_status <> 'APPROVED' OR v_row.user_deleted_at IS NOT NULL THEN
    v_block_code := 'ACCOUNT_NOT_APPROVED';
    v_block_reason := 'Sender workspace account is not approved or active.';
  ELSIF v_row.connection_status <> 'CONNECTED'
     OR v_row.connection_disconnected_at IS NOT NULL
     OR v_row.encrypted_access_token IS NULL
     OR v_row.token_iv IS NULL
     OR v_row.token_auth_tag IS NULL
     OR v_row.key_version IS NULL THEN
    v_block_code := 'CONNECTION_INACTIVE';
    v_block_reason := 'WhatsApp Business connection or encrypted credentials are no longer active.';
  ELSIF NOT v_row.contact_exists OR COALESCE(v_row.contact_is_active, FALSE) = FALSE THEN
    v_block_code := 'CONTACT_INACTIVE';
    v_block_reason := 'Recipient contact was deleted or deactivated.';
  ELSIF COALESCE(v_row.contact_validation_status, '') <> 'VALID' THEN
    v_block_code := 'INVALID_PHONE_NUMBER';
    v_block_reason := 'Recipient phone number is invalid.';
  ELSIF v_row.contact_consent_status = 'OPTED_OUT' THEN
    v_block_code := 'CONSENT_REVOKED';
    v_block_reason := 'Recipient opted out before message dispatch.';
  ELSIF COALESCE(v_row.contact_consent_status, '') <> 'OPTED_IN' THEN
    v_block_code := 'CONSENT_REQUIRED';
    v_block_reason := 'Recipient does not have valid recorded WhatsApp opt-in consent.';
  ELSIF v_row.message_type = 'TEMPLATE'
     AND (
       COALESCE(v_row.template_status, '') <> 'APPROVED'
       OR v_row.template_waba_account_id IS DISTINCT FROM v_row.conn_waba_account_id
     ) THEN
    v_block_code := 'TEMPLATE_NOT_APPROVED';
    v_block_reason := 'Referenced Meta WhatsApp template is no longer in APPROVED state.';
  ELSIF v_row.message_type = 'SESSION_TEXT'
     AND (
       v_row.contact_last_inbound_at IS NULL
       OR v_row.contact_last_inbound_at < NOW() - INTERVAL '24 hours'
     ) THEN
    v_block_code := 'META_24H_WINDOW_EXPIRED';
    v_block_reason := '24-hour Meta customer service window expired before scheduled dispatch.';
  END IF;

  IF v_block_code IS NOT NULL THEN
    SELECT COALESCE(MAX(mda.attempt_number), 0) + 1
    INTO v_next_attempt
    FROM public.message_delivery_attempts mda
    WHERE mda.scheduled_message_id = v_row.id;

    INSERT INTO public.message_delivery_attempts (
      user_id,
      scheduled_message_id,
      attempt_number,
      worker_id,
      idempotency_key,
      outcome,
      error_code,
      error_message
    )
    VALUES (
      v_row.user_id,
      v_row.id,
      v_next_attempt,
      v_worker,
      v_row.idempotency_key,
      'BLOCKED_PRECHECK',
      v_block_code,
      v_block_reason
    );

    UPDATE public.scheduled_messages
    SET status = 'FAILED',
        failure_code = v_block_code,
        failure_reason = v_block_reason,
        failed_at = NOW(),
        claimed_by = NULL,
        claimed_at = NULL,
        lock_expires_at = NULL
    WHERE id = v_row.id;

    PERFORM scheduler_internal.recompute_campaign_status(v_row.campaign_id);

    RETURN QUERY SELECT
      'BLOCKED_PRECHECK'::text, v_row.id, v_row.user_id, v_row.campaign_id, v_row.whatsapp_connection_id,
      v_row.message_type, 'FAILED'::varchar(30), NULL::varchar(20), NULL::text, NULL::varchar(200),
      NULL::varchar(20), NULL::jsonb, v_row.idempotency_key, v_row.retry_count, v_row.max_retries,
      NULL::varchar(128), v_row.user_account_status, v_row.user_deleted_at, v_row.connection_status,
      v_row.connection_disconnected_at, NULL::varchar(64), NULL::text, NULL::text, NULL::text, NULL::varchar(32),
      v_row.contact_exists, v_row.contact_is_active, v_row.contact_validation_status,
      v_row.contact_consent_status, v_row.contact_last_inbound_at, v_row.template_status,
      v_block_code, v_block_reason;
    RETURN;
  END IF;

  RETURN QUERY SELECT
    'READY_TO_DISPATCH'::text,
    v_row.id,
    v_row.user_id,
    v_row.campaign_id,
    v_row.whatsapp_connection_id,
    v_row.message_type,
    v_row.status,
    v_row.recipient_phone_e164,
    v_row.rendered_body,
    v_row.template_name,
    v_row.template_language,
    v_row.template_variables_json,
    v_row.idempotency_key,
    v_row.retry_count,
    v_row.max_retries,
    v_row.meta_message_id,
    v_row.user_account_status,
    v_row.user_deleted_at,
    v_row.connection_status,
    v_row.connection_disconnected_at,
    v_row.phone_number_id,
    v_row.encrypted_access_token,
    v_row.token_iv,
    v_row.token_auth_tag,
    v_row.key_version,
    v_row.contact_exists,
    v_row.contact_is_active,
    v_row.contact_validation_status,
    v_row.contact_consent_status,
    v_row.contact_last_inbound_at,
    v_row.template_status,
    NULL::varchar(64),
    NULL::text;
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.begin_job_execution(UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION scheduler_internal.begin_job_execution(UUID, TEXT)
  TO postgres, scheduler_executor;

-- 9. Finalize execution outcome after Meta Cloud API response and record immutable delivery attempt
CREATE OR REPLACE FUNCTION scheduler_internal.finalize_job_execution(
  p_scheduled_message_id UUID,
  p_worker_id TEXT,
  p_outcome TEXT,
  p_http_status INTEGER DEFAULT NULL,
  p_meta_message_id VARCHAR(128) DEFAULT NULL,
  p_error_code VARCHAR(64) DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL,
  p_next_retry_at TIMESTAMPTZ DEFAULT NULL,
  p_raw_response_sanitized JSONB DEFAULT NULL
)
RETURNS TABLE (
  scheduled_message_id UUID,
  status VARCHAR(30),
  meta_message_id VARCHAR(128),
  retry_count INTEGER,
  next_retry_at TIMESTAMPTZ,
  failure_code VARCHAR(64),
  failure_reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
DECLARE
  v_worker TEXT := NULLIF(BTRIM(p_worker_id), '');
  v_row public.scheduled_messages%ROWTYPE;
  v_next_attempt INTEGER := 1;
  v_final_outcome TEXT := p_outcome;
  v_final_status VARCHAR(30);
  v_next_retry_count INTEGER;
  v_final_next_retry TIMESTAMPTZ := NULL;
  v_final_failed_at TIMESTAMPTZ := NULL;
  v_final_sent_at TIMESTAMPTZ := NULL;
BEGIN
  IF v_worker IS NULL OR CHAR_LENGTH(v_worker) > 100 THEN
    RAISE EXCEPTION 'Invalid worker identifier for finalize_job_execution';
  END IF;

  IF p_outcome NOT IN ('ACCEPTED_BY_META', 'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'BLOCKED_PRECHECK') THEN
    RAISE EXCEPTION 'Invalid execution outcome: %', p_outcome;
  END IF;

  SELECT *
  INTO v_row
  FROM public.scheduled_messages
  WHERE id = p_scheduled_message_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Scheduled message % not found', p_scheduled_message_id;
  END IF;

  -- Idempotency guard: never overwrite an already submitted or finalized message
  IF v_row.meta_message_id IS NOT NULL OR v_row.status IN ('SENT', 'DELIVERED', 'READ', 'CANCELLED') THEN
    RETURN QUERY SELECT
      v_row.id, v_row.status, v_row.meta_message_id, v_row.retry_count,
      v_row.next_retry_at, v_row.failure_code, v_row.failure_reason;
    RETURN;
  END IF;

  IF v_row.status <> 'PROCESSING' OR v_row.claimed_by IS DISTINCT FROM v_worker THEN
    RAISE EXCEPTION 'Worker % does not own active processing lock on scheduled message %', v_worker, p_scheduled_message_id;
  END IF;

  IF v_final_outcome = 'FAILED_RETRYABLE' AND v_row.retry_count + 1 >= v_row.max_retries THEN
    v_final_outcome := 'FAILED_PERMANENT';
  END IF;

  SELECT COALESCE(MAX(attempt_number), 0) + 1
  INTO v_next_attempt
  FROM public.message_delivery_attempts mda
  WHERE mda.scheduled_message_id = v_row.id;

  INSERT INTO public.message_delivery_attempts (
    user_id,
    scheduled_message_id,
    attempt_number,
    worker_id,
    idempotency_key,
    outcome,
    http_status,
    meta_message_id,
    error_code,
    error_message,
    raw_response_sanitized
  )
  VALUES (
    v_row.user_id,
    v_row.id,
    v_next_attempt,
    v_worker,
    v_row.idempotency_key,
    v_final_outcome,
    p_http_status,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN p_meta_message_id ELSE NULL END,
    p_error_code,
    p_error_message,
    p_raw_response_sanitized
  );

  IF v_final_outcome = 'ACCEPTED_BY_META' THEN
    IF NULLIF(BTRIM(p_meta_message_id), '') IS NULL THEN
      RAISE EXCEPTION 'ACCEPTED_BY_META requires a valid meta_message_id';
    END IF;
    v_final_status := 'SENT';
    v_next_retry_count := v_row.retry_count;
    v_final_sent_at := NOW();

    UPDATE public.scheduled_messages
    SET status = 'SENT',
        meta_message_id = p_meta_message_id,
        sent_at = v_final_sent_at,
        next_retry_at = NULL,
        failure_code = NULL,
        failure_reason = NULL,
        failed_at = NULL,
        claimed_by = NULL,
        claimed_at = NULL,
        lock_expires_at = NULL
    WHERE id = v_row.id;
  ELSIF v_final_outcome = 'FAILED_RETRYABLE' THEN
    v_final_status := 'SCHEDULED';
    v_next_retry_count := v_row.retry_count + 1;
    v_final_next_retry := COALESCE(
      p_next_retry_at,
      NOW() + make_interval(mins => GREATEST(2, POWER(2, v_next_retry_count)::integer))
    );

    UPDATE public.scheduled_messages
    SET status = 'SCHEDULED',
        retry_count = v_next_retry_count,
        next_retry_at = v_final_next_retry,
        failure_code = p_error_code,
        failure_reason = p_error_message,
        failed_at = NULL,
        claimed_by = NULL,
        claimed_at = NULL,
        lock_expires_at = NULL
    WHERE id = v_row.id;
  ELSE
    v_final_status := 'FAILED';
    v_next_retry_count := v_row.retry_count;
    v_final_failed_at := NOW();

    UPDATE public.scheduled_messages
    SET status = 'FAILED',
        next_retry_at = NULL,
        failure_code = p_error_code,
        failure_reason = p_error_message,
        failed_at = v_final_failed_at,
        claimed_by = NULL,
        claimed_at = NULL,
        lock_expires_at = NULL
    WHERE id = v_row.id;
  END IF;

  PERFORM scheduler_internal.recompute_campaign_status(v_row.campaign_id);

  RETURN QUERY SELECT
    v_row.id,
    v_final_status,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN p_meta_message_id ELSE v_row.meta_message_id END,
    v_next_retry_count,
    v_final_next_retry,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN NULL::varchar(64) ELSE p_error_code END,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN NULL::text ELSE p_error_message END;
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.finalize_job_execution(
  UUID, TEXT, TEXT, INTEGER, VARCHAR, VARCHAR, TEXT, TIMESTAMPTZ, JSONB
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION scheduler_internal.finalize_job_execution(
  UUID, TEXT, TEXT, INTEGER, VARCHAR, VARCHAR, TEXT, TIMESTAMPTZ, JSONB
) TO postgres, scheduler_executor;

-- 10. Non-PII operational health summary RPC for monitoring dashboards / diagnostics
CREATE OR REPLACE FUNCTION scheduler_internal.get_scheduler_health_summary()
RETURNS TABLE (
  is_enabled BOOLEAN,
  batch_limit INTEGER,
  due_jobs_count INTEGER,
  processing_jobs_count INTEGER,
  stale_locks_count INTEGER,
  sent_last_24h INTEGER,
  failed_last_24h INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, scheduler_internal, pg_temp
AS $$
  SELECT
    COALESCE((SELECT s.is_enabled FROM scheduler_internal.scheduler_settings s WHERE s.id = 1), TRUE) AS is_enabled,
    COALESCE((SELECT s.batch_limit FROM scheduler_internal.scheduler_settings s WHERE s.id = 1), 10) AS batch_limit,
    (
      SELECT COUNT(*)::integer
      FROM public.scheduled_messages sm
      WHERE sm.status = 'SCHEDULED'
        AND sm.meta_message_id IS NULL
        AND sm.scheduled_for_utc <= NOW()
        AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
    ) AS due_jobs_count,
    (
      SELECT COUNT(*)::integer
      FROM public.scheduled_messages sm
      WHERE sm.status = 'PROCESSING'
    ) AS processing_jobs_count,
    (
      SELECT COUNT(*)::integer
      FROM public.scheduled_messages sm
      WHERE sm.status = 'PROCESSING'
        AND sm.meta_message_id IS NULL
        AND sm.lock_expires_at IS NOT NULL
        AND sm.lock_expires_at < NOW()
    ) AS stale_locks_count,
    (
      SELECT COUNT(*)::integer
      FROM public.scheduled_messages sm
      WHERE sm.status IN ('SENT', 'DELIVERED', 'READ')
        AND sm.sent_at >= NOW() - INTERVAL '24 hours'
    ) AS sent_last_24h,
    (
      SELECT COUNT(*)::integer
      FROM public.scheduled_messages sm
      WHERE sm.status = 'FAILED'
        AND sm.failed_at >= NOW() - INTERVAL '24 hours'
    ) AS failed_last_24h;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.get_scheduler_health_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION scheduler_internal.get_scheduler_health_summary() TO postgres, scheduler_executor;

-- 11. pg_cron -> pg_net dispatcher function (invoked by cron job inside Postgres)
-- Reads Vault secrets `scheduler_edge_function_url` and `scheduler_cron_secret` securely,
-- skips idle invocations when no due jobs or stale locks exist, and signs HMAC-SHA256 headers.
CREATE OR REPLACE FUNCTION scheduler_internal.trigger_edge_dispatcher()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, scheduler_internal, extensions, net, pg_temp
AS $$
DECLARE
  v_is_enabled BOOLEAN := TRUE;
  v_batch_limit INTEGER := 10;
  v_due_count INTEGER := 0;
  v_stale_count INTEGER := 0;
  v_edge_url TEXT;
  v_cron_secret TEXT;
  v_timestamp TEXT;
  v_nonce TEXT;
  v_signature TEXT;
  v_request_id BIGINT;
  v_recent_unconfig INTEGER := 0;
BEGIN
  SELECT is_enabled, batch_limit
  INTO v_is_enabled, v_batch_limit
  FROM scheduler_internal.scheduler_settings
  WHERE id = 1;

  SELECT COUNT(*)::integer
  INTO v_due_count
  FROM public.scheduled_messages sm
  WHERE sm.status = 'SCHEDULED'
    AND sm.meta_message_id IS NULL
    AND sm.scheduled_for_utc <= NOW()
    AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
    AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW());

  SELECT COUNT(*)::integer
  INTO v_stale_count
  FROM public.scheduled_messages sm
  WHERE sm.status = 'PROCESSING'
    AND sm.meta_message_id IS NULL
    AND sm.lock_expires_at IS NOT NULL
    AND sm.lock_expires_at < NOW();

  -- Conserve Supabase Free Edge invocations when nothing is due
  IF v_due_count = 0 AND v_stale_count = 0 THEN
    RETURN 'IDLE';
  END IF;

  IF NOT COALESCE(v_is_enabled, TRUE) THEN
    RETURN 'SKIPPED_DISABLED';
  END IF;

  SELECT NULLIF(BTRIM(decrypted_secret), '')
  INTO v_edge_url
  FROM vault.decrypted_secrets
  WHERE name = 'scheduler_edge_function_url'
  LIMIT 1;

  SELECT NULLIF(BTRIM(decrypted_secret), '')
  INTO v_cron_secret
  FROM vault.decrypted_secrets
  WHERE name = 'scheduler_cron_secret'
  LIMIT 1;

  IF v_edge_url IS NULL OR v_cron_secret IS NULL THEN
    SELECT COUNT(*)::integer
    INTO v_recent_unconfig
    FROM scheduler_internal.cron_dispatch_runs
    WHERE outcome = 'SKIPPED_UNCONFIGURED'
      AND created_at >= NOW() - INTERVAL '60 minutes';

    IF v_recent_unconfig = 0 THEN
      INSERT INTO scheduler_internal.cron_dispatch_runs (
        due_jobs_detected, stale_locks_detected, outcome, detail
      )
      VALUES (
        v_due_count,
        v_stale_count,
        'SKIPPED_UNCONFIGURED',
        'Missing Vault secret scheduler_edge_function_url or scheduler_cron_secret.'
      );
    END IF;
    RETURN 'SKIPPED_UNCONFIGURED';
  END IF;

  v_timestamp := FLOOR(EXTRACT(EPOCH FROM clock_timestamp()))::bigint::text;
  v_nonce := gen_random_uuid()::text;
  v_signature := 'sha256=' || encode(
    extensions.hmac(
      convert_to(v_timestamp || '.' || v_nonce, 'UTF8'),
      convert_to(v_cron_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  SELECT net.http_post(
    url := v_edge_url,
    body := jsonb_build_object(
      'source', 'supabase_pg_cron',
      'dueCount', v_due_count,
      'staleCount', v_stale_count,
      'maxJobs', LEAST(GREATEST(COALESCE(v_batch_limit, 10), 1), 25),
      'nonce', v_nonce
    ),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Timestamp', v_timestamp,
      'X-Cron-Nonce', v_nonce,
      'X-Cron-Signature', v_signature
    ),
    timeout_milliseconds := 10000
  )
  INTO v_request_id;

  INSERT INTO scheduler_internal.cron_dispatch_runs (
    pg_net_request_id, due_jobs_detected, stale_locks_detected, outcome, detail
  )
  VALUES (
    v_request_id,
    v_due_count,
    v_stale_count,
    'DISPATCHED',
    'Enqueued Edge Function HTTP dispatch via pg_net.'
  );

  DELETE FROM scheduler_internal.cron_dispatch_runs
  WHERE created_at < NOW() - INTERVAL '30 days';

  RETURN 'DISPATCHED';
EXCEPTION
  WHEN OTHERS THEN
    INSERT INTO scheduler_internal.cron_dispatch_runs (
      due_jobs_detected, stale_locks_detected, outcome, detail
    )
    VALUES (
      v_due_count,
      v_stale_count,
      'ERROR',
      LEFT(SQLERRM, 500)
    );
    RETURN 'ERROR';
END;
$$;

REVOKE ALL ON FUNCTION scheduler_internal.trigger_edge_dispatcher()
  FROM PUBLIC, anon, authenticated, scheduler_executor;

-- 12. Register 1-minute Supabase pg_cron schedule cleanly (idempotent)
DO $$
DECLARE
  v_existing_job_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    SELECT jobid
    INTO v_existing_job_id
    FROM cron.job
    WHERE jobname = 'whatsapp_dispatch_scheduled_messages'
    LIMIT 1;

    IF v_existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_existing_job_id);
    END IF;

    PERFORM cron.schedule(
      'whatsapp_dispatch_scheduled_messages',
      '* * * * *',
      'SELECT scheduler_internal.trigger_edge_dispatcher();'
    );
  END IF;
END
$$;
