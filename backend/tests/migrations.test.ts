import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient, QueryResult } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  discoverMigrationFiles,
  ensureDatabaseSchemaReadyOnStartup,
  executeMigrationsWithPool,
  validateMigrationFilesSafety,
  verifyMigrationObjectsInTx,
} from '../src/scripts/runMigrations';

describe('database migration runner (0001-0014)', () => {
  it('discovers and validates all fourteen sequential migration files without destructive or unsafe DDL', () => {
    const files = discoverMigrationFiles();
    expect(files.map((f) => f.version)).toEqual([
      '0001',
      '0002',
      '0003',
      '0004',
      '0005',
      '0006',
      '0007',
      '0008',
      '0009',
      '0010',
      '0011',
      '0012',
      '0013',
      '0014',
    ]);
    expect(() => validateMigrationFilesSafety(files)).not.toThrow();

    const migration0009 = files.find((f) => f.version === '0009')!;
    expect(migration0009.sql).toContain('ADD COLUMN IF NOT EXISTS firebase_uid');
    expect(migration0009.sql).toContain('CREATE TABLE IF NOT EXISTS password_change_otps');
    expect(migration0009.sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(migration0009.sql).not.toContain('DELETE FROM users');

    const migration0010 = files.find((f) => f.version === '0010')!;
    expect(migration0010.sql).toContain('CREATE TABLE IF NOT EXISTS email_change_otps');
    expect(migration0010.sql).toContain('FORCE ROW LEVEL SECURITY');

    const migration0011 = files.find((f) => f.version === '0011')!;
    expect(migration0011.sql).toContain('CREATE TABLE IF NOT EXISTS admin_login_otps');
    expect(migration0011.sql).toContain('CREATE TABLE IF NOT EXISTS platform_settings');
    expect(migration0011.sql).toContain('FORCE ROW LEVEL SECURITY');

    const migration0013 = files.find((f) => f.version === '0013')!;
    expect(migration0013.sql).toContain('ADD COLUMN IF NOT EXISTS archived_at');
    expect(migration0013.sql).toContain('trg_users_no_delete');
    expect(migration0013.sql).toContain('trg_contacts_no_delete');
    expect(migration0013.sql).toContain('ON DELETE RESTRICT');
    expect(migration0013.sql).toContain('trg_message_status_history_sync_fields');
    expect(migration0013.sql).toContain('u.archived_at IS NULL');

    const migration0014 = files.find((f) => f.version === '0014')!;
    expect(migration0014.sql).toContain('CREATE TABLE IF NOT EXISTS api_rate_limit_buckets');
    expect(migration0014.sql).toContain('CREATE TABLE IF NOT EXISTS processed_webhook_events');
    expect(migration0014.sql).toContain('CREATE TABLE IF NOT EXISTS email_outbox_jobs');
    expect(migration0014.sql).toContain('FORCE ROW LEVEL SECURITY');
  });

  it('verifies migration 0009, 0010, and 0011 database objects in transaction', async () => {
    const mockClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        if (sql.includes("c.relname = 'email_change_otps'")) {
          return {
            rows: [
              {
                tablename: 'email_change_otps',
                relrowsecurity: true,
                relforcerowsecurity: true,
              },
            ],
            rowCount: 1,
          } as unknown as QueryResult;
        }
        if (sql.includes('c.relname = ANY($1::text[])')) {
          const requested = (params?.[0] as string[]) ?? [];
          return {
            rows: requested.map((tablename) => ({
              tablename,
              relrowsecurity: true,
              relforcerowsecurity: true,
            })),
            rowCount: requested.length,
          } as unknown as QueryResult;
        }
        if (sql.includes('FROM pg_class c')) {
          return {
            rows: [
              {
                tablename: 'password_change_otps',
                relrowsecurity: true,
                relforcerowsecurity: true,
              },
            ],
            rowCount: 1,
          } as unknown as QueryResult;
        }
        if (sql.includes('AS ok')) {
          return { rows: [{ ok: true }], rowCount: 1 } as unknown as QueryResult;
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }),
    } as unknown as PoolClient;

    const verified0009 = await verifyMigrationObjectsInTx(mockClient, '0009');
    expect(verified0009).toEqual([
      'col:users.firebase_uid',
      'col:users.auth_provider',
      'index:uidx_users_firebase_uid',
      'table:password_change_otps',
      'index:idx_password_change_otps_user_active',
      'policy:password_change_otps_deny_client',
    ]);

    const verified0010 = await verifyMigrationObjectsInTx(mockClient, '0010');
    expect(verified0010).toEqual([
      'table:email_change_otps',
      'col:email_change_otps.new_email',
      'index:idx_email_change_otps_user_active',
      'policy:email_change_otps_deny_client',
    ]);

    const verified0011 = await verifyMigrationObjectsInTx(mockClient, '0011');
    expect(verified0011).toEqual([
      'table:admin_login_otps',
      'table:platform_settings',
      'index:idx_admin_login_otps_user_active',
      'trigger:trg_admin_audit_logs_skip_when_blocked',
    ]);

    const verified0014 = await verifyMigrationObjectsInTx(mockClient, '0014');
    expect(verified0014).toEqual([
      'table:api_rate_limit_buckets',
      'table:processed_webhook_events',
      'table:email_outbox_jobs',
    ]);
  });

  it('rejects any migration referencing the protected n8n schema', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-n8n-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, '0001_bad.sql'),
        'DROP TABLE n8n.credentials CASCADE;',
        'utf8',
      );
      const files = discoverMigrationFiles(tmpDir);
      expect(() => validateMigrationFilesSafety(files)).toThrow();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('skips already-applied migrations with matching checksums and runs pending migrations in transactions', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-run-'));
    try {
      const sql1 = 'CREATE EXTENSION IF NOT EXISTS "pgcrypto";';
      const sql2 = 'CREATE TABLE IF NOT EXISTS users (id UUID PRIMARY KEY);';
      fs.writeFileSync(path.join(tmpDir, '0001_extensions_and_enums.sql'), sql1, 'utf8');
      fs.writeFileSync(path.join(tmpDir, '0002_authentication_tables.sql'), sql2, 'utf8');
      const sum1 = crypto.createHash('sha256').update(sql1, 'utf8').digest('hex');
      const executedSql: string[] = [];

      const mockClient = {
        query: vi.fn(async (sql: string, params?: unknown[]) => {
          const trimmed = sql.trim();
          executedSql.push(trimmed);
          if (trimmed.startsWith('SELECT current_database()')) {
            return {
              rows: [{ db: 'postgres', usr: 'postgres' }],
              rowCount: 1,
            } as unknown as QueryResult;
          }
          if (trimmed.includes("to_regclass('public.app_schema_migrations')")) {
            return { rows: [{ exists: true }], rowCount: 1 } as unknown as QueryResult;
          }
          if (trimmed.includes('FROM public.app_schema_migrations')) {
            return {
              rows: [
                {
                  version: '0001',
                  filename: '0001_extensions_and_enums.sql',
                  checksum_sha256: sum1,
                  applied_at: new Date(),
                },
              ],
              rowCount: 1,
            } as unknown as QueryResult;
          }
          if (trimmed.includes('FROM pg_class c')) {
            const requested = (params?.[0] as string[]) ?? [];
            return {
              rows: requested.map((tablename) => ({
                tablename,
                relrowsecurity: true,
                relforcerowsecurity: true,
              })),
              rowCount: requested.length,
            } as unknown as QueryResult;
          }
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }),
        release: vi.fn(),
      } as unknown as PoolClient;

      const fakePool = { connect: async () => mockClient } as unknown as Pick<Pool, 'connect'>;
      const summary = await executeMigrationsWithPool({
        clientPool: fakePool,
        migrationsDir: tmpDir,
      });

      expect(summary.steps.map((s) => ({ version: s.version, status: s.status }))).toEqual([
        { version: '0001', status: 'skipped' },
        { version: '0002', status: 'applied' },
      ]);
      expect(executedSql).not.toContain(sql1);
      expect(executedSql).toContain(sql2);
      expect(executedSql).toContain('BEGIN');
      expect(executedSql).toContain('COMMIT');

      const dryRunSummary = await executeMigrationsWithPool({
        clientPool: fakePool,
        migrationsDir: tmpDir,
        dryRunStatusOnly: true,
      });
      expect(dryRunSummary.steps.map((s) => ({ version: s.version, status: s.status }))).toEqual([
        { version: '0001', status: 'skipped' },
        { version: '0002', status: 'pending' },
      ]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rolls back immediately on migration failure and refuses to record a failed migration', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-fail-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, '0001_broken.sql'),
        'CREATE EXTENSION IF NOT EXISTS "pgcrypto";',
        'utf8',
      );
      const executed: string[] = [];

      const failClient = {
        query: vi.fn(async (sql: string) => {
          const trimmed = sql.trim();
          executed.push(trimmed);
          if (trimmed.startsWith('SELECT current_database()')) {
            return {
              rows: [{ db: 'postgres', usr: 'postgres' }],
              rowCount: 1,
            } as unknown as QueryResult;
          }
          if (trimmed.includes("to_regclass('public.app_schema_migrations')")) {
            return { rows: [{ exists: true }], rowCount: 1 } as unknown as QueryResult;
          }
          if (trimmed.includes('FROM public.app_schema_migrations')) {
            return { rows: [], rowCount: 0 } as unknown as QueryResult;
          }
          if (trimmed.includes('CREATE EXTENSION')) {
            throw new Error('simulated syntax error');
          }
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }),
        release: vi.fn(),
      } as unknown as PoolClient;

      const fakePool = { connect: async () => failClient } as unknown as Pick<Pool, 'connect'>;
      await expect(
        executeMigrationsWithPool({ clientPool: fakePool, migrationsDir: tmpDir }),
      ).rejects.toThrow('simulated syntax error');

      expect(executed).toContain('ROLLBACK');
      expect(executed.some((s) => s.includes('INSERT INTO public.app_schema_migrations'))).toBe(
        false,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('applies additive migration 0009 at startup when users exists without firebase_uid or tracking table', async () => {
    const executed: string[] = [];
    const client = {
      query: vi.fn(async (sql: string) => {
        const trimmed = sql.trim();
        executed.push(trimmed);
        if (trimmed.includes('AS has_tracking')) {
          return {
            rows: [{ has_tracking: false, has_users_table: true, has_firebase_uid: false }],
            rowCount: 1,
          } as unknown as QueryResult;
        }
        if (trimmed.includes('FROM pg_class c')) {
          return {
            rows: [
              {
                tablename: 'password_change_otps',
                relrowsecurity: true,
                relforcerowsecurity: true,
              },
            ],
            rowCount: 1,
          } as unknown as QueryResult;
        }
        if (trimmed.includes('AS ok')) {
          return { rows: [{ ok: true }], rowCount: 1 } as unknown as QueryResult;
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }),
      release: vi.fn(),
    } as unknown as PoolClient;

    const fakePool = { connect: async () => client } as unknown as Pick<Pool, 'connect'>;
    const result = await ensureDatabaseSchemaReadyOnStartup(fakePool);
    expect(result).toEqual({ action: 'applied_0009_fallback', appliedVersions: ['0009'] });
    expect(executed).toContain('COMMIT');
  });
});
