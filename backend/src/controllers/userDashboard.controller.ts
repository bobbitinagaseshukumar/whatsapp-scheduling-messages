import type { NextFunction, Request, Response } from 'express';
import {
  defaultUserDashboardService,
  type UserDashboardService,
} from '../services/userDashboard.service';
import { getRequestMeta } from '../utils/cookies';
import type {
  ChangeEmailInput,
  ChangePasswordInput,
  RequestChangeEmailOtpInput,
  RequestChangePasswordOtpInput,
  RequestProfileChangeOtpInput,
  UpdateNotificationPreferencesInput,
  UpdateProfileInput,
  UserActivityQuery,
  VerifyProfileChangeOtpInput,
} from '../validators/account.validator';

export function createUserDashboardController(
  userDashboardService: UserDashboardService = defaultUserDashboardService,
) {
  return {
    getOverview: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const overview = await userDashboardService.getOverview(req.actor!.userId);
        res.status(200).json({ success: true, data: overview });
      } catch (error) {
        next(error);
      }
    },

    getActivity: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as UserActivityQuery;
        const result = await userDashboardService.getActivity({
          userId: req.actor!.userId,
          category: query.category,
          page: query.page,
          pageSize: query.pageSize,
        });
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getProfile: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const profile = await userDashboardService.getProfile(req.actor!.userId);
        res.status(200).json({ success: true, data: profile });
      } catch (error) {
        next(error);
      }
    },

    updateProfile: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const updated = await userDashboardService.updateProfile(
          req.actor!.userId,
          req.body as UpdateProfileInput,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: updated });
      } catch (error) {
        next(error);
      }
    },

    requestProfileChangeOtp: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await userDashboardService.requestProfileChangeOtp(
          req.actor!.userId,
          req.body as RequestProfileChangeOtpInput,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    verifyProfileChangeOtp: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await userDashboardService.verifyAndApplyProfileChange(
          req.actor!.userId,
          req.body as VerifyProfileChangeOtpInput,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    requestChangePasswordOtp: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await userDashboardService.requestChangePasswordOtp(
          req.actor!.userId,
          req.body as RequestChangePasswordOtpInput,
          getRequestMeta(req),
          { actorAuthTimeSeconds: req.actor!.authTimeSeconds ?? null },
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    changePassword: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await userDashboardService.changePassword(
          req.actor!.userId,
          req.actor!.sessionId,
          req.body as ChangePasswordInput,
          getRequestMeta(req),
          { actorAuthTimeSeconds: req.actor!.authTimeSeconds ?? null },
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    requestChangeEmailOtp: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const result = await userDashboardService.requestChangeEmailOtp(
          req.actor!.userId,
          req.body as RequestChangeEmailOtpInput,
          getRequestMeta(req),
          { actorAuthTimeSeconds: req.actor!.authTimeSeconds ?? null },
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    changeEmail: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await userDashboardService.changeEmail(
          req.actor!.userId,
          req.actor!.sessionId,
          req.body as ChangeEmailInput,
          getRequestMeta(req),
          { actorAuthTimeSeconds: req.actor!.authTimeSeconds ?? null },
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    listSessions: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const sessions = await userDashboardService.listSessions(
          req.actor!.userId,
          req.actor!.sessionId,
        );
        res.status(200).json({ success: true, data: { sessions } });
      } catch (error) {
        next(error);
      }
    },

    revokeSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const result = await userDashboardService.revokeSession(
          req.actor!.userId,
          req.actor!.sessionId,
          req.params.sessionId,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    getNotificationPreferences: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const preferences = await userDashboardService.getNotificationPreferences(
          req.actor!.userId,
        );
        res.status(200).json({ success: true, data: preferences });
      } catch (error) {
        next(error);
      }
    },

    updateNotificationPreferences: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const preferences = await userDashboardService.updateNotificationPreferences(
          req.actor!.userId,
          req.body as UpdateNotificationPreferencesInput,
          getRequestMeta(req),
        );
        res.status(200).json({ success: true, data: preferences });
      } catch (error) {
        next(error);
      }
    },

    listNotifications: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const query = req.query as unknown as { page?: number; pageSize?: number };
        const result = await userDashboardService.listInAppNotifications({
          userId: req.actor!.userId,
          page: query.page,
          pageSize: query.pageSize,
        });
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },

    markNotificationsRead: async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const body = req.body as { notificationId?: string; markAll?: boolean };
        const result = await userDashboardService.markInAppNotificationsRead({
          userId: req.actor!.userId,
          notificationId: body.notificationId,
          markAll: body.markAll,
        });
        res.status(200).json({ success: true, data: result });
      } catch (error) {
        next(error);
      }
    },
  };
}
