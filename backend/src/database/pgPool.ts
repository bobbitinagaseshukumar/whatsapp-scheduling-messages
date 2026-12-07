import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env';
import { AppError, IntegrationNotConfiguredError } from '../utils/appError';
import { logger } from '../utils/logger';

const TENANT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidTenantUserId(userId: string): string {
  if (!TENANT_UUID_REGEX.test(userId)) {
    throw new AppError({
      statusCode: 400,
      code: 'INVALID_TENANT_CONTEXT',
      message: 'Invalid tenant user identifier for RLS database context.',
    });
  }
  return userId;
}

let pool: Pool | null = null;

function isLocalDatabaseUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
}

export function buildPgPoolSslConfig(
  databaseUrl: string,
  nodeEnv: string,
  sslCa?: string,
): { ca?: string; rejectUnauthorized: boolean } | undefined {
  if (databaseUrl.includes('sslmode=disable') || isLocalDatabaseUrl(databaseUrl)) {
    return undefined;
  }

  if (sslCa && sslCa.trim().length > 0) {
    return { ca: sslCa.trim(), rejectUnauthorized: true };
  }

  if (nodeEnv === 'production' || databaseUrl.includes('supabase.')) {
    return { rejectUnauthorized: false };
  }

  return undefined;
}

export function getPgPool(): Pool {
  if (!env.DATABASE_URL) {
    throw new IntegrationNotConfiguredError('PostgreSQL (DATABASE_URL)');
  }

  if (!pool) {
    pool = new Pool({
      connectionString: env.DATABASE_URL,
      ssl: buildPgPoolSslConfig(env.DATABASE_URL, env.NODE_ENV, env.DATABASE_SSL_CA),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    pool.on('error', (error: Error) => {
      logger.error('Unexpected PostgreSQL pool error', { error: error.message });
    });
  }

  return pool;
}

export async function queryDb<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  const dbPool = getPgPool();
  return dbPool.query<T>(sql, [...params]);
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const dbPool = getPgPool();
  const client = await dbPool.connect();

  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Executes a transaction scoped to a specific tenant user by binding a transaction-local
 * PostgreSQL GUC (`app.current_user_id`), enabling RLS policies on direct `pg` connections
 * without leaking session state back into the connection pool.
 */
export async function withUserTransaction<T>(
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const validUserId = assertValidTenantUserId(userId);
  return withTransaction(async (client) => {
    await client.query("SELECT set_config('app.current_user_id', $1, TRUE)", [validUserId]);
    return fn(client);
  });
}

/**
 * Runs a single SQL statement inside a transaction-local tenant RLS context.
 */
export async function queryDbAsUser<T extends QueryResultRow = QueryResultRow>(
  userId: string,
  sql: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<T>> {
  return withUserTransaction(userId, (client) => client.query<T>(sql, [...params]));
}

export async function checkDatabaseHealth(): Promise<{
  status: 'connected' | 'not_configured' | 'error';
  message?: string;
}> {
  if (!env.DATABASE_URL) {
    return { status: 'not_configured', message: 'DATABASE_URL is not set' };
  }

  try {
    await queryDb('SELECT 1 AS ok');
    return { status: 'connected' };
  } catch (error) {
    return {
      status: 'error',
      message: error instanceof Error ? error.message : 'Unknown PostgreSQL connection error',
    };
  }
}
