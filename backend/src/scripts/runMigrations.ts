import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import '../config/env';
import { buildPgPoolSslConfig, withPgTransientRetry } from '../database/pgPool';

const MIGRATIONS_ADVISORY_LOCK_KEY = 88421007;
const MIGRATION_FILE_PATTERN = /^(\d{4})_[a-z0-9_]+\.sql$/i;

export interface MigrationFile {
  version: string;
  filename: string;
  fullPath: string;
  sql: string;
  checksumSha256: string;
}

export interface AppliedMigrationRecord {
  version: string;
  filename: string;
  checksumSha256: string;
  appliedAt: Date;
}

export type MigrationExecutionStatus = 'applied' | 'skipped' | 'pending';

export interface MigrationStepResult {
  version: string;
  filename: string;
  status: MigrationExecutionStatus;
  executionMs: number;
  verifiedObjects: string[];
}

export interface MigrationRunSummary {
  databaseName: string;
  databaseUser: string;
  steps: MigrationStepResult[];
}

export function resolveDefaultMigrationsDir(): string {
  const fromCwd = path.resolve(process.cwd(), '..', 'database', 'migrations');
  if (fs.existsSync(fromCwd)) {
    return fromCwd;
  }
  const fromRepoRootCwd = path.resolve(process.cwd(), 'database', 'migrations');
  if (fs.existsSync(fromRepoRootCwd)) {
    return fromRepoRootCwd;
  }
  return path.resolve(__dirname, '..', '..', '..', 'database', 'migrations');
}

