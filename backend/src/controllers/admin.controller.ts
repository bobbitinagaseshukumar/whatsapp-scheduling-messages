import type { NextFunction, Request, Response } from 'express';
import {
  AUTH_CONTEXT_COOKIE_NAME,
  extractBearerToken,
  SESSION_COOKIE_NAME,
} from '../middleware/sessionMiddleware';
import { defaultAdminService, type AdminService } from '../services/admin.service';
import { AuthAccountStateError, type LoginStepOutcome } from '../services/auth.service';
import { getBaseCookieOptions, getRequestMeta } from '../utils/cookies';
import type {
  AdminMessagesQuery,
  ApproveRegistrationInput,
  ArchiveRecordBodyInput,
  AuditLoggingToggleInput,
  BulkArchiveApprovalsInput,
  BulkArchiveMessagesInput,
  ListAdminNotificationsQuery,
  ListApprovalsQuery,
  ListArchivedRecordsQuery,
  ListAuditLogsQuery,
  ListUsersQuery,
  ReactivateUserInput,
  RejectRegistrationInput,
  RestoreRecordBodyInput,
  SuspendUserInput,
} from '../validators/admin.validator';
import type {
  AdminLoginResendOtpInput,
  AdminLoginVerifyOtpInput,
  FirebaseSessionInput,
  LoginInput,
} from '../validators/auth.validator';

function sendAdminLoginStepResponse(res: Response, outcome: LoginStepOutcome): void {
  if (!outcome.authenticated) {
    res.clearCookie(SESSION_COOKIE_NAME, getBaseCookieOptions());
    res.status(200).json({
      success: true,
      data: outcome,
    });
    return;
  }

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
}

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

        sendAdminLoginStepResponse(res, outcome);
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

    adminGoogleLogin: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as FirebaseSessionInput;
        const outcome = await adminService.adminGoogleLogin(
          {
            firebaseIdToken: input.firebaseIdToken ?? extractBearerToken(req) ?? '',
            rememberMe: input.rememberMe,
          },
          getRequestMeta(req),
        );

        sendAdminLoginStepResponse(res, outcome);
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

    verifyAdminLoginOtp: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as AdminLoginVerifyOtpInput;
        const outcome = await adminService.verifyAdminLoginOtp(input, getRequestMeta(req));

        sendAdminLoginStepResponse(res, {
          authenticated: true,
          ...outcome,
        });
      } catch (error) {
        next(error);
      }
    },

    resendAdminLoginOtp: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const input = req.body as AdminLoginResendOtpInput;
        const outcome = await adminService.resendAdminLoginOtp(input, getRequestMeta(req));
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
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

    getAuditLoggingSetting: async (
      _req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const setting = await adminService.getAuditLoggingSetting();
        res.status(200).json({ success: true, data: setting });
      } catch (error) {
        next(error);
      }
    },

    setAuditLoggingEnabled: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const setting = await adminService.setAuditLoggingEnabled({
          actor: req.actor!,
          input: req.body as AuditLoggingToggleInput,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: setting });
      } catch (error) {
        next(error);
      }
    },

    listArchivedApprovals: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedRecordsQuery;
        const result = await adminService.listArchivedApprovals(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    archiveApproval: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as ArchiveRecordBodyInput;
        const outcome = await adminService.archiveApproval({
          approvalId: req.params.approvalId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    bulkArchiveApprovals: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const body = (req.body ?? { status: 'REVIEWED' }) as BulkArchiveApprovalsInput;
        const outcome = await adminService.bulkArchiveApprovals({
          input: body,
          actor: req.actor!,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    restoreApproval: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as RestoreRecordBodyInput;
        const outcome = await adminService.restoreApproval({
          approvalId: req.params.approvalId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listArchivedUsers: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedRecordsQuery;
        const result = await adminService.listArchivedUsers(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    archiveUser: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as ArchiveRecordBodyInput;
        const outcome = await adminService.archiveUser({
          targetUserId: req.params.userId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    restoreUser: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as RestoreRecordBodyInput;
        const outcome = await adminService.restoreUser({
          targetUserId: req.params.userId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listAllScheduledMessages: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as AdminMessagesQuery;
        const result = await adminService.listAllScheduledMessages(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    listArchivedScheduledMessages: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedRecordsQuery;
        const result = await adminService.listArchivedScheduledMessages(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    archiveScheduledMessage: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const body = (req.body ?? {}) as ArchiveRecordBodyInput;
        const outcome = await adminService.archiveScheduledMessage({
          messageId: req.params.messageId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    bulkArchiveScheduledMessages: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const body = (req.body ?? { status: 'SENT' }) as BulkArchiveMessagesInput;
        const outcome = await adminService.bulkArchiveScheduledMessages({
          input: body,
          actor: req.actor!,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    restoreScheduledMessage: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const body = (req.body ?? {}) as RestoreRecordBodyInput;
        const outcome = await adminService.restoreScheduledMessage({
          messageId: req.params.messageId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listArchivedContacts: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const query = req.query as unknown as ListArchivedRecordsQuery;
        const result = await adminService.listArchivedContacts(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    archiveContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const body = (req.body ?? {}) as ArchiveRecordBodyInput;
        const outcome = await adminService.archiveContact({
          contactId: req.params.contactId,
          actor: req.actor!,
          input: body,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    restoreContact: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const outcome = await adminService.restoreContact({
          contactId: req.params.contactId,
          actor: req.actor!,
          meta: getRequestMeta(req),
        });
        res.status(200).json({ success: true, data: outcome });
      } catch (error) {
        next(error);
      }
    },

    listNotifications: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as ListAdminNotificationsQuery;
        const result = await adminService.listNotifications(query);
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },
  };
}
