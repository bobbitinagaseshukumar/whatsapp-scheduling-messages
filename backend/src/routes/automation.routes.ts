import { Router } from 'express';
import { type EnvConfig, env } from '../config/env';
import { createMessagesController } from '../controllers/messages.controller';
import { createN8nAutomationAuthMiddleware } from '../middleware/automationAuth';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultMessagesService, type MessagesService } from '../services/messages.service';
import {
  claimDueJobsBodySchema,
  scheduledMessageIdParamSchema,
} from '../validators/messages.validator';

export function createAutomationRouter(deps?: {
  messagesService?: MessagesService;
  envConfig?: EnvConfig;
}): Router {
  const router = Router();
  const messagesService = deps?.messagesService ?? defaultMessagesService;
  const controller = createMessagesController(messagesService, deps?.envConfig ?? env);
  const automationAuth = createN8nAutomationAuthMiddleware(deps?.envConfig ?? env);
  const automationLimiter = createApiRateLimiter(120);

  router.use(automationLimiter, automationAuth);

  router.post(
    '/messages/claim-due',
    validateRequest({ body: claimDueJobsBodySchema }),
    controller.claimDueJobs,
  );
  router.post(
    '/messages/:scheduledMessageId/execute',
    validateRequest({ params: scheduledMessageIdParamSchema }),
    controller.executeJob,
  );
  router.post('/messages/release-stale-locks', controller.releaseStaleLocks);

  return router;
}
