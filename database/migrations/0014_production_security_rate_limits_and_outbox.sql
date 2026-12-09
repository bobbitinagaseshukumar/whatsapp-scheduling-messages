-- ==============================================================================
-- Migration 0014: Shared PostgreSQL Rate Limiting, Brevo Webhook Replay Guard &
--                 Reliable Email Outbox Queue
-- Depends on 0001..0013 (forward-only, zero destructive operations)
-- ==============================================================================

-- 1. Shared multi-instance API / Auth / OTP rate limiting buckets
CREATE TABLE IF NOT EXISTS api_rate_limit_buckets (
  bucket_key VARCHAR(200) PRIMARY KEY,
  scope VARCHAR(40) NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 1),
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limit_buckets_expires_at
  ON api_rate_limit_buckets (expires_at);

ALTER TABLE api_rate_limit_buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_rate_limit_buckets FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS api_rate_limit_buckets_deny_client ON api_rate_limit_buckets;
CREATE POLICY api_rate_limit_buckets_deny_client ON api_rate_limit_buckets
  FOR ALL USING (FALSE);

-- 2. Replay-resistant webhook event ledger (Brevo / future webhooks)
CREATE TABLE IF NOT EXISTS processed_webhook_events (
  provider VARCHAR(30) NOT NULL,
  event_key VARCHAR(160) NOT NULL,
  provider_message_id VARCHAR(200) NULL,
  event_status VARCHAR(60) NULL,
  event_timestamp TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, event_key)
);

CREATE INDEX IF NOT EXISTS idx_processed_webhook_events_created_at
  ON processed_webhook_events (created_at DESC);

ALTER TABLE processed_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_webhook_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS processed_webhook_events_deny_client ON processed_webhook_events;
CREATE POLICY processed_webhook_events_deny_client ON processed_webhook_events
  FOR ALL USING (FALSE);

-- 3. Persistent retryable email outbox queue (paired with email_delivery_logs)
CREATE TABLE IF NOT EXISTS email_outbox_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  recipient_email CITEXT NOT NULL,
  recipient_name VARCHAR(150) NULL,
  category VARCHAR(60) NOT NULL,
  subject VARCHAR(300) NOT NULL,
  html_content TEXT NOT NULL,
  text_content TEXT NOT NULL,
  dedupe_key VARCHAR(160) NULL,
  related_entity_type VARCHAR(60) NULL,
  related_entity_id UUID NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT NULL,
  provider_message_id VARCHAR(200) NULL,
  sent_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_email_outbox_jobs_dedupe_key
  ON email_outbox_jobs (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_outbox_jobs_pending
  ON email_outbox_jobs (status, next_attempt_at ASC)
  WHERE status IN ('PENDING', 'PROCESSING');

DROP TRIGGER IF EXISTS trg_email_outbox_jobs_updated_at ON email_outbox_jobs;
CREATE TRIGGER trg_email_outbox_jobs_updated_at
  BEFORE UPDATE ON email_outbox_jobs
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

ALTER TABLE email_outbox_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_outbox_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_outbox_jobs_deny_client ON email_outbox_jobs;
CREATE POLICY email_outbox_jobs_deny_client ON email_outbox_jobs
  FOR ALL USING (FALSE);
