import crypto from 'node:crypto';
import request from 'supertest';
import { Pool } from 'pg';
import { createApp } from '../app';
import { env } from '../config/env';
import { buildPgPoolSslConfig } from '../database/pgPool';
import type {
  BrevoEmailSender,
  TransactionalEmailDeliveryResult,
} from '../integrations/brevo/brevoClient';
import type {
  AdminApprovalItem,
  AdminAuditLogItem,
  AdminRepository,
} from '../repositories/admin.repository';
import type {
  AdminLoginOtpRecord,
  AuditLogInput,
  AuthRepository,
  AuthUserRecord,
  EmailDeliveryLogInput,
  EmailVerificationOtpRecord,
  PasswordResetOtpRecord,
  SessionWithUserRecord,
  UserSessionRecord,
} from '../repositories/auth.repository';
import type { PaginatedResult } from '../repositories/base.repository';
import type {
  EmailChangeOtpRecord,
  NotificationPreferencesRecord,
  PasswordChangeConsumeResult,
  PasswordChangeOtpRecord,
  ProfileChangeConsumeResult,
  ProfileChangeOtpRecord,
  ProfileChangePendingPayload,
  ProfileChangeType,
  UpdatePasswordAndSessionsInput,
  UpdateUserProfileInput,
  UpsertNotificationPreferencesInput,
  UserActivityRecord,
  UserDashboardRepository,
  UserPasswordCredentialsRecord,
  UserProfileRecord,
  VerifyEmailChangeOtpInput,
  VerifyPasswordChangeOtpInput,
} from '../repositories/userDashboard.repository';
import { AdminService } from '../services/admin.service';
import { AuthService } from '../services/auth.service';
import { UserDashboardService } from '../services/userDashboard.service';
import { ACCOUNT_STATUSES } from '../types/accountStatus';
import { hashPassword } from '../utils/crypto';

function computePercentile(values: number[], pct: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Number(sorted[idx]!.toFixed(2));
}

class BenchStore implements AuthRepository, UserDashboardRepository, AdminRepository {
  users: AuthUserRecord[] = [];
  sessions: UserSessionRecord[] = [];
  emailOtps: EmailVerificationOtpRecord[] = [];
  resetOtps: PasswordResetOtpRecord[] = [];
  adminOtps: AdminLoginOtpRecord[] = [];
  passwordOtps: PasswordChangeOtpRecord[] = [];
  emailChangeOtps: EmailChangeOtpRecord[] = [];
  profileOtps: ProfileChangeOtpRecord[] = [];
  emailLogs: EmailDeliveryLogInput[] = [];
  auditLogs: AdminAuditLogItem[] = [];

