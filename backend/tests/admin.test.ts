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
  AccountStatusHistoryItem,
  AdminApprovalItem,
  AdminAuditLogItem,
  AdminDashboardStats,
  AdminRepository,
  AdminTransitionResult,
  AdminUserDetails,
  AdminUserListItem,
} from '../src/repositories/admin.repository';
import type {
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  EmailVerificationOtpRecord,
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
  public sessions: UserSessionRecord[] = [];
  public emailLogs: EmailDeliveryLogInput[] = [];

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

const ADMIN_PASS = 'AdminStrong!123';
const USER_PASS = 'UserStrong!123';

async function createSeededAdminHarness() {
  const store = new InMemoryPlatformStore();
  const brevo = new MockBrevoSender();
  const authService = new AuthService({ repository: store, emailSender: brevo });
  const adminService = new AdminService({
    repository: store,
    emailSender: brevo,
    authService,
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
    deletedAt: null,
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

  return { store, brevo, app, adminUser, approvedUser, pendingUser, pendingApprovalId };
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

  it('authenticates admin, fetches real dashboard stats, approves pending user, prevents concurrency conflicts and self-approval', async () => {
    const { app, store, brevo, adminUser, pendingUser, pendingApprovalId } =
      await createSeededAdminHarness();

    const adminAgent = request.agent(app);
    const loginRes = await adminAgent.post('/api/v1/admin/auth/login').send({
      email: adminUser.email,
      password: ADMIN_PASS,
    });
    expect(loginRes.status).toBe(200);
    const csrfToken = loginRes.body.data.csrfToken as string;

    const statsRes = await adminAgent.get('/api/v1/admin/dashboard/stats');
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data).toMatchObject({
      totalUsers: 3,
      pendingApproval: 1,
      approvedUsers: 2,
    });

    const approvalsRes = await adminAgent.get('/api/v1/admin/approvals?status=PENDING');
    expect(approvalsRes.status).toBe(200);
    expect(approvalsRes.body.data.items).toHaveLength(1);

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
    expect(brevo.sent.some((m) => m.category === 'ACCOUNT_APPROVED')).toBe(true);
  });

  it('rejects pending user cleanly, validates rejection reason, and prevents re-approval or reactivation', async () => {
    const { app, brevo, adminUser, pendingUser, pendingApprovalId } =
      await createSeededAdminHarness();

    const adminAgent = request.agent(app);
    const loginRes = await adminAgent.post('/api/v1/admin/auth/login').send({
      email: adminUser.email,
      password: ADMIN_PASS,
    });
    const csrfToken = loginRes.body.data.csrfToken as string;

    // Missing rejection reason rejected by Zod (400)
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

    // Internal note must not leak into user notification email
    const rejectEmail = brevo.sent.find((m) => m.category === 'ACCOUNT_REJECTED');
    expect(rejectEmail?.textContent).not.toContain('Secret internal memo');
    expect(rejectEmail?.textContent).toContain('Incomplete business verification details');

    // Cannot approve an already rejected application
    const reApprove = await adminAgent
      .post(`/api/v1/admin/approvals/${pendingApprovalId}/approve`)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(reApprove.status).toBe(409);

    // Cannot reactivate a rejected user via suspension reactivation
    const reactivateRejected = await adminAgent
      .post(`/api/v1/admin/users/${pendingUser.id}/reactivate`)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(reactivateRejected.status).toBe(409);
  });

  it('suspends approved user, revokes sessions, preserves DB state if email fails, and reactivates cleanly', async () => {
    const { app, brevo, adminUser, approvedUser } = await createSeededAdminHarness();

    // User logs in first
    const userAgent = request.agent(app);
    await userAgent.post('/api/v1/auth/login').send({
      email: approvedUser.email,
      password: USER_PASS,
    });
    expect((await userAgent.get('/api/v1/auth/me')).status).toBe(200);

    // Admin logs in
    const adminAgent = request.agent(app);
    const loginRes = await adminAgent.post('/api/v1/admin/auth/login').send({
      email: adminUser.email,
      password: ADMIN_PASS,
    });
    const csrfToken = loginRes.body.data.csrfToken as string;

    // Simulate Brevo failure during suspension — DB commit must NOT roll back
    brevo.failNext = true;
    const suspendRes = await adminAgent
      .post(`/api/v1/admin/users/${approvedUser.id}/suspend`)
      .set('X-CSRF-Token', csrfToken)
      .send({ reason: 'Policy violation review' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.user.accountStatus).toBe('SUSPENDED');
    expect(suspendRes.body.data.emailNotification.sent).toBe(false);
    expect(approvedUser.accountStatus).toBe('SUSPENDED');

    // Active user session was immediately revoked
    expect((await userAgent.get('/api/v1/auth/me')).status).toBe(401);
    expect((await userAgent.get('/api/v1/dashboard/access-check')).status).toBe(401);

    // Reactivate eligible suspended user
    const reactivateRes = await adminAgent
      .post(`/api/v1/admin/users/${approvedUser.id}/reactivate`)
      .set('X-CSRF-Token', csrfToken)
      .send({ internalNote: 'Cleared after review' });
    expect(reactivateRes.status).toBe(200);
    expect(approvedUser.accountStatus).toBe('APPROVED');

    // Audit logs and search/pagination reflect actions without exposing passwordHash
    const usersRes = await adminAgent.get('/api/v1/admin/users?search=Approved&page=1&pageSize=10');
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.data.items).toHaveLength(1);
    expect(usersRes.body.data.items[0].passwordHash).toBeUndefined();

    const detailRes = await adminAgent.get(`/api/v1/admin/users/${approvedUser.id}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.statusHistory.length).toBeGreaterThanOrEqual(2);

    const auditRes = await adminAgent.get('/api/v1/admin/audit-logs?action=USER_SUSPENDED');
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.items.length).toBeGreaterThanOrEqual(1);
  });
});
