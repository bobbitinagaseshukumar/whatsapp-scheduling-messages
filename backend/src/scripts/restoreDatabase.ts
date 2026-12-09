import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import '../config/env';
import { buildPgPoolSslConfig, withPgTransientRetry } from '../database/pgPool';
import {
  BACKUP_TABLE_SPECS,
  type BackupManifest,
  type BackupTableSnapshot,
  verifyBackupBundle,
} from './backupDatabase';

/**
 * Foreign-key-safe topological restore order across all 20 backed-up tables.
 * Parent tables always precede every child table referencing them.
 */
export const RESTORE_TABLE_ORDER: readonly string[] = [
  'users',
  'user_profiles',
  'user_roles',
  'approval_requests',
  'account_status_history',
  'contacts',
  'contact_tags',
  'contact_tag_assignments',
  'contact_consent_events',
  'whatsapp_business_accounts',
  'whatsapp_connections',
  'whatsapp_message_templates',
  'message_campaigns',
  'scheduled_messages',
  'message_delivery_attempts',
  'message_status_history',
  'inbound_whatsapp_messages',
  'email_delivery_logs',
  'admin_audit_logs',
  'platform_settings',
];

export const RESTORED_USER_PASSWORD_PLACEHOLDER =
  '$argon2id$v=19$m=65536,t=3,p=1$RESTORED_BACKUP_RESET_REQUIRED$0000000000000000000000';

export interface TargetColumnMetadata {
  columnName: string;
  dataType: string;
  udtName: string;
  isNullable: boolean;
}

export interface RestoreExecutionResult {
  status: 'RESTORE_DRILL_VERIFIED' | 'RESTORE_COMPLETED';
  mode: 'sandbox-tx' | 'isolated-database';
  backupDir: string;
  rolledBack: boolean;
  restoredTables: number;
  expectedTotalRows: number;
  restoredTotalRows: number;
  verifiedCountsMatch: boolean;
  fkConstraintsChecked: number;
  tableCounts: Array<{ table: string; expected: number; restored: number }>;
}

const VALID_IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;

function assertSafeIdentifier(identifier: string, kind: string): string {
  if (!VALID_IDENTIFIER_RE.test(identifier)) {
    throw new Error(`Unsafe PostgreSQL ${kind} identifier rejected: ${identifier}`);
  }
  return identifier;
}

export function loadVerifiedBackupBundle(backupDir: string): {
  snapshots: BackupTableSnapshot[];
  manifest: BackupManifest;
  totalExpectedRows: number;
} {
  const verification = verifyBackupBundle(backupDir);
  if (!verification.valid) {
    throw new Error(`Backup verification failed before restore: ${verification.errors.join('; ')}`);
  }

  const snapshots = JSON.parse(
    fs.readFileSync(path.join(backupDir, 'backup.json'), 'utf8'),
  ) as BackupTableSnapshot[];
  const manifest = JSON.parse(
    fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'),
  ) as BackupManifest;

  return {
    snapshots,
    manifest,
    totalExpectedRows: verification.totalRows,
  };
}

export function assertIsolatedTargetUrl(params: {
  targetUrl: string | undefined;
  productionUrl: string | undefined;
  sandboxTx: boolean;
}): string {
  if (!params.targetUrl) {
    throw new Error('Target database URL is missing.');
  }
  if (!params.sandboxTx && params.productionUrl && params.targetUrl === params.productionUrl) {
    throw new Error(
      'SAFETY BLOCKED: Refusing to restore directly over primary DATABASE_URL. Use --sandbox-tx for a rolled-back verification drill or provide a dedicated empty database via --target-url-env ISOLATED_RESTORE_DATABASE_URL.',
    );
  }
  return params.targetUrl;
}

