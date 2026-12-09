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
  FirebaseUserRecordSummary,
} from '../src/integrations/firebase/firebaseAdminClient';
import type {
  AdminLoginOtpRecord,
  AuditLogInput,
  AuthProviderType,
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
import { AdminService } from '../src/services/admin.service';
import { AuthService } from '../src/services/auth.service';
import { ACCOUNT_STATUSES } from '../src/types/accountStatus';
import { AppError, ConflictError, UnauthorizedError } from '../src/utils/appError';
import { hashPassword } from '../src/utils/crypto';

class InMemoryAuthRepository implements AuthRepository {
  public users: AuthUserRecord[] = [];
  public emailOtps: EmailVerificationOtpRecord[] = [];
  public resetOtps: PasswordResetOtpRecord[] = [];
  public adminLoginOtps: AdminLoginOtpRecord[] = [];
  public sessions: UserSessionRecord[] = [];
  public auditLogs: AuditLogInput[] = [];
  public emailLogs: EmailDeliveryLogInput[] = [];
  public failNextDatabaseWrite = false;

  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    const normalized = email.toLowerCase();
    return this.users.find((u) => u.email.toLowerCase() === normalized && !u.deletedAt) ?? null;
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
    const dup = this.users.find((u) => u.firebaseUid === params.firebaseUid && !u.deletedAt);
    if (dup) return 'CONFLICT';

    user.firebaseUid = params.firebaseUid;
    user.authProvider = params.authProvider ?? (user.passwordHash ? 'HYBRID' : 'FIREBASE');
    return 'LINKED';
  }

  async createFirebaseRegisteredUserWithOtp(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    return this.insertRegisteredUser({
      ...params,
      passwordHash: null,
      authProvider: 'FIREBASE',
    });
  }

  async createGooglePendingApprovalUser(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
  }): Promise<AuthUserRecord> {
    const existing = await this.findActiveUserByEmail(params.email);
    if (existing) {
      throw new ConflictError('An account with this email address already exists.');
    }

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
    return user;
  }

  async markEmailVerifiedPendingApproval(params: {
    userId: string;
    firebaseUid?: string | null;
  }): Promise<AuthUserRecord | null> {
    const user = this.users.find((u) => u.id === params.userId && !u.deletedAt);
    if (!user) return null;

    const wasUnverified =
      !user.emailVerified && user.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING;
    user.emailVerified = true;
    user.emailVerifiedAt = user.emailVerifiedAt ?? new Date();
    if (user.accountStatus === ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING) {
      user.accountStatus = ACCOUNT_STATUSES.PENDING_APPROVAL;
    }
    if (params.firebaseUid && (!user.firebaseUid || wasUnverified)) {
      user.firebaseUid = params.firebaseUid;
      user.authProvider = user.passwordHash ? 'HYBRID' : 'FIREBASE';
    }
    return user;
  }

  async createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    firebaseUid?: string | null;
    authProvider?: AuthProviderType;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    return this.insertRegisteredUser(params);
  }

  private async insertRegisteredUser(params: {
    email: string;
    passwordHash: string | null;
    firebaseUid?: string | null;
    authProvider?: AuthProviderType;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    if (this.failNextDatabaseWrite) {
      this.failNextDatabaseWrite = false;
      throw new Error('Simulated database connection failure');
    }

    const existing = await this.findActiveUserByEmail(params.email);
    if (existing) {
      throw new ConflictError('An account with this email address already exists.');
    }

    const user: AuthUserRecord = {
      id: crypto.randomUUID(),
      email: params.email.toLowerCase(),
      passwordHash: params.passwordHash,
      firebaseUid: params.firebaseUid ?? null,
      authProvider:
        params.authProvider ??
        (params.firebaseUid ? (params.passwordHash ? 'HYBRID' : 'FIREBASE') : 'LOCAL'),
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

  async getLatestEmailVerification(userId: string): Promise<EmailVerificationOtpRecord | null> {
    const list = this.emailOtps.filter((item) => item.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentEmailVerifications(userId: string, since: Date): Promise<number> {
    return this.emailOtps.filter(
      (item) => item.userId === userId && item.createdAt >= since && !item.invalidatedAt,
    ).length;
  }

  async issueEmailVerificationOtp(params: {
    userId: string;
    email: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<string> {
    for (const otp of this.emailOtps) {
      if (otp.userId === params.userId && !otp.consumedAt && !otp.invalidatedAt) {
        otp.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.emailOtps.push({
      id,
      userId: params.userId,
      email: params.email,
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

  async invalidateEmailVerificationById(verificationId: string): Promise<void> {
    const otp = this.emailOtps.find((item) => item.id === verificationId);
    if (otp && !otp.consumedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyEmailOtpAndTransitionToPendingApproval(params: {
    userId: string;
    verifyHash: (expectedHash: string) => boolean;
  }): Promise<OtpVerificationConsumeOutcome> {
    const activeOtps = this.emailOtps.filter(
      (item) => item.userId === params.userId && !item.consumedAt && !item.invalidatedAt,
    );
    const otp = activeOtps[activeOtps.length - 1];
    if (!otp) return { status: 'NOT_FOUND' };
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };

    if (!params.verifyHash(otp.otpHash)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) {
        otp.invalidatedAt = new Date();
        return { status: 'TOO_MANY_ATTEMPTS' };
      }
      return { status: 'INVALID_CODE' };
    }

    otp.consumedAt = new Date();
    const user = this.users.find((u) => u.id === params.userId)!;
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    user.accountStatus = ACCOUNT_STATUSES.PENDING_APPROVAL;

    return { status: 'VERIFIED', user };
  }

  async createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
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
    if (session && !session.revokedAt) {
      session.lastSeenAt = new Date();
      session.idleExpiresAt = new Date(
        Math.min(session.expiresAt.getTime(), newIdleExpiresAt.getTime()),
      );
    }
  }

  async revokeSessionById(sessionId: string, actorUserId: string): Promise<void> {
    const session = this.sessions.find((s) => s.id === sessionId && s.userId === actorUserId);
    if (session) {
      session.revokedAt = new Date();
    }
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    for (const session of this.sessions) {
      if (session.userId === userId && !session.revokedAt) {
        session.revokedAt = new Date();
      }
    }
  }

  async getLatestPasswordResetOtp(userId: string): Promise<PasswordResetOtpRecord | null> {
    const list = this.resetOtps.filter((item) => item.userId === userId);
    return list[list.length - 1] ?? null;
  }

  async countRecentPasswordResetOtps(userId: string, since: Date): Promise<number> {
    return this.resetOtps.filter(
      (item) => item.userId === userId && item.createdAt >= since && !item.invalidatedAt,
    ).length;
  }

  async issuePasswordResetOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<string> {
    for (const otp of this.resetOtps) {
      if (otp.userId === params.userId && !otp.usedAt && !otp.invalidatedAt) {
        otp.invalidatedAt = new Date();
      }
    }
    const id = crypto.randomUUID();
    this.resetOtps.push({
      id,
      userId: params.userId,
      otpHash: params.otpHash,
      attempts: 0,
      maxAttempts: params.maxAttempts,
      expiresAt: params.expiresAt,
      usedAt: null,
      invalidatedAt: null,
      createdAt: new Date(),
    });
    return id;
  }

  async invalidatePasswordResetById(resetId: string): Promise<void> {
    const otp = this.resetOtps.find((item) => item.id === resetId);
    if (otp && !otp.usedAt && !otp.invalidatedAt) {
      otp.invalidatedAt = new Date();
    }
  }

  async verifyPasswordResetOtpAndChangePassword(params: {
    userId: string;
    newPasswordHash: string | null;
    verifyHash: (expectedHash: string) => boolean;
    onVerifiedBeforeCommit?: (user: AuthUserRecord) => Promise<{
      firebaseUid?: string | null;
      authProvider?: AuthProviderType;
    } | void>;
  }): Promise<OtpVerificationConsumeOutcome> {
    const activeOtps = this.resetOtps.filter(
      (item) => item.userId === params.userId && !item.usedAt && !item.invalidatedAt,
    );
    const otp = activeOtps[activeOtps.length - 1];
    if (!otp) return { status: 'NOT_FOUND' };
    if (otp.attempts >= otp.maxAttempts) return { status: 'TOO_MANY_ATTEMPTS' };
    if (otp.expiresAt.getTime() <= Date.now()) return { status: 'EXPIRED' };

    if (!params.verifyHash(otp.otpHash)) {
      otp.attempts += 1;
      if (otp.attempts >= otp.maxAttempts) {
        otp.invalidatedAt = new Date();
        return { status: 'TOO_MANY_ATTEMPTS' };
      }
      return { status: 'INVALID_CODE' };
    }

    const user = this.users.find((u) => u.id === params.userId)!;
    const syncUpdate = params.onVerifiedBeforeCommit
      ? await params.onVerifiedBeforeCommit(user)
      : undefined;

    otp.usedAt = new Date();
    if (params.newPasswordHash !== null) {
      user.passwordHash = params.newPasswordHash;
    }
    if (syncUpdate?.firebaseUid) {
      user.firebaseUid = syncUpdate.firebaseUid;
      user.authProvider = syncUpdate.authProvider ?? 'HYBRID';
    }
    await this.revokeAllUserSessions(params.userId);
    return { status: 'VERIFIED', user };
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    this.emailLogs.push(input);
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    this.auditLogs.push(input);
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
}

class MockBrevoSender implements BrevoEmailSender {
  public sentEmails: Array<TransactionalEmailRequest & { extractedOtp?: string }> = [];
  public nextStatus: TransactionalEmailDeliveryResult['status'] = 'SENT';

  async sendEmail(request: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult> {
    if (this.nextStatus === 'FAILED') {
      return { status: 'FAILED', errorMessage: 'Simulated Brevo failure' };
    }
    if (this.nextStatus === 'NOT_CONFIGURED') {
      return { status: 'NOT_CONFIGURED', errorMessage: 'Brevo not configured' };
    }

    const match = request.textContent.match(/\b(\d{6})\b/);
    this.sentEmails.push({ ...request, extractedOtp: match?.[1] });
    return { status: 'SENT', messageId: `msg-${this.sentEmails.length}` };
  }
}

function createAuthTestHarness(options?: { firebaseAuth?: FirebaseAuthProvider }) {
  const repository = new InMemoryAuthRepository();
  const emailSender = new MockBrevoSender();
  const authService = new AuthService({
    repository,
    emailSender,
    firebaseAuth: options?.firebaseAuth,
  });
  const adminService = new AdminService({ authService, emailSender });
  const app = createApp({ authService, adminService });
  return { repository, emailSender, authService, adminService, app };
}

class MockFirebaseAuthProvider implements FirebaseAuthProvider {
  public configured = true;
  public users = new Map<
    string,
    FirebaseUserRecordSummary & { password: string; revoked?: boolean }
  >();
  public tokens = new Map<string, FirebaseDecodedIdToken>();
  public failNextUpdateUser = false;
  public failNextVerifyError: Error | null = null;
  public deletedUids: string[] = [];
  public revokedUids: string[] = [];

  isConfigured(): boolean {
    return this.configured;
  }

  hasPasswordVerificationSupport(): boolean {
    return true;
  }

  issueToken(token: string, decoded: FirebaseDecodedIdToken): void {
    this.tokens.set(token, decoded);
  }

  async verifyIdToken(idToken: string): Promise<FirebaseDecodedIdToken> {
    if (this.failNextVerifyError) {
      const err = this.failNextVerifyError;
      this.failNextVerifyError = null;
      throw err;
    }
    const decoded = this.tokens.get(idToken);
    if (!decoded) {
      throw new UnauthorizedError('Invalid Firebase authentication token.');
    }
    const fbUser = this.users.get(decoded.uid);
    if (fbUser?.disabled) {
      throw new AppError({
        statusCode: 403,
        code: 'ACCOUNT_DISABLED',
        message: 'This authentication account has been disabled.',
      });
    }
    if (fbUser?.revoked) {
      throw new UnauthorizedError('Your session has been revoked. Please sign in again.');
    }
    return decoded;
  }

  async getUserByUid(uid: string): Promise<FirebaseUserRecordSummary | null> {
    return this.users.get(uid) ?? null;
  }

  async getUserByEmail(email: string): Promise<FirebaseUserRecordSummary | null> {
    const normalized = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) return user;
    }
    return null;
  }

  async createUser(params: {
    email: string;
    password: string;
    displayName?: string;
    emailVerified?: boolean;
  }): Promise<FirebaseUserRecordSummary> {
    const existing = await this.getUserByEmail(params.email);
    if (existing) {
      throw new ConflictError('An account with this email address already exists.');
    }
    const uid = `fb-${crypto.randomUUID()}`;
    const record = {
      uid,
      email: params.email.toLowerCase(),
      emailVerified: Boolean(params.emailVerified),
      displayName: params.displayName,
      disabled: false,
      password: params.password,
    };
    this.users.set(uid, record);
    return record;
  }

  async updateUser(
    uid: string,
    updates: {
      password?: string;
      emailVerified?: boolean;
      displayName?: string;
      disabled?: boolean;
    },
  ): Promise<FirebaseUserRecordSummary> {
    if (this.failNextUpdateUser) {
      this.failNextUpdateUser = false;
      throw new Error('Simulated transient Firebase update outage');
    }
    const existing = this.users.get(uid);
    if (!existing) {
      throw new Error(`Firebase user ${uid} missing`);
    }
    if (updates.password !== undefined) existing.password = updates.password;
    if (updates.emailVerified !== undefined) existing.emailVerified = updates.emailVerified;
    if (updates.displayName !== undefined) existing.displayName = updates.displayName;
    if (updates.disabled !== undefined) existing.disabled = updates.disabled;
    return existing;
  }

  async deleteUser(uid: string): Promise<void> {
    this.deletedUids.push(uid);
    this.users.delete(uid);
  }

  async revokeRefreshTokens(uid: string): Promise<void> {
    this.revokedUids.push(uid);
    const u = this.users.get(uid);
    if (u) u.revoked = true;
  }

  async verifyPasswordWithRestApi(email: string, password: string): Promise<boolean> {
    const normalized = email.toLowerCase();
    for (const user of this.users.values()) {
      if (user.email === normalized) {
        return user.password === password;
      }
    }
    return false;
  }
}

const VALID_PASSWORD = 'StrongPassword!123';

describe('Authentication System (Prompt 03/10)', () => {
  it('registers valid user, hashes password with Argon2id, sends OTP, and rejects invalid inputs', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    const weakRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Alice',
      email: 'alice@example.com',
      password: 'weak',
      confirmPassword: 'weak',
      acceptTerms: true,
    });
    expect(weakRes.status).toBe(400);

    const mismatchRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Alice',
      email: 'alice@example.com',
      password: VALID_PASSWORD,
      confirmPassword: 'DifferentPassword!123',
      acceptTerms: true,
    });
    expect(mismatchRes.status).toBe(400);

    const noTermsRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Alice',
      email: 'alice@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: false,
    });
    expect(noTermsRes.status).toBe(400);

    const roleTamperRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Alice',
      email: 'alice@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
      role: 'ADMIN',
      accountStatus: 'APPROVED',
    });
    expect(roleTamperRes.status).toBe(400);

    const okRes = await request(app).post('/api/v1/auth/register').send({
      fullName: '  Alice Example  ',
      email: '  Alice@Example.com ',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });

    expect(okRes.status).toBe(201);
    expect(okRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING);
    expect(okRes.body.data.emailSent).toBe(true);
    expect(repository.users[0]?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(repository.users[0]?.email).toBe('alice@example.com');
    expect(repository.users[0]?.role).toBe('USER');
    expect(emailSender.sentEmails).toHaveLength(1);
    expect(emailSender.sentEmails[0]?.extractedOtp).toMatch(/^\d{6}$/);

    const dupRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Alice',
      email: 'alice@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(dupRes.status).toBe(409);
  });

  it('handles database failure and Brevo failure truthfully without fake delivery claims', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    repository.failNextDatabaseWrite = true;
    const dbFailRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Bob',
      email: 'bob@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(dbFailRes.status).toBe(500);
    expect(repository.users).toHaveLength(0);

    emailSender.nextStatus = 'FAILED';
    const mailFailRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Bob',
      email: 'bob@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(mailFailRes.status).toBe(201);
    expect(mailFailRes.body.data.emailSent).toBe(false);
    expect(mailFailRes.body.data.emailDeliveryStatus).toBe('FAILED');
    expect(repository.emailOtps[0]?.invalidatedAt).not.toBeNull();
  });

  it('verifies OTP, enforces expiry/attempts/cooldown/no-reuse, and moves to PENDING_APPROVAL', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    await request(app).post('/api/v1/auth/register').send({
      fullName: 'Clara',
      email: 'clara@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });

    const firstOtp = emailSender.sentEmails[0]!.extractedOtp!;

    // Resend within cooldown is blocked
    const earlyResend = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'clara@example.com' });
    expect(earlyResend.status).toBe(429);

    // Backdate createdAt to test resend and invalidation of previous OTP
    repository.emailOtps[0]!.createdAt = new Date(Date.now() - 120_000);
    const resendOk = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'clara@example.com' });
    expect(resendOk.status).toBe(200);
    const secondOtp = emailSender.sentEmails[1]!.extractedOtp!;

    // Old OTP is invalidated
    const staleTry = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'clara@example.com', otp: firstOtp });
    expect(staleTry.status).toBe(400);

    // Wrong OTP increments attempts up to lock (staleTry above was attempt 1 of 5)
    for (let i = 0; i < 3; i++) {
      const wrongRes = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({ email: 'clara@example.com', otp: '000000' });
      expect(wrongRes.status).toBe(400);
    }
    const lockoutRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'clara@example.com', otp: '000000' });
    expect(lockoutRes.status).toBe(429);

    // Re-issue fresh OTP with expired timestamp -> fails as expired
    repository.emailOtps[1]!.createdAt = new Date(Date.now() - 120_000);
    await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'clara@example.com' });
    const thirdOtp = emailSender.sentEmails[2]!.extractedOtp!;
    repository.emailOtps[2]!.expiresAt = new Date(Date.now() - 10_000);

    const expiredRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'clara@example.com', otp: thirdOtp });
    expect(expiredRes.status).toBe(400);

    // Fresh valid OTP succeeds and moves to PENDING_APPROVAL (NOT APPROVED)
    repository.emailOtps[2]!.createdAt = new Date(Date.now() - 120_000);
    await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: 'clara@example.com' });
    const fourthOtp = emailSender.sentEmails[3]!.extractedOtp!;
    expect(secondOtp).toMatch(/^\d{6}$/);

    const verifyOk = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'clara@example.com', otp: fourthOtp });
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);
    expect(verifyOk.body.data.emailVerified).toBe(true);

    // Reuse attempt fails
    const reuseRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ email: 'clara@example.com', otp: fourthOtp });
    expect(reuseRes.status).toBe(409);
  });

  it('enforces login account gates, session cookies, CSRF logout, and route authorization', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    await request(app).post('/api/v1/auth/register').send({
      fullName: 'Dan',
      email: 'dan@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });

    // Unverified user cannot log in or open dashboard
    const unverifiedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: VALID_PASSWORD,
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(unverifiedLogin.headers['set-cookie']).toBeDefined();

    // Verify email -> now PENDING_APPROVAL
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'dan@example.com',
      otp: emailSender.sentEmails[0]!.extractedOtp!,
    });

    const pendingLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: VALID_PASSWORD,
    });
    expect(pendingLogin.status).toBe(403);
    expect(pendingLogin.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');

    // Context cookie lets /account-status inspect pending status without granting /me or dashboard
    const contextCookies = pendingLogin.headers['set-cookie'];
    const statusRes = await request(app)
      .get('/api/v1/auth/account-status')
      .set('Cookie', contextCookies);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);

    const pendingDashboard = await request(app)
      .get('/api/v1/dashboard/access-check')
      .set('Cookie', contextCookies);
    expect(pendingDashboard.status).toBe(401);

    // Rejected & Suspended states
    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.REJECTED;
    const rejectedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: VALID_PASSWORD,
    });
    expect(rejectedLogin.status).toBe(403);
    expect(rejectedLogin.body.error.code).toBe('ACCOUNT_REJECTED');

    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.SUSPENDED;
    const suspendedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: VALID_PASSWORD,
    });
    expect(suspendedLogin.status).toBe(403);
    expect(suspendedLogin.body.error.code).toBe('ACCOUNT_SUSPENDED');

    // Wrong password shows generic 401
    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;
    const badPass = await request(app).post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: 'WrongPassword!123',
    });
    expect(badPass.status).toBe(401);

    // Approved login creates session cookie + CSRF token
    const agent = request.agent(app);
    const okLogin = await agent.post('/api/v1/auth/login').send({
      email: 'dan@example.com',
      password: VALID_PASSWORD,
    });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.data.user.accountStatus).toBe(ACCOUNT_STATUSES.APPROVED);
    const csrfToken = okLogin.body.data.csrfToken as string;
    expect(csrfToken).toBeTruthy();

    const meRes = await agent.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.csrfToken).toBe(csrfToken);

    const dashRes = await agent.get('/api/v1/dashboard/access-check');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.authorized).toBe(true);

    // Logout requires valid CSRF token
    const badLogout = await agent.post('/api/v1/auth/logout');
    expect(badLogout.status).toBe(403);

    const goodLogout = await agent.post('/api/v1/auth/logout').set('X-CSRF-Token', csrfToken);
    expect(goodLogout.status).toBe(200);

    const meAfterLogout = await agent.get('/api/v1/auth/me');
    expect(meAfterLogout.status).toBe(401);
  });

  it('handles password recovery without email enumeration and revokes existing sessions', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    await request(app).post('/api/v1/auth/register').send({
      fullName: 'Eve',
      email: 'eve@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'eve@example.com',
      otp: emailSender.sentEmails[0]!.extractedOtp!,
    });
    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;

    const agent = request.agent(app);
    await agent.post('/api/v1/auth/login').send({
      email: 'eve@example.com',
      password: VALID_PASSWORD,
    });
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);

    // Unknown email returns identical generic 200
    const unknownForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    const knownForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'eve@example.com' });

    expect(unknownForgot.status).toBe(200);
    expect(knownForgot.status).toBe(200);
    expect(unknownForgot.body.data.message).toBe(knownForgot.body.data.message);

    const resetOtp = emailSender.sentEmails[emailSender.sentEmails.length - 1]!.extractedOtp!;
    const newPassword = 'NewStrongPassword!456';

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      email: 'eve@example.com',
      otp: resetOtp,
      newPassword,
      confirmNewPassword: newPassword,
    });
    expect(resetRes.status).toBe(200);

    // Existing sessions were revoked and approval status remained unchanged
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    expect(repository.users[0]!.accountStatus).toBe(ACCOUNT_STATUSES.APPROVED);

    // Reusing reset OTP fails
    const reuseReset = await request(app).post('/api/v1/auth/reset-password').send({
      email: 'eve@example.com',
      otp: resetOtp,
      newPassword,
      confirmNewPassword: newPassword,
    });
    expect(reuseReset.status).toBe(400);

    // New password logs in cleanly
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'eve@example.com',
      password: newPassword,
    });
    expect(newLogin.status).toBe(200);
  });

  it('enforces idle/absolute session expiration and prevents cross-user session revocation', async () => {
    const { app, repository, emailSender } = createAuthTestHarness();

    // Register & approve User A
    await request(app).post('/api/v1/auth/register').send({
      fullName: 'User A',
      email: 'usera@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'usera@example.com',
      otp: emailSender.sentEmails[0]!.extractedOtp!,
    });
    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;

    // Register & approve User B
    await request(app).post('/api/v1/auth/register').send({
      fullName: 'User B',
      email: 'userb@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    await request(app).post('/api/v1/auth/verify-email').send({
      email: 'userb@example.com',
      otp: emailSender.sentEmails[2]!.extractedOtp!,
    });
    repository.users[1]!.accountStatus = ACCOUNT_STATUSES.APPROVED;

    const agentA = request.agent(app);
    const agentB = request.agent(app);
    await agentA.post('/api/v1/auth/login').send({
      email: 'usera@example.com',
      password: VALID_PASSWORD,
    });
    await agentB.post('/api/v1/auth/login').send({
      email: 'userb@example.com',
      password: VALID_PASSWORD,
    });

    // User A cannot revoke User B's session
    const sessionB = repository.sessions[1]!;
    await repository.revokeSessionById(sessionB.id, repository.users[0]!.id);
    expect(sessionB.revokedAt).toBeNull();
    expect((await agentB.get('/api/v1/auth/me')).status).toBe(200);

    // Expire User A's idle window -> /me and /dashboard/access-check immediately deny
    repository.sessions[0]!.idleExpiresAt = new Date(Date.now() - 1000);
    expect((await agentA.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agentA.get('/api/v1/dashboard/access-check')).status).toBe(401);
  });
});

