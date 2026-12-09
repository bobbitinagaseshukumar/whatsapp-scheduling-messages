import { apiRequest } from '../api/client';
import type {
  ChangeEmailPayload,
  ChangeEmailResponse,
  ChangePasswordPayload,
  ChangePasswordResponse,
  NotificationPreferencesResponse,
  PaginatedInAppNotifications,
  PaginatedUserActivity,
  RequestChangeEmailOtpPayload,
  RequestChangeEmailOtpResponse,
  RequestChangePasswordOtpPayload,
  RequestChangePasswordOtpResponse,
  RequestProfileChangeOtpPayload,
  RequestProfileChangeOtpResponse,
  UpdateNotificationPreferencesPayload,
  UpdateProfilePayload,
  UserActivityCategory,
  UserDashboardOverview,
  UserProfileResponse,
  UserSessionItem,
  VerifyProfileChangePayload,
  VerifyProfileChangeResponse,
} from '../types/userDashboard';

export const userDashboardService = {
  async getOverview(): Promise<UserDashboardOverview> {
    const response = await apiRequest<UserDashboardOverview>('/dashboard/overview');
    return response.data;
  },

  async getActivity(params: {
    page: number;
    pageSize: number;
    category: 'ALL' | UserActivityCategory;
  }): Promise<PaginatedUserActivity> {
    const query = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
      category: params.category,
    });
    const response = await apiRequest<PaginatedUserActivity>(
      `/dashboard/activity?${query.toString()}`,
    );
    return response.data;
  },

  async getProfile(): Promise<UserProfileResponse> {
    const response = await apiRequest<UserProfileResponse>('/account/profile');
    return response.data;
  },

  async updateProfile(
    payload: UpdateProfilePayload,
    csrfToken: string,
  ): Promise<UserProfileResponse> {
    const response = await apiRequest<UserProfileResponse>('/account/profile', {
      method: 'PATCH',
      body: payload,
      csrfToken,
    });
    return response.data;
  },

  async requestProfileChangeOtp(
    payload: RequestProfileChangeOtpPayload,
    csrfToken: string,
  ): Promise<RequestProfileChangeOtpResponse> {
    const response = await apiRequest<RequestProfileChangeOtpResponse>(
      '/account/change-profile/request-otp',
      {
        method: 'POST',
        body: payload,
        csrfToken,
      },
    );
    return response.data;
  },

  async verifyProfileChangeOtp(
    payload: VerifyProfileChangePayload,
    csrfToken: string,
  ): Promise<VerifyProfileChangeResponse> {
    const response = await apiRequest<VerifyProfileChangeResponse>('/account/change-profile', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return response.data;
  },

  async requestChangePasswordOtp(
    payload: RequestChangePasswordOtpPayload,
    csrfToken: string,
    headers?: Record<string, string>,
  ): Promise<RequestChangePasswordOtpResponse> {
    const response = await apiRequest<RequestChangePasswordOtpResponse>(
      '/account/change-password/request-otp',
      {
        method: 'POST',
        body: payload,
        csrfToken,
        headers,
      },
    );
    return response.data;
  },

  async changePassword(
    payload: ChangePasswordPayload,
    csrfToken: string,
    headers?: Record<string, string>,
  ): Promise<ChangePasswordResponse> {
    const response = await apiRequest<ChangePasswordResponse>('/account/change-password', {
      method: 'POST',
      body: payload,
      csrfToken,
      headers,
    });
    return response.data;
  },

  async requestChangeEmailOtp(
    payload: RequestChangeEmailOtpPayload,
    csrfToken: string,
    headers?: Record<string, string>,
  ): Promise<RequestChangeEmailOtpResponse> {
    const response = await apiRequest<RequestChangeEmailOtpResponse>(
      '/account/change-email/request-otp',
      {
        method: 'POST',
        body: payload,
        csrfToken,
        headers,
      },
    );
    return response.data;
  },

  async changeEmail(
    payload: ChangeEmailPayload,
    csrfToken: string,
    headers?: Record<string, string>,
  ): Promise<ChangeEmailResponse> {
    const response = await apiRequest<ChangeEmailResponse>('/account/change-email', {
      method: 'POST',
      body: payload,
      csrfToken,
      headers,
    });
    return response.data;
  },

  async listSessions(): Promise<{ sessions: UserSessionItem[] }> {
    const response = await apiRequest<{ sessions: UserSessionItem[] }>('/account/sessions');
    return response.data;
  },

  async revokeSession(
    sessionId: string,
    csrfToken: string,
  ): Promise<{ revoked: true; sessionId: string }> {
    const response = await apiRequest<{ revoked: true; sessionId: string }>(
      `/account/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        csrfToken,
      },
    );
    return response.data;
  },

  async getNotificationPreferences(): Promise<NotificationPreferencesResponse> {
    const response = await apiRequest<NotificationPreferencesResponse>(
      '/account/notification-preferences',
    );
    return response.data;
  },

  async updateNotificationPreferences(
    payload: UpdateNotificationPreferencesPayload,
    csrfToken: string,
  ): Promise<NotificationPreferencesResponse> {
    const response = await apiRequest<NotificationPreferencesResponse>(
      '/account/notification-preferences',
      {
        method: 'PATCH',
        body: payload,
        csrfToken,
      },
    );
    return response.data;
  },

  async listNotifications(params?: {
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedInAppNotifications> {
    const query = new URLSearchParams({
      page: String(params?.page ?? 1),
      pageSize: String(params?.pageSize ?? 20),
    });
    const response = await apiRequest<PaginatedInAppNotifications>(
      `/dashboard/notifications?${query.toString()}`,
    );
    return response.data;
  },

  async markNotificationsRead(
    payload: { notificationId?: string; markAll?: boolean },
    csrfToken: string,
  ): Promise<{ updatedCount: number }> {
    const response = await apiRequest<{ updatedCount: number }>('/dashboard/notifications/read', {
      method: 'POST',
      body: payload,
      csrfToken,
    });
    return response.data;
  },
};