export function discoverMigrationFiles(
  migrationsDir: string = resolveDefaultMigrationsDir(),
): MigrationFile[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory does not exist: ${migrationsDir}`);
  }

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && MIGRATION_FILE_PATTERN.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const seenVersions = new Set<string>();
  const files: MigrationFile[] = [];

  for (const filename of entries) {
    const match = MIGRATION_FILE_PATTERN.exec(filename);
    if (!match) continue;
    const version = match[1]!;
    if (seenVersions.has(version)) {
      throw new Error(`Duplicate migration version detected: ${version}`);
    }
    seenVersions.add(version);

    const fullPath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    if (sql.trim().length === 0) {
      throw new Error(`Migration file ${filename} is empty.`);
    }

    const checksumSha256 = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
    files.push({ version, filename, fullPath, sql, checksumSha256 });
  }

  return files;
}

function stripSqlComments(sql: string): string {
  return sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

export function validateMigrationFilesSafety(files: readonly MigrationFile[]): void {
  if (files.length === 0) {
    throw new Error('No SQL migration files found.');
  }

  for (let i = 0; i < files.length; i++) {
    const file = files[i]!;
    const expectedVersion = String(i + 1).padStart(4, '0');
    if (file.version !== expectedVersion) {
      throw new Error(
        `Unexpected migration order at index ${i}: expected ${expectedVersion}, found ${file.version} (${file.filename}).`,
      );
    }

    const uncommentedSql = stripSqlComments(file.sql);

    if (/\bDROP\s+(TABLE|SCHEMA|DATABASE)\b/i.test(uncommentedSql)) {
      throw new Error(`Destructive DDL (DROP TABLE/SCHEMA/DATABASE) blocked in ${file.filename}.`);
    }
    if (/\bTRUNCATE\b/i.test(uncommentedSql)) {
      throw new Error(`Destructive TRUNCATE blocked in ${file.filename}.`);
    }
    if (
      /\bn8n\s*\./i.test(uncommentedSql) ||
      /\b(?:SCHEMA|search_path)[^;]*\bn8n\b/i.test(uncommentedSql)
    ) {
      throw new Error(`Migration ${file.filename} references protected n8n schema.`);
    }

    if (file.version === '0006') {
      const requiredPrompt07aMarkers = [
        'app_current_user_id',
        'contact_name_snapshot',
        'FORCE ROW LEVEL SECURITY',
        'DROP CONSTRAINT IF EXISTS contact_consent_events_contact_id_fkey',
      ];
      for (const marker of requiredPrompt07aMarkers) {
        if (!file.sql.includes(marker)) {
          throw new Error(
            `Migration 0006 (${file.filename}) is missing required Prompt 07A marker: ${marker}`,
          );
        }
      }
    }
  }
}

async function assertTrue(client: PoolClient, sql: string, errorMessage: string): Promise<void> {
  const res = await client.query<{ ok: boolean }>(sql);
  if (!res.rows[0]?.ok) {
    throw new Error(errorMessage);
  }
}

export async function verifyMigrationObjectsInTx(
  client: PoolClient,
  version: string,
): Promise<string[]> {
  switch (version) {
    case '0001': {
      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto')
          AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'citext')
          AND EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'user_role_enum' AND n.nspname = 'public')
          AND EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE t.typname = 'account_status_enum' AND n.nspname = 'public')
          AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'set_updated_at_timestamp' AND n.nspname = 'public')
        ) AS ok`,
        'Migration 0001 verification failed: missing extension, enum, or trigger function.',
      );
      return [
        'ext:pgcrypto',
        'ext:citext',
        'enum:user_role_enum',
        'enum:account_status_enum',
        'fn:set_updated_at_timestamp()',
      ];
    }

    case '0002': {
      const tables = [
        'users',
        'user_profiles',
        'user_roles',
        'email_verifications',
        'password_reset_tokens',
        'approval_requests',
        'user_sessions',
        'admin_audit_logs',
        'email_delivery_logs',
      ];
      const res = await client.query<{ tablename: string; relrowsecurity: boolean }>(
        `SELECT c.relname AS tablename, c.relrowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (res.rows.length !== tables.length || res.rows.some((r) => !r.relrowsecurity)) {
        throw new Error('Migration 0002 verification failed: missing auth table or RLS disabled.');
      }
      return tables.map((t) => `table:${t}`);
    }

    case '0003': {
      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'approval_requests' AND column_name = 'internal_note')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'admin_audit_logs' AND column_name = 'request_id')
          AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'account_status_history' AND c.relrowsecurity = TRUE)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'admin_audit_logs' AND t.tgname = 'trg_admin_audit_logs_immutable' AND NOT t.tgisinternal)
        ) AS ok`,
        'Migration 0003 verification failed: missing admin columns, account_status_history, or audit trigger.',
      );
      return [
        'col:approval_requests.internal_note',
        'col:admin_audit_logs.request_id',
        'trigger:trg_admin_audit_logs_immutable',
        'table:account_status_history',
      ];
    }

    case '0004': {
      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_profiles' AND column_name = 'display_name')
          AND EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'user_notification_preferences' AND c.relrowsecurity = TRUE)
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_user_sessions_user_active')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_admin_audit_logs_target_created')
        ) AS ok`,
        'Migration 0004 verification failed: missing profile display_name, notification prefs, or dashboard indexes.',
      );
      return [
        'col:user_profiles.display_name',
        'table:user_notification_preferences',
        'index:idx_user_sessions_user_active',
        'index:idx_admin_audit_logs_target_created',
      ];
    }

    case '0005': {
      const tables = [
        'whatsapp_business_accounts',
        'whatsapp_connections',
        'whatsapp_connection_credentials',
        'whatsapp_onboarding_sessions',
      ];
      const res = await client.query<{ tablename: string; relrowsecurity: boolean }>(
        `SELECT c.relname AS tablename, c.relrowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (res.rows.length !== tables.length || res.rows.some((r) => !r.relrowsecurity)) {
        throw new Error(
          'Migration 0005 verification failed: missing WhatsApp table or RLS disabled.',
        );
      }
      return tables.map((t) => `table:${t}`);
    }

    case '0006': {
      const tables = [
        'contacts',
        'contact_tags',
        'contact_tag_assignments',
        'contact_consent_events',
        'contact_import_jobs',
      ];
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (
        tblRes.rows.length !== tables.length ||
        tblRes.rows.some((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      ) {
        throw new Error(
          'Migration 0006 verification failed: missing contact table or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE p.proname = 'app_current_user_id' AND n.nspname = 'public')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contact_consent_events' AND column_name = 'contact_name_snapshot')
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'contact_consent_events' AND t.tgname = 'trg_contact_consent_events_immutable' AND NOT t.tgisinternal)
          AND NOT EXISTS (SELECT 1 FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid WHERE c.relname = 'contact_consent_events' AND con.confrelid = 'public.contacts'::regclass)
        ) AS ok`,
        'Migration 0006 verification failed: missing app_current_user_id(), contact_name_snapshot, immutable trigger, or conflicting contacts FK remains.',
      );

      return [
        'fn:app_current_user_id()',
        ...tables.map((t) => `table:${t}`),
        'col:contact_consent_events.contact_name_snapshot',
        'trigger:trg_contact_consent_events_immutable',
      ];
    }

    case '0007': {
      const tables = [
        'whatsapp_message_templates',
        'message_campaigns',
        'scheduled_messages',
        'message_delivery_attempts',
      ];
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (
        tblRes.rows.length !== tables.length ||
        tblRes.rows.some((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      ) {
        throw new Error(
          'Migration 0007 verification failed: missing scheduling table or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'last_inbound_message_at')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_scheduled_messages_due_claim')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_scheduled_messages_user_status_time')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'message_delivery_attempts' AND policyname = 'message_delivery_attempts_deny_client')
        ) AS ok`,
        'Migration 0007 verification failed: missing contacts.last_inbound_message_at, indexes, or internal attempt RLS lock.',
      );

      return [
        'col:contacts.last_inbound_message_at',
        ...tables.map((t) => `table:${t}`),
        'index:idx_scheduled_messages_due_claim',
        'policy:message_delivery_attempts_deny_client',
      ];
    }

    case '0008': {
      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
          AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net')
          AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'scheduler_executor' AND NOT rolbypassrls AND NOT rolsuper)
          AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'scheduler_internal')
          AND EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'scheduler_internal' AND p.proname = 'claim_due_jobs'
          )
          AND EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'scheduler_internal' AND p.proname = 'begin_job_execution'
          )
          AND EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'scheduler_internal' AND p.proname = 'finalize_job_execution'
          )
          AND EXISTS (
            SELECT 1 FROM pg_proc p
            JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'scheduler_internal' AND p.proname = 'trigger_edge_dispatcher'
          )
        ) AS ok`,
        'Migration 0008 verification failed: missing pg_cron, pg_net, scheduler_executor role, or scheduler_internal functions.',
      );
      return [
        'ext:pg_cron',
        'ext:pg_net',
        'role:scheduler_executor',
        'schema:scheduler_internal',
        'fn:scheduler_internal.claim_due_jobs',
        'fn:scheduler_internal.begin_job_execution',
        'fn:scheduler_internal.finalize_job_execution',
        'fn:scheduler_internal.trigger_edge_dispatcher',
      ];
    }

    case '0009': {
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = 'password_change_otps'`,
      );
      if (
        tblRes.rows.length !== 1 ||
        !tblRes.rows[0]?.relrowsecurity ||
        !tblRes.rows[0]?.relforcerowsecurity
      ) {
        throw new Error(
          'Migration 0009 verification failed: password_change_otps missing or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'firebase_uid')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'auth_provider')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uidx_users_firebase_uid')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_password_change_otps_user_active')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'password_change_otps' AND policyname = 'password_change_otps_deny_client')
        ) AS ok`,
        'Migration 0009 verification failed: missing firebase_uid mapping column, index, or password_change_otps RLS policy.',
      );

      return [
        'col:users.firebase_uid',
        'col:users.auth_provider',
        'index:uidx_users_firebase_uid',
        'table:password_change_otps',
        'index:idx_password_change_otps_user_active',
        'policy:password_change_otps_deny_client',
      ];
    }

    case '0010': {
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = 'email_change_otps'`,
      );
      if (
        tblRes.rows.length !== 1 ||
        !tblRes.rows[0]?.relrowsecurity ||
        !tblRes.rows[0]?.relforcerowsecurity
      ) {
        throw new Error(
          'Migration 0010 verification failed: email_change_otps missing or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'email_change_otps' AND column_name = 'new_email')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_email_change_otps_user_active')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'email_change_otps' AND policyname = 'email_change_otps_deny_client')
        ) AS ok`,
        'Migration 0010 verification failed: missing new_email column, index, or email_change_otps RLS policy.',
      );

      return [
        'table:email_change_otps',
        'col:email_change_otps.new_email',
        'index:idx_email_change_otps_user_active',
        'policy:email_change_otps_deny_client',
      ];
    }

    case '0011': {
      const tables = ['admin_login_otps', 'platform_settings'];
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (
        tblRes.rows.length !== tables.length ||
        tblRes.rows.some((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      ) {
        throw new Error(
          'Migration 0011 verification failed: admin_login_otps or platform_settings missing or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_admin_login_otps_user_active')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admin_login_otps' AND policyname = 'admin_login_otps_deny_client')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_settings' AND policyname = 'platform_settings_deny_client')
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'admin_audit_logs' AND t.tgname = 'trg_admin_audit_logs_skip_when_blocked' AND NOT t.tgisinternal)
        ) AS ok`,
        'Migration 0011 verification failed: missing admin_login_otps index, policies, or audit log trigger.',
      );

      return [
        'table:admin_login_otps',
        'table:platform_settings',
        'index:idx_admin_login_otps_user_active',
        'trigger:trg_admin_audit_logs_skip_when_blocked',
      ];
    }

    case '0012': {
      const tables = [
        'message_status_history',
        'profile_change_otps',
        'inbound_whatsapp_messages',
        'in_app_notifications',
      ];
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (
        tblRes.rows.length !== tables.length ||
        tblRes.rows.some((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      ) {
        throw new Error(
          'Migration 0012 verification failed: missing table or FORCE ROW LEVEL SECURITY not enabled.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'scheduled_messages' AND column_name = 'archived_at')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_profiles' AND column_name = 'phone_verified')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'email_delivery_logs' AND column_name = 'dedupe_key')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'uidx_email_delivery_logs_dedupe_key')
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'scheduled_messages' AND t.tgname = 'trg_scheduled_messages_no_delete' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'message_delivery_attempts' AND t.tgname = 'trg_message_delivery_attempts_no_delete' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'message_status_history' AND t.tgname = 'trg_message_status_history_immutable' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM information_schema.referential_constraints WHERE constraint_schema = 'public' AND constraint_name = 'scheduled_messages_user_id_fkey' AND delete_rule = 'RESTRICT')
        ) AS ok`,
        'Migration 0012 verification failed: missing permanent retention columns, triggers, indexes, or RESTRICT foreign keys.',
      );

      return [
        ...tables.map((t) => `table:${t}`),
        'trigger:trg_scheduled_messages_no_delete',
        'trigger:trg_message_delivery_attempts_no_delete',
        'trigger:trg_message_status_history_immutable',
        'index:uidx_email_delivery_logs_dedupe_key',
      ];
    }

    case '0013': {
      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'archived_at')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'archived_by')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'archive_reason')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'whatsapp_connections' AND column_name = 'archived_at')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'email_delivery_logs' AND column_name = 'updated_at')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'message_status_history' AND column_name = 'event_source')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'message_status_history' AND column_name = 'provider_message_id')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'message_status_history' AND column_name = 'event_timestamp')
          AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'message_status_history' AND column_name = 'sanitized_event_data')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_users_archived_at')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_contacts_user_archived_at')
          AND EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_scheduled_messages_archived_at')
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'users' AND t.tgname = 'trg_users_no_delete' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'contacts' AND t.tgname = 'trg_contacts_no_delete' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'message_campaigns' AND t.tgname = 'trg_message_campaigns_no_delete' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'message_status_history' AND t.tgname = 'trg_message_status_history_sync_fields' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM information_schema.referential_constraints WHERE constraint_schema = 'public' AND constraint_name = 'scheduled_messages_contact_id_fkey' AND delete_rule = 'RESTRICT')
          AND EXISTS (SELECT 1 FROM information_schema.referential_constraints WHERE constraint_schema = 'public' AND constraint_name = 'whatsapp_connections_user_id_fkey' AND delete_rule = 'RESTRICT')
          AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'scheduler_internal' AND p.proname = 'trigger_edge_dispatcher')
        ) AS ok`,
        'Migration 0013 verification failed: missing archiving columns, archive indexes, permanent delete triggers, status history sync trigger, RESTRICT foreign keys, or hardened trigger_edge_dispatcher.',
      );

      return [
        'col:users.archived_at',
        'col:whatsapp_connections.archived_at',
        'col:message_status_history.event_source',
        'index:idx_users_archived_at',
        'trigger:trg_users_no_delete',
        'trigger:trg_contacts_no_delete',
        'trigger:trg_message_campaigns_no_delete',
        'trigger:trg_message_status_history_sync_fields',
        'function:scheduler_internal.trigger_edge_dispatcher',
      ];
    }

    case '0014': {
      const tables = ['api_rate_limit_buckets', 'processed_webhook_events', 'email_outbox_jobs'];
      const tblRes = await client.query<{
        tablename: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])`,
        [tables],
      );
      if (
        tblRes.rows.length !== tables.length ||
        tblRes.rows.some((r) => !r.relrowsecurity || !r.relforcerowsecurity)
      ) {
        throw new Error(
          'Migration 0014 verification failed: missing security/outbox table or FORCE ROW LEVEL SECURITY.',
        );
      }

      await assertTrue(
        client,
        `SELECT (
          EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'email_outbox_jobs' AND t.tgname = 'trg_email_outbox_jobs_updated_at' AND NOT t.tgisinternal)
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'api_rate_limit_buckets' AND policyname = 'api_rate_limit_buckets_deny_client')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'processed_webhook_events' AND policyname = 'processed_webhook_events_deny_client')
          AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'email_outbox_jobs' AND policyname = 'email_outbox_jobs_deny_client')
        ) AS ok`,
        'Migration 0014 verification failed: missing updated_at trigger or deny-client RLS policies.',
      );

      return tables.map((t) => `table:${t}`);
    }

    default:
      return [];
  }
}

export async function ensureMigrationTrackingTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS public.app_schema_migrations (
      version VARCHAR(20) PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      checksum_sha256 VARCHAR(64) NOT NULL,
      applied_by VARCHAR(100) NOT NULL DEFAULT CURRENT_USER,
      execution_ms INTEGER NOT NULL CHECK (execution_ms >= 0),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    ALTER TABLE public.app_schema_migrations ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS app_schema_migrations_deny_client ON public.app_schema_migrations;
    CREATE POLICY app_schema_migrations_deny_client ON public.app_schema_migrations
      FOR ALL USING (FALSE);
  `);
}

