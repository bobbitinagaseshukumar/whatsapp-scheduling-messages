-- ==============================================================================
-- Migration 0011: Admin Login Mandatory OTPs, Platform Storage Controls & Safe Purges
-- Depends on 0001-0010 (preserves existing data, RLS, and n8n isolation)
-- ==============================================================================

-- 1. Mandatory two-step login OTP verification table for ADMIN / SUPER_ADMIN sign-ins
CREATE TABLE IF NOT EXISTS admin_login_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  invalidated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_login_otps_user_active
  ON admin_login_otps (user_id, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

ALTER TABLE admin_login_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_login_otps FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_login_otps_deny_client ON admin_login_otps;
CREATE POLICY admin_login_otps_deny_client ON admin_login_otps
  FOR ALL USING (FALSE);

-- 2. Platform governance settings (including audit logging pause/block toggle for storage control)
CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(100) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at
  BEFORE UPDATE ON platform_settings
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

INSERT INTO platform_settings (key, value)
VALUES ('audit_logging_enabled', '{"enabled": true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE platform_settings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_settings_deny_client ON platform_settings;
CREATE POLICY platform_settings_deny_client ON platform_settings
  FOR ALL USING (FALSE);

-- 3. Allow controlled administrator audit log deletion while preserving tamper-proof immutability,
--    and skip routine audit inserts cleanly whenever audit logging is blocked to reduce storage.
CREATE OR REPLACE FUNCTION prevent_admin_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.allow_audit_prune', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'admin_audit_logs is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION skip_blocked_admin_audit_log_insert()
RETURNS TRIGGER AS $$
BEGIN
  IF current_setting('app.force_audit_log', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.platform_settings
    WHERE key = 'audit_logging_enabled'
      AND COALESCE((value ->> 'enabled')::boolean, TRUE) = FALSE
  ) THEN
    RETURN NULL;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_skip_when_blocked ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_skip_when_blocked
  BEFORE INSERT ON admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION skip_blocked_admin_audit_log_insert();

-- 4. Allow administrator hard-deletion of blocked/unwanted user data while protecting contact consent logs
CREATE OR REPLACE FUNCTION prevent_contact_consent_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.allow_admin_user_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'contact_consent_events is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

-- 5. Enforce APPROVED account status during cloud cron job claiming so blocked users never send messages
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
