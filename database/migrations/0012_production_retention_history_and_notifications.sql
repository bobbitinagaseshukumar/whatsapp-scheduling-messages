-- ==============================================================================
-- Migration 0012: Permanent Message Retention, History Ledger, Account Change OTPs,
-- Inbound Meta Webhooks, In-App Notifications, Email Deduplication & Hardened RLS
-- Forward-only migration: preserves 100% of existing data without DROP TABLE/TRUNCATE.
-- ==============================================================================

-- 1. Non-destructive archiving metadata (replaces hard deletes on active views)
ALTER TABLE scheduled_messages
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE message_campaigns
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE approval_requests
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE admin_audit_logs
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_active_user
  ON scheduled_messages (user_id, status, scheduled_for_utc DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_approval_requests_active
  ON approval_requests (status, submitted_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_active_created
  ON admin_audit_logs (created_at DESC)
  WHERE archived_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_user_active_not_archived
  ON contacts (user_id, created_at DESC)
  WHERE is_active = TRUE AND archived_at IS NULL;

-- 2. Immutable append-only message status & content-edit history ledger
CREATE TABLE IF NOT EXISTS message_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  scheduled_message_id UUID NOT NULL REFERENCES scheduled_messages(id) ON DELETE RESTRICT,
  previous_status VARCHAR(30) NULL,
  new_status VARCHAR(30) NOT NULL,
  change_source VARCHAR(40) NOT NULL
    CHECK (change_source IN (
      'SCHEDULED',
      'USER_EDIT',
      'USER_CANCEL',
      'USER_RETRY',
      'WORKER_CLAIM',
      'WORKER_SEND',
      'META_WEBHOOK',
      'SYSTEM_BLOCK',
      'ADMIN_ARCHIVE',
      'BACKFILL'
    )),
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  meta_message_id VARCHAR(128) NULL,
  failure_code VARCHAR(64) NULL,
  failure_reason TEXT NULL,
  previous_body TEXT NULL,
  new_body TEXT NULL,
  previous_scheduled_for_utc TIMESTAMPTZ NULL,
  new_scheduled_for_utc TIMESTAMPTZ NULL,
  raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_msg_status_history_msg
  ON message_status_history (scheduled_message_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_msg_status_history_user
  ON message_status_history (user_id, created_at DESC);

ALTER TABLE message_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_status_history FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS message_status_history_select_own ON message_status_history;
CREATE POLICY message_status_history_select_own ON message_status_history
  FOR SELECT USING (app_current_user_id() = user_id);

CREATE OR REPLACE FUNCTION prevent_message_status_history_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'message_status_history is immutable and append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_message_status_history_immutable ON message_status_history;
CREATE TRIGGER trg_message_status_history_immutable
  BEFORE UPDATE OR DELETE ON message_status_history
  FOR EACH ROW
  EXECUTE FUNCTION prevent_message_status_history_mutation();

-- Backfill initial snapshot for any pre-existing scheduled_messages rows
INSERT INTO message_status_history (
  user_id,
  scheduled_message_id,
  previous_status,
  new_status,
  change_source,
  actor_user_id,
  meta_message_id,
  failure_code,
  failure_reason,
  new_body,
  new_scheduled_for_utc,
  raw_metadata
)
SELECT
  sm.user_id,
  sm.id,
  NULL,
  sm.status,
  'BACKFILL',
  sm.user_id,
  sm.meta_message_id,
  sm.failure_code,
  sm.failure_reason,
  sm.rendered_body,
  sm.scheduled_for_utc,
  jsonb_build_object('recipientPhoneE164', sm.recipient_phone_e164)
FROM scheduled_messages sm
WHERE NOT EXISTS (
  SELECT 1 FROM message_status_history msh WHERE msh.scheduled_message_id = sm.id
);

-- 3. Replace destructive ON DELETE CASCADE rules on historical tables with ON DELETE RESTRICT
ALTER TABLE approval_requests
  DROP CONSTRAINT IF EXISTS approval_requests_user_id_fkey,
  ADD CONSTRAINT approval_requests_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE contacts
  DROP CONSTRAINT IF EXISTS contacts_user_id_fkey,
  ADD CONSTRAINT contacts_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE message_campaigns
  DROP CONSTRAINT IF EXISTS message_campaigns_user_id_fkey,
  ADD CONSTRAINT message_campaigns_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE message_delivery_attempts
  DROP CONSTRAINT IF EXISTS message_delivery_attempts_user_id_fkey,
  ADD CONSTRAINT message_delivery_attempts_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE message_delivery_attempts
  DROP CONSTRAINT IF EXISTS message_delivery_attempts_scheduled_message_id_fkey,
  ADD CONSTRAINT message_delivery_attempts_scheduled_message_id_fkey
    FOREIGN KEY (scheduled_message_id) REFERENCES scheduled_messages(id) ON DELETE RESTRICT;

ALTER TABLE scheduled_messages
  DROP CONSTRAINT IF EXISTS scheduled_messages_user_id_fkey,
  ADD CONSTRAINT scheduled_messages_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE scheduled_messages
  DROP CONSTRAINT IF EXISTS scheduled_messages_campaign_id_fkey,
  ADD CONSTRAINT scheduled_messages_campaign_id_fkey
    FOREIGN KEY (campaign_id) REFERENCES message_campaigns(id) ON DELETE RESTRICT;

-- Block physical DELETE on permanent message/delivery/approval/audit/consent records unconditionally
CREATE OR REPLACE FUNCTION prevent_permanent_history_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Permanent records in % cannot be deleted; use non-destructive archiving instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_scheduled_messages_no_delete ON scheduled_messages;
CREATE TRIGGER trg_scheduled_messages_no_delete
  BEFORE DELETE ON scheduled_messages
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_message_delivery_attempts_no_delete ON message_delivery_attempts;
CREATE TRIGGER trg_message_delivery_attempts_no_delete
  BEFORE DELETE ON message_delivery_attempts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_approval_requests_no_delete ON approval_requests;
CREATE TRIGGER trg_approval_requests_no_delete
  BEFORE DELETE ON approval_requests
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

CREATE OR REPLACE FUNCTION prevent_admin_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.id = NEW.id AND OLD.action = NEW.action AND OLD.created_at = NEW.created_at THEN
    -- Allow archiving metadata updates only while protecting audit payload columns
    IF OLD.actor_user_id IS NOT DISTINCT FROM NEW.actor_user_id
       AND OLD.target_user_id IS NOT DISTINCT FROM NEW.target_user_id
       AND OLD.entity_type = NEW.entity_type
       AND OLD.entity_id IS NOT DISTINCT FROM NEW.entity_id
       AND OLD.metadata = NEW.metadata THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'admin_audit_logs is permanent and cannot be mutated or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION prevent_contact_consent_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'contact_consent_events is permanent and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

-- 4. Verified profile phone fields + OTP table for sensitive profile/name/phone changes
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS profile_change_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  change_type VARCHAR(40) NOT NULL
    CHECK (change_type IN ('FULL_NAME_CHANGE', 'PHONE_CHANGE', 'PASSWORD_SET', 'SENSITIVE_PROFILE_CHANGE')),
  pending_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  invalidated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profile_change_otps_user_active
  ON profile_change_otps (user_id, change_type, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

ALTER TABLE profile_change_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE profile_change_otps FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profile_change_otps_deny_client ON profile_change_otps;
CREATE POLICY profile_change_otps_deny_client ON profile_change_otps
  FOR ALL USING (FALSE);

-- 5. Official Meta WhatsApp inbound message log (powers verified 24h customer service windows)
CREATE TABLE IF NOT EXISTS inbound_whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  whatsapp_connection_id UUID NOT NULL REFERENCES whatsapp_connections(id) ON DELETE RESTRICT,
  contact_id UUID NULL REFERENCES contacts(id) ON DELETE SET NULL,
  from_phone_e164 VARCHAR(20) NOT NULL,
  meta_message_id VARCHAR(128) NOT NULL UNIQUE,
  message_type VARCHAR(40) NOT NULL,
  message_body TEXT NULL,
  raw_payload_sanitized JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inbound_whatsapp_user_phone_time
  ON inbound_whatsapp_messages (user_id, from_phone_e164, received_at DESC);

ALTER TABLE inbound_whatsapp_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbound_whatsapp_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inbound_whatsapp_messages_select_own ON inbound_whatsapp_messages;
CREATE POLICY inbound_whatsapp_messages_select_own ON inbound_whatsapp_messages
  FOR SELECT USING (app_current_user_id() = user_id);

-- 6. In-app notification center & Brevo email deduplication / delivery tracking extensions
CREATE TABLE IF NOT EXISTS in_app_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(60) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_in_app_notifications_user_unread
  ON in_app_notifications (user_id, is_read, created_at DESC);

ALTER TABLE in_app_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE in_app_notifications FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS in_app_notifications_select_own ON in_app_notifications;
CREATE POLICY in_app_notifications_select_own ON in_app_notifications
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS in_app_notifications_update_own ON in_app_notifications;
CREATE POLICY in_app_notifications_update_own ON in_app_notifications
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

ALTER TABLE email_delivery_logs
  ADD COLUMN IF NOT EXISTS related_entity_type VARCHAR(60) NULL,
  ADD COLUMN IF NOT EXISTS related_entity_id UUID NULL,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  ADD COLUMN IF NOT EXISTS provider_event_status VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS bounced_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(160) NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_email_delivery_logs_dedupe_key
  ON email_delivery_logs (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_entity
  ON email_delivery_logs (related_entity_type, related_entity_id)
  WHERE related_entity_id IS NOT NULL;

-- 7. Update cloud scheduler RPCs to skip archived jobs and record permanent status history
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
    JOIN public.users u ON u.id = sm.user_id
    WHERE sm.status = 'SCHEDULED'
      AND sm.archived_at IS NULL
      AND sm.meta_message_id IS NULL
      AND sm.scheduled_for_utc <= NOW()
      AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
      AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
      AND u.account_status = 'APPROVED'
      AND u.deleted_at IS NULL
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
  hist AS (
    INSERT INTO public.message_status_history (
      user_id,
      scheduled_message_id,
      previous_status,
      new_status,
      change_source,
      raw_metadata
    )
    SELECT
      upd.user_id,
      upd.id,
      'SCHEDULED',
      'PROCESSING',
      'WORKER_CLAIM',
      jsonb_build_object('workerId', v_worker)
    FROM upd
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

  INSERT INTO public.message_status_history (
    user_id,
    scheduled_message_id,
    previous_status,
    new_status,
    change_source,
    meta_message_id,
    failure_code,
    failure_reason,
    raw_metadata
  )
  VALUES (
    v_row.user_id,
    v_row.id,
    v_row.status,
    v_final_status,
    CASE WHEN v_final_outcome = 'BLOCKED_PRECHECK' THEN 'SYSTEM_BLOCK' ELSE 'WORKER_SEND' END,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN p_meta_message_id ELSE NULL END,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN NULL ELSE p_error_code END,
    CASE WHEN v_final_outcome = 'ACCEPTED_BY_META' THEN NULL ELSE p_error_message END,
    jsonb_build_object(
      'workerId', v_worker,
      'attemptOutcome', v_final_outcome,
      'httpStatus', p_http_status,
      'retryCount', v_next_retry_count
    )
  );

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
  JOIN public.users u ON u.id = sm.user_id
  WHERE sm.status = 'SCHEDULED'
    AND sm.archived_at IS NULL
    AND sm.meta_message_id IS NULL
    AND sm.scheduled_for_utc <= NOW()
    AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
    AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
    AND u.account_status = 'APPROVED'
    AND u.deleted_at IS NULL;

  SELECT COUNT(*)::integer
  INTO v_stale_count
  FROM public.scheduled_messages sm
  WHERE sm.status = 'PROCESSING'
    AND sm.meta_message_id IS NULL
    AND sm.lock_expires_at IS NOT NULL
    AND sm.lock_expires_at < NOW();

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

-- 8. Consistent tenant RLS (app_current_user_id()) + FORCE ROW LEVEL SECURITY across remaining tables
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE user_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE approval_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE user_notification_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE email_verifications FORCE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE user_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE email_delivery_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE account_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_business_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_connection_credentials FORCE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_onboarding_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE app_schema_migrations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_select_own ON users;
CREATE POLICY users_select_own ON users
  FOR SELECT USING (app_current_user_id() = id);

DROP POLICY IF EXISTS user_profiles_select_own ON user_profiles;
CREATE POLICY user_profiles_select_own ON user_profiles
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS user_roles_select_own ON user_roles;
CREATE POLICY user_roles_select_own ON user_roles
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS approval_requests_select_own ON approval_requests;
CREATE POLICY approval_requests_select_own ON approval_requests
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS user_notification_preferences_select_own ON user_notification_preferences;
CREATE POLICY user_notification_preferences_select_own ON user_notification_preferences
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS user_notification_preferences_update_own ON user_notification_preferences;
CREATE POLICY user_notification_preferences_update_own ON user_notification_preferences
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);
