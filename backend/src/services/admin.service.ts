import { env } from '../config/env';
import {
  defaultBrevoSender,
  type BrevoEmailCategory,
  type BrevoEmailSender,
} from '../integrations/brevo/brevoClient';
import {
  buildAccountApprovedEmail,
  buildAccountReactivatedEmail,
  buildAccountRejectedEmail,
  buildAccountSuspendedEmail,
  type RenderedEmailTemplate,
} from '../integrations/brevo/brevoTemplates';
import {
  defaultFirebaseAuthProvider,
  type FirebaseAuthProvider,
} from '../integrations/firebase/firebaseAdminClient';
import {
  defaultAdminRepository,
  type AdminApprovalItem,
  type AdminAuditLogItem,
  type AdminDashboardStats,
  type AdminRepository,
  type AdminScheduledMessageItem,
  type AdminTransitionResult,
  type AdminUserDetails,
  type AdminUserListItem,
  type AuditLoggingSetting,
} from '../repositories/admin.repository';
import type { PaginatedResult } from '../repositories/base.repository';
import type { AuthenticatedActor } from '../types/api';
import { ADMIN_ROLES } from '../types/roles';
import { AppError, ConflictError, ForbiddenError, NotFoundError } from '../utils/appError';
import { logger } from '../utils/logger';
import type {
  AdminMessagesQuery,
  ApproveRegistrationInput,
  AuditLoggingToggleInput,
  DeleteAdminMessagesQuery,
  DeleteApprovalsQuery,
  DeleteAuditLogsQuery,
  ListApprovalsQuery,
  ListAuditLogsQuery,
  ListUsersQuery,
  ReactivateUserInput,
  RejectRegistrationInput,
  SuspendUserInput,
} from '../validators/admin.validator';
import type { LoginInput } from '../validators/auth.validator';
import {
  defaultAuthService,
  type AdminLoginOtpChallengeOutcome,
  type AuthService,
  type LoginOutcome,
  type LoginStepOutcome,
  type RequestMetaContext,
} from './auth.service';

export interface EmailDeliverySummary {
  status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  sent: boolean;
  errorMessage?: string;
}

export interface AdminActionOutcome {
  user: {
    id: string;
    email: string;
    fullName: string;
    accountStatus: string;
  };
  approvalId?: string;
  emailNotification: EmailDeliverySummary;
  message: string;
}

export class AdminService {
  private readonly repository: AdminRepository;
  private readonly emailSender: BrevoEmailSender;
  private readonly authService: AuthService;
  private readonly firebaseAuth: FirebaseAuthProvider;

  constructor(deps?: {
    repository?: AdminRepository;
    emailSender?: BrevoEmailSender;
    authService?: AuthService;
    firebaseAuth?: FirebaseAuthProvider;
  }) {
    this.repository = deps?.repository ?? defaultAdminRepository;
    this.emailSender = deps?.emailSender ?? defaultBrevoSender;
    this.authService = deps?.authService ?? defaultAuthService;
    this.firebaseAuth = deps?.firebaseAuth ?? defaultFirebaseAuthProvider;
  }

  async adminLogin(input: LoginInput, meta: RequestMetaContext = {}): Promise<LoginStepOutcome> {
    return this.authService.login(input, meta, {
      allowedRoles: ADMIN_ROLES,
      auditActionOverride: 'ADMIN_LOGIN_SUCCEEDED',
    });
  }

  async adminGoogleLogin(
    input: { firebaseIdToken: string; rememberMe?: boolean },
    meta: RequestMetaContext = {},
  ): Promise<({ authenticated: true } & LoginOutcome) | AdminLoginOtpChallengeOutcome> {
    const outcome = await this.authService.authenticateWithGoogle(input, meta, {
      allowedRoles: ADMIN_ROLES,
    });
    if ('pendingApproval' in outcome) {
      throw new ForbiddenError('Administrator privileges are required to access this portal.');
    }
    return outcome;
  }

  async verifyAdminLoginOtp(
    input: { challengeToken: string; otp: string },
    meta: RequestMetaContext = {},
  ): Promise<LoginOutcome> {
    return this.authService.verifyAdminLoginOtp(input, meta);
  }

  async resendAdminLoginOtp(
    input: { challengeToken: string },
    meta: RequestMetaContext = {},
  ): Promise<AdminLoginOtpChallengeOutcome> {
    return this.authService.resendAdminLoginOtp(input, meta);
  }

  async getDashboardStats(): Promise<AdminDashboardStats> {
    return this.repository.getDashboardStats();
  }

  async getRecentActivity(limit = 15): Promise<AdminAuditLogItem[]> {
    const result = await this.repository.listAuditLogs({
      page: 1,
      pageSize: Math.min(Math.max(limit, 1), 50),
    });
    return result.items;
  }

