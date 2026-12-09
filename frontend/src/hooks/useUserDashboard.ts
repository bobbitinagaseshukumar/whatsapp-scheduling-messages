import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { firebaseClient } from '../integrations/firebaseClient';
import { userDashboardService } from '../services/userDashboardService';
import type {
  ChangeEmailPayload,
  ChangePasswordPayload,
  RequestChangeEmailOtpPayload,
  RequestChangePasswordOtpPayload,
  RequestProfileChangeOtpPayload,
  UpdateNotificationPreferencesPayload,
  UpdateProfilePayload,
  UserActivityCategory,
  VerifyProfileChangePayload,
} from '../types/userDashboard';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

export function useUserOverview() {
  return useQuery({
    queryKey: ['userDashboard', 'overview'],
    queryFn: () => userDashboardService.getOverview(),
  });
}

export function useUserActivity(params: {
  page: number;
  pageSize: number;
  category: 'ALL' | UserActivityCategory;
}) {
  return useQuery({
    queryKey: ['userDashboard', 'activity', params],
    queryFn: () => userDashboardService.getActivity(params),
    placeholderData: keepPreviousData,
  });
}

export function useUserProfile() {
  return useQuery({
    queryKey: ['userAccount', 'profile'],
    queryFn: () => userDashboardService.getProfile(),
  });
}

export function useUserSessions() {
  return useQuery({
    queryKey: ['userAccount', 'sessions'],
    queryFn: () => userDashboardService.listSessions(),
  });
}

export function useUserNotificationPreferences() {
  return useQuery({
    queryKey: ['userAccount', 'notificationPreferences'],
    queryFn: () => userDashboardService.getNotificationPreferences(),
  });
}

export function useUpdateUserProfile() {
  const { csrfToken, refreshSession } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateProfilePayload) =>
      userDashboardService.updateProfile(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'profile'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
        refreshSession(),
      ]);
      showToast({
        title: 'Profile updated',
        description: 'Your account profile details have been saved.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not update profile',
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Please review your inputs and try again.',
        tone: 'error',
      });
    },
  });
}

export function useRequestProfileChangeOtp() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (payload: RequestProfileChangeOtpPayload) =>
      userDashboardService.requestProfileChangeOtp(payload, csrfToken ?? ''),
    onSuccess: (result) => {
      showToast({
        title: 'Verification code sent',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not send verification OTP',
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Please verify your profile inputs and try again.',
        tone: 'error',
      });
    },
  });
}

export function useVerifyProfileChangeOtp() {
  const { csrfToken, refreshSession } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: VerifyProfileChangePayload) =>
      userDashboardService.verifyProfileChangeOtp(payload, csrfToken ?? ''),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'profile'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
        refreshSession(),
      ]);
      showToast({
        title: 'Profile verified & updated',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Profile verification failed',
        description:
          error instanceof ApiClientError ? error.message : 'Invalid or expired verification code.',
        tone: 'error',
      });
    },
  });
}

export function useInAppNotifications(params?: { page?: number; pageSize?: number }) {
  return useQuery({
    queryKey: ['userDashboard', 'notifications', params?.page ?? 1, params?.pageSize ?? 20],
    queryFn: () => userDashboardService.listNotifications(params),
    placeholderData: keepPreviousData,
  });
}

export function useMarkInAppNotificationsRead() {
  const { csrfToken } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: { notificationId?: string; markAll?: boolean }) =>
      userDashboardService.markNotificationsRead(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['userDashboard', 'notifications'] });
    },
  });
}

export function useRequestChangePasswordOtp() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (payload: RequestChangePasswordOtpPayload) => {
      let reauthHeaders: Record<string, string> | undefined;
      if (firebaseClient.isConfigured() && payload.currentPassword.trim().length > 0) {
        const freshToken = await firebaseClient.reauthenticateWithPassword(payload.currentPassword);
        if (freshToken) {
          reauthHeaders = { Authorization: `Bearer ${freshToken}` };
        }
      }

      return reauthHeaders
        ? userDashboardService.requestChangePasswordOtp(payload, csrfToken ?? '', reauthHeaders)
        : userDashboardService.requestChangePasswordOtp(payload, csrfToken ?? '');
    },
    onSuccess: (result) => {
      showToast({
        title: 'Verification code sent',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not send verification OTP',
        description:
          error instanceof ApiClientError
            ? error.message
            : error instanceof Error && error.message
              ? error.message
              : 'Verify your current password and try again.',
        tone: 'error',
      });
    },
  });
}

