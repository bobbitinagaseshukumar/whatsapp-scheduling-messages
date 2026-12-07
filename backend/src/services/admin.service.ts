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
  defaultAdminRepository,
  type AdminApprovalItem,
  type AdminAuditLogItem,
  type AdminDashboardStats,
  type AdminRepository,
  type AdminTransitionResult,
  type AdminUserDetails,
  type AdminUserListItem,
} from '../repositories/admin.repository';
import type { PaginatedResult } from '../repositories/base.repository';
import type { AuthenticatedActor } from '../types/api';
import { ADMIN_ROLES } from '../types/roles';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/appError';
import { logger } from '../utils/logger';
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
import {
  defaultAuthService,
  type AuthService,
  type LoginOutcome,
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

  constructor(deps?: {
    repository?: AdminRepository;
    emailSender?: BrevoEmailSender;
    authService?: AuthService;
  }) {
    this.repository = deps?.repository ?? defaultAdminRepository;
    this.emailSender = deps?.emailSender ?? defaultBrevoSender;
    this.authService = deps?.authService ?? defaultAuthService;
  }

  async adminLogin(input: LoginInput, meta: RequestMetaContext = {}): Promise<LoginOutcome> {
    return this.authService.login(input, meta, {
      allowedRoles: ADMIN_ROLES,
      auditActionOverride: 'ADMIN_LOGIN_SUCCEEDED',
    });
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
    const template = buildAccountApprovedEmail({ fullName: committed.targetUser.fullName });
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
      message: 'User account suspended and active sessions revoked.',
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
