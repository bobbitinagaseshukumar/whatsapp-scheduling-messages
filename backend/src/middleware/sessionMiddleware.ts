import type { NextFunction, Request, Response } from 'express';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { isAdminRole } from '../types/roles';
import { ForbiddenError, UnauthorizedError } from '../utils/appError';

export const SESSION_COOKIE_NAME = 'ws_session';
export const AUTH_CONTEXT_COOKIE_NAME = 'ws_auth_context';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      csrfToken?: string;
      authError?: unknown;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}

export function createSessionMiddleware(authService: AuthService = defaultAuthService) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const bearerToken = extractBearerToken(req);
      const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];

      let bearerResolved: Awaited<ReturnType<AuthService['resolveFirebaseBearerActor']>> = null;
      if (bearerToken) {
        try {
          bearerResolved = await authService.resolveFirebaseBearerActor(bearerToken, {
            requestId: req.requestId,
            ipAddress: req.ip ?? null,
            userAgent: req.get('user-agent') ?? null,
          });
        } catch (error) {
          req.authError = error;
          next();
          return;
        }
      }

      let cookieResolved: Awaited<ReturnType<AuthService['resolveSessionActor']>> = null;
      if (cookieToken && typeof cookieToken === 'string') {
        try {
          cookieResolved = await authService.resolveSessionActor(cookieToken);
        } catch {
          cookieResolved = null;
        }
      }

      if (bearerResolved && cookieResolved) {
        if (bearerResolved.actor.userId !== cookieResolved.actor.userId) {
          req.authError = new UnauthorizedError(
            'Authentication mismatch between Firebase token and browser session.',
          );
          next();
          return;
        }
        req.actor = {
          ...cookieResolved.actor,
          firebaseUid: bearerResolved.actor.firebaseUid,
          authTimeSeconds: bearerResolved.actor.authTimeSeconds,
          authMethod: 'cookie_session',
        };
        req.csrfToken = cookieResolved.csrfToken;
        next();
        return;
      }

      if (bearerResolved) {
        if (isAdminRole(bearerResolved.actor.role)) {
          req.authError = new UnauthorizedError(
            'Administrator OTP verification is required to establish an administrator session.',
          );
          next();
          return;
        }
        req.actor = bearerResolved.actor;
        next();
        return;
      }

      if (!bearerToken && cookieResolved) {
        req.actor = cookieResolved.actor;
        req.csrfToken = cookieResolved.csrfToken;
      }

      next();
    } catch {
      // Do not fail public routes if session lookup encounters an unconfigured DB
      next();
    }
  };
}

export function createCsrfMiddleware(authService: AuthService = defaultAuthService) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
    if (safeMethods.has(req.method)) {
      next();
      return;
    }

    if (!req.actor) {
      next();
      return;
    }

    // Stateless Authorization: Bearer <firebase-id-token> requests without cookie sessions
    // are immune to browser cookie CSRF; cookie-backed sessions always enforce X-CSRF-Token.
    if (req.actor.authMethod === 'firebase_bearer' && !req.actor.sessionId) {
      next();
      return;
    }

    const headerToken = req.header('x-csrf-token');
    if (!authService.verifySessionCsrf(req.actor, headerToken)) {
      next(new ForbiddenError('Invalid or missing CSRF token.'));
      return;
    }

    next();
  };
}