export function coerceRestoreColumnValue(
  value: unknown,
  meta: TargetColumnMetadata | undefined,
): unknown {
  if (value === undefined || value === null) {
    return null;
  }
  if (!meta) {
    return value;
  }
  const dt = meta.dataType.toLowerCase();
  const udt = meta.udtName.toLowerCase();
  if (dt === 'jsonb' || dt === 'json' || udt === 'jsonb' || udt === 'json') {
    return typeof value === 'string' ? value : JSON.stringify(value);
  }
  return value;
}

export function prepareTableInsertPlan(params: {
  table: string;
  schemaPrefix: string;
  rows: Array<Record<string, unknown>>;
  targetColumns: TargetColumnMetadata[];
}): { sql: string; valueRows: unknown[][] } | null {
  if (params.rows.length === 0) {
    return null;
  }

  assertSafeIdentifier(params.table, 'table');
  const colMap = new Map<string, TargetColumnMetadata>(
    params.targetColumns.map((c) => [c.columnName, c]),
  );

  // Determine ordered insert columns from first snapshot row + required backup-excluded defaults
  const sampleKeys = Object.keys(params.rows[0]!).filter((k) => colMap.has(k));
  const needsPasswordPlaceholder =
    params.table === 'users' &&
    colMap.has('password_hash') &&
    !sampleKeys.includes('password_hash');

  const insertCols = needsPasswordPlaceholder ? [...sampleKeys, 'password_hash'] : sampleKeys;
  if (insertCols.length === 0) {
    throw new Error(`No matching target columns found for table ${params.table}.`);
  }

  for (const col of insertCols) {
    assertSafeIdentifier(col, 'column');
  }

  const placeholders = insertCols
    .map((col, idx) => {
      const meta = colMap.get(col);
      if (meta && (meta.dataType === 'jsonb' || meta.udtName === 'jsonb')) {
        return `$${idx + 1}::jsonb`;
      }
      if (meta && (meta.dataType === 'json' || meta.udtName === 'json')) {
        return `$${idx + 1}::json`;
      }
      return `$${idx + 1}`;
    })
    .join(', ');

  const qualifiedTable = params.schemaPrefix
    ? `${assertSafeIdentifier(params.schemaPrefix, 'schema')}.${params.table}`
    : params.table;

  const sql = `INSERT INTO ${qualifiedTable} (${insertCols.join(', ')}) VALUES (${placeholders})`;

  const valueRows = params.rows.map((row) =>
    insertCols.map((col) => {
      if (col === 'password_hash' && needsPasswordPlaceholder && !(col in row)) {
        return RESTORED_USER_PASSWORD_PLACEHOLDER;
      }
      return coerceRestoreColumnValue(row[col], colMap.get(col));
    }),
  );

  return { sql, valueRows };
}

function rewriteFkDefinitionToSchema(
  conDef: string,
  targetSchema: string,
  tables: readonly string[],
): string {
  // Rewrite `REFERENCES <table>(` or `REFERENCES public.<table>(` -> `REFERENCES <targetSchema>.<table>(`
  let rewritten = conDef;
  for (const t of tables) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const refRegex = new RegExp(`REFERENCES\\s+(?:public\\.)?${escaped}\\s*\\(`, 'gi');
    rewritten = rewritten.replace(refRegex, `REFERENCES ${targetSchema}.${t}(`);
  }
  return rewritten;
}

async function queryTargetColumnsByTable(
  client: Pick<PoolClient, 'query'>,
  schemaName: string,
): Promise<Map<string, TargetColumnMetadata[]>> {
  const res = await client.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    udt_name: string;
    is_nullable: string;
  }>(
    `SELECT table_name, column_name, data_type, udt_name, is_nullable
     FROM information_schema.columns
     WHERE table_schema = $1
       AND table_name = ANY($2::text[])
     ORDER BY ordinal_position ASC`,
    [schemaName, [...RESTORE_TABLE_ORDER]],
  );

  const map = new Map<string, TargetColumnMetadata[]>();
  for (const row of res.rows) {
    let list = map.get(row.table_name);
    if (!list) {
      list = [];
      map.set(row.table_name, list);
    }
    list.push({
      columnName: row.column_name,
      dataType: row.data_type,
      udtName: row.udt_name,
      isNullable: row.is_nullable === 'YES',
    });
  }
  return map;
}

