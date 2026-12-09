import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
  TransactionalEmailRequest,
} from '../src/integrations/brevo/brevoClient';
import type { AdminAuditLogItem } from '../src/repositories/admin.repository';
import type {
  AdminLoginOtpRecord,
  AuthProviderType,
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  EmailVerificationOtpRecord,
  FirebaseUidLinkOutcome,
  OtpVerificationConsumeOutcome,
  PasswordResetOtpRecord,
  SessionWithUserRecord,
  UserSessionRecord as AuthUserSessionRecord,
} from '../src/repositories/auth.repository';
import type { PaginatedResult } from '../src/repositories/base.repository';
import {
  formatUserSafeActivitySummary,
  USER_VISIBLE_ACTIVITY_ACTIONS,
  type EmailChangeOtpRecord,
  type InAppNotificationRecord,
  type NotificationPreferencesRecord,
  type PasswordChangeConsumeResult,
  type PasswordChangeOtpRecord,
  type ProfileChangeConsumeResult,
  type ProfileChangeOtpRecord,
  type ProfileChangePendingPayload,
  type ProfileChangeType,
  type UpdatePasswordAndSessionsInput,
  type UpdateUserProfileInput,
  type UpsertNotificationPreferencesInput,
  type UserActivityCategory,
  type UserActivityRecord,
  type UserDashboardRepository,
  type UserPasswordCredentialsRecord,
  type UserProfileRecord,
  type UserSessionRecord,
  type VerifyEmailChangeOtpInput,
  type VerifyPasswordChangeOtpInput,
} from '../src/repositories/userDashboard.repository';
import type {
  FirebaseAuthProvider,
  FirebaseDecodedIdToken,
  FirebaseUserRecordSummary,
} from '../src/integrations/firebase/firebaseAdminClient';
import { AdminService } from '../src/services/admin.service';
import { AuthService } from '../src/services/auth.service';
import { UserDashboardService } from '../src/services/userDashboard.service';
import { ACCOUNT_STATUSES, type AccountStatus } from '../src/types/accountStatus';
import type { UserRole } from '../src/types/roles';
import { ConflictError, UnauthorizedError } from '../src/utils/appError';
import { hashPassword, verifyPassword } from '../src/utils/crypto';

