-- ==============================================================================
-- Migration 0013: Phase 1 Reversible Archiving, Non-Destructive FK Hardening &
--                 Monotonic Message Status History Protection
-- Depends on 0001..0012
-- ==============================================================================

-- 1. Add reversible archiving metadata to users and whatsapp_connections,
--    and updated_at audit tracking to email_delivery_logs
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_archived_by_fkey;
ALTER TABLE users
  ADD CONSTRAINT users_archived_by_fkey
  FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

UPDATE users
SET archived_at = deleted_at,
    archive_reason = COALESCE(archive_reason, 'Legacy archived user record')
WHERE deleted_at IS NOT NULL AND archived_at IS NULL;

ALTER TABLE whatsapp_connections
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by UUID NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

ALTER TABLE whatsapp_connections
  DROP CONSTRAINT IF EXISTS whatsapp_connections_archived_by_fkey;
ALTER TABLE whatsapp_connections
  ADD CONSTRAINT whatsapp_connections_archived_by_fkey
  FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE email_delivery_logs
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_email_delivery_logs_updated_at ON email_delivery_logs;
CREATE TRIGGER trg_email_delivery_logs_updated_at
  BEFORE UPDATE ON email_delivery_logs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

-- 2. Partial indexes for archived-record admin views & active user lookups
CREATE INDEX IF NOT EXISTS idx_users_archived_at
  ON users (archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_active_email
  ON users (email)
  WHERE archived_at IS NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_contacts_user_archived_at
  ON contacts (user_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_archived_at
  ON scheduled_messages (archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_user_archived_at
  ON scheduled_messages (user_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_message_campaigns_user_archived_at
  ON message_campaigns (user_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_approval_requests_archived_at
  ON approval_requests (archived_at DESC)
  WHERE archived_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_whatsapp_connections_user_archived_at
  ON whatsapp_connections (user_id, archived_at DESC)
  WHERE archived_at IS NOT NULL;

-- Ensure pending-approval uniqueness only constrains active (non-archived) pending requests
DROP INDEX IF EXISTS uidx_approval_requests_pending_user;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_approval_requests_pending_user
  ON approval_requests (user_id)
  WHERE status = 'PENDING' AND archived_at IS NULL;

-- 3. Align message_status_history schema with structured event metadata
--    NOTE: Do NOT UPDATE existing rows because trg_message_status_history_immutable blocks updates.
ALTER TABLE message_status_history
  ADD COLUMN IF NOT EXISTS event_source VARCHAR(40) NULL,
  ADD COLUMN IF NOT EXISTS provider_message_id VARCHAR(128) NULL,
  ADD COLUMN IF NOT EXISTS event_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS sanitized_event_data JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE message_status_history
  DROP CONSTRAINT IF EXISTS message_status_history_change_source_check;
ALTER TABLE message_status_history
  ADD CONSTRAINT message_status_history_change_source_check
  CHECK (
    change_source IN (
      'SCHEDULED',
      'USER_EDIT',
      'USER_CANCEL',
      'USER_RETRY',
      'USER_ARCHIVE',
      'USER_RESTORE',
      'WORKER_CLAIM',
      'WORKER_SEND',
      'META_WEBHOOK',
      'SYSTEM_BLOCK',
      'ADMIN_ARCHIVE',
      'ADMIN_RESTORE',
      'BACKFILL'
    )
  );

CREATE OR REPLACE FUNCTION sync_message_status_history_fields()
RETURNS TRIGGER AS $$
BEGIN
  NEW.change_source := COALESCE(NULLIF(BTRIM(NEW.change_source), ''), NULLIF(BTRIM(NEW.event_source), ''), 'SCHEDULED');
  NEW.event_source := COALESCE(NULLIF(BTRIM(NEW.event_source), ''), NEW.change_source);
  NEW.meta_message_id := COALESCE(NEW.meta_message_id, NEW.provider_message_id);
  NEW.provider_message_id := COALESCE(NEW.provider_message_id, NEW.meta_message_id);
  NEW.event_timestamp := COALESCE(NEW.event_timestamp, NEW.created_at, NOW());
  NEW.raw_metadata := COALESCE(NEW.raw_metadata, NEW.sanitized_event_data, '{}'::jsonb);
  NEW.sanitized_event_data := COALESCE(NEW.sanitized_event_data, NEW.raw_metadata, '{}'::jsonb);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_message_status_history_sync_fields ON message_status_history;
CREATE TRIGGER trg_message_status_history_sync_fields
  BEFORE INSERT ON message_status_history
  FOR EACH ROW
  EXECUTE FUNCTION sync_message_status_history_fields();

CREATE INDEX IF NOT EXISTS idx_message_status_history_msg_event_ts
  ON message_status_history (scheduled_message_id, event_timestamp ASC);

-- 4. Replace destructive ON DELETE CASCADE / SET NULL foreign keys on retained records with ON DELETE RESTRICT
ALTER TABLE account_status_history
  DROP CONSTRAINT IF EXISTS account_status_history_user_id_fkey,
  DROP CONSTRAINT IF EXISTS account_status_history_changed_by_fkey;
ALTER TABLE account_status_history
  ADD CONSTRAINT account_status_history_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT account_status_history_changed_by_fkey
    FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE admin_audit_logs
  DROP CONSTRAINT IF EXISTS admin_audit_logs_actor_user_id_fkey,
  DROP CONSTRAINT IF EXISTS admin_audit_logs_target_user_id_fkey,
  DROP CONSTRAINT IF EXISTS admin_audit_logs_archived_by_fkey;
ALTER TABLE admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_actor_user_id_fkey
    FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT admin_audit_logs_target_user_id_fkey
    FOREIGN KEY (target_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT admin_audit_logs_archived_by_fkey
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE approval_requests
  DROP CONSTRAINT IF EXISTS approval_requests_reviewed_by_fkey,
  DROP CONSTRAINT IF EXISTS approval_requests_archived_by_fkey;
ALTER TABLE approval_requests
  ADD CONSTRAINT approval_requests_reviewed_by_fkey
    FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT approval_requests_archived_by_fkey
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE contacts
  DROP CONSTRAINT IF EXISTS contacts_archived_by_fkey;
ALTER TABLE contacts
  ADD CONSTRAINT contacts_archived_by_fkey
  FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE contact_import_jobs
  DROP CONSTRAINT IF EXISTS contact_import_jobs_user_id_fkey;
ALTER TABLE contact_import_jobs
  ADD CONSTRAINT contact_import_jobs_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE email_delivery_logs
  DROP CONSTRAINT IF EXISTS email_delivery_logs_user_id_fkey;
ALTER TABLE email_delivery_logs
  ADD CONSTRAINT email_delivery_logs_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE inbound_whatsapp_messages
  DROP CONSTRAINT IF EXISTS inbound_whatsapp_messages_contact_id_fkey;
ALTER TABLE inbound_whatsapp_messages
  ADD CONSTRAINT inbound_whatsapp_messages_contact_id_fkey
  FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE RESTRICT;

ALTER TABLE message_status_history
  DROP CONSTRAINT IF EXISTS message_status_history_actor_user_id_fkey;
ALTER TABLE message_status_history
  ADD CONSTRAINT message_status_history_actor_user_id_fkey
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE whatsapp_business_accounts
  DROP CONSTRAINT IF EXISTS whatsapp_business_accounts_user_id_fkey;
ALTER TABLE whatsapp_business_accounts
  ADD CONSTRAINT whatsapp_business_accounts_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE whatsapp_connections
  DROP CONSTRAINT IF EXISTS whatsapp_connections_user_id_fkey,
  DROP CONSTRAINT IF EXISTS whatsapp_connections_waba_account_id_fkey;
ALTER TABLE whatsapp_connections
  ADD CONSTRAINT whatsapp_connections_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT whatsapp_connections_waba_account_id_fkey
    FOREIGN KEY (waba_account_id) REFERENCES whatsapp_business_accounts(id) ON DELETE RESTRICT;

ALTER TABLE whatsapp_message_templates
  DROP CONSTRAINT IF EXISTS whatsapp_message_templates_user_id_fkey,
  DROP CONSTRAINT IF EXISTS whatsapp_message_templates_waba_account_id_fkey;
ALTER TABLE whatsapp_message_templates
  ADD CONSTRAINT whatsapp_message_templates_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT whatsapp_message_templates_waba_account_id_fkey
    FOREIGN KEY (waba_account_id) REFERENCES whatsapp_business_accounts(id) ON DELETE RESTRICT;

ALTER TABLE message_campaigns
  DROP CONSTRAINT IF EXISTS message_campaigns_whatsapp_connection_id_fkey,
  DROP CONSTRAINT IF EXISTS message_campaigns_template_id_fkey,
  DROP CONSTRAINT IF EXISTS message_campaigns_archived_by_fkey;
ALTER TABLE message_campaigns
  ADD CONSTRAINT message_campaigns_whatsapp_connection_id_fkey
    FOREIGN KEY (whatsapp_connection_id) REFERENCES whatsapp_connections(id) ON DELETE RESTRICT,
  ADD CONSTRAINT message_campaigns_template_id_fkey
    FOREIGN KEY (template_id) REFERENCES whatsapp_message_templates(id) ON DELETE RESTRICT,
  ADD CONSTRAINT message_campaigns_archived_by_fkey
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE scheduled_messages
  DROP CONSTRAINT IF EXISTS scheduled_messages_contact_id_fkey,
  DROP CONSTRAINT IF EXISTS scheduled_messages_whatsapp_connection_id_fkey,
  DROP CONSTRAINT IF EXISTS scheduled_messages_template_id_fkey,
  DROP CONSTRAINT IF EXISTS scheduled_messages_archived_by_fkey;
ALTER TABLE scheduled_messages
  ADD CONSTRAINT scheduled_messages_contact_id_fkey
    FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE RESTRICT,
  ADD CONSTRAINT scheduled_messages_whatsapp_connection_id_fkey
    FOREIGN KEY (whatsapp_connection_id) REFERENCES whatsapp_connections(id) ON DELETE RESTRICT,
  ADD CONSTRAINT scheduled_messages_template_id_fkey
    FOREIGN KEY (template_id) REFERENCES whatsapp_message_templates(id) ON DELETE RESTRICT,
  ADD CONSTRAINT scheduled_messages_archived_by_fkey
    FOREIGN KEY (archived_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_user_id_fkey;
ALTER TABLE user_profiles
  ADD CONSTRAINT user_profiles_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE user_roles
  DROP CONSTRAINT IF EXISTS user_roles_user_id_fkey,
  DROP CONSTRAINT IF EXISTS user_roles_assigned_by_fkey;
ALTER TABLE user_roles
  ADD CONSTRAINT user_roles_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT user_roles_assigned_by_fkey
    FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE user_notification_preferences
  DROP CONSTRAINT IF EXISTS user_notification_preferences_user_id_fkey;
ALTER TABLE user_notification_preferences
  ADD CONSTRAINT user_notification_preferences_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

-- 5. Permanent delete protection triggers & RLS policy cleanup on retained entities
CREATE OR REPLACE FUNCTION prevent_permanent_history_delete()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION '% permanent history record cannot be deleted; use reversible archiving instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_users_no_delete ON users;
CREATE TRIGGER trg_users_no_delete
  BEFORE DELETE ON users
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_contacts_no_delete ON contacts;
CREATE TRIGGER trg_contacts_no_delete
  BEFORE DELETE ON contacts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_whatsapp_business_accounts_no_delete ON whatsapp_business_accounts;
CREATE TRIGGER trg_whatsapp_business_accounts_no_delete
  BEFORE DELETE ON whatsapp_business_accounts
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_whatsapp_connections_no_delete ON whatsapp_connections;
CREATE TRIGGER trg_whatsapp_connections_no_delete
  BEFORE DELETE ON whatsapp_connections
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_message_campaigns_no_delete ON message_campaigns;
CREATE TRIGGER trg_message_campaigns_no_delete
  BEFORE DELETE ON message_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_account_status_history_no_delete ON account_status_history;
CREATE TRIGGER trg_account_status_history_no_delete
  BEFORE DELETE ON account_status_history
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_email_delivery_logs_no_delete ON email_delivery_logs;
CREATE TRIGGER trg_email_delivery_logs_no_delete
  BEFORE DELETE ON email_delivery_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

DROP TRIGGER IF EXISTS trg_inbound_whatsapp_messages_no_delete ON inbound_whatsapp_messages;
CREATE TRIGGER trg_inbound_whatsapp_messages_no_delete
  BEFORE DELETE ON inbound_whatsapp_messages
  FOR EACH ROW
  EXECUTE FUNCTION prevent_permanent_history_delete();

-- Remove permissive client DELETE RLS policies on retained tables
DROP POLICY IF EXISTS contacts_delete_own ON contacts;
DROP POLICY IF EXISTS message_campaigns_delete_own_drafts ON message_campaigns;
DROP POLICY IF EXISTS whatsapp_message_templates_delete_own ON whatsapp_message_templates;

-- 6. Harden SQL scheduler functions against archived users, campaigns, messages & contacts
CREATE OR REPLACE FUNCTION scheduler_internal.claim_due_jobs(
  p_worker_id TEXT,
  p_limit INTEGER DEFAULT 10
)
RETURNS TABLE(
  scheduled_message_id UUID,
  user_id UUID,
  idempotency_key VARCHAR(128),
  scheduled_for_utc TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'scheduler_internal', 'pg_temp'
AS $function$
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
    JOIN public.message_campaigns mc ON mc.id = sm.campaign_id
    JOIN public.users u ON u.id = sm.user_id
    WHERE sm.status = 'SCHEDULED'
      AND sm.archived_at IS NULL
      AND mc.archived_at IS NULL
      AND sm.meta_message_id IS NULL
      AND sm.scheduled_for_utc <= NOW()
      AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
      AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
      AND u.account_status = 'APPROVED'
      AND u.archived_at IS NULL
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
      event_source,
      event_timestamp,
      raw_metadata,
      sanitized_event_data
    )
    SELECT
      upd.user_id,
      upd.id,
      'SCHEDULED',
      'PROCESSING',
      'WORKER_CLAIM',
      'WORKER_CLAIM',
      NOW(),
      jsonb_build_object('workerId', v_worker),
      jsonb_build_object('workerId', v_worker)
    FROM upd
  ),
  camp_upd AS (
    UPDATE public.message_campaigns mc
    SET status = 'PROCESSING'
    WHERE mc.id IN (SELECT DISTINCT upd.campaign_id FROM upd)
      AND mc.status = 'SCHEDULED'
      AND mc.archived_at IS NULL
    RETURNING mc.id
  )
  SELECT upd.id, upd.user_id, upd.idempotency_key, upd.scheduled_for_utc
  FROM upd
  ORDER BY upd.scheduled_for_utc ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION scheduler_internal.begin_job_execution(
  p_scheduled_message_id UUID,
  p_worker_id TEXT
)
RETURNS TABLE(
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
SET search_path TO 'public', 'scheduler_internal', 'pg_temp'
AS $function$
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
    sm.archived_at AS message_archived_at,
    mc.archived_at AS campaign_archived_at,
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
    COALESCE(u.archived_at, u.deleted_at) AS user_deleted_at,
    wc.connection_status,
    COALESCE(wc.archived_at, wc.disconnected_at) AS connection_disconnected_at,
    wc.phone_number_id,
    wcc.encrypted_access_token,
    wcc.token_iv,
    wcc.token_auth_tag,
    wcc.key_version,
    (c.id IS NOT NULL) AS contact_exists,
    (COALESCE(c.is_active, FALSE) AND c.archived_at IS NULL) AS contact_is_active,
    c.archived_at AS contact_archived_at,
    c.validation_status AS contact_validation_status,
    c.consent_status AS contact_consent_status,
    c.last_inbound_message_at AS contact_last_inbound_at,
    tpl.status AS template_status,
    tpl.waba_account_id AS template_waba_account_id,
    wc.waba_account_id AS conn_waba_account_id
  INTO v_row
  FROM public.scheduled_messages sm
  JOIN public.message_campaigns mc ON mc.id = sm.campaign_id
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

  IF v_row.message_archived_at IS NOT NULL OR v_row.campaign_archived_at IS NOT NULL THEN
    v_block_code := 'MESSAGE_ARCHIVED';
    v_block_reason := 'Scheduled message or campaign was archived before dispatch.';
  ELSIF v_row.user_account_status <> 'APPROVED' OR v_row.user_deleted_at IS NOT NULL THEN
    v_block_code := 'ACCOUNT_NOT_APPROVED';
    v_block_reason := 'Sender workspace account is archived, suspended, or not approved.';
  ELSIF v_row.connection_status <> 'CONNECTED'
     OR v_row.connection_disconnected_at IS NOT NULL
     OR v_row.encrypted_access_token IS NULL
     OR v_row.token_iv IS NULL
     OR v_row.token_auth_tag IS NULL
     OR v_row.key_version IS NULL THEN
    v_block_code := 'CONNECTION_INACTIVE';
    v_block_reason := 'WhatsApp Business connection or encrypted credentials are no longer active.';
  ELSIF NOT v_row.contact_exists OR NOT v_row.contact_is_active THEN
    v_block_code := 'CONTACT_INACTIVE';
    v_block_reason := CASE
      WHEN v_row.contact_archived_at IS NOT NULL THEN 'Recipient contact is archived and cannot receive scheduled messages.'
      ELSE 'Recipient contact was archived or deactivated.'
    END;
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

    INSERT INTO public.message_status_history (
      user_id,
      scheduled_message_id,
      previous_status,
      new_status,
      change_source,
      event_source,
      event_timestamp,
      failure_code,
      failure_reason,
      raw_metadata,
      sanitized_event_data
    )
    VALUES (
      v_row.user_id,
      v_row.id,
      v_row.status,
      'FAILED',
      'SYSTEM_BLOCK',
      'SYSTEM_BLOCK',
      NOW(),
      v_block_code,
      v_block_reason,
      jsonb_build_object('workerId', v_worker, 'attemptNumber', v_next_attempt),
      jsonb_build_object('workerId', v_worker, 'attemptNumber', v_next_attempt)
    );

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
$function$;

-- ---------------------------------------------------------------------------
-- 7. Keep trigger_edge_dispatcher() idle for archived or unapproved jobs
-- ---------------------------------------------------------------------------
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
  JOIN public.message_campaigns mc ON mc.id = sm.campaign_id
  JOIN public.users u ON u.id = sm.user_id
  WHERE sm.status = 'SCHEDULED'
    AND sm.archived_at IS NULL
    AND mc.archived_at IS NULL
    AND sm.meta_message_id IS NULL
    AND sm.scheduled_for_utc <= NOW()
    AND (sm.next_retry_at IS NULL OR sm.next_retry_at <= NOW())
    AND (sm.lock_expires_at IS NULL OR sm.lock_expires_at < NOW())
    AND u.account_status = 'APPROVED'
    AND u.archived_at IS NULL
    AND u.deleted_at IS NULL;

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
