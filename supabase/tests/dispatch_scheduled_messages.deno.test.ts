import { assertEquals, assertMatch, assertRejects } from 'jsr:@std/assert@1.0.10';
import {
  createEdgeDispatchHandler,
  signCronDispatchHeaders,
  WebCryptoTokenCipher,
  type BeginJobExecutionRow,
  type ClaimedJobItem,
  type FinalizeJobExecutionInput,
  type FinalizeJobExecutionResult,
  type SchedulerDbClient,
} from '../functions/_shared/messaging/index.ts';

const TEST_KEY_V1 = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_KEY_V0 = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const TEST_CRON_SECRET = 'deno-cron-dispatch-secret-0123456789abcdef0123456789';
const TEST_META_APP_SECRET = 'deno-meta-app-secret-value';

interface MockJob {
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
  connectionStatus: string;
  phoneNumberId: string;
  encryptedAccessToken: string;
  tokenIv: string;
  tokenAuthTag: string;
  keyVersion: string;
  contactValidationStatus: string;
  contactConsentStatus: string;
  contactLastInboundAtMs: number | null;
  templateStatus: string | null;
}

class DenoMemorySchedulerDb {
  public jobs: MockJob[] = [];
  public attempts: Array<{ id: string; outcome: string; errorCode: string | null }> = [];
  public nowMs = Date.parse('2026-12-07T12:00:00.000Z');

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
            (j) =>
              j.status === 'SCHEDULED' &&
              j.metaMessageId === null &&
              j.scheduledForUtcMs <= this.nowMs &&
              (j.nextRetryAtMs === null || j.nextRetryAtMs <= this.nowMs) &&
              (j.lockExpiresAtMs === null || j.lockExpiresAtMs < this.nowMs),
          )
          .slice(0, limit);

        return due.map((j) => {
          j.status = 'PROCESSING';
          j.claimedBy = workerId;
          j.lockExpiresAtMs = this.nowMs + 300_000;
          return {
            scheduledMessageId: j.id,
            userId: j.userId,
            idempotencyKey: j.idempotencyKey,
            scheduledForUtc: new Date(j.scheduledForUtcMs).toISOString(),
          };
        });
      },

      beginJobExecution: async (
        scheduledMessageId: string,
        workerId: string,
      ): Promise<BeginJobExecutionRow | null> => {
        const j = this.jobs.find((row) => row.id === scheduledMessageId);
        if (!j) return null;

        if (
          j.metaMessageId !== null ||
          ['SENT', 'DELIVERED', 'READ', 'CANCELLED'].includes(j.status)
        ) {
          return {
            action: 'ALREADY_HANDLED',
            scheduledMessageId: j.id,
            userId: j.userId,
            campaignId: j.campaignId,
            whatsappConnectionId: j.whatsappConnectionId,
            messageType: j.messageType,
            status: j.status,
            recipientPhoneE164: null,
            renderedBody: null,
            templateName: null,
            templateLanguage: null,
            templateVariables: [],
            idempotencyKey: j.idempotencyKey,
            retryCount: j.retryCount,
            maxRetries: j.maxRetries,
            metaMessageId: j.metaMessageId,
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

        if (j.status !== 'PROCESSING' || j.claimedBy !== workerId) {
          return {
            action: 'NOT_CLAIMED_BY_WORKER',
            scheduledMessageId: j.id,
            userId: j.userId,
            campaignId: j.campaignId,
            whatsappConnectionId: null,
            messageType: j.messageType,
            status: j.status,
            recipientPhoneE164: null,
            renderedBody: null,
            templateName: null,
            templateLanguage: null,
            templateVariables: [],
            idempotencyKey: j.idempotencyKey,
            retryCount: j.retryCount,
            maxRetries: j.maxRetries,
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
            blockReason: 'Not claimed by worker',
          };
        }

        return {
          action: 'READY_TO_DISPATCH',
          scheduledMessageId: j.id,
          userId: j.userId,
          campaignId: j.campaignId,
          whatsappConnectionId: j.whatsappConnectionId,
          messageType: j.messageType,
          status: j.status,
          recipientPhoneE164: j.recipientPhoneE164,
          renderedBody: j.renderedBody,
          templateName: j.templateName,
          templateLanguage: j.templateLanguage,
          templateVariables: j.templateVariables,
          idempotencyKey: j.idempotencyKey,
          retryCount: j.retryCount,
          maxRetries: j.maxRetries,
          metaMessageId: j.metaMessageId,
          userAccountStatus: j.userAccountStatus,
          userDeletedAt: null,
          connectionStatus: j.connectionStatus,
          connectionDisconnectedAt: null,
          phoneNumberId: j.phoneNumberId,
          encryptedAccessToken: j.encryptedAccessToken,
          tokenIv: j.tokenIv,
          tokenAuthTag: j.tokenAuthTag,
          keyVersion: j.keyVersion,
          contactExists: true,
          contactIsActive: true,
          contactValidationStatus: j.contactValidationStatus,
          contactConsentStatus: j.contactConsentStatus,
          contactLastInboundAt: j.contactLastInboundAtMs
            ? new Date(j.contactLastInboundAtMs).toISOString()
            : null,
          templateStatus: j.templateStatus,
          blockCode: null,
          blockReason: null,
        };
      },

      finalizeJobExecution: async (
        input: FinalizeJobExecutionInput,
      ): Promise<FinalizeJobExecutionResult> => {
        const j = this.jobs.find((row) => row.id === input.scheduledMessageId)!;
        this.attempts.push({
          id: j.id,
          outcome: input.outcome,
          errorCode: input.errorCode ?? null,
        });
        j.claimedBy = null;
        j.lockExpiresAtMs = null;

        if (input.outcome === 'ACCEPTED_BY_META') {
          j.status = 'SENT';
          j.metaMessageId = input.metaMessageId ?? null;
          j.failureCode = null;
          j.failureReason = null;
        } else if (input.outcome === 'FAILED_RETRYABLE' && j.retryCount + 1 < j.maxRetries) {
          j.status = 'SCHEDULED';
          j.retryCount += 1;
          j.nextRetryAtMs = input.nextRetryAtIso
            ? Date.parse(input.nextRetryAtIso)
            : this.nowMs + 120_000;
          j.failureCode = input.errorCode ?? null;
          j.failureReason = input.errorMessage ?? null;
        } else {
          j.status = 'FAILED';
          j.nextRetryAtMs = null;
          j.failureCode = input.errorCode ?? null;
          j.failureReason = input.errorMessage ?? null;
        }

        return {
          scheduledMessageId: j.id,
          status: j.status,
          metaMessageId: j.metaMessageId,
          retryCount: j.retryCount,
          nextRetryAt: j.nextRetryAtMs ? new Date(j.nextRetryAtMs).toISOString() : null,
          failureCode: j.failureCode,
          failureReason: j.failureReason,
        };
      },

      close: async () => undefined,
    };
  }
}

