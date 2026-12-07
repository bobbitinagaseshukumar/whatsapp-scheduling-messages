// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

/**
 * Shared Edge Function / Worker Scheduling Dispatch Orchestrator.
 * Executes scheduled WhatsApp messages using least-privilege database RPCs,
 * Web Crypto AES-256-GCM decryption, Official Meta Cloud API dispatch,
 * shared compliance prechecks, idempotency guards, and exponential backoff retries.
 */

import {
  classifyMetaSendFailure,
  evaluateDispatchPrechecks,
  type SharedMessageType,
} from './complianceEngine.ts';
import { verifyCronDispatchHeaders } from './cronAuth.ts';
import { MetaDispatchError, sendWhatsAppCloudMessage } from './metaDispatch.ts';
import { WebCryptoTokenCipher } from './tokenCipherWeb.ts';

export interface ClaimedJobItem {
  scheduledMessageId: string;
  userId: string;
  idempotencyKey: string;
  scheduledForUtc: string;
}

export interface BeginJobExecutionRow {
  action:
    | 'NOT_FOUND'
    | 'ALREADY_HANDLED'
    | 'NOT_CLAIMED_BY_WORKER'
    | 'BLOCKED_PRECHECK'
    | 'READY_TO_DISPATCH';
  scheduledMessageId: string;
  userId: string | null;
  campaignId: string | null;
  whatsappConnectionId: string | null;
  messageType: SharedMessageType | null;
  status: string | null;
  recipientPhoneE164: string | null;
  renderedBody: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateVariables: string[];
  idempotencyKey: string | null;
  retryCount: number | null;
  maxRetries: number | null;
  metaMessageId: string | null;
  userAccountStatus: string | null;
  userDeletedAt: string | Date | null;
  connectionStatus: string | null;
  connectionDisconnectedAt: string | Date | null;
  phoneNumberId: string | null;
  encryptedAccessToken: string | null;
  tokenIv: string | null;
  tokenAuthTag: string | null;
  keyVersion: string | null;
  contactExists: boolean | null;
  contactIsActive: boolean | null;
  contactValidationStatus: string | null;
  contactConsentStatus: string | null;
  contactLastInboundAt: string | Date | null;
  templateStatus: string | null;
  blockCode: string | null;
  blockReason: string | null;
}

export interface FinalizeJobExecutionInput {
  scheduledMessageId: string;
  workerId: string;
  outcome: 'ACCEPTED_BY_META' | 'FAILED_RETRYABLE' | 'FAILED_PERMANENT' | 'BLOCKED_PRECHECK';
  httpStatus?: number | null;
  metaMessageId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  nextRetryAtIso?: string | null;
  rawResponseSanitized?: Record<string, unknown> | null;
}

export interface FinalizeJobExecutionResult {
  scheduledMessageId: string;
  status: string;
  metaMessageId: string | null;
  retryCount: number;
  nextRetryAt: string | null;
  failureCode: string | null;
  failureReason: string | null;
}

export interface SchedulerDbClient {
  releaseStaleLocks(): Promise<number>;
  claimDueJobs(workerId: string, limit: number): Promise<ClaimedJobItem[]>;
  beginJobExecution(
    scheduledMessageId: string,
    workerId: string,
  ): Promise<BeginJobExecutionRow | null>;
  finalizeJobExecution(input: FinalizeJobExecutionInput): Promise<FinalizeJobExecutionResult>;
}

export interface EdgeDispatchHandlerDeps {
  createDbClient: () => Promise<SchedulerDbClient & { close: () => Promise<void> }>;
  cronDispatchSecret?: string;
  encryptionKey?: string;
  encryptionKeyVersion?: string;
  previousEncryptionKeys?: string;
  metaAppSecret?: string;
  metaGraphApiVersion?: string;
  defaultBatchLimit?: number;
  workerIdPrefix?: string;
  fetchFn?: typeof fetch;
  seenNonces?: Map<string, number>;
  nowFn?: () => number;
}

export interface DispatchRunSummary {
  ok: true;
  workerId: string;
  releasedStaleLocks: number;
  claimedCount: number;
  sentCount: number;
  retryScheduledCount: number;
  failedCount: number;
  blockedCount: number;
  alreadyHandledCount: number;
}

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...(headers ?? {}),
    },
  });
}

