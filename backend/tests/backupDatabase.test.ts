import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient, QueryResult } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  BACKUP_TABLE_SPECS,
  createLogicalSnapshotWithClient,
  verifyBackupBundle,
  writeBackupBundle,
} from '../src/scripts/backupDatabase';

describe('Logical backup and verification scripts', () => {
  it('excludes credential secrets and adapts cleanly between pre-0013 and post-0013 schemas', async () => {
    const pre0013Queries: string[] = [];
    const pre0013Client = {
      query: vi.fn(async (sql: string) => {
        const trimmed = sql.trim();
        pre0013Queries.push(trimmed);
        if (trimmed.startsWith('SELECT current_database()')) {
          return { rows: [{ db: 'postgres' }], rowCount: 1 } as unknown as QueryResult;
        }
        if (trimmed.includes('information_schema.columns')) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        return { rows: [{ id: 'row-1' }], rowCount: 1 } as unknown as QueryResult;
      }),
    } as unknown as PoolClient;

    const preBundle = await createLogicalSnapshotWithClient(pre0013Client);
    expect(preBundle.snapshots).toHaveLength(BACKUP_TABLE_SPECS.length);
    const preUsersSql = pre0013Queries.find((q) => q.includes('FROM users ')) ?? '';
    expect(preUsersSql).not.toContain('archived_at');

    const post0013Queries: string[] = [];
    const post0013Client = {
      query: vi.fn(async (sql: string) => {
        const trimmed = sql.trim();
        post0013Queries.push(trimmed);
        if (trimmed.startsWith('SELECT current_database()')) {
          return { rows: [{ db: 'postgres' }], rowCount: 1 } as unknown as QueryResult;
        }
        if (trimmed.includes('information_schema.columns')) {
          return {
            rows: [
              { table_name: 'users', column_name: 'archived_at' },
              { table_name: 'users', column_name: 'archived_by' },
              { table_name: 'users', column_name: 'archive_reason' },
              { table_name: 'whatsapp_connections', column_name: 'archived_at' },
              { table_name: 'whatsapp_connections', column_name: 'archived_by' },
              { table_name: 'whatsapp_connections', column_name: 'archive_reason' },
              { table_name: 'message_status_history', column_name: 'event_source' },
              { table_name: 'message_status_history', column_name: 'provider_message_id' },
              { table_name: 'message_status_history', column_name: 'event_timestamp' },
              { table_name: 'message_status_history', column_name: 'sanitized_event_data' },
              { table_name: 'email_delivery_logs', column_name: 'updated_at' },
            ],
            rowCount: 11,
          } as unknown as QueryResult;
        }
        return { rows: [{ id: 'row-1' }], rowCount: 1 } as unknown as QueryResult;
      }),
    } as unknown as PoolClient;

    const postBundle = await createLogicalSnapshotWithClient(post0013Client);
    expect(postBundle.manifest.tables).toHaveLength(BACKUP_TABLE_SPECS.length);

    const postUsersSql = post0013Queries.find((q) => q.includes('FROM users ')) ?? '';
    const postConnSql = post0013Queries.find((q) => q.includes('FROM whatsapp_connections ')) ?? '';
    const postHistSql =
      post0013Queries.find((q) => q.includes('FROM message_status_history ')) ?? '';
    const postEmailSql = post0013Queries.find((q) => q.includes('FROM email_delivery_logs ')) ?? '';

    expect(postUsersSql).toContain('archived_at, archived_by, archive_reason');
    expect(postConnSql).toContain('archived_at, archived_by, archive_reason');
    expect(postHistSql).toContain(
      'event_source, provider_message_id, event_timestamp, sanitized_event_data',
    );
    expect(postEmailSql).toContain('updated_at');

    const allTableNames = BACKUP_TABLE_SPECS.map((s) => s.table);
    expect(allTableNames).not.toContain('user_credentials');
    expect(allTableNames).not.toContain('whatsapp_connection_credentials');
    const allSql = post0013Queries.join('\n');
    expect(allSql).not.toContain('password_hash');
    expect(allSql).not.toContain('encrypted_access_token');
    expect(allSql).not.toContain('token_iv');
    expect(allSql).not.toContain('token_auth_tag');
  });

  it('writes backup bundles with SHA-256 checksums and detects tampering or missing files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-verify-'));
    try {
      const mockClient = {
        query: vi.fn(async (sql: string) => {
          const trimmed = sql.trim();
          if (trimmed.startsWith('SELECT current_database()')) {
            return { rows: [{ db: 'postgres' }], rowCount: 1 } as unknown as QueryResult;
          }
          if (trimmed.includes('information_schema.columns')) {
            return { rows: [], rowCount: 0 } as unknown as QueryResult;
          }
          if (trimmed.includes('FROM users ')) {
            return {
              rows: [{ id: 'u1', email: 'owner@example.com' }],
              rowCount: 1,
            } as unknown as QueryResult;
          }
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }),
      } as unknown as PoolClient;

      const bundle = await createLogicalSnapshotWithClient(mockClient);
      writeBackupBundle({
        outputDir: tmpDir,
        snapshots: bundle.snapshots,
        manifest: bundle.manifest,
      });

      const validCheck = verifyBackupBundle(tmpDir);
      expect(validCheck).toEqual({
        valid: true,
        verifiedTables: BACKUP_TABLE_SPECS.length,
        totalRows: 1,
        errors: [],
      });

      // Tamper with backup.json and ensure checksum verification catches it
      const backupFile = path.join(tmpDir, 'backup.json');
      const parsed = JSON.parse(fs.readFileSync(backupFile, 'utf8')) as typeof bundle.snapshots;
      parsed[0]!.rows[0] = { id: 'u1', email: 'tampered@example.com' };
      fs.writeFileSync(backupFile, JSON.stringify(parsed, null, 2), 'utf8');

      const tamperedCheck = verifyBackupBundle(tmpDir);
      expect(tamperedCheck.valid).toBe(false);
      expect(tamperedCheck.errors).toContain('Bundle SHA-256 checksum mismatch.');
      expect(tamperedCheck.errors).toContain('Table checksum mismatch on users.');

      const missingDirCheck = verifyBackupBundle(path.join(tmpDir, 'nonexistent'));
      expect(missingDirCheck.valid).toBe(false);
      expect(missingDirCheck.errors).toContain('Backup bundle or manifest.json is missing.');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