export interface RunMigrationsOptions {
  clientPool: Pick<Pool, 'connect'>;
  migrationsDir?: string;
  dryRunStatusOnly?: boolean;
}

export async function executeMigrationsWithPool(
  options: RunMigrationsOptions,
): Promise<MigrationRunSummary> {
  const files = discoverMigrationFiles(options.migrationsDir);
  validateMigrationFilesSafety(files);

  const client = await withPgTransientRetry(
    () => options.clientPool.connect(),
    'migration runner connect',
  );
  try {
    const infoRes = await withPgTransientRetry(
      () =>
        client.query<{ db: string; usr: string }>(
          'SELECT current_database() AS db, current_user AS usr',
        ),
      'migration metadata check',
    );
    const databaseName = infoRes.rows[0]?.db ?? 'unknown';
    const databaseUser = infoRes.rows[0]?.usr ?? 'unknown';

    if (databaseUser === 'n8n_user') {
      throw new Error(
        'Refusing to run application migrations as restricted n8n_user role. Use the administrative Postgres connection.',
      );
    }

    await client.query('SELECT pg_advisory_lock($1)', [MIGRATIONS_ADVISORY_LOCK_KEY]);
    try {
      const trackingExistsRes = await client.query<{ exists: boolean }>(
        `SELECT (to_regclass('public.app_schema_migrations') IS NOT NULL) AS exists`,
      );
      const hasTrackingTable = Boolean(trackingExistsRes.rows[0]?.exists);

      if (!hasTrackingTable && !options.dryRunStatusOnly) {
        await client.query('BEGIN');
        try {
          await ensureMigrationTrackingTable(client);
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        }
      }

      const appliedMap = new Map<string, AppliedMigrationRecord>();
      if (hasTrackingTable || !options.dryRunStatusOnly) {
        const appliedRes = await client.query<{
          version: string;
          filename: string;
          checksum_sha256: string;
          applied_at: Date;
        }>(
          'SELECT version, filename, checksum_sha256, applied_at FROM public.app_schema_migrations ORDER BY version ASC',
        );
        for (const row of appliedRes.rows) {
          appliedMap.set(row.version, {
            version: row.version,
            filename: row.filename,
            checksumSha256: row.checksum_sha256,
            appliedAt: row.applied_at,
          });
        }
      }

      const steps: MigrationStepResult[] = [];

      for (const file of files) {
        const existing = appliedMap.get(file.version);
        if (existing) {
          if (existing.checksumSha256 !== file.checksumSha256) {
            throw new Error(
              `Checksum mismatch for already-applied migration ${file.version} (${file.filename}). Refusing to rerun blindly.`,
            );
          }
          steps.push({
            version: file.version,
            filename: file.filename,
            status: 'skipped',
            executionMs: 0,
            verifiedObjects: [],
          });
          continue;
        }

        if (options.dryRunStatusOnly) {
          steps.push({
            version: file.version,
            filename: file.filename,
            status: 'pending',
            executionMs: 0,
            verifiedObjects: [],
          });
          continue;
        }

        const startedAt = Date.now();
        await client.query('BEGIN');
        try {
          await client.query(file.sql);
          const verifiedObjects = await verifyMigrationObjectsInTx(client, file.version);
          const executionMs = Math.max(0, Date.now() - startedAt);
          await client.query(
            `INSERT INTO public.app_schema_migrations (version, filename, checksum_sha256, execution_ms)
             VALUES ($1, $2, $3, $4)`,
            [file.version, file.filename, file.checksumSha256, executionMs],
          );
          await client.query('COMMIT');
          steps.push({
            version: file.version,
            filename: file.filename,
            status: 'applied',
            executionMs,
            verifiedObjects,
          });
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }

      return { databaseName, databaseUser, steps };
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATIONS_ADVISORY_LOCK_KEY]);
    }
  } finally {
    client.release();
  }
}

