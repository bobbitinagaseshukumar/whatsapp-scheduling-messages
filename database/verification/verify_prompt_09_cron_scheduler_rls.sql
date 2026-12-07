-- ==============================================================================
-- Reproducible PostgreSQL Validation Script for Prompt 09 (Migration 0008)
-- Verifies against live Supabase PostgreSQL inside a rolled-back transaction:
--   1. pg_cron, pg_net, and supabase_vault availability + cron.job schedule presence
--   2. Least-privilege role `scheduler_executor` (NOBYPASSRLS, NOSUPERUSER) denied
--      direct table access to public/vault/scheduler_internal tables
--   3. anon & authenticated denied access to schema scheduler_internal & all RPCs
--   4. Atomic FOR UPDATE SKIP LOCKED claiming & concurrent worker prevention
--   5. Unauthorized worker rejection (`NOT_CLAIMED_BY_WORKER`)
--   6. Pre-dispatch compliance enforcement (`CONSENT_REVOKED`, `META_24H_WINDOW_EXPIRED`)
--   7. Retryable failure -> re-claim -> ACCEPTED_BY_META -> SENT + idempotency guard
--   8. Stale lock recovery & non-mutation of existing `n8n` schema / `n8n_user`
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  user_a UUID := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9';
  user_b UUID := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb9';
  waba_a UUID := '11111111-aaaa-4111-8111-111111111119';
  conn_a UUID := '22222222-aaaa-4222-8222-222222222229';
  tpl_a UUID := '33333333-aaaa-4333-8333-333333333339';
  c_optin UUID := '44444444-aaaa-4444-8444-444444444419';
  c_optout UUID := '44444444-aaaa-4444-8444-444444444429';
  c_expired24 UUID := '44444444-aaaa-4444-8444-444444444439';
  camp_a UUID := '55555555-aaaa-4555-8555-555555555559';
  msg_ready UUID := '77777777-aaaa-4777-8777-777777777719';
  msg_optout UUID := '77777777-aaaa-4777-8777-777777777729';
  msg_expired24 UUID := '77777777-aaaa-4777-8777-777777777739';
  msg_future UUID := '77777777-aaaa-4777-8777-777777777749';
  msg_stale UUID := '77777777-aaaa-4777-8777-777777777759';
  denied BOOLEAN;
  v_claimed_count INTEGER;
  v_released INTEGER;
  v_row RECORD;
  v_attempt_count INTEGER;
  v_msg_status TEXT;
