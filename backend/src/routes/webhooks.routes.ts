import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { type EnvConfig, env } from '../config/env';
import { createMessagesController } from '../controllers/messages.controller';
import {
  createBrevoWebhookAuthMiddleware,
  createMetaWebhookSignatureMiddleware,
} from '../middleware/automationAuth';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import {
  defaultUserDashboardRepository,
  type UserDashboardRepository,
} from '../repositories/userDashboard.repository';
import { defaultMessagesService, type MessagesService } from '../services/messages.service';
import { BadRequestError, UnauthorizedError } from '../utils/appError';
import { logger } from '../utils/logger';

const MAX_BREVO_FUTURE_SKEW_SECONDS = 600;
const MAX_BREVO_PAST_WINDOW_SECONDS = 7 * 24 * 60 * 60;

const brevoWebhookEventSchema = z
  .object({
    id: z.union([z.string().min(1).max(160), z.number().int()]).optional(),
    event: z.string().trim().min(1).max(60),
    'message-id': z.string().trim().min(1).max(200).optional(),
    messageId: z.string().trim().min(1).max(200).optional(),
    ts_epoch: z.coerce.number().optional(),
    ts_event: z.coerce.number().optional(),
    ts: z.coerce.number().optional(),
  })
  .refine((ev) => Boolean((ev['message-id'] ?? ev.messageId ?? '').trim()), {
    message: 'Brevo webhook event must include message-id or messageId',
  });

const brevoWebhookPayloadSchema = z.union([
  brevoWebhookEventSchema,
  z.array(brevoWebhookEventSchema).min(1).max(200),
]);

export function createWebhooksRouter(deps?: {
  messagesService?: MessagesService;
  envConfig?: EnvConfig;
  userDashboardRepository?: Pick<UserDashboardRepository, 'recordBrevoWebhookEvents'>;
}): Router {
  const router = Router();
  const messagesService = deps?.messagesService ?? defaultMessagesService;
  const envConfig = deps?.envConfig ?? env;
  const userDashboardRepo = deps?.userDashboardRepository ?? defaultUserDashboardRepository;
  const controller = createMessagesController(messagesService, envConfig);
  const verifyMetaSignature = createMetaWebhookSignatureMiddleware(envConfig);
  const verifyBrevoWebhook = createBrevoWebhookAuthMiddleware(envConfig);
  const webhookLimiter = createApiRateLimiter(120, 'webhook');

  router.get('/meta', webhookLimiter, controller.verifyMetaWebhook);
  router.post('/meta', webhookLimiter, verifyMetaSignature, controller.receiveMetaWebhook);

  router.post('/brevo', webhookLimiter, verifyBrevoWebhook, async (req, res, next) => {
    try {
      const parsed = brevoWebhookPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        logger.warn('Rejected malformed Brevo webhook payload', {
          requestId: req.requestId,
          issueCount: parsed.error.issues.length,
        });
        next(
          new BadRequestError(
            'Malformed Brevo webhook payload.',
            parsed.error.issues.map((issue) => ({
              field: issue.path.join('.'),
              message: issue.message,
            })),
          ),
        );
        return;
      }

      const rawList = Array.isArray(parsed.data) ? parsed.data : [parsed.data];
      const nowSec = Math.floor(Date.now() / 1000);
      const normalized: Array<{
        providerMessageId: string;
        eventStatus: string;
        occurredAt: Date;
        eventKey: string;
      }> = [];

      for (const ev of rawList) {
        const messageId = (ev['message-id'] ?? ev.messageId ?? '').trim();
        const eventStatus = ev.event.trim().toLowerCase();
        const rawEpoch = ev.ts_epoch ?? ev.ts_event ?? ev.ts;
        let epochSec: number | null = null;
        if (typeof rawEpoch === 'number' && Number.isFinite(rawEpoch) && rawEpoch > 0) {
          epochSec = rawEpoch > 1e12 ? Math.floor(rawEpoch / 1000) : Math.floor(rawEpoch);
          if (
            epochSec > nowSec + MAX_BREVO_FUTURE_SKEW_SECONDS ||
            nowSec - epochSec > MAX_BREVO_PAST_WINDOW_SECONDS
          ) {
            logger.warn('Rejected stale or out-of-window Brevo webhook event', {
              requestId: req.requestId,
              providerMessageId: messageId,
              eventStatus,
            });
            next(new UnauthorizedError('Expired or out-of-window Brevo webhook timestamp.'));
            return;
          }
        }

        const occurredAt = epochSec !== null ? new Date(epochSec * 1000) : new Date();
        const replayDiscriminator =
          ev.id !== undefined ? `id:${String(ev.id)}` : `ts:${epochSec ?? 'none'}`;
        const eventKey = crypto
          .createHash('sha256')
          .update(`${messageId}|${eventStatus}|${replayDiscriminator}`)
          .digest('hex');

        normalized.push({
          providerMessageId: messageId,
          eventStatus,
          occurredAt,
          eventKey,
        });
      }

      const updatedCount = (await userDashboardRepo.recordBrevoWebhookEvents?.(normalized)) ?? 0;
      logger.info('Processed authenticated Brevo webhook batch', {
        requestId: req.requestId,
        receivedCount: normalized.length,
        updatedCount,
      });

      res.status(200).json({ success: true, data: { updatedCount } });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
