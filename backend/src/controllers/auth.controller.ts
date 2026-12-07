import type { NextFunction, Request, Response } from 'express';
import {
  AUTH_CONTEXT_COOKIE_NAME,
  extractBearerToken,
  SESSION_COOKIE_NAME,
} from '../middleware/sessionMiddleware';
import {
  AuthAccountStateError,
  defaultAuthService,
  type AuthService,
} from '../services/auth.service';
import type { ApiSuccessResponse } from '../types/api';
import { UnauthorizedError } from '../utils/appError';
import { getBaseCookieOptions, getRequestMeta } from '../utils/cookies';
import type {
  FirebaseSessionInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from '../validators/auth.validator';

/**
 * Computes the deterministic session CSRF token expected by verifySessionCsrf().
 * Note: In AuthService.login(), we stored hashCsrfToken(csrfToken), OR to align /login
 * and /me seamlessly, let's make AuthService.login use derivedCsrf = hashCsrfToken(`${session.id}:${tokenHash}`)
 * OR store the hash of `derivedCsrf`! Let's check AuthService!
 */
export function createAuthController(authService: AuthService = defaultAuthService) {
  return {
    register: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as RegisterInput;
        const outcome = await authService.register(
          {
            ...input,
            firebaseIdToken: input.firebaseIdToken ?? extractBearerToken(req) ?? undefined,
          },
          getRequestMeta(req),
        );

        res.cookie(AUTH_CONTEXT_COOKIE_NAME, outcome.statusContextToken, {
          ...getBaseCookieOptions(),
          maxAge: 3600_000,
        });

        res.status(201).json({
          success: true,
          data: {
            userId: outcome.userId,
            emailMasked: outcome.emailMasked,
            accountStatus: outcome.accountStatus,
            emailSent: outcome.emailSent,
            emailDeliveryStatus: outcome.emailDeliveryStatus,
            message: outcome.message,
          },
        } satisfies ApiSuccessResponse<unknown>);
      } catch (error) {
        next(error);
      }
    },

    verifyEmail: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as VerifyEmailInput;
        const outcome = await authService.verifyEmail(input, getRequestMeta(req));

        res.cookie(AUTH_CONTEXT_COOKIE_NAME, outcome.statusContextToken, {
          ...getBaseCookieOptions(),
          maxAge: 3600_000,
        });

        res.status(200).json({
          success: true,
          data: {
            accountStatus: outcome.accountStatus,
            emailVerified: outcome.emailVerified,
            emailMasked: outcome.emailMasked,
            emailNotificationSent: outcome.emailNotificationSent,
            message: outcome.message,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    resendVerification: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as ResendVerificationInput;
        const outcome = await authService.resendVerification(input);

        res.status(200).json({
          success: true,
          data: outcome,
        });
      } catch (error) {
        next(error);
      }
    },

    login: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as LoginInput;
        const outcome = await authService.login(
          {
            ...input,
            firebaseIdToken: input.firebaseIdToken ?? extractBearerToken(req) ?? undefined,
          },
          getRequestMeta(req),
        );

        const maxAge = Math.max(0, outcome.sessionExpiresAt.getTime() - Date.now());
        res.cookie(SESSION_COOKIE_NAME, outcome.sessionToken, {
          ...getBaseCookieOptions(),
          maxAge,
        });
        res.clearCookie(AUTH_CONTEXT_COOKIE_NAME, getBaseCookieOptions());

        res.status(200).json({
          success: true,
          data: {
            authenticated: true,
            user: outcome.user,
            csrfToken: outcome.csrfToken,
            ...(outcome.migratedToFirebase ? { migratedToFirebase: true } : {}),
          },
        });
      } catch (error) {
        if (error instanceof AuthAccountStateError && error.statusContextToken) {
          res.cookie(AUTH_CONTEXT_COOKIE_NAME, error.statusContextToken, {
            ...getBaseCookieOptions(),
            maxAge: 3600_000,
          });
        }
        next(error);
      }
    },

    firebaseSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as FirebaseSessionInput;
        const outcome = await authService.login(
          {
            firebaseIdToken: input.firebaseIdToken ?? extractBearerToken(req) ?? undefined,
            rememberMe: input.rememberMe,
          },
          getRequestMeta(req),
        );

        const maxAge = Math.max(0, outcome.sessionExpiresAt.getTime() - Date.now());
        res.cookie(SESSION_COOKIE_NAME, outcome.sessionToken, {
          ...getBaseCookieOptions(),
          maxAge,
        });
        res.clearCookie(AUTH_CONTEXT_COOKIE_NAME, getBaseCookieOptions());

        res.status(200).json({
          success: true,
          data: {
            authenticated: true,
            user: outcome.user,
            csrfToken: outcome.csrfToken,
            ...(outcome.migratedToFirebase ? { migratedToFirebase: true } : {}),
          },
        });
      } catch (error) {
        if (error instanceof AuthAccountStateError && error.statusContextToken) {
          res.cookie(AUTH_CONTEXT_COOKIE_NAME, error.statusContextToken, {
            ...getBaseCookieOptions(),
            maxAge: 3600_000,
          });
        }
        next(error);
      }
    },

    googleAuth: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as FirebaseSessionInput;
        const outcome = await authService.authenticateWithGoogle(
          {
            firebaseIdToken: input.firebaseIdToken ?? extractBearerToken(req) ?? '',
            rememberMe: input.rememberMe,
          },
          getRequestMeta(req),
        );

        if (outcome.authenticated) {
          const maxAge = Math.max(0, outcome.sessionExpiresAt.getTime() - Date.now());
          res.cookie(SESSION_COOKIE_NAME, outcome.sessionToken, {
            ...getBaseCookieOptions(),
            maxAge,
          });
          res.clearCookie(AUTH_CONTEXT_COOKIE_NAME, getBaseCookieOptions());

          res.status(200).json({
            success: true,
            data: {
              authenticated: true,
              user: outcome.user,
              csrfToken: outcome.csrfToken,
            },
          });
          return;
        }

        res.cookie(AUTH_CONTEXT_COOKIE_NAME, outcome.statusContextToken, {
          ...getBaseCookieOptions(),
          maxAge: 3600_000,
        });

        res.status(201).json({
          success: true,
          data: {
            authenticated: false,
            pendingApproval: true,
            accountStatus: outcome.accountStatus,
            emailMasked: outcome.emailMasked,
            emailNotificationSent: outcome.emailNotificationSent,
            message: outcome.message,
          },
        });
      } catch (error) {
        if (error instanceof AuthAccountStateError && error.statusContextToken) {
          res.cookie(AUTH_CONTEXT_COOKIE_NAME, error.statusContextToken, {
            ...getBaseCookieOptions(),
            maxAge: 3600_000,
          });
        }
        next(error);
      }
    },

    logout: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        await authService.logout(req.actor, getRequestMeta(req));

        res.clearCookie(SESSION_COOKIE_NAME, getBaseCookieOptions());
        res.clearCookie(AUTH_CONTEXT_COOKIE_NAME, getBaseCookieOptions());

        res.status(200).json({
          success: true,
          data: { loggedOut: true },
        });
      } catch (error) {
        next(error);
      }
    },

    me: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        if (!req.actor) {
          throw new UnauthorizedError('Authentication required');
        }

        res.status(200).json({
          success: true,
          data: {
            authenticated: true,
            user: {
              id: req.actor.userId,
              email: req.actor.email,
              fullName: req.actor.fullName ?? '',
              role: req.actor.role,
              accountStatus: req.actor.accountStatus,
              emailVerified: Boolean(req.actor.emailVerified),
            },
            csrfToken: req.csrfToken,
          },
        });
      } catch (error) {
        next(error);
      }
    },

    accountStatus: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const contextToken = req.cookies?.[AUTH_CONTEXT_COOKIE_NAME];
        const statusInfo = await authService.getAccountStatusFromContext({
          actor: req.actor,
          statusContextToken: typeof contextToken === 'string' ? contextToken : undefined,
        });

        if (!statusInfo) {
          throw new UnauthorizedError('No active verification or approval session context found.');
        }

        res.status(200).json({
          success: true,
          data: statusInfo,
        });
      } catch (error) {
        next(error);
      }
    },

    forgotPassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as ForgotPasswordInput;
        const outcome = await authService.forgotPassword(input, getRequestMeta(req));

        res.status(200).json({
          success: true,
          data: { message: outcome.message },
        });
      } catch (error) {
        next(error);
      }
    },

    resetPassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as ResetPasswordInput;
        const outcome = await authService.resetPassword(input, getRequestMeta(req));

        res.status(200).json({
          success: true,
          data: outcome,
        });
      } catch (error) {
        next(error);
      }
    },
  };
}
