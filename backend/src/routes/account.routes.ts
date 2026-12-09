import { Router } from 'express';
import { createUserDashboardController } from '../controllers/userDashboard.controller';
import { requireApprovedAccount, requireAuth } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from '../services/userDashboard.service';
import {
  changeEmailBodySchema,
  changePasswordBodySchema,
  requestChangeEmailOtpBodySchema,
  requestChangePasswordOtpBodySchema,
  requestProfileChangeOtpBodySchema,
  sessionIdParamSchema,
  updateNotificationPreferencesBodySchema,
  updateProfileBodySchema,
  verifyProfileChangeOtpBodySchema,
} from '../validators/account.validator';

export function createAccountRouter(deps?: {
  userDashboardService?: UserDashboardService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const userDashboardService = deps?.userDashboardService ?? defaultUserDashboardService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createUserDashboardController(userDashboardService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const sensitiveAccountLimiter = createApiRateLimiter(20, 'otp');

  router.use(requireAuth, requireApprovedAccount);

  router.get('/profile', controller.getProfile);
  router.patch(
    '/profile',
    csrfMiddleware,
    validateRequest({ body: updateProfileBodySchema }),
    controller.updateProfile,
  );

  router.post(
    '/change-profile/request-otp',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: requestProfileChangeOtpBodySchema }),
    controller.requestProfileChangeOtp,
  );

  router.post(
    '/change-profile',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: verifyProfileChangeOtpBodySchema }),
    controller.verifyProfileChangeOtp,
  );

  router.post(
    '/change-password/request-otp',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: requestChangePasswordOtpBodySchema }),
    controller.requestChangePasswordOtp,
  );

  router.post(
    '/change-password',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: changePasswordBodySchema }),
    controller.changePassword,
  );

  router.post(
    '/change-email/request-otp',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: requestChangeEmailOtpBodySchema }),
    controller.requestChangeEmailOtp,
  );

  router.post(
    '/change-email',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ body: changeEmailBodySchema }),
    controller.changeEmail,
  );

  router.get('/sessions', controller.listSessions);
  router.delete(
    '/sessions/:sessionId',
    sensitiveAccountLimiter,
    csrfMiddleware,
    validateRequest({ params: sessionIdParamSchema }),
    controller.revokeSession,
  );

  router.get('/notification-preferences', controller.getNotificationPreferences);
  router.patch(
    '/notification-preferences',
    csrfMiddleware,
    validateRequest({ body: updateNotificationPreferencesBodySchema }),
    controller.updateNotificationPreferences,
  );

  return router;
}

export const accountRouter = createAccountRouter();
