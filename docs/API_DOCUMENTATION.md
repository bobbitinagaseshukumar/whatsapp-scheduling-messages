# API Documentation

## 1. Conventions

- **Base Prefix:** `/api/v1`
- **Transport:** JSON over HTTPS; cookies transmitted with `credentials: 'include'`, and Firebase ID tokens optionally supplied via `Authorization: Bearer <firebase-id-token>`.
- **CSRF Header:** State-changing cookie-authenticated endpoints (`POST`, `PUT`, `PATCH`, `DELETE`) require `X-CSRF-Token` (stateless Firebase Bearer requests without a browser session cookie validate the cryptographic Firebase token directly).
- **Success Envelope:**
  ```json
  {
    "success": true,
    "data": {},
    "meta": {}
  }
  ```
- **Error Envelope:**
  ```json
  {
    "success": false,
    "error": {
      "code": "BAD_REQUEST",
      "message": "Human-readable explanation",
      "details": [{ "field": "email", "message": "Invalid email" }],
      "requestId": "uuid"
    }
  }
  ```

---

## 2. Implemented Endpoints (Prompts 01–04)

| Method | Path                                          | Auth                              | Description                                                                                                                                                                                                        |
| ------ | --------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`  | `/api/v1/health`                              | Public                            | Returns service liveness (`200 OK`), uptime, environment, and integration configuration readiness (`configured` / `not_configured`) without leaking secrets.                                                       |
| `GET`  | `/api/v1/health/ready`                        | Public                            | Performs PostgreSQL connectivity check (`SELECT 1`); returns `200` when ready or `503` when `DATABASE_URL` is unconfigured or unreachable.                                                                         |
| `POST` | `/api/v1/auth/register`                       | Public (rate-limited)             | Accepts Firebase ID tokens (`firebaseIdToken` / `Bearer`) or strong password credentials; creates `USER` in `EMAIL_VERIFICATION_PENDING`; sends hashed 6-digit Brevo OTP. Compensates Firebase user on DB failure. |
| `POST` | `/api/v1/auth/verify-email`                   | Public (rate-limited)             | Atomically verifies 6-digit OTP hash, marks `email_verified = true`, syncs Firebase `emailVerified` when linked, transitions to `PENDING_APPROVAL`, records `approval_requests`, sends Brevo confirmation.         |
| `POST` | `/api/v1/auth/resend-verification`            | Public (rate-limited)             | Enforces 60s cooldown and hourly cap, invalidates previous OTPs, sends new Brevo OTP.                                                                                                                              |
| `POST` | `/api/v1/auth/login`                          | Public (rate-limited)             | Verifies Firebase ID token or password credentials (with safe JIT migration for legacy Supabase users); enforces `APPROVED` status; issues `HttpOnly` `ws_session` cookie and memory-only `csrfToken`.             |
| `POST` | `/api/v1/auth/firebase/session`               | Public (rate-limited)             | Exchanges a verified Firebase ID token for an `HttpOnly` `ws_session` cookie and `csrfToken` after role/status checks.                                                                                             |
| `POST` | `/api/v1/auth/logout`                         | Session / Bearer + CSRF           | Revokes active `user_sessions` row (when present) and clears auth/context cookies.                                                                                                                                 |
| `GET`  | `/api/v1/auth/me`                             | `ws_session` or Firebase Bearer   | Restores authenticated user summary and `csrfToken` across page refreshes.                                                                                                                                         |
| `GET`  | `/api/v1/auth/account-status`                 | `ws_auth_context` or `ws_session` | Returns masked email, `emailVerified`, and live `accountStatus` for `/account-pending` without public user enumeration.                                                                                            |
| `POST` | `/api/v1/auth/forgot-password`                | Public (rate-limited)             | Issues password reset OTP via Brevo and returns generic non-enumerating response.                                                                                                                                  |
| `POST` | `/api/v1/auth/reset-password`                 | Public (rate-limited)             | Verifies recovery OTP, updates Argon2id hash, revokes existing sessions, sends security notice without altering approval status.                                                                                   |
| `GET`  | `/api/v1/dashboard/access-check`              | `ws_session` + `APPROVED`         | Baseline authorization boundary check for approved user routes.                                                                                                                                                    |
| `POST` | `/api/v1/admin/auth/login`                    | Public (rate-limited)             | Administrator portal login enforcing `ADMIN` or `SUPER_ADMIN` role before issuing `ws_session` cookie and writing audit event.                                                                                     |
| `GET`  | `/api/v1/admin/dashboard/stats`               | `ADMIN` / `SUPER_ADMIN`           | Returns live aggregate user counts across all lifecycle states.                                                                                                                                                    |
| `GET`  | `/api/v1/admin/dashboard/recent-activity`     | `ADMIN` / `SUPER_ADMIN`           | Returns latest 15 append-only audit trail events.                                                                                                                                                                  |
| `GET`  | `/api/v1/admin/approvals`                     | `ADMIN` / `SUPER_ADMIN`           | Paginated, filterable approval request queue (`status`, `search`, `page`, `pageSize`).                                                                                                                             |
| `GET`  | `/api/v1/admin/approvals/:approvalId`         | `ADMIN` / `SUPER_ADMIN`           | Single approval request record and user summary.                                                                                                                                                                   |
| `POST` | `/api/v1/admin/approvals/:approvalId/approve` | `ADMIN` / `SUPER_ADMIN` + CSRF    | Transaction-locked approval (`PENDING_APPROVAL` → `APPROVED`), blocks self-approval, records audit log & status history, sends Brevo notification after commit.                                                    |
| `POST` | `/api/v1/admin/approvals/:approvalId/reject`  | `ADMIN` / `SUPER_ADMIN` + CSRF    | Transaction-locked rejection (`PENDING_APPROVAL` → `REJECTED`) with required reason, records audit log, sends Brevo rejection email (excluding internal notes).                                                    |
| `GET`  | `/api/v1/admin/users`                         | `ADMIN` / `SUPER_ADMIN`           | Server-side search, status filter, sort (`newest`, `oldest`, `name`, `lastLogin`, `status`), and pagination.                                                                                                       |
| `GET`  | `/api/v1/admin/users/:userId`                 | `ADMIN` / `SUPER_ADMIN`           | Safe user profile, roles, approval history, status transition history, and recent activity (never returns hashes/secrets).                                                                                         |
| `POST` | `/api/v1/admin/users/:userId/suspend`         | `ADMIN` / `SUPER_ADMIN` + CSRF    | Suspends `APPROVED` account with required reason, revokes all active `user_sessions`, logs audit entry, sends Brevo notice after commit.                                                                           |
| `POST` | `/api/v1/admin/users/:userId/reactivate`      | `ADMIN` / `SUPER_ADMIN` + CSRF    | Restores eligible previously approved `SUSPENDED` account back to `APPROVED` (never reactivates `REJECTED` accounts).                                                                                              |
| `GET`  | `/api/v1/admin/audit-logs`                    | `ADMIN` / `SUPER_ADMIN`           | Filtered, paginated append-only audit log query (`action`, `actorUserId`, `targetUserId`, `search`).                                                                                                               |

### Approved User Dashboard & Account Management Endpoints (Prompt 05/10)

All endpoints below require an active, authenticated `user_sessions` session cookie AND `accountStatus = APPROVED` (`requireAuth`, `requireApprovedAccount`). State-changing mutations (`PATCH`, `POST`, `DELETE`) additionally enforce memory-only `X-CSRF-Token` validation.

| Method   | Path                                          | Auth Required        | Behavior                                                                                                                                                                                                      |
| -------- | --------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/dashboard/overview`                  | Approved User        | Returns user profile summary, real active session count, setup checklist, module availability, recent safe activity, and honest zeroed module states.                                                         |
| `GET`    | `/api/v1/dashboard/activity`                  | Approved User        | Paginated, category-filterable (`ALL`, `SECURITY`, `ACCOUNT`, `ADMIN`) account activity log strictly scoped to the signed-in user (no internal notes).                                                        |
| `GET`    | `/api/v1/account/profile`                     | Approved User        | Returns the authenticated user's profile, email verification status, role, status, and timezone.                                                                                                              |
| `PATCH`  | `/api/v1/account/profile`                     | Approved User + CSRF | Updates `fullName`, optional `displayName`, and validated IANA `timezone` via strict schema (rejects `email`, `role`, or `accountStatus` mutations).                                                          |
| `POST`   | `/api/v1/account/change-password/request-otp` | Approved User + CSRF | Validates current password (or Firebase reauthentication), enforces resend cooldown & hourly cap, hashes a 6-digit OTP into `password_change_otps`, and emails it via Brevo.                                  |
| `POST`   | `/api/v1/account/change-password`             | Approved User + CSRF | Verifies current password + single-use 6-digit Brevo OTP, updates Firebase Auth & PostgreSQL credentials with rollback recovery, revokes other active sessions & Firebase refresh tokens, sends Brevo notice. |
| `GET`    | `/api/v1/account/sessions`                    | Approved User        | Lists active sessions for the authenticated user with safe metadata (`ipAddress`, `userAgent`, `isCurrent`, timestamps) without exposing token hashes.                                                        |
| `DELETE` | `/api/v1/account/sessions/:sessionId`         | Approved User + CSRF | Revokes a specific non-current session strictly owned by `req.actor.userId` (prevents cross-user session revocation and self-session deletion).                                                               |
| `GET`    | `/api/v1/account/notification-preferences`    | Approved User        | Returns persisted notification settings with server-locked `emailSecurityAlerts: true`.                                                                                                                       |
| `PATCH`  | `/api/v1/account/notification-preferences`    | Approved User + CSRF | Persists optional `emailAccountActivity` preference while rejecting attempts to disable mandatory security alerts.                                                                                            |

