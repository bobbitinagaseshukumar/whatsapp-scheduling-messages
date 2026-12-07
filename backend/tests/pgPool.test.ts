import { Pool, type PoolClient, type QueryResult } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { buildPgPoolSslConfig, queryDbAsUser, withUserTransaction } from '../src/database/pgPool';

describe('pgPool transaction-local tenant RLS context helpers', () => {
  const originalDatabaseUrl = env.DATABASE_URL;

  afterEach(() => {
    vi.restoreAllMocks();
    (env as { DATABASE_URL?: string }).DATABASE_URL = originalDatabaseUrl;
  });

  it('builds Supabase-compatible SSL options in production unless DATABASE_SSL_CA or localhost is used', () => {
    expect(
      buildPgPoolSslConfig(
        'postgresql://postgres.abc:pass@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres',
        'production',
      ),
    ).toEqual({ rejectUnauthorized: false });

    expect(
      buildPgPoolSslConfig(
        'postgresql://postgres.abc:pass@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres',
        'production',
        '---CA-CERT---',
      ),
    ).toEqual({ ca: '---CA-CERT---', rejectUnauthorized: true });

    expect(buildPgPoolSslConfig('postgresql://user:pass@localhost:5432/test', 'production')).toBe(
      undefined,
    );
  });

  it('rejects non-UUID tenant identifiers before checking out a database connection', async () => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';
    const connectSpy = vi.spyOn(Pool.prototype, 'connect');

    await expect(queryDbAsUser('not-a-uuid', 'SELECT 1')).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_TENANT_CONTEXT',
    });
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it('binds transaction-local app.current_user_id before running queries and commits cleanly', async () => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';

    const executed: Array<{ sql: string; params?: unknown[] }> = [];
    const release = vi.fn();
    const fakeClient = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        executed.push({ sql, params });
        return { rows: [{ ok: 1 }], rowCount: 1 } as unknown as QueryResult;
      }),
      release,
    } as unknown as PoolClient;

    vi.spyOn(Pool.prototype, 'connect').mockImplementation(async () => fakeClient);

    const tenantId = '11111111-1111-4111-8111-111111111111';
    const res = await queryDbAsUser<{ ok: number }>(
      tenantId,
      'SELECT * FROM contacts WHERE user_id = $1',
      [tenantId],
    );

    expect(res.rows).toEqual([{ ok: 1 }]);
    expect(executed.map((entry) => entry.sql)).toEqual([
      'BEGIN',
      "SELECT set_config('app.current_user_id', $1, TRUE)",
      'SELECT * FROM contacts WHERE user_id = $1',
      'COMMIT',
    ]);
    expect(executed[1]?.params).toEqual([tenantId]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('rolls back and releases the client when a tenant transaction throws', async () => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = 'postgresql://user:pass@localhost:5432/test';

    const executed: string[] = [];
    const release = vi.fn();
    const fakeClient = {
      query: vi.fn(async (sql: string) => {
        executed.push(sql);
        if (sql === 'DELETE FROM contacts WHERE id = $1') {
          throw new Error('constraint violation');
        }
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }),
      release,
    } as unknown as PoolClient;

    vi.spyOn(Pool.prototype, 'connect').mockImplementation(async () => fakeClient);

    const tenantId = '22222222-2222-4222-8222-222222222222';
    await expect(
      withUserTransaction(tenantId, async (client) => {
        await client.query('DELETE FROM contacts WHERE id = $1', ['x']);
      }),
    ).rejects.toThrow('constraint violation');

    expect(executed).toEqual([
      'BEGIN',
      "SELECT set_config('app.current_user_id', $1, TRUE)",
      'DELETE FROM contacts WHERE id = $1',
      'ROLLBACK',
    ]);
    expect(release).toHaveBeenCalledTimes(1);
  });
});
