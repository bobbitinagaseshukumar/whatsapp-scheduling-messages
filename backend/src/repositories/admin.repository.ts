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

export interface AdminApprovalItem {
  approvalId: string;
  userId: string;
  fullName: string;
  email: string;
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

  deleteAuditLogById?(params: { logId: string; adminUserId: string }): Promise<boolean>;
  purgeAuditLogs?(params: {
    action?: string;
    olderThanDays?: number;
    adminUserId: string;
  }): Promise<{ deletedCount: number }>;

  deleteApprovalById?(params: {
    approvalId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean>;
  purgeApprovals?(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ deletedCount: number }>;

  deleteUserPermanently?(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<AdminTransitionResult>;

  listAllScheduledMessages?(params: {
    status?: string;
    search?: string;
    userId?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminScheduledMessageItem>>;

  deleteScheduledMessageById?(params: {
    messageId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean>;

  purgeScheduledMessages?(params: {
    status: string;
    userId?: string;
    olderThanDays?: number;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ deletedCount: number }>;

  recordAuditLog(input: AuditLogInput): Promise<void>;
  recordEmailDelivery(input: EmailDeliveryLogInput): Promise<void>;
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
       WHERE deleted_at IS NULL`,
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
    const conditions = ['u.deleted_at IS NULL'];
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
              u.email_verified, u.email_verified_at, u.account_status,
              ar.status AS approval_status, ar.reviewed_by,
              rev_profile.full_name AS reviewed_by_name,
              ar.decision_reason, ar.internal_note, ar.submitted_at, ar.reviewed_at,
              u.created_at AS registered_at
       FROM approval_requests ar
       JOIN users u ON u.id = ar.user_id
       JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_profiles rev_profile ON rev_profile.user_id = ar.reviewed_by
       WHERE ar.id = $1 AND u.deleted_at IS NULL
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
         WHERE id = $1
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
         WHERE u.id = $1 AND u.deleted_at IS NULL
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
         WHERE id = $1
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
         WHERE u.id = $1 AND u.deleted_at IS NULL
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
    const conditions = ['u.deleted_at IS NULL'];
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
      email_verified: boolean;
      account_status: AccountStatus;
      last_login_at: Date | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT u.id, up.full_name, u.email::text,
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
      email_verified: boolean;
      email_verified_at: Date | null;
      account_status: AccountStatus;
      last_login_at: Date | null;
      created_at: Date;
      updated_at: Date;
      timezone: string;
    }>(
      `SELECT u.id, up.full_name, u.email::text, u.email_verified, u.email_verified_at,
              u.account_status, u.last_login_at, u.created_at, u.updated_at, up.timezone
       FROM users u
       JOIN user_profiles up ON up.user_id = u.id
       WHERE u.id = $1 AND u.deleted_at IS NULL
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
         WHERE u.id = $1 AND u.deleted_at IS NULL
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
      const cancelledMessagesRes = await client.query(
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
           AND meta_message_id IS NULL`,
        [user.id],
      );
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
         WHERE u.id = $1 AND u.deleted_at IS NULL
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

  async deleteAuditLogById(params: { logId: string; adminUserId: string }): Promise<boolean> {
    return withTransaction(async (client) => {
      await client.query(`SELECT set_config('app.allow_audit_prune', 'on', true)`);
      const deleted = await client.query(
        `DELETE FROM admin_audit_logs
         WHERE id = $1
         RETURNING id`,
        [params.logId],
      );
      return (deleted.rowCount ?? 0) > 0;
    });
  }

  async purgeAuditLogs(params: {
    action?: string;
    olderThanDays?: number;
    adminUserId: string;
  }): Promise<{ deletedCount: number }> {
    return withTransaction(async (client) => {
      await client.query(`SELECT set_config('app.allow_audit_prune', 'on', true)`);
      const conditions: string[] = [];
      const values: unknown[] = [];

      if (params.action && params.action.trim().length > 0) {
        values.push(params.action.trim());
        conditions.push(`action = $${values.length}`);
      }

      if (params.olderThanDays !== undefined) {
        values.push(params.olderThanDays);
        conditions.push(`created_at < NOW() - make_interval(days => $${values.length}::integer)`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const result = await client.query(`DELETE FROM admin_audit_logs ${whereClause}`, values);
      return { deletedCount: result.rowCount ?? 0 };
    });
  }

  async deleteApprovalById(params: {
    approvalId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean> {
    return withTransaction(async (client) => {
      const deleted = await client.query<{ id: string; user_id: string; status: string }>(
        `DELETE FROM approval_requests
         WHERE id = $1
         RETURNING id, user_id, status`,
        [params.approvalId],
      );
      const row = deleted.rows[0];
      if (!row) {
        return false;
      }

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_APPROVAL_RECORD_DELETED',
        entityType: 'approval_requests',
        entityId: row.id,
        metadata: { deletedApprovalStatus: row.status },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });

      return true;
    });
  }

  async purgeApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ deletedCount: number }> {
    return withTransaction(async (client) => {
      let whereClause = '';
      const values: unknown[] = [];

      if (params.status === 'REVIEWED') {
        whereClause = `WHERE status IN ('APPROVED', 'REJECTED')`;
      } else if (params.status !== 'ALL') {
        values.push(params.status);
        whereClause = `WHERE status = $1`;
      }

      const deleted = await client.query(`DELETE FROM approval_requests ${whereClause}`, values);
      const deletedCount = deleted.rowCount ?? 0;

      if (deletedCount > 0) {
        await insertAuditLog(client, {
          actorUserId: params.adminUserId,
          targetUserId: null,
          action: 'ADMIN_APPROVAL_RECORDS_PURGED',
          entityType: 'approval_requests',
          entityId: null,
          metadata: { filterStatus: params.status, deletedCount },
          requestId: params.requestId,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });
      }

      return { deletedCount };
    });
  }

  async deleteUserPermanently(params: {
    targetUserId: string;
    adminUserId: string;
    adminRole: UserRole;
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
         WHERE u.id = $1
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
          message: 'Suspend/block an active APPROVED user before permanently deleting their data.',
        };
      }

      await client.query(`SELECT set_config('app.allow_admin_user_purge', 'on', true)`);
      await client.query(`SELECT set_config('app.allow_audit_prune', 'on', true)`);

      await client.query(`DELETE FROM message_delivery_attempts WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM scheduled_messages WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM message_campaigns WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM whatsapp_message_templates WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM whatsapp_onboarding_sessions WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM whatsapp_connection_credentials WHERE user_id = $1`, [
        user.id,
      ]);
      await client.query(`DELETE FROM whatsapp_connections WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM whatsapp_business_accounts WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM contact_consent_events WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM contact_tag_assignments WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM contact_tags WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM contacts WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM contact_import_jobs WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM email_delivery_logs WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM admin_login_otps WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM email_change_otps WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM password_change_otps WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM email_verifications WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM password_reset_tokens WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM approval_requests WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM account_status_history WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM user_sessions WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM user_notification_preferences WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM user_roles WHERE user_id = $1`, [user.id]);
      await client.query(`DELETE FROM user_profiles WHERE user_id = $1`, [user.id]);
      await client.query(
        `DELETE FROM admin_audit_logs WHERE target_user_id = $1 OR actor_user_id = $1`,
        [user.id],
      );
      await client.query(`DELETE FROM users WHERE id = $1`, [user.id]);

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: null,
        action: 'USER_DATA_PURGED',
        entityType: 'users',
        entityId: user.id,
        metadata: {
          previousStatus: user.account_status,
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
          fullName: user.full_name ?? 'Deleted User',
          accountStatus: user.account_status,
          firebaseUid: user.firebase_uid,
        },
      };
    });
  }

  async listAllScheduledMessages(params: {
    status?: string;
    search?: string;
    userId?: string;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<AdminScheduledMessageItem>> {
    const conditions: string[] = [];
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

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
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

  async deleteScheduledMessageById(params: {
    messageId: string;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<boolean> {
    return withTransaction(async (client) => {
      const deleted = await client.query<{ id: string; user_id: string; status: string }>(
        `DELETE FROM scheduled_messages
         WHERE id = $1
         RETURNING id, user_id, status`,
        [params.messageId],
      );
      const row = deleted.rows[0];
      if (!row) {
        return false;
      }

      await insertAuditLog(client, {
        actorUserId: params.adminUserId,
        targetUserId: row.user_id,
        action: 'ADMIN_SCHEDULED_MESSAGE_DELETED',
        entityType: 'scheduled_messages',
        entityId: row.id,
        metadata: { deletedStatus: row.status },
        requestId: params.requestId,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
      return true;
    });
  }

  async purgeScheduledMessages(params: {
    status: string;
    userId?: string;
    olderThanDays?: number;
    adminUserId: string;
    requestId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<{ deletedCount: number }> {
    return withTransaction(async (client) => {
      const conditions: string[] = [`status <> 'PROCESSING'`];
      const values: unknown[] = [];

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
      const result = await client.query(`DELETE FROM scheduled_messages ${whereClause}`, values);
      const deletedCount = result.rowCount ?? 0;

      if (deletedCount > 0) {
        await insertAuditLog(client, {
          actorUserId: params.adminUserId,
          targetUserId: params.userId ?? null,
          action: 'ADMIN_SCHEDULED_MESSAGES_PURGED',
          entityType: 'scheduled_messages',
          entityId: null,
          metadata: {
            filterStatus: params.status,
            olderThanDays: params.olderThanDays ?? null,
            deletedCount,
          },
          requestId: params.requestId,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });
      }

      return { deletedCount };
    });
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
         user_id, recipient_email, category, provider_message_id, status, error_message
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        input.userId,
        input.recipientEmail,
        input.category,
        input.providerMessageId ?? null,
        input.status,
        input.errorMessage ?? null,
      ],
    );
  }
}

export const defaultAdminRepository: AdminRepository = new PgAdminRepository();
