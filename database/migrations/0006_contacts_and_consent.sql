-- ==============================================================================
-- Migration 0006: Multi-Tenant WhatsApp Contacts, Tags, Consent Audit & CSV Import
-- Prompt 07 / 07A — Depends on 0001_extensions_and_enums.sql & 0002_authentication_tables.sql
-- ==============================================================================

-- 0. Tenant identity resolver for PostgreSQL RLS across direct pg connections & Supabase JWTs
-- Reads transaction-local `app.current_user_id` set via set_config(..., true) by Express `pgPool`,
-- falling back to Supabase JWT claims (`request.jwt.claim.sub` / `request.jwt.claims->>'sub'`).
CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS UUID AS $$
DECLARE
  raw_user_id TEXT;
  raw_claims JSONB;
BEGIN
  raw_user_id := NULLIF(BTRIM(current_setting('app.current_user_id', true)), '');

  IF raw_user_id IS NULL THEN
    raw_user_id := NULLIF(BTRIM(current_setting('request.jwt.claim.sub', true)), '');
  END IF;

  IF raw_user_id IS NULL THEN
    BEGIN
      raw_claims := NULLIF(BTRIM(current_setting('request.jwt.claims', true)), '')::jsonb;
      IF raw_claims IS NOT NULL THEN
        raw_user_id := NULLIF(BTRIM(raw_claims ->> 'sub'), '');
      END IF;
    EXCEPTION WHEN OTHERS THEN
      raw_user_id := NULL;
    END;
  END IF;

  IF raw_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN raw_user_id::uuid;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

-- 1. User-owned WhatsApp contacts with E.164 normalization and consent snapshot
CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(150) NOT NULL,
  country_code VARCHAR(10) NOT NULL,
  phone_number VARCHAR(30) NOT NULL,
  phone_e164 VARCHAR(20) NOT NULL,
  email CITEXT NULL,
  company VARCHAR(150) NULL,
  notes TEXT NULL,
  validation_status VARCHAR(20) NOT NULL DEFAULT 'VALID'
    CHECK (validation_status IN ('VALID', 'INVALID')),
  validation_error TEXT NULL,
  consent_status VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN'
    CHECK (consent_status IN ('UNKNOWN', 'OPTED_IN', 'OPTED_OUT')),
  consent_source VARCHAR(100) NULL,
  consent_note TEXT NULL,
  consent_recorded_at TIMESTAMPTZ NULL,
  opt_out_at TIMESTAMPTZ NULL,
  opt_out_reason TEXT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contacts_user_phone_e164 UNIQUE (user_id, phone_e164)
);

DROP TRIGGER IF EXISTS trg_contacts_updated_at ON contacts;
CREATE TRIGGER trg_contacts_updated_at
  BEFORE UPDATE ON contacts
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_contacts_user_created
  ON contacts (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contacts_user_consent
  ON contacts (user_id, consent_status);

CREATE INDEX IF NOT EXISTS idx_contacts_user_validation
  ON contacts (user_id, validation_status);

CREATE INDEX IF NOT EXISTS idx_contacts_user_name_lower
  ON contacts (user_id, LOWER(full_name));

ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contacts_select_own ON contacts;
CREATE POLICY contacts_select_own ON contacts
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contacts_insert_own ON contacts;
CREATE POLICY contacts_insert_own ON contacts
  FOR INSERT WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contacts_update_own ON contacts;
CREATE POLICY contacts_update_own ON contacts
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contacts_delete_own ON contacts;
CREATE POLICY contacts_delete_own ON contacts
  FOR DELETE USING (app_current_user_id() = user_id);

-- 2. User-scoped contact tags
CREATE TABLE IF NOT EXISTS contact_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(60) NOT NULL,
  normalized_name VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contact_tags_user_normalized UNIQUE (user_id, normalized_name)
);

DROP TRIGGER IF EXISTS trg_contact_tags_updated_at ON contact_tags;
CREATE TRIGGER trg_contact_tags_updated_at
  BEFORE UPDATE ON contact_tags
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at_timestamp();

CREATE INDEX IF NOT EXISTS idx_contact_tags_user_id
  ON contact_tags (user_id, LOWER(name));

ALTER TABLE contact_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_tags FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_tags_select_own ON contact_tags;
CREATE POLICY contact_tags_select_own ON contact_tags
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_tags_insert_own ON contact_tags;
CREATE POLICY contact_tags_insert_own ON contact_tags
  FOR INSERT WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_tags_update_own ON contact_tags;
CREATE POLICY contact_tags_update_own ON contact_tags
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_tags_delete_own ON contact_tags;
CREATE POLICY contact_tags_delete_own ON contact_tags
  FOR DELETE USING (app_current_user_id() = user_id);