async function signedRequest(params?: {
  timestampSec?: number;
  nonce?: string;
  signatureOverride?: string;
  method?: string;
}): Promise<Request> {
  const ts = params?.timestampSec ?? Math.floor(Date.now() / 1000);
  const nonce = params?.nonce ?? crypto.randomUUID();
  const signed = await signCronDispatchHeaders({
    secret: TEST_CRON_SECRET,
    timestampSec: ts,
    nonce,
  });
  const method = params?.method ?? 'POST';
  return new Request('https://example.supabase.co/functions/v1/dispatch-scheduled-messages', {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Cron-Timestamp': signed.timestamp,
      'X-Cron-Nonce': signed.nonce,
      'X-Cron-Signature': params?.signatureOverride ?? signed.signature,
    },
    ...(method !== 'GET' ? { body: JSON.stringify({ source: 'deno_test' }) } : {}),
  });
}

Deno.test(
  'Deno runtime validates Edge Function env guards and CRON_DISPATCH_SECRET HMAC + nonce replay protection',
  async () => {
    const db = new DenoMemorySchedulerDb();
    const seenNonces = new Map<string, number>();

    const missingCron = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: undefined,
      encryptionKey: TEST_KEY_V1,
    });
    assertEquals((await missingCron(await signedRequest())).status, 503);

    const missingEncKey = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: undefined,
    });
    assertEquals((await missingEncKey(await signedRequest())).status, 503);

    const missingDb = createEdgeDispatchHandler({
      createDbClient: async () => {
        throw new Error('SCHEDULER_DB_URL missing');
      },
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_KEY_V1,
    });
    assertEquals((await missingDb(await signedRequest())).status, 503);

    const handler = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_KEY_V1,
      seenNonces,
    });

    assertEquals((await handler(await signedRequest({ method: 'GET' }))).status, 405);
    assertEquals(
      (await handler(await signedRequest({ timestampSec: Math.floor(Date.now() / 1000) - 600 })))
        .status,
      401,
    );
    assertEquals(
      (await handler(await signedRequest({ signatureOverride: `sha256=${'f'.repeat(64)}` })))
        .status,
      401,
    );

    const nonce = 'deno-replay-nonce-123456';
    assertEquals((await handler(await signedRequest({ nonce }))).status, 200);
    assertEquals((await handler(await signedRequest({ nonce }))).status, 401);
  },
);

