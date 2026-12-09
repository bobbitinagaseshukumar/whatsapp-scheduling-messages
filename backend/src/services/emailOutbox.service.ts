import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { env } from '../config/env';
import { queryDb, withTransaction } from '../database/pgPool';
import {
  defaultBrevoSender,
  type BrevoEmailCategory,
  type BrevoEmailSender,
  type TransactionalEmailDeliveryResult,
} from '../integrations/brevo/brevoClient';
import { logger } from '../utils/logger';

export interface OutboxEnqueueInput {
  userId?: string | null;
  recipientEmail: string;
  recipientName?: string | null;
  category: BrevoEmailCategory;
  subject: string;
  htmlContent: string;
  textContent: string;
  dedupeKey?: string | null;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  maxAttempts?: number;
}

export interface EmailOutboxJobRecord {
  id: string;
  userId: string | null;
  recipientEmail: string;
  recipientName: string | null;
  category: BrevoEmailCategory;
  subject: string;
  htmlContent: string;
  textContent: string;
  dedupeKey: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  status: 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: Date | null;
}

export interface EmailOutboxStore {
  enqueue(input: OutboxEnqueueInput): Promise<{ enqueued: boolean; job: EmailOutboxJobRecord }>;
  claimDueJobs(limit: number): Promise<EmailOutboxJobRecord[]>;
  markSent(params: {
    job: EmailOutboxJobRecord;
    providerMessageId: string | null;
    attempts: number;
  }): Promise<void>;
  markRetryOrFailed(params: {
    job: EmailOutboxJobRecord;
    attempts: number;
    errorMessage: string;
    terminal: boolean;
    nextAttemptAt: Date | null;
  }): Promise<void>;
}

interface OutboxRow {
  id: string;
  user_id: string | null;
  recipient_email: string;
  recipient_name: string | null;
  category: BrevoEmailCategory;
  subject: string;
  html_content: string;
  text_content: string;
  dedupe_key: string | null;
  related_entity_type: string | null;
  related_entity_id: string | null;
  status: 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';
  attempts: number;
  max_attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
}

function mapOutboxRow(row: OutboxRow): EmailOutboxJobRecord {
  return {
    id: row.id,
    userId: row.user_id,
    recipientEmail: row.recipient_email,
    recipientName: row.recipient_name,
    category: row.category,
    subject: row.subject,
    htmlContent: row.html_content,
    textContent: row.text_content,
    dedupeKey: row.dedupe_key,
    relatedEntityType: row.related_entity_type,
    relatedEntityId: row.related_entity_id,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    sentAt: row.sent_at,
  };
}

async function insertDeliveryLog(
  client: Pick<PoolClient, 'query'>,
  params: {
    job: EmailOutboxJobRecord;
    status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    providerMessageId?: string | null;
    errorMessage?: string | null;
    attemptCount: number;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO email_delivery_logs (
       user_id, recipient_email, category, provider_message_id, status, error_message,
       related_entity_type, related_entity_id, attempt_count, dedupe_key
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO UPDATE
       SET status = CASE
             WHEN email_delivery_logs.status = 'SENT' THEN 'SENT'
             ELSE EXCLUDED.status
           END,
           provider_message_id = COALESCE(EXCLUDED.provider_message_id, email_delivery_logs.provider_message_id),
           error_message = CASE
             WHEN EXCLUDED.status = 'SENT' THEN NULL
             ELSE EXCLUDED.error_message
           END,
           attempt_count = GREATEST(email_delivery_logs.attempt_count, EXCLUDED.attempt_count)`,
    [
      params.job.userId,
      params.job.recipientEmail,
      params.job.category,
      params.providerMessageId ?? null,
      params.status,
      params.errorMessage ?? null,
      params.job.relatedEntityType,
      params.job.relatedEntityId,
      params.attemptCount,
      params.job.dedupeKey,
    ],
  );
}

class PgEmailOutboxStore implements EmailOutboxStore {
  async enqueue(
    input: OutboxEnqueueInput,
  ): Promise<{ enqueued: boolean; job: EmailOutboxJobRecord }> {
    const id = crypto.randomUUID();
    const res = await queryDb<OutboxRow>(
      `INSERT INTO email_outbox_jobs (
         id, user_id, recipient_email, recipient_name, category, subject,
         html_content, text_content, dedupe_key, related_entity_type, related_entity_id,
         status, attempts, max_attempts, next_attempt_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING', 0, $12, NOW())
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        id,
        input.userId ?? null,
        input.recipientEmail,
        input.recipientName ?? null,
        input.category,
        input.subject,
        input.htmlContent,
        input.textContent,
        input.dedupeKey ?? null,
        input.relatedEntityType ?? null,
        input.relatedEntityId ?? null,
        Math.max(1, input.maxAttempts ?? 3),
      ],
    );

    if (res.rows[0]) {
      return { enqueued: true, job: mapOutboxRow(res.rows[0]) };
    }

    const existingRes = await queryDb<OutboxRow>(
      `SELECT * FROM email_outbox_jobs WHERE dedupe_key = $1 LIMIT 1`,
      [input.dedupeKey!],
    );
    return { enqueued: false, job: mapOutboxRow(existingRes.rows[0]!) };
  }

  async claimDueJobs(limit: number): Promise<EmailOutboxJobRecord[]> {
    return withTransaction(async (client) => {
      const res = await client.query<OutboxRow>(
        `WITH due AS (
           SELECT id
           FROM email_outbox_jobs
           WHERE status = 'PENDING' AND next_attempt_at <= NOW()
           ORDER BY next_attempt_at ASC, created_at ASC
           FOR UPDATE SKIP LOCKED
           LIMIT $1
         )
         UPDATE email_outbox_jobs j
         SET status = 'PROCESSING'
         FROM due
         WHERE j.id = due.id
         RETURNING j.*`,
        [Math.max(1, Math.min(25, limit))],
      );
      return res.rows.map(mapOutboxRow);
    });
  }

  async markSent(params: {
    job: EmailOutboxJobRecord;
    providerMessageId: string | null;
    attempts: number;
  }): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE email_outbox_jobs
         SET status = 'SENT',
             attempts = $2,
             provider_message_id = $3,
             last_error = NULL,
             sent_at = NOW()
         WHERE id = $1`,
        [params.job.id, params.attempts, params.providerMessageId],
      );
      await insertDeliveryLog(client, {
        job: params.job,
        status: 'SENT',
        providerMessageId: params.providerMessageId,
        attemptCount: params.attempts,
      });
    });
  }

  async markRetryOrFailed(params: {
    job: EmailOutboxJobRecord;
    attempts: number;
    errorMessage: string;
    terminal: boolean;
    nextAttemptAt: Date | null;
  }): Promise<void> {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE email_outbox_jobs
         SET status = $2,
             attempts = $3,
             last_error = $4,
             next_attempt_at = COALESCE($5, next_attempt_at)
         WHERE id = $1`,
        [
          params.job.id,
          params.terminal ? 'FAILED' : 'PENDING',
          params.attempts,
          params.errorMessage.slice(0, 500),
          params.nextAttemptAt,
        ],
      );
      await insertDeliveryLog(client, {
        job: params.job,
        status: 'FAILED',
        errorMessage: params.errorMessage.slice(0, 500),
        attemptCount: params.attempts,
      });
    });
  }
}

