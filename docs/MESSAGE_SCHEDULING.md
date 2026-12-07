# WhatsApp Message Composer & Scheduling System (Prompt 08)

## 1. Architecture Overview

Message composition, eligibility checks, scheduling, and Meta Cloud API execution follow a strict backend-authorized architecture:

```text
User Dashboard (/dashboard/messages)
        ↓ HTTPS + Cookie Session + CSRF Token
Express Backend (/api/v1/messages/*)
        ↓ Transaction-Local RLS (app.current_user_id)
Supabase PostgreSQL (0007_message_scheduling.sql)
        ↓ Cron Poll (every 1m) via Mutual API Key + Timestamped HMAC
n8n Scheduler Workflow (Future/Optional)
        ↓ Protected Execution API (/api/v1/automation/messages/*)
Express Backend Execution Engine (Row Locks + Pre-Send Consent Re-Check)
        ↓ Decrypted Token + Official Graph API v22.0
Meta WhatsApp Business Cloud API
        ↓ Verified Signed Webhooks (/api/v1/webhooks/meta)
Recipient & Monotonic Delivery Status Progression (SENT -> DELIVERED -> READ)
```

- The Express backend owns authorization, contact consent verification, timezone conversion, token decryption, and Meta Cloud API submission for interactive routes.
- **Cloud Scheduled Execution (Prompt 09 Update):** Instead of requiring an always-on n8n instance or polling a sleeping Render Free container, due messages are claimed and dispatched cleanly by **Supabase Cron (`pg_cron` + `pg_net`) -> Supabase Edge Function (`dispatch-scheduled-messages`)** using the restricted `scheduler_executor` PostgreSQL role and shared execution modules (`backend/src/shared/messaging/` -> `supabase/functions/_shared/messaging/`). See [docs/SUPABASE_CRON_EXECUTION.md](./SUPABASE_CRON_EXECUTION.md) for deployment, monitoring, and Supabase Free tier behavior. The existing `/api/v1/automation/*` routes and `n8n` schema remain intact for backward compatibility.

---

## 2. Database Schema (`database/migrations/0007_message_scheduling.sql`)

