-- ==============================================================================
-- Migration 0003: Admin Portal Enhancements, Status History & Audit Immutability
-- Prompt 04/10 — Depends on 0001_extensions_and_enums.sql & 0002_authentication_tables.sql
-- ==============================================================================

-- 1. Separate optional internal admin notes on approval_requests from user-facing decision reasons
ALTER TABLE approval_requests
  ADD COLUMN IF NOT EXISTS internal_note TEXT NULL;

-- 2. Add correlation request_id to admin_audit_logs for traceability
ALTER TABLE admin_audit_logs
  ADD COLUMN IF NOT EXISTS request_id VARCHAR(100) NULL;

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action
  ON admin_audit_logs (action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_request_id
  ON admin_audit_logs (request_id)
  WHERE request_id IS NOT NULL;

-- 3. Enforce append-only immutability on admin_audit_logs
CREATE OR REPLACE FUNCTION prevent_admin_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON admin_audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_admin_audit_log_mutation();

-- 4. Track explicit account status transitions for approval/suspension/reactivation validation
CREATE TABLE IF NOT EXISTS account_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  previous_status account_status_enum NOT NULL,
  new_status account_status_enum NOT NULL,
  changed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NULL,
  internal_note TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_account_status_history_changed CHECK (previous_status <> new_status)
);

CREATE INDEX IF NOT EXISTS idx_account_status_history_user_created
  ON account_status_history (user_id, created_at DESC);

ALTER TABLE account_status_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS account_status_history_deny_client ON account_status_history;
CREATE POLICY account_status_history_deny_client ON account_status_history
  FOR ALL USING (FALSE);
