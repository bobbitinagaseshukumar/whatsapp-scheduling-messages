# Security & Reliability Architecture

## 1. Authentication & Session Controls

- **Password Hashing:** Argon2id (`argon2`, `memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`). Plain-text passwords are never stored or logged.
- **OTP Security:** 6-digit numeric OTPs generated with `crypto.randomInt`, stored only as keyed HMAC-SHA256 hashes (`email_verifications`, `password_reset_tokens`), verified in PostgreSQL `FOR UPDATE` row-locked transactions with constant-time `crypto.timingSafeEqual`, configurable expiration (`OTP_EXPIRY_MINUTES=10`), attempt limits (`OTP_MAX_ATTEMPTS=5`), resend cooldowns (`OTP_RESEND_COOLDOWN_SECONDS=60`), and automatic invalidation of prior unconsumed codes.
- **Session Storage:** Durable PostgreSQL `user_sessions` table storing SHA-256 `token_hash`, `csrf_token_hash`, idle expiration (`SESSION_IDLE_TTL_MINUTES`), absolute expiration (`SESSION_TTL_HOURS` / `SESSION_REMEMBER_TTL_DAYS`), and `revoked_at`. Suitable across multiple Render instances without in-memory session state.
- **Cookies (Cross-Origin Aware):**
  - `ws_session`: `HttpOnly`, `Path=/`, `Secure` in production HTTPS, `SameSite=Lax` for same-site local dev and `SameSite=None` + `Secure=true` for cross-origin Vercel + Render deployments.
  - `ws_auth_context`: Short-lived HMAC-signed `HttpOnly` cookie used solely for masked status checks (`/api/v1/auth/account-status`) during `EMAIL_VERIFICATION_PENDING` and `PENDING_APPROVAL` states — never grants dashboard access.
  - No session tokens, OTPs, or secrets are stored in `localStorage` or `sessionStorage`.
- **CSRF Protection:** Server-derived HMAC CSRF tokens returned in `/login` and `/me` JSON payloads (kept only in React memory) and validated via `X-CSRF-Token` header on state-changing cookie-authenticated requests.
- **Account Gate:** Users must satisfy `email_verified = true` **and** `account_status = 'APPROVED'` before receiving a `ws_session` cookie or accessing protected routes. Email verification transitions only to `PENDING_APPROVAL`; password resets never alter approval status.

---

## 2. Authorization & Multi-Tenant Isolation

- **Role-Based Access Control (`requireRoles`):** Enforced strictly in Express middleware on the backend (`ADMIN`, `SUPER_ADMIN` required on all `/api/v1/admin/*` endpoints). Never trust frontend claims.
- **Initial Administrator Provisioning:** No public registration route can grant `ADMIN` or `SUPER_ADMIN`. Initial `SUPER_ADMIN` provisioning uses the server-side CLI script (`backend/src/scripts/bootstrapAdmin.ts`) reading `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` from server environment variables.
- **Self-Action & Escalation Prevention:** Admin handlers and SQL constraints (`CHECK (reviewed_by IS NULL OR reviewed_by <> user_id)`) explicitly forbid administrators from approving, rejecting, suspending, or reactivating their own accounts. Only `SUPER_ADMIN` may suspend an `ADMIN` account, and `SUPER_ADMIN` accounts cannot be suspended via standard admin endpoints.
- **Transaction-Locked State Transitions:** Approvals, rejections, suspensions, and reactivations run inside `FOR UPDATE` PostgreSQL transactions preventing concurrent duplicate actions, rejecting reactivation of `REJECTED` accounts, revoking all active `user_sessions` immediately on suspension/rejection, and persisting immutable rows in `admin_audit_logs` (protected by a `BEFORE UPDATE OR DELETE` PostgreSQL trigger).
- **Strict Ownership Enforcement:** Every user-owned repository query requires `WHERE user_id = $actorUserId`. Changing an ID in an API path or query string returns `404` or `403`.
- **Supabase RLS:** Enabled across user-owned and internal security tables (`email_verifications`, `password_reset_tokens`, `user_sessions`, `admin_audit_logs`, `email_delivery_logs`, `account_status_history`) as defense-in-depth alongside backend ownership checks.

---

## 3. Sensitive Credential Protection

- **Meta WABA Access Tokens:** Encrypted at rest using **AES-256-GCM** (`ENCRYPTION_KEY`) with per-record random IVs and authentication tags before insertion into `whatsapp_connections`.
- **Browser Isolation:** Meta access tokens are never returned to the frontend or stored in `localStorage`/`sessionStorage`.
- **Log Redaction:** `backend/src/utils/logger.ts` automatically redacts keys such as `password`, `token`, `access_token`, `secret`, `api_key`, `authorization`, `cookie`, and `service_role_key`.

---

## 4. Network, Input & Webhook Security

- **Helmet & CORS:** Security HTTP headers enabled via `helmet`; CORS strictly restricted to `FRONTEND_URL` with `credentials: true`.
- **Rate Limiting:** Global API rate limiting plus tighter auth/OTP rate limits on login, registration, OTP verification, and password reset endpoints.
- **Validation & SQLi/XSS Prevention:** All request payloads validated via Zod schemas; all PostgreSQL statements use parameterized bindings (`$1, $2, ...`); React auto-escapes JSX output.
- **Meta Webhook Verification:** `GET` verification challenge checks `META_WEBHOOK_VERIFY_TOKEN`; `POST` status events verify `X-Hub-Signature-256` against `META_APP_SECRET` using constant-time comparison (`crypto.timingSafeEqual`).
- **Meta OAuth State:** Cryptographically random, signed, single-use `state` nonce tied to the authenticated user session with short expiration.
- **n8n Webhook Security:** Requests between n8n and Express require `X-N8N-API-Key` plus HMAC-SHA256 timestamped signature verification (`N8N_WEBHOOK_SECRET`).

