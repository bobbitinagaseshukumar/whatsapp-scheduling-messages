# Database Schema Design — Supabase PostgreSQL

## 1. Global Database Standards

- **Database Provider:** Supabase PostgreSQL (connected backend-side via parameterized `pg` queries and backend service-role Supabase client).
- **Identifiers:** `UUID` primary keys generated with `gen_random_uuid()`.
- **Timestamps:** All timestamp columns use `TIMESTAMPTZ` storing **UTC** (`NOW()`). User display timezone (IANA name, e.g., `America/New_York`, `Asia/Kolkata`) is stored separately on `user_profiles.timezone` and `scheduled_messages.timezone`.
- **Implementation Plan:** Foundational extensions and enums reside in `database/migrations/0001_extensions_and_enums.sql`. Authentication, OTP, session, approval request, audit, and email delivery log tables reside in `database/migrations/0002_authentication_tables.sql`. Admin portal enhancements reside in `database/migrations/0003_admin_portal_enhancements.sql`, user dashboard/preferences in `0004`, WhatsApp connections in `0005`, contacts/consent in `0006`, scheduling in `0007`, pg_cron/Edge scheduler in `0008`, and additive Firebase UID mapping + `password_change_otps` in `database/migrations/0009_firebase_auth_and_password_change_otps.sql`.

---

## 2. Core Entity Relationships

```mermaid
erDiagram
    users ||--|| user_profiles : has
    users ||--o{ user_roles : holds
    users ||--o{ user_sessions : owns
    users ||--o{ email_verifications : verifies
    users ||--o{ password_reset_tokens : requests
    users ||--o{ approval_requests : submits
    users ||--o{ whatsapp_business_accounts : connects
    whatsapp_business_accounts ||--o{ whatsapp_connections : provides
    users ||--o{ contacts : owns
    users ||--o{ contact_groups : owns
    contact_groups ||--o{ contact_group_members : includes
    contacts ||--o{ contact_group_members : belongs_to
    contacts ||--o{ contact_consents : records
    users ||--o{ message_templates : syncs
    users ||--o{ scheduled_messages : authors
    scheduled_messages ||--o{ message_recipients : targets
    scheduled_messages ||--o{ message_jobs : generates
    message_jobs ||--o{ message_attempts : executes
    message_jobs ||--o{ message_status_events : tracks
    users ||--|| notification_preferences : configures
    users ||--o{ system_notifications : receives
    users ||--o{ support_tickets : submits
```

---

## 3. Complete 24-Table Specification

### 1. `users`

- **Purpose:** Core authentication identity and account lifecycle status.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** None.
- **Required Columns & Data Types:**
  - `id UUID`
  - `email CITEXT NOT NULL`
  - `password_hash TEXT NULL` (optional when `firebase_uid` is linked; Argon2id preserved for legacy/local accounts)
  - `firebase_uid TEXT NULL` (partial unique index `uidx_users_firebase_uid WHERE firebase_uid IS NOT NULL AND deleted_at IS NULL`)
  - `auth_provider VARCHAR(32) NOT NULL DEFAULT 'LOCAL'` (`LOCAL`, `FIREBASE`, `HYBRID`)
  - `account_status account_status_enum NOT NULL DEFAULT 'EMAIL_VERIFICATION_PENDING'`
  - `email_verified BOOLEAN NOT NULL DEFAULT FALSE`
  - `email_verified_at TIMESTAMPTZ NULL`
  - `last_login_at TIMESTAMPTZ NULL`
  - `deleted_at TIMESTAMPTZ NULL`
  - `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`
  - `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`

> **Migration 0009 Note (`password_change_otps`):** Dedicated table storing HMAC-SHA256 OTP digests (`otp_hash`), attempt counters (`attempts`, `max_attempts`), expiry (`expires_at`), single-use timestamp (`consumed_at`), and invalidation state (`invalidated_at`) for two-step existing-password updates, protected by `FORCE ROW LEVEL SECURITY` (`password_change_otps_deny_client`).

- **Constraints:** `UNIQUE (email)` (or partial unique index `WHERE deleted_at IS NULL`).
- **Indexes:** `idx_users_email`, `idx_users_account_status`.
- **User Ownership:** Self (`id = auth.uid()`).
- **Security Policies:** RLS enabled; direct public/anon access denied. Users can read only their own safe non-credential columns via backend; `password_hash` never returned by API.

