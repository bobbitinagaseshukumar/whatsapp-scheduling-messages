-- ==============================================================================
-- Migration 0007: WhatsApp Message Templates, Campaigns, Scheduling & Delivery Attempts
-- Prompt 08/10 — Depends on 0001, 0002, 0005, and 0006 (Prompt 07A)
-- ==============================================================================

-- 0. Safe additive column on contacts for tracking verified 24-hour customer service window
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS last_inbound_message_at TIMESTAMPTZ NULL;

-- Align 0005 WhatsApp connection & WABA RLS policies with app_current_user_id()
-- (supports both Express transaction-local app.current_user_id GUC and Supabase JWT auth.uid())
DROP POLICY IF EXISTS whatsapp_business_accounts_select_own ON whatsapp_business_accounts;
CREATE POLICY whatsapp_business_accounts_select_own ON whatsapp_business_accounts
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS whatsapp_connections_select_own ON whatsapp_connections;
CREATE POLICY whatsapp_connections_select_own ON whatsapp_connections
  FOR SELECT USING (app_current_user_id() = user_id);

-- 1. Synced Meta WhatsApp Business message templates owned by user's WABA
CREATE TABLE IF NOT EXISTS whatsapp_message_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waba_account_id UUID NOT NULL REFERENCES whatsapp_business_accounts(id) ON DELETE CASCADE,
  meta_template_id VARCHAR(64) NOT NULL,
  name VARCHAR(200) NOT NULL,
  language VARCHAR(20) NOT NULL,
  category VARCHAR(50) NOT NULL,
  status VARCHAR(30) NOT NULL
    CHECK (status IN ('APPROVED', 'PENDING', 'REJECTED', 'PAUSED', 'DISABLED', 'IN_APPEAL')),
  components_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_wa_msg_templates_waba_meta UNIQUE (waba_account_id, meta_template_id)
);

DROP TRIGGER IF EXISTS trg_whatsapp_message_templates_updated_at ON whatsapp_message_templates;
CREATE TRIGGER trg_whatsapp_message_templates_updated_at
  BEFORE UPDATE ON whatsapp_message_templates
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_wa_msg_templates_user_status
  ON whatsapp_message_templates (user_id, status, LOWER(name));

CREATE INDEX IF NOT EXISTS idx_wa_msg_templates_waba_status
  ON whatsapp_message_templates (waba_account_id, status);

ALTER TABLE whatsapp_message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_message_templates FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS whatsapp_message_templates_select_own ON whatsapp_message_templates;
CREATE POLICY whatsapp_message_templates_select_own ON whatsapp_message_templates
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS whatsapp_message_templates_insert_own ON whatsapp_message_templates;
CREATE POLICY whatsapp_message_templates_insert_own ON whatsapp_message_templates
  FOR INSERT WITH CHECK (
    app_current_user_id() = user_id
    AND EXISTS (
      SELECT 1
      FROM whatsapp_business_accounts w
      WHERE w.id = waba_account_id AND w.user_id = app_current_user_id()
    )
  );

DROP POLICY IF EXISTS whatsapp_message_templates_update_own ON whatsapp_message_templates;
CREATE POLICY whatsapp_message_templates_update_own ON whatsapp_message_templates
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS whatsapp_message_templates_delete_own ON whatsapp_message_templates;
CREATE POLICY whatsapp_message_templates_delete_own ON whatsapp_message_templates
  FOR DELETE USING (app_current_user_id() = user_id);

-- 2. Authored message campaigns & saved drafts
CREATE TABLE IF NOT EXISTS message_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  whatsapp_connection_id UUID NULL REFERENCES whatsapp_connections(id) ON DELETE SET NULL,
  template_id UUID NULL REFERENCES whatsapp_message_templates(id) ON DELETE SET NULL,
  title VARCHAR(150) NULL,
  message_type VARCHAR(30) NOT NULL DEFAULT 'TEMPLATE'
    CHECK (message_type IN ('TEMPLATE', 'SESSION_TEXT')),
  message_body TEXT NULL,
  template_name VARCHAR(200) NULL,
  template_language VARCHAR(20) NULL,
  template_variables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  selected_tag_ids UUID[] NOT NULL DEFAULT '{}',
  target_contact_ids UUID[] NOT NULL DEFAULT '{}',
  schedule_mode VARCHAR(20) NOT NULL DEFAULT 'LATER'
    CHECK (schedule_mode IN ('DRAFT', 'NOW', 'LATER')),
  scheduled_for_utc TIMESTAMPTZ NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  status VARCHAR(30) NOT NULL DEFAULT 'DRAFT'
    CHECK (
      status IN (
        'DRAFT',
        'SCHEDULED',
        'PROCESSING',
        'PARTIALLY_COMPLETED',
        'SENT',
        'DELIVERED',
        'READ',
        'FAILED',
        'CANCELLED'
      )
    ),
  total_recipients INTEGER NOT NULL DEFAULT 0 CHECK (total_recipients >= 0),
  cancelled_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_message_campaigns_updated_at ON message_campaigns;
CREATE TRIGGER trg_message_campaigns_updated_at
  BEFORE UPDATE ON message_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_message_campaigns_user_created
  ON message_campaigns (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_message_campaigns_user_status_time
  ON message_campaigns (user_id, status, scheduled_for_utc DESC);

ALTER TABLE message_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_campaigns FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS message_campaigns_select_own ON message_campaigns;
CREATE POLICY message_campaigns_select_own ON message_campaigns
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS message_campaigns_insert_own ON message_campaigns;
CREATE POLICY message_campaigns_insert_own ON message_campaigns
  FOR INSERT WITH CHECK (
    app_current_user_id() = user_id
    AND (
      whatsapp_connection_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM whatsapp_connections wc
        WHERE wc.id = whatsapp_connection_id AND wc.user_id = app_current_user_id()
      )
    )
  );

