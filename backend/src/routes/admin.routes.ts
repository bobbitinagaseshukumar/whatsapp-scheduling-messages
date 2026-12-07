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
  adminUserIdParamSchema,
  approvalIdParamSchema,
  approveRegistrationBodySchema,
  listApprovalsQuerySchema,
  listAuditLogsQuerySchema,
  listUsersQuerySchema,
  reactivateUserBodySchema,
  rejectRegistrationBodySchema,
  suspendUserBodySchema,
} from '../validators/admin.validator';
import { loginBodySchema } from '../validators/auth.validator';

export function createAdminRouter(deps?: {
  adminService?: AdminService;
  authService?: AuthService;
}): Router {
  const router = Router();
  const adminService = deps?.adminService ?? defaultAdminService;
  const authService = deps?.authService ?? defaultAuthService;
  const controller = createAdminController(adminService);
  const csrfMiddleware = createCsrfMiddleware(authService);
  const sensitiveActionLimiter = createApiRateLimiter(30);

  // Admin portal login (rate-limited, enforces ADMIN/SUPER_ADMIN role before issuing session)
  router.post(
    '/auth/login',
    createApiRateLimiter(20),
    validateRequest({ body: loginBodySchema }),
    controller.adminLogin,
  );

  // All endpoints below require authenticated, approved ADMIN or SUPER_ADMIN actor
  router.use(
    requireAuth,
    requireApprovedAccount,
    requireRoles(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  );

  router.get('/dashboard/stats', controller.getDashboardStats);
  router.get('/dashboard/recent-activity', controller.getRecentActivity);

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

  router.get(
    '/audit-logs',
    validateRequest({ query: listAuditLogsQuerySchema }),
    controller.listAuditLogs,
  );

  return router;
}

export const adminRouter = createAdminRouter();