### 2. `user_profiles`

- **Purpose:** Personal metadata, contact phone, and preferred IANA timezone.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `full_name VARCHAR(150) NOT NULL`, `country_code VARCHAR(10) NOT NULL`, `phone_number VARCHAR(30) NOT NULL`, `phone_e164 VARCHAR(35) NOT NULL`, `timezone VARCHAR(64) NOT NULL DEFAULT 'UTC'`, `company_name VARCHAR(150) NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id)`.
- **Indexes:** `idx_user_profiles_user_id`, `idx_user_profiles_phone_e164`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()` for select/update; admin read permitted for approval review via backend service role.

### 3. `user_roles`

- **Purpose:** Role assignments supporting `SUPER_ADMIN`, `ADMIN`, `USER`, `SUPPORT`.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `assigned_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `role user_role_enum NOT NULL DEFAULT 'USER'`, `assigned_by UUID NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id, role)`.
- **Indexes:** `idx_user_roles_user_id`, `idx_user_roles_role`.
- **User Ownership:** `user_id` (read-only for owner; mutability restricted to `SUPER_ADMIN` backend).
- **Security Policies:** RLS enabled; users may read their own roles; only `SUPER_ADMIN` via backend service role can assign/revoke roles.

### 4. `email_verifications`

- **Purpose:** Stores hashed OTP verification codes with expiration and attempt limits.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `email CITEXT NOT NULL`, `otp_hash TEXT NOT NULL`, `purpose VARCHAR(40) NOT NULL DEFAULT 'REGISTRATION'`, `attempts INTEGER NOT NULL DEFAULT 0`, `max_attempts INTEGER NOT NULL DEFAULT 5`, `expires_at TIMESTAMPTZ NOT NULL`, `consumed_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `CHECK (attempts >= 0 AND max_attempts > 0)`.
- **Indexes:** `idx_email_verifications_user_id_active (user_id, expires_at)`.
- **User Ownership:** `user_id` (internal security record).
- **Security Policies:** RLS denies all client access (`USING (false)`); accessed exclusively by Express backend service role.

### 5. `password_reset_tokens`

- **Purpose:** Stores hashed password reset OTPs/tokens with strict expiry and single-use locking.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `otp_hash TEXT NOT NULL`, `attempts INTEGER NOT NULL DEFAULT 0`, `max_attempts INTEGER NOT NULL DEFAULT 5`, `expires_at TIMESTAMPTZ NOT NULL`, `used_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `CHECK (attempts >= 0)`.
- **Indexes:** `idx_password_reset_user_expires (user_id, expires_at)`.
- **User Ownership:** `user_id` (internal security record).
- **Security Policies:** RLS `USING (false)`; strictly backend service role.

### 6. `approval_requests`

- **Purpose:** Tracks registration approval workflow, review decisions, and rejection reasons.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `status VARCHAR(30) NOT NULL` (`PENDING`, `APPROVED`, `REJECTED`), `reviewed_by UUID NULL`, `decision_reason TEXT NULL`, `submitted_at TIMESTAMPTZ NOT NULL`, `reviewed_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `CHECK (reviewed_by IS NULL OR reviewed_by <> user_id)` (prevents self-approval in DB!).
- **Indexes:** `idx_approval_requests_status`, `idx_approval_requests_user_id`.
- **User Ownership:** `user_id` (subject) + admin reviewers.
- **Security Policies:** Subject user can read own status; mutations restricted to backend `ADMIN`/`SUPER_ADMIN`.

### 7. `admin_audit_logs`

- **Purpose:** Immutable audit trail of administrative approvals, rejections, suspensions, and settings changes.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `actor_user_id UUID NOT NULL REFERENCES users(id)`, `target_user_id UUID NULL REFERENCES users(id)`
- **Required Columns & Data Types:** `id UUID`, `actor_user_id UUID NOT NULL`, `target_user_id UUID NULL`, `action VARCHAR(80) NOT NULL`, `entity_type VARCHAR(60) NOT NULL`, `entity_id UUID NULL`, `metadata JSONB NOT NULL DEFAULT '{}'`, `ip_address INET NULL`, `user_agent TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** Append-only (no `UPDATE` or `DELETE` via application roles).
- **Indexes:** `idx_audit_logs_actor`, `idx_audit_logs_target`, `idx_audit_logs_created_at DESC`.
- **User Ownership:** Platform governance (`ADMIN` / `SUPER_ADMIN`).
- **Security Policies:** RLS denies normal users; readable only by `ADMIN` / `SUPER_ADMIN` backend endpoints.

