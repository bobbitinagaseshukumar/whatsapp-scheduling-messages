# Supabase Cron & Edge Function Cloud Automation (Prompt 09/10)

## 1. Architecture Summary

This deployment replaces hosted n8n / Oracle Cloud / always-on laptop runners with native Supabase Cloud execution while keeping existing Express backend APIs (`/api/v1/messages/*`, `/api/v1/webhooks/meta`) and the untouched `n8n` schema intact:

```text
Supabase PostgreSQL (`scheduled_messages`)
    ↓  every 1 minute (`pg_cron`: `whatsapp_dispatch_scheduled_messages`)
`scheduler_internal.trigger_edge_dispatcher()`
    ↓  checks due jobs & stale locks; skips idle ticks (`IDLE`) with 0 HTTP calls
`pg_net` async HTTP POST + HMAC-SHA256 (`X-Cron-Timestamp`, `X-Cron-Nonce`, `X-Cron-Signature`)
    ↓  Vault secrets (`scheduler_edge_function_url`, `scheduler_cron_secret`)
Supabase Edge Function (`dispatch-scheduled-messages`, Deno)
    ↓  connects via Supavisor `:6543` as least-privilege `scheduler_executor` role (`NOBYPASSRLS`)
`scheduler_internal` scoped RPCs (`release_stale_locks` -> `claim_due_jobs` -> `begin_job_execution` -> `finalize_job_execution`)
    ↓  shared pure-TS compliance gates + WebCrypto AES-256-GCM decryption
Official Meta WhatsApp Business Cloud API (`graph.facebook.com/v22.0/{phoneNumberId}/messages`)
    ↓  Meta sends asynchronous delivery webhooks (`SENT` -> `DELIVERED` -> `READ`)
Express Backend (`POST /api/v1/webhooks/meta`)
```

### Why Render Free Sleep Does Not Break Execution

- Scheduled message evaluation, atomic job claiming, consent re-checking, credential decryption, and Meta Cloud API dispatch run **inside Supabase (`pg_cron` + Edge Functions)** rather than polling a potentially sleeping Render Free container.
- Meta's delivery status callbacks (`SENT` -> `DELIVERED` -> `READ`) target Render (`POST /api/v1/webhooks/meta`), which wakes automatically on inbound HTTPS requests; Meta also retries webhook deliveries exponentially if an initial cold wake exceeds Meta's timeout.

---

## 2. Database & Security Objects (`0008_supabase_cron_edge_scheduler.sql`)

- **Extensions Enabled:** `pg_cron` (`pg_catalog`), `pg_net` (`extensions`), alongside existing `supabase_vault` (`vault`) and `pgcrypto` (`extensions`).
- **Least-Privilege Worker Role (`scheduler_executor`):**
  - `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`, `NOBYPASSRLS`, initially `NOLOGIN` (password configured securely out-of-band before Edge deployment).
  - Holds **zero** direct `SELECT`/`INSERT`/`UPDATE`/`DELETE` grants on `users`, `user_sessions`, `contacts`, `whatsapp_connection_credentials`, `scheduled_messages`, `message_delivery_attempts`, or `vault.decrypted_secrets`.
  - Allowed `EXECUTE` strictly on 5 scoped `scheduler_internal` functions:
    1. `scheduler_internal.release_stale_locks()`
    2. `scheduler_internal.claim_due_jobs(p_worker_id, p_limit)` (`FOR UPDATE OF sm SKIP LOCKED`, bounded `1..25`)
    3. `scheduler_internal.begin_job_execution(p_scheduled_message_id, p_worker_id)` (verifies worker lock ownership, approval status, active WhatsApp connection, valid active contact, explicit `OPTED_IN` consent, `APPROVED` template, and 24-hour customer service window; blocks & logs `BLOCKED_PRECHECK` with `NULL` ciphertext on failure)
    4. `scheduler_internal.finalize_job_execution(...)` (records `message_delivery_attempts`, marks `SENT` / `SCHEDULED` backoff / `FAILED`, recomputes parent `message_campaigns.status`)
    5. `scheduler_internal.get_scheduler_health_summary()` (non-PII operational counts only)
