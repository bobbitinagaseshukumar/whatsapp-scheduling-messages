import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApiRateLimiter, type RateLimitStore } from '../src/middleware/securityMiddleware';

describe('Shared Rate Limiting & Fail-Safe Protection (Phase G.4)', () => {
  it('enforces shared atomic store limits across multiple app instances and returns standard headers', async () => {
    const sharedCounts = new Map<string, number>();
    const sharedStore: RateLimitStore = {
      consume: vi.fn(async (input) => {
        const next = (sharedCounts.get(input.bucketKey) ?? 0) + 1;
        sharedCounts.set(input.bucketKey, next);
        return next;
      }),
    };

    const appA = express();
    appA.use(
      '/api/v1/auth/login',
      createApiRateLimiter(2, 'auth', { windowMs: 60_000, store: sharedStore }),
    );
    appA.post('/api/v1/auth/login', (_req, res) => res.json({ ok: true }));

    const appB = express();
    appB.use(
      '/api/v1/auth/login',
      createApiRateLimiter(2, 'auth', { windowMs: 60_000, store: sharedStore }),
    );
    appB.post('/api/v1/auth/login', (_req, res) => res.json({ ok: true }));

    const r1 = await request(appA).post('/api/v1/auth/login');
    expect(r1.status).toBe(200);
    expect(r1.headers['ratelimit-limit']).toBe('2');
    expect(r1.headers['ratelimit-remaining']).toBe('1');

    const r2 = await request(appB).post('/api/v1/auth/login');
    expect(r2.status).toBe(200);
    expect(r2.headers['ratelimit-remaining']).toBe('0');

    const r3 = await request(appA).post('/api/v1/auth/login');
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(r3.headers['retry-after']).toBeDefined();
  });

  it('maintains separate rate-limit buckets across auth and otp scopes', async () => {
    const sharedCounts = new Map<string, number>();
    const store: RateLimitStore = {
      consume: async (input) => {
        const next = (sharedCounts.get(input.bucketKey) ?? 0) + 1;
        sharedCounts.set(input.bucketKey, next);
        return next;
      },
    };

    const app = express();
    app.use('/api/v1/auth/login', createApiRateLimiter(1, 'auth', { windowMs: 60_000, store }));
    app.post('/api/v1/auth/login', (_req, res) => res.json({ ok: true }));

    app.use(
      '/api/v1/auth/verify-email',
      createApiRateLimiter(1, 'otp', { windowMs: 60_000, store }),
    );
    app.post('/api/v1/auth/verify-email', (_req, res) => res.json({ ok: true }));

    expect((await request(app).post('/api/v1/auth/login')).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/login')).status).toBe(429);
    expect((await request(app).post('/api/v1/auth/verify-email')).status).toBe(200);
  });

  it('falls back to a strict emergency local cap when persistent DB store throws transiently', async () => {
    const brokenStore: RateLimitStore = {
      consume: vi.fn(async () => {
        throw new Error('PostgreSQL connection timed out');
      }),
    };

    const app = express();
    app.use(
      '/api/v1/auth/login',
      createApiRateLimiter(10, 'auth', { windowMs: 60_000, store: brokenStore }),
    );
    app.post('/api/v1/auth/login', (_req, res) => res.json({ ok: true }));

    // Emergency cap = max(5, ceil(10 / 2)) = 5 requests allowed before 429 kicks in
    for (let i = 0; i < 5; i++) {
      const res = await request(app).post('/api/v1/auth/login');
      expect(res.status).toBe(200);
      expect(res.headers['ratelimit-limit']).toBe('5');
    }

    const blocked = await request(app).post('/api/v1/auth/login');
    expect(blocked.status).toBe(429);
  });
});
