import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { BrevoEmailSender } from '../src/integrations/brevo/brevoClient';
import {
  EmailOutboxService,
  type EmailOutboxJobRecord,
  type EmailOutboxStore,
} from '../src/services/emailOutbox.service';

describe('Email Outbox Queue, Deduplication & Retry Recovery (Phase F)', () => {
  it('enqueues once per dedupeKey, retries transient Brevo failures with backoff, and succeeds cleanly', async () => {
    const jobs = new Map<string, EmailOutboxJobRecord>();
    const byDedupeKey = new Map<string, string>();
    const deliveredLogs: Array<{ id: string; status: string; attempts: number }> = [];

    const store: EmailOutboxStore = {
      enqueue: async (input) => {
        if (input.dedupeKey && byDedupeKey.has(input.dedupeKey)) {
          const existing = jobs.get(byDedupeKey.get(input.dedupeKey)!)!;
          return { enqueued: false, job: { ...existing } };
        }
        const job: EmailOutboxJobRecord = {
          id: crypto.randomUUID(),
          userId: input.userId ?? null,
          recipientEmail: input.recipientEmail,
          recipientName: input.recipientName ?? null,
          category: input.category,
          subject: input.subject,
          htmlContent: input.htmlContent,
          textContent: input.textContent,
          dedupeKey: input.dedupeKey ?? null,
          relatedEntityType: input.relatedEntityType ?? null,
          relatedEntityId: input.relatedEntityId ?? null,
          status: 'PENDING',
          attempts: 0,
          maxAttempts: input.maxAttempts ?? 3,
          nextAttemptAt: new Date(),
          lastError: null,
          providerMessageId: null,
          sentAt: null,
        };
        jobs.set(job.id, job);
        if (input.dedupeKey) byDedupeKey.set(input.dedupeKey, job.id);
        return { enqueued: true, job: { ...job } };
      },
      claimDueJobs: async (limit) => {
        const now = Date.now();
        return Array.from(jobs.values())
          .filter((j) => j.status === 'PENDING' && j.nextAttemptAt.getTime() <= now)
          .slice(0, limit)
          .map((j) => {
            j.status = 'PROCESSING';
            return { ...j };
          });
      },
      markSent: async ({ job, providerMessageId, attempts }) => {
        const stored = jobs.get(job.id)!;
        stored.status = 'SENT';
        stored.attempts = attempts;
        stored.providerMessageId = providerMessageId;
        stored.sentAt = new Date();
        deliveredLogs.push({ id: job.id, status: 'SENT', attempts });
      },
      markRetryOrFailed: async ({ job, attempts, errorMessage, terminal, nextAttemptAt }) => {
        const stored = jobs.get(job.id)!;
        stored.status = terminal ? 'FAILED' : 'PENDING';
        stored.attempts = attempts;
        stored.lastError = errorMessage;
        if (nextAttemptAt) stored.nextAttemptAt = nextAttemptAt;
      },
    };

    const sendEmail = vi
      .fn<BrevoEmailSender['sendEmail']>()
      .mockResolvedValueOnce({ status: 'FAILED', errorMessage: 'Brevo 503 temporary outage' })
      .mockResolvedValueOnce({ status: 'SENT', messageId: '<outbox-ok@brevo>' });

    const outbox = new EmailOutboxService(store, { sendEmail });

    // First attempt hits transient failure -> schedules retry instead of losing notification
    const first = await outbox.enqueueAndDeliver({
      userId: 'user-1',
      recipientEmail: 'alice@example.com',
      recipientName: 'Alice',
      category: 'ACCOUNT_APPROVED',
      subject: 'Approved',
      htmlContent: '<p>Approved</p>',
      textContent: 'Approved',
      dedupeKey: 'approval:100',
    });
    expect(first.status).toBe('FAILED');
    const queuedJob = Array.from(jobs.values())[0]!;
    expect(queuedJob.status).toBe('PENDING');
    expect(queuedJob.attempts).toBe(1);

    // Simulate backoff window elapsing -> batch processor retries and succeeds
    queuedJob.nextAttemptAt = new Date(Date.now() - 1000);
    const batchResult = await outbox.processPendingBatch(10);
    expect(batchResult).toEqual({ processed: 1, sent: 1, failed: 0 });
    expect(queuedJob.status).toBe('SENT');
    expect(queuedJob.providerMessageId).toBe('<outbox-ok@brevo>');
    expect(deliveredLogs).toHaveLength(1);

    // Duplicate enqueue with same dedupeKey never re-sends email
    const dup = await outbox.enqueueAndDeliver({
      userId: 'user-1',
      recipientEmail: 'alice@example.com',
      category: 'ACCOUNT_APPROVED',
      subject: 'Approved',
      htmlContent: '<p>Approved</p>',
      textContent: 'Approved',
      dedupeKey: 'approval:100',
    });
    expect(dup.status).toBe('SENT');
    expect(dup.messageId).toBe('<outbox-ok@brevo>');
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
});