### 8. `user_sessions`

- **Purpose:** Server-tracked sessions enabling session listing, revocation, and expiration enforcement.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `token_hash TEXT NOT NULL`, `csrf_secret_hash TEXT NOT NULL`, `ip_address INET NULL`, `user_agent TEXT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `revoked_at TIMESTAMPTZ NULL`, `last_seen_at TIMESTAMPTZ NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (token_hash)`.
- **Indexes:** `idx_user_sessions_user_id`, `idx_user_sessions_expires_at`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `USING (false)` for direct client access; Express exposes safe session summaries (without hashes) to authenticated owner.

### 9. `whatsapp_business_accounts`

- **Purpose:** Stores verified Meta WhatsApp Business Accounts (WABA) authorized by a user.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `waba_id VARCHAR(64) NOT NULL`, `business_id VARCHAR(64) NULL`, `business_name VARCHAR(200) NOT NULL`, `verification_status VARCHAR(50) NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id, waba_id)`.
- **Indexes:** `idx_waba_user_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 10. `whatsapp_connections`

- **Purpose:** Stores individual connected WhatsApp Business sending phone numbers and encrypted access tokens.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `waba_account_id UUID NOT NULL REFERENCES whatsapp_business_accounts(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `waba_account_id UUID NOT NULL`, `phone_number_id VARCHAR(64) NOT NULL`, `display_phone_number VARCHAR(35) NOT NULL`, `verified_name VARCHAR(200) NOT NULL`, `encrypted_access_token TEXT NOT NULL`, `token_iv TEXT NOT NULL`, `token_auth_tag TEXT NOT NULL`, `token_expires_at TIMESTAMPTZ NULL`, `connection_status VARCHAR(30) NOT NULL` (`CONNECTED`, `EXPIRED`, `REVOKED`, `DISCONNECTED`), `health_status VARCHAR(30) NOT NULL DEFAULT 'UNKNOWN'`, `last_verified_at TIMESTAMPTZ NULL`, `connected_at TIMESTAMPTZ NOT NULL`, `disconnected_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id, phone_number_id)`.
- **Indexes:** `idx_wa_connections_user_id`, `idx_wa_connections_phone_number_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`; encrypted token columns stripped in all frontend API projections.

### 11. `contacts`

- **Purpose:** User-owned WhatsApp recipient directory with validated E.164 numbers.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `full_name VARCHAR(150) NOT NULL`, `country_code VARCHAR(10) NOT NULL`, `phone_number VARCHAR(30) NOT NULL`, `phone_e164 VARCHAR(35) NOT NULL`, `email CITEXT NULL`, `notes TEXT NULL`, `tags TEXT[] NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id, phone_e164)`.
- **Indexes:** `idx_contacts_user_id`, `idx_contacts_user_phone (user_id, phone_e164)`, `GIN (tags)`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 12. `contact_groups`

- **Purpose:** Named contact segments for multi-recipient scheduling.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `name VARCHAR(120) NOT NULL`, `description TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id, name)`.
- **Indexes:** `idx_contact_groups_user_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 13. `contact_group_members`