### WhatsApp Business Connection Endpoints (Prompt 06/10)

All endpoints below require an authenticated, approved user session (`requireAuth`, `requireApprovedAccount`) and enforce tenant isolation strictly via `req.actor.userId`. Access tokens and secrets are never returned in any response.

| Method   | Path                                                 | Auth Required        | Behavior                                                                                                                                                                                                       |
| -------- | ---------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/whatsapp/connection`                        | Approved User        | Returns Meta Embedded Signup configuration readiness (public SDK identifiers only) and the authenticated user's verified active/non-disconnected WhatsApp Business connection metadata, or `null`.             |
| `POST`   | `/api/v1/whatsapp/connections/initiate`              | Approved User + CSRF | Validates Meta & `WHATSAPP_TOKEN_ENCRYPTION_KEY` readiness (`503` if unconfigured), prevents duplicate active user connections (`409`), creates single-use nonce in `whatsapp_onboarding_sessions`.            |
| `POST`   | `/api/v1/whatsapp/connections/complete`              | Approved User + CSRF | Atomically consumes onboarding nonce, exchanges code with `graph.facebook.com`, verifies scopes/WABA/phone via `debug_token` + Graph API, encrypts token via AES-256-GCM (AAD bound), and saves row.           |
| `POST`   | `/api/v1/whatsapp/connections/:connectionId/refresh` | Approved User + CSRF | Verifies ownership, decrypts stored token server-side (rotating key version if needed), queries Meta `debug_token` + WABA + `phone_numbers`, updates connection status/health (`CONNECTED`/`EXPIRED`/`ERROR`). |
| `DELETE` | `/api/v1/whatsapp/connections/:connectionId`         | Approved User + CSRF | Verifies ownership, marks `connection_status = 'DISCONNECTED'` with `disconnected_at = NOW()`, deletes encrypted credentials cleanly, and logs `WHATSAPP_CONNECTION_DISCONNECTED`.                             |

### Multi-Tenant Contacts, Tags, CSV Import & Consent Endpoints (Prompt 07/10 & 07A)

All routes enforce `requireAuth`, `requireApprovedAccount`, and strict per-user tenant scoping via `req.actor.userId` paired with transaction-local `app.current_user_id` RLS binding in PostgreSQL. Consent defaults strictly to `UNKNOWN`.

| Method   | Path                                             | Auth Required        | Behavior                                                                                                                                                                       |
| -------- | ------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/v1/contacts`                               | Approved User        | Lists owner contacts with search, tag/consent/validation filters, pagination, and real summary stats (`totalContacts`, `validContacts`, `invalidContacts`, `optedInContacts`). |
| `GET`    | `/api/v1/contacts/consent-events`                | Approved User        | Lists owner immutable consent audit events (filterable by `contactId`, `phoneE164`, and `limit`), remaining queryable even after contact deletion.                             |
| `GET`    | `/api/v1/contacts/:contactId`                    | Approved User        | Retrieves single owner contact details and chronological `contact_consent_events` history.                                                                                     |
| `POST`   | `/api/v1/contacts`                               | Approved User + CSRF | Validates & normalizes international phone number to E.164, checks duplicates (`409`), assigns owned tags, defaults consent to `UNKNOWN`, writes audit/consent logs.           |
| `PATCH`  | `/api/v1/contacts/:contactId`                    | Approved User + CSRF | Updates owner contact metadata, normalized E.164 phone number, and assigned owned tags.                                                                                        |
| `DELETE` | `/api/v1/contacts/:contactId`                    | Approved User + CSRF | Deletes owner contact cleanly while preserving immutable `contact_consent_events` audit history with original `contact_id`, `contact_phone_e164`, and `contact_name_snapshot`. |
| `POST`   | `/api/v1/contacts/import`                        | Approved User + CSRF | Validates CSV size (max 2 MB), row limit (max 1,000), formula injection rules, E.164 formatting, duplicates, and imports rows strictly with `UNKNOWN` consent.                 |
| `GET`    | `/api/v1/contacts/import-jobs/:jobId`            | Approved User        | Retrieves import job status, counts (`createdCount`, `skippedDuplicateCount`, `failedCount`), and row error details for the owner.                                             |
| `GET`    | `/api/v1/contacts/import-jobs/:jobId/errors.csv` | Approved User        | Downloads formula-safe RFC-4180 CSV error report for failed rows.                                                                                                              |
| `GET`    | `/api/v1/contacts/tags`                          | Approved User        | Lists owner tags with associated contact counts.                                                                                                                               |
| `POST`   | `/api/v1/contacts/tags`                          | Approved User + CSRF | Creates a new unique tag scoped to the signed-in user.                                                                                                                         |
| `PATCH`  | `/api/v1/contacts/tags/:tagId`                   | Approved User + CSRF | Renames an owner tag cleanly.                                                                                                                                                  |
| `DELETE` | `/api/v1/contacts/tags/:tagId`                   | Approved User + CSRF | Deletes a tag assignment link without deleting contacts.                                                                                                                       |
| `POST`   | `/api/v1/contacts/:contactId/tags`               | Approved User + CSRF | Assigns owned tags to an owned contact.                                                                                                                                        |
| `DELETE` | `/api/v1/contacts/:contactId/tags/:tagId`        | Approved User + CSRF | Removes a tag assignment from an owned contact.                                                                                                                                |
| `POST`   | `/api/v1/contacts/:contactId/consent/opt-in`     | Approved User + CSRF | Records explicit opt-in consent (`OPTED_IN`, source, note, timestamp) and appends immutable `contact_consent_events` row.                                                      |
| `POST`   | `/api/v1/contacts/:contactId/consent/opt-out`    | Approved User + CSRF | Records opt-out (`OPTED_OUT`, source, reason, timestamp) blocking future marketing selection and appending immutable `contact_consent_events` row.                             |
| `GET`    | `/api/v1/contacts/:contactId/consent-history`    | Approved User        | Returns immutable opt-in/opt-out event timeline for the owned contact (including preserved history after contact deletion).                                                    |
| `POST`   | `/api/v1/contacts/eligibility-check`             | Approved User + CSRF | Reusable recipient validation check verifying ownership, valid E.164 number, opt-out exclusion, and explicit opt-in compliance for Prompt 08+.                                 |