class InMemoryUserDashboardStore implements AuthRepository, UserDashboardRepository {
  public users: Array<
    AuthUserRecord & {
      displayName: string | null;
      countryCode?: string | null;
      phoneNumber?: string | null;
      phoneE164?: string | null;
      phoneVerified?: boolean;
      phoneVerifiedAt?: Date | null;
      timezone: string;
      updatedAt: Date;
    }
  > = [];
  public sessions: AuthUserSessionRecord[] = [];
  public sessionMetadata = new Map<
    string,
    { ipAddress: string | null; userAgent: string | null; createdAt: Date }
  >();
  public notificationPreferences = new Map<string, NotificationPreferencesRecord>();
  public auditLogs: Array<AdminAuditLogItem & { metadata: Record<string, unknown> }> = [];
  public emailLogs: EmailDeliveryLogInput[] = [];
  public emailOtps: EmailVerificationOtpRecord[] = [];
  public resetOtps: PasswordResetOtpRecord[] = [];
  public passwordChangeOtps: PasswordChangeOtpRecord[] = [];
  public emailChangeOtps: EmailChangeOtpRecord[] = [];
  public profileChangeOtps: ProfileChangeOtpRecord[] = [];
  public inAppNotifications: InAppNotificationRecord[] = [];
  public adminLoginOtps: AdminLoginOtpRecord[] = [];

  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }

  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }

  async findActiveUserByFirebaseUid(firebaseUid: string): Promise<AuthUserRecord | null> {
    return this.users.find((u) => u.firebaseUid === firebaseUid && !u.deletedAt) ?? null;
  }

  async linkFirebaseUid(params: {
    userId: string;
    firebaseUid: string;
    authProvider?: AuthProviderType;
  }): Promise<FirebaseUidLinkOutcome> {
    const user = this.users.find((u) => u.id === params.userId && !u.deletedAt);
    if (!user) return 'NOT_FOUND';
    if (user.firebaseUid === params.firebaseUid) return 'ALREADY_LINKED_SAME';
    if (user.firebaseUid && user.firebaseUid !== params.firebaseUid) return 'CONFLICT';
    user.firebaseUid = params.firebaseUid;
    user.authProvider = params.authProvider ?? (user.passwordHash ? 'HYBRID' : 'FIREBASE');
    return 'LINKED';
  }

  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    const now = new Date();
    const user = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      fullName: params.fullName,
      displayName: null,
      timezone: 'UTC',
      role: 'USER' as const,
      accountStatus: ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING,
      emailVerified: false,
      emailVerifiedAt: null,
      lastLoginAt: null,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.users.push(user);
    return { user, verificationId: crypto.randomUUID() };
  }

  async getLatestEmailVerification(userId: string): Promise<EmailVerificationOtpRecord | null> {
    const list = this.emailOtps.filter((o) => o.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentEmailVerifications(userId: string, since: Date): Promise<number> {
    return this.emailOtps.filter((o) => o.userId === userId && o.createdAt >= since).length;
  }

  async issueEmailVerificationOtp(): Promise<string> {
    return crypto.randomUUID();
  }

  async invalidateEmailVerificationById(): Promise<void> {}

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
    ipAddress?: string | null;
    userAgent?: string | null;
    updateLastLogin?: boolean;
  }): Promise<AuthUserSessionRecord> {
    const now = new Date();
    const session: AuthUserSessionRecord = {
      id: params.id ?? crypto.randomUUID(),
      userId: params.userId,
      tokenHash: params.tokenHash,
      csrfTokenHash: params.csrfTokenHash,
      idleExpiresAt: params.idleExpiresAt,
      expiresAt: params.expiresAt,
      revokedAt: null,
      lastSeenAt: now,
    };
    this.sessions.push(session);
    this.sessionMetadata.set(session.id, {
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      createdAt: now,
    });
    if (params.updateLastLogin) {
      const user = this.users.find((u) => u.id === params.userId);
      if (user) {
        user.lastLoginAt = now;
      }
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

  async touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId);
    if (session) {
      session.lastSeenAt = new Date();
      session.idleExpiresAt = newIdleExpiresAt;
    }
  }

  async revokeSessionById(sessionId: string, actorUserId: string): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId && s.userId === actorUserId);
    if (session) {
      session.revokedAt = new Date();
    }
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    for (const s of this.sessions) {
      if (s.userId === userId && !s.revokedAt) {
        s.revokedAt = new Date();
      }
    }
  }

  async getLatestPasswordResetOtp(): Promise<PasswordResetOtpRecord | null> {
    return null;
  }

  async countRecentPasswordResetOtps(): Promise<number> {
    return 0;
  }

  async issuePasswordResetOtp(): Promise<string> {
    return crypto.randomUUID();
  }

  async invalidatePasswordResetById(): Promise<void> {}

  async verifyPasswordResetOtpAndChangePassword(): Promise<OtpVerificationConsumeOutcome> {
    return { status: 'NOT_FOUND' };
  }

  async getProfileByUserId(userId: string): Promise<UserProfileRecord | null> {
    const user = this.users.find((u) => u.id === userId && !u.deletedAt);
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      emailVerifiedAt: user.emailVerifiedAt,
      role: user.role,
      accountStatus: user.accountStatus,
      fullName: user.fullName,
      displayName: user.displayName,
      countryCode: user.countryCode ?? null,
      phoneNumber: user.phoneNumber ?? null,
      phoneE164: user.phoneE164 ?? null,
      phoneVerified: Boolean(user.phoneVerified),
      phoneVerifiedAt: user.phoneVerifiedAt ?? null,
      timezone: user.timezone,
      hasPassword: user.passwordHash !== null,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  async updateProfile(
    input: UpdateUserProfileInput,
    audit: AuditLogInput,
  ): Promise<UserProfileRecord> {
    const user = this.users.find((u) => u.id === input.userId && !u.deletedAt);
    if (!user) {
      throw new Error('User not found');
    }
    user.fullName = input.fullName;
    if (input.displayName !== undefined) {
      user.displayName = input.displayName;
    }
    user.timezone = input.timezone;
    user.updatedAt = new Date();

    await this.recordAuditLog(audit);
    return (await this.getProfileByUserId(input.userId))!;
  }

  async getPasswordCredentials(userId: string): Promise<UserPasswordCredentialsRecord | null> {
    const user = this.users.find((u) => u.id === userId && !u.deletedAt);
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      passwordHash: user.passwordHash,
      firebaseUid: user.firebaseUid ?? null,
      accountStatus: user.accountStatus,
    };
  }

  async getLatestPasswordChangeOtp(userId: string): Promise<PasswordChangeOtpRecord | null> {
    const list = this.passwordChangeOtps.filter((o) => o.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentPasswordChangeOtps(userId: string, since: Date): Promise<number> {
    return this.passwordChangeOtps.filter(
      (o) => o.userId === userId && o.createdAt >= since && !o.invalidatedAt,
    ).length;
  }

  async issuePasswordChangeOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string> {
    for (const existing of this.passwordChangeOtps) {
      if (existing.userId === params.userId && !existing.consumedAt && !existing.invalidatedAt) {
        existing.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.passwordChangeOtps.push({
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
      action: 'USER_PASSWORD_CHANGE_OTP_REQUESTED',
      entityType: 'PASSWORD_CHANGE_OTP',
      entityId: id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      requestId: params.requestId,
    });
    return id;
  }

  async invalidatePasswordChangeOtpById(otpId: string): Promise<void> {
    const otp = this.passwordChangeOtps.find((o) => o.id === otpId);
    if (otp && !otp.consumedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyPasswordChangeOtpAndUpdatePassword(
    input: VerifyPasswordChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    const active = this.passwordChangeOtps.filter(
      (o) => o.userId === input.userId && !o.consumedAt && !o.invalidatedAt,
    );
    const otp = active[active.length - 1];
    if (!otp) return { status: 'NOT_FOUND' };
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };

    if (!input.verifyHash(otp.otpHash)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) {
        otp.invalidatedAt = new Date();
        return { status: 'TOO_MANY_ATTEMPTS' };
      }
      return { status: 'INVALID_CODE' };
    }

    const user = this.users.find((u) => u.id === input.userId && !u.deletedAt);
    if (!user) return { status: 'NOT_FOUND' };

    const syncUpdate = input.onVerifiedBeforeCommit
      ? await input.onVerifiedBeforeCommit({
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          passwordHash: user.passwordHash,
          firebaseUid: user.firebaseUid ?? null,
          accountStatus: user.accountStatus,
        })
      : undefined;

    otp.consumedAt = new Date();
    if (input.newPasswordHash !== null) {
      user.passwordHash = input.newPasswordHash;
    }
    if (syncUpdate?.firebaseUid) {
      user.firebaseUid = syncUpdate.firebaseUid;
      user.authProvider = syncUpdate.authProvider ?? 'HYBRID';
    } else if (input.newPasswordHash && user.firebaseUid) {
      user.authProvider = 'HYBRID';
    }
    user.updatedAt = new Date();

    let revokedOtherSessionsCount = 0;
    for (const s of this.sessions) {
      if (
        s.userId === input.userId &&
        (input.currentSessionId === null || s.id !== input.currentSessionId) &&
        !s.revokedAt
      ) {
        s.revokedAt = new Date();
        revokedOtherSessionsCount++;
      }
    }

    await this.recordAuditLog({
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: 'USER_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: input.userId,
      metadata: { revokedOtherSessionsCount, otpVerified: true },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { status: 'VERIFIED', revokedOtherSessionsCount };
  }

  async isEmailTakenByAnotherUser(email: string, excludeUserId: string): Promise<boolean> {
    return this.users.some(
      (u) =>
        !u.deletedAt && u.id !== excludeUserId && u.email.toLowerCase() === email.toLowerCase(),
    );
  }

  async getLatestEmailChangeOtp(userId: string): Promise<EmailChangeOtpRecord | null> {
    const list = this.emailChangeOtps.filter((o) => o.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentEmailChangeOtps(userId: string, since: Date): Promise<number> {
    return this.emailChangeOtps.filter(
      (o) => o.userId === userId && o.createdAt >= since && !o.invalidatedAt,
    ).length;
  }

  async issueEmailChangeOtp(params: {
    userId: string;
    newEmail: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string> {
    for (const existing of this.emailChangeOtps) {
      if (existing.userId === params.userId && !existing.consumedAt && !existing.invalidatedAt) {
        existing.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.emailChangeOtps.push({
      id,
      userId: params.userId,
      newEmail: params.newEmail.toLowerCase(),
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
      action: 'USER_EMAIL_CHANGE_OTP_REQUESTED',
      entityType: 'EMAIL_CHANGE_OTP',
      entityId: id,
      metadata: { newEmail: params.newEmail.toLowerCase() },
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      requestId: params.requestId,
    });
    return id;
  }

  async invalidateEmailChangeOtpById(otpId: string): Promise<void> {
    const otp = this.emailChangeOtps.find((o) => o.id === otpId);
    if (otp && !otp.consumedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyEmailChangeOtpAndUpdateEmail(
    input: VerifyEmailChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    const active = this.emailChangeOtps.filter(
      (o) => o.userId === input.userId && !o.consumedAt && !o.invalidatedAt,
    );
    const otp = active[active.length - 1];
    if (!otp || otp.newEmail.toLowerCase() !== input.newEmail.toLowerCase()) {
      return { status: 'NOT_FOUND' };
    }
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };

    if (!input.verifyHash(otp.otpHash)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) {
        otp.invalidatedAt = new Date();
        return { status: 'TOO_MANY_ATTEMPTS' };
      }
      return { status: 'INVALID_CODE' };
    }

    if (await this.isEmailTakenByAnotherUser(input.newEmail, input.userId)) {
      throw new ConflictError('An account with this email address already exists.');
    }

    const user = this.users.find((u) => u.id === input.userId && !u.deletedAt);
    if (!user) return { status: 'NOT_FOUND' };

    const previousEmail = user.email;
    const syncUpdate = input.onVerifiedBeforeCommit
      ? await input.onVerifiedBeforeCommit({
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          passwordHash: user.passwordHash,
          firebaseUid: user.firebaseUid ?? null,
          accountStatus: user.accountStatus,
        })
      : undefined;

    otp.consumedAt = new Date();
    user.email = input.newEmail.toLowerCase();
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    if (syncUpdate?.firebaseUid) {
      user.firebaseUid = syncUpdate.firebaseUid;
      user.authProvider = syncUpdate.authProvider ?? 'HYBRID';
    }
    user.updatedAt = new Date();

    let revokedOtherSessionsCount = 0;
    for (const s of this.sessions) {
      if (
        s.userId === input.userId &&
        (input.currentSessionId === null || s.id !== input.currentSessionId) &&
        !s.revokedAt
      ) {
        s.revokedAt = new Date();
        revokedOtherSessionsCount++;
      }
    }

    await this.recordAuditLog({
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: 'USER_EMAIL_CHANGED',
      entityType: 'USER',
      entityId: input.userId,
      metadata: {
        previousEmail,
        newEmail: input.newEmail.toLowerCase(),
        revokedOtherSessionsCount,
        otpVerified: true,
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { status: 'VERIFIED', revokedOtherSessionsCount };
  }

  async changePasswordAndRevokeOtherSessions(
    input: UpdatePasswordAndSessionsInput,
  ): Promise<{ revokedOtherSessionsCount: number }> {
    const user = this.users.find((u) => u.id === input.userId && !u.deletedAt);
    if (!user) throw new Error('User not found');
    if (input.newPasswordHash !== null) {
      user.passwordHash = input.newPasswordHash;
    }
    user.updatedAt = new Date();

    let revokedOtherSessionsCount = 0;
    for (const s of this.sessions) {
      if (
        s.userId === input.userId &&
        (input.currentSessionId === null || s.id !== input.currentSessionId) &&
        !s.revokedAt
      ) {
        s.revokedAt = new Date();
        revokedOtherSessionsCount++;
      }
    }

    await this.recordAuditLog({
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: 'USER_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: input.userId,
      metadata: { revokedOtherSessionsCount },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    return { revokedOtherSessionsCount };
  }

  async countActiveSessions(userId: string): Promise<number> {
    const now = Date.now();
    return this.sessions.filter(
      (s) =>
        s.userId === userId &&
        s.revokedAt === null &&
        s.expiresAt.getTime() > now &&
        s.idleExpiresAt.getTime() > now,
    ).length;
  }

  private mapSessionRecord(s: AuthUserSessionRecord): UserSessionRecord {
    const meta = this.sessionMetadata.get(s.id);
    return {
      id: s.id,
      userId: s.userId,
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
      idleExpiresAt: s.idleExpiresAt,
      expiresAt: s.expiresAt,
      revokedAt: s.revokedAt,
      lastSeenAt: s.lastSeenAt,
      createdAt: meta?.createdAt ?? s.lastSeenAt,
    };
  }

  async listActiveSessions(userId: string): Promise<UserSessionRecord[]> {
    const now = Date.now();
    return this.sessions
      .filter(
        (s) =>
          s.userId === userId &&
          s.revokedAt === null &&
          s.expiresAt.getTime() > now &&
          s.idleExpiresAt.getTime() > now,
      )
      .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
      .map((s) => this.mapSessionRecord(s));
  }

  async findSessionForUser(userId: string, sessionId: string): Promise<UserSessionRecord | null> {
    const s = this.sessions.find((item) => item.id === sessionId && item.userId === userId);
    return s ? this.mapSessionRecord(s) : null;
  }

  async revokeSessionForUser(
    userId: string,
    sessionId: string,
    audit: AuditLogInput,
  ): Promise<boolean> {
    const s = this.sessions.find(
      (item) => item.id === sessionId && item.userId === userId && item.revokedAt === null,
    );
    if (!s) return false;
    s.revokedAt = new Date();
    await this.recordAuditLog(audit);
    return true;
  }

  async getNotificationPreferences(userId: string): Promise<NotificationPreferencesRecord> {
    const existing = this.notificationPreferences.get(userId);
    if (existing) return existing;
    const created: NotificationPreferencesRecord = {
      userId,
      emailSecurityAlerts: true,
      emailAccountActivity: true,
      emailDeliveryNotifications: false,
      emailScheduleReminders: false,
      updatedAt: new Date(),
    };
    this.notificationPreferences.set(userId, created);
    return created;
  }

  async upsertNotificationPreferences(
    input: UpsertNotificationPreferencesInput,
    audit: AuditLogInput,
  ): Promise<NotificationPreferencesRecord> {
    const current = await this.getNotificationPreferences(input.userId);
    const next: NotificationPreferencesRecord = {
      userId: input.userId,
      emailSecurityAlerts: true,
      emailAccountActivity: input.emailAccountActivity ?? current.emailAccountActivity,
      emailDeliveryNotifications:
        input.emailDeliveryNotifications ?? current.emailDeliveryNotifications,
      emailScheduleReminders: input.emailScheduleReminders ?? current.emailScheduleReminders,
      updatedAt: new Date(),
    };
    this.notificationPreferences.set(input.userId, next);
    await this.recordAuditLog(audit);
    return next;
  }

  async listUserActivity(params: {
    userId: string;
    category?: 'ALL' | UserActivityCategory;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<UserActivityRecord> & { totalPages: number }> {
    const allowedSet = new Set<string>(USER_VISIBLE_ACTIVITY_ACTIONS);
    const filtered = this.auditLogs
      .filter(
        (log) =>
          (log.targetUserId === params.userId || log.actorUserId === params.userId) &&
          allowedSet.has(log.action),
      )
      .map((log) => {
        const formatted = formatUserSafeActivitySummary(log.action, log.metadata);
        return {
          id: log.id,
          action: log.action,
          category: formatted.category,
          summary: formatted.summary,
          createdAt: log.createdAt,
        };
      })
      .filter((entry) =>
        params.category && params.category !== 'ALL' ? entry.category === params.category : true,
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const totalCount = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;

    return {
      items: filtered.slice(offset, offset + params.pageSize),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
    };
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push({
      id: crypto.randomUUID(),
      actorUserId: input.actorUserId ?? null,
      actorName: null,
      actorEmail: null,
      targetUserId: input.targetUserId ?? null,
      targetName: null,
      targetEmail: null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: input.metadata ?? {},
      requestId: input.requestId ?? null,
      createdAt: new Date(),
    });
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    this.emailLogs.push(input);
  }

  async getLatestAdminLoginOtp(userId: string): Promise<AdminLoginOtpRecord | null> {
    const list = this.adminLoginOtps.filter((item) => item.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentAdminLoginOtps(userId: string, since: Date): Promise<number> {
    return this.adminLoginOtps.filter(
      (item) => item.userId === userId && item.createdAt >= since && !item.invalidatedAt,
    ).length;
  }

  async issueAdminLoginOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<string> {
    for (const otp of this.adminLoginOtps) {
      if (otp.userId === params.userId && !otp.consumedAt && !otp.invalidatedAt) {
        otp.invalidatedAt = new Date();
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
    return id;
  }

  async invalidateAdminLoginOtpById(otpId: string): Promise<void> {
    const otp = this.adminLoginOtps.find((item) => item.id === otpId);
    if (otp && !otp.consumedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyAdminLoginOtpAndConsume(params: {
    userId: string;
    challengeId: string;
    verifyHash: (expectedHash: string) => boolean;
  }): Promise<OtpVerificationConsumeOutcome> {
    const otp = this.adminLoginOtps.find(
      (item) =>
        item.id === params.challengeId &&
        item.userId === params.userId &&
        !item.consumedAt &&
        !item.invalidatedAt,
    );
    if (!otp) return { status: 'NOT_FOUND' };
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };
    if (!params.verifyHash(otp.otpHash)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) otp.invalidatedAt = new Date();
      return { status: otp.attempts >= otp.maxAttempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE' };
    }
    otp.consumedAt = new Date();
    const user = await this.findActiveUserById(params.userId);
    return { status: 'VERIFIED', user: user ?? undefined };
  }

  async getPasswordChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: PasswordChangeOtpRecord | null; recentCount: number }> {
    return {
      latest: await this.getLatestPasswordChangeOtp(userId),
      recentCount: await this.countRecentPasswordChangeOtps(userId, since),
    };
  }

  async getEmailChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: EmailChangeOtpRecord | null; recentCount: number }> {
    return {
      latest: await this.getLatestEmailChangeOtp(userId),
      recentCount: await this.countRecentEmailChangeOtps(userId, since),
    };
  }

  async getProfileChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: ProfileChangeOtpRecord | null; recentCount: number }> {
    const list = this.profileChangeOtps.filter((o) => o.userId === userId);
    const recentCount = this.profileChangeOtps.filter(
      (o) => o.userId === userId && o.createdAt >= since && !o.invalidatedAt,
    ).length;
    return { latest: list[list.length - 1] ?? null, recentCount };
  }

  async issueProfileChangeOtp(params: {
    userId: string;
    changeType: ProfileChangeType;
    pendingPayload: ProfileChangePendingPayload;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string> {
    for (const existing of this.profileChangeOtps) {
      if (existing.userId === params.userId && !existing.consumedAt && !existing.invalidatedAt) {
        existing.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.profileChangeOtps.push({
      id,
      userId: params.userId,
      changeType: params.changeType,
      pendingPayload: params.pendingPayload,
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
      action: 'USER_PROFILE_CHANGE_OTP_REQUESTED',
      entityType: 'PROFILE_CHANGE_OTP',
      entityId: id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      requestId: params.requestId,
    });
    return id;
  }

  async invalidateProfileChangeOtpById(otpId: string): Promise<void> {
    const otp = this.profileChangeOtps.find((o) => o.id === otpId);
    if (otp && !otp.consumedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyProfileChangeOtpAndApply(input: {
    userId: string;
    verifyHash: (expectedHash: string, pendingPayload: ProfileChangePendingPayload) => boolean;
    onVerifiedBeforeCommit?: (context: {
      userId: string;
      firebaseUid: string | null;
      nextFullName: string;
    }) => Promise<{ firebaseSyncPending?: boolean } | void>;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<ProfileChangeConsumeResult> {
    const active = this.profileChangeOtps.filter(
      (o) => o.userId === input.userId && !o.consumedAt && !o.invalidatedAt,
    );
    const otp = active[active.length - 1];
    if (!otp) return { status: 'NOT_FOUND' };
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };

    if (!input.verifyHash(otp.otpHash, otp.pendingPayload)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) {
        otp.invalidatedAt = new Date();
        return { status: 'TOO_MANY_ATTEMPTS' };
      }
      return { status: 'INVALID_CODE' };
    }

    const user = this.users.find((u) => u.id === input.userId && !u.deletedAt);
    if (!user) return { status: 'NOT_FOUND' };

    const previousFullName = user.fullName;
    const previousPhoneE164 = user.phoneE164 ?? null;
    const nextFullName = otp.pendingPayload.fullName?.trim() || user.fullName;
    const syncResult = input.onVerifiedBeforeCommit
      ? await input.onVerifiedBeforeCommit({
          userId: user.id,
          firebaseUid: user.firebaseUid ?? null,
          nextFullName,
        })
      : undefined;

    otp.consumedAt = new Date();
    user.fullName = nextFullName;
    if (otp.pendingPayload.displayName !== undefined) {
      user.displayName = otp.pendingPayload.displayName;
    }
    if (otp.pendingPayload.timezone !== undefined) {
      user.timezone = otp.pendingPayload.timezone;
    }
    if (otp.pendingPayload.phoneE164 !== undefined) {
      user.countryCode = otp.pendingPayload.countryCode ?? null;
      user.phoneNumber = otp.pendingPayload.phoneNumber ?? null;
      user.phoneE164 = otp.pendingPayload.phoneE164 ?? null;
      user.phoneVerified = Boolean(otp.pendingPayload.phoneE164);
      user.phoneVerifiedAt = otp.pendingPayload.phoneE164 ? new Date() : null;
    }
    user.updatedAt = new Date();

    await this.recordAuditLog({
      actorUserId: input.userId,
      targetUserId: input.userId,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'USER_PROFILE',
      entityId: input.userId,
      metadata: {
        otpVerified: true,
        firebaseSyncPending: Boolean(syncResult?.firebaseSyncPending),
      },
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
      requestId: input.requestId,
    });

    const updatedProfile = (await this.getProfileByUserId(user.id))!;
    return {
      status: 'VERIFIED',
      profile: updatedProfile,
      previousFullName,
      previousPhoneE164,
      firebaseSyncPending: Boolean(syncResult?.firebaseSyncPending),
    };
  }

  async listInAppNotifications(params: {
    userId: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<InAppNotificationRecord> & { totalPages: number; unreadCount: number }
  > {
    const owned = this.inAppNotifications
      .filter((n) => n.userId === params.userId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const unreadCount = owned.filter((n) => !n.isRead).length;
    const totalCount = owned.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;
    return {
      items: owned.slice(offset, offset + params.pageSize),
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
      unreadCount,
    };
  }

  async markInAppNotificationRead(params: {
    userId: string;
    notificationId?: string;
    markAll?: boolean;
  }): Promise<number> {
    let count = 0;
    const now = new Date();
    for (const item of this.inAppNotifications) {
      if (item.userId !== params.userId || item.isRead) continue;
      if (params.markAll || item.id === params.notificationId) {
        item.isRead = true;
        item.readAt = now;
        count++;
      }
    }
    return count;
  }

  async createInAppNotifications(
    items: Array<{
      userId: string;
      category: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    }>,
  ): Promise<void> {
    for (const item of items) {
      this.inAppNotifications.unshift({
        id: crypto.randomUUID(),
        userId: item.userId,
        category: item.category,
        title: item.title,
        message: item.message,
        metadata: item.metadata ?? {},
        isRead: false,
        readAt: null,
        createdAt: new Date(),
      });
    }
  }
}

class SpyBrevoSender implements BrevoEmailSender {
  public sentEmails: TransactionalEmailRequest[] = [];

  async sendEmail(
    requestPayload: TransactionalEmailRequest,
  ): Promise<TransactionalEmailDeliveryResult> {
    this.sentEmails.push(requestPayload);
    return {
      status: 'SENT',
      messageId: `mock-brevo-${this.sentEmails.length}`,
    };
  }
}

async function seedUser(
  store: InMemoryUserDashboardStore,
  options: {
    email: string;
    fullName: string;
    password: string;
    status: AccountStatus;
    emailVerified?: boolean;
    role?: UserRole;
    firebaseUid?: string;
  },
) {
  const now = new Date();
  const user = {
    id: crypto.randomUUID(),
    email: options.email.toLowerCase(),
    passwordHash: await hashPassword(options.password),
    fullName: options.fullName,
    displayName: null,
    timezone: 'UTC',
    role: options.role ?? ('USER' as UserRole),
    accountStatus: options.status,
    emailVerified: options.emailVerified ?? true,
    emailVerifiedAt: (options.emailVerified ?? true) ? now : null,
    firebaseUid: options.firebaseUid ?? null,
    authProvider: (options.firebaseUid ? 'HYBRID' : 'LOCAL') as AuthProviderType,
    lastLoginAt: now,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(user);
  return user;
}

async function loginAs(
  app: ReturnType<typeof createApp>,
  email: string,
  password: string,
  userAgent = 'VitestAgent/1.0',
  brevo?: SpyBrevoSender,
) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/v1/auth/login')
    .set('User-Agent', userAgent)
    .send({ email, password });

  expect(res.status).toBe(200);
  if (res.body.data?.otpRequired) {
    const otpMail = [...(brevo?.sentEmails ?? [])]
      .reverse()
      .find(
        (m) => m.category === 'ADMIN_LOGIN_OTP' && m.toEmail.toLowerCase() === email.toLowerCase(),
      );
    const otp = otpMail?.textContent.match(/\b(\d{6})\b/)?.[1];
    expect(otp).toBeTruthy();

    const verifyRes = await agent
      .post('/api/v1/admin/auth/verify-login-otp')
      .set('User-Agent', userAgent)
      .send({
        challengeToken: res.body.data.challengeToken,
        otp,
      });
    expect(verifyRes.status).toBe(200);
    return {
      agent,
      csrfToken: verifyRes.body.data.csrfToken as string,
      userId: verifyRes.body.data.user.id as string,
    };
  }

  return {
    agent,
    csrfToken: res.body.data.csrfToken as string,
    userId: res.body.data.user.id as string,
  };
}

describe('User Dashboard & Account Management APIs (Prompt 05/10)', () => {
  it('allows approved users to retrieve their scoped dashboard overview with zeroed future modules and blocks unauthenticated/unapproved access', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    const authService = new AuthService({ repository: store, emailSender: brevo });
    const userDashboardService = new UserDashboardService(store, brevo);
    const app = createApp({ authService, userDashboardService });

    const alice = await seedUser(store, {
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });
    const bob = await seedUser(store, {
      email: 'bob@example.com',
      fullName: 'Bob Private',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });

    await store.recordAuditLog({
      actorUserId: crypto.randomUUID(),
      targetUserId: alice.id,
      action: 'ADMIN_APPROVAL_APPROVED',
      entityType: 'APPROVAL_REQUEST',
      entityId: crypto.randomUUID(),
      metadata: {
        reason: 'Verified business workspace',
        internalNote: 'CONFIDENTIAL ADMIN NOTE',
      },
    });
    await store.recordAuditLog({
      actorUserId: bob.id,
      targetUserId: bob.id,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'USER_PROFILE',
      entityId: bob.id,
      metadata: { timezone: 'Europe/London' },
    });

    const unauthRes = await request(app).get('/api/v1/dashboard/overview');
    expect(unauthRes.status).toBe(401);

    const { agent: aliceAgent } = await loginAs(app, 'alice@example.com', 'StrongPass!123');
    const overviewRes = await aliceAgent.get('/api/v1/dashboard/overview');

    expect(overviewRes.status).toBe(200);
    expect(overviewRes.body.data.profile.email).toBe('alice@example.com');
    expect(overviewRes.body.data.workspaceMetrics).toMatchObject({
      whatsappConnectionStatus: 'NOT_CONNECTED',
      connectedPhoneNumber: null,
      totalContacts: 0,
      scheduledMessagesCount: 0,
      sentMessagesCount: 0,
      failedMessagesCount: 0,
      activeSessionCount: 1,
    });

    const serializedOverview = JSON.stringify(overviewRes.body);
    expect(serializedOverview).not.toContain('CONFIDENTIAL ADMIN NOTE');
    expect(serializedOverview).not.toContain(bob.id);
    expect(serializedOverview).not.toContain('passwordHash');

    const aliceRecord = store.users.find((u) => u.id === alice.id)!;
    aliceRecord.accountStatus = ACCOUNT_STATUSES.SUSPENDED;
    const suspendedRes = await aliceAgent.get('/api/v1/dashboard/overview');
    expect(suspendedRes.status).toBe(403);
  });

  it('allows updating displayName and timezone directly, enforces email OTP for fullName/phone changes, and supports passwordless Google accounts', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    const authService = new AuthService({ repository: store, emailSender: brevo });
    const userDashboardService = new UserDashboardService(store, brevo);
    const app = createApp({ authService, userDashboardService });

    const alice = await seedUser(store, {
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });

    const { agent, csrfToken } = await loginAs(app, 'alice@example.com', 'StrongPass!123');

    const missingCsrf = await agent.patch('/api/v1/account/profile').send({
      fullName: 'Alice Mercer',
      timezone: 'Asia/Kolkata',
    });
    expect(missingCsrf.status).toBe(403);

    const restrictedAttempt = await agent
      .patch('/api/v1/account/profile')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Alice Mercer',
        timezone: 'Asia/Kolkata',
        role: 'ADMIN',
      });
    expect(restrictedAttempt.status).toBe(400);
    expect(store.users.find((u) => u.id === alice.id)?.role).toBe('USER');

    const badTz = await agent.patch('/api/v1/account/profile').set('X-CSRF-Token', csrfToken).send({
      fullName: 'Alice Mercer',
      timezone: 'Mars/Olympus',
    });
    expect(badTz.status).toBe(400);

    // Direct fullName change via PATCH /account/profile is blocked without OTP verification
    const blockedNameRes = await agent
      .patch('/api/v1/account/profile')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Alice Bypass Attempt',
        timezone: 'Asia/Kolkata',
      });
    expect(blockedNameRes.status).toBe(403);
    expect(blockedNameRes.body.error.code).toBe('OTP_VERIFICATION_REQUIRED');

    // Direct displayName + timezone update succeeds without changing fullName
    const updateRes = await agent
      .patch('/api/v1/account/profile')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Alice Mercer',
        displayName: 'Ops Lead',
        timezone: 'Asia/Kolkata',
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data).toMatchObject({
      fullName: 'Alice Mercer',
      displayName: 'Ops Lead',
      timezone: 'Asia/Kolkata',
      email: 'alice@example.com',
      hasPassword: true,
    });

    // Two-step OTP verification required & enforced for fullName + normalized E.164 phone update
    const otpReqRes = await agent
      .post('/api/v1/account/change-profile/request-otp')
      .set('X-CSRF-Token', csrfToken)
      .send({
        fullName: 'Alice Mercer-Smith',
        displayName: 'Ops Lead',
        countryCode: '+1',
        phoneNumber: '4155552671',
        timezone: 'Asia/Kolkata',
      });
    expect(otpReqRes.status).toBe(200);
    expect(otpReqRes.body.data.emailSent).toBe(true);

    const profileOtpMail = [...brevo.sentEmails]
      .reverse()
      .find((m) => m.category === 'PROFILE_CHANGE_OTP');
    expect(profileOtpMail).toBeTruthy();
    const profileOtp = profileOtpMail!.textContent.match(/\b\d{6}\b/)![0];

    const verifyProfileRes = await agent
      .post('/api/v1/account/change-profile')
      .set('X-CSRF-Token', csrfToken)
      .send({ otp: profileOtp });
    expect(verifyProfileRes.status).toBe(200);
    expect(verifyProfileRes.body.data.profile).toMatchObject({
      fullName: 'Alice Mercer-Smith',
      displayName: 'Ops Lead',
      phoneE164: '+14155552671',
      phoneVerified: true,
      timezone: 'Asia/Kolkata',
    });
    expect(brevo.sentEmails.some((m) => m.category === 'PROFILE_CHANGED_NOTICE')).toBe(true);

    const notificationsRes = await agent.get('/api/v1/dashboard/notifications');
    expect(notificationsRes.status).toBe(200);
    expect(notificationsRes.body.data.unreadCount).toBe(1);

    const markReadRes = await agent
      .post('/api/v1/dashboard/notifications/read')
      .set('X-CSRF-Token', csrfToken)
      .send({ markAll: true });
    expect(markReadRes.status).toBe(200);
    expect(markReadRes.body.data.updatedCount).toBe(1);

    // Passwordless Google-only account can set initial password without currentPassword via Brevo OTP
    const googleUserId = crypto.randomUUID();
    store.users.push({
      id: googleUserId,
      email: 'google.user@example.com',
      passwordHash: null,
      firebaseUid: 'fb-google-only-1',
      authProvider: 'FIREBASE',
      fullName: 'Google Only User',
      displayName: null,
      timezone: 'UTC',
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.APPROVED,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
      deletedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const sessionToken = crypto.randomBytes(24).toString('hex');
    const csrfGoogle = crypto.randomBytes(24).toString('hex');
    const { hashOpaqueToken, hashCsrfToken } = await import('../src/utils/crypto');
    await store.createSession({
      userId: googleUserId,
      tokenHash: hashOpaqueToken(sessionToken),
      csrfTokenHash: hashCsrfToken(csrfGoogle),
      idleExpiresAt: new Date(Date.now() + 3600_000),
      expiresAt: new Date(Date.now() + 86400_000),
    });

    const googleAgent = request.agent(app);
    const { SESSION_COOKIE_NAME } = await import('../src/middleware/sessionMiddleware');
    googleAgent.jar.setCookie(`${SESSION_COOKIE_NAME}=${sessionToken}; Path=/`);
    const googleProfileRes = await googleAgent.get('/api/v1/account/profile');
    expect(googleProfileRes.status).toBe(200);
    expect(googleProfileRes.body.data.hasPassword).toBe(false);

    const reqSetPwdOtp = await googleAgent
      .post('/api/v1/account/change-password/request-otp')
      .set('X-CSRF-Token', csrfGoogle)
      .send({});
    expect(reqSetPwdOtp.status).toBe(200);
    const pwdOtp = [...brevo.sentEmails]
      .reverse()
      .find((m) => m.category === 'PASSWORD_CHANGE_OTP' && m.toEmail === 'google.user@example.com')!
      .textContent.match(/\b\d{6}\b/)![0];

    const applySetPwd = await googleAgent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', csrfGoogle)
      .send({
        otp: pwdOtp,
        newPassword: 'GoogleNowHasPassword!9',
        confirmNewPassword: 'GoogleNowHasPassword!9',
      });
    expect(applySetPwd.status).toBe(200);
    const updatedGoogleUser = store.users.find((u) => u.id === googleUserId)!;
    expect(updatedGoogleUser.passwordHash).toBeTruthy();
    expect(updatedGoogleUser.authProvider).toBe('HYBRID');
  });

  it('enforces two-step Brevo OTP verification before changing password, syncs Firebase with rollback recovery, revokes other sessions, and sends security email', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    let failNextFirebaseUpdate = true;
    const mockFirebaseAuth: FirebaseAuthProvider = {
      isConfigured: () => true,
      hasPasswordVerificationSupport: () => true,
      verifyIdToken: async (): Promise<FirebaseDecodedIdToken> => {
        throw new UnauthorizedError('unused');
      },
      getUserByUid: async (): Promise<FirebaseUserRecordSummary | null> => null,
      getUserByEmail: async (): Promise<FirebaseUserRecordSummary | null> => ({
        uid: 'fb-alice-1',
        email: 'alice@example.com',
        emailVerified: true,
        disabled: false,
      }),
      createUser: async (): Promise<FirebaseUserRecordSummary> => {
        throw new ConflictError('exists');
      },
      updateUser: vi.fn(async (uid: string) => {
        if (failNextFirebaseUpdate) {
          failNextFirebaseUpdate = false;
          throw new Error('Transient Firebase update error');
        }
        return {
          uid,
          email: 'alice@example.com',
          emailVerified: true,
          disabled: false,
        };
      }),
      deleteUser: async () => undefined,
      revokeRefreshTokens: vi.fn(async () => undefined),
      verifyPasswordWithRestApi: vi.fn(
        async (_email: string, pwd: string) => pwd === 'CurrentStrong!123',
      ),
    };

    const authService = new AuthService({
      repository: store,
      emailSender: brevo,
      firebaseAuth: mockFirebaseAuth,
    });
    const userDashboardService = new UserDashboardService(store, brevo, mockFirebaseAuth);
    const adminService = new AdminService({
      authService,
      emailSender: brevo,
      firebaseAuth: mockFirebaseAuth,
    });
    const app = createApp({ authService, userDashboardService, adminService });

    const alice = await seedUser(store, {
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      password: 'CurrentStrong!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });
    store.users.find((u) => u.id === alice.id)!.firebaseUid = 'fb-alice-1';

    const sessionOne = await loginAs(
      app,
      'alice@example.com',
      'CurrentStrong!123',
      'Desktop-Chrome',
    );
    const sessionTwo = await loginAs(
      app,
      'alice@example.com',
      'CurrentStrong!123',
      'Mobile-Safari',
    );

    // Step 1: Reject wrong current password before dispatching OTP
    const wrongCurrentReq = await sessionTwo.agent
      .post('/api/v1/account/change-password/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'WrongPassword!123' });
    expect(wrongCurrentReq.status).toBe(401);

    // Step 1: Dispatch password-change OTP via Brevo
    const requestOtpRes = await sessionTwo.agent
      .post('/api/v1/account/change-password/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'CurrentStrong!123' });
    expect(requestOtpRes.status).toBe(200);
    expect(requestOtpRes.body.data.emailSent).toBe(true);
    expect(brevo.sentEmails.some((m) => m.category === 'PASSWORD_CHANGE_OTP')).toBe(true);

    const sentOtp = brevo.sentEmails
      .find((m) => m.category === 'PASSWORD_CHANGE_OTP')!
      .textContent.match(/\b(\d{6})\b/)![1]!;
    expect(JSON.stringify(store.passwordChangeOtps)).not.toContain(sentOtp);

    // Rapid resend cooldown enforced
    const cooldownRes = await sessionTwo.agent
      .post('/api/v1/account/change-password/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'CurrentStrong!123' });
    expect(cooldownRes.status).toBe(429);

    // Missing OTP or weak password fails validation cleanly
    const missingOtp = await sessionTwo.agent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'CurrentStrong!123',
        newPassword: 'BrandNewStrong!456',
        confirmNewPassword: 'BrandNewStrong!456',
      });
    expect(missingOtp.status).toBe(400);

    // Wrong OTP increments attempts and refuses update
    const wrongOtp = await sessionTwo.agent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'CurrentStrong!123',
        otp: sentOtp === '111111' ? '222222' : '111111',
        newPassword: 'BrandNewStrong!456',
        confirmNewPassword: 'BrandNewStrong!456',
      });
    expect(wrongOtp.status).toBe(400);

    // Distributed resilience: transient Firebase error leaves OTP unconsumed for clean retry
    const transientFailRes = await sessionTwo.agent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'CurrentStrong!123',
        otp: sentOtp,
        newPassword: 'BrandNewStrong!456',
        confirmNewPassword: 'BrandNewStrong!456',
      });
    expect(transientFailRes.status).toBe(500);
    expect(store.passwordChangeOtps[0]!.consumedAt).toBeNull();

    // Retry succeeds cleanly, syncs Firebase + DB, revokes other sessions & sends Brevo notice
    const successRes = await sessionTwo.agent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'CurrentStrong!123',
        otp: sentOtp,
        newPassword: 'BrandNewStrong!456',
        confirmNewPassword: 'BrandNewStrong!456',
      });
    expect(successRes.status).toBe(200);
    expect(successRes.body.data.revokedOtherSessionsCount).toBe(1);
    expect(successRes.body.data.notificationSent).toBe(true);
    expect(mockFirebaseAuth.updateUser).toHaveBeenCalledWith('fb-alice-1', {
      password: 'BrandNewStrong!456',
    });
    expect(mockFirebaseAuth.revokeRefreshTokens).toHaveBeenCalledWith('fb-alice-1');

    // One-time-use OTP cannot be replayed
    const replayOtp = await sessionTwo.agent
      .post('/api/v1/account/change-password')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'CurrentStrong!123',
        otp: sentOtp,
        newPassword: 'AnotherStrong!789',
        confirmNewPassword: 'AnotherStrong!789',
      });
    expect(replayOtp.status).toBe(400);

    const s2Check = await sessionTwo.agent.get('/api/v1/account/profile');
    expect(s2Check.status).toBe(200);

    const s1Check = await sessionOne.agent.get('/api/v1/account/profile');
    expect(s1Check.status).toBe(401);

    const updatedUser = store.users.find((u) => u.id === alice.id)!;
    expect(await verifyPassword(updatedUser.passwordHash!, 'BrandNewStrong!456')).toBe(true);
    expect(brevo.sentEmails.some((m) => m.category === 'PASSWORD_CHANGED_NOTICE')).toBe(true);
  });

  it('lists safe session metadata and enforces ownership when revoking sessions', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    const authService = new AuthService({ repository: store, emailSender: brevo });
    const userDashboardService = new UserDashboardService(store, brevo);
    const app = createApp({ authService, userDashboardService });

    await seedUser(store, {
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });
    await seedUser(store, {
      email: 'bob@example.com',
      fullName: 'Bob Private',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });

    const alicePhone = await loginAs(app, 'alice@example.com', 'StrongPass!123', 'Alice-Phone');
    const aliceLaptop = await loginAs(app, 'alice@example.com', 'StrongPass!123', 'Alice-Laptop');
    const bobLaptop = await loginAs(app, 'bob@example.com', 'StrongPass!123', 'Bob-Laptop');

    const listRes = await aliceLaptop.agent.get('/api/v1/account/sessions');
    expect(listRes.status).toBe(200);
    const aliceSessions = listRes.body.data.sessions as Array<{
      id: string;
      userAgent: string;
      isCurrent: boolean;
    }>;
    expect(aliceSessions).toHaveLength(2);
    expect(JSON.stringify(aliceSessions)).not.toContain('tokenHash');
    expect(JSON.stringify(aliceSessions)).not.toContain('csrfTokenHash');
    expect(aliceSessions.find((s) => s.userAgent === 'Alice-Laptop')?.isCurrent).toBe(true);
    expect(aliceSessions.find((s) => s.userAgent === 'Alice-Phone')?.isCurrent).toBe(false);

    const phoneSessionId = aliceSessions.find((s) => s.userAgent === 'Alice-Phone')!.id;
    const laptopSessionId = aliceSessions.find((s) => s.userAgent === 'Alice-Laptop')!.id;

    const selfDelete = await aliceLaptop.agent
      .delete(`/api/v1/account/sessions/${laptopSessionId}`)
      .set('X-CSRF-Token', aliceLaptop.csrfToken);
    expect(selfDelete.status).toBe(400);

    const bobList = await bobLaptop.agent.get('/api/v1/account/sessions');
    const bobSessionId = bobList.body.data.sessions[0].id as string;

    const crossUserRevoke = await aliceLaptop.agent
      .delete(`/api/v1/account/sessions/${bobSessionId}`)
      .set('X-CSRF-Token', aliceLaptop.csrfToken);
    expect(crossUserRevoke.status).toBe(404);
    expect((await bobLaptop.agent.get('/api/v1/account/profile')).status).toBe(200);

    const revokePhone = await aliceLaptop.agent
      .delete(`/api/v1/account/sessions/${phoneSessionId}`)
      .set('X-CSRF-Token', aliceLaptop.csrfToken);
    expect(revokePhone.status).toBe(200);
    expect((await alicePhone.agent.get('/api/v1/account/profile')).status).toBe(401);
  });

  it('persists notification preferences, enforces mandatory security alerts lock, and filters/paginates user activity safely', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    const authService = new AuthService({ repository: store, emailSender: brevo });
    const userDashboardService = new UserDashboardService(store, brevo);
    const app = createApp({ authService, userDashboardService });

    const alice = await seedUser(store, {
      email: 'alice@example.com',
      fullName: 'Alice Mercer',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });
    const bob = await seedUser(store, {
      email: 'bob@example.com',
      fullName: 'Bob Private',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });

    await store.recordAuditLog({
      actorUserId: alice.id,
      targetUserId: alice.id,
      action: 'ADMIN_LOGIN_FAILED',
      entityType: 'USER',
      entityId: alice.id,
    });
    await store.recordAuditLog({
      actorUserId: bob.id,
      targetUserId: bob.id,
      action: 'USER_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: bob.id,
    });

    const { agent, csrfToken } = await loginAs(app, 'alice@example.com', 'StrongPass!123');

    const prefsGet = await agent.get('/api/v1/account/notification-preferences');
    expect(prefsGet.status).toBe(200);
    expect(prefsGet.body.data.emailSecurityAlerts).toBe(true);
    expect(prefsGet.body.data.securityAlertsLocked).toBe(true);

    const disableSecurityRes = await agent
      .patch('/api/v1/account/notification-preferences')
      .set('X-CSRF-Token', csrfToken)
      .send({ emailSecurityAlerts: false });
    expect(disableSecurityRes.status).toBe(400);

    const updatePrefs = await agent
      .patch('/api/v1/account/notification-preferences')
      .set('X-CSRF-Token', csrfToken)
      .send({ emailAccountActivity: false });
    expect(updatePrefs.status).toBe(200);
    expect(updatePrefs.body.data.emailAccountActivity).toBe(false);
    expect(updatePrefs.body.data.emailSecurityAlerts).toBe(true);

    const activityRes = await agent.get(
      '/api/v1/dashboard/activity?page=1&pageSize=10&category=ALL',
    );
    expect(activityRes.status).toBe(200);
    const items = activityRes.body.data.items as UserActivityRecord[];
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items.some((item) => item.action === 'USER_NOTIFICATION_PREFERENCES_UPDATED')).toBe(
      true,
    );
    expect(items.some((item) => item.action === 'ADMIN_LOGIN_FAILED')).toBe(false);
    expect(items.some((item) => item.action === 'USER_PASSWORD_CHANGED')).toBe(false);
  });

  it('enforces two-step Brevo OTP verification before changing email for approved users and SUPER_ADMINs with Firebase sync and rollback safety', async () => {
    const store = new InMemoryUserDashboardStore();
    const brevo = new SpyBrevoSender();
    let updateEmailAttempts = 0;
    const mockFirebaseAuth = {
      isConfigured: () => true,
      hasPasswordVerificationSupport: () => true,
      verifyIdToken: async () => ({
        uid: 'fb-admin-1',
        email: 'admin-old@example.com',
        emailVerified: true,
      }),
      getUserByUid: async () => null,
      getUserByEmail: async (email: string) =>
        email === 'admin-old@example.com'
          ? { uid: 'fb-admin-1', email, emailVerified: true, disabled: false }
          : null,
      createUser: async () => ({
        uid: 'fb-new',
        email: 'unused@example.com',
        emailVerified: true,
        disabled: false,
      }),
      updateUser: async (uid: string, updates: { email?: string; emailVerified?: boolean }) => {
        updateEmailAttempts += 1;
        if (updateEmailAttempts === 1) {
          throw new Error('Transient Firebase email sync outage');
        }
        return {
          uid,
          email: updates.email ?? 'admin-old@example.com',
          emailVerified: true,
          disabled: false,
        };
      },
      deleteUser: async () => undefined,
      revokeRefreshTokens: async () => undefined,
      verifyPasswordWithRestApi: async (_email: string, password: string) =>
        password === 'AdminPass!123',
    } satisfies FirebaseAuthProvider;

    const authService = new AuthService({
      repository: store,
      emailSender: brevo,
      firebaseAuth: mockFirebaseAuth,
    });
    const userDashboardService = new UserDashboardService(store, brevo, mockFirebaseAuth);
    const adminService = new AdminService({
      authService,
      emailSender: brevo,
      firebaseAuth: mockFirebaseAuth,
    });
    const app = createApp({ authService, userDashboardService, adminService });

    const admin = await seedUser(store, {
      email: 'admin-old@example.com',
      fullName: 'Super Admin',
      password: 'AdminPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
      role: 'SUPER_ADMIN',
      firebaseUid: 'fb-admin-1',
    });
    await seedUser(store, {
      email: 'taken@example.com',
      fullName: 'Taken User',
      password: 'StrongPass!123',
      status: ACCOUNT_STATUSES.APPROVED,
    });

    const sessionOne = await loginAs(
      app,
      'admin-old@example.com',
      'AdminPass!123',
      'Session-1',
      brevo,
    );
    const sessionTwo = await loginAs(
      app,
      'admin-old@example.com',
      'AdminPass!123',
      'Session-2',
      brevo,
    );

    // Same email and taken email are rejected cleanly
    const sameEmail = await sessionTwo.agent
      .post('/api/v1/account/change-email/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'AdminPass!123', newEmail: 'admin-old@example.com' });
    expect(sameEmail.status).toBe(400);

    const takenEmail = await sessionTwo.agent
      .post('/api/v1/account/change-email/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'AdminPass!123', newEmail: 'taken@example.com' });
    expect(takenEmail.status).toBe(409);

    // Valid OTP request sends Brevo code to newEmail
    const requestOtp = await sessionTwo.agent
      .post('/api/v1/account/change-email/request-otp')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({ currentPassword: 'AdminPass!123', newEmail: 'admin-new@example.com' });
    expect(requestOtp.status).toBe(200);
    expect(requestOtp.body.data.emailSent).toBe(true);

    const otpEmail = brevo.sentEmails.find(
      (item) => item.category === 'EMAIL_CHANGE_OTP' && item.toEmail === 'admin-new@example.com',
    );
    expect(otpEmail).toBeTruthy();
    const sentOtp = otpEmail!.textContent.match(/\b\d{6}\b/)![0];

    // Transient Firebase failure leaves OTP unconsumed
    const transientFail = await sessionTwo.agent
      .post('/api/v1/account/change-email')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'AdminPass!123',
        newEmail: 'admin-new@example.com',
        otp: sentOtp,
      });
    expect(transientFail.status).toBe(500);
    expect(store.emailChangeOtps[0]!.consumedAt).toBeNull();

    // Retry succeeds, revokes other session, updates DB email, notifies old email
    const success = await sessionTwo.agent
      .post('/api/v1/account/change-email')
      .set('X-CSRF-Token', sessionTwo.csrfToken)
      .send({
        currentPassword: 'AdminPass!123',
        newEmail: 'admin-new@example.com',
        otp: sentOtp,
      });
    expect(success.status).toBe(200);
    expect(success.body.data.email).toBe('admin-new@example.com');
    expect(success.body.data.revokedOtherSessionsCount).toBe(1);
    expect(success.body.data.notificationSent).toBe(true);
    expect(store.users.find((u) => u.id === admin.id)!.email).toBe('admin-new@example.com');
    expect(
      brevo.sentEmails.some(
        (m) => m.category === 'EMAIL_CHANGED_NOTICE' && m.toEmail === 'admin-old@example.com',
      ),
    ).toBe(true);
    expect((await sessionOne.agent.get('/api/v1/account/profile')).status).toBe(401);
    expect((await sessionTwo.agent.get('/api/v1/account/profile')).status).toBe(200);
  });
});
