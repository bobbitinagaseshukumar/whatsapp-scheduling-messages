import { Router } from 'express';
import { createUserDashboardController } from '../controllers/userDashboard.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from '../services/userDashboard.service';
import { userActivityQuerySchema } from '../validators/account.validator';

export function createDashboardRouter(deps?: {
  userDashboardService?: UserDashboardService;
}): Router {
  const router = Router();
  const userDashboardService = deps?.userDashboardService ?? defaultUserDashboardService;
  const controller = createUserDashboardController(userDashboardService);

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

  return router;
}

export const dashboardRouter = createDashboardRouter();
