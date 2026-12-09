import type { PoolClient } from 'pg';
import { queryDb, queryDbAsUser, withTransaction } from '../database/pgPool';
import type { AccountStatus } from '../types/accountStatus';
import type { UserRole } from '../types/roles';
import { ConflictError } from '../utils/appError';
import type { AuditLogInput, EmailDeliveryLogInput } from './auth.repository';
import type { PaginatedResult } from './base.repository';

export const USER_VISIBLE_ACTIVITY_ACTIONS = [
  'USER_REGISTERED',
  'USER_EMAIL_VERIFIED',
  'USER_LOGIN_SUCCEEDED',
  'USER_LOGGED_OUT',
  'USER_PASSWORD_RESET_COMPLETED',
  'USER_PROFILE_UPDATED',
  'USER_PROFILE_CHANGE_OTP_REQUESTED',
  'USER_PASSWORD_CHANGE_OTP_REQUESTED',
  'USER_PASSWORD_CHANGED',
  'USER_EMAIL_CHANGE_OTP_REQUESTED',
  'USER_EMAIL_CHANGED',
  'USER_SESSION_REVOKED',
  'USER_NOTIFICATION_PREFERENCES_UPDATED',
  'WHATSAPP_CONNECTION_INITIATED',
  'WHATSAPP_AUTHORIZATION_COMPLETED',
  'WHATSAPP_CONNECTION_ESTABLISHED',
  'WHATSAPP_CONNECTION_FAILED',
  'WHATSAPP_CONNECTION_STATUS_CHANGED',
  'WHATSAPP_CONNECTION_DISCONNECTED',
  'CONTACT_CREATED',
  'CONTACT_UPDATED',
  'CONTACT_DELETED',
  'CONTACT_CSV_IMPORTED',
  'CONTACT_OPTED_IN',
  'CONTACT_OPTED_OUT',
  'ADMIN_APPROVAL_APPROVED',
  'ADMIN_APPROVAL_REJECTED',
  'ADMIN_USER_SUSPENDED',
  'ADMIN_USER_REACTIVATED',
] as const;

export type UserActivityCategory = 'SECURITY' | 'ACCOUNT' | 'ADMIN';

const ACTIVITY_CATEGORY_BY_ACTION: Record<string, UserActivityCategory> = {
  USER_LOGIN_SUCCEEDED: 'SECURITY',
  USER_LOGGED_OUT: 'SECURITY',
  USER_PASSWORD_RESET_COMPLETED: 'SECURITY',
  USER_PASSWORD_CHANGE_OTP_REQUESTED: 'SECURITY',
  USER_PASSWORD_CHANGED: 'SECURITY',
  USER_EMAIL_CHANGE_OTP_REQUESTED: 'SECURITY',
  USER_EMAIL_CHANGED: 'SECURITY',
  USER_SESSION_REVOKED: 'SECURITY',
  USER_REGISTERED: 'ACCOUNT',
  USER_EMAIL_VERIFIED: 'ACCOUNT',
  USER_PROFILE_UPDATED: 'ACCOUNT',
  USER_PROFILE_CHANGE_OTP_REQUESTED: 'SECURITY',
  USER_NOTIFICATION_PREFERENCES_UPDATED: 'ACCOUNT',
  WHATSAPP_CONNECTION_INITIATED: 'ACCOUNT',
  WHATSAPP_AUTHORIZATION_COMPLETED: 'ACCOUNT',
  WHATSAPP_CONNECTION_ESTABLISHED: 'ACCOUNT',
  WHATSAPP_CONNECTION_FAILED: 'ACCOUNT',
  WHATSAPP_CONNECTION_STATUS_CHANGED: 'ACCOUNT',
  WHATSAPP_CONNECTION_DISCONNECTED: 'ACCOUNT',
  CONTACT_CREATED: 'ACCOUNT',
  CONTACT_UPDATED: 'ACCOUNT',
  CONTACT_DELETED: 'ACCOUNT',
  CONTACT_CSV_IMPORTED: 'ACCOUNT',
  CONTACT_OPTED_IN: 'ACCOUNT',
  CONTACT_OPTED_OUT: 'ACCOUNT',
  ADMIN_APPROVAL_APPROVED: 'ADMIN',
  ADMIN_APPROVAL_REJECTED: 'ADMIN',
  ADMIN_USER_SUSPENDED: 'ADMIN',
  ADMIN_USER_REACTIVATED: 'ADMIN',
};

const SECURITY_ACTIVITY_ACTIONS = Object.entries(ACTIVITY_CATEGORY_BY_ACTION)
  .filter(([, cat]) => cat === 'SECURITY')
  .map(([action]) => action);
const ACCOUNT_ACTIVITY_ACTIONS = Object.entries(ACTIVITY_CATEGORY_BY_ACTION)
  .filter(([, cat]) => cat === 'ACCOUNT')
  .map(([action]) => action);
const ADMIN_ACTIVITY_ACTIONS = Object.entries(ACTIVITY_CATEGORY_BY_ACTION)
  .filter(([, cat]) => cat === 'ADMIN')
  .map(([action]) => action);

