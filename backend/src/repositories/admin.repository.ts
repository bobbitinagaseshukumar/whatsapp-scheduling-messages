import type { PoolClient } from 'pg';
import { queryDb, withTransaction } from '../database/pgPool';
import type { AccountStatus } from '../types/accountStatus';
import type { UserRole } from '../types/roles';
import type { PaginatedResult } from './base.repository';
import type { AuditLogInput, EmailDeliveryLogInput } from './auth.repository';

export interface AdminDashboardStats {
  totalUsers: number;
  emailVerificationPending: number;
  pendingApproval: number;
  approvedUsers: number;
  rejectedUsers: number;
  suspendedUsers: number;
}

export interface AdminNotificationLogItem {
  id: string;
  userId: string | null;
  recipientEmail: string;
  recipientName: string | null;
  category: string;
  provider: string;
  providerMessageId: string | null;
  status: string;
  providerEventStatus: string | null;
  errorMessage: string | null;
  attemptCount: number;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  deliveredAt: Date | null;
  bouncedAt: Date | null;
  createdAt: Date;
}

export interface AdminNotificationSummary {
  sentCount: number;
  failedCount: number;
  deliveredCount: number;
  bouncedCount: number;
}

export interface AdminApprovalItem {
  approvalId: string;
  userId: string;
  fullName: string;
  email: string;
  authProvider?: 'LOCAL' | 'FIREBASE' | 'HYBRID';
  firebaseUid?: string | null;
  phoneE164?: string | null;
  phoneVerified?: boolean;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  accountStatus: AccountStatus;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedByName: string | null;
  decisionReason: string | null;
  internalNote: string | null;
  submittedAt: Date;
  reviewedAt: Date | null;
  registeredAt: Date;
}

export interface AdminUserListItem {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  authProvider?: 'LOCAL' | 'FIREBASE' | 'HYBRID';
  firebaseUid?: string | null;
  phoneE164?: string | null;
  phoneVerified?: boolean;
  whatsappConnectionStatus?: string | null;
  whatsappPhoneNumber?: string | null;
  emailVerified: boolean;
  accountStatus: AccountStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface AccountStatusHistoryItem {
  id: string;
  previousStatus: AccountStatus;
  newStatus: AccountStatus;
  changedBy: string | null;
  changedByName: string | null;
  reason: string | null;
  internalNote: string | null;
  createdAt: Date;
}

export interface AdminAuditLogItem {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  targetUserId: string | null;
  targetName: string | null;
  targetEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  requestId: string | null;
  createdAt: Date;
}

export interface AdminUserDetails {
  user: AdminUserListItem & {
    emailVerifiedAt: Date | null;
    timezone: string;
    roles: UserRole[];
    activePendingApprovalId: string | null;
  };
  approvalHistory: AdminApprovalItem[];
  statusHistory: AccountStatusHistoryItem[];
  recentActivity: AdminAuditLogItem[];
}

export interface AdminScheduledMessageItem {
  id: string;
  userId: string;
  userFullName: string | null;
  userEmail: string;
  userAccountStatus: AccountStatus;
  recipientName: string;
  recipientPhoneE164: string;
  messageType: string;
  renderedBody: string;
  templateName: string | null;
  status: string;
  scheduledForUtc: Date;
  timezone: string;
  failureReason: string | null;
  sentAt: Date | null;
  createdAt: Date;
}

export interface ArchivedRecordMeta {
  archivedAt: Date;
  archivedBy: string | null;
  archivedByName: string | null;
  archivedByEmail: string | null;
  archiveReason: string | null;
}

export type AdminArchivedUserItem = AdminUserListItem & ArchivedRecordMeta;
export type AdminArchivedApprovalItem = AdminApprovalItem & ArchivedRecordMeta;
export type AdminArchivedMessageItem = AdminScheduledMessageItem & ArchivedRecordMeta;

export interface AdminArchivedContactItem extends ArchivedRecordMeta {
  id: string;
  userId: string;
  userFullName: string | null;
  userEmail: string;
  fullName: string;
  phoneE164: string;
  consentStatus: string;
  validationStatus: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuditLoggingSetting {
  enabled: boolean;
  updatedAt: Date | null;
}

export type AdminTransitionResult =
  | {
      status: 'OK';
      targetUser: {
        id: string;
        email: string;
        fullName: string;
        accountStatus: AccountStatus;
        firebaseUid?: string | null;
      };
      approvalId?: string;
    }
  | { status: 'NOT_FOUND' }
  | { status: 'SELF_ACTION_FORBIDDEN' }
  | { status: 'FORBIDDEN_TARGET_ROLE' }
  | { status: 'INVALID_STATE'; currentStatus: string; message: string };

export interface AdminRepository {
  getDashboardStats(): Promise<AdminDashboardStats>;
  listApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminApprovalItem>>;
  getApprovalById(approvalId: string): Promise<AdminApprovalItem | null>;

  approvePendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;

  rejectPendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;

