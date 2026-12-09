import { Router } from 'express';
import { z } from 'zod';
import { createUserDashboardController } from '../controllers/userDashboard.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from '../services/userDashboard.service';
import { userActivityQuerySchema } from '../validators/account.validator';

const notificationsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

const markNotificationReadBodySchema = z
  .object({
    notificationId: z.string().uuid().optional(),
    markAll: z.boolean().optional(),
  })
  .strict();

export function createDashboardRouter(deps?: {
  userDashboardService?: UserDashboardService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const userDashboardService = deps?.userDashboardService ?? defaultUserDashboardService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createUserDashboardController(userDashboardService);
  const csrfMiddleware = createCsrfMiddleware(authService);

  // Preserve baseline access-check endpoint for integration tests & session verification
  router.get('/access-check', requireAuth, requireApprovedAccount, (req, res) => {
    res.status(200).json({
      success: true,
      data: {
        authorized: true,
        userId: req.actor?.userId,
        accountStatus: req.actor?.accountStatus,
      },
    });
  });

  router.use(requireAuth, requireApprovedAccount);

  router.get('/overview', controller.getOverview);
  router.get(
    '/activity',
    validateRequest({ query: userActivityQuerySchema }),
    controller.getActivity,
  );
  router.get(
    '/notifications',
    validateRequest({ query: notificationsQuerySchema }),
    controller.listNotifications,
  );
  router.post(
    '/notifications/read',
    csrfMiddleware,
    validateRequest({ body: markNotificationReadBodySchema }),
    controller.markNotificationsRead,
  );

  return router;
}

export const dashboardRouter = createDashboardRouter();