export function formatUserSafeActivitySummary(
  action: string,
  metadata?: Record<string, unknown> | null,
): { category: UserActivityCategory; summary: string } {
  const category = ACTIVITY_CATEGORY_BY_ACTION[action] ?? 'ACCOUNT';
  const safeReason =
    typeof metadata?.reason === 'string' && metadata.reason.trim().length > 0
      ? metadata.reason.trim()
      : null;

  switch (action) {
    case 'USER_REGISTERED':
      return { category, summary: 'Registered your account' };
    case 'USER_EMAIL_VERIFIED':
      return { category, summary: 'Verified your email address' };
    case 'USER_LOGIN_SUCCEEDED':
      return { category, summary: 'Signed in to your account' };
    case 'USER_LOGGED_OUT':
      return { category, summary: 'Signed out of an active session' };
    case 'USER_PASSWORD_RESET_COMPLETED':
      return { category, summary: 'Completed password reset via email recovery code' };
    case 'USER_PROFILE_UPDATED':
      return { category, summary: 'Updated profile details or timezone preferences' };
    case 'USER_PROFILE_CHANGE_OTP_REQUESTED':
      return { category, summary: 'Requested an email verification OTP for profile update' };
    case 'USER_PASSWORD_CHANGE_OTP_REQUESTED':
      return { category, summary: 'Requested an email verification OTP to change password' };
    case 'USER_PASSWORD_CHANGED':
      return { category, summary: 'Changed account password and revoked other active sessions' };
    case 'USER_EMAIL_CHANGE_OTP_REQUESTED':
      return { category, summary: 'Requested an email verification OTP to change email address' };
    case 'USER_EMAIL_CHANGED':
      return {
        category,
        summary: 'Changed account email address and revoked other active sessions',
      };
    case 'USER_SESSION_REVOKED':
      return { category, summary: 'Revoked another active login session' };
    case 'USER_NOTIFICATION_PREFERENCES_UPDATED':
      return { category, summary: 'Updated email notification preferences' };
    case 'WHATSAPP_CONNECTION_INITIATED':
      return { category, summary: 'Started Meta WhatsApp Business connection flow' };
    case 'WHATSAPP_AUTHORIZATION_COMPLETED':
      return { category, summary: 'Verified Meta WhatsApp Business authorization grant' };
    case 'WHATSAPP_CONNECTION_ESTABLISHED': {
      const displayNumber =
        typeof metadata?.displayPhoneNumber === 'string' ? metadata.displayPhoneNumber : null;
      return {
        category,
        summary: displayNumber
          ? `Connected WhatsApp Business phone number (${displayNumber})`
          : 'Connected WhatsApp Business account',
      };
    }
    case 'WHATSAPP_CONNECTION_FAILED':
      return { category, summary: 'WhatsApp Business connection attempt could not be completed' };
    case 'WHATSAPP_CONNECTION_STATUS_CHANGED': {
      const next = typeof metadata?.newStatus === 'string' ? metadata.newStatus : null;
      return {
        category,
        summary: next
          ? `WhatsApp connection status updated to ${next}`
          : 'WhatsApp connection status updated',
      };
    }
    case 'WHATSAPP_CONNECTION_DISCONNECTED':
      return { category, summary: 'Disconnected WhatsApp Business account' };
    case 'CONTACT_CREATED':
      return { category, summary: 'Added a new WhatsApp contact' };
    case 'CONTACT_UPDATED':
      return { category, summary: 'Updated contact details' };
    case 'CONTACT_DELETED':
      return { category, summary: 'Removed a contact from your directory' };
    case 'CONTACT_CSV_IMPORTED':
      return { category, summary: 'Completed CSV contact import' };
    case 'CONTACT_OPTED_IN':
      return { category, summary: 'Recorded explicit WhatsApp opt-in consent for a contact' };
    case 'CONTACT_OPTED_OUT':
      return { category, summary: 'Recorded WhatsApp opt-out for a contact' };
    case 'ADMIN_APPROVAL_APPROVED':
      return {
        category,
        summary: safeReason
          ? `Account approved by administrator (${safeReason})`
          : 'Account registration approved by administrator',
      };
    case 'ADMIN_APPROVAL_REJECTED':
      return {
        category,
        summary: safeReason
          ? `Account registration reviewed (${safeReason})`
          : 'Account registration rejected by administrator',
      };
    case 'ADMIN_USER_SUSPENDED':
      return {
        category,
        summary: safeReason
          ? `Account suspended by administrator (${safeReason})`
          : 'Account suspended by administrator',
      };
    case 'ADMIN_USER_REACTIVATED':
      return { category, summary: 'Account reactivated by administrator' };
    default:
      return { category, summary: 'Recorded account event' };
  }
}

