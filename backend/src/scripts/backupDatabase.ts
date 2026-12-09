import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PoolClient } from 'pg';
import '../config/env';
import { withTransaction } from '../database/pgPool';
import { withTransientRetry } from '../utils/retry';

export interface BackupTableSnapshot {
  table: string;
  rowCount: number;
  sha256: string;
  rows: Record<string, unknown>[];
}

export interface BackupManifest {
  formatVersion: 1;
  createdAt: string;
  databaseName: string;
  tables: Array<{
    table: string;
    rowCount: number;
    sha256: string;
  }>;
  bundleSha256: string;
}

interface BackupColumnSpec {
  name: string;
  selectExpr?: string;
}

interface BackupTableSpec {
  table: string;
  columns: ReadonlyArray<string | BackupColumnSpec>;
  optionalColumns?: ReadonlyArray<string | BackupColumnSpec>;
  orderBy: string;
}

export const BACKUP_TABLE_SPECS: ReadonlyArray<BackupTableSpec> = [
  {
    table: 'users',
    columns: [
      'id',
      { name: 'email', selectExpr: 'email::text' },
      'firebase_uid',
      'auth_provider',
      'account_status',
      'email_verified',
      'email_verified_at',
      'last_login_at',
      'deleted_at',
      'created_at',
      'updated_at',
    ],
    optionalColumns: ['archived_at', 'archived_by', 'archive_reason'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'user_profiles',
    columns: [
      'id',
      'user_id',
      'full_name',
      'display_name',
      'country_code',
      'phone_number',
      'phone_e164',
      'phone_verified',
      'phone_verified_at',
      'timezone',
      'terms_accepted_at',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'user_roles',
    columns: ['id', 'user_id', 'role', 'assigned_by', 'created_at'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'approval_requests',
    columns: [
      'id',
      'user_id',
      'status',
      'reviewed_by',
      'decision_reason',
      'internal_note',
      'submitted_at',
      'reviewed_at',
      'archived_at',
      'archived_by',
      'archive_reason',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'account_status_history',
    columns: [
      'id',
      'user_id',
      'previous_status',
      'new_status',
      'changed_by',
      'reason',
      'internal_note',
      'created_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'contacts',
    columns: [
      'id',
      'user_id',
      'full_name',
      'country_code',
      'phone_number',
      'phone_e164',
      { name: 'email', selectExpr: 'email::text' },
      'company',
      'notes',
      'validation_status',
      'validation_error',
      'consent_status',
      'consent_source',
      'consent_note',
      'consent_recorded_at',
      'opt_out_at',
      'opt_out_reason',
      'is_active',
      'archived_at',
      'archived_by',
      'archive_reason',
      'last_inbound_message_at',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'contact_tags',
    columns: ['id', 'user_id', 'name', 'normalized_name', 'created_at', 'updated_at'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'contact_tag_assignments',
    columns: ['id', 'user_id', 'contact_id', 'tag_id', 'created_at'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'contact_consent_events',
    columns: [
      'id',
      'user_id',
      'contact_id',
      'contact_phone_e164',
      'contact_name_snapshot',
      'previous_status',
      'new_status',
      'consent_source',
      'note_or_reason',
      'recorded_by_user_id',
      'created_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'whatsapp_business_accounts',
    columns: [
      'id',
      'user_id',
      'waba_id',
      'business_id',
      'business_name',
      'verification_status',
      'account_review_status',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'whatsapp_connections',
    columns: [
      'id',
      'user_id',
      'waba_account_id',
      'meta_business_id',
      'waba_id',
      'phone_number_id',
      'display_phone_number',
      'verified_name',
      'business_display_name',
      'code_verification_status',
      'quality_rating',
      'connection_status',
      'status_reason',
      'token_expires_at',
      'last_verified_at',
      'connected_at',
      'disconnected_at',
      'created_at',
      'updated_at',
    ],
    optionalColumns: ['archived_at', 'archived_by', 'archive_reason'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'whatsapp_message_templates',
    columns: [
      'id',
      'user_id',
      'waba_account_id',
      'meta_template_id',
      'name',
      'language',
      'category',
      'status',
      'components_json',
      'last_synced_at',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'message_campaigns',
    columns: [
      'id',
      'user_id',
      'whatsapp_connection_id',
      'template_id',
      'title',
      'message_type',
      'message_body',
      'template_name',
      'template_language',
      'template_variables_json',
      'selected_tag_ids',
      'target_contact_ids',
      'schedule_mode',
      'scheduled_for_utc',
      'timezone',
      'status',
      'total_recipients',
      'cancelled_at',
      'archived_at',
      'archived_by',
      'archive_reason',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'scheduled_messages',
    columns: [
      'id',
      'user_id',
      'campaign_id',
      'contact_id',
      'whatsapp_connection_id',
      'template_id',
      'recipient_name',
      'recipient_phone_e164',
      'consent_verified_at',
      'message_type',
      'rendered_body',
      'template_name',
      'template_language',
      'template_variables_json',
      'idempotency_key',
      'status',
      'scheduled_for_utc',
      'timezone',
      'retry_count',
      'max_retries',
      'next_retry_at',
      'meta_message_id',
      'failure_code',
      'failure_reason',
      'sent_at',
      'delivered_at',
      'read_at',
      'failed_at',
      'cancelled_at',
      'archived_at',
      'archived_by',
      'archive_reason',
      'created_at',
      'updated_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'message_delivery_attempts',
    columns: [
      'id',
      'user_id',
      'scheduled_message_id',
      'attempt_number',
      'worker_id',
      'idempotency_key',
      'outcome',
      'http_status',
      'meta_message_id',
      'error_code',
      'error_message',
      'raw_response_sanitized',
      'attempted_at',
    ],
    orderBy: 'attempted_at ASC',
  },
  {
    table: 'message_status_history',
    columns: [
      'id',
      'user_id',
      'scheduled_message_id',
      'previous_status',
      'new_status',
      'change_source',
      'actor_user_id',
      'meta_message_id',
      'failure_code',
      'failure_reason',
      'previous_body',
      'new_body',
      'previous_scheduled_for_utc',
      'new_scheduled_for_utc',
      'raw_metadata',
      'created_at',
    ],
    optionalColumns: [
      'event_source',
      'provider_message_id',
      'event_timestamp',
      'sanitized_event_data',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'inbound_whatsapp_messages',
    columns: [
      'id',
      'user_id',
      'whatsapp_connection_id',
      'contact_id',
      'from_phone_e164',
      'meta_message_id',
      'message_type',
      'message_body',
      'raw_payload_sanitized',
      'received_at',
      'created_at',
    ],
    orderBy: 'received_at ASC',
  },
  {
    table: 'email_delivery_logs',
    columns: [
      'id',
      'user_id',
      { name: 'recipient_email', selectExpr: 'recipient_email::text' },
      'category',
      'provider',
      'provider_message_id',
      'status',
      'error_message',
      'related_entity_type',
      'related_entity_id',
      'attempt_count',
      'provider_event_status',
      'delivered_at',
      'bounced_at',
      'dedupe_key',
      'created_at',
    ],
    optionalColumns: ['updated_at'],
    orderBy: 'created_at ASC',
  },
  {
    table: 'admin_audit_logs',
    columns: [
      'id',
      'actor_user_id',
      'target_user_id',
      'action',
      'entity_type',
      'entity_id',
      'metadata',
      'request_id',
      'archived_at',
      'archived_by',
      'archive_reason',
      'created_at',
    ],
    orderBy: 'created_at ASC',
  },
  {
    table: 'platform_settings',
    columns: ['key', 'value', 'updated_by', 'created_at', 'updated_at'],
    orderBy: 'key ASC',
  },
];

function getColumnName(col: string | BackupColumnSpec): string {
  return typeof col === 'string' ? col : col.name;
}

function getColumnSelectExpr(col: string | BackupColumnSpec): string {
  return typeof col === 'string' ? col : (col.selectExpr ?? col.name);
}

export function buildBackupSelectSql(
  spec: BackupTableSpec,
  availableColumns?: ReadonlySet<string>,
): string {
  const selectedExprs = spec.columns.map(getColumnSelectExpr);
  for (const optCol of spec.optionalColumns ?? []) {
    if (availableColumns?.has(getColumnName(optCol))) {
      selectedExprs.push(getColumnSelectExpr(optCol));
    }
  }
  return `SELECT ${selectedExprs.join(', ')} FROM ${spec.table} ORDER BY ${spec.orderBy}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export async function createLogicalSnapshotWithClient(
  client: Pick<PoolClient, 'query'>,
): Promise<{ snapshots: BackupTableSnapshot[]; manifest: BackupManifest }> {
  // Run inside REPEATABLE READ transaction when used against live DB for consistent point-in-time reads
  const dbRes = await client.query<{ db: string }>('SELECT current_database() AS db');
  const databaseName = dbRes.rows[0]?.db ?? 'postgres';

  const colRes = await client.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])`,
    [BACKUP_TABLE_SPECS.map((s) => s.table)],
  );

  const availableColumnsByTable = new Map<string, Set<string>>();
  for (const row of colRes.rows ?? []) {
    let cols = availableColumnsByTable.get(row.table_name);
    if (!cols) {
      cols = new Set<string>();
      availableColumnsByTable.set(row.table_name, cols);
    }
    cols.add(row.column_name);
  }

  const snapshots: BackupTableSnapshot[] = [];

  for (const spec of BACKUP_TABLE_SPECS) {
    const sql = buildBackupSelectSql(spec, availableColumnsByTable.get(spec.table));
    const res = await client.query<Record<string, unknown>>(sql);
    const serializedRows = JSON.stringify(res.rows);
    snapshots.push({
      table: spec.table,
      rowCount: res.rows.length,
      sha256: sha256Hex(serializedRows),
      rows: res.rows,
    });
  }

  const bundlePayload = JSON.stringify(snapshots);
  const manifest: BackupManifest = {
    formatVersion: 1,
    createdAt: new Date().toISOString(),
    databaseName,
    tables: snapshots.map((s) => ({
      table: s.table,
      rowCount: s.rowCount,
      sha256: s.sha256,
    })),
    bundleSha256: sha256Hex(bundlePayload),
  };

  return { snapshots, manifest };
}

export function writeBackupBundle(params: {
  outputDir: string;
  snapshots: BackupTableSnapshot[];
  manifest: BackupManifest;
}): { backupFile: string; manifestFile: string } {
  fs.mkdirSync(params.outputDir, { recursive: true });
  const backupFile = path.join(params.outputDir, 'backup.json');
  const manifestFile = path.join(params.outputDir, 'manifest.json');
  fs.writeFileSync(backupFile, JSON.stringify(params.snapshots, null, 2), 'utf8');
  fs.writeFileSync(manifestFile, JSON.stringify(params.manifest, null, 2), 'utf8');
  return { backupFile, manifestFile };
}

export function verifyBackupBundle(backupDir: string): {
  valid: boolean;
  verifiedTables: number;
  totalRows: number;
  errors: string[];
} {
  const backupFile = path.join(backupDir, 'backup.json');
  const manifestFile = path.join(backupDir, 'manifest.json');
  const errors: string[] = [];

  if (!fs.existsSync(backupFile) || !fs.existsSync(manifestFile)) {
    return {
      valid: false,
      verifiedTables: 0,
      totalRows: 0,
      errors: ['Backup bundle or manifest.json is missing.'],
    };
  }

  const snapshotsRaw = fs.readFileSync(backupFile, 'utf8');
  const snapshots = JSON.parse(snapshotsRaw) as BackupTableSnapshot[];
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as BackupManifest;

  const actualBundleSha = sha256Hex(JSON.stringify(snapshots));
  if (actualBundleSha !== manifest.bundleSha256) {
    errors.push('Bundle SHA-256 checksum mismatch.');
  }

  let totalRows = 0;
  for (const expectedTable of manifest.tables) {
    const snap = snapshots.find((s) => s.table === expectedTable.table);
    if (!snap) {
      errors.push(`Missing table snapshot: ${expectedTable.table}`);
      continue;
    }
    if (snap.rows.length !== expectedTable.rowCount) {
      errors.push(`Row count mismatch on ${expectedTable.table}.`);
    }
    if (sha256Hex(JSON.stringify(snap.rows)) !== expectedTable.sha256) {
      errors.push(`Table checksum mismatch on ${expectedTable.table}.`);
    }
    totalRows += snap.rows.length;
  }

  return {
    valid: errors.length === 0,
    verifiedTables: manifest.tables.length,
    totalRows,
    errors,
  };
}

async function runCli(): Promise<void> {
  const verifyIdx = process.argv.indexOf('--verify');
  if (verifyIdx !== -1) {
    const targetDir = process.argv[verifyIdx + 1];
    if (!targetDir) {
      throw new Error('Pass directory path after --verify');
    }
    const result = verifyBackupBundle(path.resolve(targetDir));
    console.log(JSON.stringify(result, null, 2));
    if (!result.valid) {
      process.exitCode = 1;
    }
    return;
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outIdx = process.argv.indexOf('--out');
  const customOut = outIdx !== -1 ? process.argv[outIdx + 1] : undefined;
  const outputDir = path.resolve(
    customOut || path.resolve(process.cwd(), '..', 'backups', timestamp),
  );

  const bundle = await withTransientRetry(
    () =>
      withTransaction(async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return createLogicalSnapshotWithClient(client);
      }),
    {
      maxAttempts: 4,
      baseDelayMs: 400,
      isRetryable: (err) => {
        const msg = err instanceof Error ? err.message : String(err);
        return /EAI_AGAIN|ENOTFOUND|ETIMEDOUT|ECONNRESET|timeout/i.test(msg);
      },
    },
  );

  const paths = writeBackupBundle({
    outputDir,
    snapshots: bundle.snapshots,
    manifest: bundle.manifest,
  });
  const check = verifyBackupBundle(outputDir);
  console.log(
    JSON.stringify(
      {
        status: check.valid ? 'BACKUP_VERIFIED' : 'BACKUP_CORRUPT',
        outputDir,
        backupFile: paths.backupFile,
        manifestFile: paths.manifestFile,
        verifiedTables: check.verifiedTables,
        totalRows: check.totalRows,
      },
      null,
      2,
    ),
  );
  if (!check.valid) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.basename(process.argv[1]).toLowerCase().includes('backupdatabase')) {
  runCli()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