function parseTemplateVariables(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? ''));
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? parsed.map((item) => String(item ?? '')) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function createEdgeDispatchHandler(deps: EdgeDispatchHandlerDeps) {
  const seenNonces = deps.seenNonces ?? new Map<string, number>();

  return async (req: Request): Promise<Response> => {
    if (req.method.toUpperCase() !== 'POST') {
      return jsonResponse(
        405,
        { ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Use POST for cron dispatch.' },
        { Allow: 'POST' },
      );
    }

    const nowMs = deps.nowFn ? deps.nowFn() : Date.now();
    const authResult = await verifyCronDispatchHeaders({
      secret: deps.cronDispatchSecret,
      timestampHeader: req.headers.get('x-cron-timestamp'),
      nonceHeader: req.headers.get('x-cron-nonce'),
      signatureHeader: req.headers.get('x-cron-signature'),
      seenNonces,
      nowMs,
    });

    if (!authResult.ok) {
      return jsonResponse(authResult.statusCode, {
        ok: false,
        code: authResult.statusCode === 503 ? 'SCHEDULER_NOT_CONFIGURED' : 'UNAUTHORIZED',
        message: authResult.message,
      });
    }

    let tokenCipher: WebCryptoTokenCipher;
    try {
      tokenCipher = new WebCryptoTokenCipher({
        encryptionKey: deps.encryptionKey,
        encryptionKeyVersion: deps.encryptionKeyVersion,
        previousKeys: deps.previousEncryptionKeys,
      });
      if (!tokenCipher.isConfigured()) {
        return jsonResponse(503, {
          ok: false,
          code: 'SCHEDULER_NOT_CONFIGURED',
          message: 'WhatsApp credential cipher is not configured.',
        });
      }
    } catch {
      return jsonResponse(503, {
        ok: false,
        code: 'SCHEDULER_NOT_CONFIGURED',
        message: 'WhatsApp credential cipher configuration is invalid.',
      });
    }

    let requestedLimit = deps.defaultBatchLimit ?? 10;
    try {
      const rawText = await req.text();
      if (rawText.trim().length > 0) {
        const parsed = JSON.parse(rawText) as { maxJobs?: unknown };
        if (typeof parsed.maxJobs === 'number' && Number.isFinite(parsed.maxJobs)) {
          requestedLimit = Math.trunc(parsed.maxJobs);
        }
      }
    } catch {
      return jsonResponse(400, {
        ok: false,
        code: 'INVALID_JSON',
        message: 'Malformed JSON request payload.',
      });
    }

    const effectiveLimit = Math.min(Math.max(requestedLimit, 1), 25);
    const workerId = `${deps.workerIdPrefix || 'supabase-edge'}:${globalThis.crypto.randomUUID().slice(0, 8)}`;

    let db: (SchedulerDbClient & { close: () => Promise<void> }) | null = null;
    try {
      db = await deps.createDbClient();
    } catch {
      return jsonResponse(503, {
        ok: false,
        code: 'DATABASE_UNAVAILABLE',
        message: 'Scheduler could not initialize database connection.',
      });
    }

    const summary: DispatchRunSummary = {
      ok: true,
      workerId,
      releasedStaleLocks: 0,
      claimedCount: 0,
      sentCount: 0,
      retryScheduledCount: 0,
      failedCount: 0,
      blockedCount: 0,
      alreadyHandledCount: 0,
    };

    try {
      summary.releasedStaleLocks = await db.releaseStaleLocks();
      const claimedJobs = await db.claimDueJobs(workerId, effectiveLimit);
      summary.claimedCount = claimedJobs.length;

      for (const job of claimedJobs) {
        const ctx = await db.beginJobExecution(job.scheduledMessageId, workerId);
        if (!ctx || ctx.action === 'NOT_FOUND') {
          continue;
        }

        if (ctx.action === 'ALREADY_HANDLED' || ctx.action === 'NOT_CLAIMED_BY_WORKER') {
          summary.alreadyHandledCount++;
          continue;
        }

        if (ctx.action === 'BLOCKED_PRECHECK') {
          summary.blockedCount++;
          continue;
        }

        const precheck = evaluateDispatchPrechecks(
          {
            messageId: ctx.scheduledMessageId,
            status: ctx.status ?? 'PROCESSING',
            metaMessageId: ctx.metaMessageId,
            retryCount: ctx.retryCount ?? 0,
            maxRetries: ctx.maxRetries ?? 3,
            messageType: ctx.messageType ?? 'TEMPLATE',
            recipientPhoneE164: ctx.recipientPhoneE164 ?? '',
            userAccountStatus: ctx.userAccountStatus ?? '',
            userDeletedAt: ctx.userDeletedAt,
            connectionStatus: ctx.connectionStatus ?? '',
            connectionDisconnectedAt: ctx.connectionDisconnectedAt,
            encryptedAccessToken: ctx.encryptedAccessToken,
            tokenIv: ctx.tokenIv,
            tokenAuthTag: ctx.tokenAuthTag,
            keyVersion: ctx.keyVersion,
            contactExists: Boolean(ctx.contactExists),
            contactIsActive: ctx.contactIsActive,
            contactValidationStatus: ctx.contactValidationStatus,
            contactConsentStatus: ctx.contactConsentStatus,
            contactLastInboundAt: ctx.contactLastInboundAt,
            templateStatus: ctx.templateStatus,
          },
          deps.nowFn ? deps.nowFn() : Date.now(),
        );

        if (precheck.kind === 'ALREADY_HANDLED') {
          summary.alreadyHandledCount++;
          continue;
        }

        if (precheck.kind === 'BLOCKED_PRECHECK') {
          await db.finalizeJobExecution({
            scheduledMessageId: ctx.scheduledMessageId,
            workerId,
            outcome: 'BLOCKED_PRECHECK',
            errorCode: precheck.code,
            errorMessage: precheck.reason,
          });
          summary.blockedCount++;
          continue;
        }

        let accessToken: string;
        try {
          accessToken = await tokenCipher.decryptToken(
            {
              ciphertextBase64: ctx.encryptedAccessToken!,
              ivBase64: ctx.tokenIv!,
              authTagBase64: ctx.tokenAuthTag!,
              keyVersion: ctx.keyVersion!,
            },
            {
              userId: ctx.userId!,
              connectionId: ctx.whatsappConnectionId!,
            },
          );
        } catch {
          await db.finalizeJobExecution({
            scheduledMessageId: ctx.scheduledMessageId,
            workerId,
            outcome: 'BLOCKED_PRECHECK',
            errorCode: 'CREDENTIALS_DECRYPT_FAILED',
            errorMessage: 'Could not decrypt WhatsApp Business authorization token.',
          });
          summary.blockedCount++;
          continue;
        }

        try {
          const sendRes = await sendWhatsAppCloudMessage(
            {
              phoneNumberId: ctx.phoneNumberId!,
              accessToken,
              recipientPhoneE164: ctx.recipientPhoneE164!,
              messageType: ctx.messageType!,
              renderedBody: ctx.renderedBody ?? '',
              templateName: ctx.templateName,
              templateLanguage: ctx.templateLanguage,
              templateVariables: parseTemplateVariables(ctx.templateVariables),
              graphApiVersion: deps.metaGraphApiVersion,
              appSecret: deps.metaAppSecret,
            },
            deps.fetchFn,
          );

          await db.finalizeJobExecution({
            scheduledMessageId: ctx.scheduledMessageId,
            workerId,
            outcome: 'ACCEPTED_BY_META',
            httpStatus: sendRes.httpStatus,
            metaMessageId: sendRes.metaMessageId,
            rawResponseSanitized: sendRes.rawResponseSanitized,
          });
          summary.sentCount++;
        } catch (sendError) {
          const metaErr = sendError instanceof MetaDispatchError ? sendError : null;
          const classification = classifyMetaSendFailure({
            httpStatus: metaErr?.statusCode ?? 502,
            errorCode: metaErr?.code ?? 'META_SEND_FAILED',
            errorMessage:
              sendError instanceof Error ? sendError.message : 'Meta WhatsApp dispatch failed.',
            retryCount: ctx.retryCount ?? 0,
            maxRetries: ctx.maxRetries ?? 3,
            nowMs: deps.nowFn ? deps.nowFn() : Date.now(),
          });

          await db.finalizeJobExecution({
            scheduledMessageId: ctx.scheduledMessageId,
            workerId,
            outcome: classification.attemptOutcome,
            httpStatus: classification.httpStatus,
            errorCode: classification.errorCode,
            errorMessage: classification.errorMessage,
            nextRetryAtIso:
              classification.kind === 'RETRY_SCHEDULED'
                ? classification.nextRetryAt.toISOString()
                : null,
          });

          if (classification.kind === 'RETRY_SCHEDULED') {
            summary.retryScheduledCount++;
          } else {
            summary.failedCount++;
          }
        }
      }

      return jsonResponse(200, summary as unknown as Record<string, unknown>);
    } catch {
      return jsonResponse(500, {
        ok: false,
        code: 'DISPATCH_EXECUTION_ERROR',
        message: 'Unexpected failure while processing scheduled WhatsApp messages.',
      });
    } finally {
      if (db) {
        try {
          await db.close();
        } catch {
          // Ignore close errors cleanly
        }
      }
    }
  };
}
