import { Router } from 'express';
import { type EnvConfig, env } from '../config/env';
import { createMessagesController } from '../controllers/messages.controller';
import { createMetaWebhookSignatureMiddleware } from '../middleware/automationAuth';
import { defaultMessagesService, type MessagesService } from '../services/messages.service';

export function createWebhooksRouter(deps?: {
  messagesService?: MessagesService;
  envConfig?: EnvConfig;
}): Router {
  const router = Router();
  const messagesService = deps?.messagesService ?? defaultMessagesService;
  const envConfig = deps?.envConfig ?? env;
  const controller = createMessagesController(messagesService, envConfig);
  const verifyMetaSignature = createMetaWebhookSignatureMiddleware(envConfig);

  router.get('/meta', controller.verifyMetaWebhook);
  router.post('/meta', verifyMetaSignature, controller.receiveMetaWebhook);

  return router;
}
