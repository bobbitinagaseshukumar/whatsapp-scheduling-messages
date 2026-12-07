# Supabase Row Level Security (RLS) Policy Plan

## Core Isolation Principles

1. **RLS Enabled by Default:** Every user-owned table created in Prompts 03–09 will have `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` enabled.
2. **Backend Express API Gateway:** Client browsers **never** connect directly to Supabase with `SUPABASE_SERVICE_ROLE_KEY`. All business API requests flow through the Express backend, which validates the user's HTTP-only session cookie, checks `account_status = 'APPROVED'`, and explicitly filters every repository query by `user_id = req.actor.userId`.
3. **Defense-in-Depth RLS Policies:**
   - Standard user-owned tables (`user_profiles`, `contacts`, `contact_tags`, `contact_tag_assignments`, `contact_consent_events`, `contact_import_jobs`, `whatsapp_connections`, `message_templates`, `scheduled_messages`, `message_recipients`, `message_jobs`, `notification_preferences`, `system_notifications`, `support_tickets`) enforce tenant ownership via `app_current_user_id() = user_id` (`COALESCE(app.current_user_id, request.jwt.claim.sub)` — supporting both Express direct `pg.Pool` transaction-local `set_config` contexts and Supabase JWT contexts). Contact tables (`0006_contacts_and_consent.sql`) additionally enable `FORCE ROW LEVEL SECURITY`, full `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies (`SELECT`/`INSERT` only for immutable `contact_consent_events`), and non-bypass `pgPool` helpers (`withUserTransaction` / `queryDbAsUser`). Note: database roles with `SUPERUSER` or `BYPASSRLS` inherently bypass PostgreSQL RLS unless downgraded via `SET LOCAL ROLE`, so production runtime application connections should use a non-superuser role without `BYPASSRLS`.
   - Sensitive internal security tables (`email_verifications`, `password_reset_tokens`, `user_sessions`, `admin_audit_logs`, `platform_settings`, encrypted WhatsApp tokens) deny public/anon access entirely (`USING (false)`) and are only accessible to the Express backend service role.
   - Admin-only tables (`approval_requests`, `admin_audit_logs`, `platform_settings`) restrict read/write policies to verified `ADMIN` and `SUPER_ADMIN` actors via backend RBAC middleware.

Detailed table-by-table policies are documented in [docs/DATABASE_SCHEMA.md](../../docs/DATABASE_SCHEMA.md).
