import { apiRequest } from '../api/client';
import type {
  AdminActionResponse,
  AdminApprovalItem,
  AdminAuditLogItem,
  AdminDashboardStats,
  AdminUserDetails,
  AdminUserListItem,
  PaginatedAdminResponse,
} from '../types/admin';
import type { LoginPayload, LoginResponse } from '../types/auth';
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
};
