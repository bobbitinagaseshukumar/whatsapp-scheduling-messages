-- ==============================================================================
-- Migration 0004: User Dashboard Profile Enhancements & Notification Preferences
-- Prompt 05/10 — Depends on 0001_extensions_and_enums.sql & 0002_authentication_tables.sql
-- ==============================================================================

-- 1. Optional display name on user_profiles so approved users can set a preferred display name
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS display_name VARCHAR(120) NULL;

-- 2. User notification preferences table with server/DB-enforced security alert lock
CREATE TABLE IF NOT EXISTS user_notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  email_security_alerts BOOLEAN NOT NULL DEFAULT TRUE CHECK (email_security_alerts = TRUE),
  email_account_activity BOOLEAN NOT NULL DEFAULT TRUE,
  email_delivery_notifications BOOLEAN NOT NULL DEFAULT FALSE,
  email_schedule_reminders BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_notification_preferences_updated_at ON user_notification_preferences;
CREATE TRIGGER trg_user_notification_preferences_updated_at
  BEFORE UPDATE ON user_notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target_created
  ON admin_audit_logs (target_user_id, created_at DESC)
  WHERE target_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
  ON user_sessions (user_id, revoked_at, expires_at DESC);

ALTER TABLE user_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_notification_preferences_select_own ON user_notification_preferences;
CREATE POLICY user_notification_preferences_select_own ON user_notification_preferences
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS user_notification_preferences_update_own ON user_notification_preferences;
CREATE POLICY user_notification_preferences_update_own ON user_notification_preferences
  FOR UPDATE USING (auth.uid() = user_id);