- **Purpose:** Many-to-many join linking user contacts to user groups.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `group_id UUID NOT NULL REFERENCES contact_groups(id) ON DELETE CASCADE`, `contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `group_id UUID NOT NULL`, `contact_id UUID NOT NULL`, `added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** `UNIQUE (group_id, contact_id)`.
- **Indexes:** `idx_group_members_group_id`, `idx_group_members_contact_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 14. `contact_consents`

- **Purpose:** Explicit opt-in / opt-out consent tracking and audit history per contact.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `contact_id UUID NOT NULL REFERENCES contacts(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `contact_id UUID NOT NULL`, `consent_status VARCHAR(20) NOT NULL` (`OPTED_IN`, `OPTED_OUT`, `UNKNOWN`), `consent_source VARCHAR(100) NOT NULL`, `evidence_note TEXT NULL`, `recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`, `is_current BOOLEAN NOT NULL DEFAULT TRUE`.
- **Constraints:** `CHECK (consent_status IN ('OPTED_IN', 'OPTED_OUT', 'UNKNOWN'))`, partial unique index `UNIQUE (contact_id) WHERE is_current = TRUE`.
- **Indexes:** `idx_contact_consents_contact_current`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 15. `message_templates`

- **Purpose:** Stores Meta-approved WhatsApp Business message templates synced for a user's WABA.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `waba_account_id UUID NOT NULL REFERENCES whatsapp_business_accounts(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `waba_account_id UUID NOT NULL`, `meta_template_id VARCHAR(64) NOT NULL`, `name VARCHAR(200) NOT NULL`, `language VARCHAR(20) NOT NULL`, `category VARCHAR(50) NOT NULL`, `status VARCHAR(30) NOT NULL`, `components JSONB NOT NULL`, `last_synced_at TIMESTAMPTZ NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (waba_account_id, meta_template_id)`.
- **Indexes:** `idx_templates_user_id`, `idx_templates_waba_status`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 16. `scheduled_messages`

- **Purpose:** Parent scheduling campaign/batch specification authored by an approved user.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `whatsapp_connection_id UUID NOT NULL REFERENCES whatsapp_connections(id)`, `template_id UUID NULL REFERENCES message_templates(id)`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `whatsapp_connection_id UUID NOT NULL`, `template_id UUID NULL`, `message_type VARCHAR(20) NOT NULL` (`TEXT`, `TEMPLATE`, `MEDIA`), `message_body TEXT NULL`, `template_variables JSONB NULL`, `media_storage_path TEXT NULL`, `scheduled_for_utc TIMESTAMPTZ NOT NULL`, `timezone VARCHAR(64) NOT NULL`, `status VARCHAR(30) NOT NULL`, `total_recipients INTEGER NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`, `cancelled_at TIMESTAMPTZ NULL`.
- **Constraints:** `CHECK (total_recipients >= 1)`.
- **Indexes:** `idx_sched_msgs_user_scheduled (user_id, scheduled_for_utc DESC)`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 17. `message_recipients`

- **Purpose:** Snapshot of each targeted recipient for a `scheduled_messages` record.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `scheduled_message_id UUID NOT NULL REFERENCES scheduled_messages(id) ON DELETE CASCADE`, `contact_id UUID NULL REFERENCES contacts(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `scheduled_message_id UUID NOT NULL`, `contact_id UUID NULL`, `recipient_name VARCHAR(150) NULL`, `recipient_phone_e164 VARCHAR(35) NOT NULL`, `consent_verified_at TIMESTAMPTZ NOT NULL`, `created_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (scheduled_message_id, recipient_phone_e164)`.
- **Indexes:** `idx_msg_recipients_schedule_id`, `idx_msg_recipients_phone`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 18. `message_jobs`

- **Purpose:** Individual dispatchable job per recipient with atomic lock claiming and idempotency key.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `scheduled_message_id UUID NOT NULL REFERENCES scheduled_messages(id) ON DELETE CASCADE`, `recipient_id UUID NOT NULL REFERENCES message_recipients(id) ON DELETE CASCADE`, `whatsapp_connection_id UUID NOT NULL REFERENCES whatsapp_connections(id)`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `scheduled_message_id UUID NOT NULL`, `recipient_id UUID NOT NULL`, `whatsapp_connection_id UUID NOT NULL`, `idempotency_key VARCHAR(128) NOT NULL`, `status VARCHAR(30) NOT NULL`, `scheduled_for_utc TIMESTAMPTZ NOT NULL`, `claimed_at TIMESTAMPTZ NULL`, `lock_expires_at TIMESTAMPTZ NULL`, `next_retry_at TIMESTAMPTZ NULL`, `retry_count INTEGER NOT NULL DEFAULT 0`, `max_retries INTEGER NOT NULL DEFAULT 3`, `meta_message_id VARCHAR(128) NULL`, `last_error_code VARCHAR(64) NULL`, `last_error_message TEXT NULL`, `submitted_at TIMESTAMPTZ NULL`, `sent_at TIMESTAMPTZ NULL`, `delivered_at TIMESTAMPTZ NULL`, `read_at TIMESTAMPTZ NULL`, `failed_at TIMESTAMPTZ NULL`, `cancelled_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (idempotency_key)`, `UNIQUE (scheduled_message_id, recipient_id)`.
- **Indexes:** `idx_msg_jobs_due (status, scheduled_for_utc) WHERE status = 'SCHEDULED'`, `idx_msg_jobs_user_status (user_id, status, scheduled_for_utc DESC)`, `idx_msg_jobs_meta_id (meta_message_id)`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`; worker claiming restricted to backend automation service.

### 19. `message_attempts`

- **Purpose:** Records every Meta Cloud API dispatch attempt, HTTP status, and error response.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `job_id UUID NOT NULL REFERENCES message_jobs(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `job_id UUID NOT NULL`, `attempt_number INTEGER NOT NULL`, `http_status INTEGER NULL`, `meta_message_id VARCHAR(128) NULL`, `error_code VARCHAR(64) NULL`, `error_message TEXT NULL`, `raw_response JSONB NULL`, `attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** `UNIQUE (job_id, attempt_number)`.
- **Indexes:** `idx_msg_attempts_job_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 20. `message_status_events`

- **Purpose:** Immutable log of official Meta Cloud API webhook delivery events (`sent`, `delivered`, `read`, `failed`).
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `job_id UUID NOT NULL REFERENCES message_jobs(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `job_id UUID NOT NULL`, `meta_message_id VARCHAR(128) NOT NULL`, `event_status VARCHAR(30) NOT NULL`, `event_timestamp_utc TIMESTAMPTZ NOT NULL`, `raw_payload JSONB NOT NULL`, `received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** `UNIQUE (meta_message_id, event_status, event_timestamp_utc)` (deduplicates Meta webhook retries).
- **Indexes:** `idx_status_events_job_id`, `idx_status_events_meta_msg_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`; written only by verified Meta webhook handler.

### 21. `notification_preferences`

- **Purpose:** User preferences for Brevo transactional alerts and in-app notifications.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `email_schedule_confirmations BOOLEAN NOT NULL DEFAULT TRUE`, `email_failure_alerts BOOLEAN NOT NULL DEFAULT TRUE`, `email_security_alerts BOOLEAN NOT NULL DEFAULT TRUE`, `in_app_alerts BOOLEAN NOT NULL DEFAULT TRUE`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `UNIQUE (user_id)`.
- **Indexes:** `idx_notif_prefs_user_id`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 22. `system_notifications`

- **Purpose:** In-app notification inbox for approvals, schedule failures, and token expiry warnings.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `category VARCHAR(50) NOT NULL`, `title VARCHAR(200) NOT NULL`, `body TEXT NOT NULL`, `is_read BOOLEAN NOT NULL DEFAULT FALSE`, `read_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** None beyond PK/FK.
- **Indexes:** `idx_sys_notifs_user_unread (user_id, is_read, created_at DESC)`.
- **User Ownership:** `user_id`.
- **Security Policies:** RLS `user_id = auth.uid()`.

### 23. `support_tickets`

- **Purpose:** User support requests and technical issue reports.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `assigned_to UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `assigned_to UUID NULL`, `subject VARCHAR(200) NOT NULL`, `category VARCHAR(60) NOT NULL`, `description TEXT NOT NULL`, `status VARCHAR(30) NOT NULL DEFAULT 'OPEN'`, `priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL'`, `created_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`.
- **Constraints:** `CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'))`.
- **Indexes:** `idx_support_tickets_user_id`, `idx_support_tickets_status`.
- **User Ownership:** `user_id` (plus explicitly permitted `SUPPORT` / `ADMIN` staff).
- **Security Policies:** RLS `user_id = auth.uid()` for owners; support/admin access gated by backend role checks.

### 24. `platform_settings`

- **Purpose:** Key-value operational configuration managed exclusively by `SUPER_ADMIN`.
- **Primary Key:** `key VARCHAR(100) PRIMARY KEY`
- **Foreign Keys:** `updated_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `key VARCHAR(100)`, `value JSONB NOT NULL`, `description TEXT NULL`, `updated_by UUID NULL`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** Primary key on `key`.
- **Indexes:** Primary key index on `key`.
- **User Ownership:** Platform-level (`SUPER_ADMIN` only).
- **Security Policies:** RLS denies all public/standard users; readable/writable only by `SUPER_ADMIN` via Express backend.

### 25. `email_delivery_logs` (Implemented in Migration `0002`)

- **Purpose:** Safe audit metadata for transactional email attempts via Brevo (never stores plaintext OTPs or secrets).
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NULL`, `recipient_email CITEXT NOT NULL`, `category VARCHAR(60) NOT NULL`, `provider VARCHAR(40) NOT NULL DEFAULT 'BREVO'`, `provider_message_id VARCHAR(200) NULL`, `status VARCHAR(30) NOT NULL`, `error_message TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** `CHECK (status IN ('SENT', 'FAILED', 'NOT_CONFIGURED'))`.
- **Indexes:** `idx_email_delivery_logs_user_id`.
- **User Ownership:** Internal operational telemetry.
- **Security Policies:** RLS `USING (FALSE)` denying client access; accessed strictly by Express backend service role.

### 26. `account_status_history` (Implemented in Migration `0003`)

- **Purpose:** Records explicit account lifecycle transitions (`previous_status` -> `new_status`, `changed_by`, `reason`, `internal_note`) to enforce valid suspension reactivation checks and full user auditability.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `changed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL`
- **Required Columns & Data Types:** `id UUID`, `user_id UUID NOT NULL`, `previous_status account_status_enum NOT NULL`, `new_status account_status_enum NOT NULL`, `changed_by UUID NULL`, `reason TEXT NULL`, `internal_note TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **Constraints:** `CHECK (previous_status <> new_status)`.
- **Indexes:** `idx_account_status_history_user_created`.
- **User Ownership:** Governance/audit record.
- **Security Policies:** RLS `USING (FALSE)` denying client access; managed strictly by Express backend.

### 27. `user_notification_preferences` & Profile Enhancements (Implemented in Migration `0004`)

- **Profile Extension:** `user_profiles.display_name VARCHAR(120) NULL` adds an optional display name editable by approved users alongside `full_name` and `timezone`.
- **Purpose (`user_notification_preferences`):** Stores per-user email notification toggles cleanly with a database check constraint preventing disabling mandatory security alerts.
- **Primary Key:** `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- **Foreign Keys:** `user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE`
- **Columns & Constraints:** `email_security_alerts BOOLEAN NOT NULL DEFAULT TRUE CHECK (email_security_alerts = TRUE)`, `email_account_activity BOOLEAN NOT NULL DEFAULT TRUE`, `email_delivery_notifications BOOLEAN NOT NULL DEFAULT FALSE`, `email_schedule_reminders BOOLEAN NOT NULL DEFAULT FALSE`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ`.
- **Indexes:** `idx_admin_audit_logs_target_created`, `idx_user_sessions_user_active`.
- **User Ownership:** Strictly owned by `user_id`.
- **Security Policies:** RLS `SELECT` and `UPDATE` restricted to `auth.uid() = user_id`; accessed server-side by the Express backend.

### 28. `whatsapp_business_accounts`, `whatsapp_connections`, `whatsapp_connection_credentials`, & `whatsapp_onboarding_sessions` (Implemented in Migration `0005`)

- **Initial Connection Policy:** Supports 1 active WhatsApp phone connection per approved user (`idx_wa_connections_active_user_unique`) while retaining disconnected history (`disconnected_at IS NOT NULL`) and preventing any active `phone_number_id` from being linked across multiple tenants simultaneously (`idx_wa_connections_active_phone_unique`).
- **Encrypted Credential Separation (`whatsapp_connection_credentials`):** Isolates AES-256-GCM ciphertexts (`encrypted_access_token`, `token_iv`, `token_auth_tag`, `key_version`, AAD bound to `user_id` + `connection_id`) in a separate table protected by RLS `FOR ALL USING (FALSE)` and purged immediately when a user disconnects.
- **Single-Use OAuth Onboarding (`whatsapp_onboarding_sessions`):** Tracks short-lived HMAC-hashed `state_nonce` values locked via `FOR UPDATE` during completion to prevent replay or cross-user injection; protected by RLS `FOR ALL USING (FALSE)`.

### 29. `contacts`, `contact_tags`, `contact_tag_assignments`, `contact_consent_events`, & `contact_import_jobs` (Implemented in Migration `0006`, Audited in Prompt `07A`)

- **`app_current_user_id()` & RLS Enforcement Across Direct `pg` Connections:** Express connects directly to PostgreSQL via `pg.Pool` (`pgPool.ts`) rather than Supabase PostgREST user JWTs. `withUserTransaction(userId, ...)` and `queryDbAsUser(userId, ...)` validate the tenant UUID and execute `SELECT set_config('app.current_user_id', $1, TRUE)` transaction-locally inside `BEGIN ... COMMIT` so pooled connections never leak tenant identity. Migration `0006` defines `app_current_user_id()` reading `app.current_user_id` with fallback to Supabase JWT claims (`request.jwt.claim.sub` / `request.jwt.claims->>'sub'`), enables `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on all 5 tables, and enforces full `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies (`SELECT`/`INSERT` only on `contact_consent_events`; `contact_tag_assignments` `INSERT` also checks ownership of both `contact_id` and `tag_id`). Backend SQL queries still keep explicit `WHERE user_id = $1` filters alongside RLS.
- **`contacts`:** Stores user-owned contacts with normalized `phone_e164` (`UNIQUE (user_id, phone_e164)`), `validation_status` (`VALID`/`INVALID`), and consent snapshot (`consent_status` defaulting strictly to `'UNKNOWN'`, `consent_source`, `consent_note`, `consent_recorded_at`, `opt_out_at`, `opt_out_reason`).
- **`contact_tags` & `contact_tag_assignments`:** User-scoped tags with case-insensitive `UNIQUE (user_id, normalized_name)` and cascade cleanup on `contact_tag_assignments` so deleting a tag or contact removes link rows cleanly without breaking contacts or consent audits.
- **`contact_consent_events`:** Strictly append-only immutable consent history (`BEFORE UPDATE OR DELETE` trigger `trg_contact_consent_events_immutable` rejecting any update or delete, plus zero permissive `UPDATE`/`DELETE` RLS policies). Stores `contact_id UUID NOT NULL` as an immutable historical UUID snapshot **without** a foreign key or `ON DELETE SET NULL` to `contacts(id)`, along with `contact_phone_e164` and `contact_name_snapshot`, so deleting a contact succeeds cleanly with zero or multiple consent events while preserving complete audit records.
- **`contact_import_jobs`:** Records CSV file metadata, `created_count`, `skipped_duplicate_count`, `failed_count`, and row-level error payloads (`error_rows_json`) for downloadable sanitized error reporting under full `SELECT`/`INSERT`/`UPDATE` owner RLS.

### 30. `whatsapp_message_templates`, `message_campaigns`, `scheduled_messages`, & `message_delivery_attempts` (Implemented in Migration `0007`)

- **Schema & Compliance Overview:** See detailed documentation in [docs/MESSAGE_SCHEDULING.md](./MESSAGE_SCHEDULING.md).
- **`contacts.last_inbound_message_at`:** Tracks last customer reply timestamp for verifying Meta's 24-hour customer service window on `SESSION_TEXT` messages.
- **`whatsapp_message_templates` & `message_campaigns` & `scheduled_messages`:** Enforce `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` via `app_current_user_id() = user_id`, unique `idempotency_key` deduplication, UTC timestamps alongside original IANA `timezone`, and partial claim index `idx_scheduled_messages_due_claim`. Also upgrades `0005` WhatsApp connection policies to `app_current_user_id()`.
- **`message_delivery_attempts`:** Internal execution log locked behind `FORCE ROW LEVEL SECURITY` and `FOR ALL USING (FALSE)` (`message_delivery_attempts_deny_client`).

### 31. Supabase Cron & Least-Privilege Edge Execution Layer (Implemented in Migration `0008`)

- **Guide:** See [docs/SUPABASE_CRON_EXECUTION.md](./SUPABASE_CRON_EXECUTION.md).
- **Extensions:** Enables `pg_cron` (`pg_catalog`) and `pg_net` (`extensions`).
- **Least-Privilege Worker Role (`scheduler_executor`):** Dedicated `NOBYPASSRLS` / `NOSUPERUSER` role with zero direct table privileges on `public`, `auth`, or `vault`, granted `EXECUTE` strictly on scoped RPCs inside non-exposed schema `scheduler_internal`.
- **Internal Schema (`scheduler_internal`):** Contains `scheduler_settings` and `cron_dispatch_runs` (both protected with `FORCE ROW LEVEL SECURITY` + `FOR ALL USING (FALSE)`), plus `release_stale_locks()`, `claim_due_jobs()` (`FOR UPDATE OF sm SKIP LOCKED`), `begin_job_execution()` (precheck + lease verification), `finalize_job_execution()`, `get_scheduler_health_summary()`, and `pg_cron` trigger function `trigger_edge_dispatcher()` registered every minute as `whatsapp_dispatch_scheduled_messages`.
