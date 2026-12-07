-- ==============================================================================
-- Migration 0002: Authentication, OTP Verification, Sessions, Approval State & Audit
-- Prompt 03/10 — Depends on 0001_extensions_and_enums.sql
-- ==============================================================================

-- 1. Core user identity table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT NOT NULL,
  password_hash TEXT NOT NULL,
  account_status account_status_enum NOT NULL DEFAULT 'EMAIL_VERIFICATION_PENDING',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified_at TIMESTAMPTZ NULL,
  last_login_at TIMESTAMPTZ NULL,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_email_verified_consistent CHECK (
    (email_verified = FALSE AND email_verified_at IS NULL)
    OR (email_verified = TRUE AND email_verified_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_users_active_email
  ON users (email)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_users_account_status
  ON users (account_status)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

-- 2. User profiles (personal details & timezone)
CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(150) NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  country_code VARCHAR(10) NULL,
  phone_number VARCHAR(30) NULL,
  phone_e164 VARCHAR(35) NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  terms_accepted_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_profiles_user_id UNIQUE (user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_phone_e164
  ON user_profiles (phone_e164)
  WHERE phone_e164 IS NOT NULL;

DROP TRIGGER IF EXISTS trg_user_profiles_updated_at ON user_profiles;
CREATE TRIGGER trg_user_profiles_updated_at
  BEFORE UPDATE ON user_profiles
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

-- 3. Role assignments (public registration always assigns USER only)
CREATE TABLE IF NOT EXISTS user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role user_role_enum NOT NULL DEFAULT 'USER',
  assigned_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_user_roles_user_role UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON user_roles (role);

-- 4. Email verification OTPs (stores cryptographic hashes only)
CREATE TABLE IF NOT EXISTS email_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email CITEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  purpose VARCHAR(40) NOT NULL DEFAULT 'REGISTRATION',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  invalidated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_verifications_user_active
  ON email_verifications (user_id, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

-- 5. Password reset OTP tokens (stores cryptographic hashes only)
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ NULL,
  invalidated_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_active
  ON password_reset_tokens (user_id, created_at DESC)
  WHERE used_at IS NULL AND invalidated_at IS NULL;

-- 6. Administrator approval requests
CREATE TABLE IF NOT EXISTS approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decision_reason TEXT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_approval_no_self_review CHECK (reviewed_by IS NULL OR reviewed_by <> user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_approval_requests_pending_user
  ON approval_requests (user_id)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_approval_requests_status
  ON approval_requests (status, submitted_at DESC);

DROP TRIGGER IF EXISTS trg_approval_requests_updated_at ON approval_requests;
CREATE TRIGGER trg_approval_requests_updated_at
  BEFORE UPDATE ON approval_requests
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

-- 7. Durable multi-instance server sessions
CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token_hash TEXT NOT NULL,
  ip_address INET NULL,
  user_agent TEXT NULL,
  idle_expires_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_user_sessions_expiry_order CHECK (idle_expires_at <= expires_at)
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
  ON user_sessions (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
  ON user_sessions (expires_at);

-- 8. Security & administrative audit trail
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  target_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id UUID NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address INET NULL,
  user_agent TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor
  ON admin_audit_logs (actor_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
  ON admin_audit_logs (target_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
  ON admin_audit_logs (created_at DESC);

-- 9. Safe transactional email delivery metadata (no OTP plaintext or secrets)
CREATE TABLE IF NOT EXISTS email_delivery_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recipient_email CITEXT NOT NULL,
  category VARCHAR(60) NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'BREVO',
  provider_message_id VARCHAR(200) NULL,
  status VARCHAR(30) NOT NULL CHECK (status IN ('SENT', 'FAILED', 'NOT_CONFIGURED')),
  error_message TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_user_id
  ON email_delivery_logs (user_id, created_at DESC);

-- ==============================================================================
-- Supabase Row Level Security (Defense-in-Depth)
-- Express backend uses privileged server-side queries; direct client access to
-- OTPs, sessions, and audit logs is denied outright.
-- ==============================================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_delivery_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_select_own ON users;
CREATE POLICY users_select_own ON users
  FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS user_profiles_select_own ON user_profiles;
CREATE POLICY user_profiles_select_own ON user_profiles
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS user_roles_select_own ON user_roles;
CREATE POLICY user_roles_select_own ON user_roles
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS approval_requests_select_own ON approval_requests;
CREATE POLICY approval_requests_select_own ON approval_requests
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS email_verifications_deny_client ON email_verifications;
CREATE POLICY email_verifications_deny_client ON email_verifications
  FOR ALL USING (FALSE);

DROP POLICY IF EXISTS password_reset_tokens_deny_client ON password_reset_tokens;
CREATE POLICY password_reset_tokens_deny_client ON password_reset_tokens
  FOR ALL USING (FALSE);

DROP POLICY IF EXISTS user_sessions_deny_client ON user_sessions;
CREATE POLICY user_sessions_deny_client ON user_sessions
  FOR ALL USING (FALSE);

DROP POLICY IF EXISTS admin_audit_logs_deny_client ON admin_audit_logs;
CREATE POLICY admin_audit_logs_deny_client ON admin_audit_logs
  FOR ALL USING (FALSE);

DROP POLICY IF EXISTS email_delivery_logs_deny_client ON email_delivery_logs;
CREATE POLICY email_delivery_logs_deny_client ON email_delivery_logs
  FOR ALL USING (FALSE);
