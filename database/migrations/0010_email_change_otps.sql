-- ==============================================================================
-- Migration 0010: Two-Step OTP-Verified Account Email Changes
-- Depends on 0001-0009 (strictly additive; preserves existing data & RLS)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS email_change_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_email CITEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  invalidated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_change_otps_user_active
  ON email_change_otps (user_id, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

ALTER TABLE email_change_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_change_otps FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_change_otps_deny_client ON email_change_otps;
CREATE POLICY email_change_otps_deny_client ON email_change_otps
  FOR ALL USING (FALSE);
