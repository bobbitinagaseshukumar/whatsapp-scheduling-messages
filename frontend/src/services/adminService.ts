import { apiRequest } from '../api/client';
import type {
  AdminActionResponse,
  AdminApprovalItem,
  AdminAuditLogItem,
  AdminDashboardStats,
  AdminDeleteCountResponse,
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

  async deleteAuditLog(params: {
    logId: string;
    csrfToken?: string;
  }): Promise<{ deletedLogId: string; message: string }> {
    const response = await apiRequest<{ deletedLogId: string; message: string }>(
      `/admin/audit-logs/${params.logId}`,
      {
        method: 'DELETE',
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async purgeAuditLogs(params: {
    action?: string;
    olderThanDays?: number;
    csrfToken?: string;
  }): Promise<AdminDeleteCountResponse> {
    const qs = buildQuery({ action: params.action, olderThanDays: params.olderThanDays });
    const response = await apiRequest<AdminDeleteCountResponse>(`/admin/audit-logs${qs}`, {
      method: 'DELETE',
      csrfToken: params.csrfToken,
    });
    return response.data;
  },

  async deleteApproval(params: {
    approvalId: string;
    csrfToken?: string;
  }): Promise<{ deletedApprovalId: string; message: string }> {
    const response = await apiRequest<{ deletedApprovalId: string; message: string }>(
      `/admin/approvals/${params.approvalId}`,
      {
        method: 'DELETE',
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async purgeApprovals(params: {
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
    csrfToken?: string;
  }): Promise<AdminDeleteCountResponse> {
    const qs = buildQuery({ status: params.status });
    const response = await apiRequest<AdminDeleteCountResponse>(`/admin/approvals${qs}`, {
      method: 'DELETE',
      csrfToken: params.csrfToken,
    });
    return response.data;
  },

  async deleteUser(params: {
    userId: string;
    csrfToken?: string;
  }): Promise<{ deletedUserId: string; message: string }> {
    const response = await apiRequest<{ deletedUserId: string; message: string }>(
      `/admin/users/${params.userId}`,
      {
        method: 'DELETE',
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

  async deleteMessage(params: {
    messageId: string;
    csrfToken?: string;
  }): Promise<{ deletedMessageId: string; message: string }> {
    const response = await apiRequest<{ deletedMessageId: string; message: string }>(
      `/admin/messages/${params.messageId}`,
      {
        method: 'DELETE',
        csrfToken: params.csrfToken,
      },
    );
    return response.data;
  },

  async purgeMessages(params: {
    status?: string;
    userId?: string;
    olderThanDays?: number;
    csrfToken?: string;
  }): Promise<AdminDeleteCountResponse> {
    const qs = buildQuery({
      status: params.status,
      userId: params.userId,
      olderThanDays: params.olderThanDays,
    });
    const response = await apiRequest<AdminDeleteCountResponse>(`/admin/messages${qs}`, {
      method: 'DELETE',
      csrfToken: params.csrfToken,
    });
    return response.data;
  },
};
