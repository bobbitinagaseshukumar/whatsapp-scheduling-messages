import { Router } from 'express';
import { createWhatsAppController } from '../controllers/whatsapp.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { defaultWhatsAppService, type WhatsAppService } from '../services/whatsapp.service';
import {
  completeWhatsAppConnectionBodySchema,
  connectionIdParamSchema,
} from '../validators/whatsapp.validator';

export function createWhatsAppRouter(deps?: {
  whatsappService?: WhatsAppService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const whatsappService = deps?.whatsappService ?? defaultWhatsAppService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createWhatsAppController(whatsappService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const sensitiveWhatsAppLimiter = createApiRateLimiter(15);

  router.use(requireAuth, requireApprovedAccount);

  router.get('/connection', controller.getConnectionState);

  router.post(
    '/connections/initiate',
    sensitiveWhatsAppLimiter,
    csrfMiddleware,
    controller.initiateConnection,
  );

  router.post(
    '/connections/complete',
    sensitiveWhatsAppLimiter,
    csrfMiddleware,
    validateRequest({ body: completeWhatsAppConnectionBodySchema }),
    controller.completeConnection,
  );

  router.post(
    '/connections/:connectionId/refresh',
    sensitiveWhatsAppLimiter,
    csrfMiddleware,
    validateRequest({ params: connectionIdParamSchema }),
    controller.refreshConnectionStatus,
  );

  router.delete(
    '/connections/:connectionId',
    sensitiveWhatsAppLimiter,
    csrfMiddleware,
    validateRequest({ params: connectionIdParamSchema }),
    controller.disconnectConnection,
  );

  return router;
}

export const whatsappRouter = createWhatsAppRouter();
