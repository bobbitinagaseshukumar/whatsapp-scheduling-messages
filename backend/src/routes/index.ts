import { Router } from 'express';
import { type EnvConfig } from '../config/env';
import { type AdminService, defaultAdminService } from '../services/admin.service';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { defaultContactsService, type ContactsService } from '../services/contacts.service';
import { defaultMessagesService, type MessagesService } from '../services/messages.service';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from '../services/userDashboard.service';
import { defaultWhatsAppService, type WhatsAppService } from '../services/whatsapp.service';
import type { UserDashboardRepository } from '../repositories/userDashboard.repository';
import { createAccountRouter } from './account.routes';
import { createAdminRouter } from './admin.routes';
import { createAuthRouter } from './auth.routes';
import { createAutomationRouter } from './automation.routes';
import { createContactsRouter } from './contacts.routes';
import { createDashboardRouter } from './dashboard.routes';
import { healthRouter } from './health.routes';
import { createMessagesRouter } from './messages.routes';
import { createWebhooksRouter } from './webhooks.routes';
import { createWhatsAppRouter } from './whatsapp.routes';

export function createApiRouter(deps?: {
  authService?: AuthService;
  adminService?: AdminService;
  userDashboardService?: UserDashboardService;
  userDashboardRepository?: Pick<UserDashboardRepository, 'recordBrevoWebhookEvents'>;
  whatsappService?: WhatsAppService;
  contactsService?: ContactsService;
  messagesService?: MessagesService;
  envConfig?: EnvConfig;
}): Router {
  const router = Router();
  const authService = deps?.authService ?? defaultAuthService;
  const adminService = deps?.adminService ?? defaultAdminService;
  const userDashboardService = deps?.userDashboardService ?? defaultUserDashboardService;
  const whatsappService = deps?.whatsappService ?? defaultWhatsAppService;
  const contactsService = deps?.contactsService ?? defaultContactsService;
  const messagesService = deps?.messagesService ?? defaultMessagesService;

  router.use('/health', healthRouter);
  router.use('/auth', createAuthRouter(authService));
  router.use('/admin', createAdminRouter({ adminService, authService }));
  router.use('/dashboard', createDashboardRouter({ userDashboardService, authService }));
  router.use('/account', createAccountRouter({ userDashboardService, authService }));
  router.use('/whatsapp', createWhatsAppRouter({ whatsappService, authService }));
  router.use('/contacts', createContactsRouter({ contactsService, authService }));
  router.use('/messages', createMessagesRouter({ messagesService, authService }));
  router.use(
    '/automation',
    createAutomationRouter({ messagesService, envConfig: deps?.envConfig }),
  );
  router.use(
    '/webhooks',
    createWebhooksRouter({
      messagesService,
      envConfig: deps?.envConfig,
      userDashboardRepository: deps?.userDashboardRepository,
    }),
  );

  // Feature routers to be registered in subsequent prompts:
  // - /notifications, /settings, /support (Prompt 10)

  return router;
}

export const apiRouter = createApiRouter();
