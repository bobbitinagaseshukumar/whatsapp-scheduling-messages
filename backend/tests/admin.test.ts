import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
  TransactionalEmailRequest,
} from '../src/integrations/brevo/brevoClient';
import type {
  FirebaseAuthProvider,
  FirebaseDecodedIdToken,
} from '../src/integrations/firebase/firebaseAdminClient';
import type {
  AccountStatusHistoryItem,
  AdminApprovalItem,
  AdminAuditLogItem,
  AdminDashboardStats,
  AdminRepository,
  AdminScheduledMessageItem,
  AdminTransitionResult,
  AdminUserDetails,
  AdminUserListItem,
  AuditLoggingSetting,
} from '../src/repositories/admin.repository';
import type {
  AdminLoginOtpRecord,
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  EmailVerificationOtpRecord,
  FirebaseUidLinkOutcome,
  OtpVerificationConsumeOutcome,
  PasswordResetOtpRecord,
  SessionWithUserRecord,
  UserSessionRecord,
} from '../src/repositories/auth.repository';
import type { PaginatedResult } from '../src/repositories/base.repository';
import { AdminService } from '../src/services/admin.service';
import { AuthService } from '../src/services/auth.service';
import { ACCOUNT_STATUSES, type AccountStatus } from '../src/types/accountStatus';
import type { UserRole } from '../src/types/roles';
import { hashPassword } from '../src/utils/crypto';

