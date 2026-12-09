import { Pool, type PoolClient, type QueryResult } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { env, parseEnv } from '../src/config/env';
import {
  buildPgPoolSslConfig,
  isPgTransientError,
  queryDbAsUser,
  withPgTransientRetry,
  withUserTransaction,
} from '../src/database/pgPool';
import { SUPABASE_PROD_CA_2021_PEM } from '../src/database/supabaseRootCa';

describe('pgPool transaction-local tenant RLS context & strict SSL helpers', () => {
  const originalDatabaseUrl = env.DATABASE_URL;

  afterEach(() => {
    vi.restoreAllMocks();
    (env as { DATABASE_URL?: string }).DATABASE_URL = originalDatabaseUrl;
  });

  it('enforces strict TLS verification in production via explicit DATABASE_SSL_CA or verified Supabase Root CA while preserving local dev behavior', () => {
    const remoteSupabase =
      'postgresql://postgres.abc:pass@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres';
    const remoteCustomDb = 'postgresql://user:pass@custom-pg.example.com:5432/prod';

    // Non-Supabase remote Postgres hosts in production MUST explicitly configure DATABASE_SSL_CA
    expect(() => buildPgPoolSslConfig(remoteCustomDb, 'production')).toThrow(/DATABASE_SSL_CA/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: remoteCustomDb,
        SESSION_SECRET: 's'.repeat(32),
        CSRF_SECRET: 'c'.repeat(32),
        WHATSAPP_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      }),
    ).toThrow(/DATABASE_SSL_CA/);

    // Supabase hosts use the verified official Supabase Root 2021 CA strictly (rejectUnauthorized: true) when DATABASE_SSL_CA is omitted
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: remoteSupabase,
        SESSION_SECRET: 's'.repeat(32),
        CSRF_SECRET: 'c'.repeat(32),
        WHATSAPP_TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
      }),
    ).not.toThrow();

    expect(buildPgPoolSslConfig(remoteSupabase, 'production')).toEqual({
      ca: SUPABASE_PROD_CA_2021_PEM,
      rejectUnauthorized: true,
    });

    // Explicit DATABASE_SSL_CA always overrides the bundled CA
    expect(
      buildPgPoolSslConfig(
        remoteSupabase,
        'production',
        '---BEGIN CERTIFICATE---\\nABC\\n---END CERTIFICATE---',
      ),
    ).toEqual({
      ca: '---BEGIN CERTIFICATE---\nABC\n---END CERTIFICATE---',
      rejectUnauthorized: true,
    });

    expect(buildPgPoolSslConfig(remoteCustomDb, 'development')).toBeUndefined();

    expect(buildPgPoolSslConfig('postgresql://user:pass@localhost:5432/test', 'production')).toBe(
      undefined,
    );
  });

  it('retries transient DNS/network errors with bounded backoff and never retries SQL/auth errors', async () => {
    let transientCalls = 0;
    const res = await withPgTransientRetry(async () => {
      transientCalls++;
      if (transientCalls < 3) {
        const err = Object.assign(new Error('getaddrinfo EAI_AGAIN pooler.supabase.com'), {
          code: 'EAI_AGAIN',
        });
        throw err;
      }
      return 'connected';
    }, 'test lookup');
    expect(res).toBe('connected');
    expect(transientCalls).toBe(3);

    expect(isPgTransientError(Object.assign(new Error('bad password'), { code: '28P01' }))).toBe(
      false,
    );
    expect(isPgTransientError(Object.assign(new Error('syntax error'), { code: '42601' }))).toBe(
      false,
    );

    let authCalls = 0;
    await expect(
      withPgTransientRetry(async () => {
        authCalls++;
        throw Object.assign(new Error('password authentication failed'), { code: '28P01' });
      }, 'auth check'),
    ).rejects.toThrow(/password authentication failed/);
    expect(authCalls).toBe(1);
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
