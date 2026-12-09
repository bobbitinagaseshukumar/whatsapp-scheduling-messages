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
  hasFirebaseAdminSdk,
  type FirebaseAuthProvider,
} from '../integrations/firebase/firebaseAdminClient';
import {
  defaultAdminRepository,
  type AdminApprovalItem,
  type AdminArchivedApprovalItem,
  type AdminArchivedContactItem,
  type AdminArchivedMessageItem,
  type AdminArchivedUserItem,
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
import type { LoginInput } from '../validators/auth.validator';
import {
  defaultAuthService,
  type AdminLoginOtpChallengeOutcome,
  type AuthService,
  type LoginOutcome,
  type LoginStepOutcome,
  type RequestMetaContext,
} from './auth.service';
import { defaultEmailOutboxService } from './emailOutbox.service';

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
      dedupeKey: committed.approvalId ? `approval-approved:${committed.approvalId}` : undefined,
      relatedEntityType: 'APPROVAL_REQUEST',
      relatedEntityId: committed.approvalId,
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
      dedupeKey: committed.approvalId ? `approval-rejected:${committed.approvalId}` : undefined,
      relatedEntityType: 'APPROVAL_REQUEST',
      relatedEntityId: committed.approvalId,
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

    if (committed.targetUser.firebaseUid && hasFirebaseAdminSdk(this.firebaseAuth)) {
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

    if (committed.targetUser.firebaseUid && hasFirebaseAdminSdk(this.firebaseAuth)) {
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

  async listNotifications(query: ListAdminNotificationsQuery) {
    if (!this.repository.listEmailNotifications) {
      return {
        items: [],
        totalCount: 0,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: 1,
        summary: {
          sentCount: 0,
          failedCount: 0,
          deliveredCount: 0,
          bouncedCount: 0,
        },
      };
    }

    const result = await this.repository.listEmailNotifications({
      status: query.status,
      category: query.category,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
    });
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

  async listArchivedApprovals(
    query: ListArchivedRecordsQuery,
  ): Promise<PaginatedResult<AdminArchivedApprovalItem> & { totalPages: number }> {
    if (!this.repository.listArchivedApprovals) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_ARCHIVE_UNSUPPORTED',
        message: 'Listing archived approvals is not supported.',
      });
    }
    const result = await this.repository.listArchivedApprovals(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async archiveApproval(params: {
    approvalId: string;
    actor: AuthenticatedActor;
    input?: ArchiveRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ archivedApprovalId: string; message: string }> {
    if (!this.repository.archiveApprovalById) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_ARCHIVE_UNSUPPORTED',
        message: 'Approval archiving is not supported.',
      });
    }
    const archived = await this.repository.archiveApprovalById({
      approvalId: params.approvalId,
      adminUserId: params.actor.userId,
      reason: params.input?.reason,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (!archived) {
      throw new NotFoundError('Approval request not found or already archived.');
    }
    return {
      archivedApprovalId: params.approvalId,
      message: 'Approval application archived reversibly while preserved in database.',
    };
  }

  async bulkArchiveApprovals(params: {
    input: BulkArchiveApprovalsInput;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ archivedCount: number; message: string }> {
    if (!this.repository.bulkArchiveApprovals) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_ARCHIVE_UNSUPPORTED',
        message: 'Bulk approval archiving is not supported.',
      });
    }
    const result = await this.repository.bulkArchiveApprovals({
      status: params.input.status,
      reason: params.input.reason,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    return {
      archivedCount: result.archivedCount,
      message: `Archived ${result.archivedCount} approval application(s) while preserving full history.`,
    };
  }

  async restoreApproval(params: {
    approvalId: string;
    actor: AuthenticatedActor;
    input?: RestoreRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ restoredApprovalId: string; message: string }> {
    if (!this.repository.restoreApprovalById) {
      throw new AppError({
        statusCode: 500,
        code: 'APPROVAL_RESTORE_UNSUPPORTED',
        message: 'Approval restoration is not supported.',
      });
    }
    const outcome = await this.repository.restoreApprovalById({
      approvalId: params.approvalId,
      adminUserId: params.actor.userId,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (outcome.status === 'NOT_FOUND') {
      throw new NotFoundError('Archived approval request not found.');
    }
    if (outcome.status === 'CONFLICT') {
      throw new ConflictError(
        outcome.message ?? 'Cannot restore archived approval request due to active state conflict.',
      );
    }
    return {
      restoredApprovalId: params.approvalId,
      message: 'Approval application restored to active administrator records.',
    };
  }

  async listArchivedUsers(
    query: ListArchivedRecordsQuery,
  ): Promise<PaginatedResult<AdminArchivedUserItem> & { totalPages: number }> {
    if (!this.repository.listArchivedUsers) {
      throw new AppError({
        statusCode: 500,
        code: 'USER_ARCHIVE_UNSUPPORTED',
        message: 'Listing archived users is not supported.',
      });
    }
    const result = await this.repository.listArchivedUsers(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async archiveUser(params: {
    targetUserId: string;
    actor: AuthenticatedActor;
    input?: ArchiveRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ archivedUserId: string; message: string }> {
    if (!this.repository.archiveUser) {
      throw new AppError({
        statusCode: 500,
        code: 'USER_ARCHIVE_UNSUPPORTED',
        message: 'User data archiving is not supported.',
      });
    }
    const result = await this.repository.archiveUser({
      targetUserId: params.targetUserId,
      adminUserId: params.actor.userId,
      adminRole: params.actor.role,
      reason: params.input?.reason,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_ARCHIVE_FAILED',
      params.targetUserId,
    );

    if (committed.targetUser.firebaseUid && hasFirebaseAdminSdk(this.firebaseAuth)) {
      try {
        await this.firebaseAuth.updateUser(committed.targetUser.firebaseUid, { disabled: true });
        await this.firebaseAuth.revokeRefreshTokens(committed.targetUser.firebaseUid);
      } catch (error) {
        logger.warn('Failed disabling Firebase auth user after DB user archive', {
          userId: committed.targetUser.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return {
      archivedUserId: committed.targetUser.id,
      message:
        'User account archived reversibly while preserving messages, delivery attempts, recipients, consent logs, and audit history.',
    };
  }

  async restoreUser(params: {
    targetUserId: string;
    actor: AuthenticatedActor;
    input?: RestoreRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{
    restoredUserId: string;
    user: Extract<AdminTransitionResult, { status: 'OK' }>['targetUser'];
    message: string;
  }> {
    if (!this.repository.restoreUser) {
      throw new AppError({
        statusCode: 500,
        code: 'USER_RESTORE_UNSUPPORTED',
        message: 'User restoration is not supported.',
      });
    }
    const result = await this.repository.restoreUser({
      targetUserId: params.targetUserId,
      adminUserId: params.actor.userId,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });

    const committed = await this.assertTransitionResult(
      result,
      params.actor,
      'USER_RESTORE_FAILED',
      params.targetUserId,
    );

    if (committed.targetUser.firebaseUid && hasFirebaseAdminSdk(this.firebaseAuth)) {
      const keepFirebaseDisabled =
        committed.targetUser.accountStatus === 'SUSPENDED' ||
        committed.targetUser.accountStatus === 'REJECTED';
      try {
        await this.firebaseAuth.updateUser(committed.targetUser.firebaseUid, {
          disabled: keepFirebaseDisabled,
        });
      } catch (error) {
        logger.warn('Failed synchronizing Firebase auth state after DB user restore', {
          userId: committed.targetUser.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return {
      restoredUserId: committed.targetUser.id,
      user: committed.targetUser,
      message: `User account restored with preserved status '${committed.targetUser.accountStatus}'.`,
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

  async listArchivedScheduledMessages(
    query: ListArchivedRecordsQuery,
  ): Promise<PaginatedResult<AdminArchivedMessageItem> & { totalPages: number }> {
    if (!this.repository.listArchivedScheduledMessages) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Listing archived scheduled messages is not supported.',
      });
    }
    const result = await this.repository.listArchivedScheduledMessages(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async archiveScheduledMessage(params: {
    messageId: string;
    actor: AuthenticatedActor;
    input?: ArchiveRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ archivedMessageId: string; message: string }> {
    if (!this.repository.archiveScheduledMessageById) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Scheduled message archiving is not supported.',
      });
    }
    const outcome = await this.repository.archiveScheduledMessageById({
      messageId: params.messageId,
      adminUserId: params.actor.userId,
      reason: params.input?.reason,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (outcome.status === 'NOT_FOUND') {
      throw new NotFoundError('Scheduled message record not found or already archived.');
    }
    if (outcome.status === 'CONFLICT') {
      throw new ConflictError(
        outcome.message ?? 'Cannot archive scheduled message in its current state.',
      );
    }
    return {
      archivedMessageId: params.messageId,
      message:
        'Scheduled message archived from active view while permanently preserved in database.',
    };
  }

  async bulkArchiveScheduledMessages(params: {
    input: BulkArchiveMessagesInput;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ archivedCount: number; message: string }> {
    if (!this.repository.bulkArchiveScheduledMessages) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Bulk scheduled message archiving is not supported.',
      });
    }
    const result = await this.repository.bulkArchiveScheduledMessages({
      status: params.input.status,
      userId: params.input.userId,
      olderThanDays: params.input.olderThanDays,
      reason: params.input.reason,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    return {
      archivedCount: result.archivedCount,
      message: `Archived ${result.archivedCount} scheduled message(s) while preserving immutable history.`,
    };
  }

  async restoreScheduledMessage(params: {
    messageId: string;
    actor: AuthenticatedActor;
    input?: RestoreRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ restoredMessageId: string; message: string }> {
    if (!this.repository.restoreScheduledMessageById) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_MESSAGES_UNSUPPORTED',
        message: 'Scheduled message restoration is not supported.',
      });
    }
    const outcome = await this.repository.restoreScheduledMessageById({
      messageId: params.messageId,
      adminUserId: params.actor.userId,
      internalNote: params.input?.internalNote,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (outcome.status === 'NOT_FOUND') {
      throw new NotFoundError('Archived scheduled message not found.');
    }
    if (outcome.status === 'CONFLICT') {
      throw new ConflictError(
        outcome.message ?? 'Cannot restore archived message due to current queue or user state.',
      );
    }
    return {
      restoredMessageId: params.messageId,
      message:
        'Scheduled message restored to active history without triggering duplicate dispatch.',
    };
  }

  async listArchivedContacts(
    query: ListArchivedRecordsQuery,
  ): Promise<PaginatedResult<AdminArchivedContactItem> & { totalPages: number }> {
    if (!this.repository.listArchivedContacts) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_CONTACTS_UNSUPPORTED',
        message: 'Listing archived contacts is not supported.',
      });
    }
    const result = await this.repository.listArchivedContacts(query);
    return {
      ...result,
      totalPages: Math.max(1, Math.ceil(result.totalCount / result.pageSize)),
    };
  }

  async archiveContact(params: {
    contactId: string;
    actor: AuthenticatedActor;
    input?: ArchiveRecordBodyInput;
    meta: RequestMetaContext;
  }): Promise<{ contact: AdminArchivedContactItem; message: string }> {
    if (!this.repository.archiveContactById) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_CONTACTS_UNSUPPORTED',
        message: 'Contact archiving is not supported.',
      });
    }
    const contact = await this.repository.archiveContactById({
      contactId: params.contactId,
      adminUserId: params.actor.userId,
      reason: params.input?.reason,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (!contact) {
      throw new NotFoundError('Contact not found or already archived.');
    }
    return {
      contact,
      message: 'Contact archived while preserving recipients, messages, and consent history.',
    };
  }

  async restoreContact(params: {
    contactId: string;
    actor: AuthenticatedActor;
    meta: RequestMetaContext;
  }): Promise<{ contact: AdminArchivedContactItem; message: string }> {
    if (!this.repository.restoreContactById) {
      throw new AppError({
        statusCode: 500,
        code: 'ADMIN_CONTACTS_UNSUPPORTED',
        message: 'Contact restoration is not supported.',
      });
    }
    const contact = await this.repository.restoreContactById({
      contactId: params.contactId,
      adminUserId: params.actor.userId,
      requestId: params.meta.requestId,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
    });
    if (!contact) {
      throw new NotFoundError('Archived contact not found.');
    }
    return {
      contact,
      message: 'Contact restored cleanly with original consent and history preserved.',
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
    dedupeKey?: string;
    relatedEntityType?: string;
    relatedEntityId?: string;
  }): Promise<EmailDeliverySummary> {
    try {
      if (this.emailSender === defaultBrevoSender && env.DATABASE_URL && env.NODE_ENV !== 'test') {
        const delivery = await defaultEmailOutboxService.enqueueAndDeliver({
          userId: params.userId,
          recipientEmail: params.email,
          recipientName: params.fullName,
          category: params.category,
          subject: params.template.subject,
          htmlContent: params.template.htmlContent,
          textContent: params.template.textContent,
          dedupeKey: params.dedupeKey,
          relatedEntityType: params.relatedEntityType,
          relatedEntityId: params.relatedEntityId,
        });
        return {
          status: delivery.status,
          sent: delivery.status === 'SENT',
          errorMessage: delivery.errorMessage,
        };
      }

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
          relatedEntityType: params.relatedEntityType,
          relatedEntityId: params.relatedEntityId,
          dedupeKey: params.dedupeKey,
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
          relatedEntityType: params.relatedEntityType,
          relatedEntityId: params.relatedEntityId,
          dedupeKey: params.dedupeKey,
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
