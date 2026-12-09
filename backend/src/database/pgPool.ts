import dns from 'node:dns';
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env';
import { AppError, IntegrationNotConfiguredError } from '../utils/appError';
import { logger } from '../utils/logger';
import { withTransientRetry } from '../utils/retry';

dns.setDefaultResultOrder('ipv4first');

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

export function normalizePemCertificate(rawCa: string): string {
  let normalized = rawCa.trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1);
  }
  return normalized.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').trim();
}

export function isPgTransientError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const errObj = error as { code?: unknown; message?: unknown };
  const code = String(errObj.code ?? '').toUpperCase();

  // Never retry permanent auth/permission/SQL syntax/constraint failures
  if (
    code === '28P01' ||
    code === '28000' ||
    code.startsWith('22') ||
    code.startsWith('23') ||
    code.startsWith('42')
  ) {
    return false;
  }

  if (
    code === 'EAI_AGAIN' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNRESET' ||
    code === 'ECONNREFUSED' ||
    code === 'EHOSTUNREACH' ||
    code === 'EPIPE' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '08001' ||
    code === '08006'
  ) {
    return true;
  }

  const msg = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return (
    msg.includes('eai_again') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('connection terminated') ||
    msg.includes('timeout')
  );
}

export async function withPgTransientRetry<T>(
  operation: () => Promise<T>,
  label = 'PostgreSQL connection',
): Promise<T> {
  return withTransientRetry(operation, {
    maxAttempts: 4,
    baseDelayMs: 300,
    maxDelayMs: 3_000,
    jitterRatio: 0.25,
    isRetryable: isPgTransientError,
    onRetry: (attempt, error, delayMs) => {
      logger.warn(`Retrying transient ${label} failure`, {
        attempt,
        delayMs,
        error: error instanceof Error ? error.message : String(error),
      });
    },
  });
}

export function buildPgPoolSslConfig(
  databaseUrl: string,
  nodeEnv: string,
  sslCa?: string,
): { ca?: string; rejectUnauthorized: boolean } | undefined {
  if (isLocalDatabaseUrl(databaseUrl)) {
    return undefined;
  }

  if (nodeEnv !== 'production' && databaseUrl.includes('sslmode=disable')) {
    return undefined;
  }

  if (sslCa && sslCa.trim().length > 0) {
    return { ca: normalizePemCertificate(sslCa), rejectUnauthorized: true };
  }

  if (nodeEnv === 'production') {
    throw new IntegrationNotConfiguredError(
      'DATABASE_SSL_CA for strict production PostgreSQL TLS certificate verification',
    );
  }

  if (databaseUrl.includes('supabase.')) {
    return { rejectUnauthorized: false };
  }

  return undefined;
}

export async function closePgPool(): Promise<void> {
  if (pool) {
    const active = pool;
    pool = null;
    await active.end();
  }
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