export async function ensureDatabaseSchemaReadyOnStartup(
  clientPool: Pick<Pool, 'connect'>,
  migrationsDir: string = resolveDefaultMigrationsDir(),
): Promise<{
  action: 'migrated' | 'applied_0009_fallback' | 'up_to_date';
  appliedVersions: string[];
}> {
  const client = await clientPool.connect();
  let schemaState: {
    hasTracking: boolean;
    hasUsersTable: boolean;
    hasFirebaseUid: boolean;
  };
  try {
    const res = await client.query<{
      has_tracking: boolean;
      has_users_table: boolean;
      has_firebase_uid: boolean;
    }>(`
      SELECT
        (to_regclass('public.app_schema_migrations') IS NOT NULL) AS has_tracking,
        (to_regclass('public.users') IS NOT NULL) AS has_users_table,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'users'
            AND column_name = 'firebase_uid'
        ) AS has_firebase_uid
    `);
    schemaState = {
      hasTracking: Boolean(res.rows[0]?.has_tracking),
      hasUsersTable: Boolean(res.rows[0]?.has_users_table),
      hasFirebaseUid: Boolean(res.rows[0]?.has_firebase_uid),
    };
  } finally {
    client.release();
  }

  if (schemaState.hasTracking || !schemaState.hasUsersTable) {
    const summary = await executeMigrationsWithPool({ clientPool, migrationsDir });
    const appliedVersions = summary.steps
      .filter((step) => step.status === 'applied')
      .map((step) => step.version);
    return {
      action: appliedVersions.length > 0 ? 'migrated' : 'up_to_date',
      appliedVersions,
    };
  }

  if (schemaState.hasFirebaseUid) {
    return { action: 'up_to_date', appliedVersions: [] };
  }

  // Fallback for databases bootstrapped manually without app_schema_migrations tracking:
  // apply additive migration 0009 safely once if firebase_uid column is missing.
  const files = discoverMigrationFiles(migrationsDir);
  const migration0009 = files.find((f) => f.version === '0009');
  if (!migration0009) {
    return { action: 'up_to_date', appliedVersions: [] };
  }

  const upgradeClient = await clientPool.connect();
  try {
    await upgradeClient.query('SELECT pg_advisory_lock($1)', [MIGRATIONS_ADVISORY_LOCK_KEY]);
    try {
      await upgradeClient.query('BEGIN');
      try {
        await upgradeClient.query(migration0009.sql);
        await verifyMigrationObjectsInTx(upgradeClient, '0009');
        await upgradeClient.query('COMMIT');
      } catch (err) {
        await upgradeClient.query('ROLLBACK');
        throw err;
      }
    } finally {
      await upgradeClient.query('SELECT pg_advisory_unlock($1)', [MIGRATIONS_ADVISORY_LOCK_KEY]);
    }
  } finally {
    upgradeClient.release();
  }

  return { action: 'applied_0009_fallback', appliedVersions: ['0009'] };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('ERROR: DATABASE_URL must be configured in backend/.env or environment.');
    process.exit(1);
  }

  const dryRunStatusOnly = process.argv.includes('--status');
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: buildPgPoolSslConfig(
      databaseUrl,
      process.env.NODE_ENV ?? 'development',
      process.env.DATABASE_SSL_CA,
    ),
  });

  try {
    const summary = await withPgTransientRetry(
      () => executeMigrationsWithPool({ clientPool: pool, dryRunStatusOnly }),
      dryRunStatusOnly ? 'migration status query' : 'migration execution',
    );
    console.log(
      JSON.stringify(
        {
          mode: dryRunStatusOnly ? 'status' : 'apply',
          database: summary.databaseName,
          role: summary.databaseUser,
          steps: summary.steps,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.basename(process.argv[1]).toLowerCase().startsWith('runmigrations');

if (isDirectExecution) {
  main().catch((error) => {
    console.error('FAILED:', error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
