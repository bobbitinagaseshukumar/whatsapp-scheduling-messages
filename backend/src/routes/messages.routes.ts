import { Router } from 'express';
import { createMessagesController } from '../controllers/messages.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { defaultMessagesService, type MessagesService } from '../services/messages.service';
import {
  checkEligibilityQuerySchema,
  createDraftBodySchema,
  editMessageBodySchema,
  listArchivedUserMessagesQuerySchema,
  listMessagesQuerySchema,
  messageIdParamSchema,
  scheduleMessageBodySchema,
} from '../validators/messages.validator';

export function createMessagesRouter(deps?: {
  messagesService?: MessagesService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const messagesService = deps?.messagesService ?? defaultMessagesService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createMessagesController(messagesService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const mutationLimiter = createApiRateLimiter(45);

  router.use(requireAuth, requireApprovedAccount);

  // Static subpaths MUST precede /:id routes
  router.get('/templates', controller.listTemplates);
  router.post('/templates/sync', mutationLimiter, csrfMiddleware, controller.syncTemplates);

  router.get(
    '/eligibility',
    validateRequest({ query: checkEligibilityQuerySchema }),
    controller.checkEligibility,
  );

  router.post(
    '/schedule',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ body: scheduleMessageBodySchema }),
    controller.scheduleMessage,
  );

  router.get(
    '/archived',
    validateRequest({ query: listArchivedUserMessagesQuerySchema }),
    controller.listArchivedMessages,
  );
  router.get('/', validateRequest({ query: listMessagesQuerySchema }), controller.listMessages);
  router.post(
    '/',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ body: createDraftBodySchema }),
    controller.createDraft,
  );

  router.get(
    '/:id',
    validateRequest({ params: messageIdParamSchema }),
    controller.getMessageDetails,
  );
  router.patch(
    '/:id',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: messageIdParamSchema, body: editMessageBodySchema }),
    controller.editMessage,
  );
  router.post(
    '/:id/archive',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: messageIdParamSchema }),
    controller.archiveDraft,
  );
  router.post(
    '/:id/restore',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: messageIdParamSchema }),
    controller.restoreMessageOrDraft,
  );
  router.post(
    '/:id/cancel',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: messageIdParamSchema }),
    controller.cancelMessage,
  );
  router.post(
    '/:id/retry',
    mutationLimiter,
    csrfMiddleware,
    validateRequest({ params: messageIdParamSchema }),
    controller.retryMessage,
  );

  return router;
}

export const messagesRouter = createMessagesRouter();
