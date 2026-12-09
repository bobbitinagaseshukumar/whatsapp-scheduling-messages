import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import helmet from 'helmet';
import { env } from '../config/env';
import { queryDb } from '../database/pgPool';
import { logger } from '../utils/logger';

export type RateLimitScope =
  | 'public_api'
  | 'auth'
  | 'otp'
  | 'admin'
  | 'account'
  | 'messages'
  | 'contacts'
  | 'whatsapp'
  | 'webhook';

export interface RateLimitConsumeInput {
  bucketKey: string;
  scope: RateLimitScope;
  windowStart: Date;
  expiresAt: Date;
}

export interface RateLimitStore {
  consume(input: RateLimitConsumeInput): Promise<number>;
}

const MEMORY_BUCKETS = new Map<string, { count: number; expiresAtMs: number }>();

function pruneMemoryBuckets(nowMs: number): void {
  if (MEMORY_BUCKETS.size < 2000) return;
  for (const [key, entry] of MEMORY_BUCKETS.entries()) {
    if (entry.expiresAtMs <= nowMs) {
      MEMORY_BUCKETS.delete(key);
    }
  }
}

function consumeMemoryBucket(input: RateLimitConsumeInput): number {
  const nowMs = Date.now();
  pruneMemoryBuckets(nowMs);
  const existing = MEMORY_BUCKETS.get(input.bucketKey);
  const expiresAtMs = input.expiresAt.getTime();
  if (!existing || existing.expiresAtMs <= nowMs) {
    MEMORY_BUCKETS.set(input.bucketKey, { count: 1, expiresAtMs });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

class PostgresRateLimitStore implements RateLimitStore {
  private lastCleanupAtMs = 0;

  async consume(input: RateLimitConsumeInput): Promise<number> {
    const res = await queryDb<{ request_count: number }>(
      `INSERT INTO api_rate_limit_buckets (bucket_key, scope, window_start, request_count, expires_at)
       VALUES ($1, $2, $3, 1, $4)
       ON CONFLICT (bucket_key) DO UPDATE
         SET request_count = api_rate_limit_buckets.request_count + 1,
             updated_at = NOW()
       RETURNING request_count`,
      [input.bucketKey, input.scope, input.windowStart, input.expiresAt],
    );

    const nowMs = Date.now();
    if (nowMs - this.lastCleanupAtMs >= 60_000) {
      this.lastCleanupAtMs = nowMs;
      void queryDb(
        `DELETE FROM api_rate_limit_buckets
         WHERE bucket_key IN (
           SELECT bucket_key FROM api_rate_limit_buckets WHERE expires_at < NOW() LIMIT 500
         )`,
      ).catch(() => undefined);
    }

    return res.rows[0]?.request_count ?? 1;
  }
}

export const defaultPostgresRateLimitStore = new PostgresRateLimitStore();

function normalizeClientIp(req: Request): string {
  const raw = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  return raw.startsWith('::ffff:') ? raw.slice('::ffff:'.length) : raw;
}

export function createApiRateLimiter(
  maxRequests = env.RATE_LIMIT_MAX_REQUESTS,
  scope: RateLimitScope = 'public_api',
  options?: {
    windowMs?: number;
    store?: RateLimitStore;
    skipPaths?: ReadonlyArray<string>;
  },
): RequestHandler {
  const instanceId = crypto.randomBytes(4).toString('hex');
  const windowMs = Math.max(1_000, options?.windowMs ?? env.RATE_LIMIT_WINDOW_MS);
  const skipSet = new Set(options?.skipPaths ?? []);

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (skipSet.has(req.path)) {
      next();
      return;
    }

    const nowMs = Date.now();
    const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
    const expiresAtMs = windowStartMs + windowMs;
    const resetSeconds = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
    const clientIp = normalizeClientIp(req);

    // Separate test-instance buckets in unit tests without DATABASE_URL so sequential test suites remain isolated
    const usePgStore = Boolean(options?.store || (env.DATABASE_URL && env.NODE_ENV !== 'test'));
    const store = options?.store ?? defaultPostgresRateLimitStore;

    const bucketKeyRaw = usePgStore
      ? `${scope}:${clientIp}:${windowStartMs}`
      : `mem:${instanceId}:${scope}:${clientIp}:${windowStartMs}`;
    const bucketKey = crypto.createHash('sha256').update(bucketKeyRaw).digest('hex');

    let effectiveMax = maxRequests;
    let count: number;

    if (usePgStore) {
      try {
        count = await store.consume({
          bucketKey,
          scope,
          windowStart: new Date(windowStartMs),
          expiresAt: new Date(expiresAtMs),
        });
      } catch (error) {
        // Temporary database outage must NEVER disable brute-force protections; enforce strict local emergency cap
        effectiveMax = Math.max(5, Math.min(maxRequests, Math.ceil(maxRequests / 2)));
        count = consumeMemoryBucket({
          bucketKey: `fallback:${scope}:${clientIp}:${windowStartMs}`,
          scope,
          windowStart: new Date(windowStartMs),
          expiresAt: new Date(expiresAtMs),
        });
        logger.error(
          'Persistent rate-limit store unavailable; enforcing strict emergency fallback limit',
          {
            scope,
            effectiveMax,
            error: error instanceof Error ? error.message : String(error),
          },
        );
      }
    } else {
      count = consumeMemoryBucket({
        bucketKey,
        scope,
        windowStart: new Date(windowStartMs),
        expiresAt: new Date(expiresAtMs),
      });
    }

    const remaining = Math.max(0, effectiveMax - count);
    res.setHeader('RateLimit-Limit', String(effectiveMax));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (count > effectiveMax) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please try again later.',
        },
      });
      return;
    }

    next();
  };
}

export function getAllowedCorsOrigins(frontendUrl: string = env.FRONTEND_URL): string[] {
  return frontendUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function applySecurityMiddleware(app: Express): void {
  if (env.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  const allowedOrigins = new Set(getAllowedCorsOrigins(env.FRONTEND_URL));

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin || allowedOrigins.has(requestOrigin.replace(/\/+$/, ''))) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id'],
    }),
  );
  app.use(cookieParser());
}
