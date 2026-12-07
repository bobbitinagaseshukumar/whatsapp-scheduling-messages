import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { firebaseClient } from '../integrations/firebaseClient';
import { userDashboardService } from '../services/userDashboardService';
import type {
  ChangePasswordPayload,
  RequestChangePasswordOtpPayload,
  UpdateNotificationPreferencesPayload,
  UpdateProfilePayload,
  UserActivityCategory,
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

export function useRequestChangePasswordOtp() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: async (payload: RequestChangePasswordOtpPayload) => {
      let reauthHeaders: Record<string, string> | undefined;
      if (firebaseClient.isConfigured()) {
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
      if (firebaseClient.isConfigured()) {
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