export async function executeRestoreWithClient(params: {
  client: Pick<PoolClient, 'query'>;
  backupDir: string;
  snapshots: BackupTableSnapshot[];
  manifest: BackupManifest;
  sandboxTx: boolean;
}): Promise<RestoreExecutionResult> {
  const { client, snapshots, manifest, sandboxTx } = params;
  const snapshotByTable = new Map<string, BackupTableSnapshot>(snapshots.map((s) => [s.table, s]));

  // Ensure RESTORE_TABLE_ORDER covers every table present in backup manifest
  for (const entry of manifest.tables) {
    if (!RESTORE_TABLE_ORDER.includes(entry.table)) {
      throw new Error(
        `Unsupported table in manifest missing from RESTORE_TABLE_ORDER: ${entry.table}`,
      );
    }
  }

  let targetSchemaName = 'public';
  let fkConstraintsChecked = 0;

  if (sandboxTx) {
    // PostgreSQL pg_temp schema lives purely within this session and vanishes completely on ROLLBACK
    await client.query(`SELECT set_config('search_path', 'pg_temp, public', true)`);

    for (const table of RESTORE_TABLE_ORDER) {
      assertSafeIdentifier(table, 'table');
      await client.query(
        `CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES) ON COMMIT DROP`,
      );
    }

    const tempNsRes = await client.query<{ schema_name: string }>(
      `SELECT nspname AS schema_name FROM pg_namespace WHERE oid = pg_my_temp_schema()`,
    );
    targetSchemaName = tempNsRes.rows[0]?.schema_name ?? 'pg_temp';

    // Recreate real inter-table Foreign Key constraints across the cloned pg_temp tables
    const fkRes = await client.query<{
      table_name: string;
      conname: string;
      condef: string;
    }>(
      `SELECT c.relname AS table_name, con.conname, pg_get_constraintdef(con.oid) AS condef
       FROM pg_constraint con
       JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND con.contype = 'f'
         AND c.relname = ANY($1::text[])`,
      [[...RESTORE_TABLE_ORDER]],
    );

    for (const fk of fkRes.rows) {
      const safeTable = assertSafeIdentifier(fk.table_name, 'table');
      const rewrittenDef = rewriteFkDefinitionToSchema(
        fk.condef,
        targetSchemaName,
        RESTORE_TABLE_ORDER,
      );
      // Skip external FKs referencing tables outside the backup set (none expected, safe guard)
      if (/REFERENCES\s+public\./i.test(rewrittenDef)) {
        continue;
      }
      await client.query(`ALTER TABLE ${targetSchemaName}.${safeTable} ADD ${rewrittenDef}`);
      fkConstraintsChecked += 1;
    }
  } else {
    // Dedicated empty database restore guard: abort if target already holds any rows
    for (const table of RESTORE_TABLE_ORDER) {
      assertSafeIdentifier(table, 'table');
      const existing = await client.query<{ has_row: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM public.${table} LIMIT 1) AS has_row`,
      );
      if (existing.rows[0]?.has_row) {
        throw new Error(
          `Target isolated database is not empty (found rows in public.${table}). Clear the isolated target DB before running restore.`,
        );
      }
    }
  }

  const columnsByTable = await queryTargetColumnsByTable(client, targetSchemaName);
  const schemaPrefix = sandboxTx ? targetSchemaName : 'public';

  for (const table of RESTORE_TABLE_ORDER) {
    const snapshot = snapshotByTable.get(table);
    if (!snapshot || snapshot.rows.length === 0) {
      continue;
    }
    const targetCols = columnsByTable.get(table) ?? [];
    const plan = prepareTableInsertPlan({
      table,
      schemaPrefix,
      rows: snapshot.rows,
      targetColumns: targetCols,
    });
    if (!plan) continue;
    for (const paramsRow of plan.valueRows) {
      await client.query(plan.sql, paramsRow);
    }
  }

  const tableCounts: Array<{ table: string; expected: number; restored: number }> = [];
  let expectedTotalRows = 0;
  let restoredTotalRows = 0;
  let verifiedCountsMatch = true;

  for (const manifestTable of manifest.tables) {
    const safeTable = assertSafeIdentifier(manifestTable.table, 'table');
    const cntRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ${schemaPrefix}.${safeTable}`,
    );
    const restoredCount = Number(cntRes.rows[0]?.count ?? '0');
    const expectedCount = manifestTable.rowCount;
    if (restoredCount !== expectedCount) {
      verifiedCountsMatch = false;
    }
    expectedTotalRows += expectedCount;
    restoredTotalRows += restoredCount;
    tableCounts.push({
      table: manifestTable.table,
      expected: expectedCount,
      restored: restoredCount,
    });
  }

  if (!verifiedCountsMatch) {
    throw new Error('Restored row count verification mismatch against backup manifest.');
  }

  return {
    status: sandboxTx ? 'RESTORE_DRILL_VERIFIED' : 'RESTORE_COMPLETED',
    mode: sandboxTx ? 'sandbox-tx' : 'isolated-database',
    backupDir: params.backupDir,
    rolledBack: sandboxTx,
    restoredTables: tableCounts.length,
    expectedTotalRows,
    restoredTotalRows,
    verifiedCountsMatch,
    fkConstraintsChecked,
    tableCounts,
  };
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function runCli(): Promise<void> {
  const fromArg = getArgValue('--from');
  if (!fromArg) {
    throw new Error(
      'Usage: tsx src/scripts/restoreDatabase.ts --from <backup-dir> [--sandbox-tx | --target-url-env ENV_NAME]',
    );
  }

  const backupDir = path.resolve(fromArg);
  const sandboxTx = process.argv.includes('--sandbox-tx');
  const targetEnvName = getArgValue('--target-url-env') || 'ISOLATED_RESTORE_DATABASE_URL';

  const { snapshots, manifest } = loadVerifiedBackupBundle(backupDir);

  const rawTargetUrl = sandboxTx
    ? process.env[targetEnvName] || process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
    : process.env[targetEnvName];

  const targetUrl = assertIsolatedTargetUrl({
    targetUrl: rawTargetUrl,
    productionUrl: process.env.DATABASE_URL,
    sandboxTx,
  });

  const pool = new Pool({
    connectionString: targetUrl,
    ssl: buildPgPoolSslConfig(
      targetUrl,
      process.env.NODE_ENV ?? 'development',
      process.env.DATABASE_SSL_CA,
    ),
  });

  try {
    const client = await withPgTransientRetry(() => pool.connect(), 'restore connect');
    try {
      await client.query('BEGIN');
      try {
        const result = await executeRestoreWithClient({
          client,
          backupDir,
          snapshots,
          manifest,
          sandboxTx,
        });
        if (sandboxTx) {
          await client.query('ROLLBACK');
        } else {
          await client.query('COMMIT');
        }
        console.log(JSON.stringify(result, null, 2));
      } catch (innerErr) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw innerErr;
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

// Verify static consistency between BACKUP_TABLE_SPECS and RESTORE_TABLE_ORDER at module load sanity check
for (const spec of BACKUP_TABLE_SPECS) {
  if (!RESTORE_TABLE_ORDER.includes(spec.table)) {
    throw new Error(`BACKUP_TABLE_SPECS table missing from RESTORE_TABLE_ORDER: ${spec.table}`);
  }
}

if (process.argv[1] && path.basename(process.argv[1]).toLowerCase().includes('restoredatabase')) {
  runCli()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
