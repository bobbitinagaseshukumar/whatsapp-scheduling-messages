import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { env, type EnvConfig } from '../config/env';
import {
  defaultMessagesService,
  type MessagesService,
  type MetaWebhookStatusInput,
} from '../services/messages.service';
import { ForbiddenError } from '../utils/appError';
import { getRequestMeta } from '../utils/cookies';
import type {
  CheckEligibilityQuery,
  ClaimDueJobsBody,
  CreateDraftBody,
  EditMessageBody,
  ListArchivedUserMessagesQuery,
  ListMessagesQuery,
  ScheduleMessageBody,
} from '../validators/messages.validator';

const metaWebhookBodySchema = z.object({
  object: z.string().optional(),
  entry: z
    .array(
      z.object({
        changes: z
          .array(
            z.object({
              value: z
                .object({
                  metadata: z
                    .object({
                      display_phone_number: z.string().optional(),
                      phone_number_id: z.string().min(1).optional(),
                    })
                    .passthrough()
                    .optional(),
                  messages: z
                    .array(
                      z
                        .object({
                          id: z.string().min(1),
                          from: z.string().min(4),
                          timestamp: z.union([z.string(), z.number()]).optional(),
                          type: z.string().min(1).default('text'),
                          text: z.object({ body: z.string().optional() }).optional(),
                          button: z
                            .object({
                              text: z.string().optional(),
                              payload: z.string().optional(),
                            })
                            .optional(),
                        })
                        .passthrough(),
                    )
                    .optional(),
                  statuses: z
                    .array(
                      z.object({
                        id: z.string().min(1),
                        status: z.enum(['sent', 'delivered', 'read', 'failed']),
                        timestamp: z.union([z.string(), z.number()]).optional(),
                        errors: z
                          .array(
                            z.object({
                              code: z.union([z.number(), z.string()]).optional(),
                              title: z.string().optional(),
                              message: z.string().optional(),
                            }),
                          )
                          .optional(),
                      }),
                    )
                    .optional(),
                })
                .optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

export function createMessagesController(
  messagesService: MessagesService = defaultMessagesService,
  config: EnvConfig = env,
) {
  return {
    listTemplates: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await messagesService.listTemplates(req.actor!.userId);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    syncTemplates: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await messagesService.syncTemplatesFromMeta(
          req.actor!.userId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    checkEligibility: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as CheckEligibilityQuery;
        const result = await messagesService.checkEligibility(req.actor!.userId, query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    createDraft: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const draft = await messagesService.createOrUpdateDraft(
          req.actor!.userId,
          req.body as CreateDraftBody,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: { draft } });
      } catch (error) {
        next(error);
      }
    },

    scheduleMessage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await messagesService.scheduleMessage(
          req.actor!.userId,
          req.body as ScheduleMessageBody,
          getRequestMeta(req),
        );
        res.status(201).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listMessages: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListMessagesQuery;
        const result = await messagesService.listMessages(req.actor!.userId, query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getMessageDetails: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const item = await messagesService.getMessageOrDraft(req.actor!.userId, req.params.id);
        res.status(200).json({ success: true, data: { item } });
      } catch (error) {
        next(error);
      }
    },

    editMessage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const item = await messagesService.editMessageOrDraft(
          req.actor!.userId,
          req.params.id,
          req.body as EditMessageBody,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { item } });
      } catch (error) {
        next(error);
      }
    },

    archiveDraft: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await messagesService.archiveDraft(
          req.actor!.userId,
          req.params.id,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    listArchivedMessages: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedUserMessagesQuery;
        const result = await messagesService.listArchivedMessages(req.actor!.userId, query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    restoreMessageOrDraft: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await messagesService.restoreMessageOrDraft(
          req.actor!.userId,
          req.params.id,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    cancelMessage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const message = await messagesService.cancelScheduledMessage(
          req.actor!.userId,
          req.params.id,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { message } });
      } catch (error) {
        next(error);
      }
    },

    retryMessage: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const message = await messagesService.retryFailedMessage(
          req.actor!.userId,
          req.params.id,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: { message } });
      } catch (error) {
        next(error);
      }
    },

    // Server-to-server n8n endpoints
    claimDueJobs: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = req.body as ClaimDueJobsBody;
        const jobs = await messagesService.claimDueJobsForWorker(body.workerId, body.limit);
        res.status(200).json({ success: true, data: { jobs } });
      } catch (error) {
        next(error);
      }
    },

    executeJob: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const workerId =
          typeof req.body?.workerId === 'string' && req.body.workerId.trim()
            ? req.body.workerId.trim()
            : 'n8n-scheduler';
        const outcome = await messagesService.executeScheduledJob(
          req.params.scheduledMessageId,
          workerId,
        );
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    releaseStaleLocks: async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await messagesService.releaseStaleWorkerLocks();
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    // Official Meta WhatsApp webhook endpoints
    verifyMetaWebhook: (req: Request, res: Response, next: NextFunction): void => {
      const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
      const token =
        typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
      const challenge =
        typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';

      const expectedToken = config.META_WEBHOOK_VERIFY_TOKEN;
      if (!expectedToken || mode !== 'subscribe' || !challenge) {
        next(new ForbiddenError('Webhook verification rejected.'));
        return;
      }

      const expectedBuf = Buffer.from(expectedToken, 'utf8');
      const actualBuf = Buffer.from(token, 'utf8');
      if (
        expectedBuf.length !== actualBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, actualBuf)
      ) {
        next(new ForbiddenError('Invalid Meta webhook verification token.'));
        return;
      }

      res.status(200).type('text/plain').send(challenge);
    },

    receiveMetaWebhook: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = metaWebhookBodySchema.safeParse(req.body);
        const statuses: MetaWebhookStatusInput[] = [];
        const inboundMessages: Array<{
          phoneNumberId: string;
          fromRaw: string;
          metaMessageId: string;
          messageType: string;
          messageBody: string | null;
          timestampEpochSec?: string | number;
        }> = [];

        if (parsed.success && parsed.data.entry) {
          for (const entry of parsed.data.entry) {
            for (const change of entry.changes ?? []) {
              const phoneNumberId = change.value?.metadata?.phone_number_id;

              for (const st of change.value?.statuses ?? []) {
                const firstErr = st.errors?.[0];
                statuses.push({
                  metaMessageId: st.id,
                  status: st.status,
                  timestampEpochSec: st.timestamp,
                  errorCode: firstErr?.code !== undefined ? String(firstErr.code) : null,
                  errorMessage: firstErr?.message || firstErr?.title || null,
                });
              }

              if (phoneNumberId) {
                for (const msg of change.value?.messages ?? []) {
                  const messageBody =
                    msg.text?.body ?? msg.button?.text ?? msg.button?.payload ?? null;
                  inboundMessages.push({
                    phoneNumberId,
                    fromRaw: msg.from,
                    metaMessageId: msg.id,
                    messageType: msg.type,
                    messageBody,
                    timestampEpochSec: msg.timestamp,
                  });
                }
              }
            }
          }
        }

        const outcome = messagesService.processMetaWebhookPayload
          ? await messagesService.processMetaWebhookPayload({ statuses, inboundMessages })
          : {
              ...(await messagesService.processMetaWebhookStatuses(statuses)),
              inboundRecordedCount: 0,
              optOutCount: 0,
            };
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },
  };
}