export interface UserProfileRecord {
  userId: string;
  email: string;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  role: UserRole;
  accountStatus: AccountStatus;
  fullName: string;
  displayName: string | null;
  countryCode: string | null;
  phoneNumber: string | null;
  phoneE164: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: Date | null;
  timezone: string;
  hasPassword: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserPasswordCredentialsRecord {
  userId: string;
  email: string;
  fullName: string;
  passwordHash: string | null;
  firebaseUid: string | null;
  accountStatus: AccountStatus;
}

export interface PasswordChangeOtpRecord {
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

export type PasswordChangeConsumeStatus =
  'VERIFIED' | 'NOT_FOUND' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'INVALID_CODE';

export interface PasswordChangeConsumeResult {
  status: PasswordChangeConsumeStatus;
  revokedOtherSessionsCount?: number;
}

export interface EmailChangeOtpRecord {
  id: string;
  userId: string;
  newEmail: string;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface VerifyEmailChangeOtpInput {
  userId: string;
  currentSessionId: string | null;
  newEmail: string;
  verifyHash: (expectedHash: string) => boolean;
  onVerifiedBeforeCommit?: (credentials: UserPasswordCredentialsRecord) => Promise<{
    firebaseUid?: string | null;
    authProvider?: 'LOCAL' | 'FIREBASE' | 'HYBRID';
  } | void>;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  idleExpiresAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date;
  createdAt: Date;
}

export interface NotificationPreferencesRecord {
  userId: string;
  emailSecurityAlerts: boolean;
  emailAccountActivity: boolean;
  emailDeliveryNotifications: boolean;
  emailScheduleReminders: boolean;
  updatedAt: Date;
}

export interface UserActivityRecord {
  id: string;
  action: string;
  category: UserActivityCategory;
  summary: string;
  createdAt: Date;
}

export interface UpdateUserProfileInput {
  userId: string;
  fullName: string;
  displayName?: string | null;
  timezone: string;
}

export interface UpdatePasswordAndSessionsInput {
  userId: string;
  currentSessionId: string | null;
  newPasswordHash: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface VerifyPasswordChangeOtpInput {
  userId: string;
  currentSessionId: string | null;
  newPasswordHash: string | null;
  verifyHash: (expectedHash: string) => boolean;
  onVerifiedBeforeCommit?: (credentials: UserPasswordCredentialsRecord) => Promise<{
    firebaseUid?: string | null;
    authProvider?: 'LOCAL' | 'FIREBASE' | 'HYBRID';
  } | void>;
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export interface UpsertNotificationPreferencesInput {
  userId: string;
  emailAccountActivity?: boolean;
  emailDeliveryNotifications?: boolean;
  emailScheduleReminders?: boolean;
}

export type ProfileChangeType =
  'FULL_NAME_CHANGE' | 'PHONE_CHANGE' | 'PASSWORD_SET' | 'SENSITIVE_PROFILE_CHANGE';

export interface ProfileChangePendingPayload {
  fullName?: string;
  displayName?: string | null;
  countryCode?: string | null;
  phoneNumber?: string | null;
  phoneE164?: string | null;
  timezone?: string;
}

export interface ProfileChangeOtpRecord {
  id: string;
  userId: string;
  changeType: ProfileChangeType;
  pendingPayload: ProfileChangePendingPayload;
  otpHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  invalidatedAt: Date | null;
  createdAt: Date;
}

export interface ProfileChangeConsumeResult {
  status: PasswordChangeConsumeStatus;
  profile?: UserProfileRecord;
  previousFullName?: string;
  previousPhoneE164?: string | null;
  firebaseSyncPending?: boolean;
}

export interface InAppNotificationRecord {
  id: string;
  userId: string;
  category: string;
  title: string;
  message: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}

export interface UserDashboardRepository {
  getProfileByUserId(userId: string): Promise<UserProfileRecord | null>;
  updateProfile(input: UpdateUserProfileInput, audit: AuditLogInput): Promise<UserProfileRecord>;
  getPasswordCredentials(userId: string): Promise<UserPasswordCredentialsRecord | null>;
  getLatestPasswordChangeOtp(userId: string): Promise<PasswordChangeOtpRecord | null>;
  countRecentPasswordChangeOtps(userId: string, since: Date): Promise<number>;
  issuePasswordChangeOtp(params: {
    userId: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string>;
  invalidatePasswordChangeOtpById(otpId: string): Promise<void>;
  verifyPasswordChangeOtpAndUpdatePassword(
    input: VerifyPasswordChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult>;
  isEmailTakenByAnotherUser(email: string, excludeUserId: string): Promise<boolean>;
  getLatestEmailChangeOtp(userId: string): Promise<EmailChangeOtpRecord | null>;
  countRecentEmailChangeOtps(userId: string, since: Date): Promise<number>;
  issueEmailChangeOtp(params: {
    userId: string;
    newEmail: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string>;
  invalidateEmailChangeOtpById(otpId: string): Promise<void>;
  verifyEmailChangeOtpAndUpdateEmail(
    input: VerifyEmailChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult>;
  changePasswordAndRevokeOtherSessions(
    input: UpdatePasswordAndSessionsInput,
  ): Promise<{ revokedOtherSessionsCount: number }>;
  countActiveSessions(userId: string): Promise<number>;
  listActiveSessions(userId: string): Promise<UserSessionRecord[]>;
  findSessionForUser(userId: string, sessionId: string): Promise<UserSessionRecord | null>;
  revokeSessionForUser(userId: string, sessionId: string, audit: AuditLogInput): Promise<boolean>;
  getNotificationPreferences(userId: string): Promise<NotificationPreferencesRecord>;
  upsertNotificationPreferences(
    input: UpsertNotificationPreferencesInput,
    audit: AuditLogInput,
  ): Promise<NotificationPreferencesRecord>;
  listUserActivity(params: {
    userId: string;
    category?: 'ALL' | UserActivityCategory;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<UserActivityRecord> & { totalPages: number }>;
  recordAuditLog(input: AuditLogInput): Promise<void>;
  recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void>;
  hasEmailDeliveryByDedupeKey?(dedupeKey: string): Promise<boolean>;
  recordBrevoWebhookEvents?(
    events: Array<{
      providerMessageId: string;
      eventStatus: string;
      occurredAt: Date;
      eventKey?: string;
    }>,
  ): Promise<number>;
  getWhatsAppConnectionSummary?(userId: string): Promise<{
    status: 'CONNECTED' | 'EXPIRED' | 'ERROR';
    displayPhoneNumber: string;
  } | null>;
  getContactsCountSummary?(userId: string): Promise<number>;
  getMessageCountSummary?(userId: string): Promise<{
    scheduled: number;
    sent: number;
    failed: number;
  }>;
  getPasswordChangeOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: PasswordChangeOtpRecord | null; recentCount: number }>;
  getEmailChangeOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: EmailChangeOtpRecord | null; recentCount: number }>;
  getProfileChangeOtpState?(
    userId: string,
    since: Date,
  ): Promise<{ latest: ProfileChangeOtpRecord | null; recentCount: number }>;
  issueProfileChangeOtp?(params: {
    userId: string;
    changeType: ProfileChangeType;
    pendingPayload: ProfileChangePendingPayload;
    otpHash: string;
    expiresAt: Date;
    maxAttempts: number;
    ipAddress: string | null;
    userAgent: string | null;
    requestId: string | null;
  }): Promise<string>;
  invalidateProfileChangeOtpById?(otpId: string): Promise<void>;
  verifyProfileChangeOtpAndApply?(input: {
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
  }): Promise<ProfileChangeConsumeResult>;
  listInAppNotifications?(params: {
    userId: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<InAppNotificationRecord> & { totalPages: number; unreadCount: number }
  >;
  markInAppNotificationRead?(params: {
    userId: string;
    notificationId?: string;
    markAll?: boolean;
  }): Promise<number>;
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

interface ProfileRow {
  user_id: string;
  email: string;
  email_verified: boolean;
  email_verified_at: Date | null;
  role: UserRole;
  account_status: AccountStatus;
  full_name: string;
  display_name: string | null;
  country_code: string | null;
  phone_number: string | null;
  phone_e164: string | null;
  phone_verified: boolean;
  phone_verified_at: Date | null;
  timezone: string;
  has_password: boolean;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface PasswordCredentialsRow {
  user_id: string;
  email: string;
  full_name: string;
  password_hash: string | null;
  firebase_uid: string | null;
  account_status: AccountStatus;
}

interface SessionRow {
  id: string;
  user_id: string;
  ip_address: string | null;
  user_agent: string | null;
  idle_expires_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  last_seen_at: Date;
  created_at: Date;
}

interface NotificationPrefsRow {
  user_id: string;
  email_security_alerts: boolean;
  email_account_activity: boolean;
  email_delivery_notifications: boolean;
  email_schedule_reminders: boolean;
  updated_at: Date;
}

interface ActivityRow {
  id: string;
  action: string;
  metadata: Record<string, unknown> | null;
  created_at: Date;
}

function mapProfileRow(row: ProfileRow): UserProfileRecord {
  return {
    userId: row.user_id,
    email: row.email,
    emailVerified: row.email_verified,
    emailVerifiedAt: row.email_verified_at,
    role: row.role,
    accountStatus: row.account_status,
    fullName: row.full_name,
    displayName: row.display_name,
    countryCode: row.country_code,
    phoneNumber: row.phone_number,
    phoneE164: row.phone_e164,
    phoneVerified: Boolean(row.phone_verified),
    phoneVerifiedAt: row.phone_verified_at,
    timezone: row.timezone,
    hasPassword: Boolean(row.has_password),
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSessionRow(row: SessionRow): UserSessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    idleExpiresAt: row.idle_expires_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

function mapNotificationPrefsRow(row: NotificationPrefsRow): NotificationPreferencesRecord {
  return {
    userId: row.user_id,
    emailSecurityAlerts: Boolean(row.email_security_alerts),
    emailAccountActivity: Boolean(row.email_account_activity),
    emailDeliveryNotifications: Boolean(row.email_delivery_notifications),
    emailScheduleReminders: Boolean(row.email_schedule_reminders),
    updatedAt: row.updated_at,
  };
}

async function insertAuditRow(client: PoolClient, input: AuditLogInput): Promise<void> {
  await client.query(
    `
    INSERT INTO admin_audit_logs (
      actor_user_id,
      target_user_id,
      action,
      entity_type,
      entity_id,
      metadata,
      ip_address,
      user_agent,
      request_id
    )
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)
    `,
    [
      input.actorUserId ?? null,
      input.targetUserId ?? null,
      input.action,
      input.entityType,
      input.entityId ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? null,
      input.userAgent ?? null,
      input.requestId ?? null,
    ],
  );
}

const PROFILE_SELECT_SQL = `
  SELECT
    u.id AS user_id,
    u.email::text AS email,
    u.email_verified,
    u.email_verified_at,
    COALESCE(r.role, 'USER') AS role,
    u.account_status,
    p.full_name,
    p.display_name,
    p.country_code,
    p.phone_number,
    p.phone_e164,
    COALESCE(p.phone_verified, FALSE) AS phone_verified,
    p.phone_verified_at,
    p.timezone,
    (u.password_hash IS NOT NULL) AS has_password,
    u.last_login_at,
    u.created_at,
    p.updated_at
  FROM users u
  JOIN user_profiles p ON p.user_id = u.id
  LEFT JOIN LATERAL (
    SELECT role
    FROM user_roles
    WHERE user_id = u.id
    ORDER BY CASE role
      WHEN 'SUPER_ADMIN' THEN 1
      WHEN 'ADMIN' THEN 2
      WHEN 'SUPPORT' THEN 3
      ELSE 4
    END
    LIMIT 1
  ) r ON TRUE
  WHERE u.id = $1
  LIMIT 1
`;

export class PgUserDashboardRepository implements UserDashboardRepository {
  async getProfileByUserId(userId: string): Promise<UserProfileRecord | null> {
    const result = await queryDb<ProfileRow>(PROFILE_SELECT_SQL, [userId]);
    const row = result.rows[0];
    return row ? mapProfileRow(row) : null;
  }

  async updateProfile(
    input: UpdateUserProfileInput,
    audit: AuditLogInput,
  ): Promise<UserProfileRecord> {
    return withTransaction(async (client) => {
      if (input.displayName !== undefined) {
        await client.query(
          `
          UPDATE user_profiles
          SET full_name = $2,
              display_name = $3,
              timezone = $4
          WHERE user_id = $1
          `,
          [input.userId, input.fullName, input.displayName, input.timezone],
        );
      } else {
        await client.query(
          `
          UPDATE user_profiles
          SET full_name = $2,
              timezone = $3
          WHERE user_id = $1
          `,
          [input.userId, input.fullName, input.timezone],
        );
      }

      await insertAuditRow(client, audit);

      const updated = await client.query<ProfileRow>(PROFILE_SELECT_SQL, [input.userId]);
      const row = updated.rows[0];
      if (!row) {
        throw new Error(`User profile missing after update for user ${input.userId}`);
      }
      return mapProfileRow(row);
    });
  }

  async getPasswordCredentials(userId: string): Promise<UserPasswordCredentialsRecord | null> {
    const result = await queryDb<PasswordCredentialsRow>(
      `
      SELECT
        u.id AS user_id,
        u.email::text AS email,
        p.full_name,
        u.password_hash,
        u.firebase_uid,
        u.account_status
      FROM users u
      JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
      LIMIT 1
      `,
      [userId],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      userId: row.user_id,
      email: row.email,
      fullName: row.full_name,
      passwordHash: row.password_hash,
      firebaseUid: row.firebase_uid,
      accountStatus: row.account_status,
    };
  }

  async getLatestPasswordChangeOtp(userId: string): Promise<PasswordChangeOtpRecord | null> {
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
       FROM password_change_otps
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

  async countRecentPasswordChangeOtps(userId: string, since: Date): Promise<number> {
    const result = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM password_change_otps
       WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL`,
      [userId, since],
    );
    return Number(result.rows[0]?.count ?? '0');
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
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE password_change_otps
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO password_change_otps (user_id, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [params.userId, params.otpHash, params.maxAttempts, params.expiresAt],
      );

      await insertAuditRow(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'USER_PASSWORD_CHANGE_OTP_REQUESTED',
        entityType: 'PASSWORD_CHANGE_OTP',
        entityId: inserted.rows[0].id,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        requestId: params.requestId,
      });

      return inserted.rows[0].id;
    });
  }

  async invalidatePasswordChangeOtpById(otpId: string): Promise<void> {
    await queryDb(
      `UPDATE password_change_otps
       SET invalidated_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [otpId],
    );
  }

  async verifyPasswordChangeOtpAndUpdatePassword(
    input: VerifyPasswordChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, otp_hash, attempts, max_attempts, expires_at
         FROM password_change_otps
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [input.userId],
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

      if (!input.verifyHash(otpRow.otp_hash)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE password_change_otps
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      const credRes = await client.query<PasswordCredentialsRow>(
        `SELECT u.id AS user_id, u.email::text AS email, p.full_name, u.password_hash, u.firebase_uid, u.account_status
         FROM users u
         JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         LIMIT 1`,
        [input.userId],
      );
      const currentCreds = credRes.rows[0]
        ? {
            userId: credRes.rows[0].user_id,
            email: credRes.rows[0].email,
            fullName: credRes.rows[0].full_name,
            passwordHash: credRes.rows[0].password_hash,
            firebaseUid: credRes.rows[0].firebase_uid,
            accountStatus: credRes.rows[0].account_status,
          }
        : null;

      if (!currentCreds) {
        return { status: 'NOT_FOUND' };
      }

      const syncUpdate = input.onVerifiedBeforeCommit
        ? await input.onVerifiedBeforeCommit(currentCreds)
        : undefined;

      const resolvedAuthProvider =
        syncUpdate?.authProvider ??
        (input.newPasswordHash && currentCreds.firebaseUid ? 'HYBRID' : null);

      await client.query(`UPDATE password_change_otps SET consumed_at = NOW() WHERE id = $1`, [
        otpRow.id,
      ]);

      await client.query(
        `UPDATE users
         SET password_hash = COALESCE($2, password_hash),
             firebase_uid = COALESCE($3, firebase_uid),
             auth_provider = COALESCE($4, auth_provider)
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
        [
          input.userId,
          input.newPasswordHash,
          syncUpdate?.firebaseUid ?? null,
          resolvedAuthProvider,
        ],
      );

      const revokeResult = await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND ($2::uuid IS NULL OR id <> $2::uuid)
           AND revoked_at IS NULL`,
        [input.userId, input.currentSessionId],
      );

      const revokedOtherSessionsCount = revokeResult.rowCount ?? 0;

      await insertAuditRow(client, {
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'USER_PASSWORD_CHANGED',
        entityType: 'USER',
        entityId: input.userId,
        metadata: {
          revokedOtherSessionsCount,
          otpVerified: true,
          firebaseSynced: Boolean(syncUpdate?.firebaseUid ?? currentCreds.firebaseUid),
        },
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });

      return { status: 'VERIFIED', revokedOtherSessionsCount };
    });
  }

  async isEmailTakenByAnotherUser(email: string, excludeUserId: string): Promise<boolean> {
    const res = await queryDb<{ id: string }>(
      `SELECT id
       FROM users
       WHERE email = $1 AND id <> $2 AND archived_at IS NULL AND deleted_at IS NULL
       LIMIT 1`,
      [email, excludeUserId],
    );
    return res.rows.length > 0;
  }

  async getLatestEmailChangeOtp(userId: string): Promise<EmailChangeOtpRecord | null> {
    const result = await queryDb<{
      id: string;
      user_id: string;
      new_email: string;
      otp_hash: string;
      attempts: number;
      max_attempts: number;
      expires_at: Date;
      consumed_at: Date | null;
      invalidated_at: Date | null;
      created_at: Date;
    }>(
      `SELECT id, user_id, new_email::text AS new_email, otp_hash, attempts, max_attempts, expires_at, consumed_at, invalidated_at, created_at
       FROM email_change_otps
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
      newEmail: row.new_email,
      otpHash: row.otp_hash,
      attempts: row.attempts,
      maxAttempts: row.max_attempts,
      expiresAt: row.expires_at,
      consumedAt: row.consumed_at,
      invalidatedAt: row.invalidated_at,
      createdAt: row.created_at,
    };
  }

  async countRecentEmailChangeOtps(userId: string, since: Date): Promise<number> {
    const result = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM email_change_otps
       WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL`,
      [userId, since],
    );
    return Number(result.rows[0]?.count ?? '0');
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
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE email_change_otps
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO email_change_otps (user_id, new_email, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [params.userId, params.newEmail, params.otpHash, params.maxAttempts, params.expiresAt],
      );

      await insertAuditRow(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'USER_EMAIL_CHANGE_OTP_REQUESTED',
        entityType: 'EMAIL_CHANGE_OTP',
        entityId: inserted.rows[0].id,
        metadata: { newEmail: params.newEmail },
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        requestId: params.requestId,
      });

      return inserted.rows[0].id;
    });
  }

  async invalidateEmailChangeOtpById(otpId: string): Promise<void> {
    await queryDb(
      `UPDATE email_change_otps
       SET invalidated_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [otpId],
    );
  }

  async verifyEmailChangeOtpAndUpdateEmail(
    input: VerifyEmailChangeOtpInput,
  ): Promise<PasswordChangeConsumeResult> {
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        new_email: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, new_email::text AS new_email, otp_hash, attempts, max_attempts, expires_at
         FROM email_change_otps
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [input.userId],
      );

      const otpRow = otpQuery.rows[0];
      if (!otpRow || otpRow.new_email.toLowerCase() !== input.newEmail.toLowerCase()) {
        return { status: 'NOT_FOUND' };
      }

      if (otpRow.attempts >= otpRow.max_attempts) {
        return { status: 'TOO_MANY_ATTEMPTS' };
      }

      if (otpRow.expires_at.getTime() <= Date.now()) {
        return { status: 'EXPIRED' };
      }

      if (!input.verifyHash(otpRow.otp_hash)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE email_change_otps
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      const duplicateCheck = await client.query<{ id: string }>(
        `SELECT id FROM users WHERE email = $1 AND id <> $2 AND archived_at IS NULL AND deleted_at IS NULL LIMIT 1`,
        [input.newEmail, input.userId],
      );
      if (duplicateCheck.rows.length > 0) {
        throw new ConflictError('An account with this email address already exists.');
      }

      const credRes = await client.query<PasswordCredentialsRow>(
        `SELECT u.id AS user_id, u.email::text AS email, p.full_name, u.password_hash, u.firebase_uid, u.account_status
         FROM users u
         JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         LIMIT 1`,
        [input.userId],
      );
      const currentCreds = credRes.rows[0]
        ? {
            userId: credRes.rows[0].user_id,
            email: credRes.rows[0].email,
            fullName: credRes.rows[0].full_name,
            passwordHash: credRes.rows[0].password_hash,
            firebaseUid: credRes.rows[0].firebase_uid,
            accountStatus: credRes.rows[0].account_status,
          }
        : null;

      if (!currentCreds) {
        return { status: 'NOT_FOUND' };
      }

      const syncUpdate = input.onVerifiedBeforeCommit
        ? await input.onVerifiedBeforeCommit(currentCreds)
        : undefined;

      await client.query(`UPDATE email_change_otps SET consumed_at = NOW() WHERE id = $1`, [
        otpRow.id,
      ]);

      await client.query(
        `UPDATE users
         SET email = $2,
             email_verified = TRUE,
             email_verified_at = NOW(),
             firebase_uid = COALESCE($3, firebase_uid),
             auth_provider = COALESCE($4, auth_provider)
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
        [
          input.userId,
          input.newEmail,
          syncUpdate?.firebaseUid ?? null,
          syncUpdate?.authProvider ?? null,
        ],
      );

      const revokeResult = await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND ($2::uuid IS NULL OR id <> $2::uuid)
           AND revoked_at IS NULL`,
        [input.userId, input.currentSessionId],
      );

      const revokedOtherSessionsCount = revokeResult.rowCount ?? 0;

      await insertAuditRow(client, {
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'USER_EMAIL_CHANGED',
        entityType: 'USER',
        entityId: input.userId,
        metadata: {
          previousEmail: currentCreds.email,
          newEmail: input.newEmail,
          revokedOtherSessionsCount,
          otpVerified: true,
          firebaseSynced: Boolean(syncUpdate?.firebaseUid ?? currentCreds.firebaseUid),
        },
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });

      return { status: 'VERIFIED', revokedOtherSessionsCount };
    });
  }

  async changePasswordAndRevokeOtherSessions(
    input: UpdatePasswordAndSessionsInput,
  ): Promise<{ revokedOtherSessionsCount: number }> {
    return withTransaction(async (client) => {
      await client.query(
        `
        UPDATE users
        SET password_hash = COALESCE($2, password_hash)
        WHERE id = $1
        `,
        [input.userId, input.newPasswordHash],
      );

      const revokeResult = await client.query(
        `
        UPDATE user_sessions
        SET revoked_at = NOW()
        WHERE user_id = $1
          AND ($2::uuid IS NULL OR id <> $2::uuid)
          AND revoked_at IS NULL
        `,
        [input.userId, input.currentSessionId],
      );

      const revokedOtherSessionsCount = revokeResult.rowCount ?? 0;

      await insertAuditRow(client, {
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'USER_PASSWORD_CHANGED',
        entityType: 'USER',
        entityId: input.userId,
        metadata: {
          revokedOtherSessionsCount,
        },
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });

      return { revokedOtherSessionsCount };
    });
  }

  async countActiveSessions(userId: string): Promise<number> {
    const result = await queryDb<{ total_count: string }>(
      `
      SELECT COUNT(*)::text AS total_count
      FROM user_sessions
      WHERE user_id = $1
        AND revoked_at IS NULL
        AND expires_at > NOW()
        AND idle_expires_at > NOW()
      `,
      [userId],
    );
    return Number(result.rows[0]?.total_count ?? 0);
  }

  async listActiveSessions(userId: string): Promise<UserSessionRecord[]> {
    const result = await queryDb<SessionRow>(
      `
      SELECT
        id,
        user_id,
        host(ip_address) AS ip_address,
        user_agent,
        idle_expires_at,
        expires_at,
        revoked_at,
        last_seen_at,
        created_at
      FROM user_sessions
      WHERE user_id = $1
        AND revoked_at IS NULL
        AND expires_at > NOW()
        AND idle_expires_at > NOW()
      ORDER BY last_seen_at DESC, created_at DESC
      `,
      [userId],
    );

    return result.rows.map(mapSessionRow);
  }

  async findSessionForUser(userId: string, sessionId: string): Promise<UserSessionRecord | null> {
    const result = await queryDb<SessionRow>(
      `
      SELECT
        id,
        user_id,
        host(ip_address) AS ip_address,
        user_agent,
        idle_expires_at,
        expires_at,
        revoked_at,
        last_seen_at,
        created_at
      FROM user_sessions
      WHERE id = $1
        AND user_id = $2
      LIMIT 1
      `,
      [sessionId, userId],
    );

    const row = result.rows[0];
    return row ? mapSessionRow(row) : null;
  }

  async revokeSessionForUser(
    userId: string,
    sessionId: string,
    audit: AuditLogInput,
  ): Promise<boolean> {
    return withTransaction(async (client) => {
      const result = await client.query(
        `
        UPDATE user_sessions
        SET revoked_at = NOW()
        WHERE id = $1
          AND user_id = $2
          AND revoked_at IS NULL
        `,
        [sessionId, userId],
      );

      if ((result.rowCount ?? 0) === 0) {
        return false;
      }

      await insertAuditRow(client, audit);
      return true;
    });
  }

  async getNotificationPreferences(userId: string): Promise<NotificationPreferencesRecord> {
    const result = await queryDb<NotificationPrefsRow>(
      `
      INSERT INTO user_notification_preferences (user_id)
      VALUES ($1)
      ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
      RETURNING
        user_id,
        email_security_alerts,
        email_account_activity,
        email_delivery_notifications,
        email_schedule_reminders,
        updated_at
      `,
      [userId],
    );

    return mapNotificationPrefsRow(result.rows[0]!);
  }

  async upsertNotificationPreferences(
    input: UpsertNotificationPreferencesInput,
    audit: AuditLogInput,
  ): Promise<NotificationPreferencesRecord> {
    return withTransaction(async (client) => {
      const existingResult = await client.query<NotificationPrefsRow>(
        `
        INSERT INTO user_notification_preferences (user_id)
        VALUES ($1)
        ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id
        RETURNING
          user_id,
          email_security_alerts,
          email_account_activity,
          email_delivery_notifications,
          email_schedule_reminders,
          updated_at
        `,
        [input.userId],
      );

      const current = existingResult.rows[0]!;
      const nextAccountActivity = input.emailAccountActivity ?? current.email_account_activity;
      const nextDelivery = input.emailDeliveryNotifications ?? current.email_delivery_notifications;
      const nextReminders = input.emailScheduleReminders ?? current.email_schedule_reminders;

      const updatedResult = await client.query<NotificationPrefsRow>(
        `
        UPDATE user_notification_preferences
        SET email_security_alerts = TRUE,
            email_account_activity = $2,
            email_delivery_notifications = $3,
            email_schedule_reminders = $4
        WHERE user_id = $1
        RETURNING
          user_id,
          email_security_alerts,
          email_account_activity,
          email_delivery_notifications,
          email_schedule_reminders,
          updated_at
        `,
        [input.userId, nextAccountActivity, nextDelivery, nextReminders],
      );

      await insertAuditRow(client, audit);
      return mapNotificationPrefsRow(updatedResult.rows[0]!);
    });
  }

  async listUserActivity(params: {
    userId: string;
    category?: 'ALL' | UserActivityCategory;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<UserActivityRecord> & { totalPages: number }> {
    const actions: readonly string[] =
      params.category === 'SECURITY'
        ? SECURITY_ACTIVITY_ACTIONS
        : params.category === 'ACCOUNT'
          ? ACCOUNT_ACTIVITY_ACTIONS
          : params.category === 'ADMIN'
            ? ADMIN_ACTIVITY_ACTIONS
            : USER_VISIBLE_ACTIVITY_ACTIONS;

    const countResult = await queryDb<{ total_count: string }>(
      `
      SELECT COUNT(*)::text AS total_count
      FROM admin_audit_logs
      WHERE (target_user_id = $1 OR actor_user_id = $1)
        AND action = ANY($2::text[])
      `,
      [params.userId, [...actions]],
    );

    const totalCount = Number(countResult.rows[0]?.total_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;

    const rowsResult = await queryDb<ActivityRow>(
      `
      SELECT id, action, metadata, created_at
      FROM admin_audit_logs
      WHERE (target_user_id = $1 OR actor_user_id = $1)
        AND action = ANY($2::text[])
      ORDER BY created_at DESC
      LIMIT $3 OFFSET $4
      `,
      [params.userId, [...actions], params.pageSize, offset],
    );

    const items: UserActivityRecord[] = rowsResult.rows.map((row) => {
      const formatted = formatUserSafeActivitySummary(row.action, row.metadata);
      return {
        id: row.id,
        action: row.action,
        category: formatted.category,
        summary: formatted.summary,
        createdAt: row.created_at,
      };
    });

    return {
      items,
      totalCount,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
    };
  }

  async recordAuditLog(input: AuditLogInput): Promise<void> {
    await queryDb(
      `
      INSERT INTO admin_audit_logs (
        actor_user_id,
        target_user_id,
        action,
        entity_type,
        entity_id,
        metadata,
        ip_address,
        user_agent,
        request_id
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::inet, $8, $9)
      `,
      [
        input.actorUserId ?? null,
        input.targetUserId ?? null,
        input.action,
        input.entityType,
        input.entityId ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.ipAddress ?? null,
        input.userAgent ?? null,
        input.requestId ?? null,
      ],
    );
  }

  async recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void> {
    await queryDb(
      `
      INSERT INTO email_delivery_logs (
        user_id,
        recipient_email,
        category,
        provider,
        provider_message_id,
        status,
        error_message,
        related_entity_type,
        related_entity_id,
        attempt_count,
        dedupe_key
      )
      VALUES ($1, $2, $3, 'brevo', $4, $5, $6, $7, $8, $9, $10)
      ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
      `,
      [
        input.userId ?? null,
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

  async getWhatsAppConnectionSummary(userId: string): Promise<{
    status: 'CONNECTED' | 'EXPIRED' | 'ERROR';
    displayPhoneNumber: string;
  } | null> {
    const result = await queryDb<{
      connection_status: string;
      display_phone_number: string;
    }>(
      `
      SELECT connection_status, display_phone_number
      FROM whatsapp_connections
      WHERE user_id = $1
        AND disconnected_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [userId],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    if (
      row.connection_status === 'CONNECTED' ||
      row.connection_status === 'EXPIRED' ||
      row.connection_status === 'ERROR'
    ) {
      return {
        status: row.connection_status,
        displayPhoneNumber: row.display_phone_number,
      };
    }

    return null;
  }

  async getContactsCountSummary(userId: string): Promise<number> {
    const result = await queryDbAsUser<{ total_contacts: string }>(
      userId,
      `
      SELECT COUNT(*)::text AS total_contacts
      FROM contacts
      WHERE user_id = $1
        AND is_active = TRUE
        AND archived_at IS NULL
      `,
      [userId],
    );
    return Number(result.rows[0]?.total_contacts ?? 0);
  }

  async getMessageCountSummary(userId: string): Promise<{
    scheduled: number;
    sent: number;
    failed: number;
  }> {
    const result = await queryDbAsUser<{
      scheduled_count: string;
      sent_count: string;
      failed_count: string;
    }>(
      userId,
      `
      SELECT
        COUNT(*) FILTER (WHERE status IN ('SCHEDULED', 'PROCESSING'))::text AS scheduled_count,
        COUNT(*) FILTER (WHERE status IN ('SENT', 'DELIVERED', 'READ'))::text AS sent_count,
        COUNT(*) FILTER (WHERE status = 'FAILED')::text AS failed_count
      FROM scheduled_messages
      WHERE user_id = $1
        AND archived_at IS NULL
      `,
      [userId],
    );
    const row = result.rows[0];
    return {
      scheduled: Number(row?.scheduled_count ?? 0),
      sent: Number(row?.sent_count ?? 0),
      failed: Number(row?.failed_count ?? 0),
    };
  }

  async getPasswordChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: PasswordChangeOtpRecord | null; recentCount: number }> {
    const res = await queryDb<{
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
       SELECT l.id, l.user_id, l.otp_hash, l.attempts, l.max_attempts, l.expires_at, l.consumed_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = res.rows[0];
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

  async getEmailChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: EmailChangeOtpRecord | null; recentCount: number }> {
    const res = await queryDb<{
      id: string | null;
      user_id: string | null;
      new_email: string | null;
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
         SELECT id, user_id, new_email::text AS new_email, otp_hash, attempts, max_attempts, expires_at, consumed_at, invalidated_at, created_at
         FROM email_change_otps
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ),
       recent AS (
         SELECT COUNT(*)::int AS recent_count
         FROM email_change_otps
         WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
       )
       SELECT l.id, l.user_id, l.new_email, l.otp_hash, l.attempts, l.max_attempts, l.expires_at, l.consumed_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = res.rows[0];
    return {
      latest:
        row?.id && row.user_id && row.new_email && row.otp_hash && row.expires_at && row.created_at
          ? {
              id: row.id,
              userId: row.user_id,
              newEmail: row.new_email,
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

  async getProfileChangeOtpState(
    userId: string,
    since: Date,
  ): Promise<{ latest: ProfileChangeOtpRecord | null; recentCount: number }> {
    const res = await queryDb<{
      id: string | null;
      user_id: string | null;
      change_type: ProfileChangeType | null;
      pending_payload: ProfileChangePendingPayload | null;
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
         SELECT id, user_id, change_type, pending_payload, otp_hash, attempts, max_attempts, expires_at, consumed_at, invalidated_at, created_at
         FROM profile_change_otps
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ),
       recent AS (
         SELECT COUNT(*)::int AS recent_count
         FROM profile_change_otps
         WHERE user_id = $1 AND created_at >= $2 AND invalidated_at IS NULL
       )
       SELECT l.id, l.user_id, l.change_type, l.pending_payload, l.otp_hash, l.attempts, l.max_attempts,
              l.expires_at, l.consumed_at, l.invalidated_at, l.created_at, r.recent_count
       FROM recent r
       LEFT JOIN latest l ON TRUE`,
      [userId, since],
    );
    const row = res.rows[0];
    return {
      latest:
        row?.id &&
        row.user_id &&
        row.change_type &&
        row.otp_hash &&
        row.expires_at &&
        row.created_at
          ? {
              id: row.id,
              userId: row.user_id,
              changeType: row.change_type,
              pendingPayload: row.pending_payload ?? {},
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
    return withTransaction(async (client) => {
      await client.query(
        `UPDATE profile_change_otps
         SET invalidated_at = NOW()
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [params.userId],
      );

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO profile_change_otps (user_id, change_type, pending_payload, otp_hash, max_attempts, expires_at)
         VALUES ($1, $2, $3::jsonb, $4, $5, $6)
         RETURNING id`,
        [
          params.userId,
          params.changeType,
          JSON.stringify(params.pendingPayload),
          params.otpHash,
          params.maxAttempts,
          params.expiresAt,
        ],
      );

      await insertAuditRow(client, {
        actorUserId: params.userId,
        targetUserId: params.userId,
        action: 'USER_PROFILE_CHANGE_OTP_REQUESTED',
        entityType: 'PROFILE_CHANGE_OTP',
        entityId: inserted.rows[0].id,
        metadata: {
          changeType: params.changeType,
          hasNameChange: Boolean(params.pendingPayload.fullName),
          hasPhoneChange: params.pendingPayload.phoneE164 !== undefined,
        },
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        requestId: params.requestId,
      });

      return inserted.rows[0].id;
    });
  }

  async invalidateProfileChangeOtpById(otpId: string): Promise<void> {
    await queryDb(
      `UPDATE profile_change_otps
       SET invalidated_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
      [otpId],
    );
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
    return withTransaction(async (client) => {
      const otpQuery = await client.query<{
        id: string;
        change_type: ProfileChangeType;
        pending_payload: ProfileChangePendingPayload;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: Date;
      }>(
        `SELECT id, change_type, pending_payload, otp_hash, attempts, max_attempts, expires_at
         FROM profile_change_otps
         WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [input.userId],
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

      const payload = otpRow.pending_payload ?? {};
      if (!input.verifyHash(otpRow.otp_hash, payload)) {
        const nextAttempts = otpRow.attempts + 1;
        await client.query(
          `UPDATE profile_change_otps
           SET attempts = $2,
               invalidated_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE invalidated_at END
           WHERE id = $1`,
          [otpRow.id, nextAttempts],
        );
        return {
          status: nextAttempts >= otpRow.max_attempts ? 'TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        };
      }

      const userQuery = await client.query<{
        user_id: string;
        firebase_uid: string | null;
        full_name: string;
        phone_e164: string | null;
      }>(
        `SELECT u.id AS user_id, u.firebase_uid, p.full_name, p.phone_e164
         FROM users u
         JOIN user_profiles p ON p.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         LIMIT 1`,
        [input.userId],
      );
      const current = userQuery.rows[0];
      if (!current) {
        return { status: 'NOT_FOUND' };
      }

      const nextFullName = payload.fullName?.trim() || current.full_name;
      const syncResult = input.onVerifiedBeforeCommit
        ? await input.onVerifiedBeforeCommit({
            userId: current.user_id,
            firebaseUid: current.firebase_uid,
            nextFullName,
          })
        : undefined;

      await client.query(`UPDATE profile_change_otps SET consumed_at = NOW() WHERE id = $1`, [
        otpRow.id,
      ]);

      const hasPhoneUpdate = payload.phoneE164 !== undefined;
      await client.query(
        `UPDATE user_profiles
         SET full_name = $2,
             display_name = CASE WHEN $3::boolean THEN $4::text ELSE display_name END,
             timezone = COALESCE($5::text, timezone),
             country_code = CASE WHEN $6::boolean THEN $7::text ELSE country_code END,
             phone_number = CASE WHEN $6::boolean THEN $8::text ELSE phone_number END,
             phone_e164 = CASE WHEN $6::boolean THEN $9::text ELSE phone_e164 END,
             phone_verified = CASE
               WHEN $6::boolean THEN (NULLIF($9::text, '') IS NOT NULL)
               ELSE phone_verified
             END,
             phone_verified_at = CASE
               WHEN $6::boolean AND NULLIF($9::text, '') IS NOT NULL THEN NOW()
               WHEN $6::boolean AND NULLIF($9::text, '') IS NULL THEN NULL
               ELSE phone_verified_at
             END
         WHERE user_id = $1`,
        [
          input.userId,
          nextFullName,
          payload.displayName !== undefined,
          payload.displayName ?? null,
          payload.timezone ?? null,
          hasPhoneUpdate,
          hasPhoneUpdate ? (payload.countryCode ?? null) : null,
          hasPhoneUpdate ? (payload.phoneNumber ?? null) : null,
          hasPhoneUpdate ? (payload.phoneE164 ?? null) : null,
        ],
      );

      await insertAuditRow(client, {
        actorUserId: input.userId,
        targetUserId: input.userId,
        action: 'USER_PROFILE_UPDATED',
        entityType: 'USER_PROFILE',
        entityId: input.userId,
        metadata: {
          otpVerified: true,
          changeType: otpRow.change_type,
          previousFullName: current.full_name,
          fullName: nextFullName,
          phoneUpdated: hasPhoneUpdate,
          firebaseSyncPending: Boolean(syncResult?.firebaseSyncPending),
        },
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        requestId: input.requestId,
      });

      const updated = await client.query<ProfileRow>(PROFILE_SELECT_SQL, [input.userId]);
      const updatedRow = updated.rows[0];
      if (!updatedRow) {
        return { status: 'NOT_FOUND' };
      }

      return {
        status: 'VERIFIED',
        profile: mapProfileRow(updatedRow),
        previousFullName: current.full_name,
        previousPhoneE164: current.phone_e164,
        firebaseSyncPending: Boolean(syncResult?.firebaseSyncPending),
      };
    });
  }

  async listInAppNotifications(params: {
    userId: string;
    page: number;
    pageSize: number;
  }): Promise<
    PaginatedResult<InAppNotificationRecord> & { totalPages: number; unreadCount: number }
  > {
    const countRes = await queryDbAsUser<{ total_count: string; unread_count: string }>(
      params.userId,
      `SELECT
         COUNT(*)::text AS total_count,
         COUNT(*) FILTER (WHERE is_read = FALSE)::text AS unread_count
       FROM in_app_notifications
       WHERE user_id = $1`,
      [params.userId],
    );
    const totalCount = Number(countRes.rows[0]?.total_count ?? 0);
    const unreadCount = Number(countRes.rows[0]?.unread_count ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
    const offset = (params.page - 1) * params.pageSize;

    const rowsRes = await queryDbAsUser<{
      id: string;
      user_id: string;
      category: string;
      title: string;
      message: string;
      metadata: Record<string, unknown> | null;
      is_read: boolean;
      read_at: Date | null;
      created_at: Date;
    }>(
      params.userId,
      `SELECT id, user_id, category, title, message, metadata, is_read, read_at, created_at
       FROM in_app_notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [params.userId, params.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        category: r.category,
        title: r.title,
        message: r.message,
        metadata: r.metadata ?? {},
        isRead: r.is_read,
        readAt: r.read_at,
        createdAt: r.created_at,
      })),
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
    if (params.markAll) {
      const res = await queryDbAsUser(
        params.userId,
        `UPDATE in_app_notifications
         SET is_read = TRUE, read_at = NOW()
         WHERE user_id = $1 AND is_read = FALSE`,
        [params.userId],
      );
      return res.rowCount ?? 0;
    }

    if (!params.notificationId) {
      return 0;
    }

    const res = await queryDbAsUser(
      params.userId,
      `UPDATE in_app_notifications
       SET is_read = TRUE, read_at = NOW()
       WHERE user_id = $1 AND id = $2 AND is_read = FALSE`,
      [params.userId, params.notificationId],
    );
    return res.rowCount ?? 0;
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

  async hasEmailDeliveryByDedupeKey(dedupeKey: string): Promise<boolean> {
    const res = await queryDb<{ found: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM email_delivery_logs WHERE dedupe_key = $1
       ) AS found`,
      [dedupeKey],
    );
    return Boolean(res.rows[0]?.found);
  }

  async recordBrevoWebhookEvents(
    events: Array<{
      providerMessageId: string;
      eventStatus: string;
      occurredAt: Date;
      eventKey?: string;
    }>,
  ): Promise<number> {
    if (events.length === 0) return 0;
    return withTransaction(async (client) => {
      let updated = 0;
      for (const ev of events) {
        const normalized = ev.eventStatus.trim().toLowerCase();
        const eventKey =
          ev.eventKey ??
          `${ev.providerMessageId}|${normalized}|${Math.floor(ev.occurredAt.getTime() / 1000)}`;

        const replayCheck = await client.query(
          `INSERT INTO processed_webhook_events (
             provider, event_key, provider_message_id, event_status, event_timestamp
           )
           VALUES ('BREVO', $1, $2, $3, $4)
           ON CONFLICT (provider, event_key) DO NOTHING`,
          [
            eventKey.slice(0, 160),
            ev.providerMessageId.slice(0, 200),
            normalized.slice(0, 60),
            ev.occurredAt,
          ],
        );
        if ((replayCheck.rowCount ?? 0) === 0) {
          continue;
        }

        const isDelivered = normalized === 'delivered';
        const isBounceOrFail =
          normalized === 'hard_bounce' ||
          normalized === 'soft_bounce' ||
          normalized === 'blocked' ||
          normalized === 'spam' ||
          normalized === 'invalid_email' ||
          normalized === 'error';

        const res = await client.query(
          `UPDATE email_delivery_logs
           SET provider_event_status = CASE
                 WHEN LOWER(COALESCE(provider_event_status, '')) = 'delivered' AND NOT $5::boolean THEN provider_event_status
                 ELSE $2
               END,
               delivered_at = CASE WHEN $3::boolean THEN COALESCE(delivered_at, $4) ELSE delivered_at END,
               bounced_at = CASE WHEN $5::boolean THEN COALESCE(bounced_at, $4) ELSE bounced_at END
           WHERE provider_message_id = $1`,
          [
            ev.providerMessageId,
            normalized.slice(0, 40),
            isDelivered,
            ev.occurredAt,
            isBounceOrFail,
          ],
        );
        updated += res.rowCount ?? 0;
      }
      return updated;
    });
  }
}

export const defaultUserDashboardRepository = new PgUserDashboardRepository();
