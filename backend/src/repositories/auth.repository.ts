import type { PoolClient } from 'pg';
import { queryDb, withTransaction } from '../database/pgPool';
import type { BrevoEmailCategory } from '../integrations/brevo/brevoClient';
import type { AccountStatus } from '../types/accountStatus';
import type { UserRole } from '../types/roles';
import { ConflictError } from '../utils/appError';

export type AuthProviderType = 'LOCAL' | 'FIREBASE' | 'HYBRID';

export interface AuthUserRecord {
  id: string;
  email: string;
  passwordHash: string | null;
  firebaseUid?: string | null;
  authProvider?: AuthProviderType;
  fullName: string;
  role: UserRole;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface EmailVerificationOtpRecord {
  id: string;
  userId: string;
  email: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface PasswordResetOtpRecord {
  id: string;
  userId: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  usedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface AdminLoginOtpRecord {
  id: string;
  userId: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  csrfTokenHash: string;
  idleExpiresAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date;
}

export interface SessionWithUserRecord {
  session: UserSessionRecord;
  user: AuthUserRecord;
}

export interface AuditLogInput {
  actorUserId: string | null;
  targetUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface EmailDeliveryLogInput {
  userId: string | null;
  recipientEmail: string;
  category: BrevoEmailCategory;
  providerMessageId?: string;
  status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  errorMessage?: string;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  attemptCount?: number;
  dedupeKey?: string | null;
}

export interface OtpVerificationConsumeOutcome {
  status: 'VERIFIED' | 'NOT_FOUND' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'INVALID_CODE';
  user?: AuthUserRecord;
}

export type FirebaseUidLinkOutcome = 'LINKED' | 'ALREADY_LINKED_SAME' | 'CONFLICT' | 'NOT_FOUND';

export interface AuthRepository {
  findActiveUserByEmail(email: string): Promise<AuthUserRecord | null>;
  findActiveUserById(userId: string): Promise<AuthUserRecord | null>;
  findActiveUserByFirebaseUid?(firebaseUid: string): Promise<AuthUserRecord | null>;
  linkFirebaseUid?(params: {
    userId: string;
    firebaseUid: string;
    authProvider?: AuthProviderType;
  }): Promise<FirebaseUidLinkOutcome>;

  createRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string;
    firebaseUid?: string | null;
    authProvider?: AuthProviderType;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ user: AuthUserRecord; verificationId: string }>;

  createFirebaseRegisteredUserWithOtp?(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ user: AuthUserRecord; verificationId: string }>;

  createGooglePendingApprovalUser?(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuthUserRecord>;

  getLatestEmailVerification(userId: string): Promise<EmailVerificationOtpRecord | null>;
  countRecentEmailVerifications(userId: string, since: Date): Promise<number>;

  issueEmailVerificationOtp(params: {
    userId: string;
    email: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<string>;

  invalidateEmailVerificationById(verificationId: string): Promise<void>;

  verifyEmailOtpAndTransitionToPendingApproval(params: {
    userId: string;
    verifyHash: (expectedHash: string) => boolean;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<OtpVerificationConsumeOutcome>;

  markEmailVerifiedPendingApproval?(params: {
    userId: string;
    firebaseUid?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuthUserRecord | null>;

  createSession(params: {
    id?: string;
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    idleExpiresAt: Date;
    expiresAt: Date;
    ipAddress?: string | null;
    userAgent?: string | null;
    updateLastLogin?: boolean;
  }): Promise<UserSessionRecord>;

  findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null>;
  touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date): Promise<void>;
  revokeSessionById(sessionId: string, actorUserId: string): Promise<void>;
  revokeAllUserSessions(userId: string): Promise<void>;

  getLatestPasswordResetOtp(userId: string): Promise<PasswordResetOtpRecord | null>;
  countRecentPasswordResetOtps(userId: string, since: Date): Promise<number>;

  issuePasswordResetOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<string>;

  invalidatePasswordResetById(resetId: string): Promise<void>;

  verifyPasswordResetOtpAndChangePassword(params: {
    userId: string;
    newPasswordHash: string | null;
    verifyHash: (expectedHash: string) => boolean;
    onVerifiedBeforeCommit?: (user: AuthUserRecord) => Promise<{
      firebaseUid?: string | null;
      authProvider?: AuthProviderType;
    } | void>;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<OtpVerificationConsumeOutcome>;

  recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void>;
  recordAuditLog(input: AuditLogInput): Promise<void>;

  listActiveAdminRecipients?(): Promise<Array<{ id: string; email: string; fullName: string }>>;
  getLatestAdminLoginOtp?(userId: string): Promise<AdminLoginOtpRecord | null>;
  countRecentAdminLoginOtps?(userId: string, since: Date): Promise<number>;
  issueAdminLoginOtp?(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  }): Promise<string>;
  invalidateAdminLoginOtpById?(otpId: string): Promise<void>;
  verifyAdminLoginOtpAndConsume?(params: {
    userId: string;
    challengeId: string;
    verifyHash: (expectedHash: string) => boolean;
  }): Promise<OtpVerificationConsumeOutcome>;
  getEmailVerificationOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: EmailVerificationOtpRecord | null; recentCount: number }>;
  getPasswordResetOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: PasswordResetOtpRecord | null; recentCount: number }>;
  getAdminLoginOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: AdminLoginOtpRecord | null; recentCount: number }>;
  createInAppNotifications?(
    items: Array<{
      userId: string;
      category: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    }>,
  ): Promise<void>;
}

interface JoinedUserRow {
  id: string;
  email: string;
  password_hash: string | null;
  firebase_uid: string | null;
  auth_provider: AuthProviderType;
  full_name: string;
  role: UserRole;
  account_status: AccountStatus;
  email_verified: boolean;
  email_verified_at: Date | null;
  last_login_at: Date | null;
  deleted_at: Date | null;
  created_at: Date;
}

function mapUserRow(row: JoinedUserRow): AuthUserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    firebaseUid: row.firebase_uid,
    authProvider: row.auth_provider,
    fullName: row.full_name,
    role: row.role,
    accountStatus: row.account_status,
    emailVerified: row.email_verified,
    emailVerifiedAt: row.email_verified_at,
    lastLoginAt: row.last_login_at,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
  };
}

async function insertAuditLogWithClient(client: PoolClient, input: AuditLogInput): Promise<void> {
  await client.query(
    `INSERT INTO admin_audit_logs (
       actor_user_id, target_user_id, action, entity_type, entity_id, metadata, request_id, ip_address, user_agent
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::inet, $9)`,
    [
      input.actorUserId,
      input.targetUserId,
      input.action,
      input.entityType,
      input.entityId,
      JSON.stringify(input.metadata ?? {}),
      input.requestId ?? null,
      input.ipAddress ?? null,
      input.userAgent ?? null,
    ],
  );
}

export class PgAuthRepository implements AuthRepository {
  async findActiveUserByEmail(email: string): Promise<AuthUserRecord | null> {
    const result = await queryDb<JoinedUserRow>(
      `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
              COALESCE(ur.role, 'USER'::user_role_enum) AS role,
              u.account_status, u.email_verified, u.email_verified_at,
              u.last_login_at, u.deleted_at, u.created_at
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.email = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
       ORDER BY CASE ur.role
         WHEN 'SUPER_ADMIN' THEN 1
         WHEN 'ADMIN' THEN 2
         WHEN 'SUPPORT' THEN 3
         ELSE 4
       END
       LIMIT 1`,
      [email],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async findActiveUserById(userId: string): Promise<AuthUserRecord | null> {
    const result = await queryDb<JoinedUserRow>(
      `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
              COALESCE(ur.role, 'USER'::user_role_enum) AS role,
              u.account_status, u.email_verified, u.email_verified_at,
              u.last_login_at, u.deleted_at, u.created_at
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
       ORDER BY CASE ur.role
         WHEN 'SUPER_ADMIN' THEN 1
         WHEN 'ADMIN' THEN 2
         WHEN 'SUPPORT' THEN 3
         ELSE 4
       END
       LIMIT 1`,
      [userId],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async findActiveUserByFirebaseUid(firebaseUid: string): Promise<AuthUserRecord | null> {
    const result = await queryDb<JoinedUserRow>(
      `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
              COALESCE(ur.role, 'USER'::user_role_enum) AS role,
              u.account_status, u.email_verified, u.email_verified_at,
              u.last_login_at, u.deleted_at, u.created_at
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.firebase_uid = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
       ORDER BY CASE ur.role
         WHEN 'SUPER_ADMIN' THEN 1
         WHEN 'ADMIN' THEN 2
         WHEN 'SUPPORT' THEN 3
         ELSE 4
       END
       LIMIT 1`,
      [firebaseUid],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async linkFirebaseUid(params: {
    userId: string;
    firebaseUid: string;
    authProvider?: AuthProviderType;
  }): Promise<FirebaseUidLinkOutcome> {
    return withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        firebase_uid: string | null;
        password_hash: string | null;
      }>(
        `SELECT id, firebase_uid, password_hash
         FROM users
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL
         FOR UPDATE`,
        [params.userId],
      );

      const row = existing.rows[0];
      if (!row) return 'NOT_FOUND';
      if (row.firebase_uid === params.firebaseUid) return 'ALREADY_LINKED_SAME';
      if (row.firebase_uid && row.firebase_uid !== params.firebaseUid) return 'CONFLICT';

      const targetProvider: AuthProviderType =
        params.authProvider ?? (row.password_hash ? 'HYBRID' : 'FIREBASE');

      try {
        await client.query(
          `UPDATE users
           SET firebase_uid = $2,
               auth_provider = $3
           WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
          [params.userId, params.firebaseUid, targetProvider],
        );
        return 'LINKED';
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          (error as { code?: string }).code === '23505'
        ) {
          return 'CONFLICT';
        }
        throw error;
      }
    });
  }

  async createFirebaseRegisteredUserWithOtp(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    return this.insertRegisteredUserWithOtp({
      ...params,
      passwordHash: null,
      authProvider: 'FIREBASE',
    });
  }

  async createGooglePendingApprovalUser(params: {
    email: string;
    firebaseUid: string;
    fullName: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuthUserRecord> {
    return withTransaction(async (client) => {
      try {
        const userResult = await client.query<{
          id: string;
          email: string;
          password_hash: string | null;
          firebase_uid: string | null;
          auth_provider: AuthProviderType;
          account_status: AccountStatus;
          email_verified: boolean;
          email_verified_at: Date | null;
          last_login_at: Date | null;
          deleted_at: Date | null;
          created_at: Date;
        }>(
          `INSERT INTO users (
             email, password_hash, firebase_uid, auth_provider, account_status, email_verified, email_verified_at
           )
           VALUES ($1, NULL, $2, 'FIREBASE', 'PENDING_APPROVAL', TRUE, NOW())
           RETURNING id, email, password_hash, firebase_uid, auth_provider, account_status,
                     email_verified, email_verified_at, last_login_at, deleted_at, created_at`,
          [params.email, params.firebaseUid],
        );
        const userRow = userResult.rows[0];

        await client.query(
          `INSERT INTO user_profiles (user_id, full_name, terms_accepted_at)
           VALUES ($1, $2, NOW())`,
          [userRow.id, params.fullName],
        );

        await client.query(
          `INSERT INTO user_roles (user_id, role)
           VALUES ($1, 'USER')`,
          [userRow.id],
        );

        await client.query(
          `INSERT INTO approval_requests (user_id, status)
           VALUES ($1, 'PENDING')
           ON CONFLICT DO NOTHING`,
          [userRow.id],
        );

        await insertAuditLogWithClient(client, {
          actorUserId: userRow.id,
          targetUserId: userRow.id,
          action: 'USER_REGISTERED',
          entityType: 'users',
          entityId: userRow.id,
          metadata: {
            initialStatus: 'PENDING_APPROVAL',
            authProvider: 'FIREBASE',
            signInProvider: 'google',
          },
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        return {
          id: userRow.id,
          email: userRow.email,
          passwordHash: userRow.password_hash,
          firebaseUid: userRow.firebase_uid,
          authProvider: userRow.auth_provider,
          fullName: params.fullName,
          role: 'USER',
          accountStatus: userRow.account_status,
          emailVerified: userRow.email_verified,
          emailVerifiedAt: userRow.email_verified_at,
          lastLoginAt: userRow.last_login_at,
          deletedAt: userRow.deleted_at,
          createdAt: userRow.created_at,
        };
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          (error as { code?: string }).code === '23505'
        ) {
          throw new ConflictError('An account with this email address already exists.');
        }
        throw error;
      }
    });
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
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    return this.insertRegisteredUserWithOtp(params);
  }

  private async insertRegisteredUserWithOtp(params: {
    email: string;
    passwordHash: string | null;
    firebaseUid?: string | null;
    authProvider?: AuthProviderType;
    fullName: string;
    buildOtpHash: (userId: string) => string;
    otpExpiresAt: Date;
    otpMaxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ user: AuthUserRecord; verificationId: string }> {
    return withTransaction(async (client) => {
      const authProvider: AuthProviderType =
        params.authProvider ??
        (params.firebaseUid ? (params.passwordHash ? 'HYBRID' : 'FIREBASE') : 'LOCAL');

      try {
        const userResult = await client.query<{
          id: string;
          email: string;
          password_hash: string | null;
          firebase_uid: string | null;
          auth_provider: AuthProviderType;
          account_status: AccountStatus;
          email_verified: boolean;
          email_verified_at: Date | null;
          last_login_at: Date | null;
          deleted_at: Date | null;
          created_at: Date;
        }>(
          `INSERT INTO users (
             email, password_hash, firebase_uid, auth_provider, account_status, email_verified
           )
           VALUES ($1, $2, $3, $4, 'EMAIL_VERIFICATION_PENDING', FALSE)
           RETURNING id, email, password_hash, firebase_uid, auth_provider, account_status,
                     email_verified, email_verified_at, last_login_at, deleted_at, created_at`,
          [params.email, params.passwordHash, params.firebaseUid ?? null, authProvider],
        );
        const userRow = userResult.rows[0];
        const otpHash = params.buildOtpHash(userRow.id);

        await client.query(
          `INSERT INTO user_profiles (user_id, full_name, terms_accepted_at)
           VALUES ($1, $2, NOW())`,
          [userRow.id, params.fullName],
        );

        await client.query(
          `INSERT INTO user_roles (user_id, role)
           VALUES ($1, 'USER')`,
          [userRow.id],
        );

        const otpResult = await client.query<{ id: string }>(
          `INSERT INTO email_verifications (user_id, email, otp_hash, max_attempts, expires_at)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [userRow.id, params.email, otpHash, params.otpMaxAttempts, params.otpExpiresAt],
        );

        await insertAuditLogWithClient(client, {
          actorUserId: userRow.id,
          targetUserId: userRow.id,
          action: 'USER_REGISTERED',
          entityType: 'users',
          entityId: userRow.id,
          metadata: {
            initialStatus: 'EMAIL_VERIFICATION_PENDING',
            authProvider,
          },
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        return {
          user: {
            id: userRow.id,
            email: userRow.email,
            passwordHash: userRow.password_hash,
            firebaseUid: userRow.firebase_uid,
            authProvider: userRow.auth_provider,
            fullName: params.fullName,
            role: 'USER',
            accountStatus: userRow.account_status,
            emailVerified: userRow.email_verified,
            emailVerifiedAt: userRow.email_verified_at,
            lastLoginAt: userRow.last_login_at,
            deletedAt: userRow.deleted_at,
            createdAt: userRow.created_at,
          },
          verificationId: otpResult.rows[0].id,
        };
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'code' in error &&
          (error as { code?: string }).code === '23505'
        ) {
          throw new ConflictError('An account with this email address already exists.');
        }
        throw error;
      }
    });
  }

  async getLatestEmailVerification(userId: string): Promise<EmailVerificationOtpRecord | null> {
    const result = await queryDb<{
      id: string;
      user_id: string;
      email: string;
      otp_hash: string;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, email, otp_hash, attempts, max_attempts,
              expires_at, consumed_at, invalidated_at, created_at
       FROM email_verifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      email: row.email,
      otpHash: row.otp_hash,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at,
      invalidatedAt: row.invalidated_at,
      createdAt: row.created_at,
    };
  }

  async countRecentEmailVerifications(userId: string, since: Date): Promise<number> {
    const result = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM email_verifications
       WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL`,
      [userId, since],
    );
    return Number(result.rows[0]?.count ?? '0');
  }

  async issueEmailVerificationOtp(params: {
    userId: string;
    email: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
  }): Promise<string> {
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE email_verifications
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO email_verifications (user_id, email, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [params.userId, params.email, params.otpHash, params.maxAttempts, params.expiresAt],
      );
      return inserted.rows[0].id;
    });
  }

  async invalidateEmailVerificationById(verificationId: string): Promise<void> {
    await queryDb(
      `UPDATE email_verifications
       SET invalidated_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [verificationId],
    );
  }

  async verifyEmailOtpAndTransitionToPendingApproval(params: {
    userId: string;
    verifyHash: (expectedHash: string) => boolean;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<OtpVerificationConsumeOutcome> {
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM email_verifications
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [params.userId],
      );

      const otpRow = otpQuery.rows[0];
      if (!otpRow) {
        return { status: 'NOT_FOUND' };
      }

      if (otpRow.attempts >= otpRow.max_attempts) {
        return { status: 'TOO_MANY_ATTEMPTS' };
      }

      if (otpRow.expires_at.getTime() <= Date.now()) {
        return { status: 'EXPIRED' };
      }

      if (!params.verifyHash(otpRow.otp_hash)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE email_verifications
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      await client.query(
        `UPDATE email_verifications
         SET consumed_at = NOW()
         WHERE id = $1`,
        [otpRow.id],
      );

      const updatedUser = await client.query<{
        id: string;
        email: string;
        password_hash: string | null;
        firebase_uid: string | null;
        auth_provider: AuthProviderType;
        account_status: AccountStatus;
        email_verified: boolean;
        email_verified_at: Date | null;
        last_login_at: Date | null;
        deleted_at: Date | null;
        created_at: Date;
      }>(
        `UPDATE users
         SET email_verified = TRUE,
             email_verified_at = NOW(),
             account_status = 'PENDING_APPROVAL'
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL
         RETURNING id, email, password_hash, firebase_uid, auth_provider, account_status,
                   email_verified, email_verified_at, last_login_at, deleted_at, created_at`,
        [params.userId],
      );

      await client.query(
        `INSERT INTO approval_requests (user_id, status)
         VALUES ($1, 'PENDING')
         ON CONFLICT DO NOTHING`,
        [params.userId],
      );

      await insertAuditLogWithClient(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'EMAIL_VERIFIED_AWAITING_APPROVAL',
        entityType: 'users',
        entityId: params.userId,
        metadata: { newStatus: 'PENDING_APPROVAL' },
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      const userRow = updatedUser.rows[0];
      const profileResult = await client.query<{ full_name: string }>(
        `SELECT full_name FROM user_profiles WHERE user_id = $1`,
        [params.userId],
      );

      return {
        status: 'VERIFIED',
        user: {
          id: userRow.id,
          email: userRow.email,
          passwordHash: userRow.password_hash,
          firebaseUid: userRow.firebase_uid,
          authProvider: userRow.auth_provider,
          fullName: profileResult.rows[0]?.full_name ?? '',
          role: 'USER',
          accountStatus: userRow.account_status,
          emailVerified: userRow.email_verified,
          emailVerifiedAt: userRow.email_verified_at,
          lastLoginAt: userRow.last_login_at,
          deletedAt: userRow.deleted_at,
          createdAt: userRow.created_at,
        },
      };
    });
  }

  async markEmailVerifiedPendingApproval(params: {
    userId: string;
    firebaseUid?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuthUserRecord | null> {
    return withTransaction(async (client) => {
      const lockRes = await client.query<{ id: string; account_status: AccountStatus }>(
        `SELECT id, account_status
         FROM users
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL
         FOR UPDATE`,
        [params.userId],
      );
      if (!lockRes.rows[0]) {
        return null;
      }

      await client.query(
        `UPDATE email_verifications
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      await client.query(
        `UPDATE users
         SET email_verified = TRUE,
             email_verified_at = COALESCE(email_verified_at, NOW()),
             account_status = CASE
               WHEN account_status = 'EMAIL_VERIFICATION_PENDING' THEN 'PENDING_APPROVAL'::account_status_enum
               ELSE account_status
             END,
             firebase_uid = CASE
               WHEN account_status = 'EMAIL_VERIFICATION_PENDING' AND email_verified = FALSE AND $2 IS NOT NULL THEN $2
               ELSE COALESCE(firebase_uid, $2)
             END,
             auth_provider = CASE
               WHEN password_hash IS NOT NULL AND ($2 IS NOT NULL OR firebase_uid IS NOT NULL) THEN 'HYBRID'
               WHEN $2 IS NOT NULL OR firebase_uid IS NOT NULL THEN 'FIREBASE'
               ELSE auth_provider
             END
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
        [params.userId, params.firebaseUid ?? null],
      );

      const existingApproval = await client.query<{ id: string }>(
        `SELECT id FROM approval_requests WHERE user_id = $1 AND archived_at IS NULL LIMIT 1`,
        [params.userId],
      );
      if (!existingApproval.rows[0]) {
        await client.query(
          `INSERT INTO approval_requests (user_id, status)
           VALUES ($1, 'PENDING')`,
          [params.userId],
        );
      }

      await insertAuditLogWithClient(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'EMAIL_VERIFIED_AWAITING_APPROVAL',
        entityType: 'users',
        entityId: params.userId,
        metadata: { newStatus: 'PENDING_APPROVAL', verifiedVia: 'google_oauth' },
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      const joinedRes = await client.query<JoinedUserRow>(
        `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
                COALESCE(ur.role, 'USER'::user_role_enum) AS role,
                u.account_status, u.email_verified, u.email_verified_at,
                u.last_login_at, u.deleted_at, u.created_at
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         ORDER BY CASE ur.role
           WHEN 'SUPER_ADMIN' THEN 1
           WHEN 'ADMIN' THEN 2
           WHEN 'SUPPORT' THEN 3
           ELSE 4
         END
         LIMIT 1`,
        [params.userId],
      );

      return joinedRes.rows[0] ? mapUserRow(joinedRes.rows[0]) : null;
    });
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
  }): Promise<UserSessionRecord> {
    return withTransaction(async (client) => {
      const inserted = await client.query<{
        id: string;
        user_id: string;
        token_hash: string;
        csrf_token_hash: string;
        idle_expires_at: Date;
        expires_at: Date;
        revoked_at: Date | null;
        last_seen_at: Date;
      }>(
        `INSERT INTO user_sessions (
           id, user_id, token_hash, csrf_token_hash, ip_address, user_agent, idle_expires_at, expires_at
         ) VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, $4, $5::inet, $6, $7, $8)
         RETURNING id, user_id, token_hash, csrf_token_hash, idle_expires_at, expires_at, revoked_at, last_seen_at`,
        [
          params.id ?? null,
          params.userId,
          params.tokenHash,
          params.csrfTokenHash,
          params.ipAddress ?? null,
          params.userAgent ?? null,
          params.idleExpiresAt,
          params.expiresAt,
        ],
      );

      if (params.updateLastLogin) {
        await client.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [params.userId]);
      }

      const row = inserted.rows[0];
      return {
        id: row.id,
        userId: row.user_id,
        tokenHash: row.token_hash,
        csrfTokenHash: row.csrf_token_hash,
        idleExpiresAt: row.idle_expires_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        lastSeenAt: row.last_seen_at,
      };
    });
  }

  async findValidSessionWithUser(tokenHash: string): Promise<SessionWithUserRecord | null> {
    const result = await queryDb<
      JoinedUserRow & {
        session_id: string;
        session_token_hash: string;
        csrf_token_hash: string;
        idle_expires_at: Date;
        expires_at: Date;
        revoked_at: Date | null;
        last_seen_at: Date;
      }
    >(
      `SELECT s.id AS session_id, s.token_hash AS session_token_hash, s.csrf_token_hash,
              s.idle_expires_at, s.expires_at, s.revoked_at, s.last_seen_at,
              u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
              COALESCE(ur.role, 'USER'::user_role_enum) AS role,
              u.account_status, u.email_verified, u.email_verified_at,
              u.last_login_at, u.deleted_at, u.created_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       WHERE s.token_hash = $1
         AND s.revoked_at IS NULL
         AND s.expires_at > NOW()
         AND s.idle_expires_at > NOW()
         AND u.archived_at IS NULL AND u.deleted_at IS NULL
       ORDER BY CASE ur.role
         WHEN 'SUPER_ADMIN' THEN 1
         WHEN 'ADMIN' THEN 2
         WHEN 'SUPPORT' THEN 3
         ELSE 4
       END
       LIMIT 1`,
      [tokenHash],
    );

    const row = result.rows[0];
    if (!row) return null;

    return {
      session: {
        id: row.session_id,
        userId: row.id,
        tokenHash: row.session_token_hash,
        csrfTokenHash: row.csrf_token_hash,
        idleExpiresAt: row.idle_expires_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        lastSeenAt: row.last_seen_at,
      },
      user: mapUserRow(row),
    };
  }

  async touchSessionIdleExpiry(sessionId: string, newIdleExpiresAt: Date): Promise<void> {
    await queryDb(
      `UPDATE user_sessions
       SET last_seen_at = NOW(),
           idle_expires_at = LEAST(expires_at, $2)
       WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId, newIdleExpiresAt],
    );
  }

  async revokeSessionById(sessionId: string, actorUserId: string): Promise<void> {
    await queryDb(
      `UPDATE user_sessions
       SET revoked_at = NOW()
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
      [sessionId, actorUserId],
    );
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await queryDb(
      `UPDATE user_sessions
       SET revoked_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
  }

  async getLatestPasswordResetOtp(userId: string): Promise<PasswordResetOtpRecord | null> {
    const result = await queryDb<{
      id: string;
      user_id: string;
      otp_hash: string;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      used_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at, used_at, invalidated_at, created_at
       FROM password_reset_tokens
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      otpHash: row.otp_hash,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      expiresAt: row.expires_at,
      usedAt: row.used_at,
      invalidatedAt: row.invalidated_at,
      createdAt: row.created_at,
    };
  }

  async countRecentPasswordResetOtps(userId: string, since: Date): Promise<number> {
    const result = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM password_reset_tokens
       WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL`,
      [userId, since],
    );
    return Number(result.rows[0]?.count ?? '0');
  }

  async issuePasswordResetOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<string> {
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE password_reset_tokens
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO password_reset_tokens (user_id, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [params.userId, params.otpHash, params.maxAttempts, params.expiresAt],
      );

      await insertAuditLogWithClient(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'PASSWORD_RESET_OTP_REQUESTED',
        entityType: 'password_reset_tokens',
        entityId: inserted.rows[0].id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return inserted.rows[0].id;
    });
  }

  async invalidatePasswordResetById(resetId: string): Promise<void> {
    await queryDb(
      `UPDATE password_reset_tokens
       SET invalidated_at = NOW()
       WHERE id = $1 AND used_at IS NULL AND invalidated_at IS NULL`,
      [resetId],
    );
  }

  async verifyPasswordResetOtpAndChangePassword(params: {
    userId: string;
    newPasswordHash: string | null;
    verifyHash: (expectedHash: string) => boolean;
    onVerifiedBeforeCommit?: (user: AuthUserRecord) => Promise<{
      firebaseUid?: string | null;
      authProvider?: AuthProviderType;
    } | void>;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<OtpVerificationConsumeOutcome> {
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM password_reset_tokens
         WHERE user_id = $1 AND used_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [params.userId],
      );

      const otpRow = otpQuery.rows[0];
      if (!otpRow) {
        return { status: 'NOT_FOUND' };
      }

      if (otpRow.attempts >= otpRow.max_attempts) {
        return { status: 'TOO_MANY_ATTEMPTS' };
      }

      if (otpRow.expires_at.getTime() <= Date.now()) {
        return { status: 'EXPIRED' };
      }

      if (!params.verifyHash(otpRow.otp_hash)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE password_reset_tokens
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      const preUpdateUserRes = await client.query<JoinedUserRow>(
        `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
                COALESCE(ur.role, 'USER'::user_role_enum) AS role,
                u.account_status, u.email_verified, u.email_verified_at,
                u.last_login_at, u.deleted_at, u.created_at
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         ORDER BY CASE ur.role
           WHEN 'SUPER_ADMIN' THEN 1
           WHEN 'ADMIN' THEN 2
           WHEN 'SUPPORT' THEN 3
           ELSE 4
         END
         LIMIT 1`,
        [params.userId],
      );
      const currentUser = preUpdateUserRes.rows[0] ? mapUserRow(preUpdateUserRes.rows[0]) : null;
      if (!currentUser) {
        return { status: 'NOT_FOUND' };
      }

      const syncUpdate = params.onVerifiedBeforeCommit
        ? await params.onVerifiedBeforeCommit(currentUser)
        : undefined;

      await client.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`, [
        otpRow.id,
      ]);

      await client.query(
        `UPDATE users
         SET password_hash = COALESCE($2, password_hash),
             firebase_uid = COALESCE($3, firebase_uid),
             auth_provider = CASE
               WHEN $2 IS NOT NULL AND COALESCE($4, auth_provider) = 'FIREBASE' THEN 'HYBRID'
               ELSE COALESCE($4, auth_provider)
             END
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
        [
          params.userId,
          params.newPasswordHash,
          syncUpdate?.firebaseUid ?? null,
          syncUpdate?.authProvider ?? null,
        ],
      );

      await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [params.userId],
      );

      await insertAuditLogWithClient(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'users',
        entityId: params.userId,
        metadata: {
          sessionsRevoked: true,
          firebaseSynced: Boolean(syncUpdate?.firebaseUid ?? currentUser.firebaseUid),
        },
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      const userResult = await client.query<JoinedUserRow>(
        `SELECT u.id, u.email, u.password_hash, u.firebase_uid, u.auth_provider, up.full_name,
                COALESCE(ur.role, 'USER'::user_role_enum) AS role,
                u.account_status, u.email_verified, u.email_verified_at,
                u.last_login_at, u.deleted_at, u.created_at
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         ORDER BY CASE ur.role
           WHEN 'SUPER_ADMIN' THEN 1
           WHEN 'ADMIN' THEN 2
           WHEN 'SUPPORT' THEN 3
           ELSE 4
         END
         LIMIT 1`,
        [params.userId],
      );

      return {
        status: 'VERIFIED',
        user: userResult.rows[0] ? mapUserRow(userResult.rows[0]) : undefined,
      };
    });
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    await queryDb(
      `INSERT INTO email_delivery_logs (
         user_id, recipient_email, category, provider_message_id, status, error_message,
         related_entity_type, related_entity_id, attempt_count, dedupe_key
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
      [
        input.userId,
        input.recipientEmail,
        input.category,
        input.providerMessageId ?? null,
        input.status,
        input.errorMessage ?? null,
        input.relatedEntityType ?? null,
        input.relatedEntityId ?? null,
        input.attemptCount ?? 1,
        input.dedupeKey ?? null,
      ],
    );
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    await queryDb(
      `INSERT INTO admin_audit_logs (
         actor_user_id, target_user_id, action, entity_type, entity_id, metadata, request_id, ip_address, user_agent
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::inet, $9)`,
      [
        input.actorUserId,
        input.targetUserId,
        input.action,
        input.entityType,
        input.entityId,
        JSON.stringify(input.metadata ?? {}),
        input.requestId ?? null,
        input.ipAddress ?? null,
        input.userAgent ?? null,
      ],
    );
  }

  async listActiveAdminRecipients(): Promise<
    Array<{ id: string; email: string; fullName: string }>
  > {
    const result = await queryDb<{ id: string; email: string; full_name: string }>(
      `SELECT DISTINCT u.id, u.email::text AS email, up.full_name
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       JOIN user_roles ur ON ur.user_id = u.id
       WHERE u.archived_at IS NULL AND u.deleted_at IS NULL
         AND u.account_status = 'APPROVED'
         AND u.email_verified = TRUE
         AND ur.role IN ('ADMIN', 'SUPER_ADMIN')`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
    }));
  }

  async getLatestAdminLoginOtp(userId: string): Promise<AdminLoginOtpRecord | null> {
    const result = await queryDb<{
      id: string;
      user_id: string;
      otp_hash: string;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at, consumed_at, invalidated_at, created_at
       FROM admin_login_otps
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      otpHash: row.otp_hash,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at,
      invalidatedAt: row.invalidated_at,
      createdAt: row.created_at,
    };
  }

  async countRecentAdminLoginOtps(userId: string, since: Date): Promise<number> {
    const result = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM admin_login_otps
       WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL`,
      [userId, since],
    );
    return Number(result.rows[0]?.count ?? '0');
  }

  async issueAdminLoginOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress?: string | null;
    userAgent?: string | null;
    requestId?: string | null;
  }): Promise<string> {
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE admin_login_otps
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO admin_login_otps (user_id, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [params.userId, params.otpHash, params.maxAttempts, params.expiresAt],
      );

      await insertAuditLogWithClient(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'ADMIN_LOGIN_OTP_REQUESTED',
        entityType: 'admin_login_otps',
        entityId: inserted.rows[0].id,
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return inserted.rows[0].id;
    });
  }

  async invalidateAdminLoginOtpById(otpId: string): Promise<void> {
    await queryDb(
      `UPDATE admin_login_otps
       SET invalidated_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [otpId],
    );
  }

  async verifyAdminLoginOtpAndConsume(params: {
    userId: string;
    challengeId: string;
    verifyHash: (expectedHash: string) => boolean;
  }): Promise<OtpVerificationConsumeOutcome> {
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM admin_login_otps
         WHERE id = $1 AND user_id = $2 AND consumed_at IS NULL AND invalidated_at IS NULL
         LIMIT 1
         FOR UPDATE`,
        [params.challengeId, params.userId],
      );

      const otpRow = otpQuery.rows[0];
      if (!otpRow) {
        return { status: 'NOT_FOUND' };
      }

      if (otpRow.attempts >= otpRow.max_attempts) {
        return { status: 'TOO_MANY_ATTEMPTS' };
      }

      if (otpRow.expires_at.getTime() <= Date.now()) {
        return { status: 'EXPIRED' };
      }

      if (!params.verifyHash(otpRow.otp_hash)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE admin_login_otps
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      await client.query(`UPDATE admin_login_otps SET consumed_at = NOW() WHERE id = $1`, [
        otpRow.id,
      ]);

      return { status: 'VERIFIED' };
    });
  }

  async getEmailVerificationOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: EmailVerificationOtpRecord | null; recentCount: number }> {
    const result = await queryDb<{
      id: string | null;
      user_id: string | null;
      email: string | null;
      otp_hash: string | null;
      attempts: number | null;
      max_attempts: number | null;
      expires_at: Date | null;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date | null;
      recent_count: number;
    }>(
      `WITH latest AS (
         SELECT id, user_id, email, otp_hash, attempts, max_attempts,
                expires_at, consumed_at, invalidated_at, created_at
         FROM email_verifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ),
       recent AS (
         SELECT COUNT(*)::int AS recent_count
         FROM email_verifications
         WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
       )
       SELECT l.id, l.user_id, l.email, l.otp_hash, l.attempts, l.max_attempts,
              l.expires_at, l.consumed_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = result.rows[0];
    return {
      latest:
        row?.id && row.user_id && row.email && row.otp_hash && row.expires_at && row.created_at
          ? {
              id: row.id,
              userId: row.user_id,
              email: row.email,
              otpHash: row.otp_hash,
              attempts: row.attempts ?? 0,
              maxAttempts: row.max_attempts ?? 5,
              expiresAt: row.expires_at,
              consumedAt: row.consumed_at,
              invalidatedAt: row.invalidated_at,
              createdAt: row.created_at,
            }
          : null,
      recentCount: Number(row?.recent_count ?? 0),
    };
  }

  async getPasswordResetOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: PasswordResetOtpRecord | null; recentCount: number }> {
    const result = await queryDb<{
      id: string | null;
      user_id: string | null;
      otp_hash: string | null;
      attempts: number | null;
      max_attempts: number | null;
      expires_at: Date | null;
      used_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date | null;
      recent_count: number;
    }>(
      `WITH latest AS (
         SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at, used_at, invalidated_at, created_at
         FROM password_reset_tokens
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ),
       recent AS (
         SELECT COUNT(*)::int AS recent_count
         FROM password_reset_tokens
         WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
       )
       SELECT l.id, l.user_id, l.otp_hash, l.attempts, l.max_attempts, l.expires_at, l.used_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = result.rows[0];
    return {
      latest:
        row?.id && row.user_id && row.otp_hash && row.expires_at && row.created_at
          ? {
              id: row.id,
              userId: row.user_id,
              otpHash: row.otp_hash,
              attempts: row.attempts ?? 0,
              maxAttempts: row.max_attempts ?? 5,
              expiresAt: row.expires_at,
              usedAt: row.used_at,
              invalidatedAt: row.invalidated_at,
              createdAt: row.created_at,
            }
          : null,
      recentCount: Number(row?.recent_count ?? 0),
    };
  }

  async getAdminLoginOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: AdminLoginOtpRecord | null; recentCount: number }> {
    const result = await queryDb<{
      id: string | null;
      user_id: string | null;
      otp_hash: string | null;
      attempts: number | null;
      max_attempts: number | null;
      expires_at: Date | null;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date | null;
      recent_count: number;
    }>(
      `WITH latest AS (
         SELECT id, user_id, otp_hash, attempts, max_attempts, expires_at, consumed_at, invalidated_at, created_at
         FROM admin_login_otps
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ),
       recent AS (
         SELECT COUNT(*)::int AS recent_count
         FROM admin_login_otps
         WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
       )
       SELECT l.id, l.user_id, l.otp_hash, l.attempts, l.max_attempts, l.expires_at, l.consumed_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = result.rows[0];
    return {
      latest:
        row?.id && row.user_id && row.otp_hash && row.expires_at && row.created_at
          ? {
              id: row.id,
              userId: row.user_id,
              otpHash: row.otp_hash,
              attempts: row.attempts ?? 0,
              maxAttempts: row.max_attempts ?? 5,
              expiresAt: row.expires_at,
              consumedAt: row.consumed_at,
              invalidatedAt: row.invalidated_at,
              createdAt: row.created_at,
            }
          : null,
      recentCount: Number(row?.recent_count ?? 0),
    };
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
    if (items.length === 0) return;
    await withTransaction(async (client) => {
      for (const item of items) {
        await client.query(
          `INSERT INTO in_app_notifications (user_id, category, title, message, metadata)
           VALUES ($1, $2, $3, $4, $5::jsonb)`,
          [
            item.userId,
            item.category,
            item.title,
            item.message,
            JSON.stringify(item.metadata ?? {}),
          ],
        );
      }
    });
  }
}

export const defaultAuthRepository: AuthRepository = new PgAuthRepository();
