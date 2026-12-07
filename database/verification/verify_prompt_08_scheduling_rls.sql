-- ==============================================================================
-- Reproducible PostgreSQL Validation Script for Prompt 08 (Migration 0007)
-- Verifies:
--   1. Multi-tenant RLS isolation on templates, message_campaigns, scheduled_messages
--   2. FORCE ROW LEVEL SECURITY enforcement under a non-BYPASSRLS role
--   3. Cross-tenant INSERT prevention (contact_id / whatsapp_connection_id / user_id)
--   4. Internal message_delivery_attempts denied to all client queries (USING (FALSE))
--   5. Draft-only campaign deletion enforcement & idempotency_key uniqueness
--
-- Runs entirely inside a transaction and rolls back cleanly at the end.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  user_a UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa8';
  user_b UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb8';
  waba_a_id UUID := '11111111-aaaa-4111-8111-111111111118';
  conn_a_id UUID := '22222222-aaaa-4222-8222-222222222228';
  tpl_a_id UUID := '33333333-aaaa-4333-8333-333333333338';
  contact_a_id UUID := '44444444-aaaa-4444-8444-444444444448';
  camp_a_id UUID := '55555555-aaaa-4555-8555-555555555558';
  draft_a_id UUID := '66666666-aaaa-4666-8666-666666666668';
  msg_a_id UUID := '77777777-aaaa-4777-8777-777777777778';
  target_rls_role TEXT := 'authenticated';
  visible_count INTEGER;
  blocked BOOLEAN;