| Table / Column                     | Purpose & Isolation Rules                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contacts.last_inbound_message_at` | Additive `TIMESTAMPTZ` column tracking recent customer replies for verifying Meta's 24-hour customer service window (`SESSION_TEXT`).                                                                                                                                                                                                                                                                                                        |
| `whatsapp_message_templates`       | Caches Meta-synced WhatsApp Business templates scoped by `(waba_account_id, meta_template_id)` with `FORCE ROW LEVEL SECURITY` (`app_current_user_id() = user_id`).                                                                                                                                                                                                                                                                          |
| `message_campaigns`                | Parent authored campaign/draft definition (`DRAFT`, `SCHEDULED`, `PROCESSING`, `PARTIALLY_COMPLETED`, `SENT`, `DELIVERED`, `READ`, `FAILED`, `CANCELLED`). Owner `DELETE` RLS policy restricts deletions strictly to `status = 'DRAFT'`.                                                                                                                                                                                                     |
| `scheduled_messages`               | Individual dispatchable per-recipient records storing `scheduled_for_utc`, original IANA `timezone` (`Asia/Kolkata` default), consent snapshot `consent_verified_at`, unique `idempotency_key`, lock columns (`claimed_by`, `claimed_at`, `lock_expires_at`), `retry_count`, `max_retries`, `meta_message_id`, and failure metadata. Protected by `FORCE ROW LEVEL SECURITY` (`SELECT`/`INSERT`/`UPDATE` owned by user; no client `DELETE`). |
| `message_delivery_attempts`        | Internal execution telemetry storing worker attempt outcomes (`ACCEPTED_BY_META`, `FAILED_RETRYABLE`, `FAILED_PERMANENT`, `BLOCKED_PRECHECK`). Protected with `FORCE ROW LEVEL SECURITY` and `FOR ALL USING (FALSE)` (`message_delivery_attempts_deny_client`) so browser/client queries cannot read or mutate internal worker logs.                                                                                                         |

Migration `0007` also aligns `whatsapp_business_accounts_select_own` and `whatsapp_connections_select_own` (from `0005`) to use `app_current_user_id() = user_id` without modifying migrations `0001`–`0006`.

---

## 3. Meta Compliance & Consent Validation

Before scheduling **and again inside the row-locked worker right before calling Meta**, the backend enforces:

1. **Workspace & Account:** User must be `APPROVED` and not soft-deleted (`deleted_at IS NULL`).
2. **Active Connection:** User must have a non-disconnected `whatsapp_connections` record with `connection_status = 'CONNECTED'` and non-expired credentials.
3. **Contact Ownership & Health:** Every contact must belong to the authenticated user, be active (`is_active = TRUE`), and hold a valid E.164 WhatsApp phone number (`validation_status = 'VALID'`).
4. **Explicit Opt-In Consent:** Contact must have `consent_status = 'OPTED_IN'`. Contacts with `UNKNOWN` or `OPTED_OUT` status are blocked and returned cleanly with explicit reasons; consent is never assumed or fabricated.
5. **Meta Message Rules:**
   - `TEMPLATE`: Requires a synced template in `APPROVED` status belonging to the active WABA, with all placeholder parameters populated.
   - `SESSION_TEXT`: Free-form text is restricted strictly to contacts with a verified inbound reply within the last **24 hours** (`last_inbound_message_at >= NOW() - INTERVAL '24 hours'`); otherwise rejected (`META_24H_WINDOW_REQUIRED`).

---

## 4. Status Lifecycle & Webhook Honesty

Valid status transitions follow `scheduled_messages.status`:

- `DRAFT` -> saved on `message_campaigns` without dispatching.
- `SCHEDULED` -> queued for immediate (`NOW`) or future (`LATER`) execution; editable and cancellable by owner until claimed.
- `PROCESSING` -> claimed atomically by worker (`FOR UPDATE SKIP LOCKED`, 5-minute lock expiry).
- `SENT` -> Meta Cloud API accepted submission and returned a valid `wamid.*` (`meta_message_id`). **Never marked `DELIVERED` synchronously.**
- `DELIVERED` / `READ` -> updated monotonically solely by signature-verified `POST /api/v1/webhooks/meta` status notifications.
- `FAILED` -> pre-send check failure or exhausted/permanent Meta Cloud API error; manual retry allowed (`POST /api/v1/messages/:id/retry`) only when `retry_count < max_retries`, `meta_message_id IS NULL`, and recipient remains eligible.
- `CANCELLED` -> explicitly cancelled by owner while `SCHEDULED`.

---

## 5. Timezone Behavior

- Composer and API scheduling controls default to `Asia/Kolkata` (`IST +05:30`).
- Server-side utility [timezone.ts](../backend/src/utils/timezone.ts) parses `YYYY-MM-DD` + `HH:mm` in any valid IANA timezone using ICU DST rules, rejects non-existent calendar dates (e.g., February 30) and spring-forward DST gap times, validates future timestamps against the authoritative server UTC clock (`> now + 30s`), and persists UTC timestamps (`scheduled_for_utc`) alongside original `timezone`.

---

## 6. API Endpoints

- **Authenticated Approved User Routes (`/api/v1/messages/*`):**
  - `GET /api/v1/messages/templates` & `POST /api/v1/messages/templates/sync`
  - `GET /api/v1/messages/eligibility`
  - `POST /api/v1/messages` (save/update draft)
  - `POST /api/v1/messages/schedule` (`NOW` or `LATER`)
  - `GET /api/v1/messages` (paginated `SCHEDULED`, `DRAFTS`, `SENT`, `FAILED`, `ALL` tabs)
  - `GET /api/v1/messages/:id`, `PATCH /api/v1/messages/:id`, `DELETE /api/v1/messages/:id` (drafts only)
  - `POST /api/v1/messages/:id/cancel`, `POST /api/v1/messages/:id/retry`
- **Protected n8n Worker Routes (`/api/v1/automation/messages/*`):**
  - Authenticated by `X-N8N-API-Key`, `X-N8N-Timestamp` (<= 300s skew), and `X-N8N-Signature` (`sha256` HMAC of `${timestamp}.${rawBody}`).
  - `POST /api/v1/automation/messages/claim-due`
  - `POST /api/v1/automation/messages/:scheduledMessageId/execute`
  - `POST /api/v1/automation/messages/release-stale-locks`
- **Meta Webhook Route (`/api/v1/webhooks/meta`):**
  - `GET /api/v1/webhooks/meta` (`META_WEBHOOK_VERIFY_TOKEN` challenge)
  - `POST /api/v1/webhooks/meta` (`X-Hub-Signature-256` HMAC verified against `META_APP_SECRET`)

---

## 7. Configuring n8n Later & Safe Testing

1. Configure matching secrets in Render/local `backend/.env` and your external n8n Credential Store (never commit real secrets):
   - `N8N_WEBHOOK_BASE_URL`
   - `N8N_DISPATCH_API_KEY`
   - `N8N_WEBHOOK_SECRET`
2. In your external n8n workflow (1-minute Cron trigger):
   - Node 1: HTTP POST to `/api/v1/automation/messages/claim-due` with `X-N8N-API-Key`, `X-N8N-Timestamp`, and HMAC signature.
   - Node 2: Loop over returned `data.jobs[]` and HTTP POST `/api/v1/automation/messages/{{ $json.scheduledMessageId }}/execute`.
   - Separate 5-minute Cron node: HTTP POST `/api/v1/automation/messages/release-stale-locks` to recover abandoned `PROCESSING` locks.
3. **Safe Testing:**
   - Run automated unit/API/UI tests with mocked `MetaGraphClient`: `npm run verify` (never triggers real WhatsApp sends).
   - Run live PostgreSQL RLS & idempotency verification inside a self-rolling-back transaction: `npm --workspace=backend run verify:messages-pg`.
