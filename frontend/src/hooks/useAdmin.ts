import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
    placeholderData: keepPreviousData,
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
    placeholderData: keepPreviousData,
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
    placeholderData: keepPreviousData,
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

export function useArchivedApprovals(params: { search?: string; page: number; pageSize: number }) {
  return useQuery({
    queryKey: ['admin', 'approvals', 'archived', params],
    queryFn: () => adminService.listArchivedApprovals(params),
    placeholderData: keepPreviousData,
  });
}

export function useArchiveApprovalMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { approvalId: string; reason?: string; internalNote?: string }) =>
      adminService.archiveApproval({
        approvalId: vars.approvalId,
        reason: vars.reason,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useBulkArchiveApprovalsMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: {
      status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVIEWED' | 'ALL';
      reason?: string;
    }) =>
      adminService.bulkArchiveApprovals({
        status: vars.status,
        reason: vars.reason,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useRestoreApprovalMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { approvalId: string; internalNote?: string }) =>
      adminService.restoreApproval({
        approvalId: vars.approvalId,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useArchivedUsers(params: { search?: string; page: number; pageSize: number }) {
  return useQuery({
    queryKey: ['admin', 'users', 'archived', params],
    queryFn: () => adminService.listArchivedUsers(params),
    placeholderData: keepPreviousData,
  });
}

export function useArchiveUserMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { userId: string; reason?: string; internalNote?: string }) =>
      adminService.archiveUser({
        userId: vars.userId,
        reason: vars.reason,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useRestoreUserMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { userId: string; internalNote?: string }) =>
      adminService.restoreUser({
        userId: vars.userId,
        internalNote: vars.internalNote,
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
    placeholderData: keepPreviousData,
  });
}

export function useArchivedAdminMessages(params: {
  search?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'messages', 'archived', params],
    queryFn: () => adminService.listArchivedMessages(params),
    placeholderData: keepPreviousData,
  });
}

export function useArchiveAdminMessageMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { messageId: string; reason?: string; internalNote?: string }) =>
      adminService.archiveMessage({
        messageId: vars.messageId,
        reason: vars.reason,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useBulkArchiveAdminMessagesMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: {
      status?: string;
      userId?: string;
      olderThanDays?: number;
      reason?: string;
    }) =>
      adminService.bulkArchiveMessages({
        ...vars,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useRestoreAdminMessageMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { messageId: string; internalNote?: string }) =>
      adminService.restoreMessage({
        messageId: vars.messageId,
        internalNote: vars.internalNote,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useArchivedAdminContacts(params: {
  search?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'contacts', 'archived', params],
    queryFn: () => adminService.listArchivedContacts(params),
    placeholderData: keepPreviousData,
  });
}

export function useArchiveAdminContactMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (vars: { contactId: string; reason?: string }) =>
      adminService.archiveContact({
        contactId: vars.contactId,
        reason: vars.reason,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useRestoreAdminContactMutation() {
  const { csrfToken } = useAuth();
  const { onSuccess, onError } = useNotifyAdminStorageMutation();

  return useMutation({
    mutationFn: (contactId: string) =>
      adminService.restoreContact({
        contactId,
        csrfToken: csrfToken ?? undefined,
      }),
    onSuccess,
    onError,
  });
}

export function useAdminNotifications(params: {
  status?: 'ALL' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  category?: string;
  search?: string;
  page: number;
  pageSize: number;
}) {
  return useQuery({
    queryKey: ['admin', 'notifications', params],
    queryFn: () => adminService.listNotifications(params),
    placeholderData: keepPreviousData,
  });
}