class InMemoryPlatformStore implements AuthRepository, AdminRepository {
  public users: AuthUserRecord[] = [];
  public approvals: AdminApprovalItem[] = [];
  public statusHistory: Array<AccountStatusHistoryItem & { userId: string }> = [];
  public auditLogs: AdminAuditLogItem[] = [];
  public emailOtps: EmailVerificationOtpRecord[] = [];
  public resetOtps: PasswordResetOtpRecord[] = [];
  public adminLoginOtps: AdminLoginOtpRecord[] = [];
  public sessions: UserSessionRecord[] = [];
  public emailLogs: EmailDeliveryLogInput[] = [];
  public scheduledMessages: AdminScheduledMessageItem[] = [];
  public contactConsentEvents: Array<{ id: string; userId: string }> = [];
  public auditLoggingEnabled = true;
  public auditLoggingUpdatedAt: Date | null = null;

  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }

  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }

  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    const user: AuthUserRecord = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      fullName: params.fullName,
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
      emailVerified: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    };
    this.users.push(user);
    const verificationId = crypto.randomUUID();
    this.emailOtps.push({
      id: verificationId,
      userId: user.id,
      email: user.email,
      otpHash: params.buildOtpHash(user.id),
      attempts: 0,
      maxAttempts: params.otpMaxAttempts,
      expiresAt: params.otpExpiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return { user, verificationId };
  }

  async getLatestEmailVerification(userId: string) {
    const list = this.emailOtps.filter((o) => o.userId === userId);
    return list[list.length - 1] ?? null;
  }
  async countRecentEmailVerifications(userId: string, since: Date) {
    return this.emailOtps.filter((o) => o.userId === userId && o.createdAt >= since).length;
  }
  async issueEmailVerificationOtp() {
    return crypto.randomUUID();
  }
  async invalidateEmailVerificationById() {}
  async verifyEmailOtpAndTransitionToPendingApproval(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
    updateLastLogin?: boolean;
  }): Promise<UserSessionRecord> {
    const session: UserSessionRecord = {
      id: params.id ?? crypto.randomUUID(),
      userId: params.userId,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      idleExpiresAt: params.idleExpiresAt,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: new Date(),
    };
    this.sessions.push(session);
    if (params.updateLastLogin) {
      const user = this.users.find((u) => u.id === params.userId);
      if (user) user.lastLoginAt = new Date();
    }
    return session;
  }

  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const session = this.sessions.find(
      (s) =>
        s.tokenHash === tokenHash &&
        !s.revokedAt &&
        s.expiresAt.getTime() > Date.now() &&
        s.idleExpiresAt.getTime() > Date.now(),
    );
    if (!session) return null;
    const user = await this.findActiveUserById(session.userId);
    if (!user) return null;
    return { session, user };
  }

  async touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date) {
    const s = this.sessions.find((item) => item.id === sessionId);
    if (s) s.idleExpiresAt = newIdleExpiresAt;
  }

  async revokeSessionById(sessionId: string, actorUserId: string) {
    const s = this.sessions.find((item) => item.id === sessionId && item.userId === actorUserId);
    if (s) s.revokedAt = new Date();
  }

  async revokeAllUserSessions(userId: string) {
    for (const s of this.sessions) {
      if (s.userId === userId && !s.revokedAt) s.revokedAt = new Date();
    }
  }

  async getLatestPasswordResetOtp() {
    return null;
  }
  async countRecentPasswordResetOtps() {
    return 0;
  }
  async issuePasswordResetOtp() {
    return crypto.randomUUID();
  }
  async invalidatePasswordResetById() {}
  async verifyPasswordResetOtpAndChangePassword(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    this.emailLogs.push(input);
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    if (!this.auditLoggingEnabled) {
      return;
    }
    const actor = input.actorUserId ? this.users.find((u) => u.id === input.actorUserId) : null;
    const target = input.targetUserId ? this.users.find((u) => u.id === input.targetUserId) : null;
    this.auditLogs.unshift({
      id: crypto.randomUUID(),
      actorUserId: input.actorUserId,
      actorName: actor?.fullName ?? null,
      actorEmail: actor?.email ?? null,
      targetUserId: input.targetUserId,
      targetName: target?.fullName ?? null,
      targetEmail: target?.email ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: input.metadata ?? {},
      requestId: input.requestId ?? null,
      createdAt: new Date(),
    });
  }

  async findActiveUserByFirebaseUid(firebaseUid: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.firebaseUid === firebaseUid && !u.deletedAt) ?? null;
  }

  async linkFirebaseUid(params: {
    userId: string;
    firebaseUid: string;
    authProvider?: 'LOCAL' | 'FIREBASE' | 'HYBRID';
  }): Promise<FirebaseUidLinkOutcome> {
    const user = this.users.find((u) => u.id === params.userId && !u.deletedAt);
    if (!user) return 'NOT_FOUND';
    if (user.firebaseUid === params.firebaseUid) return 'ALREADY_LINKED_SAME';
    if (user.firebaseUid && user.firebaseUid !== params.firebaseUid) return 'CONFLICT';
    user.firebaseUid = params.firebaseUid;
    if (params.authProvider) user.authProvider = params.authProvider;
    return 'LINKED';
  }

  async createGooglePendingApprovalUser(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
  }): Promise<AuthUserRecord> {
    const user: AuthUserRecord = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: null,
      firebaseUid: params.firebaseUid,
      authProvider: 'FIREBASE',
      fullName: params.fullName,
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.PENDING_APPROVAL,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    };
    this.users.push(user);
    this.approvals.unshift({
      approvalId: crypto.randomUUID(),
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      emailVerified: true,
      emailVerifiedAt: user.emailVerifiedAt,
      accountStatus: 'PENDING_APPROVAL',
      approvalStatus: 'PENDING',
      reviewedBy: null,
      reviewedByName: null,
      decisionReason: null,
      internalNote: null,
      submittedAt: new Date(),
      reviewedAt: null,
      registeredAt: user.createdAt,
    });
    return user;
  }

  async listActiveAdminRecipients(): Promise<
    Array<{ id: string; email: string; fullName: string }>
  > {
    return this.users
      .filter(
        (u) =>
          !u.deletedAt &&
          u.accountStatus === 'APPROVED' &&
          (u.role === 'ADMIN' || u.role === 'SUPER_ADMIN'),
      )
      .map((u) => ({ id: u.id, email: u.email, fullName: u.fullName }));
  }

  async getLatestAdminLoginOtp(userId: string): Promise<AdminLoginOtpRecord | null> {
    const list = this.adminLoginOtps.filter((o) => o.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentAdminLoginOtps(userId: string, since: Date): Promise<number> {
    return this.adminLoginOtps.filter(
      (o) => o.userId === userId && o.createdAt >= since && !o.invalidatedAt,
    ).length;
  }

  async issueAdminLoginOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    requestId?: string | null;
  }): Promise<string> {
    for (const row of this.adminLoginOtps) {
      if (row.userId === params.userId && !row.consumedAt && !row.invalidatedAt) {
        row.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.adminLoginOtps.push({
      id,
      userId: params.userId,
      otpHash: params.otpHash,
      attempts: 0,
      maxAttempts: params.maxAttempts,
      expiresAt: params.expiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    await this.recordAuditLog({
      actorUserId: params.userId,
      targetUserId: params.userId,
      action: 'ADMIN_LOGIN_OTP_REQUESTED',
      entityType: 'admin_login_otps',
      entityId: id,
      requestId: params.requestId,
    });
    return id;
  }

  async invalidateAdminLoginOtpById(otpId: string): Promise<void> {
    const row = this.adminLoginOtps.find((o) => o.id === otpId);
    if (row && !row.consumedAt && !row.invalidatedAt) {
      row.invalidatedAt = new Date();
    }
  }

  async verifyAdminLoginOtpAndConsume(params: {
    userId: string;
    challengeId: string;
    verifyHash: (expectedHash: string) => boolean;
  }): Promise<OtpVerificationConsumeOutcome> {
    const row = this.adminLoginOtps.find(
      (o) =>
        o.id === params.challengeId &&
        o.userId === params.userId &&
        !o.consumedAt &&
        !o.invalidatedAt,
    );
    if (!row) return { status: 'NOT_FOUND' };
    if (row.attempts >= row.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (row.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };
    if (!params.verifyHash(row.otpHash)) {
      row.attempts += 1;
      if (row.attempts >= row.maxAttempts) row.invalidatedAt = new Date();
      return { status: row.attempts >= row.maxAttempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE' };
    }
    row.consumedAt = new Date();
    const user = await this.findActiveUserById(params.userId);
    return { status: 'VERIFIED', user: user ?? undefined };
  }

  // AdminRepository methods
  async getDashboardStats(): Promise<AdminDashboardStats> {
    return {
      totalUsers: this.users.length,
      emailVerificationPending: this.users.filter(
        (u) => u.accountStatus === 'EMAIL_VERIFICATION_PENDING',
      ).length,
      pendingApproval: this.users.filter((u) => u.accountStatus === 'PENDING_APPROVAL').length,
      approvedUsers: this.users.filter((u) => u.accountStatus === 'APPROVED').length,
      rejectedUsers: this.users.filter((u) => u.accountStatus === 'REJECTED').length,
      suspendedUsers: this.users.filter((u) => u.accountStatus === 'SUSPENDED').length,
    };
  }

  async listApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminApprovalItem>> {
    const filtered = this.approvals.filter((item) => {
      if (params.status !== 'ALL' && item.approvalStatus !== params.status) return false;
      if (params.search) {
        const q = params.search.toLowerCase();
        return (
          item.fullName.toLowerCase().includes(q) ||
          item.email.toLowerCase().includes(q) ||
          item.userId.toLowerCase().includes(q)
        );
      }
      return true;
    });
    const offset = (params.page - 1) * params.pageSize;
    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount: filtered.length,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getApprovalById(approvalId: string): Promise<AdminApprovalItem | null> {
    return this.approvals.find((a) => a.approvalId === approvalId) ?? null;
  }

  async approvePendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
  }): Promise<AdminTransitionResult> {
    const approval = this.approvals.find((a) => a.approvalId === params.approvalId);
    if (!approval) return { status: 'NOT_FOUND' };
    if (approval.userId === params.adminUserId) return { status: 'SELF_ACTION_FORBIDDEN' };

    const user = this.users.find((u) => u.id === approval.userId);
    if (!user) return { status: 'NOT_FOUND' };
    if (
      approval.approvalStatus !== 'PENDING' ||
      user.accountStatus !== 'PENDING_APPROVAL' ||
      !user.emailVerified
    ) {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: `Cannot approve account in status '${user.accountStatus}'`,
      };
    }

    const admin = this.users.find((u) => u.id === params.adminUserId);
    user.accountStatus = 'APPROVED';
    approval.approvalStatus = 'APPROVED';
    approval.accountStatus = 'APPROVED';
    approval.reviewedBy = params.adminUserId;
    approval.reviewedByName = admin?.fullName ?? null;
    approval.internalNote = params.internalNote ?? null;
    approval.reviewedAt = new Date();

    this.statusHistory.unshift({
      id: crypto.randomUUID(),
      userId: user.id,
      previousStatus: 'PENDING_APPROVAL',
      newStatus: 'APPROVED',
      changedBy: params.adminUserId,
      changedByName: admin?.fullName ?? null,
      reason: null,
      internalNote: params.internalNote ?? null,
      createdAt: new Date(),
    });

    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: user.id,
      action: 'USER_APPROVED',
      entityType: 'approval_requests',
      entityId: approval.approvalId,
      metadata: { previousStatus: 'PENDING_APPROVAL', newStatus: 'APPROVED' },
      requestId: params.requestId,
    });

    return {
      status: 'OK',
      approvalId: approval.approvalId,
      targetUser: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        accountStatus: 'APPROVED',
      },
    };
  }

  async rejectPendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
  }): Promise<AdminTransitionResult> {
    const approval = this.approvals.find((a) => a.approvalId === params.approvalId);
    if (!approval) return { status: 'NOT_FOUND' };
    if (approval.userId === params.adminUserId) return { status: 'SELF_ACTION_FORBIDDEN' };

    const user = this.users.find((u) => u.id === approval.userId);
    if (!user) return { status: 'NOT_FOUND' };
    if (approval.approvalStatus !== 'PENDING' || user.accountStatus !== 'PENDING_APPROVAL') {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: `Cannot reject account in status '${user.accountStatus}'`,
      };
    }

    const admin = this.users.find((u) => u.id === params.adminUserId);
    user.accountStatus = 'REJECTED';
    approval.approvalStatus = 'REJECTED';
    approval.accountStatus = 'REJECTED';
    approval.reviewedBy = params.adminUserId;
    approval.reviewedByName = admin?.fullName ?? null;
    approval.decisionReason = params.reason;
    approval.internalNote = params.internalNote ?? null;
    approval.reviewedAt = new Date();
    await this.revokeAllUserSessions(user.id);

    this.statusHistory.unshift({
      id: crypto.randomUUID(),
      userId: user.id,
      previousStatus: 'PENDING_APPROVAL',
      newStatus: 'REJECTED',
      changedBy: params.adminUserId,
      changedByName: admin?.fullName ?? null,
      reason: params.reason,
      internalNote: params.internalNote ?? null,
      createdAt: new Date(),
    });

    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: user.id,
      action: 'USER_REJECTED',
      entityType: 'approval_requests',
      entityId: approval.approvalId,
      metadata: { reason: params.reason },
      requestId: params.requestId,
    });

    return {
      status: 'OK',
      approvalId: approval.approvalId,
      targetUser: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        accountStatus: 'REJECTED',
      },
    };
  }

  async listUsers(params: {
    status: 'ALL' | AccountStatus;
    search?: string;
    sortBy: 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminUserListItem>> {
    const filtered = this.users.filter((u) => {
      if (params.status !== 'ALL' && u.accountStatus !== params.status) return false;
      if (params.search) {
        const q = params.search.toLowerCase();
        return (
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (params.sortBy === 'oldest') return a.createdAt.getTime() - b.createdAt.getTime();
      if (params.sortBy === 'name') return a.fullName.localeCompare(b.fullName);
      if (params.sortBy === 'status') return a.accountStatus.localeCompare(b.accountStatus);
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

    const offset = (params.page - 1) * params.pageSize;
    return {
      items: sorted.slice(offset, offset + params.pageSize).map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        emailVerified: u.emailVerified,
        accountStatus: u.accountStatus,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        updatedAt: u.createdAt,
      })),
      totalCount: sorted.length,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getUserDetails(userId: string): Promise<AdminUserDetails | null> {
    const user = this.users.find((u) => u.id === userId && !u.deletedAt);
    if (!user) return null;
    const approvalHistory = this.approvals.filter((a) => a.userId === userId);
    const activePending = approvalHistory.find((a) => a.approvalStatus === 'PENDING');
    return {
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        roles: [user.role],
        emailVerified: user.emailVerified,
        emailVerifiedAt: user.emailVerifiedAt,
        accountStatus: user.accountStatus,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.createdAt,
        timezone: 'UTC',
        activePendingApprovalId: activePending?.approvalId ?? null,
      },
      approvalHistory,
      statusHistory: this.statusHistory.filter((h) => h.userId === userId),
      recentActivity: this.auditLogs.filter((l) => l.targetUserId === userId),
    };
  }

  async suspendUser(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
  }): Promise<AdminTransitionResult> {
    if (params.targetUserId === params.adminUserId) return { status: 'SELF_ACTION_FORBIDDEN' };
    const user = this.users.find((u) => u.id === params.targetUserId);
    if (!user) return { status: 'NOT_FOUND' };
    if (user.role === 'SUPER_ADMIN') return { status: 'FORBIDDEN_TARGET_ROLE' };
    if (user.role === 'ADMIN' && params.adminRole !== 'SUPER_ADMIN') {
      return { status: 'FORBIDDEN_TARGET_ROLE' };
    }
    if (user.accountStatus !== 'APPROVED') {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: `Only APPROVED accounts can be suspended`,
      };
    }

    const admin = this.users.find((u) => u.id === params.adminUserId);
    user.accountStatus = 'SUSPENDED';
    await this.revokeAllUserSessions(user.id);
    for (const msg of this.scheduledMessages) {
      if (msg.userId === user.id && (msg.status === 'SCHEDULED' || msg.status === 'PROCESSING')) {
        msg.status = 'CANCELLED';
        msg.failureReason =
          'Cancelled automatically because user account was suspended by an administrator.';
      }
    }
    this.statusHistory.unshift({
      id: crypto.randomUUID(),
      userId: user.id,
      previousStatus: 'APPROVED',
      newStatus: 'SUSPENDED',
      changedBy: params.adminUserId,
      changedByName: admin?.fullName ?? null,
      reason: params.reason,
      internalNote: params.internalNote ?? null,
      createdAt: new Date(),
    });
    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: user.id,
      action: 'USER_SUSPENDED',
      entityType: 'users',
      entityId: user.id,
      metadata: { reason: params.reason, sessionsRevoked: true },
      requestId: params.requestId,
    });

    return {
      status: 'OK',
      targetUser: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        accountStatus: 'SUSPENDED',
      },
    };
  }

  async reactivateUser(params: {
    targetUserId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
  }): Promise<AdminTransitionResult> {
    if (params.targetUserId === params.adminUserId) return { status: 'SELF_ACTION_FORBIDDEN' };
    const user = this.users.find((u) => u.id === params.targetUserId);
    if (!user) return { status: 'NOT_FOUND' };
    if (user.accountStatus !== 'SUSPENDED') {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: `Only SUSPENDED accounts can be reactivated`,
      };
    }

    const latestApproval = this.approvals.find((a) => a.userId === user.id);
    if (latestApproval?.approvalStatus === 'REJECTED') {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: 'Rejected users cannot be reactivated.',
      };
    }

    const admin = this.users.find((u) => u.id === params.adminUserId);
    user.accountStatus = 'APPROVED';
    this.statusHistory.unshift({
      id: crypto.randomUUID(),
      userId: user.id,
      previousStatus: 'SUSPENDED',
      newStatus: 'APPROVED',
      changedBy: params.adminUserId,
      changedByName: admin?.fullName ?? null,
      reason: null,
      internalNote: params.internalNote ?? null,
      createdAt: new Date(),
    });
    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: user.id,
      action: 'USER_REACTIVATED',
      entityType: 'users',
      entityId: user.id,
      requestId: params.requestId,
    });

    return {
      status: 'OK',
      targetUser: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        accountStatus: 'APPROVED',
      },
    };
  }

  async listAuditLogs(params: {
    action?: string;
    actorUserId?: string;
    targetUserId?: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminAuditLogItem>> {
    const filtered = this.auditLogs.filter((l) => {
      if (params.action && l.action !== params.action) return false;
      if (params.actorUserId && l.actorUserId !== params.actorUserId) return false;
      if (params.targetUserId && l.targetUserId !== params.targetUserId) return false;
      if (params.search) {
        const q = params.search.toLowerCase();
        return (
          l.action.toLowerCase().includes(q) ||
          (l.actorName ?? '').toLowerCase().includes(q) ||
          (l.targetName ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    const offset = (params.page - 1) * params.pageSize;
    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount: filtered.length,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getAuditLoggingSetting(): Promise<AuditLoggingSetting> {
    return {
      enabled: this.auditLoggingEnabled,
      updatedAt: this.auditLoggingUpdatedAt,
    };
  }

  async setAuditLoggingEnabled(params: {
    enabled: boolean;
    adminUserId: string;
    requestId?: string | null;
  }): Promise<AuditLoggingSetting> {
    this.auditLoggingEnabled = params.enabled;
    this.auditLoggingUpdatedAt = new Date();
    const actor = this.users.find((u) => u.id === params.adminUserId);
    this.auditLogs.unshift({
      id: crypto.randomUUID(),
      actorUserId: params.adminUserId,
      actorName: actor?.fullName ?? null,
      actorEmail: actor?.email ?? null,
      targetUserId: null,
      targetName: null,
      targetEmail: null,
      action: params.enabled ? 'ADMIN_AUDIT_LOGGING_ENABLED' : 'ADMIN_AUDIT_LOGGING_BLOCKED',
      entityType: 'platform_settings',
      entityId: null,
      metadata: { enabled: params.enabled },
      requestId: params.requestId ?? null,
      createdAt: new Date(),
    });
    return { enabled: this.auditLoggingEnabled, updatedAt: this.auditLoggingUpdatedAt };
  }

  async deleteAuditLogById(params: { logId: string }): Promise<boolean> {
    const before = this.auditLogs.length;
    this.auditLogs = this.auditLogs.filter((l) => l.id !== params.logId);
    return this.auditLogs.length < before;
  }

  async purgeAuditLogs(params: {
    action?: string;
    olderThanDays?: number;
  }): Promise<{ deletedCount: number }> {
    const cutoff =
      params.olderThanDays !== undefined ? Date.now() - params.olderThanDays * 24 * 3600_000 : null;
    const before = this.auditLogs.length;
    this.auditLogs = this.auditLogs.filter((l) => {
      const actionMatch = params.action ? l.action === params.action : true;
      const ageMatch = cutoff !== null ? l.createdAt.getTime() < cutoff : true;
      return !(actionMatch && ageMatch);
    });
    return { deletedCount: before - this.auditLogs.length };
  }

  async deleteApprovalById(params: {
    approvalId: string;
    adminUserId: string;
    requestId?: string | null;
  }): Promise<boolean> {
    const target = this.approvals.find((a) => a.approvalId === params.approvalId);
    if (!target) return false;
    this.approvals = this.approvals.filter((a) => a.approvalId !== params.approvalId);
    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: target.userId,
      action: 'ADMIN_APPROVAL_RECORD_DELETED',
      entityType: 'approval_requests',
      entityId: target.approvalId,
      requestId: params.requestId,
    });
    return true;
  }

  async purgeApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    adminUserId: string;
    requestId?: string | null;
  }): Promise<{ deletedCount: number }> {
    const before = this.approvals.length;
    this.approvals = this.approvals.filter((a) => {
      if (params.status === 'ALL') return false;
      if (params.status === 'REVIEWED') {
        return a.approvalStatus !== 'APPROVED' && a.approvalStatus !== 'REJECTED';
      }
      return a.approvalStatus !== params.status;
    });
    const deletedCount = before - this.approvals.length;
    if (deletedCount > 0) {
      await this.recordAuditLog({
        actorUserId: params.adminUserId,
        targetUserId: null,
        action: 'ADMIN_APPROVAL_RECORDS_PURGED',
        entityType: 'approval_requests',
        entityId: null,
        metadata: { filterStatus: params.status, deletedCount },
        requestId: params.requestId,
      });
    }
    return { deletedCount };
  }

  async deleteUserPermanently(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    requestId?: string | null;
  }): Promise<AdminTransitionResult> {
    if (params.targetUserId === params.adminUserId) return { status: 'SELF_ACTION_FORBIDDEN' };
    const user = this.users.find((u) => u.id === params.targetUserId);
    if (!user) return { status: 'NOT_FOUND' };
    if (user.role === 'SUPER_ADMIN') return { status: 'FORBIDDEN_TARGET_ROLE' };
    if (user.role === 'ADMIN' && params.adminRole !== 'SUPER_ADMIN') {
      return { status: 'FORBIDDEN_TARGET_ROLE' };
    }
    if (user.accountStatus === 'APPROVED') {
      return {
        status: 'INVALID_STATE',
        currentStatus: user.accountStatus,
        message: 'Suspend/block an active APPROVED user before permanently deleting their data.',
      };
    }

    this.users = this.users.filter((u) => u.id !== user.id);
    this.approvals = this.approvals.filter((a) => a.userId !== user.id);
    this.statusHistory = this.statusHistory.filter((h) => h.userId !== user.id);
    this.sessions = this.sessions.filter((s) => s.userId !== user.id);
    this.scheduledMessages = this.scheduledMessages.filter((m) => m.userId !== user.id);
    this.contactConsentEvents = this.contactConsentEvents.filter((c) => c.userId !== user.id);
    this.emailLogs = this.emailLogs.filter((e) => e.userId !== user.id);
    this.auditLogs = this.auditLogs.filter(
      (l) => l.targetUserId !== user.id && l.actorUserId !== user.id,
    );

    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: null,
      action: 'USER_DATA_PURGED',
      entityType: 'users',
      entityId: user.id,
      metadata: { previousStatus: user.accountStatus },
      requestId: params.requestId,
    });

    return {
      status: 'OK',
      targetUser: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        accountStatus: user.accountStatus,
        firebaseUid: user.firebaseUid ?? null,
      },
    };
  }

  async listAllScheduledMessages(params: {
    status?: string;
    search?: string;
    userId?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminScheduledMessageItem>> {
    const filtered = this.scheduledMessages.filter((m) => {
      if (params.status && params.status !== 'ALL' && m.status !== params.status) return false;
      if (params.userId && m.userId !== params.userId) return false;
      if (params.search) {
        const q = params.search.toLowerCase();
        return (
          m.recipientName.toLowerCase().includes(q) ||
          m.recipientPhoneE164.toLowerCase().includes(q) ||
          m.renderedBody.toLowerCase().includes(q) ||
          m.userEmail.toLowerCase().includes(q)
        );
      }
      return true;
    });
    const offset = (params.page - 1) * params.pageSize;
    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount: filtered.length,
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async deleteScheduledMessageById(params: {
    messageId: string;
    adminUserId: string;
    requestId?: string | null;
  }): Promise<boolean> {
    const msg = this.scheduledMessages.find((m) => m.id === params.messageId);
    if (!msg) return false;
    this.scheduledMessages = this.scheduledMessages.filter((m) => m.id !== params.messageId);
    await this.recordAuditLog({
      actorUserId: params.adminUserId,
      targetUserId: msg.userId,
      action: 'ADMIN_SCHEDULED_MESSAGE_DELETED',
      entityType: 'scheduled_messages',
      entityId: msg.id,
      requestId: params.requestId,
    });
    return true;
  }

  async purgeScheduledMessages(params: {
    status: string;
    userId?: string;
    olderThanDays?: number;
    adminUserId: string;
    requestId?: string | null;
  }): Promise<{ deletedCount: number }> {
    const cutoff =
      params.olderThanDays !== undefined ? Date.now() - params.olderThanDays * 24 * 3600_000 : null;
    const before = this.scheduledMessages.length;
    this.scheduledMessages = this.scheduledMessages.filter((m) => {
      if (m.status === 'PROCESSING') return true;
      const statusMatch =
        params.status && params.status !== 'ALL' ? m.status === params.status : true;
      const userMatch = params.userId ? m.userId === params.userId : true;
      const ageMatch = cutoff !== null ? m.createdAt.getTime() < cutoff : true;
      return !(statusMatch && userMatch && ageMatch);
    });
    const deletedCount = before - this.scheduledMessages.length;
    if (deletedCount > 0) {
      await this.recordAuditLog({
        actorUserId: params.adminUserId,
        targetUserId: params.userId ?? null,
        action: 'ADMIN_SCHEDULED_MESSAGES_PURGED',
        entityType: 'scheduled_messages',
        entityId: null,
        metadata: { filterStatus: params.status, deletedCount },
        requestId: params.requestId,
      });
    }
    return { deletedCount };
  }
}

class MockBrevoSender implements BrevoEmailSender {
  public sent: TransactionalEmailRequest[] = [];
  public failNext = false;

  async sendEmail(req: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('Simulated Brevo outage');
    }
    this.sent.push(req);
    return { status: 'SENT', messageId: `admin-msg-${this.sent.length}` };
  }
}

class MockFirebaseProvider implements FirebaseAuthProvider {
  public tokenPayloads: Record<string, FirebaseDecodedIdToken> = {};

  isConfigured(): boolean {
    return true;
  }
  hasPasswordVerificationSupport(): boolean {
    return false;
  }
  async verifyIdToken(idToken: string): Promise<FirebaseDecodedIdToken> {
    const found = this.tokenPayloads[idToken];
    if (!found) throw new Error('Invalid mock Firebase token');
    return found;
  }
  async getUserByUid() {
    return null;
  }
  async getUserByEmail() {
    return null;
  }
  async createUser() {
    return { uid: 'fb-created', email: 'created@test.com', emailVerified: false, disabled: false };
  }
  async updateUser() {
    return { uid: 'fb-updated', email: 'updated@test.com', emailVerified: true, disabled: false };
  }
  async deleteUser() {}
  async revokeRefreshTokens() {}
  async verifyPasswordWithRestApi() {
    return false;
  }
}

const ADMIN_PASS = 'AdminStrong!123';
const USER_PASS = 'UserStrong!123';

async function createSeededAdminHarness() {
  const store = new InMemoryPlatformStore();
  const brevo = new MockBrevoSender();
  const firebaseAuth = new MockFirebaseProvider();
  const authService = new AuthService({
    repository: store,
    emailSender: brevo,
    firebaseAuth,
  });
  const adminService = new AdminService({
    repository: store,
    emailSender: brevo,
    authService,
    firebaseAuth,
  });
  const app = createApp({ authService, adminService });

  const adminHash = await hashPassword(ADMIN_PASS);
  const userHash = await hashPassword(USER_PASS);

  const adminUser: AuthUserRecord = {
    id: crypto.randomUUID(),
    email: 'admin@platform.test',
    passwordHash: adminHash,
    fullName: 'Chief Admin',
    role: 'ADMIN',
    accountStatus: ACCOUNT_STATUSES.APPROVED,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: null,
    deletedAt: null,
    createdAt: new Date(),
  };

  const approvedUser: AuthUserRecord = {
    id: crypto.randomUUID(),
    email: 'approved.user@platform.test',
    passwordHash: userHash,
    fullName: 'Approved Member',
    role: 'USER',
    accountStatus: ACCOUNT_STATUSES.APPROVED,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: null,
    deletedAt: null,
    createdAt: new Date(),
  };

  const pendingUser: AuthUserRecord = {
    id: crypto.randomUUID(),
    email: 'pending.user@platform.test',
    passwordHash: userHash,
    fullName: 'Pending Applicant',
    role: 'USER',
    accountStatus: ACCOUNT_STATUSES.PENDING_APPROVAL,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: null,
    deletedAt: new Date(),
    createdAt: new Date(),
  };

  const pendingApprovalId = crypto.randomUUID();
  store.users.push(adminUser, approvedUser, pendingUser);
  store.approvals.push({
    approvalId: pendingApprovalId,
    userId: pendingUser.id,
    fullName: pendingUser.fullName,
    email: pendingUser.email,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    accountStatus: 'PENDING_APPROVAL',
    approvalStatus: 'PENDING',
    reviewedBy: null,
    reviewedByName: null,
    decisionReason: null,
    internalNote: null,
    submittedAt: new Date(),
    reviewedAt: null,
    registeredAt: new Date(),
  });

  return {
    store,
    brevo,
    firebaseAuth,
    app,
    adminUser,
    approvedUser,
    pendingUser,
    pendingApprovalId,
  };
}

function extractLatestOtp(brevo: MockBrevoSender, category: string, toEmail: string): string {
  const email = [...brevo.sent]
    .reverse()
    .find((m) => m.category === category && m.toEmail.toLowerCase() === toEmail.toLowerCase());
  const match = email?.textContent.match(/\b(\d{6})\b/);
  if (!match?.[1]) {
    throw new Error(`Expected 6-digit OTP in ${category} email for ${toEmail}`);
  }
  return match[1];
}

async function loginAsAdminWithOtp(
  app: ReturnType<typeof createApp>,
  brevo: MockBrevoSender,
  email: string,
  password: string,
) {
  const adminAgent = request.agent(app);
  const loginRes = await adminAgent.post('/api/v1/admin/auth/login').send({
    email,
    password,
  });
  expect(loginRes.status).toBe(200);
  expect(loginRes.body.data.authenticated).toBe(false);
  expect(loginRes.body.data.otpRequired).toBe(true);

  // Without completing OTP, Admin Portal APIs MUST remain strictly blocked (401)
  expect((await adminAgent.get('/api/v1/admin/dashboard/stats')).status).toBe(401);

  const otp = extractLatestOtp(brevo, 'ADMIN_LOGIN_OTP', email);
  const verifyRes = await adminAgent.post('/api/v1/admin/auth/verify-login-otp').send({
    challengeToken: loginRes.body.data.challengeToken,
    otp,
  });
  expect(verifyRes.status).toBe(200);
  expect(verifyRes.body.data.authenticated).toBe(true);

  return {
    adminAgent,
    csrfToken: verifyRes.body.data.csrfToken as string,
  };
}

describe('Admin Authentication, Approvals, User Management & Audit (Prompt 04/10)', () => {
  it('blocks unauthenticated and ordinary approved users from admin login and admin APIs', async () => {
    const { app, approvedUser } = await createSeededAdminHarness();

    expect((await request(app).get('/api/v1/admin/dashboard/stats')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/approvals')).status).toBe(401);

    // Ordinary user cannot log into /api/v1/admin/auth/login
    const nonAdminPortalLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: approvedUser.email,
      password: USER_PASS,
    });
    expect(nonAdminPortalLogin.status).toBe(403);

    // Ordinary user logged into normal /auth/login still cannot access /admin/*
    const userAgent = request.agent(app);
    await userAgent.post('/api/v1/auth/login').send({
      email: approvedUser.email,
      password: USER_PASS,
    });
    expect((await userAgent.get('/api/v1/admin/dashboard/stats')).status).toBe(403);
    expect((await userAgent.get(`/api/v1/admin/users/${approvedUser.id}`)).status).toBe(403);
    expect((await userAgent.get('/api/v1/admin/audit-logs')).status).toBe(403);
  });

  it('enforces mandatory OTP on admin password and Google login, alerts admins on new signup, and sends messaging-ready approval mail', async () => {
    const {
      app,
      store,
      brevo,
      firebaseAuth,
      adminUser,
      approvedUser,
      pendingUser,
      pendingApprovalId,
    } = await createSeededAdminHarness();

    // 1. Admin Google Sign-In ALSO requires OTP before session cookie is issued
    firebaseAuth.tokenPayloads['google-admin-id-token-12345'] = {
      uid: 'fb-admin-google-uid',
      email: adminUser.email,
      emailVerified: true,
      name: adminUser.fullName,
    };
    const googleAgent = request.agent(app);
    const googleChallengeRes = await googleAgent.post('/api/v1/admin/auth/google').send({
      firebaseIdToken: 'google-admin-id-token-12345',
    });
    expect(googleChallengeRes.status).toBe(200);
    expect(googleChallengeRes.body.data.otpRequired).toBe(true);
    expect((await googleAgent.get('/api/v1/admin/dashboard/stats')).status).toBe(401);

    // Wrong OTP is rejected
    const wrongOtpRes = await googleAgent.post('/api/v1/admin/auth/verify-login-otp').send({
      challengeToken: googleChallengeRes.body.data.challengeToken,
      otp: '000000',
    });
    expect(wrongOtpRes.status).toBe(400);

    const googleOtp = extractLatestOtp(brevo, 'ADMIN_LOGIN_OTP', adminUser.email);
    const verifyGoogleRes = await googleAgent.post('/api/v1/admin/auth/verify-login-otp').send({
      challengeToken: googleChallengeRes.body.data.challengeToken,
      otp: googleOtp,
    });
    expect(verifyGoogleRes.status).toBe(200);
    expect(verifyGoogleRes.body.data.authenticated).toBe(true);
    expect((await googleAgent.get('/api/v1/admin/dashboard/stats')).status).toBe(200);

    // 2. New Google user registration notifies active Admin email & appears in /admin/approvals
    firebaseAuth.tokenPayloads['google-new-user-id-token-99999'] = {
      uid: 'fb-new-user-uid',
      email: 'fresh.applicant@platform.test',
      emailVerified: true,
      name: 'Fresh Applicant',
    };
    const newSignupRes = await request(app).post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-new-user-id-token-99999',
    });
    expect(newSignupRes.status).toBe(201);
    expect(newSignupRes.body.data.pendingApproval).toBe(true);
    const adminAlert = brevo.sent.find(
      (m) =>
        m.category === 'NEW_APPROVAL_REQUEST_ALERT' &&
        m.toEmail.toLowerCase() === adminUser.email.toLowerCase(),
    );
    expect(adminAlert?.textContent).toContain('fresh.applicant@platform.test');

    // 3. Ordinary Google user on /admin/auth/google is rejected
    firebaseAuth.tokenPayloads['google-nonadmin-id-token-54321'] = {
      uid: 'fb-nonadmin-uid',
      email: approvedUser.email,
      emailVerified: true,
      name: approvedUser.fullName,
    };
    const nonAdminGoogleRes = await request(app).post('/api/v1/admin/auth/google').send({
      firebaseIdToken: 'google-nonadmin-id-token-54321',
    });
    expect(nonAdminGoogleRes.status).toBe(403);

    // 4. Standard admin password login + OTP + approve pending user
    const { adminAgent, csrfToken } = await loginAsAdminWithOtp(
      app,
      brevo,
      adminUser.email,
      ADMIN_PASS,
    );

    const statsRes = await adminAgent.get('/api/v1/admin/dashboard/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.pendingApproval).toBe(2);

    // Self-approval attempt rejected
    const selfApprovalId = crypto.randomUUID();
    store.approvals.push({
      approvalId: selfApprovalId,
      userId: adminUser.id,
      fullName: adminUser.fullName,
      email: adminUser.email,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      accountStatus: 'PENDING_APPROVAL',
      approvalStatus: 'PENDING',
      reviewedBy: null,
      reviewedByName: null,
      decisionReason: null,
      internalNote: null,
      submittedAt: new Date(),
      reviewedAt: null,
      registeredAt: new Date(),
    });
    const selfApproveRes = await adminAgent
      .post(`/api/v1/admin/approvals/${selfApprovalId}/approve`)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(selfApproveRes.status).toBe(403);

    // Concurrent approve vs reject: first wins (200), second returns conflict (409)
    const [firstApprove, secondReject] = await Promise.all([
      adminAgent
        .post(`/api/v1/admin/approvals/${pendingApprovalId}/approve`)
        .set('X-CSRF-Token', csrfToken)
        .send({ internalNote: 'Verified domain' }),
      adminAgent
        .post(`/api/v1/admin/approvals/${pendingApprovalId}/reject`)
        .set('X-CSRF-Token', csrfToken)
        .send({ reason: 'Concurrent test rejection' }),
    ]);

    const statuses = [firstApprove.status, secondReject.status].sort();
    expect(statuses).toEqual([200, 409]);
    expect(pendingUser.accountStatus).toBe('APPROVED');
    const approvedEmail = brevo.sent.find(
      (m) => m.category === 'ACCOUNT_APPROVED' && m.toEmail === pendingUser.email,
    );
    expect(approvedEmail?.textContent.toLowerCase()).toContain('send whatsapp messages');
  });

  it('rejects pending user cleanly, validates rejection reason, and prevents re-approval or reactivation', async () => {
    const { app, brevo, adminUser, pendingUser, pendingApprovalId } =
      await createSeededAdminHarness();

    const { adminAgent, csrfToken } = await loginAsAdminWithOtp(
      app,
      brevo,
      adminUser.email,
      ADMIN_PASS,
    );

    const badReject = await adminAgent
      .post(`/api/v1/admin/approvals/${pendingApprovalId}/reject`)
      .set('X-CSRF-Token', csrfToken)
      .send({ reason: 'no' });
    expect(badReject.status).toBe(400);

    const rejectRes = await adminAgent
      .post(`/api/v1/admin/approvals/${pendingApprovalId}/reject`)
      .set('X-CSRF-Token', csrfToken)
      .send({
        reason: 'Incomplete business verification details',
        internalNote: 'Secret internal memo',
      });
    expect(rejectRes.status).toBe(200);
    expect(pendingUser.accountStatus).toBe('REJECTED');

    const rejectEmail = brevo.sent.find((m) => m.category === 'ACCOUNT_REJECTED');
    expect(rejectEmail?.textContent).not.toContain('Secret internal memo');
    expect(rejectEmail?.textContent).toContain('Incomplete business verification details');

    const reApprove = await adminAgent
      .post(`/api/v1/admin/approvals/${pendingApprovalId}/approve`)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(reApprove.status).toBe(409);

    const reactivateRejected = await adminAgent
      .post(`/api/v1/admin/users/${pendingUser.id}/reactivate`)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(reactivateRejected.status).toBe(409);
  });

  it('blocks user, cancels queued messages, and supports database deletions plus audit logging block/resume', async () => {
    const { app, store, brevo, adminUser, approvedUser, pendingApprovalId } =
      await createSeededAdminHarness();

    const msgId = crypto.randomUUID();
    store.scheduledMessages.push({
      id: msgId,
      userId: approvedUser.id,
      userFullName: approvedUser.fullName,
      userEmail: approvedUser.email,
      userAccountStatus: 'APPROVED',
      recipientName: 'Customer One',
      recipientPhoneE164: '+15551234567',
      messageType: 'TEMPLATE',
      renderedBody: 'Appointment reminder',
      templateName: 'reminder',
      status: 'SCHEDULED',
      scheduledForUtc: new Date(Date.now() + 3600_000),
      timezone: 'UTC',
      failureReason: null,
      sentAt: null,
      createdAt: new Date(),
    });

    // User logs in first
    const userAgent = request.agent(app);
    await userAgent.post('/api/v1/auth/login').send({
      email: approvedUser.email,
      password: USER_PASS,
    });
    expect((await userAgent.get('/api/v1/auth/me')).status).toBe(200);

    // Admin logs in with OTP
    const { adminAgent, csrfToken } = await loginAsAdminWithOtp(
      app,
      brevo,
      adminUser.email,
      ADMIN_PASS,
    );

    // Deleting an active APPROVED user before blocking returns 409 Conflict
    const earlyDeleteRes = await adminAgent
      .delete(`/api/v1/admin/users/${approvedUser.id}`)
      .set('X-CSRF-Token', csrfToken);
    expect(earlyDeleteRes.status).toBe(409);

    // Block/suspend approved user (even with Brevo failure) -> cancels queued messages + revokes sessions
    brevo.failNext = true;
    const suspendRes = await adminAgent
      .post(`/api/v1/admin/users/${approvedUser.id}/suspend`)
      .set('X-CSRF-Token', csrfToken)
      .send({ reason: 'Policy violation review' });
    expect(suspendRes.status).toBe(200);
    expect(approvedUser.accountStatus).toBe('SUSPENDED');
    expect(store.scheduledMessages[0]?.status).toBe('CANCELLED');
    expect((await userAgent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await userAgent.get('/api/v1/dashboard/access-check')).status).toBe(401);

    // Audit logging block/resume control
    const blockAuditRes = await adminAgent
      .patch('/api/v1/admin/audit-logs/settings')
      .set('X-CSRF-Token', csrfToken)
      .send({ enabled: false });
    expect(blockAuditRes.status).toBe(200);
    expect(blockAuditRes.body.data.enabled).toBe(false);

    const countBeforeBlockedLog = store.auditLogs.length;
    await store.recordAuditLog({
      actorUserId: adminUser.id,
      targetUserId: null,
      action: 'ROUTINE_EVENT_SHOULD_SKIP',
      entityType: 'users',
      entityId: null,
    });
    expect(store.auditLogs.length).toBe(countBeforeBlockedLog);

    const resumeAuditRes = await adminAgent
      .patch('/api/v1/admin/audit-logs/settings')
      .set('X-CSRF-Token', csrfToken)
      .send({ enabled: true });
    expect(resumeAuditRes.status).toBe(200);
    expect(resumeAuditRes.body.data.enabled).toBe(true);

    // Delete scheduled message & delete single audit log & delete approval application
    const adminMessagesRes = await adminAgent.get('/api/v1/admin/messages');
    expect(adminMessagesRes.status).toBe(200);
    expect(adminMessagesRes.body.data.items).toHaveLength(1);

    const deleteMsgRes = await adminAgent
      .delete(`/api/v1/admin/messages/${msgId}`)
      .set('X-CSRF-Token', csrfToken);
    expect(deleteMsgRes.status).toBe(200);
    expect(store.scheduledMessages).toHaveLength(0);

    const deleteApprovalRes = await adminAgent
      .delete(`/api/v1/admin/approvals/${pendingApprovalId}`)
      .set('X-CSRF-Token', csrfToken);
    expect(deleteApprovalRes.status).toBe(200);
    expect(store.approvals).toHaveLength(0);

    const logIdToDelete = store.auditLogs[0]?.id;
    const deleteLogRes = await adminAgent
      .delete(`/api/v1/admin/audit-logs/${logIdToDelete}`)
      .set('X-CSRF-Token', csrfToken);
    expect(deleteLogRes.status).toBe(200);

    // Permanently delete blocked user's data from DB
    const purgeUserRes = await adminAgent
      .delete(`/api/v1/admin/users/${approvedUser.id}`)
      .set('X-CSRF-Token', csrfToken);
    expect(purgeUserRes.status).toBe(200);
    expect(store.users.some((u) => u.id === approvedUser.id)).toBe(false);

    // Self-delete is always forbidden
    const selfDeleteRes = await adminAgent
      .delete(`/api/v1/admin/users/${adminUser.id}`)
      .set('X-CSRF-Token', csrfToken);
    expect(selfDeleteRes.status).toBe(403);

    // Clear all remaining audit logs
    const purgeAllLogsRes = await adminAgent
      .delete('/api/v1/admin/audit-logs')
      .set('X-CSRF-Token', csrfToken);
    expect(purgeAllLogsRes.status).toBe(200);
    expect(store.auditLogs).toHaveLength(0);
  });
});