BEGIN
  -- 1. Seed isolated users, WABA, connection, template, contact, and internal attempt record
  INSERT INTO users (id, email, password_hash, account_status, email_verified, email_verified_at)
  VALUES
    (user_a, 'verify-08-a@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW()),
    (user_b, 'verify-08-b@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW());

  INSERT INTO whatsapp_business_accounts (id, user_id, waba_id, business_name)
  VALUES (waba_a_id, user_a, 'waba_verify_08_a', 'Verify Biz A');

  INSERT INTO whatsapp_connections (
    id, user_id, waba_account_id, waba_id, phone_number_id,
    display_phone_number, verified_name, business_display_name, connection_status
  )
  VALUES (
    conn_a_id, user_a, waba_a_id, 'waba_verify_08_a', 'pn_verify_08_a',
    '+91 98765 00088', 'Verify Biz A', 'Verify Biz A', 'CONNECTED'
  );

  INSERT INTO whatsapp_message_templates (
    id, user_id, waba_account_id, meta_template_id, name, language, category, status, components_json
  )
  VALUES (
    tpl_a_id, user_a, waba_a_id, 'meta_tpl_verify_08', 'order_update_test', 'en_US', 'UTILITY', 'APPROVED',
    '[{"type":"BODY","text":"Hello {{1}}"}]'::jsonb
  );

  INSERT INTO contacts (
    id, user_id, full_name, country_code, phone_number, phone_e164, validation_status, consent_status, is_active
  )
  VALUES (
    contact_a_id, user_a, 'Recipient A', '+91', '9876500099', '+919876500099', 'VALID', 'OPTED_IN', TRUE
  );

  -- Switch to non-BYPASSRLS role for true engine-level RLS verification
  GRANT USAGE ON SCHEMA public TO authenticated;
  GRANT SELECT, INSERT, UPDATE, DELETE ON
    whatsapp_message_templates, message_campaigns, scheduled_messages, message_delivery_attempts, contacts, whatsapp_connections
    TO authenticated;

  SET LOCAL ROLE authenticated;
  PERFORM set_config('app.current_user_id', user_a::text, TRUE);

  -- 2. User A creates a draft campaign (deletable) + scheduled campaign & message (non-deletable via DELETE)
  INSERT INTO message_campaigns (
    id, user_id, whatsapp_connection_id, template_id, title, message_type, status, timezone
  )
  VALUES
    (draft_a_id, user_a, conn_a_id, tpl_a_id, 'Draft A', 'TEMPLATE', 'DRAFT', 'Asia/Kolkata'),
    (camp_a_id, user_a, conn_a_id, tpl_a_id, 'Sched A', 'TEMPLATE', 'SCHEDULED', 'Asia/Kolkata');

  INSERT INTO scheduled_messages (
    id, user_id, campaign_id, contact_id, whatsapp_connection_id, template_id,
    recipient_name, recipient_phone_e164, consent_verified_at, message_type, rendered_body,
    idempotency_key, status, scheduled_for_utc, timezone
  )
  VALUES (
    msg_a_id, user_a, camp_a_id, contact_a_id, conn_a_id, tpl_a_id,
    'Recipient A', '+919876500099', NOW(), 'TEMPLATE', 'Hello Priya',
    'idem_key_verify_08_a', 'SCHEDULED', NOW() + INTERVAL '1 hour', 'Asia/Kolkata'
  );

  -- Duplicate idempotency key is rejected cleanly
  blocked := FALSE;
  BEGIN
    INSERT INTO scheduled_messages (
      user_id, campaign_id, contact_id, whatsapp_connection_id, template_id,
      recipient_name, recipient_phone_e164, consent_verified_at, message_type, rendered_body,
      idempotency_key, status, scheduled_for_utc, timezone
    )
    VALUES (
      user_a, draft_a_id, contact_a_id, conn_a_id, tpl_a_id,
      'Recipient A', '+919876500098', NOW(), 'TEMPLATE', 'Dup Key Test',
      'idem_key_verify_08_a', 'SCHEDULED', NOW() + INTERVAL '1 hour', 'Asia/Kolkata'
    );
  EXCEPTION WHEN unique_violation THEN
    blocked := TRUE;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'Expected duplicate idempotency_key to fail unique constraint';
  END IF;

  -- Draft deletion allowed; scheduled campaign deletion rejected by RLS
  DELETE FROM message_campaigns WHERE id = draft_a_id;
  SELECT COUNT(*) INTO visible_count FROM message_campaigns WHERE id = draft_a_id;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Owner draft delete failed';
  END IF;

  DELETE FROM message_campaigns WHERE id = camp_a_id;
  SELECT COUNT(*) INTO visible_count FROM message_campaigns WHERE id = camp_a_id;
  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Non-draft campaign should not be deleted by RLS delete policy';
  END IF;

  -- Internal delivery attempts: privileged backend inserts, client roles see 0 rows & cannot insert
  RESET ROLE;
  INSERT INTO message_delivery_attempts (
    user_id, scheduled_message_id, attempt_number, worker_id, idempotency_key, outcome
  )
  VALUES (
    user_a, msg_a_id, 1, 'verify-worker', 'idem_key_verify_08_a', 'ACCEPTED_BY_META'
  );

  EXECUTE format('SET LOCAL ROLE %I', target_rls_role);
  PERFORM set_config('app.current_user_id', user_a::text, TRUE);
  SELECT COUNT(*) INTO visible_count FROM message_delivery_attempts;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Client RLS must deny reading internal message_delivery_attempts (observed % rows)', visible_count;
  END IF;

  blocked := FALSE;
  BEGIN
    INSERT INTO message_delivery_attempts (
      user_id, scheduled_message_id, attempt_number, worker_id, idempotency_key, outcome
    )
    VALUES (
      user_a, msg_a_id, 2, 'spoof-worker', 'idem_key_verify_08_a', 'ACCEPTED_BY_META'
    );
  EXCEPTION WHEN insufficient_privilege THEN
    blocked := TRUE;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'Expected client INSERT on message_delivery_attempts to fail under RLS';
  END IF;

  -- 3. Cross-tenant isolation check as User B
  PERFORM set_config('app.current_user_id', user_b::text, TRUE);

  SELECT COUNT(*) INTO visible_count FROM whatsapp_message_templates;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'User B leaked % templates', visible_count;
  END IF;

  SELECT COUNT(*) INTO visible_count FROM message_campaigns;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'User B leaked % campaigns', visible_count;
  END IF;

  SELECT COUNT(*) INTO visible_count FROM scheduled_messages;
  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'User B leaked % scheduled messages', visible_count;
  END IF;

  -- User B cannot insert a scheduled message referencing User A's connection/contact
  blocked := FALSE;
  BEGIN
    INSERT INTO scheduled_messages (
      user_id, campaign_id, contact_id, whatsapp_connection_id, template_id,
      recipient_name, recipient_phone_e164, consent_verified_at, message_type, rendered_body,
      idempotency_key, status, scheduled_for_utc, timezone
    )
    VALUES (
      user_b, camp_a_id, contact_a_id, conn_a_id, tpl_a_id,
      'Spoofed', '+919876500099', NOW(), 'TEMPLATE', 'Hijack attempt',
      'idem_spoof_08', 'SCHEDULED', NOW() + INTERVAL '1 hour', 'Asia/Kolkata'
    );
  EXCEPTION WHEN insufficient_privilege THEN
    blocked := TRUE;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'Expected RLS to block User B cross-tenant scheduled_messages INSERT';
  END IF;

  RAISE NOTICE 'Prompt 08 PostgreSQL RLS, idempotency, and attempt isolation verification passed.';
END
$$;

ROLLBACK;
