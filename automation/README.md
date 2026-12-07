# n8n Automation Architecture

The external **n8n** instance acts strictly as the **background scheduling dispatcher and retry orchestrator** — never as the primary database owner or public auth server.

## Responsibilities

1. **Due-Job Polling / Triggering:** Periodically polls `POST /api/v1/automation/jobs/claim` (authenticated with `X-N8N-API-Key` + HMAC signature) to atomically claim due `SCHEDULED` jobs whose `scheduled_for_utc <= NOW()` using PostgreSQL `FOR UPDATE SKIP LOCKED`.
2. **Dispatch Execution:** Sends claimed dispatch payloads through the Express backend Meta Cloud API gateway (or authenticated dispatch worker) using encrypted user WABA credentials stored backend-side, passing an `idempotency_key` to prevent duplicate sends.
3. **Result Reporting:** Reports accepted Meta `wamid` or terminal failure details back to `POST /api/v1/automation/jobs/:jobId/result`.
4. **Delivery Status Synchronization:** Meta Cloud API delivery webhooks (`sent`, `delivered`, `read`, `failed`) arrive at the Express backend (`POST /api/v1/webhooks/meta`), are verified via `X-Hub-Signature-256`, and update `message_jobs` and `message_status_events` — optionally notifying n8n for failure alert workflows via Brevo.

See [N8N Integration Architecture](documentation/N8N_INTEGRATION_ARCHITECTURE.md) for detailed flow contracts.