Deno.test(
  'Deno runtime verifies WebCryptoTokenCipher key version decryption, optional META_APP_SECRET behavior, Meta 429 retry, and zero real WhatsApp calls',
  async () => {
    const db = new DenoMemorySchedulerDb();
    const v1Cipher = new WebCryptoTokenCipher({
      encryptionKey: TEST_KEY_V1,
      encryptionKeyVersion: 'v1',
      previousKeys: `v0:${TEST_KEY_V0}`,
    });
    const v0Cipher = new WebCryptoTokenCipher({
      encryptionKey: TEST_KEY_V0,
      encryptionKeyVersion: 'v0',
    });

    const userId = '11111111-1111-4111-8111-111111111111';
    const connId = '22222222-2222-4222-8222-222222222222';
    const envV1 = await v1Cipher.encryptToken('MOCK-META-TOKEN-V1', {
      userId,
      connectionId: connId,
    });
    const envV0 = await v0Cipher.encryptToken('MOCK-META-TOKEN-V0', {
      userId,
      connectionId: connId,
    });

    assertEquals(
      await v1Cipher.decryptToken(envV0, { userId, connectionId: connId }),
      'MOCK-META-TOKEN-V0',
    );
    await assertRejects(async () => {
      await v1Cipher.decryptToken(envV1, { userId: 'other-user', connectionId: connId });
    });

    db.jobs.push({
      id: 'deno-job-1',
      userId,
      campaignId: 'camp-1',
      whatsappConnectionId: connId,
      messageType: 'TEMPLATE',
      status: 'SCHEDULED',
      recipientPhoneE164: '+919876543210',
      renderedBody: 'Hello Test',
      templateName: 'hello_world',
      templateLanguage: 'en_US',
      templateVariables: [],
      idempotencyKey: 'deno-idem-1',
      scheduledForUtcMs: db.nowMs - 10_000,
      retryCount: 0,
      maxRetries: 3,
      nextRetryAtMs: null,
      claimedBy: null,
      lockExpiresAtMs: null,
      metaMessageId: null,
      failureCode: null,
      failureReason: null,
      userAccountStatus: 'APPROVED',
      connectionStatus: 'CONNECTED',
      phoneNumberId: '100200300',
      encryptedAccessToken: envV1.ciphertextBase64,
      tokenIv: envV1.ivBase64,
      tokenAuthTag: envV1.authTagBase64,
      keyVersion: envV1.keyVersion,
      contactValidationStatus: 'VALID',
      contactConsentStatus: 'OPTED_IN',
      contactLastInboundAtMs: null,
      templateStatus: 'APPROVED',
    });

    const recordedUrls: string[] = [];
    let attemptIdx = 0;
    const mockedFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      recordedUrls.push(url);
      attemptIdx++;
      if (attemptIdx === 1) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited', code: 130429 } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: 'wamid.deno.mock.1' }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    // Run 1 (without META_APP_SECRET): omits appsecret_proof cleanly, handles 429 retryable backoff
    const handlerNoSecret = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_KEY_V1,
      encryptionKeyVersion: 'v1',
      previousEncryptionKeys: `v0:${TEST_KEY_V0}`,
      metaGraphApiVersion: 'v22.0',
      fetchFn: mockedFetch,
      nowFn: () => db.nowMs,
    });

    const res1 = await handlerNoSecret(
      await signedRequest({ timestampSec: Math.floor(db.nowMs / 1000) }),
    );
    assertEquals(res1.status, 200);
    const body1 = (await res1.json()) as { retryScheduledCount: number };
    assertEquals(body1.retryScheduledCount, 1);
    assertEquals(db.jobs[0]!.status, 'SCHEDULED');
    assertEquals(db.jobs[0]!.retryCount, 1);
    assertEquals(recordedUrls[0]!.includes('appsecret_proof='), false);

    // Advance clock past backoff, run 2 (with META_APP_SECRET): includes appsecret_proof & succeeds
    db.nowMs += 130_000;
    const handlerWithSecret = createEdgeDispatchHandler({
      createDbClient: async () => db.createClient(),
      cronDispatchSecret: TEST_CRON_SECRET,
      encryptionKey: TEST_KEY_V1,
      encryptionKeyVersion: 'v1',
      metaAppSecret: TEST_META_APP_SECRET,
      metaGraphApiVersion: 'v22.0',
      fetchFn: mockedFetch,
      nowFn: () => db.nowMs,
    });

    const [res2, resConcurrent] = await Promise.all([
      handlerWithSecret(await signedRequest({ timestampSec: Math.floor(db.nowMs / 1000) })),
      handlerWithSecret(await signedRequest({ timestampSec: Math.floor(db.nowMs / 1000) })),
    ]);
    assertEquals(res2.status, 200);
    assertEquals(resConcurrent.status, 200);
    const b2 = (await res2.json()) as { sentCount: number };
    const b3 = (await resConcurrent.json()) as { sentCount: number };
    assertEquals(b2.sentCount + b3.sentCount, 1);
    assertMatch(recordedUrls[1]!, /appsecret_proof=[0-9a-f]{64}/);
    assertEquals(db.jobs[0]!.status, 'SENT');
    assertEquals(db.jobs[0]!.metaMessageId, 'wamid.deno.mock.1');
  },
);

Deno.test(
  'Edge entrypoint references SCHEDULER_DB_URL and never uses SUPABASE_SERVICE_ROLE_KEY',
  async () => {
    const indexSource = await Deno.readTextFile(
      new URL('../functions/dispatch-scheduled-messages/index.ts', import.meta.url),
    );
    assertEquals(indexSource.includes('SCHEDULER_DB_URL'), true);
    assertEquals(indexSource.includes('CRON_DISPATCH_SECRET'), true);
    assertEquals(indexSource.includes('WHATSAPP_TOKEN_ENCRYPTION_KEY'), true);
    assertEquals(indexSource.includes('WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION'), true);
    assertEquals(indexSource.includes('META_GRAPH_API_VERSION'), true);
    assertEquals(indexSource.includes('META_APP_SECRET'), true);
    assertEquals(indexSource.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
  },
);