export function useChangeUserPassword() {
  const { csrfToken, user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: ChangePasswordPayload) => {
      let reauthHeaders: Record<string, string> | undefined;
      if (firebaseClient.isConfigured() && payload.currentPassword.trim().length > 0) {
        const freshToken = await firebaseClient.reauthenticateWithPassword(payload.currentPassword);
        if (freshToken) {
          reauthHeaders = { Authorization: `Bearer ${freshToken}` };
        }
      }

      return reauthHeaders
        ? userDashboardService.changePassword(payload, csrfToken ?? '', reauthHeaders)
        : userDashboardService.changePassword(payload, csrfToken ?? '');
    },
    onSuccess: async (result, payload) => {
      if (firebaseClient.isConfigured() && user?.email) {
        await firebaseClient.refreshSessionAfterPasswordChange({
          email: user.email,
          newPassword: payload.newPassword,
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'profile'] }),
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Password changed',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Password change failed',
        description:
          error instanceof ApiClientError
            ? error.message
            : error instanceof Error && error.message
              ? error.message
              : 'Unable to update your password.',
        tone: 'error',
      });
    },
  });
}

async function buildFirebaseReauthHeaders(
  currentPassword: string,
): Promise<Record<string, string> | undefined> {
  if (!firebaseClient.isConfigured() || currentPassword.trim().length === 0) {
    return undefined;
  }
  const freshToken = await firebaseClient.reauthenticateWithPassword(currentPassword);
  return freshToken ? { Authorization: `Bearer ${freshToken}` } : undefined;
}

export function useRequestChangeEmailOtp() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (payload: RequestChangeEmailOtpPayload) => {
      const reauthHeaders = await buildFirebaseReauthHeaders(payload.currentPassword);
      return reauthHeaders
        ? userDashboardService.requestChangeEmailOtp(payload, csrfToken ?? '', reauthHeaders)
        : userDashboardService.requestChangeEmailOtp(payload, csrfToken ?? '');
    },
    onSuccess: (result) => {
      showToast({
        title: 'Verification code sent',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not send email verification OTP',
        description:
          error instanceof ApiClientError
            ? error.message
            : error instanceof Error && error.message
              ? error.message
              : 'Verify your password and new email address, then try again.',
        tone: 'error',
      });
    },
  });
}

export function useChangeUserEmail() {
  const { csrfToken, refreshSession } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: ChangeEmailPayload) => {
      const reauthHeaders = await buildFirebaseReauthHeaders(payload.currentPassword);
      return reauthHeaders
        ? userDashboardService.changeEmail(payload, csrfToken ?? '', reauthHeaders)
        : userDashboardService.changeEmail(payload, csrfToken ?? '');
    },
    onSuccess: async (result, payload) => {
      if (firebaseClient.isConfigured()) {
        await firebaseClient.refreshSessionAfterEmailChange({
          email: result.email,
          password: payload.currentPassword,
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['admin'] }),
        refreshSession(),
      ]);
      showToast({
        title: 'Email address updated',
        description: result.message,
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Email change failed',
        description:
          error instanceof ApiClientError
            ? error.message
            : error instanceof Error && error.message
              ? error.message
              : 'Unable to update your email address.',
        tone: 'error',
      });
    },
  });
}

export function useRevokeUserSession() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (sessionId: string) =>
      userDashboardService.revokeSession(sessionId, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'sessions'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Session revoked',
        description: 'The selected session has been signed out.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Failed to revoke session',
        description:
          error instanceof ApiClientError ? error.message : 'Could not revoke this session.',
        tone: 'error',
      });
    },
  });
}

export function useUpdateNotificationPreferences() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateNotificationPreferencesPayload) =>
      userDashboardService.updateNotificationPreferences(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['userAccount', 'notificationPreferences'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Notification preferences saved',
        description: 'Your email notification settings have been updated.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Update failed',
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Unable to save notification preferences.',
        tone: 'error',
      });
    },
  });
}