-- 3. Many-to-many join between contacts and tags (deleting a contact or tag removes assignments)
CREATE TABLE IF NOT EXISTS contact_tag_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES contact_tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_contact_tag_assignments_pair UNIQUE (contact_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_contact_tag_assignments_user_tag
  ON contact_tag_assignments (user_id, tag_id);

CREATE INDEX IF NOT EXISTS idx_contact_tag_assignments_user_contact
  ON contact_tag_assignments (user_id, contact_id);

ALTER TABLE contact_tag_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_tag_assignments FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_tag_assignments_select_own ON contact_tag_assignments;
CREATE POLICY contact_tag_assignments_select_own ON contact_tag_assignments
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_tag_assignments_insert_own ON contact_tag_assignments;
CREATE POLICY contact_tag_assignments_insert_own ON contact_tag_assignments
  FOR INSERT WITH CHECK (
    app_current_user_id() = user_id
    AND EXISTS (
      SELECT 1
      FROM contacts c
      WHERE c.id = contact_id AND c.user_id = app_current_user_id()
    )
    AND EXISTS (
      SELECT 1
      FROM contact_tags t
      WHERE t.id = tag_id AND t.user_id = app_current_user_id()
    )
  );

DROP POLICY IF EXISTS contact_tag_assignments_delete_own ON contact_tag_assignments;
CREATE POLICY contact_tag_assignments_delete_own ON contact_tag_assignments
  FOR DELETE USING (app_current_user_id() = user_id);

-- 4. Immutable WhatsApp messaging consent event audit trail
-- Historical snapshot design: contact_id stores the original contact UUID WITHOUT a
-- foreign key constraint (and without ON DELETE SET NULL / CASCADE) so deleting a contact
-- preserves complete consent audit history without triggering mutating UPDATEs on this table.
CREATE TABLE IF NOT EXISTS contact_consent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  contact_id UUID NOT NULL,
  contact_phone_e164 VARCHAR(20) NOT NULL,
  contact_name_snapshot VARCHAR(150) NULL,
  previous_status VARCHAR(20) NULL
    CHECK (previous_status IS NULL OR previous_status IN ('UNKNOWN', 'OPTED_IN', 'OPTED_OUT')),
  new_status VARCHAR(20) NOT NULL
    CHECK (new_status IN ('UNKNOWN', 'OPTED_IN', 'OPTED_OUT')),
  consent_source VARCHAR(100) NOT NULL,
  note_or_reason TEXT NULL,
  recorded_by_user_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent upgrade path if initial 0006 migration already ran with ON DELETE SET NULL FK
ALTER TABLE contact_consent_events
  DROP CONSTRAINT IF EXISTS contact_consent_events_contact_id_fkey,
  DROP CONSTRAINT IF EXISTS contact_consent_events_recorded_by_user_id_fkey,
  DROP CONSTRAINT IF EXISTS contact_consent_events_user_id_fkey,
  ADD COLUMN IF NOT EXISTS contact_name_snapshot VARCHAR(150) NULL;

ALTER TABLE contact_consent_events
  ADD CONSTRAINT contact_consent_events_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM contact_consent_events WHERE contact_id IS NULL) THEN
    ALTER TABLE contact_consent_events ALTER COLUMN contact_id SET NOT NULL;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION prevent_contact_consent_event_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'contact_consent_events is append-only and cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_contact_consent_events_immutable ON contact_consent_events;
CREATE TRIGGER trg_contact_consent_events_immutable
  BEFORE UPDATE OR DELETE ON contact_consent_events
  FOR EACH ROW
  EXECUTE FUNCTION prevent_contact_consent_event_mutation();

DROP INDEX IF EXISTS idx_contact_consent_events_contact;
CREATE INDEX IF NOT EXISTS idx_contact_consent_events_contact
  ON contact_consent_events (user_id, contact_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contact_consent_events_phone
  ON contact_consent_events (user_id, contact_phone_e164, created_at DESC);

ALTER TABLE contact_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_consent_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_consent_events_select_own ON contact_consent_events;
CREATE POLICY contact_consent_events_select_own ON contact_consent_events
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_consent_events_insert_own ON contact_consent_events;
CREATE POLICY contact_consent_events_insert_own ON contact_consent_events
  FOR INSERT WITH CHECK (app_current_user_id() = user_id);

-- 5. CSV contact import job tracking & partial failure reporting
CREATE TABLE IF NOT EXISTS contact_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
  status VARCHAR(30) NOT NULL DEFAULT 'PROCESSING'
    CHECK (status IN ('PROCESSING', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  created_count INTEGER NOT NULL DEFAULT 0,
  skipped_duplicate_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_rows_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_contact_import_jobs_user_created
  ON contact_import_jobs (user_id, created_at DESC);

ALTER TABLE contact_import_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_import_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS contact_import_jobs_select_own ON contact_import_jobs;
CREATE POLICY contact_import_jobs_select_own ON contact_import_jobs
  FOR SELECT USING (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_import_jobs_insert_own ON contact_import_jobs;
CREATE POLICY contact_import_jobs_insert_own ON contact_import_jobs
  FOR INSERT WITH CHECK (app_current_user_id() = user_id);

DROP POLICY IF EXISTS contact_import_jobs_update_own ON contact_import_jobs;
CREATE POLICY contact_import_jobs_update_own ON contact_import_jobs
  FOR UPDATE
  USING (app_current_user_id() = user_id)
  WITH CHECK (app_current_user_id() = user_id);
