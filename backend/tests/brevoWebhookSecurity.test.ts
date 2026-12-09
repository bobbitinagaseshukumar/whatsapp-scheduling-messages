import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';

function buildWebhookTestApp(overrides?: {
  brevoWebhookSecret?: string;
  brevoWebhookAllowedIps?: string;
}) {
  const seenKeys = new Set<string>();
  const emailLogs = new Map<
    string,
    { status: string | null; deliveredAt: Date | null; bouncedAt: Date | null }
  >([['<brevo-msg-1@brevo>', { status: null, deliveredAt: null, bouncedAt: null }]]);

  const recordBrevoWebhookEvents = vi.fn(
    async (
      events: Array<{
        providerMessageId: string;
        eventStatus: string;
        occurredAt: Date;
        eventKey?: string;
      }>,
    ) => {
      let updated = 0;
      for (const ev of events) {
        const key =
          ev.eventKey ?? `${ev.providerMessageId}|${ev.eventStatus}|${ev.occurredAt.getTime()}`;
        if (seenKeys.has(key)) {
          continue;
        }
        seenKeys.add(key);
        const existing = emailLogs.get(ev.providerMessageId);
        if (existing) {
          existing.status = ev.eventStatus;
          if (ev.eventStatus === 'delivered') {
            existing.deliveredAt = existing.deliveredAt ?? ev.occurredAt;
          }
          if (ev.eventStatus === 'hard_bounce') {
            existing.bouncedAt = existing.bouncedAt ?? ev.occurredAt;
          }
          updated++;
        }
      }
      return updated;
    },
  );

  const envConfig = parseEnv({
    NODE_ENV: 'test',
    BREVO_WEBHOOK_SECRET: overrides?.brevoWebhookSecret,
    BREVO_WEBHOOK_ALLOWED_IPS: overrides?.brevoWebhookAllowedIps,
  });

  const app = createApp({
    envConfig,
    userDashboardRepository: { recordBrevoWebhookEvents },
  });

  return { app, emailLogs, recordBrevoWebhookEvents };
}

describe('Brevo Transactional Webhook Security (Phase A)', () => {
  it('fails closed with 503 when BREVO_WEBHOOK_SECRET is missing and never touches email logs', async () => {
    const { app, emailLogs, recordBrevoWebhookEvents } = buildWebhookTestApp();

    const res = await request(app)
      .post('/api/v1/webhooks/brevo')
      .send({ event: 'delivered', 'message-id': '<brevo-msg-1@brevo>' });

    expect(res.status).toBe(503);
    expect(recordBrevoWebhookEvents).not.toHaveBeenCalled();
    expect(emailLogs.get('<brevo-msg-1@brevo>')?.status).toBeNull();
  });

  it('rejects missing, invalid bearer/custom/basic credentials, malformed payloads, and replay timestamps', async () => {
    const secret = 'brevo-webhook-super-secret-token-32';
    const { app, emailLogs, recordBrevoWebhookEvents } = buildWebhookTestApp({
      brevoWebhookSecret: secret,
    });

    const missingAuth = await request(app)
      .post('/api/v1/webhooks/brevo')
      .send({ event: 'delivered', 'message-id': '<brevo-msg-1@brevo>' });
    expect(missingAuth.status).toBe(401);

    const invalidBearer = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', 'Bearer wrong-secret-token')
      .send({ event: 'delivered', 'message-id': '<brevo-msg-1@brevo>' });
    expect(invalidBearer.status).toBe(401);

    const invalidCustomHeader = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('X-Brevo-Webhook-Token', 'bad-header-token')
      .send({ event: 'delivered', 'message-id': '<brevo-msg-1@brevo>' });
    expect(invalidCustomHeader.status).toBe(401);

    const malformedPayload = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Bearer ${secret}`)
      .send({ event: 'delivered' }); // missing message-id
    expect(malformedPayload.status).toBe(400);

    const staleTimestampEpoch = Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60;
    const staleReplay = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Bearer ${secret}`)
      .send({
        event: 'delivered',
        'message-id': '<brevo-msg-1@brevo>',
        ts_epoch: staleTimestampEpoch,
      });
    expect(staleReplay.status).toBe(401);

    expect(recordBrevoWebhookEvents).not.toHaveBeenCalled();
    expect(emailLogs.get('<brevo-msg-1@brevo>')?.status).toBeNull();
  });

  it('accepts valid Bearer, Basic, and custom header auth and enforces idempotent event deduplication', async () => {
    const secret = 'brevo-webhook-super-secret-token-32';
    const { app, emailLogs, recordBrevoWebhookEvents } = buildWebhookTestApp({
      brevoWebhookSecret: secret,
    });
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Valid Bearer auth updates log once
    const first = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Bearer ${secret}`)
      .send({
        id: 1001,
        event: 'delivered',
        'message-id': '<brevo-msg-1@brevo>',
        ts_epoch: nowSec,
      });
    expect(first.status).toBe(200);
    expect(first.body.data.updatedCount).toBe(1);
    expect(emailLogs.get('<brevo-msg-1@brevo>')?.status).toBe('delivered');

    // 2. Replayed identical event via Basic auth is deduplicated (updatedCount: 0)
    const basicCreds = Buffer.from(`brevo:${secret}`, 'utf8').toString('base64');
    const replay = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Basic ${basicCreds}`)
      .send({
        id: 1001,
        event: 'delivered',
        'message-id': '<brevo-msg-1@brevo>',
        ts_epoch: nowSec,
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.updatedCount).toBe(0);

    // 3. Valid custom secret header for a new event id succeeds
    const bounceRes = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('X-Brevo-Webhook-Token', secret)
      .send({
        id: 1002,
        event: 'hard_bounce',
        'message-id': '<brevo-msg-1@brevo>',
        ts_epoch: nowSec,
      });
    expect(bounceRes.status).toBe(200);
    expect(bounceRes.body.data.updatedCount).toBe(1);
    expect(recordBrevoWebhookEvents).toHaveBeenCalledTimes(3);
  });

  it('rejects requests from unauthorized source IPs when BREVO_WEBHOOK_ALLOWED_IPS is configured', async () => {
    const secret = 'brevo-webhook-super-secret-token-32';
    const { app } = buildWebhookTestApp({
      brevoWebhookSecret: secret,
      brevoWebhookAllowedIps: '185.107.232.0/24',
    });

    const blocked = await request(app)
      .post('/api/v1/webhooks/brevo')
      .set('Authorization', `Bearer ${secret}`)
      .send({ event: 'delivered', 'message-id': '<brevo-msg-1@brevo>' });

    expect(blocked.status).toBe(401);
  });
});
