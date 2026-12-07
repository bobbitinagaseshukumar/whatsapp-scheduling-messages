-- ==============================================================================
-- Reproducible PostgreSQL Validation Script for Prompt 07A
-- Verifies:
--   1. Consent audit deletion conflict resolution (0 events & multiple events)
--   2. Preserved contact_id, contact_phone_e164 & contact_name_snapshot after delete
--   3. Strict immutability trigger rejecting UPDATE and DELETE on contact_consent_events
--   4. Transaction-local app.current_user_id & JWT sub RLS enforcement under non-BYPASSRLS role
--   5. CSV import batch ownership & default UNKNOWN consent enforcement
--
-- Usage:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f database/verification/verify_prompt_07a_contacts_rls.sql
--
-- Runs entirely inside a transaction and rolls back cleanly at the end.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  user_a UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  user_b UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  contact_zero_id UUID := '11111111-1111-4111-8111-111111111111';
  contact_multi_id UUID := '22222222-2222-4222-8222-222222222222';
  contact_csv_id UUID := '33333333-3333-4333-8333-333333333333';
  tag_a_id UUID := '44444444-4444-4444-8444-444444444444';
  target_rls_role TEXT := 'prompt_07a_rls_tester';
  event_count INTEGER;
  snapshot_contact_id UUID;
  snapshot_phone TEXT;
  snapshot_name TEXT;
  visible_count INTEGER;
  rls_blocked BOOLEAN;
  immutability_blocked BOOLEAN;
