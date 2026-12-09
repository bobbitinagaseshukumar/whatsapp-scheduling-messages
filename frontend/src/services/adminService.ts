import { apiRequest } from '../api/client';
import type {
  AdminActionResponse,
  AdminApprovalItem,
  AdminArchivedApprovalItem,
  AdminArchivedContactItem,
  AdminArchivedCountResponse,
  AdminArchivedMessageItem,
  AdminArchivedUserItem,
  AdminAuditLogItem,
  AdminDashboardStats,
  AdminNotificationsResponse,
  AdminScheduledMessageItem,
  AdminUserDetails,
  AdminUserListItem,
  AuditLoggingSetting,
  PaginatedAdminResponse,
} from '../types/admin';
import type {
  AdminLoginOtpChallengeResponse,
  GoogleAuthResponse,
  LoginAuthenticatedResponse,
  LoginPayload,
  LoginResponse,
} from '../types/auth';
import type { AccountStatus } from '../types/common';

function buildQuery(params: Record<string, string | number | undefined>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const str = searchParams.toString();
  return str ? `?${str}` : '';
}

export const adminService = {
  async login(payload: LoginPayload): Promise<LoginResponse> {
    const response = await apiRequest<LoginResponse>('/admin/auth/login', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async googleLogin(payload: {
    firebaseIdToken: string;
    rememberMe?: boolean;
  }): Promise<GoogleAuthResponse> {
    const response = await apiRequest<GoogleAuthResponse>('/admin/auth/google', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async verifyLoginOtp(payload: {
    challengeToken: string;
    otp: string;
  }): Promise<LoginAuthenticatedResponse> {
    const response = await apiRequest<LoginAuthenticatedResponse>('/admin/auth/verify-login-otp', {
      method: 'POST',
      body: payload,
    });
    return response.data;
  },

  async resendLoginOtp(payload: {
    challengeToken: string;
  }): Promise<AdminLoginOtpChallengeResponse> {
    const response = await apiRequest<AdminLoginOtpChallengeResponse>(
      '/admin/auth/resend-login-otp',
      {
        method: 'POST',
        body: payload,
      },
    );
    return response.data;
  },

  async getDashboardStats(): Promise<AdminDashboardStats> {
    const response = await apiRequest<AdminDashboardStats>('/admin/dashboard/stats');
    return response.data;
  },

  async getRecentActivity(): Promise<AdminAuditLogItem[]> {
    const response = await apiRequest<AdminAuditLogItem[]>('/admin/dashboard/recent-activity');
    return response.data;
  },

  async listApprovals(params: {
    status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminApprovalItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminApprovalItem>>(
      `/admin/approvals${qs}`,
    );
    return response.data;
  },

  async approveRequest(params: {
    approvalId: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<AdminActionResponse> {
    const response = await apiRequest<AdminActionResponse>(
      `/admin/approvals/${params.approvalId}/approve`,
      {
        method: 'POST',
        body: { internalNote: params.internalNote || undefined },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async rejectRequest(params: {
    approvalId: string;
    reason: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<AdminActionResponse> {
    const response = await apiRequest<AdminActionResponse>(
      `/admin/approvals/${params.approvalId}/reject`,
      {
        method: 'POST',
        body: {
          reason: params.reason,
          internalNote: params.internalNote || undefined,
        },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listUsers(params: {
    status?: 'ALL' | AccountStatus;
    search?: string;
    sortBy?: 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminUserListItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminUserListItem>>(
      `/admin/users${qs}`,
    );
    return response.data;
  },

  async getUserDetails(userId: string): Promise<AdminUserDetails> {
    const response = await apiRequest<AdminUserDetails>(`/admin/users/${userId}`);
    return response.data;
  },

  async suspendUser(params: {
    userId: string;
    reason: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<AdminActionResponse> {
    const response = await apiRequest<AdminActionResponse>(
      `/admin/users/${params.userId}/suspend`,
      {
        method: 'POST',
        body: {
          reason: params.reason,
          internalNote: params.internalNote || undefined,
        },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async reactivateUser(params: {
    userId: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<AdminActionResponse> {
    const response = await apiRequest<AdminActionResponse>(
      `/admin/users/${params.userId}/reactivate`,
      {
        method: 'POST',
        body: { internalNote: params.internalNote || undefined },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listAuditLogs(params: {
    action?: string;
    search?: string;
    targetUserId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminAuditLogItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminAuditLogItem>>(
      `/admin/audit-logs${qs}`,
    );
    return response.data;
  },

  async getAuditLoggingSetting(): Promise<AuditLoggingSetting> {
    const response = await apiRequest<AuditLoggingSetting>('/admin/audit-logs/settings');
    return response.data;
  },

  async setAuditLoggingEnabled(params: {
    enabled: boolean;
    csrfToken?: string;
  }): Promise<AuditLoggingSetting> {
    const response = await apiRequest<AuditLoggingSetting>('/admin/audit-logs/settings', {
      method: 'PATCH',
      body: { enabled: params.enabled },
      csrfToken: params.csrfToken,
    });
    return response.data;
  },

  async listArchivedApprovals(params: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminArchivedApprovalItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminArchivedApprovalItem>>(
      `/admin/approvals/archived${qs}`,
    );
    return response.data;
  },

  async archiveApproval(params: {
    approvalId: string;
    reason?: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ archivedApprovalId: string; message: string }> {
    const response = await apiRequest<{ archivedApprovalId: string; message: string }>(
      `/admin/approvals/${params.approvalId}/archive`,
      {
        method: 'POST',
        body: { reason: params.reason, internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async bulkArchiveApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    reason?: string;
    csrfToken?: string;
  }): Promise<AdminArchivedCountResponse> {
    const response = await apiRequest<AdminArchivedCountResponse>(`/admin/approvals/archive-bulk`, {
      method: 'POST',
      body: { status: params.status, reason: params.reason },
      csrfToken: params.csrfToken,
    });
    return response.data;
  },

  async restoreApproval(params: {
    approvalId: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ restoredApprovalId: string; message: string }> {
    const response = await apiRequest<{ restoredApprovalId: string; message: string }>(
      `/admin/approvals/${params.approvalId}/restore`,
      {
        method: 'POST',
        body: { internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listArchivedUsers(params: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminArchivedUserItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminArchivedUserItem>>(
      `/admin/users/archived${qs}`,
    );
    return response.data;
  },

  async archiveUser(params: {
    userId: string;
    reason?: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ archivedUserId: string; message: string }> {
    const response = await apiRequest<{ archivedUserId: string; message: string }>(
      `/admin/users/${params.userId}/archive`,
      {
        method: 'POST',
        body: { reason: params.reason, internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async restoreUser(params: {
    userId: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ restoredUserId: string; message: string }> {
    const response = await apiRequest<{ restoredUserId: string; message: string }>(
      `/admin/users/${params.userId}/restore`,
      {
        method: 'POST',
        body: { internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listMessages(params: {
    status?: string;
    search?: string;
    userId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminScheduledMessageItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminScheduledMessageItem>>(
      `/admin/messages${qs}`,
    );
    return response.data;
  },

  async listArchivedMessages(params: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminArchivedMessageItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminArchivedMessageItem>>(
      `/admin/messages/archived${qs}`,
    );
    return response.data;
  },

  async archiveMessage(params: {
    messageId: string;
    reason?: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ archivedMessageId: string; message: string }> {
    const response = await apiRequest<{ archivedMessageId: string; message: string }>(
      `/admin/messages/${params.messageId}/archive`,
      {
        method: 'POST',
        body: { reason: params.reason, internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async bulkArchiveMessages(params: {
    status?: string;
    userId?: string;
    olderThanDays?: number;
    reason?: string;
    csrfToken?: string;
  }): Promise<AdminArchivedCountResponse> {
    const response = await apiRequest<AdminArchivedCountResponse>(`/admin/messages/archive-bulk`, {
      method: 'POST',
      body: {
        status: params.status ?? 'SENT',
        userId: params.userId,
        olderThanDays: params.olderThanDays,
        reason: params.reason,
      },
      csrfToken: params.csrfToken,
    });
    return response.data;
  },

  async restoreMessage(params: {
    messageId: string;
    internalNote?: string;
    csrfToken?: string;
  }): Promise<{ restoredMessageId: string; message: string }> {
    const response = await apiRequest<{ restoredMessageId: string; message: string }>(
      `/admin/messages/${params.messageId}/restore`,
      {
        method: 'POST',
        body: { internalNote: params.internalNote },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listArchivedContacts(params: {
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedAdminResponse<AdminArchivedContactItem>> {
    const qs = buildQuery(params);
    const response = await apiRequest<PaginatedAdminResponse<AdminArchivedContactItem>>(
      `/admin/contacts/archived${qs}`,
    );
    return response.data;
  },

  async archiveContact(params: {
    contactId: string;
    reason?: string;
    csrfToken?: string;
  }): Promise<{ contact: AdminArchivedContactItem; message: string }> {
    const response = await apiRequest<{ contact: AdminArchivedContactItem; message: string }>(
      `/admin/contacts/${params.contactId}/archive`,
      {
        method: 'POST',
        body: { reason: params.reason },
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async restoreContact(params: {
    contactId: string;
    csrfToken?: string;
  }): Promise<{ contact: AdminArchivedContactItem; message: string }> {
    const response = await apiRequest<{ contact: AdminArchivedContactItem; message: string }>(
      `/admin/contacts/${params.contactId}/restore`,
      {
        method: 'POST',
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async listNotifications(params: {
    status?: 'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    category?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<AdminNotificationsResponse> {
    const qs = buildQuery(params);
    const response = await apiRequest<AdminNotificationsResponse>(`/admin/notifications${qs}`);
    return response.data;
  },
};
