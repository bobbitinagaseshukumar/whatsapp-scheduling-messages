-- ==============================================================================
-- Migration 0005: Official Meta WhatsApp Business Connections & Encrypted Tokens
-- Prompt 06/10 — Depends on 0001_extensions_and_enums.sql & 0002_authentication_tables.sql
--
-- Tenant & Initial Connection Policy:
--   - Enforces strict per-user ownership on every WhatsApp Business Account and phone connection.
--   - Enforces 1 active WhatsApp phone connection per approved user in Prompt 06
--     (idx_wa_connections_active_user_unique) while retaining disconnected history rows and
--     schema support for future multi-number expansion.
--   - Prevents the same Meta phone_number_id from being actively linked across multiple users
--     or duplicated simultaneously (idx_wa_connections_active_phone_unique).
--   - Isolates AES-256-GCM encrypted OAuth tokens in whatsapp_connection_credentials with
--     RLS USING (FALSE) so browser/client queries can never access ciphertexts or IVs.
-- ==============================================================================

-- 1. Authorized Meta WhatsApp Business Accounts (WABA) owned by approved users
CREATE TABLE IF NOT EXISTS whatsapp_business_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waba_id VARCHAR(64) NOT NULL,
  business_id VARCHAR(64) NULL,
  business_name VARCHAR(200) NOT NULL,
  verification_status VARCHAR(60) NOT NULL DEFAULT 'UNKNOWN',
  account_review_status VARCHAR(60) NOT NULL DEFAULT 'UNKNOWN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_whatsapp_business_accounts_user_waba UNIQUE (user_id, waba_id)
);

DROP TRIGGER IF EXISTS trg_whatsapp_business_accounts_updated_at ON whatsapp_business_accounts;
CREATE TRIGGER trg_whatsapp_business_accounts_updated_at
  BEFORE UPDATE ON whatsapp_business_accounts
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_whatsapp_business_accounts_user_id
  ON whatsapp_business_accounts (user_id);

ALTER TABLE whatsapp_business_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_business_accounts_select_own ON whatsapp_business_accounts;
CREATE POLICY whatsapp_business_accounts_select_own ON whatsapp_business_accounts
  FOR SELECT USING (auth.uid() = user_id);

-- 2. User WhatsApp Business Phone Connections (non-secret metadata only)
CREATE TABLE IF NOT EXISTS whatsapp_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waba_account_id UUID NOT NULL REFERENCES whatsapp_business_accounts(id) ON DELETE CASCADE,
  meta_business_id VARCHAR(64) NULL,
  waba_id VARCHAR(64) NOT NULL,
  phone_number_id VARCHAR(64) NOT NULL,
  display_phone_number VARCHAR(35) NOT NULL,
  verified_name VARCHAR(200) NOT NULL,
  business_display_name VARCHAR(200) NOT NULL,
  code_verification_status VARCHAR(60) NULL,
  quality_rating VARCHAR(40) NULL,
  connection_status VARCHAR(30) NOT NULL DEFAULT 'CONNECTED'
    CHECK (connection_status IN ('CONNECTED', 'EXPIRED', 'ERROR', 'DISCONNECTED')),
  status_reason TEXT NULL,
  token_expires_at TIMESTAMPTZ NULL,
  last_verified_at TIMESTAMPTZ NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  disconnected_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_whatsapp_connections_updated_at ON whatsapp_connections;
CREATE TRIGGER trg_whatsapp_connections_updated_at
  BEFORE UPDATE ON whatsapp_connections
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_whatsapp_connections_user_id
  ON whatsapp_connections (user_id, created_at DESC);

-- Prevent duplicate active connections for the same Meta phone_number_id across all tenants
CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_connections_active_phone_unique
  ON whatsapp_connections (phone_number_id)
  WHERE disconnected_at IS NULL;

-- Initial Prompt 06 policy: 1 active connection per approved user (historical rows preserved)
CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_connections_active_user_unique
  ON whatsapp_connections (user_id)
  WHERE disconnected_at IS NULL;

ALTER TABLE whatsapp_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_connections_select_own ON whatsapp_connections;
CREATE POLICY whatsapp_connections_select_own ON whatsapp_connections
  FOR SELECT USING (auth.uid() = user_id);

-- 3. Backend-only Encrypted OAuth Credentials (strictly isolated from client queries & RLS)
CREATE TABLE IF NOT EXISTS whatsapp_connection_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id UUID NOT NULL UNIQUE REFERENCES whatsapp_connections(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  encrypted_access_token TEXT NOT NULL,
  token_iv TEXT NOT NULL,
  token_auth_tag TEXT NOT NULL,
  key_version VARCHAR(32) NOT NULL DEFAULT 'v1',
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  token_expires_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_whatsapp_connection_credentials_updated_at ON whatsapp_connection_credentials;
CREATE TRIGGER trg_whatsapp_connection_credentials_updated_at
  BEFORE UPDATE ON whatsapp_connection_credentials
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_wa_connection_credentials_user_id
  ON whatsapp_connection_credentials (user_id);

ALTER TABLE whatsapp_connection_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_connection_credentials_deny_client ON whatsapp_connection_credentials;
CREATE POLICY whatsapp_connection_credentials_deny_client ON whatsapp_connection_credentials
  FOR ALL USING (FALSE);

-- 4. Single-use Meta Embedded Signup Onboarding Sessions (prevents replay & cross-user confusion)
CREATE TABLE IF NOT EXISTS whatsapp_onboarding_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state_nonce_hash TEXT NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'INITIATED'
    CHECK (status IN ('INITIATED', 'COMPLETED', 'FAILED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wa_onboarding_sessions_user_active
  ON whatsapp_onboarding_sessions (user_id, expires_at DESC);

ALTER TABLE whatsapp_onboarding_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_onboarding_sessions_deny_client ON whatsapp_onboarding_sessions;
CREATE POLICY whatsapp_onboarding_sessions_deny_client ON whatsapp_onboarding_sessions
  FOR ALL USING (FALSE);
