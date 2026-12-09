# Backup, Integrity Verification & Recovery Runbook

## 1. Backup Strategy Separation

This project uses two complementary backup layers:

1. **Managed Point-in-Time Recovery (PITR) / Automated Backups (Supabase):**
   - Handled at the infrastructure level via Supabase Project Settings -> Database -> Backups.
   - Restores full PostgreSQL schemas, auth credentials, encrypted WhatsApp OAuth tokens, triggers, and `pg_cron` jobs.

2. **Application Logical Audit Snapshot CLI (`db:backup` / `db:verify-backup` / `db:restore`):**
   - Captures all 20 non-secret core business tables in deterministic read-only `REPEATABLE READ` transactions (`backend/src/scripts/backupDatabase.ts`).
   - Deliberately excludes secret material (`users.password_hash`, `whatsapp_connection_credentials`, `email_verifications`, `password_reset_tokens`, `user_sessions`) so offline JSON bundles can be safely archived and audited.
   - Seals each table snapshot and the full `backup.json` bundle with SHA-256 digests in `manifest.json`.

---

## 2. Backup & Checksum Verification Commands

Run from `backend/`:

```bash
# Create a timestamped logical backup bundle under ../backups/<timestamp>/
npm run db:backup

# Verify SHA-256 checksums & row counts of an existing backup bundle
npm run db:verify-backup -- "../backups/<timestamp>"
```

---

## 3. Isolated Recovery Drill & Full Restore Workflow

Because logical backup bundles omit password hashes and encrypted WhatsApp tokens:

- Restored rows in `users` receive a non-login placeholder hash (`RESTORED_BACKUP_RESET_REQUIRED`), requiring users to sign in via Firebase/Google or reset passwords after a disaster recovery.
- WhatsApp OAuth tokens are NOT present in logical snapshots and must come from Supabase PITR or a user reconnect flow.

### Safe Live Sandbox Verification Drill (`--sandbox-tx`)

Runs against PostgreSQL by cloning all 20 table definitions + check constraints + indexes + inter-table foreign key constraints into a session-local temporary schema (`pg_temp`), inserting all backup rows in strict FK topological order (`RESTORE_TABLE_ORDER`), verifying 100% row count parity against `manifest.json`, and always executing `ROLLBACK` (leaving production data completely untouched):

```bash
npm run db:restore -- --from "../backups/<timestamp>" --sandbox-tx
```

### Dedicated Empty Database Restore (`--target-url-env`)

To restore a verified bundle permanently into a clean staging/recovery database (with migrations `0001`–`0014` already applied and zero rows present):

```bash
# Refuses automatically if target URL equals DATABASE_URL or contains existing rows
ISOLATED_RESTORE_DATABASE_URL="postgres://..." npm run db:restore -- --from "../backups/<timestamp>" --target-url-env ISOLATED_RESTORE_DATABASE_URL
```