  listUsers(params: {
    status: 'ALL' | AccountStatus;
    search?: string;
    sortBy: 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminUserListItem>>;

  getUserDetails(userId: string): Promise<AdminUserDetails | null>;

  suspendUser(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;

  reactivateUser(params: {
    targetUserId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;

  listAuditLogs(params: {
    action?: string;
    actorUserId?: string;
    targetUserId?: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminAuditLogItem>>;

  getAuditLoggingSetting?(): Promise<AuditLoggingSetting>;
  setAuditLoggingEnabled?(params: {
    enabled: boolean;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuditLoggingSetting>;

  archiveApprovalById?(params: {
    approvalId: string;
    adminUserId: string;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean>;
  bulkArchiveApprovals?(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    reason?: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ archivedCount: number }>;
  restoreApprovalById?(params: {
    approvalId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }>;
  listArchivedApprovals?(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedApprovalItem>>;

  archiveUser?(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;
  restoreUser?(params: {
    targetUserId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;
  listArchivedUsers?(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedUserItem>>;

  listAllScheduledMessages?(params: {
    status?: string;
    search?: string;
    userId?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminScheduledMessageItem>>;

  archiveScheduledMessageById?(params: {
    messageId: string;
    adminUserId: string;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }>;
  bulkArchiveScheduledMessages?(params: {
    status: string;
    userId?: string;
    olderThanDays?: number;
    reason?: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ archivedCount: number }>;
  restoreScheduledMessageById?(params: {
    messageId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }>;
  listArchivedScheduledMessages?(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedMessageItem>>;

  archiveContactById?(params: {
    contactId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminArchivedContactItem | null>;
  restoreContactById?(params: {
    contactId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminArchivedContactItem | null>;
  listArchivedContacts?(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedContactItem>>;

  recordAuditLog(input: AuditLogInput): Promise<void>;
  recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void>;
  listEmailNotifications?(params: {
    status: 'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    category?: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminNotificationLogItem> & { summary: AdminNotificationSummary }>;
}

async function insertAuditLog(client: PoolClient, input: AuditLogInput): Promise<void> {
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

const ORDER_BY_CLAUSES: Record<'newest' | 'oldest' | 'name' | 'lastLogin' | 'status', string> = {
  newest: 'u.created_at DESC',
  oldest: 'u.created_at ASC',
  name: 'up.full_name ASC, u.created_at DESC',
  lastLogin: 'u.last_login_at DESC NULLS LAST, u.created_at DESC',
  status: 'u.account_status ASC, u.created_at DESC',
};

export class PgAdminRepository implements AdminRepository {
  async getDashboardStats(): Promise<AdminDashboardStats> {
    const result = await queryDb<{
      total_users: string;
      email_verification_pending: string;
      pending_approval: string;
      approved_users: string;
      rejected_users: string;
      suspended_users: string;
    }>(
      `SELECT
         COUNT(*)::text AS total_users,
         COUNT(*) FILTER (WHERE account_status = 'EMAIL_VERIFICATION_PENDING')::text AS email_verification_pending,
         COUNT(*) FILTER (WHERE account_status = 'PENDING_APPROVAL')::text AS pending_approval,
         COUNT(*) FILTER (WHERE account_status = 'APPROVED')::text AS approved_users,
         COUNT(*) FILTER (WHERE account_status = 'REJECTED')::text AS rejected_users,
         COUNT(*) FILTER (WHERE account_status = 'SUSPENDED')::text AS suspended_users
       FROM users
       WHERE archived_at IS NULL AND deleted_at IS NULL`,
    );

    const row = result.rows[0];
    return {
      totalUsers: Number(row?.total_users ?? '0'),
      emailVerificationPending: Number(row?.email_verification_pending ?? '0'),
      pendingApproval: Number(row?.pending_approval ?? '0'),
      approvedUsers: Number(row?.approved_users ?? '0'),
      rejectedUsers: Number(row?.rejected_users ?? '0'),
      suspendedUsers: Number(row?.suspended_users ?? '0'),
    };
  }

  async listApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminApprovalItem>> {
    const conditions = ['ar.archived_at IS NULL', 'u.archived_at IS NULL AND u.deleted_at IS NULL'];
    const values: unknown[] = [];

    if (params.status !== 'ALL') {
      values.push(params.status);
      conditions.push(`ar.status = $${values.length}`);
    }

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(up.full_name ILIKE $${values.length} OR u.email::text ILIKE $${values.length} OR u.id::text ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;

    const countResult = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const itemsResult = await queryDb<{
      approval_id: string;
      user_id: string;
      full_name: string;
      email: string;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      email_verified: boolean;
      email_verified_at: Date | null;
      account_status: AccountStatus;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reviewed_by: string | null;
      reviewed_by_name: string | null;
      decision_reason: string | null;
      internal_note: string | null;
      submitted_at: Date;
      reviewed_at: Date | null;
      registered_at: Date;
    }>(
      `SELECT ar.id AS approval_id, ar.user_id, up.full_name, u.email::text,
              u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              u.email_verified, u.email_verified_at, u.account_status,
              ar.status AS approval_status, ar.reviewed_by,
              rev_profile.full_name AS reviewed_by_name,
              ar.decision_reason, ar.internal_note, ar.submitted_at, ar.reviewed_at,
              u.created_at AS registered_at
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_profiles rev_profile ON rev_profile.user_id = ar.reviewed_by
       ${whereClause}
       ORDER BY ar.submitted_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: itemsResult.rows.map((row) => ({
        approvalId: row.approval_id,
        userId: row.user_id,
        fullName: row.full_name,
        email: row.email,
        authProvider: row.auth_provider,
        firebaseUid: row.firebase_uid,
        phoneE164: row.phone_e164,
        phoneVerified: row.phone_verified,
        emailVerified: row.email_verified,
        emailVerifiedAt: row.email_verified_at,
        accountStatus: row.account_status,
        approvalStatus: row.approval_status,
        reviewedBy: row.reviewed_by,
        reviewedByName: row.reviewed_by_name,
        decisionReason: row.decision_reason,
        internalNote: row.internal_note,
        submittedAt: row.submitted_at,
        reviewedAt: row.reviewed_at,
        registeredAt: row.registered_at,
      })),
      totalCount: Number(countResult.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getApprovalById(approvalId: string): Promise<AdminApprovalItem | null> {
    const result = await queryDb<{
      approval_id: string;
      user_id: string;
      full_name: string;
      email: string;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      email_verified: boolean;
      email_verified_at: Date | null;
      account_status: AccountStatus;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reviewed_by: string | null;
      reviewed_by_name: string | null;
      decision_reason: string | null;
      internal_note: string | null;
      submitted_at: Date;
      reviewed_at: Date | null;
      registered_at: Date;
    }>(
      `SELECT ar.id AS approval_id, ar.user_id, up.full_name, u.email::text,
              u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              u.email_verified, u.email_verified_at, u.account_status,
              ar.status AS approval_status, ar.reviewed_by,
              rev_profile.full_name AS reviewed_by_name,
              ar.decision_reason, ar.internal_note, ar.submitted_at, ar.reviewed_at,
              u.created_at AS registered_at
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_profiles rev_profile ON rev_profile.user_id = ar.reviewed_by
       WHERE ar.id = $1 AND ar.archived_at IS NULL AND u.archived_at IS NULL AND u.deleted_at IS NULL
       LIMIT 1`,
      [approvalId],
    );

    const row = result.rows[0];
    if (!row) return null;
    return {
      approvalId: row.approval_id,
      userId: row.user_id,
      fullName: row.full_name,
      email: row.email,
      authProvider: row.auth_provider,
      firebaseUid: row.firebase_uid,
      phoneE164: row.phone_e164,
      phoneVerified: row.phone_verified,
      emailVerified: row.email_verified,
      emailVerifiedAt: row.email_verified_at,
      accountStatus: row.account_status,
      approvalStatus: row.approval_status,
      reviewedBy: row.reviewed_by,
      reviewedByName: row.reviewed_by_name,
      decisionReason: row.decision_reason,
      internalNote: row.internal_note,
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
      registeredAt: row.registered_at,
    };
  }

  async approvePendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      const approvalQuery = await client.query<{
        id: string;
        user_id: string;
        status: string;
      }>(
        `SELECT id, user_id, status
         FROM approval_requests
         WHERE id = $1 AND archived_at IS NULL
         FOR UPDATE`,
        [params.approvalId],
      );
      const approval = approvalQuery.rows[0];
      if (!approval) return { status: 'NOT_FOUND' };

      if (approval.user_id === params.adminUserId) {
        return { status: 'SELF_ACTION_FORBIDDEN' };
      }

      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string;
        account_status: AccountStatus;
        email_verified: boolean;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status, u.email_verified
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [approval.user_id],
      );
      const user = userQuery.rows[0];
      if (!user) return { status: 'NOT_FOUND' };

      if (
        approval.status !== 'PENDING' ||
        user.account_status !== 'PENDING_APPROVAL' ||
        !user.email_verified
      ) {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: `Cannot approve account in status '${user.account_status}' (request status '${approval.status}').`,
        };
      }

      await client.query(`UPDATE users SET account_status = 'APPROVED' WHERE id = $1`, [user.id]);
      await client.query(
        `UPDATE approval_requests
         SET status = 'APPROVED',
             reviewed_by = $2,
             internal_note = $3,
             reviewed_at = NOW()
         WHERE id = $1`,
        [approval.id, params.adminUserId, params.internalNote ?? null],
      );
      await client.query(
        `INSERT INTO account_status_history (user_id, previous_status, new_status, changed_by, internal_note)
         VALUES ($1, $2, 'APPROVED', $3, $4)`,
        [user.id, user.account_status, params.adminUserId, params.internalNote ?? null],
      );
      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_APPROVED',
        entityType: 'approval_requests',
        entityId: approval.id,
        metadata: {
          previousStatus: user.account_status,
          newStatus: 'APPROVED',
          hasInternalNote: Boolean(params.internalNote),
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        approvalId: approval.id,
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          accountStatus: 'APPROVED',
        },
      };
    });
  }

  async rejectPendingRequest(params: {
    approvalId: string;
    adminUserId: string;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      const approvalQuery = await client.query<{
        id: string;
        user_id: string;
        status: string;
      }>(
        `SELECT id, user_id, status
         FROM approval_requests
         WHERE id = $1 AND archived_at IS NULL
         FOR UPDATE`,
        [params.approvalId],
      );
      const approval = approvalQuery.rows[0];
      if (!approval) return { status: 'NOT_FOUND' };

      if (approval.user_id === params.adminUserId) {
        return { status: 'SELF_ACTION_FORBIDDEN' };
      }

      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string;
        account_status: AccountStatus;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [approval.user_id],
      );
      const user = userQuery.rows[0];
      if (!user) return { status: 'NOT_FOUND' };

      if (approval.status !== 'PENDING' || user.account_status !== 'PENDING_APPROVAL') {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: `Cannot reject account in status '${user.account_status}' (request status '${approval.status}').`,
        };
      }

      await client.query(`UPDATE users SET account_status = 'REJECTED' WHERE id = $1`, [user.id]);
      await client.query(
        `UPDATE approval_requests
         SET status = 'REJECTED',
             reviewed_by = $2,
             decision_reason = $3,
             internal_note = $4,
             reviewed_at = NOW()
         WHERE id = $1`,
        [approval.id, params.adminUserId, params.reason, params.internalNote ?? null],
      );
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [user.id],
      );
      await client.query(
        `INSERT INTO account_status_history (user_id, previous_status, new_status, changed_by, reason, internal_note)
         VALUES ($1, $2, 'REJECTED', $3, $4, $5)`,
        [
          user.id,
          user.account_status,
          params.adminUserId,
          params.reason,
          params.internalNote ?? null,
        ],
      );
      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_REJECTED',
        entityType: 'approval_requests',
        entityId: approval.id,
        metadata: {
          previousStatus: user.account_status,
          newStatus: 'REJECTED',
          reason: params.reason,
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        approvalId: approval.id,
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          accountStatus: 'REJECTED',
        },
      };
    });
  }

  async listUsers(params: {
    status: 'ALL' | AccountStatus;
    search?: string;
    sortBy: 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminUserListItem>> {
    const conditions = ['u.archived_at IS NULL AND u.deleted_at IS NULL'];
    const values: unknown[] = [];

    if (params.status !== 'ALL') {
      values.push(params.status);
      conditions.push(`u.account_status = $${values.length}::account_status_enum`);
    }

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(up.full_name ILIKE $${values.length} OR u.email::text ILIKE $${values.length} OR u.id::text ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const orderBy = ORDER_BY_CLAUSES[params.sortBy];

    const countResult = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsResult = await queryDb<{
      id: string;
      full_name: string;
      email: string;
      role: UserRole;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      whatsapp_connection_status: string | null;
      whatsapp_phone_number: string | null;
      email_verified: boolean;
      account_status: AccountStatus;
      last_login_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT u.id, up.full_name, u.email::text,
              u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              wc.connection_status AS whatsapp_connection_status,
              wc.display_phone_number AS whatsapp_phone_number,
              COALESCE((
                SELECT ur.role FROM user_roles ur WHERE ur.user_id = u.id
                ORDER BY CASE ur.role
                  WHEN 'SUPER_ADMIN' THEN 1
                  WHEN 'ADMIN' THEN 2
                  WHEN 'SUPPORT' THEN 3
                  ELSE 4
                END
                LIMIT 1
              ), 'USER'::user_role_enum) AS role,
              u.email_verified, u.account_status, u.last_login_at, u.created_at, u.updated_at
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT connection_status, display_phone_number
         FROM whatsapp_connections
         WHERE user_id = u.id AND disconnected_at IS NULL
         ORDER BY connected_at DESC
         LIMIT 1
       ) wc ON TRUE
       ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        fullName: row.full_name,
        email: row.email,
        role: row.role,
        authProvider: row.auth_provider,
        firebaseUid: row.firebase_uid,
        phoneE164: row.phone_e164,
        phoneVerified: row.phone_verified,
        whatsappConnectionStatus: row.whatsapp_connection_status,
        whatsappPhoneNumber: row.whatsapp_phone_number,
        emailVerified: row.email_verified,
        accountStatus: row.account_status,
        lastLoginAt: row.last_login_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
      totalCount: Number(countResult.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getUserDetails(userId: string): Promise<AdminUserDetails | null> {
    const userResult = await queryDb<{
      id: string;
      full_name: string;
      email: string;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      whatsapp_connection_status: string | null;
      whatsapp_phone_number: string | null;
      email_verified: boolean;
      email_verified_at: Date | null;
      account_status: AccountStatus;
      last_login_at: Date | null;
      created_at: Date;
      updated_at: Date;
      timezone: string;
    }>(
      `SELECT u.id, up.full_name, u.email::text, u.auth_provider, u.firebase_uid,
              up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              wc.connection_status AS whatsapp_connection_status,
              wc.display_phone_number AS whatsapp_phone_number,
              u.email_verified, u.email_verified_at,
              u.account_status, u.last_login_at, u.created_at, u.updated_at, up.timezone
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT connection_status, display_phone_number
         FROM whatsapp_connections
         WHERE user_id = u.id AND disconnected_at IS NULL
         ORDER BY connected_at DESC
         LIMIT 1
       ) wc ON TRUE
       WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
       LIMIT 1`,
      [userId],
    );

    const userRow = userResult.rows[0];
    if (!userRow) return null;

    const [rolesResult, approvalsResult, historyResult, activityResult] = await Promise.all([
      queryDb<{ role: UserRole }>(`SELECT role FROM user_roles WHERE user_id = $1`, [userId]),
      queryDb<{
        approval_id: string;
        user_id: string;
        full_name: string;
        email: string;
        auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
        firebase_uid: string | null;
        phone_e164: string | null;
        phone_verified: boolean;
        email_verified: boolean;
        email_verified_at: Date | null;
        account_status: AccountStatus;
        approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
        reviewed_by: string | null;
        reviewed_by_name: string | null;
        decision_reason: string | null;
        internal_note: string | null;
        submitted_at: Date;
        reviewed_at: Date | null;
        registered_at: Date;
      }>(
        `SELECT ar.id AS approval_id, ar.user_id, up.full_name, u.email::text,
                u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
                u.email_verified, u.email_verified_at, u.account_status,
                ar.status AS approval_status, ar.reviewed_by,
                rev.full_name AS reviewed_by_name, ar.decision_reason, ar.internal_note,
                ar.submitted_at, ar.reviewed_at, u.created_at AS registered_at
         FROM approval_requests ar
         JOIN users u ON u.id = ar.user_id
         JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN user_profiles rev ON rev.user_id = ar.reviewed_by
         WHERE ar.user_id = $1
         ORDER BY ar.submitted_at DESC`,
        [userId],
      ),
      queryDb<{
        id: string;
        previous_status: AccountStatus;
        new_status: AccountStatus;
        changed_by: string | null;
        changed_by_name: string | null;
        reason: string | null;
        internal_note: string | null;
        created_at: Date;
      }>(
        `SELECT h.id, h.previous_status, h.new_status, h.changed_by,
                cp.full_name AS changed_by_name, h.reason, h.internal_note, h.created_at
         FROM account_status_history h
         LEFT JOIN user_profiles cp ON cp.user_id = h.changed_by
         WHERE h.user_id = $1
         ORDER BY h.created_at DESC`,
        [userId],
      ),
      this.listAuditLogs({ targetUserId: userId, page: 1, pageSize: 20 }),
    ]);

    const roles = rolesResult.rows.map((r) => r.role);
    const primaryRole: UserRole = roles.includes('SUPER_ADMIN')
      ? 'SUPER_ADMIN'
      : roles.includes('ADMIN')
        ? 'ADMIN'
        : roles.includes('SUPPORT')
          ? 'SUPPORT'
          : 'USER';

    const approvalHistory: AdminApprovalItem[] = approvalsResult.rows.map((row) => ({
      approvalId: row.approval_id,
      userId: row.user_id,
      fullName: row.full_name,
      email: row.email,
      authProvider: row.auth_provider,
      firebaseUid: row.firebase_uid,
      phoneE164: row.phone_e164,
      phoneVerified: row.phone_verified,
      emailVerified: row.email_verified,
      emailVerifiedAt: row.email_verified_at,
      accountStatus: row.account_status,
      approvalStatus: row.approval_status,
      reviewedBy: row.reviewed_by,
      reviewedByName: row.reviewed_by_name,
      decisionReason: row.decision_reason,
      internalNote: row.internal_note,
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
      registeredAt: row.registered_at,
    }));

    const activePending = approvalHistory.find((item) => item.approvalStatus === 'PENDING');

    return {
      user: {
        id: userRow.id,
        fullName: userRow.full_name,
        email: userRow.email,
        role: primaryRole,
        roles: roles.length > 0 ? roles : ['USER'],
        authProvider: userRow.auth_provider,
        firebaseUid: userRow.firebase_uid,
        phoneE164: userRow.phone_e164,
        phoneVerified: userRow.phone_verified,
        whatsappConnectionStatus: userRow.whatsapp_connection_status,
        whatsappPhoneNumber: userRow.whatsapp_phone_number,
        emailVerified: userRow.email_verified,
        emailVerifiedAt: userRow.email_verified_at,
        accountStatus: userRow.account_status,
        lastLoginAt: userRow.last_login_at,
        createdAt: userRow.created_at,
        updatedAt: userRow.updated_at,
        timezone: userRow.timezone,
        activePendingApprovalId: activePending?.approvalId ?? null,
      },
      approvalHistory,
      statusHistory: historyResult.rows.map((row) => ({
        id: row.id,
        previousStatus: row.previous_status,
        newStatus: row.new_status,
        changedBy: row.changed_by,
        changedByName: row.changed_by_name,
        reason: row.reason,
        internalNote: row.internal_note,
        createdAt: row.created_at,
      })),
      recentActivity: activityResult.items,
    };
  }

  async suspendUser(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    reason: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      if (params.targetUserId === params.adminUserId) {
        return { status: 'SELF_ACTION_FORBIDDEN' };
      }

      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string;
        account_status: AccountStatus;
        firebase_uid: string | null;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status, u.firebase_uid
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [params.targetUserId],
      );
      const user = userQuery.rows[0];
      if (!user) return { status: 'NOT_FOUND' };

      const rolesQuery = await client.query<{ role: UserRole }>(
        `SELECT role FROM user_roles WHERE user_id = $1`,
        [user.id],
      );
      const targetRoles = rolesQuery.rows.map((r) => r.role);
      if (targetRoles.includes('SUPER_ADMIN')) {
        return { status: 'FORBIDDEN_TARGET_ROLE' };
      }
      if (targetRoles.includes('ADMIN') && params.adminRole !== 'SUPER_ADMIN') {
        return { status: 'FORBIDDEN_TARGET_ROLE' };
      }

      if (user.account_status !== 'APPROVED') {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: `Only APPROVED accounts can be suspended (current status: '${user.account_status}').`,
        };
      }

      await client.query(`UPDATE users SET account_status = 'SUSPENDED' WHERE id = $1`, [user.id]);
      await client.query(
        `UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [user.id],
      );
      const cancelledMessagesRes = await client.query<{ id: string; status: string }>(
        `UPDATE scheduled_messages
         SET status = 'CANCELLED',
             cancelled_at = NOW(),
             claimed_by = NULL,
             claimed_at = NULL,
             lock_expires_at = NULL,
             failure_code = 'ACCOUNT_SUSPENDED',
             failure_reason = 'Cancelled automatically because user account was suspended by an administrator.'
         WHERE user_id = $1
           AND status IN ('SCHEDULED', 'PROCESSING')
           AND meta_message_id IS NULL
         RETURNING id, status`,
        [user.id],
      );
      if ((cancelledMessagesRes.rowCount ?? 0) > 0) {
        await client.query(
          `INSERT INTO message_status_history (
             user_id, scheduled_message_id, previous_status, new_status, change_source,
             actor_user_id, failure_code, failure_reason
           )
           SELECT $1, unnest($2::uuid[]), 'SCHEDULED', 'CANCELLED', 'SYSTEM_BLOCK',
                  $3, 'ACCOUNT_SUSPENDED', 'Account suspended by administrator'`,
          [user.id, cancelledMessagesRes.rows.map((r) => r.id), params.adminUserId],
        );
      }
      await client.query(
        `UPDATE message_campaigns
         SET status = 'CANCELLED',
             cancelled_at = NOW()
         WHERE user_id = $1
           AND status IN ('SCHEDULED', 'PROCESSING')`,
        [user.id],
      );
      await client.query(
        `INSERT INTO account_status_history (user_id, previous_status, new_status, changed_by, reason, internal_note)
         VALUES ($1, 'APPROVED', 'SUSPENDED', $2, $3, $4)`,
        [user.id, params.adminUserId, params.reason, params.internalNote ?? null],
      );
      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_SUSPENDED',
        entityType: 'users',
        entityId: user.id,
        metadata: {
          previousStatus: 'APPROVED',
          newStatus: 'SUSPENDED',
          reason: params.reason,
          sessionsRevoked: true,
          cancelledScheduledMessages: cancelledMessagesRes.rowCount ?? 0,
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          accountStatus: 'SUSPENDED',
          firebaseUid: user.firebase_uid,
        },
      };
    });
  }

  async reactivateUser(params: {
    targetUserId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      if (params.targetUserId === params.adminUserId) {
        return { status: 'SELF_ACTION_FORBIDDEN' };
      }

      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string;
        account_status: AccountStatus;
        email_verified: boolean;
        firebase_uid: string | null;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status, u.email_verified, u.firebase_uid
         FROM users u
         JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [params.targetUserId],
      );
      const user = userQuery.rows[0];
      if (!user) return { status: 'NOT_FOUND' };

      if (user.account_status !== 'SUSPENDED') {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: `Only SUSPENDED accounts can be reactivated (current status: '${user.account_status}').`,
        };
      }

      const historyQuery = await client.query<{ previous_status: AccountStatus }>(
        `SELECT previous_status
         FROM account_status_history
         WHERE user_id = $1 AND new_status = 'SUSPENDED'
         ORDER BY created_at DESC
         LIMIT 1`,
        [user.id],
      );
      const priorStatus = historyQuery.rows[0]?.previous_status;

      const latestApprovalQuery = await client.query<{ status: string }>(
        `SELECT status FROM approval_requests WHERE user_id = $1 ORDER BY submitted_at DESC LIMIT 1`,
        [user.id],
      );
      const latestApprovalStatus = latestApprovalQuery.rows[0]?.status;

      if (
        !user.email_verified ||
        (priorStatus && priorStatus !== 'APPROVED') ||
        latestApprovalStatus === 'REJECTED'
      ) {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: 'This suspended account does not have an eligible prior APPROVED state.',
        };
      }

      await client.query(`UPDATE users SET account_status = 'APPROVED' WHERE id = $1`, [user.id]);
      await client.query(
        `INSERT INTO account_status_history (user_id, previous_status, new_status, changed_by, internal_note)
         VALUES ($1, 'SUSPENDED', 'APPROVED', $2, $3)`,
        [user.id, params.adminUserId, params.internalNote ?? null],
      );
      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_REACTIVATED',
        entityType: 'users',
        entityId: user.id,
        metadata: {
          previousStatus: 'SUSPENDED',
          newStatus: 'APPROVED',
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name,
          accountStatus: 'APPROVED',
          firebaseUid: user.firebase_uid,
        },
      };
    });
  }

  async listAuditLogs(params: {
    action?: string;
    actorUserId?: string;
    targetUserId?: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminAuditLogItem>> {
    // Audit logs are strictly append-only and never hidden or archived.
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.action && params.action.trim().length > 0) {
      values.push(params.action.trim());
      conditions.push(`l.action = $${values.length}`);
    }
    if (params.actorUserId) {
      values.push(params.actorUserId);
      conditions.push(`l.actor_user_id = $${values.length}::uuid`);
    }
    if (params.targetUserId) {
      values.push(params.targetUserId);
      conditions.push(`l.target_user_id = $${values.length}::uuid`);
    }
    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(l.action ILIKE $${values.length}
          OR COALESCE(ap.full_name, '') ILIKE $${values.length}
          OR COALESCE(tp.full_name, '') ILIKE $${values.length}
          OR COALESCE(l.request_id, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM admin_audit_logs l
       LEFT JOIN user_profiles ap ON ap.user_id = l.actor_user_id
       LEFT JOIN user_profiles tp ON tp.user_id = l.target_user_id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsResult = await queryDb<{
      id: string;
      actor_user_id: string | null;
      actor_name: string | null;
      actor_email: string | null;
      target_user_id: string | null;
      target_name: string | null;
      target_email: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      metadata: Record<string, unknown>;
      request_id: string | null;
      created_at: Date;
    }>(
      `SELECT l.id, l.actor_user_id, ap.full_name AS actor_name, au.email::text AS actor_email,
              l.target_user_id, tp.full_name AS target_name, tu.email::text AS target_email,
              l.action, l.entity_type, l.entity_id, l.metadata, l.request_id, l.created_at
       FROM admin_audit_logs l
       LEFT JOIN users au ON au.id = l.actor_user_id
       LEFT JOIN user_profiles ap ON ap.user_id = l.actor_user_id
       LEFT JOIN users tu ON tu.id = l.target_user_id
       LEFT JOIN user_profiles tp ON tp.user_id = l.target_user_id
       ${whereClause}
       ORDER BY l.created_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        actorUserId: row.actor_user_id,
        actorName: row.actor_name,
        actorEmail: row.actor_email,
        targetUserId: row.target_user_id,
        targetName: row.target_name,
        targetEmail: row.target_email,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        metadata: row.metadata ?? {},
        requestId: row.request_id,
        createdAt: row.created_at,
      })),
      totalCount: Number(countResult.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async getAuditLoggingSetting(): Promise<AuditLoggingSetting> {
    const result = await queryDb<{
      value: { enabled?: boolean } | null;
      updated_at: Date;
    }>(
      `SELECT value, updated_at
       FROM platform_settings
       WHERE key = 'audit_logging_enabled'
       LIMIT 1`,
    );

    const row = result.rows[0];
    return {
      enabled: row?.value?.enabled !== false,
      updatedAt: row?.updated_at ?? null,
    };
  }

  async setAuditLoggingEnabled(params: {
    enabled: boolean;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AuditLoggingSetting> {
    return withTransaction(async (client) => {
      const updated = await client.query<{ value: { enabled?: boolean }; updated_at: Date }>(
        `INSERT INTO platform_settings (key, value, updated_by)
         VALUES ('audit_logging_enabled', jsonb_build_object('enabled', $1::boolean), $2)
         ON CONFLICT (key) DO UPDATE
           SET value = jsonb_build_object('enabled', $1::boolean),
               updated_by = $2
         RETURNING value, updated_at`,
        [params.enabled, params.adminUserId],
      );

      await client.query(`SELECT set_config('app.force_audit_log', 'on', true)`);
      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: null,
        action: params.enabled ? 'ADMIN_AUDIT_LOGGING_ENABLED' : 'ADMIN_AUDIT_LOGGING_BLOCKED',
        entityType: 'platform_settings',
        entityId: null,
        metadata: { enabled: params.enabled },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        enabled: updated.rows[0]?.value?.enabled !== false,
        updatedAt: updated.rows[0]?.updated_at ?? null,
      };
    });
  }

  async archiveApprovalById(params: {
    approvalId: string;
    adminUserId: string;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean> {
    return withTransaction(async (client) => {
      const archived = await client.query<{ id: string; user_id: string; status: string }>(
        `UPDATE approval_requests
         SET archived_at = NOW(),
             archived_by = $2,
             archive_reason = COALESCE($3, 'Archived from active approval queue by administrator')
         WHERE id = $1 AND archived_at IS NULL
         RETURNING id, user_id, status`,
        [params.approvalId, params.adminUserId, params.reason ?? null],
      );
      const row = archived.rows[0];
      if (!row) {
        return false;
      }

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_APPROVAL_RECORD_ARCHIVED',
        entityType: 'approval_requests',
        entityId: row.id,
        metadata: {
          archivedApprovalStatus: row.status,
          reason: params.reason ?? null,
          hasInternalNote: Boolean(params.internalNote),
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return true;
    });
  }

  async bulkArchiveApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    reason?: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ archivedCount: number }> {
    return withTransaction(async (client) => {
      const conditions: string[] = ['archived_at IS NULL'];
      const values: unknown[] = [params.adminUserId, params.reason ?? null];

      if (params.status === 'REVIEWED') {
        conditions.push(`status IN ('APPROVED', 'REJECTED')`);
      } else if (params.status !== 'ALL') {
        values.push(params.status);
        conditions.push(`status = $${values.length}`);
      }

      const archived = await client.query(
        `UPDATE approval_requests
         SET archived_at = NOW(),
             archived_by = $1,
             archive_reason = COALESCE($2, 'Bulk archived by administrator')
         WHERE ${conditions.join(' AND ')}`,
        values,
      );
      const archivedCount = archived.rowCount ?? 0;

      if (archivedCount > 0) {
        await insertAuditLog(client, {
          actorUserId: params.adminUserId,
          targetUserId: null,
          action: 'ADMIN_APPROVAL_RECORDS_ARCHIVED',
          entityType: 'approval_requests',
          entityId: null,
          metadata: {
            filterStatus: params.status,
            reason: params.reason ?? null,
            archivedCount,
          },
          requestId: params.requestId,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });
      }

      return { archivedCount };
    });
  }

  async restoreApprovalById(params: {
    approvalId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }> {
    return withTransaction(async (client) => {
      const existingRes = await client.query<{
        id: string;
        user_id: string;
        status: string;
        archived_at: Date | null;
        user_archived_at: Date | null;
        user_deleted_at: Date | null;
      }>(
        `SELECT ar.id, ar.user_id, ar.status, ar.archived_at,
                u.archived_at AS user_archived_at, u.deleted_at AS user_deleted_at
         FROM approval_requests ar
         JOIN users u ON u.id = ar.user_id
         WHERE ar.id = $1
         FOR UPDATE OF ar`,
        [params.approvalId],
      );
      const existing = existingRes.rows[0];
      if (!existing || !existing.archived_at) {
        return { status: 'NOT_FOUND' };
      }

      if (existing.user_archived_at || existing.user_deleted_at) {
        return {
          status: 'CONFLICT',
          message: 'Restore the owning user account before restoring this approval request.',
        };
      }

      if (existing.status === 'PENDING') {
        const activePending = await client.query<{ id: string }>(
          `SELECT id
           FROM approval_requests
           WHERE user_id = $1 AND status = 'PENDING' AND archived_at IS NULL AND id <> $2
           LIMIT 1`,
          [existing.user_id, existing.id],
        );
        if (activePending.rows.length > 0) {
          return {
            status: 'CONFLICT',
            message: 'An active pending approval request already exists for this user.',
          };
        }
      }

      await client.query(
        `UPDATE approval_requests
         SET archived_at = NULL,
             archived_by = NULL,
             archive_reason = NULL
         WHERE id = $1`,
        [existing.id],
      );

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: existing.user_id,
        action: 'ADMIN_APPROVAL_RECORD_RESTORED',
        entityType: 'approval_requests',
        entityId: existing.id,
        metadata: {
          preservedStatus: existing.status,
          hasInternalNote: Boolean(params.internalNote),
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return { status: 'OK' };
    });
  }

  async listArchivedApprovals(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedApprovalItem>> {
    const conditions = ['ar.archived_at IS NOT NULL'];
    const values: unknown[] = [];

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(up.full_name ILIKE $${values.length} OR u.email::text ILIKE $${values.length} OR COALESCE(ar.archive_reason, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsRes = await queryDb<{
      approval_id: string;
      user_id: string;
      full_name: string;
      email: string;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      email_verified: boolean;
      email_verified_at: Date | null;
      account_status: AccountStatus;
      approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
      reviewed_by: string | null;
      reviewed_by_name: string | null;
      decision_reason: string | null;
      internal_note: string | null;
      submitted_at: Date;
      reviewed_at: Date | null;
      registered_at: Date;
      archived_at: Date;
      archived_by: string | null;
      archived_by_name: string | null;
      archived_by_email: string | null;
      archive_reason: string | null;
    }>(
      `SELECT ar.id AS approval_id, ar.user_id, up.full_name, u.email::text,
              u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              u.email_verified, u.email_verified_at, u.account_status,
              ar.status AS approval_status, ar.reviewed_by,
              rev_profile.full_name AS reviewed_by_name,
              ar.decision_reason, ar.internal_note, ar.submitted_at, ar.reviewed_at,
              u.created_at AS registered_at,
              ar.archived_at, ar.archived_by, arch_up.full_name AS archived_by_name,
              arch_u.email::text AS archived_by_email, ar.archive_reason
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_profiles rev_profile ON rev_profile.user_id = ar.reviewed_by
       LEFT JOIN users arch_u ON arch_u.id = ar.archived_by
       LEFT JOIN user_profiles arch_up ON arch_up.user_id = ar.archived_by
       ${whereClause}
       ORDER BY ar.archived_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsRes.rows.map((row) => ({
        approvalId: row.approval_id,
        userId: row.user_id,
        fullName: row.full_name,
        email: row.email,
        authProvider: row.auth_provider,
        firebaseUid: row.firebase_uid,
        phoneE164: row.phone_e164,
        phoneVerified: row.phone_verified,
        emailVerified: row.email_verified,
        emailVerifiedAt: row.email_verified_at,
        accountStatus: row.account_status,
        approvalStatus: row.approval_status,
        reviewedBy: row.reviewed_by,
        reviewedByName: row.reviewed_by_name,
        decisionReason: row.decision_reason,
        internalNote: row.internal_note,
        submittedAt: row.submitted_at,
        reviewedAt: row.reviewed_at,
        registeredAt: row.registered_at,
        archivedAt: row.archived_at,
        archivedBy: row.archived_by,
        archivedByName: row.archived_by_name,
        archivedByEmail: row.archived_by_email,
        archiveReason: row.archive_reason,
      })),
      totalCount: Number(countRes.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async archiveUser(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      if (params.targetUserId === params.adminUserId) {
        return { status: 'SELF_ACTION_FORBIDDEN' };
      }

      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string | null;
        account_status: AccountStatus;
        firebase_uid: string | null;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status, u.firebase_uid
         FROM users u
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND u.archived_at IS NULL AND u.deleted_at IS NULL
         FOR UPDATE OF u`,
        [params.targetUserId],
      );
      const user = userQuery.rows[0];
      if (!user) {
        return { status: 'NOT_FOUND' };
      }

      const rolesQuery = await client.query<{ role: UserRole }>(
        `SELECT role FROM user_roles WHERE user_id = $1`,
        [user.id],
      );
      const targetRoles = rolesQuery.rows.map((r) => r.role);
      if (targetRoles.includes('SUPER_ADMIN')) {
        return { status: 'FORBIDDEN_TARGET_ROLE' };
      }
      if (targetRoles.includes('ADMIN') && params.adminRole !== 'SUPER_ADMIN') {
        return { status: 'FORBIDDEN_TARGET_ROLE' };
      }

      if (user.account_status === 'APPROVED') {
        return {
          status: 'INVALID_STATE',
          currentStatus: user.account_status,
          message: 'Suspend/block an active APPROVED user before archiving their account.',
        };
      }

      // Revoke sessions, halt pending queue jobs cleanly, disconnect active WhatsApp session,
      // and archive the user record reversibly without deleting messages, contacts, consent, or audit history.
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [user.id],
      );

      const cancelledQueued = await client.query<{ id: string; status: string }>(
        `UPDATE scheduled_messages
         SET status = 'CANCELLED',
             cancelled_at = COALESCE(cancelled_at, NOW()),
             claimed_by = NULL,
             claimed_at = NULL,
             lock_expires_at = NULL,
             failure_code = COALESCE(failure_code, 'ACCOUNT_ARCHIVED'),
             failure_reason = COALESCE(failure_reason, 'Cancelled because account was archived by administrator.')
         WHERE user_id = $1
           AND status IN ('SCHEDULED', 'PROCESSING')
           AND meta_message_id IS NULL
         RETURNING id, status`,
        [user.id],
      );
      if ((cancelledQueued.rowCount ?? 0) > 0) {
        await client.query(
          `INSERT INTO message_status_history (
             user_id, scheduled_message_id, previous_status, new_status, change_source, event_source,
             actor_user_id, failure_code, failure_reason
           )
           SELECT $1, unnest($2::uuid[]), 'SCHEDULED', 'CANCELLED', 'ADMIN_ARCHIVE', 'ADMIN_ARCHIVE',
                  $3, 'ACCOUNT_ARCHIVED', 'Cancelled because account was archived by administrator'`,
          [user.id, cancelledQueued.rows.map((r) => r.id), params.adminUserId],
        );
      }

      await client.query(
        `UPDATE whatsapp_connections
         SET connection_status = 'DISCONNECTED',
             disconnected_at = COALESCE(disconnected_at, NOW()),
             status_reason = 'Disconnected because user account was archived'
         WHERE user_id = $1 AND disconnected_at IS NULL`,
        [user.id],
      );

      await client.query(
        `UPDATE users
         SET archived_at = NOW(),
             archived_by = $2,
             archive_reason = COALESCE($3, 'Archived by administrator'),
             deleted_at = NOW()
         WHERE id = $1 AND archived_at IS NULL AND deleted_at IS NULL`,
        [user.id, params.adminUserId, params.reason ?? null],
      );

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_ACCOUNT_ARCHIVED',
        entityType: 'users',
        entityId: user.id,
        metadata: {
          previousStatus: user.account_status,
          reason: params.reason ?? null,
          hasInternalNote: Boolean(params.internalNote),
          preservedPermanentHistory: true,
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name ?? 'Archived User',
          accountStatus: user.account_status,
          firebaseUid: user.firebase_uid,
        },
      };
    });
  }

  async restoreUser(params: {
    targetUserId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult> {
    return withTransaction(async (client) => {
      const userQuery = await client.query<{
        id: string;
        email: string;
        full_name: string | null;
        account_status: AccountStatus;
        firebase_uid: string | null;
      }>(
        `SELECT u.id, u.email::text, up.full_name, u.account_status, u.firebase_uid
         FROM users u
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1 AND (u.archived_at IS NOT NULL OR u.deleted_at IS NOT NULL)
         FOR UPDATE OF u`,
        [params.targetUserId],
      );
      const user = userQuery.rows[0];
      if (!user) {
        return { status: 'NOT_FOUND' };
      }

      // Preserve original account_status; NEVER auto-approve REJECTED or SUSPENDED accounts on restore
      await client.query(
        `UPDATE users
         SET archived_at = NULL,
             archived_by = NULL,
             archive_reason = NULL,
             deleted_at = NULL
         WHERE id = $1`,
        [user.id],
      );

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: user.id,
        action: 'USER_ACCOUNT_RESTORED',
        entityType: 'users',
        entityId: user.id,
        metadata: {
          preservedAccountStatus: user.account_status,
          hasInternalNote: Boolean(params.internalNote),
        },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return {
        status: 'OK',
        targetUser: {
          id: user.id,
          email: user.email,
          fullName: user.full_name ?? 'Restored User',
          accountStatus: user.account_status,
          firebaseUid: user.firebase_uid,
        },
      };
    });
  }

  async listArchivedUsers(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedUserItem>> {
    const conditions = ['(u.archived_at IS NOT NULL OR u.deleted_at IS NOT NULL)'];
    const values: unknown[] = [];

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(COALESCE(up.full_name, '') ILIKE $${values.length} OR u.email::text ILIKE $${values.length} OR COALESCE(u.archive_reason, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM users u
       LEFT JOIN user_profiles up ON up.user_id = u.id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsRes = await queryDb<{
      id: string;
      full_name: string | null;
      email: string;
      role: UserRole;
      auth_provider: 'LOCAL' | 'FIREBASE' | 'HYBRID';
      firebase_uid: string | null;
      phone_e164: string | null;
      phone_verified: boolean;
      email_verified: boolean;
      account_status: AccountStatus;
      last_login_at: Date | null;
      created_at: Date;
      updated_at: Date;
      archived_at: Date;
      archived_by: string | null;
      archived_by_name: string | null;
      archived_by_email: string | null;
      archive_reason: string | null;
    }>(
      `SELECT u.id, up.full_name, u.email::text,
              COALESCE(ur.role, 'USER'::user_role_enum) AS role,
              u.auth_provider, u.firebase_uid, up.phone_e164, COALESCE(up.phone_verified, FALSE) AS phone_verified,
              u.email_verified, u.account_status, u.last_login_at, u.created_at, u.updated_at,
              COALESCE(u.archived_at, u.deleted_at) AS archived_at,
              u.archived_by, arch_up.full_name AS archived_by_name,
              arch_u.email::text AS archived_by_email, u.archive_reason
       FROM users u
       LEFT JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN LATERAL (
         SELECT role
         FROM user_roles
         WHERE user_id = u.id
         ORDER BY CASE role WHEN 'SUPER_ADMIN' THEN 1 WHEN 'ADMIN' THEN 2 WHEN 'SUPPORT' THEN 3 ELSE 4 END
         LIMIT 1
       ) ur ON TRUE
       LEFT JOIN users arch_u ON arch_u.id = u.archived_by
       LEFT JOIN user_profiles arch_up ON arch_up.user_id = u.archived_by
       ${whereClause}
       ORDER BY COALESCE(u.archived_at, u.deleted_at) DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        fullName: row.full_name ?? row.email,
        email: row.email,
        role: row.role,
        authProvider: row.auth_provider,
        firebaseUid: row.firebase_uid,
        phoneE164: row.phone_e164,
        phoneVerified: row.phone_verified,
        whatsappConnectionStatus: null,
        whatsappPhoneNumber: null,
        emailVerified: row.email_verified,
        accountStatus: row.account_status,
        lastLoginAt: row.last_login_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        archivedAt: row.archived_at,
        archivedBy: row.archived_by,
        archivedByName: row.archived_by_name,
        archivedByEmail: row.archived_by_email,
        archiveReason: row.archive_reason,
      })),
      totalCount: Number(countRes.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async listAllScheduledMessages(params: {
    status?: string;
    search?: string;
    userId?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminScheduledMessageItem>> {
    const conditions: string[] = [
      'sm.archived_at IS NULL',
      'u.archived_at IS NULL',
      'u.deleted_at IS NULL',
    ];
    const values: unknown[] = [];

    if (params.status && params.status !== 'ALL') {
      values.push(params.status);
      conditions.push(`sm.status = $${values.length}`);
    }
    if (params.userId) {
      values.push(params.userId);
      conditions.push(`sm.user_id = $${values.length}::uuid`);
    }
    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(sm.recipient_name ILIKE $${values.length}
          OR sm.recipient_phone_e164 ILIKE $${values.length}
          OR sm.rendered_body ILIKE $${values.length}
          OR u.email::text ILIKE $${values.length}
          OR COALESCE(up.full_name, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countResult = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM scheduled_messages sm
       JOIN users u ON u.id = sm.user_id
       LEFT JOIN user_profiles up ON up.user_id = sm.user_id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsResult = await queryDb<{
      id: string;
      user_id: string;
      user_full_name: string | null;
      user_email: string;
      user_account_status: AccountStatus;
      recipient_name: string;
      recipient_phone_e164: string;
      message_type: string;
      rendered_body: string;
      template_name: string | null;
      status: string;
      scheduled_for_utc: Date;
      timezone: string;
      failure_reason: string | null;
      sent_at: Date | null;
      created_at: Date;
    }>(
      `SELECT sm.id, sm.user_id, up.full_name AS user_full_name, u.email::text AS user_email,
              u.account_status AS user_account_status, sm.recipient_name, sm.recipient_phone_e164,
              sm.message_type, sm.rendered_body, sm.template_name, sm.status,
              sm.scheduled_for_utc, sm.timezone, sm.failure_reason, sm.sent_at, sm.created_at
       FROM scheduled_messages sm
       JOIN users u ON u.id = sm.user_id
       LEFT JOIN user_profiles up ON up.user_id = sm.user_id
       ${whereClause}
       ORDER BY sm.scheduled_for_utc DESC, sm.created_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsResult.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userFullName: row.user_full_name,
        userEmail: row.user_email,
        userAccountStatus: row.user_account_status,
        recipientName: row.recipient_name,
        recipientPhoneE164: row.recipient_phone_e164,
        messageType: row.message_type,
        renderedBody: row.rendered_body,
        templateName: row.template_name,
        status: row.status,
        scheduledForUtc: row.scheduled_for_utc,
        timezone: row.timezone,
        failureReason: row.failure_reason,
        sentAt: row.sent_at,
        createdAt: row.created_at,
      })),
      totalCount: Number(countResult.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async archiveScheduledMessageById(params: {
    messageId: string;
    adminUserId: string;
    reason?: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }> {
    return withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        user_id: string;
        status: string;
        archived_at: Date | null;
      }>(
        `SELECT id, user_id, status, archived_at
         FROM scheduled_messages
         WHERE id = $1
         FOR UPDATE`,
        [params.messageId],
      );
      const existing = lockRes.rows[0];
      if (!existing || existing.archived_at) {
        return { status: 'NOT_FOUND' };
      }

      if (existing.status === 'PROCESSING') {
        return {
          status: 'CONFLICT',
          message: 'Cannot archive a message currently being dispatched by the scheduler worker.',
        };
      }

      const nextStatus = existing.status === 'SCHEDULED' ? 'CANCELLED' : existing.status;
      const reasonText = params.reason ?? 'Archived from active admin storage view';

      await client.query(
        `UPDATE scheduled_messages
         SET status = $3,
             cancelled_at = CASE WHEN status = 'SCHEDULED' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END,
             claimed_by = NULL,
             claimed_at = NULL,
             lock_expires_at = NULL,
             failure_code = CASE WHEN status = 'SCHEDULED' THEN COALESCE(failure_code, 'ADMIN_ARCHIVED') ELSE failure_code END,
             failure_reason = CASE WHEN status = 'SCHEDULED' THEN COALESCE(failure_reason, $4) ELSE failure_reason END,
             archived_at = NOW(),
             archived_by = $2,
             archive_reason = $4
         WHERE id = $1`,
        [existing.id, params.adminUserId, nextStatus, reasonText],
      );

      const meta = JSON.stringify({
        reason: reasonText,
        hasInternalNote: Boolean(params.internalNote),
      });
      await client.query(
        `INSERT INTO message_status_history (
           user_id, scheduled_message_id, previous_status, new_status, change_source, event_source,
           actor_user_id, raw_metadata, sanitized_event_data
         ) VALUES ($1, $2, $3, $4, 'ADMIN_ARCHIVE', 'ADMIN_ARCHIVE', $5, $6::jsonb, $6::jsonb)`,
        [existing.user_id, existing.id, existing.status, nextStatus, params.adminUserId, meta],
      );

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: existing.user_id,
        action: 'ADMIN_SCHEDULED_MESSAGE_ARCHIVED',
        entityType: 'scheduled_messages',
        entityId: existing.id,
        metadata: { previousStatus: existing.status, newStatus: nextStatus, reason: reasonText },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      return { status: 'OK' };
    });
  }

  async bulkArchiveScheduledMessages(params: {
    status: string;
    userId?: string;
    olderThanDays?: number;
    reason?: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ archivedCount: number }> {
    return withTransaction(async (client) => {
      const conditions: string[] = [
        `archived_at IS NULL`,
        `status NOT IN ('SCHEDULED', 'PROCESSING')`,
      ];
      const reasonText = params.reason ?? 'Bulk archived from admin storage explorer';
      const values: unknown[] = [params.adminUserId, reasonText];

      if (params.status && params.status !== 'ALL') {
        values.push(params.status);
        conditions.push(`status = $${values.length}`);
      }
      if (params.userId) {
        values.push(params.userId);
        conditions.push(`user_id = $${values.length}::uuid`);
      }
      if (params.olderThanDays !== undefined) {
        values.push(params.olderThanDays);
        conditions.push(`created_at < NOW() - make_interval(days => $${values.length}::integer)`);
      }

      const whereClause = `WHERE ${conditions.join(' AND ')}`;
      const result = await client.query<{ id: string; user_id: string; status: string }>(
        `UPDATE scheduled_messages
         SET archived_at = NOW(),
             archived_by = $1,
             archive_reason = $2
         ${whereClause}
         RETURNING id, user_id, status`,
        values,
      );
      const archivedCount = result.rowCount ?? 0;

      if (archivedCount > 0) {
        const meta = JSON.stringify({ reason: reasonText });
        await client.query(
          `INSERT INTO message_status_history (
             user_id, scheduled_message_id, previous_status, new_status, change_source, event_source,
             actor_user_id, raw_metadata, sanitized_event_data
           )
           SELECT user_id, id, status, status, 'ADMIN_ARCHIVE', 'ADMIN_ARCHIVE', $1, $3::jsonb, $3::jsonb
           FROM scheduled_messages
           WHERE id = ANY($2::uuid[])`,
          [params.adminUserId, result.rows.map((r) => r.id), meta],
        );
        await insertAuditLog(client, {
          actorUserId: params.adminUserId,
          targetUserId: params.userId ?? null,
          action: 'ADMIN_SCHEDULED_MESSAGES_ARCHIVED',
          entityType: 'scheduled_messages',
          entityId: null,
          metadata: {
            filterStatus: params.status,
            olderThanDays: params.olderThanDays ?? null,
            reason: reasonText,
            archivedCount,
          },
          requestId: params.requestId,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });
      }

      return { archivedCount };
    });
  }

  async restoreScheduledMessageById(params: {
    messageId: string;
    adminUserId: string;
    internalNote?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ status: 'OK' } | { status: 'NOT_FOUND' | 'CONFLICT'; message?: string }> {
    return withTransaction(async (client) => {
      const lockRes = await client.query<{
        id: string;
        user_id: string;
        status: string;
        archived_at: Date | null;
        scheduled_for_utc: Date;
        user_account_status: AccountStatus;
        user_archived_at: Date | null;
        user_deleted_at: Date | null;
      }>(
        `SELECT sm.id, sm.user_id, sm.status, sm.archived_at, sm.scheduled_for_utc,
                u.account_status AS user_account_status,
                u.archived_at AS user_archived_at,
                u.deleted_at AS user_deleted_at
         FROM scheduled_messages sm
         JOIN users u ON u.id = sm.user_id
         WHERE sm.id = $1
         FOR UPDATE OF sm`,
        [params.messageId],
      );
      const row = lockRes.rows[0];
      if (!row || !row.archived_at) {
        return { status: 'NOT_FOUND' };
      }

      if (row.user_archived_at || row.user_deleted_at) {
        return {
          status: 'CONFLICT',
          message: 'Restore the owning user account before restoring this scheduled message.',
        };
      }

      if (
        (row.status === 'SCHEDULED' || row.status === 'PROCESSING') &&
        (row.scheduled_for_utc.getTime() <= Date.now() || row.user_account_status !== 'APPROVED')
      ) {
        return {
          status: 'CONFLICT',
          message:
            'Past-due scheduled messages or messages owned by non-approved accounts cannot be restored directly into the active queue.',
        };
      }

      await client.query(
        `UPDATE scheduled_messages
         SET archived_at = NULL,
             archived_by = NULL,
             archive_reason = NULL
         WHERE id = $1`,
        [row.id],
      );

      const meta = JSON.stringify({
        restoredFromArchive: true,
        hasInternalNote: Boolean(params.internalNote),
      });
      await client.query(
        `INSERT INTO message_status_history (
           user_id, scheduled_message_id, previous_status, new_status, change_source, event_source,
           actor_user_id, raw_metadata, sanitized_event_data
         ) VALUES ($1, $2, $3, $3, 'ADMIN_RESTORE', 'ADMIN_RESTORE', $4, $5::jsonb, $5::jsonb)`,
        [row.user_id, row.id, row.status, params.adminUserId, meta],
      );

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_SCHEDULED_MESSAGE_RESTORED',
        entityType: 'scheduled_messages',
        entityId: row.id,
        metadata: { preservedStatus: row.status },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return { status: 'OK' };
    });
  }

  async listArchivedScheduledMessages(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedMessageItem>> {
    const conditions: string[] = ['sm.archived_at IS NOT NULL'];
    const values: unknown[] = [];

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(sm.recipient_name ILIKE $${values.length}
          OR sm.recipient_phone_e164 ILIKE $${values.length}
          OR sm.rendered_body ILIKE $${values.length}
          OR u.email::text ILIKE $${values.length}
          OR COALESCE(sm.archive_reason, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM scheduled_messages sm
       JOIN users u ON u.id = sm.user_id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsRes = await queryDb<{
      id: string;
      user_id: string;
      user_full_name: string | null;
      user_email: string;
      user_account_status: AccountStatus;
      recipient_name: string;
      recipient_phone_e164: string;
      message_type: string;
      rendered_body: string;
      template_name: string | null;
      status: string;
      scheduled_for_utc: Date;
      timezone: string;
      failure_reason: string | null;
      sent_at: Date | null;
      created_at: Date;
      archived_at: Date;
      archived_by: string | null;
      archived_by_name: string | null;
      archived_by_email: string | null;
      archive_reason: string | null;
    }>(
      `SELECT sm.id, sm.user_id, up.full_name AS user_full_name, u.email::text AS user_email,
              u.account_status AS user_account_status, sm.recipient_name, sm.recipient_phone_e164,
              sm.message_type, sm.rendered_body, sm.template_name, sm.status,
              sm.scheduled_for_utc, sm.timezone, sm.failure_reason, sm.sent_at, sm.created_at,
              sm.archived_at, sm.archived_by, arch_up.full_name AS archived_by_name,
              arch_u.email::text AS archived_by_email, sm.archive_reason
       FROM scheduled_messages sm
       JOIN users u ON u.id = sm.user_id
       LEFT JOIN user_profiles up ON up.user_id = sm.user_id
       LEFT JOIN users arch_u ON arch_u.id = sm.archived_by
       LEFT JOIN user_profiles arch_up ON arch_up.user_id = sm.archived_by
       ${whereClause}
       ORDER BY sm.archived_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userFullName: row.user_full_name,
        userEmail: row.user_email,
        userAccountStatus: row.user_account_status,
        recipientName: row.recipient_name,
        recipientPhoneE164: row.recipient_phone_e164,
        messageType: row.message_type,
        renderedBody: row.rendered_body,
        templateName: row.template_name,
        status: row.status,
        scheduledForUtc: row.scheduled_for_utc,
        timezone: row.timezone,
        failureReason: row.failure_reason,
        sentAt: row.sent_at,
        createdAt: row.created_at,
        archivedAt: row.archived_at,
        archivedBy: row.archived_by,
        archivedByName: row.archived_by_name,
        archivedByEmail: row.archived_by_email,
        archiveReason: row.archive_reason,
      })),
      totalCount: Number(countRes.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  async archiveContactById(params: {
    contactId: string;
    adminUserId: string;
    reason?: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminArchivedContactItem | null> {
    return withTransaction(async (client) => {
      const archived = await client.query<{
        id: string;
        user_id: string;
        full_name: string;
        phone_e164: string;
        consent_status: string;
        validation_status: string;
        is_active: boolean;
        created_at: Date;
        updated_at: Date;
        archived_at: Date;
        archived_by: string | null;
        archive_reason: string | null;
      }>(
        `UPDATE contacts
         SET is_active = FALSE,
             archived_at = NOW(),
             archived_by = $2,
             archive_reason = COALESCE($3, 'Archived by administrator')
         WHERE id = $1 AND archived_at IS NULL
         RETURNING id, user_id, full_name, phone_e164, consent_status, validation_status,
                   is_active, created_at, updated_at, archived_at, archived_by, archive_reason`,
        [params.contactId, params.adminUserId, params.reason ?? null],
      );
      const row = archived.rows[0];
      if (!row) return null;

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_CONTACT_ARCHIVED',
        entityType: 'contacts',
        entityId: row.id,
        metadata: { phoneE164: row.phone_e164, reason: params.reason ?? null },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      const metaRes = await client.query<{
        user_full_name: string | null;
        user_email: string;
        arch_name: string | null;
        arch_email: string | null;
      }>(
        `SELECT up.full_name AS user_full_name, u.email::text AS user_email,
                arch_up.full_name AS arch_name, arch_u.email::text AS arch_email
         FROM users u
         LEFT JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN users arch_u ON arch_u.id = $2
         LEFT JOIN user_profiles arch_up ON arch_up.user_id = $2
         WHERE u.id = $1`,
        [row.user_id, params.adminUserId],
      );
      const m = metaRes.rows[0];

      return {
        id: row.id,
        userId: row.user_id,
        userFullName: m?.user_full_name ?? null,
        userEmail: m?.user_email ?? '',
        fullName: row.full_name,
        phoneE164: row.phone_e164,
        consentStatus: row.consent_status,
        validationStatus: row.validation_status,
        isActive: row.is_active,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        archivedAt: row.archived_at,
        archivedBy: row.archived_by,
        archivedByName: m?.arch_name ?? null,
        archivedByEmail: m?.arch_email ?? null,
        archiveReason: row.archive_reason,
      };
    });
  }

  async restoreContactById(params: {
    contactId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminArchivedContactItem | null> {
    return withTransaction(async (client) => {
      const restored = await client.query<{
        id: string;
        user_id: string;
        full_name: string;
        phone_e164: string;
        consent_status: string;
        validation_status: string;
        is_active: boolean;
        created_at: Date;
        updated_at: Date;
      }>(
        `UPDATE contacts
         SET is_active = TRUE,
             archived_at = NULL,
             archived_by = NULL,
             archive_reason = NULL
         WHERE id = $1 AND archived_at IS NOT NULL
         RETURNING id, user_id, full_name, phone_e164, consent_status, validation_status,
                   is_active, created_at, updated_at`,
        [params.contactId],
      );
      const row = restored.rows[0];
      if (!row) return null;

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_CONTACT_RESTORED',
        entityType: 'contacts',
        entityId: row.id,
        metadata: { phoneE164: row.phone_e164, preservedConsentStatus: row.consent_status },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      const metaRes = await client.query<{
        user_full_name: string | null;
        user_email: string;
      }>(
        `SELECT up.full_name AS user_full_name, u.email::text AS user_email
         FROM users u
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE u.id = $1`,
        [row.user_id],
      );
      const m = metaRes.rows[0];

      return {
        id: row.id,
        userId: row.user_id,
        userFullName: m?.user_full_name ?? null,
        userEmail: m?.user_email ?? '',
        fullName: row.full_name,
        phoneE164: row.phone_e164,
        consentStatus: row.consent_status,
        validationStatus: row.validation_status,
        isActive: row.is_active,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        archivedAt: new Date(0),
        archivedBy: null,
        archivedByName: null,
        archivedByEmail: null,
        archiveReason: null,
      };
    });
  }

  async listArchivedContacts(params: {
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminArchivedContactItem>> {
    const conditions: string[] = ['c.archived_at IS NOT NULL'];
    const values: unknown[] = [];

    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(c.full_name ILIKE $${values.length}
          OR c.phone_e164 ILIKE $${values.length}
          OR u.email::text ILIKE $${values.length}
          OR COALESCE(c.archive_reason, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await queryDb<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM contacts c
       JOIN users u ON u.id = c.user_id
       ${whereClause}`,
      values,
    );

    const offset = (params.page - 1) * params.pageSize;
    const listValues = [...values, params.pageSize, offset];

    const rowsRes = await queryDb<{
      id: string;
      user_id: string;
      user_full_name: string | null;
      user_email: string;
      full_name: string;
      phone_e164: string;
      consent_status: string;
      validation_status: string;
      is_active: boolean;
      created_at: Date;
      updated_at: Date;
      archived_at: Date;
      archived_by: string | null;
      archived_by_name: string | null;
      archived_by_email: string | null;
      archive_reason: string | null;
    }>(
      `SELECT c.id, c.user_id, up.full_name AS user_full_name, u.email::text AS user_email,
              c.full_name, c.phone_e164, c.consent_status, c.validation_status, c.is_active,
              c.created_at, c.updated_at, c.archived_at, c.archived_by,
              arch_up.full_name AS archived_by_name, arch_u.email::text AS archived_by_email,
              c.archive_reason
       FROM contacts c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN user_profiles up ON up.user_id = c.user_id
       LEFT JOIN users arch_u ON arch_u.id = c.archived_by
       LEFT JOIN user_profiles arch_up ON arch_up.user_id = c.archived_by
       ${whereClause}
       ORDER BY c.archived_at DESC
       LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );

    return {
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userFullName: row.user_full_name,
        userEmail: row.user_email,
        fullName: row.full_name,
        phoneE164: row.phone_e164,
        consentStatus: row.consent_status,
        validationStatus: row.validation_status,
        isActive: row.is_active,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        archivedAt: row.archived_at,
        archivedBy: row.archived_by,
        archivedByName: row.archived_by_name,
        archivedByEmail: row.archived_by_email,
        archiveReason: row.archive_reason,
      })),
      totalCount: Number(countRes.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
    };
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

  async listEmailNotifications(params: {
    status: 'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    category?: string;
    search?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminNotificationLogItem> & { summary: AdminNotificationSummary }> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.status !== 'ALL') {
      values.push(params.status);
      conditions.push(`edl.status = $${values.length}`);
    }
    if (params.category && params.category.trim().length > 0 && params.category !== 'ALL') {
      values.push(params.category.trim());
      conditions.push(`edl.category = $${values.length}`);
    }
    if (params.search && params.search.trim().length > 0) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(
        `(edl.recipient_email::text ILIKE $${values.length} OR edl.category ILIKE $${values.length} OR COALESCE(up.full_name, '') ILIKE $${values.length} OR COALESCE(edl.provider_message_id, '') ILIKE $${values.length})`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (params.page - 1) * params.pageSize;

    const [summaryRes, countRes, rowsRes] = await Promise.all([
      queryDb<{
        sent_count: string;
        failed_count: string;
        delivered_count: string;
        bounced_count: string;
      }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'SENT')::text AS sent_count,
           COUNT(*) FILTER (WHERE status = 'FAILED')::text AS failed_count,
           COUNT(*) FILTER (WHERE delivered_at IS NOT NULL)::text AS delivered_count,
           COUNT(*) FILTER (WHERE bounced_at IS NOT NULL)::text AS bounced_count
         FROM email_delivery_logs`,
      ),
      queryDb<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM email_delivery_logs edl
         LEFT JOIN user_profiles up ON up.user_id = edl.user_id
         ${whereClause}`,
        values,
      ),
      queryDb<{
        id: string;
        user_id: string | null;
        recipient_email: string;
        recipient_name: string | null;
        category: string;
        provider: string;
        provider_message_id: string | null;
        status: string;
        provider_event_status: string | null;
        error_message: string | null;
        attempt_count: number;
        related_entity_type: string | null;
        related_entity_id: string | null;
        delivered_at: Date | null;
        bounced_at: Date | null;
        created_at: Date;
      }>(
        `SELECT edl.id, edl.user_id, edl.recipient_email::text AS recipient_email,
                up.full_name AS recipient_name, edl.category, edl.provider,
                edl.provider_message_id, edl.status, edl.provider_event_status,
                edl.error_message, edl.attempt_count, edl.related_entity_type,
                edl.related_entity_id, edl.delivered_at, edl.bounced_at, edl.created_at
         FROM email_delivery_logs edl
         LEFT JOIN user_profiles up ON up.user_id = edl.user_id
         ${whereClause}
         ORDER BY edl.created_at DESC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        [...values, params.pageSize, offset],
      ),
    ]);

    const summaryRow = summaryRes.rows[0];
    return {
      items: rowsRes.rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        recipientEmail: row.recipient_email,
        recipientName: row.recipient_name,
        category: row.category,
        provider: row.provider,
        providerMessageId: row.provider_message_id,
        status: row.status,
        providerEventStatus: row.provider_event_status,
        errorMessage: row.error_message,
        attemptCount: row.attempt_count,
        relatedEntityType: row.related_entity_type,
        relatedEntityId: row.related_entity_id,
        deliveredAt: row.delivered_at,
        bouncedAt: row.bounced_at,
        createdAt: row.created_at,
      })),
      totalCount: Number(countRes.rows[0]?.count ?? '0'),
      page: params.page,
      pageSize: params.pageSize,
      summary: {
        sentCount: Number(summaryRow?.sent_count ?? '0'),
        failedCount: Number(summaryRow?.failed_count ?? '0'),
        deliveredCount: Number(summaryRow?.delivered_count ?? '0'),
        bouncedCount: Number(summaryRow?.bounced_count ?? '0'),
      },
    };
  }
}

export const defaultAdminRepository: AdminRepository = new PgAdminRepository();
