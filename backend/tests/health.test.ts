import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';

describe('Health endpoints', () => {
  const app = createApp();
  const originalDatabaseUrl = env.DATABASE_URL;

  afterEach(() => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = originalDatabaseUrl;
  });

  it('GET /api/v1/health returns liveness status and integration readiness without leaking secrets', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBeDefined();
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.service).toBe('whatsapp-scheduler-api');
    expect(response.body.data.integrations).toMatchObject({
      supabase: expect.stringMatching(/^(configured|not_configured)$/),
      database: expect.stringMatching(/^(configured|not_configured)$/),
      brevo: expect.stringMatching(/^(configured|not_configured)$/),
      metaWhatsapp: expect.stringMatching(/^(configured|not_configured)$/),
      n8n: expect.stringMatching(/^(configured|not_configured)$/),
    });
  });

  it('GET /api/v1/health/ready reports degraded (503) when DATABASE_URL is not configured', async () => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = undefined;
    const response = await request(app).get('/api/v1/health/ready');

    expect(response.status).toBe(503);
    expect(response.body.success).toBe(false);
    expect(response.body.data.status).toBe('degraded');
    expect(response.body.data.database.status).toBe('not_configured');
  });

  it('GET /api/v1/nonexistent returns structured 404 JSON error', async () => {
    const response = await request(app).get('/api/v1/nonexistent');

    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.requestId).toBeDefined();
  });
});
