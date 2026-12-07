import type { NextFunction, Request, Response } from 'express';
import { canAccessSchedulingFeatures } from '../types/accountStatus';
import type { UserRole } from '../types/roles';
import { ForbiddenError, UnauthorizedError } from '../utils/appError';

/**
 * Enforces an authenticated actor on protected routes.
 * Session resolution and cookie verification are implemented in Prompt 03.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (req.authError) {
    next(req.authError);
    return;
  }
  if (!req.actor) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }
  next();
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.actor) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.actor.role)) {
      next(new ForbiddenError('Insufficient role permissions'));
      return;
    }

    next();
  };
}

export function requireApprovedAccount(req: Request, _res: Response, next: NextFunction): void {
  if (!req.actor) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }

  if (!canAccessSchedulingFeatures(req.actor.accountStatus)) {
    next(
      new ForbiddenError(
        `Account status '${req.actor.accountStatus}' does not permit scheduling access.`,
      ),
    );
    return;
  }

  next();
}