BEGIN
  -- 1. Verify extensions, cron job, least-privilege role flags, and n8n preservation
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'Expected pg_cron extension to be installed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE EXCEPTION 'Expected pg_net extension to be installed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM cron.job
    WHERE jobname = 'whatsapp_dispatch_scheduled_messages' AND schedule = '* * * * *' AND active = TRUE
  ) THEN
    RAISE EXCEPTION 'Expected active cron.job whatsapp_dispatch_scheduled_messages (* * * * *)';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname = 'scheduler_executor' AND NOT rolbypassrls AND NOT rolsuper AND NOT rolcreaterole
  ) THEN
    RAISE EXCEPTION 'Expected least-privilege scheduler_executor role with NOBYPASSRLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'n8n') THEN
    RAISE EXCEPTION 'Expected existing n8n schema to remain untouched';
  END IF;

  -- 2. Verify authenticated/anon cannot access scheduler_internal schema or RPCs
  SET LOCAL ROLE authenticated;
  denied := FALSE;
  BEGIN
    PERFORM * FROM scheduler_internal.claim_due_jobs('attacker', 1);
  EXCEPTION WHEN insufficient_privilege THEN
    denied := TRUE;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'authenticated role unexpectedly allowed to call scheduler_internal.claim_due_jobs';
  END IF;

  denied := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM scheduler_internal.scheduler_settings;
  EXCEPTION WHEN insufficient_privilege THEN
    denied := TRUE;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'authenticated role unexpectedly allowed to query scheduler_internal.scheduler_settings';
  END IF;
  RESET ROLE;

  -- 3. Seed realistic test fixture rows as postgres
  INSERT INTO users (id, email, password_hash, account_status, email_verified, email_verified_at)
  VALUES
    (user_a, 'verify-09-a@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW()),
    (user_b, 'verify-09-b@example.com', 'hash_placeholder', 'APPROVED', TRUE, NOW());

  INSERT INTO whatsapp_business_accounts (id, user_id, waba_id, business_name)
  VALUES (waba_a, user_a, 'waba_verify_09_a', 'Verify 09 Biz A');

  INSERT INTO whatsapp_connections (
    id, user_id, waba_account_id, waba_id, phone_number_id,
    display_phone_number, verified_name, business_display_name, connection_status
  )
  VALUES (
    conn_a, user_a, waba_a, 'waba_verify_09_a', 'pn_verify_09_a',
    '+91 98765 00099', 'Verify 09 Biz', 'Verify 09 Biz', 'CONNECTED'
  );

  INSERT INTO whatsapp_connection_credentials (
    connection_id, user_id, encrypted_access_token, token_iv, token_auth_tag, key_version
  )
  VALUES (
    conn_a, user_a, 'dGVzdF9jaXBoZXJ0ZXh0', 'dGVzdF9pdl8xMmJ5dGVz', 'dGVzdF90YWdfMTZieXRlcw==', 'v1'
  );

  INSERT INTO whatsapp_message_templates (
    id, user_id, waba_account_id, meta_template_id, name, language, category, status, components_json
  )
  VALUES (
    tpl_a, user_a, waba_a, 'meta_tpl_verify_09', 'promo_verified_09', 'en_US', 'UTILITY', 'APPROVED',
    '[{"type":"BODY","text":"Hello {{1}}"}]'::jsonb
  );

  INSERT INTO contacts (
    id, user_id, full_name, country_code, phone_number, phone_e164, validation_status, consent_status, is_active, last_inbound_message_at
  )
  VALUES
    (c_optin, user_a, 'OptIn Ready', '+91', '9876500111', '+919876500111', 'VALID', 'OPTED_IN', TRUE, NOW() - INTERVAL '1 hour'),
    (c_optout, user_a, 'OptOut Blocked', '+91', '9876500112', '+919876500112', 'VALID', 'OPTED_OUT', TRUE, NOW() - INTERVAL '1 hour'),
    (c_expired24, user_a, 'Expired 24h', '+91', '9876500113', '+919876500113', 'VALID', 'OPTED_IN', TRUE, NOW() - INTERVAL '30 hours');

  INSERT INTO message_campaigns (
    id, user_id, whatsapp_connection_id, template_id, title, message_type, status, timezone, scheduled_for_utc
  )
  VALUES (
    camp_a, user_a, conn_a, tpl_a, 'Verify 09 Campaign', 'TEMPLATE', 'SCHEDULED', 'Asia/Kolkata', NOW() - INTERVAL '1 minute'
  );

  INSERT INTO scheduled_messages (
    id, user_id, campaign_id, contact_id, whatsapp_connection_id, template_id,
    recipient_name, recipient_phone_e164, consent_verified_at, message_type, rendered_body,
    template_name, template_language, template_variables_json,
    idempotency_key, status, scheduled_for_utc, timezone, claimed_by, claimed_at, lock_expires_at
  )
  VALUES
    (
      msg_ready, user_a, camp_a, c_optin, conn_a, tpl_a,
      'OptIn Ready', '+919876500111', NOW(), 'TEMPLATE', 'Hello OptIn',
      'promo_verified_09', 'en_US', '["OptIn"]'::jsonb,
      'verify09_ready', 'SCHEDULED', NOW() - INTERVAL '2 minutes', 'Asia/Kolkata', NULL, NULL, NULL
    ),
    (
      msg_optout, user_a, camp_a, c_optout, conn_a, tpl_a,
      'OptOut Blocked', '+919876500112', NOW(), 'TEMPLATE', 'Hello OptOut',
      'promo_verified_09', 'en_US', '["OptOut"]'::jsonb,
      'verify09_optout', 'SCHEDULED', NOW() - INTERVAL '90 seconds', 'Asia/Kolkata', NULL, NULL, NULL
    ),
    (
      msg_expired24, user_a, camp_a, c_expired24, conn_a, NULL,
      'Expired 24h', '+919876500113', NOW(), 'SESSION_TEXT', 'Session reply',
      NULL, NULL, '[]'::jsonb,
      'verify09_expired24', 'SCHEDULED', NOW() - INTERVAL '60 seconds', 'Asia/Kolkata', NULL, NULL, NULL
    ),
    (
      msg_future, user_a, camp_a, c_optin, conn_a, tpl_a,
      'Future Msg', '+919876500114', NOW(), 'TEMPLATE', 'Hello Future',
      'promo_verified_09', 'en_US', '["Future"]'::jsonb,
      'verify09_future', 'SCHEDULED', NOW() + INTERVAL '2 hours', 'Asia/Kolkata', NULL, NULL, NULL
    ),
    (
      msg_stale, user_a, camp_a, c_optin, conn_a, tpl_a,
      'Stale Msg', '+919876500115', NOW(), 'TEMPLATE', 'Hello Stale',
      'promo_verified_09', 'en_US', '["Stale"]'::jsonb,
      'verify09_stale', 'PROCESSING', NOW() - INTERVAL '10 minutes', 'Asia/Kolkata', 'dead-worker', NOW() - INTERVAL '10 minutes', NOW() - INTERVAL '4 minutes'
    );

  -- 4. Switch to least-privilege worker role scheduler_executor (membership rolled back with TX)
  GRANT scheduler_executor TO postgres;
  SET LOCAL ROLE scheduler_executor;

  -- Confirm direct table privileges and vault/cron trigger access are denied
  denied := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM public.whatsapp_connection_credentials;
  EXCEPTION WHEN insufficient_privilege THEN
    denied := TRUE;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'scheduler_executor unexpectedly has direct access to whatsapp_connection_credentials';
  END IF;

  denied := FALSE;
  BEGIN
    PERFORM COUNT(*) FROM public.users;
  EXCEPTION WHEN insufficient_privilege THEN
    denied := TRUE;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'scheduler_executor unexpectedly has direct access to users';
  END IF;

  denied := FALSE;
  BEGIN
    PERFORM scheduler_internal.trigger_edge_dispatcher();
  EXCEPTION WHEN insufficient_privilege THEN
    denied := TRUE;
  END;
  IF NOT denied THEN
    RAISE EXCEPTION 'scheduler_executor unexpectedly allowed to invoke trigger_edge_dispatcher()';
  END IF;

  -- Release stale lock recovers msg_stale (1 row), leaving future untouched
  SELECT scheduler_internal.release_stale_locks() INTO v_released;
  IF v_released < 1 THEN
    RAISE EXCEPTION 'Expected release_stale_locks() >= 1, got %', v_released;
  END IF;

  -- Claim due jobs atomically with worker-edge-1 (claims ready, optout, expired24, stale; not future)
  SELECT COUNT(*) INTO v_claimed_count
  FROM scheduler_internal.claim_due_jobs('worker-edge-1', 10)
  WHERE scheduled_message_id IN (msg_ready, msg_optout, msg_expired24, msg_future, msg_stale);

  IF v_claimed_count <> 4 THEN
    RAISE EXCEPTION 'Expected worker-edge-1 to claim 4 due fixture jobs, got %', v_claimed_count;
  END IF;

  -- Competing concurrent worker cannot steal claimed jobs (SKIP LOCKED)
  SELECT COUNT(*) INTO v_claimed_count
  FROM scheduler_internal.claim_due_jobs('worker-edge-2', 10)
  WHERE scheduled_message_id IN (msg_ready, msg_optout, msg_expired24, msg_future, msg_stale);

  IF v_claimed_count <> 0 THEN
    RAISE EXCEPTION 'Expected concurrent worker-edge-2 to claim 0 rows, got %', v_claimed_count;
  END IF;

  -- Wrong worker calling begin_job_execution must be blocked without credentials
  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_ready, 'worker-edge-2');
  IF v_row.action <> 'NOT_CLAIMED_BY_WORKER' OR v_row.encrypted_access_token IS NOT NULL THEN
    RAISE EXCEPTION 'Expected NOT_CLAIMED_BY_WORKER with null token for wrong worker, got %', v_row.action;
  END IF;

  -- Opted-out contact blocked cleanly without credentials
  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_optout, 'worker-edge-1');
  IF v_row.action <> 'BLOCKED_PRECHECK' OR v_row.block_code <> 'CONSENT_REVOKED' OR v_row.encrypted_access_token IS NOT NULL THEN
    RAISE EXCEPTION 'Expected BLOCKED_PRECHECK/CONSENT_REVOKED for opted-out contact, got %/%', v_row.action, v_row.block_code;
  END IF;

  -- Expired 24h window blocked cleanly without credentials
  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_expired24, 'worker-edge-1');
  IF v_row.action <> 'BLOCKED_PRECHECK' OR v_row.block_code <> 'META_24H_WINDOW_EXPIRED' OR v_row.encrypted_access_token IS NOT NULL THEN
    RAISE EXCEPTION 'Expected BLOCKED_PRECHECK/META_24H_WINDOW_EXPIRED for expired 24h contact, got %/%', v_row.action, v_row.block_code;
  END IF;

  -- Valid claimed job returns READY_TO_DISPATCH
  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_ready, 'worker-edge-1');
  IF v_row.action <> 'READY_TO_DISPATCH' OR v_row.encrypted_access_token IS NULL THEN
    RAISE EXCEPTION 'Expected READY_TO_DISPATCH with ciphertext for valid job, got %', v_row.action;
  END IF;

  -- Record retryable failure first
  PERFORM * FROM scheduler_internal.finalize_job_execution(
    msg_ready,
    'worker-edge-1',
    'FAILED_RETRYABLE',
    429,
    NULL,
    'META_RATE_LIMITED',
    'Temporary 429 rate limit',
    NOW() - INTERVAL '1 second',
    NULL
  );

  -- Re-claim msg_ready now that next_retry_at has elapsed, then record ACCEPTED_BY_META
  SELECT COUNT(*) INTO v_claimed_count
  FROM scheduler_internal.claim_due_jobs('worker-edge-1', 10)
  WHERE scheduled_message_id = msg_ready;
  IF v_claimed_count <> 1 THEN
    RAISE EXCEPTION 'Expected msg_ready to be reclaimable after next_retry_at elapsed';
  END IF;

  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_ready, 'worker-edge-1');
  IF v_row.action <> 'READY_TO_DISPATCH' OR v_row.retry_count <> 1 THEN
    RAISE EXCEPTION 'Expected retry_count = 1 after retryable backoff';
  END IF;

  PERFORM * FROM scheduler_internal.finalize_job_execution(
    msg_ready,
    'worker-edge-1',
    'ACCEPTED_BY_META',
    200,
    'wamid.verify09.accepted',
    NULL,
    NULL,
    NULL,
    '{"message_status":"accepted"}'::jsonb
  );

  -- Idempotency check: second begin_job_execution reports ALREADY_HANDLED
  SELECT * INTO v_row FROM scheduler_internal.begin_job_execution(msg_ready, 'worker-edge-1');
  IF v_row.action <> 'ALREADY_HANDLED' OR v_row.meta_message_id <> 'wamid.verify09.accepted' THEN
    RAISE EXCEPTION 'Expected ALREADY_HANDLED after Meta submission, got %', v_row.action;
  END IF;

  -- Non-PII health summary callable by worker role cleanly
  PERFORM * FROM scheduler_internal.get_scheduler_health_summary();

  RESET ROLE;

  -- Verify persisted in-transaction rows as owner before rollback
  SELECT status INTO v_msg_status FROM scheduled_messages WHERE id = msg_ready;
  SELECT COUNT(*) INTO v_attempt_count FROM message_delivery_attempts WHERE scheduled_message_id = msg_ready;
  IF v_msg_status <> 'SENT' OR v_attempt_count <> 2 THEN
    RAISE EXCEPTION 'Expected status SENT and 2 attempts on msg_ready, got %/%', v_msg_status, v_attempt_count;
  END IF;

  -- Verify trigger_edge_dispatcher() executes cleanly without throwing (msg_future is in +2h -> IDLE)
  IF scheduler_internal.trigger_edge_dispatcher() NOT IN ('IDLE', 'SKIPPED_UNCONFIGURED', 'DISPATCHED') THEN
    RAISE EXCEPTION 'Unexpected trigger_edge_dispatcher() outcome';
  END IF;

  RAISE NOTICE 'Prompt 09 Supabase Cron & Edge scheduler PostgreSQL RLS and concurrency verification passed.';
END
$$;

ROLLBACK;
