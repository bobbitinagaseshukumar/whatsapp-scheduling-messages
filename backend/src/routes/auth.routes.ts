import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller';
import { requireAuth } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import {
  firebaseSessionBodySchema,
  forgotPasswordBodySchema,
  loginBodySchema,
  registerBodySchema,
  resendVerificationBodySchema,
  resetPasswordBodySchema,
  verifyEmailBodySchema,
} from '../validators/auth.validator';

export function createAuthRouter(authService: AuthService = defaultAuthService): Router {
  const router = Router();
  const controller = createAuthController(authService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const strictAuthLimiter = createApiRateLimiter(20, 'auth');
  const strictOtpLimiter = createApiRateLimiter(20, 'otp');

  router.post(
    '/register',
    strictOtpLimiter,
    validateRequest({ body: registerBodySchema }),
    controller.register,
  );
  router.post(
    '/verify-email',
    strictOtpLimiter,
    validateRequest({ body: verifyEmailBodySchema }),
    controller.verifyEmail,
  );
  router.post(
    '/resend-verification',
    strictOtpLimiter,
    validateRequest({ body: resendVerificationBodySchema }),
    controller.resendVerification,
  );
  router.post(
    '/login',
    strictAuthLimiter,
    validateRequest({ body: loginBodySchema }),
    controller.login,
  );
  router.post(
    '/firebase/session',
    strictAuthLimiter,
    validateRequest({ body: firebaseSessionBodySchema }),
    controller.firebaseSession,
  );
  router.post(
    '/google',
    strictAuthLimiter,
    validateRequest({ body: firebaseSessionBodySchema }),
    controller.googleAuth,
  );
  router.post('/logout', csrfMiddleware, controller.logout);
  router.get('/me', requireAuth, controller.me);
  router.get('/account-status', controller.accountStatus);
  router.post(
    '/forgot-password',
    strictOtpLimiter,
    validateRequest({ body: forgotPasswordBodySchema }),
    controller.forgotPassword,
  );
  router.post(
    '/reset-password',
    strictOtpLimiter,
    validateRequest({ body: resetPasswordBodySchema }),
    controller.resetPassword,
  );

  return router;
}

export const authRouter = createAuthRouter();
