-- ==============================================================================
-- Migration 0009: Firebase Auth Identity Mapping & Two-Step Password Change OTPs
-- Prompt 10B — Depends on 0001-0008 (strictly additive; preserves existing users)
-- ==============================================================================

-- 1. Map Firebase Auth UIDs safely onto existing PostgreSQL users without
--    altering UUID primary keys, roles, approval statuses, sessions, or RLS.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS firebase_uid TEXT NULL;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(32) NOT NULL DEFAULT 'LOCAL';

-- Existing PostgreSQL accounts retain their Argon2 password_hash; new Firebase-native
-- registrations may omit a redundant local password hash once linked to firebase_uid.
ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_credentials_present'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_credentials_present CHECK (
        password_hash IS NOT NULL OR firebase_uid IS NOT NULL
      );
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_users_auth_provider_valid'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT chk_users_auth_provider_valid CHECK (
        auth_provider IN ('LOCAL', 'FIREBASE', 'HYBRID')
      );
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_users_firebase_uid
  ON users (firebase_uid)
  WHERE firebase_uid IS NOT NULL AND deleted_at IS NULL;

-- 2. Dedicated hashed OTP table for verified two-step existing-password changes.
--    Plaintext OTPs are never stored; only HMAC-SHA256 digests are persisted.
CREATE TABLE IF NOT EXISTS password_change_otps (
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

CREATE INDEX IF NOT EXISTS idx_password_change_otps_user_active
  ON password_change_otps (user_id, created_at DESC)
  WHERE consumed_at IS NULL AND invalidated_at IS NULL;

ALTER TABLE password_change_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_change_otps FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS password_change_otps_deny_client ON password_change_otps;
CREATE POLICY password_change_otps_deny_client ON password_change_otps
  FOR ALL USING (FALSE);