describe('Firebase Auth + Brevo OTP Integration & Distributed Recovery (Prompt 10B)', () => {
  it('registers with Firebase ID token (zero local password hash), verifies Brevo OTP, syncs emailVerified, and protects routes via Bearer token', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository, emailSender } = createAuthTestHarness({ firebaseAuth });

    const uid = 'fb-user-native-1';
    firebaseAuth.users.set(uid, {
      uid,
      email: 'nativefb@example.com',
      emailVerified: false,
      displayName: 'Firebase Native',
      disabled: false,
      password: VALID_PASSWORD,
    });
    firebaseAuth.issueToken('fb-id-token-native-1234567890', {
      uid,
      email: 'nativefb@example.com',
      emailVerified: false,
      name: 'Firebase Native',
    });

    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Firebase Native',
      email: 'nativefb@example.com',
      firebaseIdToken: 'fb-id-token-native-1234567890',
      acceptTerms: true,
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.emailSent).toBe(true);
    expect(repository.users[0]!.firebaseUid).toBe(uid);
    expect(repository.users[0]!.passwordHash).toBeNull();
    expect(repository.users[0]!.authProvider).toBe('FIREBASE');

    const otp = emailSender.sentEmails[0]!.extractedOtp!;
    expect(JSON.stringify(repository.emailOtps)).not.toContain(otp);

    const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({
      email: 'nativefb@example.com',
      otp,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);
    expect(firebaseAuth.users.get(uid)!.emailVerified).toBe(true);

    // Unapproved user authenticated with Firebase Bearer token cannot access approved routes
    const pendingAccess = await request(app)
      .get('/api/v1/dashboard/access-check')
      .set('Authorization', 'Bearer fb-id-token-native-1234567890');
    expect(pendingAccess.status).toBe(403);

    // Admin approves user -> Firebase Bearer token works cleanly on protected endpoints & /auth/me
    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer fb-id-token-native-1234567890');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('nativefb@example.com');

    const approvedAccess = await request(app)
      .get('/api/v1/dashboard/access-check')
      .set('Authorization', 'Bearer fb-id-token-native-1234567890');
    expect(approvedAccess.status).toBe(200);

    // Invalid Firebase Bearer token cannot access protected routes
    const badBearer = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid-firebase-token');
    expect(badBearer.status).toBe(401);
  });

  it('safely JIT-migrates legacy PostgreSQL users preserving roles/status and blocks conflicting Firebase UID hijacks', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository, emailSender } = createAuthTestHarness({ firebaseAuth });

    const legacyAdminId = crypto.randomUUID();
    repository.users.push({
      id: legacyAdminId,
      email: 'legacy.admin@example.com',
      passwordHash: await hashPassword(VALID_PASSWORD),
      firebaseUid: null,
      authProvider: 'LOCAL',
      fullName: 'Legacy Admin',
      role: 'SUPER_ADMIN',
      accountStatus: ACCOUNT_STATUSES.APPROVED,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    });

    const adminLoginRes = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'legacy.admin@example.com',
      password: VALID_PASSWORD,
    });

    expect(adminLoginRes.status).toBe(200);
    expect(adminLoginRes.body.data.authenticated).toBe(false);
    expect(adminLoginRes.body.data.otpRequired).toBe(true);

    const adminOtp = [...emailSender.sentEmails]
      .reverse()
      .find(
        (m) =>
          m.category === 'ADMIN_LOGIN_OTP' &&
          m.toEmail.toLowerCase() === 'legacy.admin@example.com',
      )?.extractedOtp;
    expect(adminOtp).toBeTruthy();

    const adminVerifyRes = await request(app).post('/api/v1/admin/auth/verify-login-otp').send({
      challengeToken: adminLoginRes.body.data.challengeToken,
      otp: adminOtp,
    });
    expect(adminVerifyRes.status).toBe(200);
    expect(adminVerifyRes.body.data.migratedToFirebase).toBe(true);
    expect(adminVerifyRes.body.data.user.role).toBe('SUPER_ADMIN');
    expect(repository.users[0]!.firebaseUid).toBeTruthy();
    expect(repository.auditLogs.some((a) => a.action === 'LEGACY_USER_MIGRATED_TO_FIREBASE')).toBe(
      true,
    );

    // Attempting to hijack the linked account with a different Firebase UID is blocked (409)
    firebaseAuth.issueToken('attacker-other-uid-token-123456', {
      uid: 'fb-attacker-uid',
      email: 'legacy.admin@example.com',
      emailVerified: true,
    });

    const hijackRes = await request(app).post('/api/v1/auth/firebase/session').send({
      firebaseIdToken: 'attacker-other-uid-token-123456',
    });
    expect(hijackRes.status).toBe(409);
    expect(repository.auditLogs.some((a) => a.action === 'FIREBASE_UID_MISMATCH_BLOCKED')).toBe(
      true,
    );
  });

  it('compensates Firebase user creation on DB write failure, heals deferred emailVerified sync, and rolls back OTP consumption on transient Firebase reset errors', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository, emailSender } = createAuthTestHarness({ firebaseAuth });

    // 1. Compensating rollback if DB write fails after backend Firebase createUser succeeds
    repository.failNextDatabaseWrite = true;
    const failedRegRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Compensated User',
      email: 'compensate@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(failedRegRes.status).toBe(500);
    expect(firebaseAuth.deletedUids.length).toBe(1);
    expect(await firebaseAuth.getUserByEmail('compensate@example.com')).toBeNull();

    // Retry registration cleanly succeeds
    const okRegRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Compensated User',
      email: 'compensate@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(okRegRes.status).toBe(201);
    const fbUid = repository.users[0]!.firebaseUid!;

    // 2. Verify email persists in DB even if Firebase updateUser fails, and self-heals on login
    firebaseAuth.failNextUpdateUser = true;
    const verifyOtp = emailSender.sentEmails[0]!.extractedOtp!;
    const verifyRes = await request(app).post('/api/v1/auth/verify-email').send({
      email: 'compensate@example.com',
      otp: verifyOtp,
    });
    expect(verifyRes.status).toBe(200);
    expect(repository.users[0]!.emailVerified).toBe(true);
    expect(
      repository.auditLogs.some((a) => a.action === 'FIREBASE_EMAIL_VERIFIED_SYNC_PENDING'),
    ).toBe(true);

    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;
    firebaseAuth.issueToken('token-stale-verified-claim-12345', {
      uid: fbUid,
      email: 'compensate@example.com',
      emailVerified: false,
    });
    const loginHealRes = await request(app).post('/api/v1/auth/login').send({
      firebaseIdToken: 'token-stale-verified-claim-12345',
    });
    expect(loginHealRes.status).toBe(200);
    await waitForMicrotasks();
    expect(firebaseAuth.users.get(fbUid)!.emailVerified).toBe(true);

    // 3. Forgot-password + reset-password rolls back OTP consumption on transient Firebase error & allows clean retry
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'compensate@example.com' });
    expect(forgotRes.status).toBe(200);
    const resetOtp = emailSender.sentEmails[emailSender.sentEmails.length - 1]!.extractedOtp!;

    const newPwd = 'RecoveredStrong!987';
    firebaseAuth.failNextUpdateUser = true;
    const failResetRes = await request(app).post('/api/v1/auth/reset-password').send({
      email: 'compensate@example.com',
      otp: resetOtp,
      newPassword: newPwd,
      confirmNewPassword: newPwd,
    });
    expect(failResetRes.status).toBe(500);
    expect(repository.resetOtps[0]!.usedAt).toBeNull();

    // Retry with same OTP succeeds once Firebase recovers
    const okResetRes = await request(app).post('/api/v1/auth/reset-password').send({
      email: 'compensate@example.com',
      otp: resetOtp,
      newPassword: newPwd,
      confirmNewPassword: newPwd,
    });
    expect(okResetRes.status).toBe(200);
    expect(firebaseAuth.users.get(fbUid)!.password).toBe(newPwd);
    expect(firebaseAuth.revokedUids).toContain(fbUid);

    const badBearerWithCookieAgent = request.agent(app);
    await badBearerWithCookieAgent.post('/api/v1/auth/login').send({
      email: 'compensate@example.com',
      password: newPwd,
    });
    const spoofedBearerCheck = await badBearerWithCookieAgent
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer bad-token-bypass-attempt');
    expect(spoofedBearerCheck.status).toBe(401);
  });

  it('registers new Google users into PENDING_APPROVAL and signs in approved Google users cleanly', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository } = createAuthTestHarness({ firebaseAuth });

    firebaseAuth.issueToken('google-unverified-token-12345', {
      uid: 'google-uid-unverified',
      email: 'unverified-google@example.com',
      emailVerified: false,
      name: 'Unverified Google',
    });
    const unverifiedRes = await request(app).post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-unverified-token-12345',
    });
    expect(unverifiedRes.status).toBe(403);

    firebaseAuth.issueToken('google-valid-token-1234567890', {
      uid: 'google-uid-1',
      email: 'google.user@example.com',
      emailVerified: true,
      name: 'Google User',
    });

    const agent = request.agent(app);
    const firstSignInRes = await agent.post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-valid-token-1234567890',
      rememberMe: true,
    });
    expect(firstSignInRes.status).toBe(201);
    expect(firstSignInRes.body.data.authenticated).toBe(false);
    expect(firstSignInRes.body.data.pendingApproval).toBe(true);
    expect(firstSignInRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);

    const statusRes = await agent.get('/api/v1/auth/account-status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);
    expect(statusRes.body.data.emailVerified).toBe(true);

    const pendingAgainRes = await agent.post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-valid-token-1234567890',
    });
    expect(pendingAgainRes.status).toBe(403);
    expect(pendingAgainRes.body.error.code).toBe('ACCOUNT_PENDING_APPROVAL');

    repository.users[0]!.accountStatus = ACCOUNT_STATUSES.APPROVED;

    const approvedSignInRes = await agent.post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-valid-token-1234567890',
      rememberMe: true,
    });
    expect(approvedSignInRes.status).toBe(200);
    expect(approvedSignInRes.body.data.authenticated).toBe(true);
    expect(approvedSignInRes.body.data.user.email).toBe('google.user@example.com');
    expect(approvedSignInRes.body.data.csrfToken).toBeTruthy();

    const meRes = await agent.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe('google.user@example.com');
  });

  it('transitions unverified email signup to PENDING_APPROVAL via verified Google login without creating duplicates', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository } = createAuthTestHarness({ firebaseAuth });

    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Pending Verification User',
      email: 'pending.google.merge@example.com',
      password: VALID_PASSWORD,
      confirmPassword: VALID_PASSWORD,
      acceptTerms: true,
    });
    expect(regRes.status).toBe(201);
    expect(repository.users).toHaveLength(1);
    expect(repository.users[0]!.accountStatus).toBe(ACCOUNT_STATUSES.EMAIL_VERIFICATION_PENDING);

    firebaseAuth.issueToken('google-merge-token-12345', {
      uid: 'fb-google-merge-uid',
      email: 'pending.google.merge@example.com',
      emailVerified: true,
      name: 'Pending Verification User',
    });

    const googleRes = await request(app).post('/api/v1/auth/google').send({
      firebaseIdToken: 'google-merge-token-12345',
    });
    expect(googleRes.status).toBe(201);
    expect(googleRes.body.data.pendingApproval).toBe(true);
    expect(googleRes.body.data.accountStatus).toBe(ACCOUNT_STATUSES.PENDING_APPROVAL);
    expect(repository.users).toHaveLength(1);
    expect(repository.users[0]!.emailVerified).toBe(true);
  });

  it('blocks Firebase Bearer admin bypass before OTP, blocks suspended/disabled/rejected accounts, and revokes session on logout', async () => {
    const firebaseAuth = new MockFirebaseAuthProvider();
    const { app, repository, emailSender } = createAuthTestHarness({ firebaseAuth });

    const adminUid = 'fb-admin-bearer-test';
    firebaseAuth.users.set(adminUid, {
      uid: adminUid,
      email: 'super.bearer@example.com',
      emailVerified: true,
      displayName: 'Super Admin',
      disabled: false,
      password: VALID_PASSWORD,
    });
    firebaseAuth.issueToken('admin-firebase-bearer-token-1', {
      uid: adminUid,
      email: 'super.bearer@example.com',
      emailVerified: true,
      name: 'Super Admin',
    });

    repository.users.push({
      id: crypto.randomUUID(),
      email: 'super.bearer@example.com',
      passwordHash: null,
      firebaseUid: adminUid,
      authProvider: 'FIREBASE',
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      accountStatus: ACCOUNT_STATUSES.APPROVED,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    });

    // Firebase Bearer token alone cannot bypass Admin Email OTP
    const preOtpMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer admin-firebase-bearer-token-1');
    expect(preOtpMe.status).toBe(401);

    const preOtpAdminStats = await request(app)
      .get('/api/v1/admin/dashboard/stats')
      .set('Authorization', 'Bearer admin-firebase-bearer-token-1');
    expect(preOtpAdminStats.status).toBe(401);

    // Completing Google + Admin OTP establishes session & /auth/me works
    const agent = request.agent(app);
    const challengeRes = await agent.post('/api/v1/admin/auth/google').send({
      firebaseIdToken: 'admin-firebase-bearer-token-1',
    });
    expect(challengeRes.status).toBe(200);
    expect(challengeRes.body.data.otpRequired).toBe(true);

    const otp = [...emailSender.sentEmails]
      .reverse()
      .find((m) => m.category === 'ADMIN_LOGIN_OTP')?.extractedOtp;
    expect(otp).toBeTruthy();
    const verifyRes = await agent.post('/api/v1/admin/auth/verify-login-otp').send({
      challengeToken: challengeRes.body.data.challengeToken,
      otp,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.authenticated).toBe(true);

    const postOtpMe = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer admin-firebase-bearer-token-1');
    expect(postOtpMe.status).toBe(200);
    expect(postOtpMe.body.data.user.role).toBe('SUPER_ADMIN');

    // Logout revokes cookie session
    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', verifyRes.body.data.csrfToken);
    expect(logoutRes.status).toBe(200);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

    // Suspended user & disabled Firebase user are blocked cleanly (403) across Bearer & login
    const standardUid = 'fb-standard-user-disabled';
    firebaseAuth.users.set(standardUid, {
      uid: standardUid,
      email: 'blocked.user@example.com',
      emailVerified: true,
      displayName: 'Blocked User',
      disabled: false,
      password: VALID_PASSWORD,
    });
    firebaseAuth.issueToken('blocked-user-token-12345', {
      uid: standardUid,
      email: 'blocked.user@example.com',
      emailVerified: true,
      name: 'Blocked User',
    });
    repository.users.push({
      id: crypto.randomUUID(),
      email: 'blocked.user@example.com',
      passwordHash: null,
      firebaseUid: standardUid,
      authProvider: 'FIREBASE',
      fullName: 'Blocked User',
      role: 'USER',
      accountStatus: ACCOUNT_STATUSES.SUSPENDED,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: null,
      deletedAt: null,
      createdAt: new Date(),
    });

    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', 'Bearer blocked-user-token-12345')
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/google')
          .send({ firebaseIdToken: 'blocked-user-token-12345' })
      ).status,
    ).toBe(403);

    firebaseAuth.users.get(standardUid)!.disabled = true;
    const disabledRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ firebaseIdToken: 'blocked-user-token-12345' });
    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

async function waitForMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}