  async findActiveUserByEmail(email: string) {
    return (
      this.users.find((u) => u.email.toLowerCase() === email.toLowerCase() && !u.deletedAt) ?? null
    );
  }
  async findActiveUserById(userId: string) {
    return this.users.find((u) => u.id === userId && !u.deletedAt) ?? null;
  }
  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    fullName: string;
    buildOtpHash: (id: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }) {
    const id = crypto.randomUUID();
    const user: AuthUserRecord = {
      id,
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
    const vid = crypto.randomUUID();
    this.emailOtps.push({
      id: vid,
      userId: id,
      email: user.email,
      otpHash: params.buildOtpHash(id),
      attempts: 0,
      maxAttempts: params.otpMaxAttempts,
      expiresAt: params.otpExpiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return { user, verificationId: vid };
  }
  async getLatestEmailVerification(userId: string) {
    const l = this.emailOtps.filter((o) => o.userId === userId);
    return l[l.length - 1] ?? null;
  }
  async countRecentEmailVerifications(userId: string, since: Date) {
    return this.emailOtps.filter((o) => o.userId === userId && o.createdAt >= since).length;
  }
  async getEmailVerificationOtpState(userId: string, since: Date) {
    return {
      latest: await this.getLatestEmailVerification(userId),
      recentCount: await this.countRecentEmailVerifications(userId, since),
    };
  }
  async issueEmailVerificationOtp(p: {
    userId: string;
    email: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }) {
    const id = crypto.randomUUID();
    this.emailOtps.push({
      id,
      userId: p.userId,
      email: p.email,
      otpHash: p.otpHash,
      attempts: 0,
      maxAttempts: p.maxAttempts,
      expiresAt: p.expiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return id;
  }
  async invalidateEmailVerificationById(id: string) {
    const row = this.emailOtps.find((o) => o.id === id);
    if (row) row.invalidatedAt = new Date();
  }
  async verifyEmailOtpAndTransitionToPendingApproval(p: {
    userId: string;
    verifyHash: (h: string) => boolean;
  }) {
    const active = this.emailOtps.filter(
      (o) => o.userId === p.userId && !o.consumedAt && !o.invalidatedAt,
    );
    const otp = active[active.length - 1];
    if (!otp) return { status: 'NOT_FOUND' as const };
    if (!p.verifyHash(otp.otpHash)) return { status: 'INVALID_CODE' as const };
    otp.consumedAt = new Date();
    const user = this.users.find((u) => u.id === p.userId)!;
    user.emailVerified = true;
    user.accountStatus = ACCOUNT_STATUSES.PENDING_APPROVAL;
    return { status: 'VERIFIED' as const, user };
  }
  async createSession(p: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
  }) {
    const s: UserSessionRecord = {
      id: p.id ?? crypto.randomUUID(),
      userId: p.userId,
      tokenHash: p.tokenHash,
      csrfTokenHash: p.csrfTokenHash,
      idleExpiresAt: p.idleExpiresAt,
      expiresAt: p.expiresAt,
      revokedAt: null,
      lastSeenAt: new Date(),
    };
    this.sessions.push(s);
    return s;
  }
  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const s = this.sessions.find((x) => x.tokenHash === tokenHash && !x.revokedAt);
    if (!s) return null;
    const u = this.users.find((x) => x.id === s.userId);
    return u ? { session: s, user: u } : null;
  }
  async touchSessionIdleExpiry(id: string, dt: Date) {
    const s = this.sessions.find((x) => x.id === id);
    if (s) s.idleExpiresAt = dt;
  }
  async revokeSessionById(id: string) {
    const s = this.sessions.find((x) => x.id === id);
    if (s) s.revokedAt = new Date();
  }
  async revokeAllUserSessions(userId: string) {
    for (const s of this.sessions) if (s.userId === userId) s.revokedAt = new Date();
  }
  async getLatestPasswordResetOtp(userId: string) {
    const l = this.resetOtps.filter((o) => o.userId === userId);
    return l[l.length - 1] ?? null;
  }
  async countRecentPasswordResetOtps(userId: string, since: Date) {
    return this.resetOtps.filter((o) => o.userId === userId && o.createdAt >= since).length;
  }
  async getPasswordResetOtpState(userId: string, since: Date) {
    return {
      latest: await this.getLatestPasswordResetOtp(userId),
      recentCount: await this.countRecentPasswordResetOtps(userId, since),
    };
  }
  async issuePasswordResetOtp(p: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }) {
    const id = crypto.randomUUID();
    this.resetOtps.push({
      id,
      userId: p.userId,
      otpHash: p.otpHash,
      attempts: 0,
      maxAttempts: p.maxAttempts,
      expiresAt: p.expiresAt,
      usedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return id;
  }
  async invalidatePasswordResetById(id: string) {
    const row = this.resetOtps.find((o) => o.id === id);
    if (row) row.invalidatedAt = new Date();
  }
  async verifyPasswordResetOtpAndChangePassword() {
    return { status: 'NOT_FOUND' as const };
  }
  async getLatestAdminLoginOtp(userId: string) {
    const l = this.adminOtps.filter((o) => o.userId === userId);
    return l[l.length - 1] ?? null;
  }
  async countRecentAdminLoginOtps(userId: string, since: Date) {
    return this.adminOtps.filter((o) => o.userId === userId && o.createdAt >= since).length;
  }
  async getAdminLoginOtpState(userId: string, since: Date) {
    return {
      latest: await this.getLatestAdminLoginOtp(userId),
      recentCount: await this.countRecentAdminLoginOtps(userId, since),
    };
  }
  async issueAdminLoginOtp(p: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }) {
    const id = crypto.randomUUID();
    this.adminOtps.push({
      id,
      userId: p.userId,
      otpHash: p.otpHash,
      attempts: 0,
      maxAttempts: p.maxAttempts,
      expiresAt: p.expiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return id;
  }
  async invalidateAdminLoginOtpById(id: string) {
    const row = this.adminOtps.find((o) => o.id === id);
    if (row) row.invalidatedAt = new Date();
  }
  async verifyAdminLoginOtpAndConsume(p: {
    userId: string;
    challengeId: string;
    verifyHash: (h: string) => boolean;
  }) {
    const row = this.adminOtps.find((o) => o.id === p.challengeId && o.userId === p.userId);
    if (!row || !p.verifyHash(row.otpHash)) return { status: 'INVALID_CODE' as const };
    row.consumedAt = new Date();
    const u = this.users.find((x) => x.id === p.userId);
    return { status: 'VERIFIED' as const, user: u };
  }
  async recordEmailDelivery(i: EmailDeliveryLogInput) {
    this.emailLogs.push(i);
  }
  async recordAuditLog(_i: AuditLogInput) {}

  // UserDashboardRepository stubs
  async getProfileByUserId(userId: string): Promise<UserProfileRecord | null> {
    const u = this.users.find((x) => x.id === userId);
    if (!u) return null;
    return {
      userId: u.id,
      email: u.email,
      emailVerified: u.emailVerified,
      emailVerifiedAt: u.emailVerifiedAt,
      role: u.role,
      accountStatus: u.accountStatus,
      fullName: u.fullName,
      displayName: null,
      countryCode: null,
      phoneNumber: null,
      phoneE164: null,
      phoneVerified: false,
      phoneVerifiedAt: null,
      timezone: 'UTC',
      hasPassword: u.passwordHash !== null,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      updatedAt: u.createdAt,
    };
  }
  async updateProfile(i: UpdateUserProfileInput): Promise<UserProfileRecord> {
    return (await this.getProfileByUserId(i.userId))!;
  }
  async getPasswordCredentials(userId: string): Promise<UserPasswordCredentialsRecord | null> {
    const u = this.users.find((x) => x.id === userId);
    return u
      ? {
          userId: u.id,
          email: u.email,
          fullName: u.fullName,
          passwordHash: u.passwordHash,
          firebaseUid: u.firebaseUid ?? null,
          accountStatus: u.accountStatus,
        }
      : null;
  }
  async getLatestPasswordChangeOtp() {
    return null;
  }
  async countRecentPasswordChangeOtps() {
    return 0;
  }
  async issuePasswordChangeOtp() {
    return crypto.randomUUID();
  }
  async invalidatePasswordChangeOtpById() {}
  async verifyPasswordChangeOtpAndUpdatePassword(
    _i: VerifyPasswordChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    return { status: 'NOT_FOUND' };
  }
  async isEmailTakenByAnotherUser() {
    return false;
  }
  async getLatestEmailChangeOtp(): Promise<EmailChangeOtpRecord | null> {
    return null;
  }
  async countRecentEmailChangeOtps() {
    return 0;
  }
  async issueEmailChangeOtp() {
    return crypto.randomUUID();
  }
  async invalidateEmailChangeOtpById() {}
  async verifyEmailChangeOtpAndUpdateEmail(
    _i: VerifyEmailChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    return { status: 'NOT_FOUND' };
  }
  async changePasswordAndRevokeOtherSessions(_i: UpdatePasswordAndSessionsInput) {
    return { revokedOtherSessionsCount: 0 };
  }
  async countActiveSessions() {
    return 1;
  }
  async listActiveSessions() {
    return [];
  }
  async findSessionForUser() {
    return null;
  }
  async revokeSessionForUser() {
    return true;
  }
  async getNotificationPreferences(userId: string): Promise<NotificationPreferencesRecord> {
    return {
      userId,
      emailSecurityAlerts: true,
      emailAccountActivity: true,
      emailDeliveryNotifications: true,
      emailScheduleReminders: false,
      updatedAt: new Date(),
    };
  }
  async upsertNotificationPreferences(i: UpsertNotificationPreferencesInput) {
    return this.getNotificationPreferences(i.userId);
  }
  async listUserActivity(): Promise<PaginatedResult<UserActivityRecord> & { totalPages: number }> {
    return { items: [], totalCount: 0, page: 1, pageSize: 20, totalPages: 1 };
  }
  async getProfileChangeOtpState(userId: string, since: Date) {
    const l = this.profileOtps.filter((o) => o.userId === userId);
    return {
      latest: l[l.length - 1] ?? null,
      recentCount: this.profileOtps.filter((o) => o.userId === userId && o.createdAt >= since)
        .length,
    };
  }
  async issueProfileChangeOtp(p: {
    userId: string;
    changeType: ProfileChangeType;
    pendingPayload: ProfileChangePendingPayload;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }) {
    const id = crypto.randomUUID();
    this.profileOtps.push({
      id,
      userId: p.userId,
      changeType: p.changeType,
      pendingPayload: p.pendingPayload,
      otpHash: p.otpHash,
      attempts: 0,
      maxAttempts: p.maxAttempts,
      expiresAt: p.expiresAt,
      consumedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return id;
  }
  async invalidateProfileChangeOtpById(id: string) {
    const row = this.profileOtps.find((o) => o.id === id);
    if (row) row.invalidatedAt = new Date();
  }
  async verifyProfileChangeOtpAndApply(i: {
    userId: string;
    verifyHash: (h: string, p: ProfileChangePendingPayload) => boolean;
  }): Promise<ProfileChangeConsumeResult> {
    const row = this.profileOtps[this.profileOtps.length - 1];
    if (!row || !i.verifyHash(row.otpHash, row.pendingPayload)) return { status: 'INVALID_CODE' };
    row.consumedAt = new Date();
    const u = this.users.find((x) => x.id === i.userId)!;
    u.fullName = row.pendingPayload.fullName ?? u.fullName;
    return { status: 'VERIFIED', profile: (await this.getProfileByUserId(i.userId))! };
  }

  // Minimal AdminRepository methods
  async getDashboardStats() {
    return {
      totalUsers: 1,
      emailVerificationPending: 0,
      pendingApproval: 0,
      approvedUsers: 1,
      rejectedUsers: 0,
      suspendedUsers: 0,
    };
  }
  async listApprovals(): Promise<PaginatedResult<AdminApprovalItem>> {
    return { items: [], totalCount: 0, page: 1, pageSize: 20 };
  }
  async getApprovalById() {
    return null;
  }
  async approvePendingRequest() {
    return { status: 'NOT_FOUND' as const };
  }
  async rejectPendingRequest() {
    return { status: 'NOT_FOUND' as const };
  }
  async listUsers() {
    return { items: [], totalCount: 0, page: 1, pageSize: 20 };
  }
  async getUserDetails() {
    return null;
  }
  async suspendUser() {
    return { status: 'NOT_FOUND' as const };
  }
  async reactivateUser() {
    return { status: 'NOT_FOUND' as const };
  }
  async listAuditLogs() {
    return { items: [], totalCount: 0, page: 1, pageSize: 20 };
  }
}

async function runBenchmark(): Promise<void> {
  const store = new BenchStore();
  let lastOtp = '';
  const stubEmail: BrevoEmailSender = {
    sendEmail: async (reqPayload): Promise<TransactionalEmailDeliveryResult> => {
      const m = reqPayload.textContent.match(/\b\d{6}\b/);
      if (m) lastOtp = m[0]!;
      return { status: 'SENT', messageId: `<bench-${Date.now()}>` };
    },
  };

  const authService = new AuthService({ repository: store, emailSender: stubEmail });
  const adminService = new AdminService({ repository: store, authService, emailSender: stubEmail });
  const userDashboardService = new UserDashboardService(store, stubEmail);

  const adminPass = 'BenchAdmin!123';
  const adminId = crypto.randomUUID();
  store.users.push({
    id: adminId,
    email: 'bench-admin@platform.test',
    passwordHash: await hashPassword(adminPass),
    fullName: 'Bench Admin',
    role: 'ADMIN',
    accountStatus: ACCOUNT_STATUSES.APPROVED,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: null,
    deletedAt: null,
    createdAt: new Date(),
  });

  const userPass = 'BenchUser!123';
  const userId = crypto.randomUUID();
  store.users.push({
    id: userId,
    email: 'bench-user@platform.test',
    passwordHash: await hashPassword(userPass),
    fullName: 'Bench User',
    role: 'USER',
    accountStatus: ACCOUNT_STATUSES.APPROVED,
    emailVerified: true,
    emailVerifiedAt: new Date(),
    lastLoginAt: null,
    deletedAt: null,
    createdAt: new Date(),
  });

  // Measure real 200/201 API handler + Argon2id/HMAC + validation p50/p95 across 15 iterations
  // Fresh Express app instance per iteration avoids synthetic localhost 429 skew while keeping all middleware active.
  const issueTimes: number[] = [];
  const verifyTimes: number[] = [];
  const loginTimes: number[] = [];
  const profileOtpRequestTimes: number[] = [];
  const profileOtpVerifyTimes: number[] = [];

  for (let i = 0; i < 15; i++) {
    const iterApp = createApp({ authService, adminService, userDashboardService });
    const email = `reg-bench-${i}@example.com`;
    const t0 = performance.now();
    const regRes = await request(iterApp)
      .post('/api/v1/auth/register')
      .send({
        fullName: `Bench Reg ${i}`,
        email,
        password: 'BenchUser!1234',
        confirmPassword: 'BenchUser!1234',
        acceptTerms: true,
      });
    if (regRes.status !== 201) {
      throw new Error(`Expected 201 on register bench iteration ${i}, got ${regRes.status}`);
    }
    issueTimes.push(performance.now() - t0);

    const t1 = performance.now();
    const verRes = await request(iterApp)
      .post('/api/v1/auth/verify-email')
      .send({ email, otp: lastOtp });
    if (verRes.status !== 200) {
      throw new Error(`Expected 200 on verify-email bench iteration ${i}, got ${verRes.status}`);
    }
    verifyTimes.push(performance.now() - t1);

    const t2 = performance.now();
    const loginRes = await request(iterApp).post('/api/v1/auth/login').send({
      email: 'bench-user@platform.test',
      password: userPass,
    });
    if (loginRes.status !== 200) {
      throw new Error(`Expected 200 on login bench iteration ${i}, got ${loginRes.status}`);
    }
    loginTimes.push(performance.now() - t2);

    const agent = request.agent(iterApp);
    const csrfRes = await agent.post('/api/v1/auth/login').send({
      email: 'bench-user@platform.test',
      password: userPass,
    });
    const csrfToken = String(csrfRes.body.data.csrfToken);

    const t3 = performance.now();
    const pReq = await agent
      .post('/api/v1/account/change-profile/request-otp')
      .set('X-CSRF-Token', csrfToken)
      .send({ fullName: `Bench Updated ${i}`, timezone: 'UTC' });
    if (pReq.status !== 200) {
      throw new Error(`Expected 200 on profile OTP request ${i}, got ${pReq.status}`);
    }
    profileOtpRequestTimes.push(performance.now() - t3);

    const t4 = performance.now();
    const pVer = await agent
      .post('/api/v1/account/change-profile')
      .set('X-CSRF-Token', csrfToken)
      .send({ otp: lastOtp });
    if (pVer.status !== 200) {
      throw new Error(`Expected 200 on profile OTP verify ${i}, got ${pVer.status}`);
    }
    profileOtpVerifyTimes.push(performance.now() - t4);
    store.profileOtps = [];
  }

  // Also measure live Supabase Postgres combined single-query OTP state check latency when DATABASE_URL is available
  const liveDbOtpQueryTimes: number[] = [];
  if (env.DATABASE_URL) {
    const pool = new Pool({
      connectionString: env.DATABASE_URL,
      ssl: buildPgPoolSslConfig(env.DATABASE_URL, env.NODE_ENV, env.DATABASE_SSL_CA),
      max: 2,
      connectionTimeoutMillis: 10_000,
    });
    try {
      // Warm pool connection first
      await pool.query('SELECT 1');
      const oneHourAgo = new Date(Date.now() - 3600_000);
      const dummyUserId = crypto.randomUUID();
      for (let i = 0; i < 10; i++) {
        const t = performance.now();
        await pool.query(
          `WITH latest AS (
             SELECT id, created_at, consumed_at, invalidated_at
             FROM password_change_otps
             WHERE user_id = $1
             ORDER BY created_at DESC
             LIMIT 1
           ),
           recent AS (
             SELECT COUNT(*)::int AS recent_count
             FROM password_change_otps
             WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
           )
           SELECT l.id, r.recent_count FROM recent r LEFT JOIN latest l ON TRUE`,
          [dummyUserId, oneHourAgo],
        );
        liveDbOtpQueryTimes.push(performance.now() - t);
      }
    } finally {
      await pool.end();
    }
  }

  console.log(
    JSON.stringify(
      {
        benchmark: 'whatsapp-scheduler-otp-and-auth',
        note: 'API timings exclude external Brevo network RTT; liveDbOtpQueryMs reflects direct Supabase Postgres single-CTE query timings',
        iterationsApi: issueTimes.length,
        otpRegisterIssueMs: {
          p50: computePercentile(issueTimes, 50),
          p95: computePercentile(issueTimes, 95),
        },
        otpVerifyEmailMs: {
          p50: computePercentile(verifyTimes, 50),
          p95: computePercentile(verifyTimes, 95),
        },
        userLoginMs: {
          p50: computePercentile(loginTimes, 50),
          p95: computePercentile(loginTimes, 95),
        },
        profileChangeOtpRequestMs: {
          p50: computePercentile(profileOtpRequestTimes, 50),
          p95: computePercentile(profileOtpRequestTimes, 95),
        },
        profileChangeOtpVerifyMs: {
          p50: computePercentile(profileOtpVerifyTimes, 50),
          p95: computePercentile(profileOtpVerifyTimes, 95),
        },
        liveDbOtpQueryMs:
          liveDbOtpQueryTimes.length > 0
            ? {
                iterations: liveDbOtpQueryTimes.length,
                p50: computePercentile(liveDbOtpQueryTimes, 50),
                p95: computePercentile(liveDbOtpQueryTimes, 95),
              }
            : null,
      },
      null,
      2,
    ),
  );
}

void runBenchmark();
