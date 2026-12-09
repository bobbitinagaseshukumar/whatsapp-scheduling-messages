// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

/**
 * Shared pure-TypeScript WhatsApp compliance, 24h customer service window,
 * precheck validation, and Meta retry/backoff classification engine.
 *
 * Compatible with BOTH Node.js (Express backend) and Deno (Supabase Edge Functions)
 * with zero Node-only runtime dependencies.
 */

import { normalizePhoneToE164 } from './phoneValidation.ts';

export const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export type SharedMessageType = 'TEMPLATE' | 'SESSION_TEXT';

export type SharedPrecheckFailureCode =
  | 'ACCOUNT_NOT_APPROVED'
  | 'CONNECTION_INACTIVE'
  | 'CONTACT_INACTIVE'
  | 'MESSAGE_ARCHIVED'
  | 'INVALID_PHONE_NUMBER'
  | 'CONSENT_REVOKED'
  | 'CONSENT_REQUIRED'
  | 'TEMPLATE_NOT_APPROVED'
  | 'META_24H_WINDOW_EXPIRED'
  | 'CREDENTIALS_DECRYPT_FAILED';

export interface DispatchPrecheckInput {
  messageId: string;
  status: string;
  metaMessageId: string | null;
  retryCount: number;
  maxRetries: number;
  messageType: SharedMessageType;
  recipientPhoneE164: string;
  messageArchivedAt?: Date | string | null;
  userAccountStatus: string;
  userDeletedAt: Date | string | null;
  connectionStatus: string;
  connectionDisconnectedAt: Date | string | null;
  encryptedAccessToken: string | null;
  tokenIv: string | null;
  tokenAuthTag: string | null;
  keyVersion: string | null;
  contactExists: boolean;
  contactIsActive: boolean | null;
  contactArchivedAt?: Date | string | null;
  contactValidationStatus: string | null;
  contactConsentStatus: string | null;
  contactLastInboundAt: Date | string | null;
  templateStatus: string | null;
}

export type DispatchPrecheckOutcome =
  | { kind: 'ALREADY_HANDLED' }
  | { kind: 'BLOCKED_PRECHECK'; code: SharedPrecheckFailureCode; reason: string }
  | { kind: 'READY' };

