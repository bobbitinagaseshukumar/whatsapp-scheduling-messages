import { Router } from 'express';
import { createAdminController } from '../controllers/admin.controller';
import { requireApprovedAccount, requireAuth, requireRoles } from '../middleware/authMiddleware';
import { createApiRateLimiter } from '../middleware/securityMiddleware';
import { createCsrfMiddleware } from '../middleware/sessionMiddleware';
import { validateRequest } from '../middleware/validateRequest';
import { defaultAdminService, type AdminService } from '../services/admin.service';
import { defaultAuthService, type AuthService } from '../services/auth.service';
import { USER_ROLES } from '../types/roles';
import {
  adminContactIdParamSchema,
  adminMessageIdParamSchema,
  adminMessagesQuerySchema,
  adminUserIdParamSchema,
  approvalIdParamSchema,
  approveRegistrationBodySchema,
  archiveRecordBodySchema,
  auditLoggingToggleBodySchema,
  bulkArchiveApprovalsBodySchema,
  bulkArchiveMessagesBodySchema,
  listAdminNotificationsQuerySchema,
  listApprovalsQuerySchema,
  listArchivedRecordsQuerySchema,
  listAuditLogsQuerySchema,
  listUsersQuerySchema,
  reactivateUserBodySchema,
  rejectRegistrationBodySchema,
  restoreRecordBodySchema,
  suspendUserBodySchema,
} from '../validators/admin.validator';
import {
  adminLoginResendOtpBodySchema,
  adminLoginVerifyOtpBodySchema,
  firebaseSessionBodySchema,
  loginBodySchema,
} from '../validators/auth.validator';

export function createAdminRouter(deps?: {
  adminService?: AdminService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const adminService = deps?.adminService ?? defaultAdminService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createAdminController(adminService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const sensitiveActionLimiter = createApiRateLimiter(30, 'admin');

  // Admin portal authentication (enforces ADMIN/SUPER_ADMIN role + mandatory email OTP before issuing session)
  router.post(
    '/auth/login',
    createApiRateLimiter(20, 'admin'),
    validateRequest({ body: loginBodySchema }),
    controller.adminLogin,
  );
  router.post(
    '/auth/google',
    createApiRateLimiter(20, 'admin'),
    validateRequest({ body: firebaseSessionBodySchema }),
    controller.adminGoogleLogin,
  );
  router.post(
    '/auth/verify-login-otp',
    createApiRateLimiter(30, 'otp'),
    validateRequest({ body: adminLoginVerifyOtpBodySchema }),
    controller.verifyAdminLoginOtp,
  );
  router.post(
    '/auth/resend-login-otp',
    createApiRateLimiter(15, 'otp'),
    validateRequest({ body: adminLoginResendOtpBodySchema }),
    controller.resendAdminLoginOtp,
  );

  // All endpoints below require authenticated, approved ADMIN or SUPER_ADMIN actor
  router.use(
    requireAuth,
    requireApprovedAccount,
    requireRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  );

  router.get('/dashboard/stats', controller.getDashboardStats);
  router.get('/dashboard/recent-activity', controller.getRecentActivity);

  // Approvals & reversible archiving (static subpaths MUST precede :approvalId)
  router.get(
    '/approvals/archived',
    validateRequest({ query: listArchivedRecordsQuerySchema }),
    controller.listArchivedApprovals,
  );
  router.post(
    '/approvals/archive-bulk',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ body: bulkArchiveApprovalsBodySchema }),
    controller.bulkArchiveApprovals,
  );
  router.get(
    '/approvals',
    validateRequest({ query: listApprovalsQuerySchema }),
    controller.listApprovals,
  );
  router.get(
    '/approvals/:approvalId',
    validateRequest({ params: approvalIdParamSchema }),
    controller.getApprovalById,
  );
  router.post(
    '/approvals/:approvalId/approve',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: approvalIdParamSchema, body: approveRegistrationBodySchema }),
    controller.approveRegistration,
  );
  router.post(
    '/approvals/:approvalId/reject',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: approvalIdParamSchema, body: rejectRegistrationBodySchema }),
    controller.rejectRegistration,
  );
  router.post(
    '/approvals/:approvalId/archive',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: approvalIdParamSchema, body: archiveRecordBodySchema }),
    controller.archiveApproval,
  );
  router.post(
    '/approvals/:approvalId/restore',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: approvalIdParamSchema, body: restoreRecordBodySchema }),
    controller.restoreApproval,
  );

  // Users & reversible archiving (static subpaths MUST precede :userId)
  router.get(
    '/users/archived',
    validateRequest({ query: listArchivedRecordsQuerySchema }),
    controller.listArchivedUsers,
  );
  router.get('/users', validateRequest({ query: listUsersQuerySchema }), controller.listUsers);
  router.get(
    '/users/:userId',
    validateRequest({ params: adminUserIdParamSchema }),
    controller.getUserDetails,
  );
  router.post(
    '/users/:userId/suspend',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminUserIdParamSchema, body: suspendUserBodySchema }),
    controller.suspendUser,
  );
  router.post(
    '/users/:userId/reactivate',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminUserIdParamSchema, body: reactivateUserBodySchema }),
    controller.reactivateUser,
  );
  router.post(
    '/users/:userId/archive',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminUserIdParamSchema, body: archiveRecordBodySchema }),
    controller.archiveUser,
  );
  router.post(
    '/users/:userId/restore',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminUserIdParamSchema, body: restoreRecordBodySchema }),
    controller.restoreUser,
  );

  // Audit logs (strictly append-only: no DELETE or archive endpoints)
  router.get('/audit-logs/settings', controller.getAuditLoggingSetting);
  router.patch(
    '/audit-logs/settings',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ body: auditLoggingToggleBodySchema }),
    controller.setAuditLoggingEnabled,
  );
  router.get(
    '/audit-logs',
    validateRequest({ query: listAuditLogsQuerySchema }),
    controller.listAuditLogs,
  );
  router.get(
    '/notifications',
    validateRequest({ query: listAdminNotificationsQuerySchema }),
    controller.listNotifications,
  );

  // Messages & reversible archiving (static subpaths MUST precede :messageId)
  router.get(
    '/messages/archived',
    validateRequest({ query: listArchivedRecordsQuerySchema }),
    controller.listArchivedScheduledMessages,
  );
  router.post(
    '/messages/archive-bulk',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ body: bulkArchiveMessagesBodySchema }),
    controller.bulkArchiveScheduledMessages,
  );
  router.get(
    '/messages',
    validateRequest({ query: adminMessagesQuerySchema }),
    controller.listAllScheduledMessages,
  );
  router.post(
    '/messages/:messageId/archive',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminMessageIdParamSchema, body: archiveRecordBodySchema }),
    controller.archiveScheduledMessage,
  );
  router.post(
    '/messages/:messageId/restore',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminMessageIdParamSchema, body: restoreRecordBodySchema }),
    controller.restoreScheduledMessage,
  );

  // Contacts reversible archiving & restore
  router.get(
    '/contacts/archived',
    validateRequest({ query: listArchivedRecordsQuerySchema }),
    controller.listArchivedContacts,
  );
  router.post(
    '/contacts/:contactId/archive',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminContactIdParamSchema, body: archiveRecordBodySchema }),
    controller.archiveContact,
  );
  router.post(
    '/contacts/:contactId/restore',
    sensitiveActionLimiter,
    csrfMiddleware,
    validateRequest({ params: adminContactIdParamSchema }),
    controller.restoreContact,
  );

  return router;
}

export const adminRouter = createAdminRouter();
