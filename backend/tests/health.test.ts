import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { env } from '../src/config/env';

describe('Health endpoints', () => {
  const app = createApp();
  const originalDatabaseUrl = env.DATABASE_URL;
  const originalFirebaseProjectId = env.FIREBASE_PROJECT_ID;
  const originalFirebaseWebApiKey = env.FIREBASE_WEB_API_KEY;
  const originalFirebaseAuthDomain = env.FIREBASE_AUTH_DOMAIN;
  const originalFirebaseClientEmail = env.FIREBASE_CLIENT_EMAIL;
  const originalFirebasePrivateKey = env.FIREBASE_PRIVATE_KEY;

  afterEach(() => {
    (env as { DATABASE_URL?: string }).DATABASE_URL = originalDatabaseUrl;
    (env as { FIREBASE_PROJECT_ID?: string }).FIREBASE_PROJECT_ID = originalFirebaseProjectId;
    (env as { FIREBASE_WEB_API_KEY?: string }).FIREBASE_WEB_API_KEY = originalFirebaseWebApiKey;
    (env as { FIREBASE_AUTH_DOMAIN?: string }).FIREBASE_AUTH_DOMAIN = originalFirebaseAuthDomain;
    (env as { FIREBASE_CLIENT_EMAIL?: string }).FIREBASE_CLIENT_EMAIL = originalFirebaseClientEmail;
    (env as { FIREBASE_PRIVATE_KEY?: string }).FIREBASE_PRIVATE_KEY = originalFirebasePrivateKey;
  });

  it('GET /api/v1/health returns liveness status and integration readiness without leaking secrets', async () => {
    (env as { FIREBASE_PROJECT_ID?: string }).FIREBASE_PROJECT_ID = 'demo-wa-proj';
    (env as { FIREBASE_WEB_API_KEY?: string }).FIREBASE_WEB_API_KEY = 'AIzaPublicWebKeyOnly';
    (env as { FIREBASE_CLIENT_EMAIL?: string }).FIREBASE_CLIENT_EMAIL =
      'sa@demo-wa-proj.iam.gserviceaccount.com';
    (env as { FIREBASE_PRIVATE_KEY?: string }).FIREBASE_PRIVATE_KEY = 'SECRET-PRIVATE-KEY';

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
    expect(response.body.data.authConfig).toMatchObject({
      firebaseConfigured: true,
      firebaseProjectId: 'demo-wa-proj',
      firebaseWebConfig: {
        apiKey: 'AIzaPublicWebKeyOnly',
        authDomain: 'demo-wa-proj.firebaseapp.com',
        projectId: 'demo-wa-proj',
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('SECRET-PRIVATE-KEY');
    expect(JSON.stringify(response.body)).not.toContain('iam.gserviceaccount.com');
  });

  it('GET /api/v1/health reports Firebase configured when only FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY are set', async () => {
    (env as { FIREBASE_PROJECT_ID?: string }).FIREBASE_PROJECT_ID = 'wataspp-scheduling';
    (env as { FIREBASE_WEB_API_KEY?: string }).FIREBASE_WEB_API_KEY = 'AIzaWebOnlyTestKey';
    (env as { FIREBASE_AUTH_DOMAIN?: string }).FIREBASE_AUTH_DOMAIN =
      'wataspp-scheduling.firebaseapp.com';
    (env as { FIREBASE_CLIENT_EMAIL?: string }).FIREBASE_CLIENT_EMAIL = undefined;
    (env as { FIREBASE_PRIVATE_KEY?: string }).FIREBASE_PRIVATE_KEY = undefined;

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.integrations.firebase).toBe('configured');
    expect(response.body.data.authConfig).toMatchObject({
      firebaseConfigured: true,
      firebaseProjectId: 'wataspp-scheduling',
      firebaseWebConfig: {
        apiKey: 'AIzaWebOnlyTestKey',
        authDomain: 'wataspp-scheduling.firebaseapp.com',
        projectId: 'wataspp-scheduling',
      },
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