DROP POLICY IF EXISTS message_campaigns_update_own ON message_campaigns;
CREATE POLICY message_campaigns_update_own ON message_campaigns
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS message_campaigns_delete_own_drafts ON message_campaigns;
CREATE POLICY message_campaigns_delete_own_drafts ON message_campaigns
  FOR DELETE USING (app_current_user_id() = user_id AND status = 'DRAFT');

-- 3. Individual scheduled & dispatchable per-recipient WhatsApp messages
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES message_campaigns(id) ON DELETE CASCADE,
  contact_id UUID NULL REFERENCES contacts(id) ON DELETE SET NULL,
  whatsapp_connection_id UUID NOT NULL REFERENCES whatsapp_connections(id),
  template_id UUID NULL REFERENCES whatsapp_message_templates(id) ON DELETE SET NULL,
  recipient_name VARCHAR(150) NOT NULL,
  recipient_phone_e164 VARCHAR(20) NOT NULL,
  consent_verified_at TIMESTAMPTZ NOT NULL,
  message_type VARCHAR(30) NOT NULL
    CHECK (message_type IN ('TEMPLATE', 'SESSION_TEXT')),
  rendered_body TEXT NOT NULL,
  template_name VARCHAR(200) NULL,
  template_language VARCHAR(20) NULL,
  template_variables_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  idempotency_key VARCHAR(128) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (
      status IN (
        'DRAFT',
        'SCHEDULED',
        'PROCESSING',
        'SENT',
        'DELIVERED',
        'READ',
        'FAILED',
        'CANCELLED'
      )
    ),
  scheduled_for_utc TIMESTAMPTZ NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  claimed_by VARCHAR(100) NULL,
  claimed_at TIMESTAMPTZ NULL,
  lock_expires_at TIMESTAMPTZ NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  next_retry_at TIMESTAMPTZ NULL,
  meta_message_id VARCHAR(128) NULL,
  failure_code VARCHAR(64) NULL,
  failure_reason TEXT NULL,
  sent_at TIMESTAMPTZ NULL,
  delivered_at TIMESTAMPTZ NULL,
  read_at TIMESTAMPTZ NULL,
  failed_at TIMESTAMPTZ NULL,
  cancelled_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_scheduled_messages_idempotency UNIQUE (idempotency_key),
  CONSTRAINT uq_scheduled_messages_campaign_phone UNIQUE (campaign_id, recipient_phone_e164),
  CONSTRAINT chk_scheduled_messages_retry_bounds
    CHECK (retry_count >= 0 AND max_retries >= 1 AND max_retries <= 5)
);

DROP TRIGGER IF EXISTS trg_scheduled_messages_updated_at ON scheduled_messages;
CREATE TRIGGER trg_scheduled_messages_updated_at
  BEFORE UPDATE ON scheduled_messages
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_user_status_time
  ON scheduled_messages (user_id, status, scheduled_for_utc DESC);

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due_claim
  ON scheduled_messages (scheduled_for_utc ASC)
  WHERE status = 'SCHEDULED';

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_campaign
  ON scheduled_messages (user_id, campaign_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_contact
  ON scheduled_messages (user_id, contact_id)
  WHERE contact_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_scheduled_messages_meta_id
  ON scheduled_messages (meta_message_id)
  WHERE meta_message_id IS NOT NULL;

ALTER TABLE scheduled_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_messages FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduled_messages_select_own ON scheduled_messages;
CREATE POLICY scheduled_messages_select_own ON scheduled_messages
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS scheduled_messages_insert_own ON scheduled_messages;
CREATE POLICY scheduled_messages_insert_own ON scheduled_messages
  FOR INSERT WITH CHECK (
    app_current_user_id() = user_id
    AND (
      contact_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM contacts c
        WHERE c.id = contact_id AND c.user_id = app_current_user_id()
      )
    )
    AND EXISTS (
      SELECT 1
      FROM whatsapp_connections wc
      WHERE wc.id = whatsapp_connection_id AND wc.user_id = app_current_user_id()
    )
  );

DROP POLICY IF EXISTS scheduled_messages_update_own ON scheduled_messages;
CREATE POLICY scheduled_messages_update_own ON scheduled_messages
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

-- 4. Internal worker delivery attempt records (strictly denied to client queries via RLS)
CREATE TABLE IF NOT EXISTS message_delivery_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scheduled_message_id UUID NOT NULL REFERENCES scheduled_messages(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL CHECK (attempt_number >= 1),
  worker_id VARCHAR(100) NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  outcome VARCHAR(30) NOT NULL
    CHECK (outcome IN ('ACCEPTED_BY_META', 'FAILED_RETRYABLE', 'FAILED_PERMANENT', 'BLOCKED_PRECHECK')),
  http_status INTEGER NULL,
  meta_message_id VARCHAR(128) NULL,
  error_code VARCHAR(64) NULL,
  error_message TEXT NULL,
  raw_response_sanitized JSONB NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_msg_delivery_attempts_msg_num UNIQUE (scheduled_message_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_msg_delivery_attempts_msg
  ON message_delivery_attempts (scheduled_message_id, attempt_number DESC);

CREATE INDEX IF NOT EXISTS idx_msg_delivery_attempts_user_time
  ON message_delivery_attempts (user_id, attempted_at DESC);

ALTER TABLE message_delivery_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_delivery_attempts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS message_delivery_attempts_deny_client ON message_delivery_attempts;
CREATE POLICY message_delivery_attempts_deny_client ON message_delivery_attempts
  FOR ALL USING (FALSE);