### WhatsApp Message Composer, Scheduling, Automation & Webhook Endpoints (Prompt 08/10)

| Method   | Path                                                      | Auth Required               | Behavior                                                                                                                                                |
| -------- | --------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/messages/templates`                              | Approved User               | Lists synced Meta WhatsApp Business templates for the signed-in user and connection readiness.                                                          |
| `POST`   | `/api/v1/messages/templates/sync`                         | Approved User + CSRF        | Fetches templates from Meta Graph API (`/{wabaId}/message_templates`) using decrypted server-side token.                                                |
| `GET`    | `/api/v1/messages/eligibility`                            | Approved User               | Validates connection, template approval, contact ownership, phone validity, explicit opt-in consent, and 24h Meta window rules across selected targets. |
| `POST`   | `/api/v1/messages`                                        | Approved User + CSRF        | Saves or updates a `DRAFT` campaign without creating dispatchable scheduled jobs.                                                                       |
| `POST`   | `/api/v1/messages/schedule`                               | Approved User + CSRF        | Validates schedule time (`NOW` or `LATER` in IANA timezone -> UTC), Meta rules, and recipient eligibility; atomically creates campaign & jobs.          |
| `GET`    | `/api/v1/messages`                                        | Approved User               | Lists paginated `SCHEDULED`, `DRAFTS`, `SENT`, `FAILED`, or `ALL` views with search/status filters and tab counts.                                      |
| `GET`    | `/api/v1/messages/:id`                                    | Approved User               | Retrieves owned scheduled message or draft details.                                                                                                     |
| `PATCH`  | `/api/v1/messages/:id`                                    | Approved User + CSRF        | Edits an eligible `DRAFT` or unclaimed `SCHEDULED` message cleanly (`409` once processing/sent/cancelled).                                              |
| `DELETE` | `/api/v1/messages/:id`                                    | Approved User + CSRF        | Deletes an eligible saved `DRAFT` (`404` for non-draft or foreign items).                                                                               |
| `POST`   | `/api/v1/messages/:id/cancel`                             | Approved User + CSRF        | Atomically cancels an eligible `SCHEDULED` message (`409` if already processing or finalized).                                                          |
| `POST`   | `/api/v1/messages/:id/retry`                              | Approved User + CSRF        | Re-verifies active connection, contact consent, retry limit, and Meta rules before safely re-queuing a `FAILED` message.                                |
| `POST`   | `/api/v1/automation/messages/claim-due`                   | n8n API Key + HMAC          | Atomically claims due jobs via `FOR UPDATE SKIP LOCKED` and returns safe IDs only (zero tokens/credentials).                                            |
| `POST`   | `/api/v1/automation/messages/:scheduledMessageId/execute` | n8n API Key + HMAC          | Backend-owned dispatcher re-checking consent, idempotency, and template rules before calling Meta Cloud API (`SENT` only on accept).                    |
| `POST`   | `/api/v1/automation/messages/release-stale-locks`         | n8n API Key + HMAC          | Re-queues abandoned `PROCESSING` locks cleanly when no `meta_message_id` exists.                                                                        |
| `GET`    | `/api/v1/webhooks/meta`                                   | `META_WEBHOOK_VERIFY_TOKEN` | Official Meta webhook verification handshake.                                                                                                           |
| `POST`   | `/api/v1/webhooks/meta`                                   | `X-Hub-Signature-256`       | Signature-verified Meta webhook processor monotonically applying `SENT` -> `DELIVERED` -> `READ` / `FAILED`.                                            |

---

## 3. Planned Endpoints (Prompts 09–10)

| Prompt | Prefix                                                               | Planned Capabilities                                                                                                                        |
| ------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **09** | `/api/v1/messages/calendar`, `/api/v1/webhooks/meta`                 | Calendar event range queries, extended webhook message ingestion (`last_inbound_message_at`), and full message timeline analytics           |
| **10** | `/api/v1/settings/*`, `/api/v1/notifications/*`, `/api/v1/support/*` | Profile/password/email/timezone updates, session revocation, account deletion, Brevo notification preferences, and support ticket workflows |