- **Private Schema (`scheduler_internal`):**
  - Revoked from `PUBLIC`, `anon`, and `authenticated` (not exposed via Supabase Data API / PostgREST).
  - Internal `scheduler_settings` and `cron_dispatch_runs` tables enforce `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with `FOR ALL USING (FALSE)`.

---

## 3. Pre-Deployment Setup Checklist (Manual Steps)

Do **not** deploy automatically until you have reviewed all secrets below in a secure password manager / local terminal session.

### Step A — Verify Migrations Locally

```bash
npm run db:migrate:status
npm run verify:scheduler-pg
```

All migrations `0001` through `0008` must appear as applied/skipped with zero errors.

### Step B — Activate the `scheduler_executor` Login Role in Supabase SQL Editor

Generate a strong 32+ character random password (avoid unescaped URL characters or URL-encode special characters in `SCHEDULER_DB_URL`), then run inside **Supabase Dashboard → SQL Editor**:

```sql
ALTER ROLE scheduler_executor WITH LOGIN PASSWORD '<STRONG_RANDOM_PASSWORD>';
```

### Step C — Store Edge Function Invocation Secrets in Supabase Vault

Replace `<PROJECT_REF>` and generate a 64-char hex random HMAC secret for `<CRON_DISPATCH_SECRET>` (for example via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), then execute in **Supabase SQL Editor**:

```sql
SELECT vault.create_secret(
  'https://<PROJECT_REF>.supabase.co/functions/v1/dispatch-scheduled-messages',
  'scheduler_edge_function_url',
  'Target Supabase Edge Function endpoint invoked by pg_cron'
);

SELECT vault.create_secret(
  '<CRON_DISPATCH_SECRET>',
  'scheduler_cron_secret',
  'HMAC-SHA256 shared secret verified by dispatch-scheduled-messages'
);
```

_(To rotate Vault secrets later, call `SELECT vault.update_secret(id, '<NEW_VALUE>')` referencing the UUID in `vault.secrets`.)_

### Step D — Configure Supabase Edge Function Secrets

Ensure the Edge Function holds the same HMAC secret and token decryption key used by Express (never grant `SUPABASE_SERVICE_ROLE_KEY` or `postgres` database credentials to this function):

| Secret Name                             | Required    | Value Source                                                                                                                      |
| --------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `SCHEDULER_DB_URL`                      | Yes         | `postgresql://scheduler_executor.<PROJECT_REF>:<URL_ENCODED_PASSWORD>@<POOLER_HOST>:6543/postgres` (Supavisor Transaction Pooler) |
| `CRON_DISPATCH_SECRET`                  | Yes         | Exact same 64-char hex HMAC secret stored as `scheduler_cron_secret` in Supabase Vault                                            |
| `WHATSAPP_TOKEN_ENCRYPTION_KEY`         | Yes         | Exact same 32-byte key configured in Render `backend` environment variables                                                       |
| `WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION` | Optional    | Defaults to `v1` (must match backend key version)                                                                                 |
| `WHATSAPP_TOKEN_PREVIOUS_KEYS`          | Optional    | Versioned map (`v0:<key>`) if rotating WhatsApp encryption keys                                                                   |
| `META_APP_SECRET`                       | Recommended | Enables HMAC-SHA256 `appsecret_proof` query verification on Graph API requests                                                    |
| `META_GRAPH_API_VERSION`                | Optional    | Defaults to `v22.0`                                                                                                               |

Set via Supabase CLI (`npx supabase` works even without global install):

```bash
npx supabase login
npx supabase link --project-ref <PROJECT_REF>

npx supabase secrets set \
  SCHEDULER_DB_URL="postgresql://scheduler_executor.<PROJECT_REF>:<URL_ENCODED_PASSWORD>@<POOLER_HOST>:6543/postgres" \
  CRON_DISPATCH_SECRET="<CRON_DISPATCH_SECRET>" \
  WHATSAPP_TOKEN_ENCRYPTION_KEY="<WHATSAPP_TOKEN_ENCRYPTION_KEY>" \
  WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION="v1" \
  META_APP_SECRET="<META_APP_SECRET>" \
  META_GRAPH_API_VERSION="v22.0"
```

### Step E — Sync Shared Logic & Deploy Edge Function

```bash
npm run sync:edge
npx supabase functions deploy dispatch-scheduled-messages --project-ref <PROJECT_REF> --no-verify-jwt
```

> **Note:** `--no-verify-jwt` matches `supabase/config.toml` (`verify_jwt = false`) because `pg_net` authenticates requests with replay-protected HMAC-SHA256 signatures (`X-Cron-Timestamp`, `X-Cron-Nonce`, `X-Cron-Signature`) verified inside `cronAuth.ts` instead of user JWTs. Any unsigned or replayed request returns `401 Unauthorized`.

---

## 4. Enabling, Disabling & Tuning the Scheduler

### Soft Pause / Resume (Recommended — Preserves Cron Schedule)

Run in **Supabase SQL Editor**:

```sql
-- Pause message dispatching safely without dropping pg_cron registration
UPDATE scheduler_internal.scheduler_settings
SET is_enabled = FALSE,
    updated_reason = 'Maintenance pause'
WHERE id = 1;

-- Resume message dispatching
UPDATE scheduler_internal.scheduler_settings
SET is_enabled = TRUE,
    updated_reason = 'Resumed normal operation'
WHERE id = 1;
```

