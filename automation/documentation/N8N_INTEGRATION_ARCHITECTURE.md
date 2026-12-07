# n8n Integration Architecture & Reliability Contracts

## 1. Security Boundary

- **Backend-to-n8n & n8n-to-Backend Authentication:**
  - Every request between n8n and Express includes `X-N8N-API-Key` plus an `X-N8N-Signature` HMAC-SHA256 signature computed over `${timestamp}.${rawBody}` using `N8N_WEBHOOK_SECRET`.
  - Requests older than 5 minutes are rejected to prevent replay attacks.
- **No Raw Database Credentials in n8n:** n8n interacts with the platform through authenticated Express automation endpoints rather than holding `SUPABASE_SERVICE_ROLE_KEY` or decrypted Meta access tokens directly whenever avoidable.

## 2. Duplicate Prevention & Idempotency (Implemented in Prompt 08)

1. Every `scheduled_messages` record receives a unique SHA-256 `idempotency_key` (`UNIQUE` constraint `uq_scheduled_messages_idempotency`) and stores `meta_message_id` once accepted by Meta Cloud API.
2. Job claiming via `POST /api/v1/automation/messages/claim-due` uses atomic PostgreSQL locking (`WITH due AS (SELECT id FROM scheduled_messages WHERE status = 'SCHEDULED' AND scheduled_for_utc <= NOW() AND (next_retry_at IS NULL OR next_retry_at <= NOW()) AND (lock_expires_at IS NULL OR lock_expires_at < NOW()) ORDER BY scheduled_for_utc ASC FOR UPDATE SKIP LOCKED LIMIT $1) UPDATE scheduled_messages ... SET status = 'PROCESSING', lock_expires_at = NOW() + INTERVAL '5 minutes'`).
3. `POST /api/v1/automation/messages/:scheduledMessageId/execute` locks the job row (`FOR UPDATE`), short-circuits on `meta_message_id` or terminal status, re-validates user approval, WhatsApp connection, contact consent, and template/window compliance, and records attempts strictly in internal `message_delivery_attempts` (`RLS USING (FALSE)`).
4. `POST /api/v1/automation/messages/release-stale-locks` recovers expired `PROCESSING` locks where `meta_message_id IS NULL`.

## 3. Retry Policy

- Transient Meta API errors (network timeouts, HTTP 429, HTTP 5xx, Meta rate limit codes) trigger exponential backoff (`retry_count < max_retries`) by updating `next_retry_at = NOW() + (2^retry_count * 60s)` and returning status to `SCHEDULED`.
- Permanent failures (revoked consent, inactive connection, invalid template, expired 24h window, or non-retryable 4xx Meta error) transition immediately to `FAILED` without blind retries, recording redacted telemetry in `message_delivery_attempts`.

## 4. Planned n8n Workflows (`automation/workflows/`)

1. `01-scheduled-message-dispatcher.json` — Cron (every 1 minute) calling `POST /api/v1/automation/messages/claim-due` and `POST /api/v1/automation/messages/:scheduledMessageId/execute` with `X-N8N-API-Key`, `X-N8N-Timestamp`, and `X-N8N-Signature`.
2. `02-stale-claim-recovery.json` — Periodic 5-minute sweep calling `POST /api/v1/automation/messages/release-stale-locks`.
3. `03-failure-alert-bridge.json` — Optional notification hook forwarding persistent failures to Brevo notification endpoint.
