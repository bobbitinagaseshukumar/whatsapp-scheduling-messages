import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient, QueryResult } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  BACKUP_TABLE_SPECS,
  createLogicalSnapshotWithClient,
  writeBackupBundle,
} from '../src/scripts/backupDatabase';
import {
  assertIsolatedTargetUrl,
  coerceRestoreColumnValue,
  executeRestoreWithClient,
  loadVerifiedBackupBundle,
  prepareTableInsertPlan,
  RESTORE_TABLE_ORDER,
  RESTORED_USER_PASSWORD_PLACEHOLDER,
} from '../src/scripts/restoreDatabase';

describe('Logical database restore verification & safety guards (Phase J)', () => {
  it('maintains topological FK order matching all backed-up tables and blocks overwriting production DATABASE_URL', () => {
    const backedUpTables = BACKUP_TABLE_SPECS.map((s) => s.table);
    expect(RESTORE_TABLE_ORDER).toHaveLength(backedUpTables.length);
    for (const table of backedUpTables) {
      expect(RESTORE_TABLE_ORDER).toContain(table);
    }
    expect(RESTORE_TABLE_ORDER.indexOf('users')).toBe(0);
    expect(RESTORE_TABLE_ORDER.indexOf('whatsapp_business_accounts')).toBeLessThan(
      RESTORE_TABLE_ORDER.indexOf('whatsapp_connections'),
    );
    expect(RESTORE_TABLE_ORDER.indexOf('message_campaigns')).toBeLessThan(
      RESTORE_TABLE_ORDER.indexOf('scheduled_messages'),
    );
    expect(RESTORE_TABLE_ORDER.indexOf('scheduled_messages')).toBeLessThan(
      RESTORE_TABLE_ORDER.indexOf('message_status_history'),
    );

    expect(() =>
      assertIsolatedTargetUrl({
        targetUrl: 'postgres://prod.example.com:5432/postgres',
        productionUrl: 'postgres://prod.example.com:5432/postgres',
        sandboxTx: false,
      }),
    ).toThrow(/SAFETY BLOCKED/i);

    expect(
      assertIsolatedTargetUrl({
        targetUrl: 'postgres://prod.example.com:5432/postgres',
        productionUrl: 'postgres://prod.example.com:5432/postgres',
        sandboxTx: true,
      }),
    ).toBe('postgres://prod.example.com:5432/postgres');
  });

  it('rejects tampered backup bundles before attempting any database restore', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-tamper-'));
    try {
      const mockClient = {
        query: vi.fn(async (sql: string) => {
          if (sql.includes('SELECT current_database()')) {
            return { rows: [{ db: 'postgres' }], rowCount: 1 } as unknown as QueryResult;
          }
          if (sql.includes('information_schema.columns')) {
            return { rows: [], rowCount: 0 } as unknown as QueryResult;
          }
          return { rows: [{ id: '1' }], rowCount: 1 } as unknown as QueryResult;
        }),
      } as unknown as PoolClient;

      const { snapshots, manifest } = await createLogicalSnapshotWithClient(mockClient);
      const { backupFile } = writeBackupBundle({ outputDir: tmpDir, snapshots, manifest });
      expect(() => loadVerifiedBackupBundle(tmpDir)).not.toThrow();

      // Tamper row payload on disk
      const tampered = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
      tampered[0].rows[0].email = 'attacker@evil.test';
      fs.writeFileSync(backupFile, JSON.stringify(tampered), 'utf8');

      expect(() => loadVerifiedBackupBundle(tmpDir)).toThrow(/checksum mismatch/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('injects non-login password placeholder for users and casts jsonb values accurately during restore', () => {
    expect(
      coerceRestoreColumnValue(['Var1'], {
        columnName: 'template_variables_json',
        dataType: 'jsonb',
        udtName: 'jsonb',
        isNullable: false,
      }),
    ).toBe('["Var1"]');

    const usersPlan = prepareTableInsertPlan({
      table: 'users',
      schemaPrefix: 'pg_temp_1',
      rows: [{ id: 'u-1', email: 'alice@example.com', email_verified: true }],
      targetColumns: [
        { columnName: 'id', dataType: 'uuid', udtName: 'uuid', isNullable: false },
        { columnName: 'email', dataType: 'USER-DEFINED', udtName: 'citext', isNullable: false },
        { columnName: 'email_verified', dataType: 'boolean', udtName: 'bool', isNullable: false },
        { columnName: 'password_hash', dataType: 'text', udtName: 'text', isNullable: false },
      ],
    });

    expect(usersPlan).not.toBeNull();
    expect(usersPlan!.sql).toContain(
      'INSERT INTO pg_temp_1.users (id, email, email_verified, password_hash)',
    );
    expect(usersPlan!.valueRows[0]).toEqual([
      'u-1',
      'alice@example.com',
      true,
      RESTORED_USER_PASSWORD_PLACEHOLDER,
    ]);
  });

  it('verifies restored row counts against manifest in sandbox mode', async () => {
    const executedSql: string[] = [];
    const client = {
      query: vi.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('pg_my_temp_schema()')) {
          return { rows: [{ schema_name: 'pg_temp_7' }], rowCount: 1 } as unknown as QueryResult;
        }
        if (sql.includes('FROM pg_constraint')) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (sql.includes('information_schema.columns')) {
          return {
            rows: [
              {
                table_name: 'users',
                column_name: 'id',
                data_type: 'uuid',
                udt_name: 'uuid',
                is_nullable: 'NO',
              },
              {
                table_name: 'users',
                column_name: 'email',
                data_type: 'text',
                udt_name: 'text',
                is_nullable: 'NO',
              },
              {
                table_name: 'users',
                column_name: 'password_hash',
                data_type: 'text',
                udt_name: 'text',
                is_nullable: 'NO',
              },
            ],
            rowCount: 3,
          } as unknown as QueryResult;
        }
        if (sql.startsWith('SELECT COUNT(*)::text AS count')) {
          if (sql.includes('.users')) {
            return { rows: [{ count: '1' }], rowCount: 1 } as unknown as QueryResult;
          }
          return { rows: [{ count: '0' }], rowCount: 1 } as unknown as QueryResult;
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }),
    } as unknown as PoolClient;

    const result = await executeRestoreWithClient({
      client,
      backupDir: '/tmp/sample-backup',
      snapshots: [
        { table: 'users', rowCount: 1, sha256: 'a', rows: [{ id: 'u-1', email: 'a@test.com' }] },
      ],
      manifest: {
        formatVersion: 1,
        createdAt: new Date().toISOString(),
        databaseName: 'postgres',
        tables: [{ table: 'users', rowCount: 1, sha256: 'a' }],
        bundleSha256: 'bundle',
      },
      sandboxTx: true,
    });

    expect(result.status).toBe('RESTORE_DRILL_VERIFIED');
    expect(result.rolledBack).toBe(true);
    expect(result.verifiedCountsMatch).toBe(true);
    expect(result.restoredTotalRows).toBe(1);
    expect(executedSql.some((q) => q.includes('INSERT INTO pg_temp_7.users'))).toBe(true);
  });
});
