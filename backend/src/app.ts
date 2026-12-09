import express, { type Express } from 'express';
import { env, type EnvConfig } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { notFoundHandler } from './middleware/notFoundHandler';
import { requestContextMiddleware } from './middleware/requestContext';
import { applySecurityMiddleware, createApiRateLimiter } from './middleware/securityMiddleware';
import { createSessionMiddleware } from './middleware/sessionMiddleware';
import { createApiRouter } from './routes';
import { defaultAdminService, type AdminService } from './services/admin.service';
import { defaultAuthService, type AuthService } from './services/auth.service';
import { defaultContactsService, type ContactsService } from './services/contacts.service';
import { defaultMessagesService, type MessagesService } from './services/messages.service';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from './services/userDashboard.service';
import type { UserDashboardRepository } from './repositories/userDashboard.repository';
import { defaultWhatsAppService, type WhatsAppService } from './services/whatsapp.service';

export function createApp(deps?: {
  authService?: AuthService;
  adminService?: AdminService;
  userDashboardService?: UserDashboardService;
  userDashboardRepository?: Pick<UserDashboardRepository, 'recordBrevoWebhookEvents'>;
  whatsappService?: WhatsAppService;
  contactsService?: ContactsService;
  messagesService?: MessagesService;
  envConfig?: EnvConfig;
}): Express {
  const app = express();
  const authService = deps?.authService ?? defaultAuthService;
  const adminService = deps?.adminService ?? defaultAdminService;
  const userDashboardService = deps?.userDashboardService ?? defaultUserDashboardService;
  const whatsappService = deps?.whatsappService ?? defaultWhatsAppService;
  const contactsService = deps?.contactsService ?? defaultContactsService;
  const messagesService = deps?.messagesService ?? defaultMessagesService;

  applySecurityMiddleware(app);
  app.use(requestContextMiddleware);
  app.use(
    express.json({
      limit: '3mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.use(createSessionMiddleware(authService));
  app.use(
    env.API_PREFIX,
    createApiRateLimiter(env.RATE_LIMIT_MAX_REQUESTS, 'public_api', {
      skipPaths: ['/health', '/health/ready'],
    }),
  );
  app.use(
    env.API_PREFIX,
    createApiRouter({
      authService,
      adminService,
      userDashboardService,
      userDashboardRepository: deps?.userDashboardRepository,
      whatsappService,
      contactsService,
      messagesService,
      envConfig: deps?.envConfig,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
