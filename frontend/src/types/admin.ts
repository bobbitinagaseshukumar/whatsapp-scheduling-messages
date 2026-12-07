import type { AccountStatus, UserRole } from './common';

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
  emailVerifiedAt: string | null;
  accountStatus: AccountStatus;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy: string | null;
  reviewedByName: string | null;
  decisionReason: string | null;
  internalNote: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  registeredAt: string;
}

export interface AdminUserListItem {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  accountStatus: AccountStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountStatusHistoryItem {
  id: string;
  previousStatus: AccountStatus;
  newStatus: AccountStatus;
  changedBy: string | null;
  changedByName: string | null;
  reason: string | null;
  internalNote: string | null;
  createdAt: string;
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
  createdAt: string;
}

export interface AdminUserDetails {
  user: AdminUserListItem & {
    emailVerifiedAt: string | null;
    timezone: string;
    roles: UserRole[];
    activePendingApprovalId: string | null;
  };
  approvalHistory: AdminApprovalItem[];
  statusHistory: AccountStatusHistoryItem[];
  recentActivity: AdminAuditLogItem[];
}

export interface PaginatedAdminResponse<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface AdminActionResponse {
  user: {
    id: string;
    email: string;
    fullName: string;
    accountStatus: AccountStatus;
  };
  approvalId?: string;
  emailNotification: {
    status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    sent: boolean;
    errorMessage?: string;
  };
  message: string;
}

export interface AuditLoggingSetting {
  enabled: boolean;
  updatedAt: string | null;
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
  scheduledForUtc: string;
  timezone: string;
  failureReason: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface AdminDeleteCountResponse {
  deletedCount: number;
  message: string;
}
