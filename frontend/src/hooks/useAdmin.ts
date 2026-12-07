import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { adminService } from '../services/adminService';
import type { AdminActionResponse } from '../types/admin';
import type { AccountStatus } from '../types/common';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

export function useAdminDashboardStats() {
  return useQuery({
    queryKey: ['admin', 'stats'],
    queryFn: () => adminService.getDashboardStats(),
  });
}

export function useAdminRecentActivity() {
  return useQuery({
    queryKey: ['admin', 'recent-activity'],
    queryFn: () => adminService.getRecentActivity(),
  });
}

export function useAdminApprovals(params: {
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
  search?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'approvals', params],
    queryFn: () => adminService.listApprovals(params),
  });
}

export function useAdminUsers(params: {
  status: 'ALL' | AccountStatus;
  search?: string;
  sortBy: 'newest' | 'oldest' | 'name' | 'lastLogin' | 'status';
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: () => adminService.listUsers(params),
  });
}

export function useAdminUserDetails(userId: string) {
  return useQuery({
    queryKey: ['admin', 'user-details', userId],
    queryFn: () => adminService.getUserDetails(userId),
    enabled: Boolean(userId),
  });
}

export function useAdminAuditLogs(params: {
  action?: string;
  search?: string;
  targetUserId?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'audit-logs', params],
    queryFn: () => adminService.listAuditLogs(params),
  });
}

function useNotifyAdminAction() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const onSuccess = async (result: AdminActionResponse) => {
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
    const emailNote = result.emailNotification.sent
      ? 'Notification email sent via Brevo.'
      : `Status saved, but email notification was not sent (${result.emailNotification.status}).`;
    showToast({
      title: result.message,
      description: emailNote,
      tone: result.emailNotification.sent ? 'success' : 'warning',
    });
  };

  const onError = (error: unknown) => {
    const message =
      error instanceof ApiClientError ? error.message : 'Unable to complete administrator action.';
    showToast({
      title: 'Action failed',
      description: message,
      tone: 'error',
    });
  };

  return { onSuccess, onError };
}

export function useApproveRegistrationMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminAction();

  return useMutation({
    mutationFn: (vars: { approvalId: string; internalNote?: string }) =>
      adminService.approveRequest({
        approvalId: vars.approvalId,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useRejectRegistrationMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminAction();

  return useMutation({
    mutationFn: (vars: { approvalId: string; reason: string; internalNote?: string }) =>
      adminService.rejectRequest({
        approvalId: vars.approvalId,
        reason: vars.reason,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useSuspendUserMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminAction();

  return useMutation({
    mutationFn: (vars: { userId: string; reason: string; internalNote?: string }) =>
      adminService.suspendUser({
        userId: vars.userId,
        reason: vars.reason,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useReactivateUserMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminAction();

  return useMutation({
    mutationFn: (vars: { userId: string; internalNote?: string }) =>
      adminService.reactivateUser({
        userId: vars.userId,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

function useNotifyAdminStorageMutation() {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const onSuccess = async (result: { message: string }) => {
    await queryClient.invalidateQueries({ queryKey: ['admin'] });
    showToast({
      title: result.message,
      tone: 'success',
    });
  };

  const onError = (error: unknown) => {
    const message =
      error instanceof ApiClientError ? error.message : 'Unable to complete database cleanup.';
    showToast({
      title: 'Action failed',
      description: message,
      tone: 'error',
    });
  };

  return { onSuccess, onError };
}

export function useAuditLoggingSetting() {
  return useQuery({
    queryKey: ['admin', 'audit-logging-setting'],
    queryFn: () => adminService.getAuditLoggingSetting(),
  });
}

export function useSetAuditLoggingMutation() {
  const { csrfToken } = useAuth();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: (enabled: boolean) =>
      adminService.setAuditLoggingEnabled({
        enabled,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess: async (setting) => {
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      showToast({
        title: setting.enabled ? 'Audit logging resumed' : 'Audit logging blocked',
        description: setting.enabled
          ? 'Security and activity events are being recorded again.'
          : 'Routine audit log writes are now skipped to conserve database storage.',
        tone: setting.enabled ? 'success' : 'warning',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Failed updating audit setting',
        description: error instanceof ApiClientError ? error.message : 'Unable to update setting.',
        tone: 'error',
      });
    },
  });
}

export function useDeleteAuditLogMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (logId: string) =>
      adminService.deleteAuditLog({
        logId,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function usePurgeAuditLogsMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { action?: string; olderThanDays?: number }) =>
      adminService.purgeAuditLogs({
        ...vars,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useDeleteApprovalMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (approvalId: string) =>
      adminService.deleteApproval({
        approvalId,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function usePurgeApprovalsMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL') =>
      adminService.purgeApprovals({
        status,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useDeleteUserMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (userId: string) =>
      adminService.deleteUser({
        userId,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useAdminMessages(params: {
  status?: string;
  search?: string;
  userId?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'messages', params],
    queryFn: () => adminService.listMessages(params),
  });
}

export function useDeleteAdminMessageMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (messageId: string) =>
      adminService.deleteMessage({
        messageId,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function usePurgeAdminMessagesMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { status?: string; userId?: string; olderThanDays?: number }) =>
      adminService.purgeMessages({
        ...vars,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}