### Hard Disable / Re-Enable Cron Job

```sql
-- Disable cron ticks cleanly
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'whatsapp_dispatch_scheduled_messages'),
  active := FALSE
);

-- Re-enable every-minute execution
SELECT cron.alter_job(
  job_id := (SELECT jobid FROM cron.job WHERE jobname = 'whatsapp_dispatch_scheduled_messages'),
  active := TRUE
);
```

---

## 5. Monitoring, Troubleshooting & Recovery

### Operational Health Queries (Supabase SQL Editor)

```sql
-- 1. Live non-PII queue & failure summary
SELECT * FROM scheduler_internal.get_scheduler_health_summary();

-- 2. Recent pg_cron -> pg_net dispatch triggers (idle minutes are omitted cleanly)
SELECT created_at, outcome, due_jobs_detected, stale_locks_detected, pg_net_request_id, detail
FROM scheduler_internal.cron_dispatch_runs
ORDER BY created_at DESC
LIMIT 25;

-- 3. PostgreSQL cron execution history
SELECT start_time, end_time, status, return_message
FROM cron.job_run_details
WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'whatsapp_dispatch_scheduled_messages')
ORDER BY start_time DESC
LIMIT 20;

-- 4. Inspect recent failed Meta delivery attempts (non-secret error diagnostics)
SELECT mda.attempted_at, mda.outcome, mda.http_status, mda.error_code, mda.error_message,
       sm.recipient_phone_e164, sm.retry_count, sm.max_retries, sm.next_retry_at
FROM public.message_delivery_attempts mda
JOIN public.scheduled_messages sm ON sm.id = mda.scheduled_message_id
WHERE mda.outcome <> 'ACCEPTED_BY_META'
ORDER BY mda.attempted_at DESC
LIMIT 30;
```

### Recovering from Interrupted Execution

- Every claimed job holds a 5-minute lease (`lock_expires_at = NOW() + INTERVAL '5 minutes'`).
- On every dispatch invocation, `scheduler_internal.release_stale_locks()` automatically resets expired `'PROCESSING'` rows with `meta_message_id IS NULL` back to `'SCHEDULED'` so a crashed Edge worker never strands jobs.
- To manually trigger immediate recovery right after fixing a misconfigured secret:
  ```sql
  SELECT scheduler_internal.release_stale_locks();
  ```

### Safe End-to-End Test with a Meta Test Recipient

1. Connect your Meta WhatsApp Business **Test Number** (provided by Meta Developer Portal) via the dashboard's **WhatsApp Business Connection** screen.
2. Add your own allowlisted test phone number in **Contacts** and explicitly record **Opt-In** consent (`ConsentStatus = OPTED_IN`).
3. Sync templates (`Sync Templates`) so an `APPROVED` template (`hello_world` or custom approved template) appears.
4. Schedule a message 2 minutes ahead in `Asia/Kolkata` via `/dashboard/messages`.
5. Wait up to 60 seconds past the scheduled timestamp, verify delivery on the test phone, and inspect `scheduler_internal.cron_dispatch_runs` and the **Sent Messages** tab (`SENT` -> `DELIVERED` -> `READ`).

---

## 6. Known Limitations of Supabase Free Tier

1. **7-Day Inactivity Project Pausing:** Supabase Free automatically pauses inactive databases if there is zero database/API traffic for 7 consecutive days (paused databases do not execute `pg_cron`). Restore from Dashboard or avoid >7 days of zero traffic on live deployments.
2. **1-Minute `pg_cron` Granularity:** Cron ticks once per minute in UTC (`* * * * *`), so actual send time occurs within `[scheduled_for_utc, scheduled_for_utc + ~60s]`.
3. **500 MB Database Limit:** Avoid storing large media/payloads in logs; `trigger_edge_dispatcher()` skips writing rows on idle ticks and auto-prunes `cron_dispatch_runs` older than 30 days.
4. **Edge Function Compute & Timeouts (Free Tier: 256 MB RAM, 2s CPU, 150s wall clock, 500k invocations/month):** Batch size is intentionally capped at `10` (hard max `25` in SQL) so each invocation dispatches cleanly within limits without starving subsequent cron cycles.
5. **Async `pg_net` Fire-and-Forget Semantics:** `pg_net` queues async HTTP calls cleanly without automatic HTTP retries if an Edge Function crashes; durability is preserved because unclaimed/stale-locked jobs remain eligible in PostgreSQL (`scheduled_messages`) for the next 1-minute tick.