export function parseOptionalTimestampMs(value: Date | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isWithin24hCustomerServiceWindow(
  lastInboundAt: Date | string | null | undefined,
  nowMs = Date.now(),
): boolean {
  const inboundMs = parseOptionalTimestampMs(lastInboundAt);
  if (inboundMs === null) return false;
  return nowMs - inboundMs >= 0 && nowMs - inboundMs <= TWENTY_FOUR_HOURS_MS;
}

/**
 * Evaluates idempotency and every mandatory compliance precondition right before
 * calling Official Meta WhatsApp Cloud API.
 */
export function evaluateDispatchPrechecks(
  ctx: DispatchPrecheckInput,
  nowMs = Date.now(),
): DispatchPrecheckOutcome {
  if (ctx.metaMessageId || ['SENT', 'DELIVERED', 'READ', 'CANCELLED'].includes(ctx.status)) {
    return { kind: 'ALREADY_HANDLED' };
  }

  if (ctx.status === 'FAILED' && ctx.retryCount >= ctx.maxRetries) {
    return { kind: 'ALREADY_HANDLED' };
  }

  if (parseOptionalTimestampMs(ctx.messageArchivedAt) !== null) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'MESSAGE_ARCHIVED',
      reason: 'Scheduled message was archived before dispatch.',
    };
  }

  if (ctx.userAccountStatus !== 'APPROVED' || ctx.userDeletedAt !== null) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'ACCOUNT_NOT_APPROVED',
      reason: 'Sender workspace account is archived, suspended, or not approved.',
    };
  }

  if (
    ctx.connectionStatus !== 'CONNECTED' ||
    ctx.connectionDisconnectedAt !== null ||
    !ctx.encryptedAccessToken ||
    !ctx.tokenIv ||
    !ctx.tokenAuthTag ||
    !ctx.keyVersion
  ) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'CONNECTION_INACTIVE',
      reason: 'WhatsApp Business connection or encrypted credentials are no longer active.',
    };
  }

  if (
    !ctx.contactExists ||
    parseOptionalTimestampMs(ctx.contactArchivedAt) !== null ||
    !ctx.contactIsActive
  ) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'CONTACT_INACTIVE',
      reason:
        parseOptionalTimestampMs(ctx.contactArchivedAt) !== null
          ? 'Recipient contact is archived and cannot receive scheduled messages.'
          : 'Recipient contact was archived or deactivated.',
    };
  }

  if (
    ctx.contactValidationStatus !== 'VALID' ||
    !normalizePhoneToE164(ctx.recipientPhoneE164).valid
  ) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'INVALID_PHONE_NUMBER',
      reason: 'Recipient phone number is invalid.',
    };
  }

  if (ctx.contactConsentStatus === 'OPTED_OUT') {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'CONSENT_REVOKED',
      reason: 'Recipient opted out before message dispatch.',
    };
  }

  if (ctx.contactConsentStatus !== 'OPTED_IN') {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'CONSENT_REQUIRED',
      reason: 'Recipient does not have valid recorded WhatsApp opt-in consent.',
    };
  }

  if (ctx.messageType === 'TEMPLATE' && ctx.templateStatus !== 'APPROVED') {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'TEMPLATE_NOT_APPROVED',
      reason: 'Referenced Meta WhatsApp template is no longer in APPROVED state.',
    };
  }

  if (
    ctx.messageType === 'SESSION_TEXT' &&
    !isWithin24hCustomerServiceWindow(ctx.contactLastInboundAt, nowMs)
  ) {
    return {
      kind: 'BLOCKED_PRECHECK',
      code: 'META_24H_WINDOW_EXPIRED',
      reason: '24-hour Meta customer service window expired before scheduled dispatch.',
    };
  }

  return { kind: 'READY' };
}

export interface FailureClassificationInput {
  httpStatus: number;
  errorCode: string;
  errorMessage: string;
  retryCount: number;
  maxRetries: number;
  nowMs?: number;
}

export type FailureClassificationOutcome =
  | {
      kind: 'RETRY_SCHEDULED';
      attemptOutcome: 'FAILED_RETRYABLE';
      nextRetryCount: number;
      nextRetryAt: Date;
      httpStatus: number;
      errorCode: string;
      errorMessage: string;
    }
  | {
      kind: 'FAILED_PERMANENT';
      attemptOutcome: 'FAILED_PERMANENT';
      httpStatus: number;
      errorCode: string;
      errorMessage: string;
    };

export function isRetryableMetaFailure(httpStatus: number, errorCode: string): boolean {
  return (
    httpStatus === 429 ||
    httpStatus >= 500 ||
    errorCode.startsWith('META_RATE_LIMIT') ||
    errorCode === 'META_API_TIMEOUT' ||
    errorCode === 'META_API_UNREACHABLE'
  );
}

export function classifyMetaSendFailure(
  input: FailureClassificationInput,
): FailureClassificationOutcome {
  const retryable = isRetryableMetaFailure(input.httpStatus, input.errorCode);
  if (retryable && input.retryCount + 1 < input.maxRetries) {
    const nextRetryCount = input.retryCount + 1;
    const backoffMs = Math.pow(2, nextRetryCount) * 60_000;
    const baseMs = input.nowMs ?? Date.now();
    return {
      kind: 'RETRY_SCHEDULED',
      attemptOutcome: 'FAILED_RETRYABLE',
      nextRetryCount,
      nextRetryAt: new Date(baseMs + backoffMs),
      httpStatus: input.httpStatus,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
    };
  }

  return {
    kind: 'FAILED_PERMANENT',
    attemptOutcome: 'FAILED_PERMANENT',
    httpStatus: input.httpStatus,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
  };
}