export const defaultEmailOutboxStore: EmailOutboxStore = new PgEmailOutboxStore();

export class EmailOutboxService {
  constructor(
    private readonly store: EmailOutboxStore = defaultEmailOutboxStore,
    private readonly emailSender: BrevoEmailSender = defaultBrevoSender,
  ) {}

  async enqueueAndDeliver(input: OutboxEnqueueInput): Promise<TransactionalEmailDeliveryResult> {
    if (!env.DATABASE_URL && this.store === defaultEmailOutboxStore) {
      return this.emailSender.sendEmail({
        toEmail: input.recipientEmail,
        toName: input.recipientName ?? undefined,
        subject: input.subject,
        htmlContent: input.htmlContent,
        textContent: input.textContent,
        category: input.category,
      });
    }

    const { enqueued, job } = await this.store.enqueue(input);
    if (!enqueued && job.status === 'SENT') {
      return {
        status: 'SENT',
        messageId: job.providerMessageId ?? undefined,
        attemptCount: job.attempts,
      };
    }

    return this.deliverClaimedJob(job);
  }

  async processPendingBatch(
    limit = 10,
  ): Promise<{ processed: number; sent: number; failed: number }> {
    const claimed = await this.store.claimDueJobs(limit);
    let sent = 0;
    let failed = 0;
    for (const job of claimed) {
      const outcome = await this.deliverClaimedJob(job);
      if (outcome.status === 'SENT') sent++;
      else failed++;
    }
    return { processed: claimed.length, sent, failed };
  }

  private async deliverClaimedJob(
    job: EmailOutboxJobRecord,
  ): Promise<TransactionalEmailDeliveryResult> {
    const nextAttempt = job.attempts + 1;
    try {
      const delivery = await this.emailSender.sendEmail({
        toEmail: job.recipientEmail,
        toName: job.recipientName ?? undefined,
        subject: job.subject,
        htmlContent: job.htmlContent,
        textContent: job.textContent,
        category: job.category,
      });

      if (delivery.status === 'SENT') {
        await this.store.markSent({
          job,
          providerMessageId: delivery.messageId ?? null,
          attempts: nextAttempt,
        });
        return { ...delivery, attemptCount: nextAttempt };
      }

      const terminal = nextAttempt >= job.maxAttempts || delivery.status === 'NOT_CONFIGURED';
      const backoffSec = Math.min(300, 15 * 2 ** (nextAttempt - 1));
      await this.store.markRetryOrFailed({
        job,
        attempts: nextAttempt,
        errorMessage: delivery.errorMessage ?? 'Email delivery failed',
        terminal,
        nextAttemptAt: terminal ? null : new Date(Date.now() + backoffSec * 1000),
      });
      return { ...delivery, attemptCount: nextAttempt };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unexpected email outbox delivery error';
      const terminal = nextAttempt >= job.maxAttempts;
      const backoffSec = Math.min(300, 15 * 2 ** (nextAttempt - 1));
      logger.warn('Email outbox delivery attempt failed; scheduling safe state update', {
        jobId: job.id,
        category: job.category,
        attempt: nextAttempt,
        terminal,
        error: msg,
      });
      await this.store.markRetryOrFailed({
        job,
        attempts: nextAttempt,
        errorMessage: msg,
        terminal,
        nextAttemptAt: terminal ? null : new Date(Date.now() + backoffSec * 1000),
      });
      return { status: 'FAILED', errorMessage: msg, attemptCount: nextAttempt };
    }
  }
}

export const defaultEmailOutboxService = new EmailOutboxService();