  async listApprovals(
    query: ListApprovalsQuery,
  ): Promise<PaginatedResult<AdminApprovalItem> & { totalPages: number }> {
    const result = await this.repository.listApprovals(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async getApprovalById(approvalId: string): Promise<AdminApprovalItem> {
    const item = await this.repository.getApprovalById(approvalId);
    if (!item) {
      throw new NotFoundError('Approval request not found.');
    }
    return item;
  }

  async approveRegistration(params: {
    approvalId: string;
    actor: AuthenticatedActor;
    input: ApproveRegistrationInput;
    meta: RequestMetaContext;
  }): Promise<AdminActionOutcome> {
    const result = await this.repository.approvePendingRequest({
      approvalId: params.approvalId,
      adminUserId: params.actor.userId,
      internalNote: params.input.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_APPROVAL_FAILED',
    );
    const primaryFrontendUrl = env.FRONTEND_URL.split(',')[0] ?? 'http://localhost:5173';
    const loginUrl = `${primaryFrontendUrl.replace(/\/$/, '')}/login`;
    const template = buildAccountApprovedEmail({
      fullName: committed.targetUser.fullName,
      loginUrl,
    });
    const emailNotification = await this.sendNotificationSafely({
      userId: committed.targetUser.id,
      email: committed.targetUser.email,
      fullName: committed.targetUser.fullName,
      category: 'ACCOUNT_APPROVED',
      template,
    });

    return {
      user: committed.targetUser,
      approvalId: committed.approvalId,
      emailNotification,
      message: 'User registration approved successfully.',
    };
  }

  async rejectRegistration(params: {
    approvalId: string;
    actor: AuthenticatedActor;
    input: RejectRegistrationInput;
    meta: RequestMetaContext;
  }): Promise<AdminActionOutcome> {
    const result = await this.repository.rejectPendingRequest({
      approvalId: params.approvalId,
      adminUserId: params.actor.userId,
      reason: params.input.reason,
      internalNote: params.input.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_REJECTION_FAILED',
    );
    const template = buildAccountRejectedEmail({
      fullName: committed.targetUser.fullName,
      reason: params.input.reason,
    });
    const emailNotification = await this.sendNotificationSafely({
      userId: committed.targetUser.id,
      email: committed.targetUser.email,
      fullName: committed.targetUser.fullName,
      category: 'ACCOUNT_REJECTED',
      template,
    });

    return {
      user: committed.targetUser,
      approvalId: committed.approvalId,
      emailNotification,
      message: 'User registration rejected.',
    };
  }

  async listUsers(
    query: ListUsersQuery,
  ): Promise<PaginatedResult<AdminUserListItem> & { totalPages: number }> {
    const result = await this.repository.listUsers(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async getUserDetails(userId: string): Promise<AdminUserDetails> {
    const details = await this.repository.getUserDetails(userId);
    if (!details) {
      throw new NotFoundError('User account not found.');
    }
    return details;
  }

  async suspendUser(params: {
    targetUserId: string;
    actor: AuthenticatedActor;
    input: SuspendUserInput;
    meta: RequestMetaContext;
  }): Promise<AdminActionOutcome> {
    const result = await this.repository.suspendUser({
      targetUserId: params.targetUserId,
      adminUserId: params.actor.userId,
      adminRole: params.actor.role,
      reason: params.input.reason,
      internalNote: params.input.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_SUSPENSION_FAILED',
      params.targetUserId,
    );

    if (committed.targetUser.firebaseUid && this.firebaseAuth.isConfigured()) {
      try {
        await this.firebaseAuth.updateUser(committed.targetUser.firebaseUid, { disabled: true });
        await this.firebaseAuth.revokeRefreshTokens(committed.targetUser.firebaseUid);
      } catch (error) {
        logger.warn('Failed suspending Firebase auth user after DB suspension', {
          userId: committed.targetUser.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const template = buildAccountSuspendedEmail({
      fullName: committed.targetUser.fullName,
      reason: params.input.reason,
    });
    const emailNotification = await this.sendNotificationSafely({
      userId: committed.targetUser.id,
      email: committed.targetUser.email,
      fullName: committed.targetUser.fullName,
      category: 'ACCOUNT_SUSPENDED',
      template,
    });

    return {
      user: committed.targetUser,
      emailNotification,
      message: 'User account blocked, active sessions revoked, and pending dispatches cancelled.',
    };
  }

  async reactivateUser(params: {
    targetUserId: string;
    actor: AuthenticatedActor;
    input: ReactivateUserInput;
    meta: RequestMetaContext;
  }): Promise<AdminActionOutcome> {
    const result = await this.repository.reactivateUser({
      targetUserId: params.targetUserId,
      adminUserId: params.actor.userId,
      internalNote: params.input.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_REACTIVATION_FAILED',
      params.targetUserId,
    );

    if (committed.targetUser.firebaseUid && this.firebaseAuth.isConfigured()) {
      try {
        await this.firebaseAuth.updateUser(committed.targetUser.firebaseUid, { disabled: false });
      } catch (error) {
        logger.warn('Failed re-enabling Firebase auth user after DB reactivation', {
          userId: committed.targetUser.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    const template = buildAccountReactivatedEmail({
      fullName: committed.targetUser.fullName,
    });
    const emailNotification = await this.sendNotificationSafely({
      userId: committed.targetUser.id,
      email: committed.targetUser.email,
      fullName: committed.targetUser.fullName,
      category: 'ACCOUNT_REACTIVATED',
      template,
    });

    return {
      user: committed.targetUser,
      emailNotification,
      message: 'User account reactivated successfully.',
    };
  }

  async listAuditLogs(
    query: ListAuditLogsQuery,
  ): Promise<PaginatedResult<AdminAuditLogItem> & { totalPages: number }> {
    const result = await this.repository.listAuditLogs(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async getAuditLoggingSetting(): Promise<AuditLoggingSetting> {
    if (!this.repository.getAuditLoggingSetting) {
      throw new AppError({
        statusCode: 500,
        code: 'AUDIT_SETTINGS_UNSUPPORTED',
        message: 'Audit logging governance settings are not supported.',
      });
    }
    return this.repository.getAuditLoggingSetting();
  }

  async setAuditLoggingEnabled(params: {
    actor: AuthenticatedActor;
    input: AuditLoggingToggleInput;
    meta: RequestMetaContext;
  }): Promise<AuditLoggingSetting> {
    if (!this.repository.setAuditLoggingEnabled) {
      throw new AppError({
        statusCode: 500,
        code: 'AUDIT_SETTINGS_UNSUPPORTED',
        message: 'Audit logging governance settings are not supported.',
      });
    }
    return this.repository.setAuditLoggingEnabled({
      enabled: params.input.enabled,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
  }

  async deleteAuditLog(params: {
    logId: string;
    actor: AuthenticatedActor;
  }): Promise<{ deletedLogId: string; message: string }> {
    if (!this.repository.deleteAuditLogById) {
      throw new AppError({
        statusCode: 500,
        code: 'AUDIT_DELETE_UNSUPPORTED',
        message: 'Audit log deletion is not supported.',
      });
    }
    const deleted = await this.repository.deleteAuditLogById({
      logId: params.logId,
      adminUserId: params.actor.userId,
    });
    if (!deleted) {
      throw new NotFoundError('Audit log entry not found.');
    }
    return {
      deletedLogId: params.logId,
      message: 'Audit log entry removed from database.',
    };
  }

  async purgeAuditLogs(params: {
    query: DeleteAuditLogsQuery;
    actor: AuthenticatedActor;
  }): Promise<{ deletedCount: number; message: string }> {
    if (!this.repository.purgeAuditLogs) {
      throw new AppError({
        statusCode: 500,
        code: 'AUDIT_DELETE_UNSUPPORTED',
        message: 'Audit log purging is not supported.',
      });
    }
    const result = await this.repository.purgeAuditLogs({
      action: params.query.action,
      olderThanDays: params.query.olderThanDays,
      adminUserId: params.actor.userId,
    });
    return {
      deletedCount: result.deletedCount,
      message: `Deleted ${result.deletedCount} audit log record(s) from database.`,
    };
  }

  async deleteApproval(params: {
    approvalId: string;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ deletedApprovalId: string; message: string }> {
    if (!this.repository.deleteApprovalById) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_DELETE_UNSUPPORTED',
        message: 'Approval deletion is not supported.',
      });
    }
    const deleted = await this.repository.deleteApprovalById({
      approvalId: params.approvalId,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (!deleted) {
      throw new NotFoundError('Approval request not found.');
    }
    return {
      deletedApprovalId: params.approvalId,
      message: 'Approval application record permanently deleted from database.',
    };
  }

  async purgeApprovals(params: {
    query: DeleteApprovalsQuery;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ deletedCount: number; message: string }> {
    if (!this.repository.purgeApprovals) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_DELETE_UNSUPPORTED',
        message: 'Bulk approval deletion is not supported.',
      });
    }
    const result = await this.repository.purgeApprovals({
      status: params.query.status,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    return {
      deletedCount: result.deletedCount,
      message: `Deleted ${result.deletedCount} approval application(s) from database.`,
    };
  }

  async deleteUser(params: {
    targetUserId: string;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ deletedUserId: string; message: string }> {
    if (!this.repository.deleteUserPermanently) {
      throw new AppError({
        statusCode: 500,
        code: 'USER_DELETE_UNSUPPORTED',
        message: 'User data deletion is not supported.',
      });
    }
    const result = await this.repository.deleteUserPermanently({
      targetUserId: params.targetUserId,
      adminUserId: params.actor.userId,
      adminRole: params.actor.role,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_PURGE_FAILED',
      params.targetUserId,
    );

    if (committed.targetUser.firebaseUid && this.firebaseAuth.isConfigured()) {
      try {
        await this.firebaseAuth.deleteUser(committed.targetUser.firebaseUid);
      } catch (error) {
        logger.warn('Failed deleting Firebase auth user after DB user purge', {
          userId: committed.targetUser.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return {
      deletedUserId: committed.targetUser.id,
      message: 'User account and associated data permanently deleted from the database.',
    };
  }

  async listAllScheduledMessages(
    query: AdminMessagesQuery,
  ): Promise<PaginatedResult<AdminScheduledMessageItem> & { totalPages: number }> {
    if (!this.repository.listAllScheduledMessages) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Administrator message storage explorer is not supported.',
      });
    }
    const result = await this.repository.listAllScheduledMessages(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async deleteScheduledMessage(params: {
    messageId: string;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ deletedMessageId: string; message: string }> {
    if (!this.repository.deleteScheduledMessageById) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Scheduled message deletion is not supported.',
      });
    }
    const deleted = await this.repository.deleteScheduledMessageById({
      messageId: params.messageId,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (!deleted) {
      throw new NotFoundError('Scheduled message record not found.');
    }
    return {
      deletedMessageId: params.messageId,
      message: 'Scheduled message permanently deleted from database.',
    };
  }

  async purgeScheduledMessages(params: {
    query: DeleteAdminMessagesQuery;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ deletedCount: number; message: string }> {
    if (!this.repository.purgeScheduledMessages) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Bulk scheduled message deletion is not supported.',
      });
    }
    const result = await this.repository.purgeScheduledMessages({
      status: params.query.status,
      userId: params.query.userId,
      olderThanDays: params.query.olderThanDays,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    return {
      deletedCount: result.deletedCount,
      message: `Deleted ${result.deletedCount} scheduled message(s) from database.`,
    };
  }

  private async assertTransitionResult(
    result: AdminTransitionResult,
    actor: AuthenticatedActor,
    failureAuditAction: string,
    targetUserId?: string,
  ): Promise<Extract<AdminTransitionResult, { status: 'OK' }>> {
    if (result.status === 'OK') {
      return result;
    }

    await this.repository
      .recordAuditLog({
        actorUserId: actor.userId,
        targetUserId: targetUserId ?? null,
        action: failureAuditAction,
        entityType: 'users',
        entityId: targetUserId ?? null,
        metadata: { failureReason: result.status },
      })
      .catch(() => undefined);

    switch (result.status) {
      case 'NOT_FOUND':
        throw new NotFoundError('Target record was not found.');
      case 'SELF_ACTION_FORBIDDEN':
        throw new ForbiddenError('Administrators cannot perform this status action on themselves.');
      case 'FORBIDDEN_TARGET_ROLE':
        throw new ForbiddenError(
          'You do not have permission to modify this administrator account.',
        );
      case 'INVALID_STATE':
        throw new ConflictError(result.message);
    }
  }

  private async sendNotificationSafely(params: {
    userId: string;
    email: string;
    fullName: string;
    category: BrevoEmailCategory;
    template: RenderedEmailTemplate;
  }): Promise<EmailDeliverySummary> {
    try {
      const delivery = await this.emailSender.sendEmail({
        toEmail: params.email,
        toName: params.fullName,
        subject: params.template.subject,
        htmlContent: params.template.htmlContent,
        textContent: params.template.textContent,
        category: params.category,
      });

      await this.repository
        .recordEmailDelivery({
          userId: params.userId,
          recipientEmail: params.email,
          category: params.category,
          providerMessageId: delivery.messageId,
          status: delivery.status,
          errorMessage: delivery.errorMessage,
        })
        .catch(() => undefined);

      return {
        status: delivery.status,
        sent: delivery.status === 'SENT',
        errorMessage: delivery.errorMessage,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected email delivery error';
      logger.error('Admin notification email failed after DB commit', {
        category: params.category,
        userId: params.userId,
        error: message,
      });
      await this.repository
        .recordEmailDelivery({
          userId: params.userId,
          recipientEmail: params.email,
          category: params.category,
          status: 'FAILED',
          errorMessage: message,
        })
        .catch(() => undefined);

      return {
        status: 'FAILED',
        sent: false,
        errorMessage: message,
      };
    }
  }
}

export const defaultAdminService = new AdminService();