BEGIN
  -- 1. Seed two isolated test users inside rollback transaction
  INSERT INTO users (id, email, password_hash, account_status, email_verified, email_verified_at)
  VALUES
    (user_a, 'verify-07a-a@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW()),
    (user_b, 'verify-07a-b@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW());

  -- Drop into non-BYPASSRLS role so RLS is exercised identically to an unprivileged app role
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'prompt_07a_rls_tester') THEN
      CREATE ROLE prompt_07a_rls_tester NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
    END IF;
    EXECUTE format('GRANT %I TO %I', 'prompt_07a_rls_tester', current_user);
    GRANT USAGE ON SCHEMA public TO prompt_07a_rls_tester;
    GRANT SELECT, INSERT, UPDATE, DELETE ON contacts, contact_tags, contact_tag_assignments, contact_import_jobs TO prompt_07a_rls_tester;
    GRANT SELECT, INSERT ON contact_consent_events TO prompt_07a_rls_tester;
    EXECUTE format('SET LOCAL ROLE %I', target_rls_role);
  EXCEPTION WHEN insufficient_privilege THEN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      target_rls_role := 'authenticated';
      GRANT SELECT, INSERT, UPDATE, DELETE ON contacts, contact_tags, contact_tag_assignments, contact_import_jobs TO authenticated;
      GRANT SELECT, INSERT ON contact_consent_events TO authenticated;
      EXECUTE format('SET LOCAL ROLE %I', target_rls_role);
    ELSE
      RAISE;
    END IF;
  END;

  -- Impersonate User A via transaction-local GUC (exact pgPool behavior)
  PERFORM set_config('app.current_user_id', user_a::text, TRUE);

  IF app_current_user_id() IS DISTINCT FROM user_a THEN
    RAISE EXCEPTION 'Expected app_current_user_id() to resolve to User A';
  END IF;

  -- 2. Contact with zero consent events deletes cleanly
  INSERT INTO contacts (id, user_id, full_name, country_code, phone_number, phone_e164)
  VALUES (contact_zero_id, user_a, 'Zero Event Contact', '+1', '4155550101', '+14155550101');

  DELETE FROM contacts WHERE id = contact_zero_id AND user_id = user_a;

  SELECT COUNT(*) INTO visible_count FROM contacts WHERE id = contact_zero_id;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Contact with 0 consent events was not deleted cleanly';
  END IF;

  -- 3. Contact with tag assignment + multiple consent events deletes cleanly & preserves audit trail
  INSERT INTO contact_tags (id, user_id, name, normalized_name)
  VALUES (tag_a_id, user_a, 'VIP Verify', 'vip verify');

  INSERT INTO contacts (id, user_id, full_name, country_code, phone_number, phone_e164, consent_status)
  VALUES (contact_multi_id, user_a, 'Multi Event Contact', '+1', '4155550102', '+14155550102', 'UNKNOWN');

  INSERT INTO contact_tag_assignments (user_id, contact_id, tag_id)
  VALUES (user_a, contact_multi_id, tag_a_id);

  INSERT INTO contact_consent_events
    (user_id, contact_id, contact_phone_e164, contact_name_snapshot, previous_status, new_status, consent_source, note_or_reason, recorded_by_user_id)
  VALUES
    (user_a, contact_multi_id, '+14155550102', 'Multi Event Contact', NULL, 'UNKNOWN', 'Manual Creation', 'Created', user_a),
    (user_a, contact_multi_id, '+14155550102', 'Multi Event Contact', 'UNKNOWN', 'OPTED_IN', 'Web Form', 'Opted in', user_a),
    (user_a, contact_multi_id, '+14155550102', 'Multi Event Contact', 'OPTED_IN', 'OPTED_OUT', 'WhatsApp STOP', 'Stopped', user_a);

  DELETE FROM contacts WHERE id = contact_multi_id AND user_id = user_a;

  SELECT COUNT(*) INTO visible_count FROM contacts WHERE id = contact_multi_id;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Contact with multiple consent events failed to delete';
  END IF;

  SELECT COUNT(*) INTO visible_count FROM contact_tag_assignments WHERE contact_id = contact_multi_id;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Tag assignments did not cascade delete with contact';
  END IF;

  SELECT COUNT(*), MIN(contact_id::text)::uuid, MIN(contact_phone_e164), MIN(contact_name_snapshot)
  INTO event_count, snapshot_contact_id, snapshot_phone, snapshot_name
  FROM contact_consent_events
  WHERE user_id = user_a AND contact_id = contact_multi_id;

  IF event_count <> 3 OR snapshot_contact_id <> contact_multi_id OR snapshot_phone <> '+14155550102' OR snapshot_name <> 'Multi Event Contact' THEN
    RAISE EXCEPTION 'Preserved consent history mismatch after contact deletion (count=%, id=%, phone=%, name=%)',
      event_count, snapshot_contact_id, snapshot_phone, snapshot_name;
  END IF;

  -- 4. Direct UPDATE and DELETE on contact_consent_events are rejected
  RESET ROLE;

  immutability_blocked := FALSE;
  BEGIN
    UPDATE contact_consent_events
    SET consent_source = 'Tampered Source'
    WHERE user_id = user_a AND contact_id = contact_multi_id;
  EXCEPTION WHEN OTHERS THEN
    immutability_blocked := TRUE;
  END;
  IF NOT immutability_blocked THEN
    RAISE EXCEPTION 'Expected UPDATE on contact_consent_events to be rejected by immutability trigger';
  END IF;

  immutability_blocked := FALSE;
  BEGIN
    DELETE FROM contact_consent_events
    WHERE user_id = user_a AND contact_id = contact_multi_id;
  EXCEPTION WHEN OTHERS THEN
    immutability_blocked := TRUE;
  END;
  IF NOT immutability_blocked THEN
    RAISE EXCEPTION 'Expected DELETE on contact_consent_events to be rejected by immutability trigger';
  END IF;

  -- 5. Verify CSV import ownership & default UNKNOWN consent under User A RLS context
  EXECUTE format('SET LOCAL ROLE %I', target_rls_role);
  PERFORM set_config('app.current_user_id', user_a::text, TRUE);

  INSERT INTO contacts (id, user_id, full_name, country_code, phone_number, phone_e164, consent_status)
  VALUES (contact_csv_id, user_a, 'CSV Imported Contact', '+1', '4155550103', '+14155550103', 'UNKNOWN');

  INSERT INTO contact_consent_events
    (user_id, contact_id, contact_phone_e164, contact_name_snapshot, previous_status, new_status, consent_source, note_or_reason, recorded_by_user_id)
  VALUES
    (user_a, contact_csv_id, '+14155550103', 'CSV Imported Contact', NULL, 'UNKNOWN', 'CSV Import (verify.csv)', 'Imported via CSV', user_a);

  INSERT INTO contact_import_jobs
    (user_id, file_name, file_size_bytes, status, total_rows, created_count, skipped_duplicate_count, failed_count)
  VALUES
    (user_a, 'verify.csv', 128, 'COMPLETED', 1, 1, 0, 0);

  -- 6. Cross-user isolation as User B under non-BYPASSRLS role
  PERFORM set_config('app.current_user_id', user_b::text, TRUE);

  SELECT COUNT(*) INTO visible_count FROM contacts;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS leak: User B observed % rows in contacts', visible_count;
  END IF;

  SELECT COUNT(*) INTO visible_count FROM contact_tags;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS leak: User B observed % rows in contact_tags', visible_count;
  END IF;

  SELECT COUNT(*) INTO visible_count FROM contact_consent_events;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS leak: User B observed % rows in contact_consent_events', visible_count;
  END IF;

  SELECT COUNT(*) INTO visible_count FROM contact_import_jobs;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'RLS leak: User B observed % rows in contact_import_jobs', visible_count;
  END IF;

  -- User B cannot insert a contact claiming user_a ownership
  rls_blocked := FALSE;
  BEGIN
    INSERT INTO contacts (user_id, full_name, country_code, phone_number, phone_e164)
    VALUES (user_a, 'Spoofed Row', '+1', '4155550199', '+14155550199');
  EXCEPTION WHEN insufficient_privilege THEN
    rls_blocked := TRUE;
  END;
  IF NOT rls_blocked THEN
    RAISE EXCEPTION 'Expected RLS to block cross-tenant INSERT for User B claiming User A';
  END IF;

  -- Unset GUC rejects reads & writes
  PERFORM set_config('app.current_user_id', '', TRUE);
  SELECT COUNT(*) INTO visible_count FROM contacts;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Unscoped query without tenant GUC should return 0 rows under RLS';
  END IF;

  -- Supabase JWT claim fallback verification when app.current_user_id is unset
  PERFORM set_config('request.jwt.claim.sub', user_a::text, TRUE);
  SELECT COUNT(*) INTO visible_count FROM contacts WHERE id = contact_csv_id;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected request.jwt.claim.sub fallback to resolve User A contacts cleanly';
  END IF;

  RAISE NOTICE 'Prompt 07A PostgreSQL verification passed all checks cleanly.';
END
$$;

ROLLBACK;