---

## 5. Messaging Compliance & Reliability

- **No Unofficial WhatsApp Automation:** Zero QR-code scraping, WhatsApp Web session hijacking, or browser automation.
- **Consent Enforcement:** Saving a contact does not imply messaging consent. Outbound scheduling checks active opt-in consent status and excludes opted-out numbers.
- **Duplicate Prevention:** `message_jobs.idempotency_key` + PostgreSQL `FOR UPDATE SKIP LOCKED` job claiming prevents double-sends across concurrent workers or retries.
- **Auditability:** All admin approvals, rejections, suspensions, reactivations, and critical security transitions write immutable rows to `admin_audit_logs`.
- **Tenant-Scoped User Account Isolation (Prompt 05/10):** All `/api/v1/dashboard/*` and `/api/v1/account/*` handlers enforce `requireAuth` and `requireApprovedAccount`, scope every SQL query strictly to `req.actor.userId`, reject client attempts to mutate `email`, `role`, or `accountStatus` via strict Zod validation, lock `emailSecurityAlerts` to `TRUE` server-side and in PostgreSQL, omit confidential admin `internal_note` and raw token hashes from user responses, and revoke all other active sessions automatically when a user changes their password.
- **Encrypted Meta OAuth Storage & Server-Side Verification (Prompt 06/10):** Meta Embedded Signup OAuth `code` values are exchanged strictly server-side using `META_APP_SECRET`, verified via `debug_token` and Graph API asset queries (`waba_id`, `phone_numbers`) without trusting browser hints, encrypted at rest using AES-256-GCM via dedicated `WHATSAPP_TOKEN_ENCRYPTION_KEY` (with AAD tenant/connection binding and `WHATSAPP_TOKEN_PREVIOUS_KEYS` rotation support), isolated in `whatsapp_connection_credentials` (`RLS USING (FALSE)`), and omitted/redacted from all HTTP responses and structured logs.
- **Contact Isolation, E.164 Normalization, Consent Compliance & Direct-PG RLS (Prompt 07/10 & 07A):** All `/api/v1/contacts/*` endpoints scope reads/writes explicitly by `user_id = req.actor.userId` AND execute inside transaction-local `app.current_user_id` RLS contexts (`withUserTransaction` / `queryDbAsUser` via `set_config('app.current_user_id', $1, TRUE)`). Migration `0006` enforces `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` with full `app_current_user_id()` policies (supporting both `app.current_user_id` and Supabase JWT claims). Client-supplied formula control payloads (`=`, `@`, `+`, `-` formulas) are rejected on input and neutralized in downloadable CSV error reports, CSV imports are capped at 2 MB / 1,000 rows, phone numbers normalize to strict E.164 without assuming active WhatsApp accounts, new/imported contacts default strictly to `UNKNOWN` consent, `contact_consent_events` remains strictly append-only (`BEFORE UPDATE OR DELETE` trigger + zero permissive `UPDATE`/`DELETE` policies) with immutable non-FK `contact_id`, `contact_phone_e164`, and `contact_name_snapshot` snapshots that survive contact deletion cleanly, and `validateRecipientsForScheduling` blocks `OPTED_OUT` and `UNKNOWN` recipients from future marketing schedules.
- **Message Scheduling, Meta Policy Compliance, n8n Isolation & Atomic Execution (Prompt 08/10):** All `/api/v1/messages/*` endpoints require approved session + CSRF and scope every operation through `withUserTransaction` / `queryDbAsUser` + explicit `user_id` predicates. Schedules verify active `CONNECTED` WhatsApp Business accounts, Meta-approved templates (or active 24h inbound window for `SESSION_TEXT`), explicit `OPTED_IN` consent, and future server UTC timestamps converted from IANA timezones (`Asia/Kolkata` default). Internal worker logs (`message_delivery_attempts`) are locked with `FORCE ROW LEVEL SECURITY` and `FOR ALL USING (FALSE)`. Protected `/api/v1/automation/messages/*` endpoints require both `X-N8N-API-Key` and replay-resistant HMAC-SHA256 signatures, claim due jobs via PostgreSQL `FOR UPDATE SKIP LOCKED`, re-verify consent/account/connection inside the backend row lock prior to Meta API calls, deduplicate via unique `idempotency_key` + `meta_message_id` checks, and transition `SENT` -> `DELIVERED` -> `READ` exclusively from signature-verified Meta webhooks (`X-Hub-Signature-256`).
- **Supabase Cron & Least-Privilege Edge Function Dispatch (Prompt 09/10):** Cloud scheduling runs cleanly even while Render Free sleeps via `pg_cron` -> `pg_net` -> `dispatch-scheduled-messages` Edge Function without `SUPABASE_SERVICE_ROLE_KEY` or `postgres` database privileges. `pg_cron` retrieves `scheduler_edge_function_url` and `scheduler_cron_secret` from `vault.decrypted_secrets` and signs every request using `pgcrypto` HMAC-SHA256 (`X-Cron-Timestamp`, `X-Cron-Nonce`, `X-Cron-Signature` with 300s skew & replay nonce cache). The Edge Function connects via Supavisor `:6543` using the restricted `scheduler_executor` role (`NOBYPASSRLS`, zero direct table access), executes scoped `scheduler_internal` lease/compliance RPCs, and reuses the shared pure-TS compliance engine and WebCrypto AES-256-GCM decryptor (`WHATSAPP_TOKEN_ENCRYPTION_KEY`) synced from `backend/src/shared/messaging/`. See [docs/SUPABASE_CRON_EXECUTION.md](./SUPABASE_CRON_EXECUTION.md).
