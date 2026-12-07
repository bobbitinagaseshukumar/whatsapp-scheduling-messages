import type { NextFunction, Request, Response } from 'express';
import {
  AUTH_CONTEXT_COOKIE_NAME,
  extractBearerToken,
  SESSION_COOKIE_NAME,
} from '../middleware/sessionMiddleware';
import { defaultAdminService, type AdminService } from '../services/admin.service';
import { AuthAccountStateError } from '../services/auth.service';
import { getBaseCookieOptions, getRequestMeta } from '../utils/cookies';
import type {
  ApproveRegistrationInput,
  ListApprovalsQuery,
  ListAuditLogsQuery,
  ListUsersQuery,
  ReactivateUserInput,
  RejectRegistrationInput,
  SuspendUserInput,
} from '../validators/admin.validator';
import type { LoginInput } from '../validators/auth.validator';

export function createAdminController(adminService: AdminService = defaultAdminService) {
  return {
    adminLogin: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as LoginInput;
        const outcome = await adminService.adminLogin(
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

    getDashboardStats: async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const stats = await adminService.getDashboardStats();
        res.status(200).json({ success: true, data: stats });
      } catch (error) {
        next(error);
      }
    },

    getRecentActivity: async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const items = await adminService.getRecentActivity(15);
        res.status(200).json({ success: true, data: items });
      } catch (error) {
        next(error);
      }
    },

    listApprovals: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListApprovalsQuery;
        const result = await adminService.listApprovals(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getApprovalById: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await adminService.getApprovalById(req.params.approvalId);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    approveRegistration: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await adminService.approveRegistration({
          approvalId: req.params.approvalId,
          actor: req.actor!,
          input: req.body as ApproveRegistrationInput,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    rejectRegistration: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await adminService.rejectRegistration({
          approvalId: req.params.approvalId,
          actor: req.actor!,
          input: req.body as RejectRegistrationInput,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listUsers: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListUsersQuery;
        const result = await adminService.listUsers(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getUserDetails: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const details = await adminService.getUserDetails(req.params.userId);
        res.status(200).json({ success: true, data: details });
      } catch (error) {
        next(error);
      }
    },

    suspendUser: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await adminService.suspendUser({
          targetUserId: req.params.userId,
          actor: req.actor!,
          input: req.body as SuspendUserInput,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    reactivateUser: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await adminService.reactivateUser({
          targetUserId: req.params.userId,
          actor: req.actor!,
          input: req.body as ReactivateUserInput,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listAuditLogs: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListAuditLogsQuery;
        const result = await adminService.listAuditLogs(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },
  };
}
