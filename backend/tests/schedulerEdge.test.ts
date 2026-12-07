import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  createEdgeDispatchHandler,
  signCronDispatchHeaders,
  WebCryptoTokenCipher,
  type BeginJobExecutionRow,
  type ClaimedJobItem,
  type FinalizeJobExecutionInput,
  type FinalizeJobExecutionResult,
  type SchedulerDbClient,
} from '../src/shared/messaging';
import { MessagesService } from '../src/services/messages.service';
import { parseEnv } from '../src/config/env';
import { convertLocalDateTimeToUtc } from '../src/utils/timezone';
import { WhatsAppTokenCipher } from '../src/utils/tokenCrypto';

function expectedDenoModuleContent(sourceContent: string): string {
  const banner = '// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.\n\n';
  const rewritten = sourceContent.replace(
    /(from\s+['"])(\.\/[a-zA-Z0-9_-]+)(['"])/g,
    (_m, p1: string, mod: string, p3: string) =>
      mod.endsWith('.ts') ? `${p1}${mod}${p3}` : `${p1}${mod}.ts${p3}`,
  );
  return `${banner}${rewritten}`;
}

const TEST_ENC_KEY_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_ENC_KEY_V0 = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const TEST_CRON_SECRET = 'cron-dispatch-secret-0123456789abcdef0123456789';
const TEST_META_APP_SECRET = 'test-meta-app-secret-value-09';

interface SimulatedDbJob {
  id: string;
  userId: string;
  campaignId: string;
  whatsappConnectionId: string;
  messageType: 'TEMPLATE' | 'SESSION_TEXT';
  status: string;
  recipientPhoneE164: string;
  renderedBody: string;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  idempotencyKey: string;
  scheduledForUtcMs: number;
  retryCount: number;
  maxRetries: number;
  nextRetryAtMs: number | null;
  claimedBy: string | null;
  lockExpiresAtMs: number | null;
  metaMessageId: string | null;
  failureCode: string | null;
  failureReason: string | null;
  userAccountStatus: string;
  userDeletedAt: string | null;
  connectionStatus: string;
  connectionDisconnectedAt: string | null;
  phoneNumberId: string;
  encryptedAccessToken: string | null;
  tokenIv: string | null;
  tokenAuthTag: string | null;
  keyVersion: string | null;
  contactExists: boolean;
  contactIsActive: boolean;
  contactValidationStatus: string;
  contactConsentStatus: string;
  contactLastInboundAtMs: number | null;
  templateStatus: string | null;
}

interface RecordedAttempt {
  scheduledMessageId: string;
  workerId: string;
  outcome: string;
  httpStatus: number | null;
  metaMessageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

class InMemoryEdgeSchedulerDb {
  public jobs: SimulatedDbJob[] = [];
  public attempts: RecordedAttempt[] = [];
  public nowMs = Date.now();

  createClient(): SchedulerDbClient & { close: () => Promise<void> } {
    return {
      releaseStaleLocks: async () => {
        let count = 0;
        for (const job of this.jobs) {
          if (
            job.status === 'PROCESSING' &&
            job.metaMessageId === null &&
            job.lockExpiresAtMs !== null &&
            job.lockExpiresAtMs < this.nowMs
          ) {
            job.status = 'SCHEDULED';
            job.claimedBy = null;
            job.lockExpiresAtMs = null;
            count++;
          }
        }
        return count;
      },

      claimDueJobs: async (workerId: string, limit: number): Promise<ClaimedJobItem[]> => {
        const due = this.jobs
          .filter(
            (job) =>
              job.status === 'SCHEDULED' &&
              job.metaMessageId === null &&
              job.scheduledForUtcMs <= this.nowMs &&
              (job.nextRetryAtMs === null || job.nextRetryAtMs <= this.nowMs) &&
              (job.lockExpiresAtMs === null || job.lockExpiresAtMs < this.nowMs),
          )
          .sort((a, b) => a.scheduledForUtcMs - b.scheduledForUtcMs)
          .slice(0, limit);

        return due.map((job) => {
          job.status = 'PROCESSING';
          job.claimedBy = workerId;
          job.lockExpiresAtMs = this.nowMs + 5 * 60_000;
          return {
            scheduledMessageId: job.id,
            userId: job.userId,
            idempotencyKey: job.idempotencyKey,
            scheduledForUtc: new Date(job.scheduledForUtcMs).toISOString(),
          };
        });
      },

      beginJobExecution: async (
        scheduledMessageId: string,
        workerId: string,
      ): Promise<BeginJobExecutionRow | null> => {
        const job = this.jobs.find((j) => j.id === scheduledMessageId);
        if (!job) return null;

        if (
          job.metaMessageId !== null ||
          ['SENT', 'DELIVERED', 'READ', 'CANCELLED'].includes(job.status) ||
          (job.status === 'FAILED' && job.retryCount >= job.maxRetries)
        ) {
          return {
            action: 'ALREADY_HANDLED',
            scheduledMessageId: job.id,
            userId: job.userId,
            campaignId: job.campaignId,
            whatsappConnectionId: job.whatsappConnectionId,
            messageType: job.messageType,
            status: job.status,
            recipientPhoneE164: null,
            renderedBody: null,
            templateName: null,
            templateLanguage: null,
            templateVariables: [],
            idempotencyKey: job.idempotencyKey,
            retryCount: job.retryCount,
            maxRetries: job.maxRetries,
            metaMessageId: job.metaMessageId,
            userAccountStatus: null,
            userDeletedAt: null,
            connectionStatus: null,
            connectionDisconnectedAt: null,
            phoneNumberId: null,
            encryptedAccessToken: null,
            tokenIv: null,
            tokenAuthTag: null,
            keyVersion: null,
            contactExists: null,
            contactIsActive: null,
            contactValidationStatus: null,
            contactConsentStatus: null,
            contactLastInboundAt: null,
            templateStatus: null,
            blockCode: null,
            blockReason: null,
          };
        }

        if (
          job.status !== 'PROCESSING' ||
          job.claimedBy !== workerId ||
          (job.lockExpiresAtMs !== null && job.lockExpiresAtMs < this.nowMs)
        ) {
          return {
            action: 'NOT_CLAIMED_BY_WORKER',
            scheduledMessageId: job.id,
            userId: job.userId,
            campaignId: job.campaignId,
            whatsappConnectionId: null,
            messageType: job.messageType,
            status: job.status,
            recipientPhoneE164: null,
            renderedBody: null,
            templateName: null,
            templateLanguage: null,
            templateVariables: [],
            idempotencyKey: job.idempotencyKey,
            retryCount: job.retryCount,
            maxRetries: job.maxRetries,
            metaMessageId: null,
            userAccountStatus: null,
            userDeletedAt: null,
            connectionStatus: null,
            connectionDisconnectedAt: null,
            phoneNumberId: null,
            encryptedAccessToken: null,
            tokenIv: null,
            tokenAuthTag: null,
            keyVersion: null,
            contactExists: null,
            contactIsActive: null,
            contactValidationStatus: null,
            contactConsentStatus: null,
            contactLastInboundAt: null,
            templateStatus: null,
            blockCode: 'JOB_NOT_LOCKED_BY_WORKER',
            blockReason: 'Scheduled message is not actively locked by the invoking worker.',
          };
        }

        return {
          action: 'READY_TO_DISPATCH',
          scheduledMessageId: job.id,
          userId: job.userId,
          campaignId: job.campaignId,
          whatsappConnectionId: job.whatsappConnectionId,
          messageType: job.messageType,
          status: job.status,
          recipientPhoneE164: job.recipientPhoneE164,
          renderedBody: job.renderedBody,
          templateName: job.templateName,
          templateLanguage: job.templateLanguage,
          templateVariables: job.templateVariables,
          idempotencyKey: job.idempotencyKey,
          retryCount: job.retryCount,
          maxRetries: job.maxRetries,
          metaMessageId: job.metaMessageId,
          userAccountStatus: job.userAccountStatus,
          userDeletedAt: job.userDeletedAt,
          connectionStatus: job.connectionStatus,
          connectionDisconnectedAt: job.connectionDisconnectedAt,
          phoneNumberId: job.phoneNumberId,
          encryptedAccessToken: job.encryptedAccessToken,
          tokenIv: job.tokenIv,
          tokenAuthTag: job.tokenAuthTag,
          keyVersion: job.keyVersion,
          contactExists: job.contactExists,
          contactIsActive: job.contactIsActive,
          contactValidationStatus: job.contactValidationStatus,
          contactConsentStatus: job.contactConsentStatus,
          contactLastInboundAt: job.contactLastInboundAtMs
            ? new Date(job.contactLastInboundAtMs).toISOString()
            : null,
          templateStatus: job.templateStatus,
          blockCode: null,
          blockReason: null,
        };
      },

      finalizeJobExecution: async (
        input: FinalizeJobExecutionInput,
      ): Promise<FinalizeJobExecutionResult> => {
        const job = this.jobs.find((j) => j.id === input.scheduledMessageId)!;
        this.attempts.push({
          scheduledMessageId: job.id,
          workerId: input.workerId,
          outcome: input.outcome,
          httpStatus: input.httpStatus ?? null,
          metaMessageId: input.metaMessageId ?? null,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
        });

        job.claimedBy = null;
        job.lockExpiresAtMs = null;

        if (input.outcome === 'ACCEPTED_BY_META') {
          job.status = 'SENT';
          job.metaMessageId = input.metaMessageId ?? null;
          job.failureCode = null;
          job.failureReason = null;
        } else if (input.outcome === 'FAILED_RETRYABLE' && job.retryCount + 1 < job.maxRetries) {
          job.status = 'SCHEDULED';
          job.retryCount += 1;
          job.nextRetryAtMs = input.nextRetryAtIso
            ? Date.parse(input.nextRetryAtIso)
            : this.nowMs + 120_000;
          job.failureCode = input.errorCode ?? null;
          job.failureReason = input.errorMessage ?? null;
        } else {
          job.status = 'FAILED';
          job.nextRetryAtMs = null;
          job.failureCode = input.errorCode ?? null;
          job.failureReason = input.errorMessage ?? null;
        }

        return {
          scheduledMessageId: job.id,
          status: job.status,
          metaMessageId: job.metaMessageId,
          retryCount: job.retryCount,
          nextRetryAt: job.nextRetryAtMs ? new Date(job.nextRetryAtMs).toISOString() : null,
          failureCode: job.failureCode,
          failureReason: job.failureReason,
        };
      },

      close: async () => undefined,
    };
  }
}

async function buildSignedCronRequest(params: {
  secret?: string;
  timestampSec?: number;
  nonce?: string;
  body?: Record<string, unknown>;
  method?: string;
  signatureOverride?: string;
}): Promise<Request> {
  const ts = params.timestampSec ?? Math.floor(Date.now() / 1000);
  const nonce = params.nonce ?? crypto.randomUUID();
  const signed = await signCronDispatchHeaders({
    secret: params.secret ?? TEST_CRON_SECRET,
    timestampSec: ts,
    nonce,
  });

  const method = params.method ?? 'POST';
  return new Request('https://example.supabase.co/functions/v1/dispatch-scheduled-messages', {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Cron-Timestamp': signed.timestamp,
      'X-Cron-Nonce': signed.nonce,
      'X-Cron-Signature': params.signatureOverride ?? signed.signature,
    },
    ...(method !== 'GET'
      ? { body: JSON.stringify(params.body ?? { source: 'supabase_pg_cron' }) }
      : {}),
  });
}

describe('Supabase Cron & Edge Function Cloud Scheduler (Prompt 09/10)', () => {
  it('verifies AES-256-GCM encryption parity & key rotation between Node WhatsAppTokenCipher and WebCryptoTokenCipher', async () => {
    const nodeEnv = parseEnv({
      NODE_ENV: 'test',
      WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY_V1,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v1',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: `v0:${TEST_ENC_KEY_V0}`,
    });
    const nodeV0Cipher = new WhatsAppTokenCipher({
      WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY_V0,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v0',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: undefined,
    });
    const nodeV1Cipher = new WhatsAppTokenCipher(nodeEnv);
    const webCipher = new WebCryptoTokenCipher({
      encryptionKey: TEST_ENC_KEY_V1,
      encryptionKeyVersion: 'v1',
      previousKeys: `v0:${TEST_ENC_KEY_V0}`,
    });

    const binding = { userId: 'user-a', connectionId: 'conn-a' };
    const envV1 = nodeV1Cipher.encryptToken('EAAG-live-token-v1', binding);
    const envV0 = nodeV0Cipher.encryptToken('EAAG-legacy-token-v0', binding);

    expect(await webCipher.decryptToken(envV1, binding)).toBe('EAAG-live-token-v1');
    expect(await webCipher.decryptToken(envV0, binding)).toBe('EAAG-legacy-token-v0');

    // Cross-tenant binding tampering must fail AES-GCM authentication tag verification
    await expect(
      webCipher.decryptToken(envV1, { userId: 'user-attacker', connectionId: 'conn-a' }),
    ).rejects.toThrow();
  });

  it('rejects unauthenticated, non-POST, expired, tampered, and replayed cron invocations cleanly', async () => {
    const db = new InMemoryEdgeSchedulerDb();
    const seenNonces = new Map<string, number>();
    const fetchMock = vi.fn();

    const handler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_ENC_KEY_V1,
      fetchFn: fetchMock as unknown as typeof fetch,
      seenNonces,
    });

    const getRes = await handler(await buildSignedCronRequest({ method: 'GET' }));
    expect(getRes.status).toBe(405);

    const missingHeadersRes = await handler(
      new Request('https://example.supabase.co/functions/v1/dispatch-scheduled-messages', {
        method: 'POST',
      }),
    );
    expect(missingHeadersRes.status).toBe(401);

    const expiredRes = await handler(
      await buildSignedCronRequest({
        timestampSec: Math.floor(Date.now() / 1000) - 600,
      }),
    );
    expect(expiredRes.status).toBe(401);

    const badSigRes = await handler(
      await buildSignedCronRequest({
        signatureOverride: `sha256=${'0'.repeat(64)}`,
      }),
    );
    expect(badSigRes.status).toBe(401);

    const sharedNonce = 'cron-nonce-replay-guard-12345';
    const firstReq = await buildSignedCronRequest({ nonce: sharedNonce });
    const firstRes = await handler(firstReq);
    expect(firstRes.status).toBe(200);

    const replayReq = await buildSignedCronRequest({ nonce: sharedNonce });
    const replayRes = await handler(replayReq);
    expect(replayRes.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();

    const unconfiguredHandler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: undefined,
      encryptionKey: TEST_ENC_KEY_V1,
    });
    expect((await unconfiguredHandler(await buildSignedCronRequest({}))).status).toBe(503);
  });

  it('claims due jobs atomically without concurrent duplicates, respects compliance gates, and mocks Meta sends cleanly', async () => {
    const db = new InMemoryEdgeSchedulerDb();
    const nodeCipher = new WhatsAppTokenCipher({
      WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY_V1,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v1',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: undefined,
    });

    const userA = '11111111-1111-4111-8111-111111111111';
    const connA = '22222222-2222-4222-8222-222222222222';
    const encryptedA = nodeCipher.encryptToken('EAAG-tenant-a-secret-token', {
      userId: userA,
      connectionId: connA,
    });

    // Respect Asia/Kolkata timezone scheduled conversion into UTC
    const kolkataDueUtc = convertLocalDateTimeToUtc('2026-12-07', '15:00', 'Asia/Kolkata');
    expect(kolkataDueUtc.toISOString()).toBe('2026-12-07T09:30:00.000Z');
    db.nowMs = kolkataDueUtc.getTime() + 10_000;

    db.jobs.push(
      {
        id: 'job-valid-template',
        userId: userA,
        campaignId: 'camp-1',
        whatsappConnectionId: connA,
        messageType: 'TEMPLATE',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543210',
        renderedBody: 'Hi Priya, your order #505 is ready',
        templateName: 'order_confirmed',
        templateLanguage: 'en_US',
        templateVariables: ['Priya', '#505'],
        idempotencyKey: 'idem-valid-tpl',
        scheduledForUtcMs: kolkataDueUtc.getTime(),
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '9988776655',
        encryptedAccessToken: encryptedA.ciphertextBase64,
        tokenIv: encryptedA.ivBase64,
        tokenAuthTag: encryptedA.authTagBase64,
        keyVersion: encryptedA.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: null,
        templateStatus: 'APPROVED',
      },
      {
        id: 'job-opted-out',
        userId: userA,
        campaignId: 'camp-1',
        whatsappConnectionId: connA,
        messageType: 'TEMPLATE',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543211',
        renderedBody: 'Optout check',
        templateName: 'order_confirmed',
        templateLanguage: 'en_US',
        templateVariables: ['A', 'B'],
        idempotencyKey: 'idem-optout',
        scheduledForUtcMs: kolkataDueUtc.getTime(),
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '9988776655',
        encryptedAccessToken: encryptedA.ciphertextBase64,
        tokenIv: encryptedA.ivBase64,
        tokenAuthTag: encryptedA.authTagBase64,
        keyVersion: encryptedA.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_OUT',
        contactLastInboundAtMs: null,
        templateStatus: 'APPROVED',
      },
      {
        id: 'job-expired-24h',
        userId: userA,
        campaignId: 'camp-1',
        whatsappConnectionId: connA,
        messageType: 'SESSION_TEXT',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543212',
        renderedBody: 'Freeform outside 24h',
        templateName: null,
        templateLanguage: null,
        templateVariables: [],
        idempotencyKey: 'idem-24h',
        scheduledForUtcMs: kolkataDueUtc.getTime(),
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '9988776655',
        encryptedAccessToken: encryptedA.ciphertextBase64,
        tokenIv: encryptedA.ivBase64,
        tokenAuthTag: encryptedA.authTagBase64,
        keyVersion: encryptedA.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: db.nowMs - 26 * 60 * 60 * 1000,
        templateStatus: null,
      },
      {
        id: 'job-unapproved-tpl',
        userId: userA,
        campaignId: 'camp-1',
        whatsappConnectionId: connA,
        messageType: 'TEMPLATE',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543213',
        renderedBody: 'Pending tpl',
        templateName: 'pending_tpl',
        templateLanguage: 'en_US',
        templateVariables: [],
        idempotencyKey: 'idem-tpl-pending',
        scheduledForUtcMs: kolkataDueUtc.getTime(),
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '9988776655',
        encryptedAccessToken: encryptedA.ciphertextBase64,
        tokenIv: encryptedA.ivBase64,
        tokenAuthTag: encryptedA.authTagBase64,
        keyVersion: encryptedA.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: null,
        templateStatus: 'PENDING',
      },
    );

    const fetchCalls: Array<{ url: string; authHeader: string | null; body: unknown }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      fetchCalls.push({
        url,
        authHeader: headers.get('Authorization'),
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(
        JSON.stringify({
          messaging_product: 'whatsapp',
          messages: [{ id: 'wamid.mock.edge.001', message_status: 'accepted' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const handler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_ENC_KEY_V1,
      metaAppSecret: TEST_META_APP_SECRET,
      metaGraphApiVersion: 'v22.0',
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: () => db.nowMs,
    });

    // Fire two concurrent invocations simultaneously
    const [res1, res2] = await Promise.all([
      handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) })),
      handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) })),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);

    const body1 = (await res1.json()) as Record<string, number | boolean | string>;
    const body2 = (await res2.json()) as Record<string, number | boolean | string>;

    // Exactly ONE worker claimed and sent the eligible message; zero duplicate sends!
    expect(Number(body1.sentCount) + Number(body2.sentCount)).toBe(1);
    expect(Number(body1.blockedCount) + Number(body2.blockedCount)).toBe(3);
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]!.url).toContain('graph.facebook.com/v22.0/9988776655/messages');
    expect(fetchCalls[0]!.url).toContain('appsecret_proof=');
    expect(fetchCalls[0]!.authHeader).toBe('Bearer EAAG-tenant-a-secret-token');

    const sentJob = db.jobs.find((j) => j.id === 'job-valid-template')!;
    expect(sentJob.status).toBe('SENT');
    expect(sentJob.metaMessageId).toBe('wamid.mock.edge.001');
    expect(db.jobs.find((j) => j.id === 'job-opted-out')!.failureCode).toBe('CONSENT_REVOKED');
    expect(db.jobs.find((j) => j.id === 'job-expired-24h')!.failureCode).toBe(
      'META_24H_WINDOW_EXPIRED',
    );
    expect(db.jobs.find((j) => j.id === 'job-unapproved-tpl')!.failureCode).toBe(
      'TEMPLATE_NOT_APPROVED',
    );

    // Re-running cron must never re-send the already SENT job (idempotency)
    const res3 = await handler(
      await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) }),
    );
    expect(res3.status).toBe(200);
    const body3 = (await res3.json()) as { claimedCount: number };
    expect(body3.claimedCount).toBe(0);
    expect(fetchCalls).toHaveLength(1);
  });

  it('enforces Meta rate-limit exponential backoff, max retry caps, stale lock recovery, and webhook status progression', async () => {
    const db = new InMemoryEdgeSchedulerDb();
    const nodeCipher = new WhatsAppTokenCipher({
      WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY_V1,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v1',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: undefined,
    });
    const encrypted = nodeCipher.encryptToken('EAAG-retry-token', {
      userId: 'user-r',
      connectionId: 'conn-r',
    });

    db.nowMs = Date.parse('2026-12-07T10:00:00.000Z');
    db.jobs.push({
      id: 'job-stale-then-retry',
      userId: 'user-r',
      campaignId: 'camp-r',
      whatsappConnectionId: 'conn-r',
      messageType: 'SESSION_TEXT',
      status: 'PROCESSING',
      recipientPhoneE164: '+919876543299',
      renderedBody: 'Hello within 24h window',
      templateName: null,
      templateLanguage: null,
      templateVariables: [],
      idempotencyKey: 'idem-retry',
      scheduledForUtcMs: db.nowMs - 60_000,
      retryCount: 0,
      maxRetries: 2,
      nextRetryAtMs: null,
      claimedBy: 'crashed-worker',
      lockExpiresAtMs: db.nowMs - 30_000,
      metaMessageId: null,
      failureCode: null,
      failureReason: null,
      userAccountStatus: 'APPROVED',
      userDeletedAt: null,
      connectionStatus: 'CONNECTED',
      connectionDisconnectedAt: null,
      phoneNumberId: '11223344',
      encryptedAccessToken: encrypted.ciphertextBase64,
      tokenIv: encrypted.ivBase64,
      tokenAuthTag: encrypted.authTagBase64,
      keyVersion: encrypted.keyVersion,
      contactExists: true,
      contactIsActive: true,
      contactValidationStatus: 'VALID',
      contactConsentStatus: 'OPTED_IN',
      contactLastInboundAtMs: db.nowMs - 60 * 60 * 1000,
      templateStatus: null,
    });

    let callIndex = 0;
    const fetchMock = vi.fn(async () => {
      callIndex++;
      return new Response(
        JSON.stringify({
          error: { message: 'Temporary Meta rate limit', code: 130429 },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const handler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_ENC_KEY_V1,
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: () => db.nowMs,
    });

    // Attempt 1: recovers stale lock, gets 429, schedules retry with backoff (retryCount -> 1)
    const run1 = (await (
      await handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) }))
    ).json()) as { releasedStaleLocks: number; retryScheduledCount: number };
    expect(run1.releasedStaleLocks).toBe(1);
    expect(run1.retryScheduledCount).toBe(1);
    expect(db.jobs[0]!.status).toBe('SCHEDULED');
    expect(db.jobs[0]!.retryCount).toBe(1);

    // Before backoff expires -> NOT claimed
    const runBeforeBackoff = (await (
      await handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) }))
    ).json()) as { claimedCount: number };
    expect(runBeforeBackoff.claimedCount).toBe(0);

    // Advance past 2^1 * 60s backoff -> maxRetries (2) reached -> FAILED_PERMANENT
    db.nowMs += 130_000;
    const run2 = (await (
      await handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) }))
    ).json()) as { failedCount: number };
    expect(run2.failedCount).toBe(1);
    expect(db.jobs[0]!.status).toBe('FAILED');
    expect(db.attempts.map((a) => a.outcome)).toEqual(['FAILED_RETRYABLE', 'FAILED_PERMANENT']);
    expect(callIndex).toBe(2);

    // Verify webhook status updates still advance cleanly via backend MessagesService
    const webhookUpdates: Array<{ status: string }> = [];
    const svc = new MessagesService({
      applyMetaWebhookStatus: async (args: { status: string }) => {
        webhookUpdates.push({ status: args.status });
        return null;
      },
    } as never);
    await svc.processMetaWebhookStatuses([
      { metaMessageId: 'wamid.mock.edge.001', status: 'delivered', timestampEpochSec: 1796630000 },
    ]);
    expect(webhookUpdates).toEqual([{ status: 'DELIVERED' }]);
  });

  it('sends valid within-24h SESSION_TEXT, blocks UNKNOWN consent & suspended tenant, and fails immediately on permanent Meta 400 rejection', async () => {
    const db = new InMemoryEdgeSchedulerDb();
    const nodeCipher = new WhatsAppTokenCipher({
      WHATSAPP_TOKEN_ENCRYPTION_KEY: TEST_ENC_KEY_V1,
      WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: 'v1',
      WHATSAPP_TOKEN_PREVIOUS_KEYS: undefined,
    });
    const encryptedValid = nodeCipher.encryptToken('EAAG-session-text-token', {
      userId: 'user-s1',
      connectionId: 'conn-s1',
    });

    db.nowMs = Date.parse('2026-12-07T11:00:00.000Z');
    db.jobs.push(
      {
        id: 'job-session-ok',
        userId: 'user-s1',
        campaignId: 'camp-s1',
        whatsappConnectionId: 'conn-s1',
        messageType: 'SESSION_TEXT',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543250',
        renderedBody: 'Your invoice is attached shortly.',
        templateName: null,
        templateLanguage: null,
        templateVariables: [],
        idempotencyKey: 'idem-session-ok',
        scheduledForUtcMs: db.nowMs - 5_000,
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '5544332211',
        encryptedAccessToken: encryptedValid.ciphertextBase64,
        tokenIv: encryptedValid.ivBase64,
        tokenAuthTag: encryptedValid.authTagBase64,
        keyVersion: encryptedValid.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: db.nowMs - 2 * 60 * 60 * 1000,
        templateStatus: null,
      },
      {
        id: 'job-unknown-consent',
        userId: 'user-s1',
        campaignId: 'camp-s1',
        whatsappConnectionId: 'conn-s1',
        messageType: 'SESSION_TEXT',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543251',
        renderedBody: 'Should block unknown consent',
        templateName: null,
        templateLanguage: null,
        templateVariables: [],
        idempotencyKey: 'idem-unknown',
        scheduledForUtcMs: db.nowMs - 5_000,
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '5544332211',
        encryptedAccessToken: encryptedValid.ciphertextBase64,
        tokenIv: encryptedValid.ivBase64,
        tokenAuthTag: encryptedValid.authTagBase64,
        keyVersion: encryptedValid.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'UNKNOWN',
        contactLastInboundAtMs: db.nowMs - 2 * 60 * 60 * 1000,
        templateStatus: null,
      },
      {
        id: 'job-suspended-account',
        userId: 'user-s2',
        campaignId: 'camp-s2',
        whatsappConnectionId: 'conn-s2',
        messageType: 'SESSION_TEXT',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543252',
        renderedBody: 'Should block suspended account',
        templateName: null,
        templateLanguage: null,
        templateVariables: [],
        idempotencyKey: 'idem-suspended',
        scheduledForUtcMs: db.nowMs - 5_000,
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'SUSPENDED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '9999999999',
        encryptedAccessToken: encryptedValid.ciphertextBase64,
        tokenIv: encryptedValid.ivBase64,
        tokenAuthTag: encryptedValid.authTagBase64,
        keyVersion: encryptedValid.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: db.nowMs - 2 * 60 * 60 * 1000,
        templateStatus: null,
      },
      {
        id: 'job-meta-permanent-400',
        userId: 'user-s1',
        campaignId: 'camp-s1',
        whatsappConnectionId: 'conn-s1',
        messageType: 'SESSION_TEXT',
        status: 'SCHEDULED',
        recipientPhoneE164: '+919876543253',
        renderedBody: 'Permanent failure body',
        templateName: null,
        templateLanguage: null,
        templateVariables: [],
        idempotencyKey: 'idem-perm-400',
        scheduledForUtcMs: db.nowMs - 5_000,
        retryCount: 0,
        maxRetries: 3,
        nextRetryAtMs: null,
        claimedBy: null,
        lockExpiresAtMs: null,
        metaMessageId: null,
        failureCode: null,
        failureReason: null,
        userAccountStatus: 'APPROVED',
        userDeletedAt: null,
        connectionStatus: 'CONNECTED',
        connectionDisconnectedAt: null,
        phoneNumberId: '5544332211',
        encryptedAccessToken: encryptedValid.ciphertextBase64,
        tokenIv: encryptedValid.ivBase64,
        tokenAuthTag: encryptedValid.authTagBase64,
        keyVersion: encryptedValid.keyVersion,
        contactExists: true,
        contactIsActive: true,
        contactValidationStatus: 'VALID',
        contactConsentStatus: 'OPTED_IN',
        contactLastInboundAtMs: db.nowMs - 2 * 60 * 60 * 1000,
        templateStatus: null,
      },
    );

    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body)) as { to?: string; type?: string };
      if (payload.to === '919876543250') {
        expect(payload.type).toBe('text');
        return new Response(
          JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.text.24h' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ error: { message: 'Invalid parameter (#131009)', code: 131009 } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const handler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_ENC_KEY_V1,
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: () => db.nowMs,
    });

    const summary = (await (
      await handler(await buildSignedCronRequest({ timestampSec: Math.floor(db.nowMs / 1000) }))
    ).json()) as {
      sentCount: number;
      blockedCount: number;
      failedCount: number;
      retryScheduledCount: number;
    };

    expect(summary.sentCount).toBe(1);
    expect(summary.blockedCount).toBe(2);
    expect(summary.failedCount).toBe(1);
    expect(summary.retryScheduledCount).toBe(0);
    expect(db.jobs.find((j) => j.id === 'job-session-ok')!.status).toBe('SENT');
    expect(db.jobs.find((j) => j.id === 'job-unknown-consent')!.failureCode).toBe(
      'CONSENT_REQUIRED',
    );
    expect(db.jobs.find((j) => j.id === 'job-suspended-account')!.failureCode).toBe(
      'ACCOUNT_NOT_APPROVED',
    );
    const permJob = db.jobs.find((j) => j.id === 'job-meta-permanent-400')!;
    expect(permJob.status).toBe('FAILED');
    expect(permJob.retryCount).toBe(0);
    expect(permJob.failureCode).toBe('META_API_ERR_131009');
  });

  it('keeps supabase/functions/_shared/messaging 100% synced with backend/src/shared/messaging', () => {
    const backendSharedDir = path.resolve(process.cwd(), 'src', 'shared', 'messaging');
    const supabaseSharedDir = path.resolve(
      process.cwd(),
      '..',
      'supabase',
      'functions',
      '_shared',
      'messaging',
    );

    const srcFiles = fs
      .readdirSync(backendSharedDir)
      .filter((f) => f.endsWith('.ts'))
      .sort();
    const dstFiles = fs
      .readdirSync(supabaseSharedDir)
      .filter((f) => f.endsWith('.ts'))
      .sort();

    expect(dstFiles).toEqual(srcFiles);
    for (const file of srcFiles) {
      const srcContent = fs.readFileSync(path.join(backendSharedDir, file), 'utf8');
      const dstContent = fs.readFileSync(path.join(supabaseSharedDir, file), 'utf8');
      expect(dstContent).toBe(expectedDenoModuleContent(srcContent));
    }
  });
});
