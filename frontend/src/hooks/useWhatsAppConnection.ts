import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/client';
import { whatsappService } from '../services/whatsappService';
import type { CompleteWhatsAppConnectionPayload } from '../types/whatsapp';
import { useAuth } from './useAuth';
import { useToast } from './useToast';

export function useWhatsAppConnectionState() {
  return useQuery({
    queryKey: ['whatsapp', 'connectionState'],
    queryFn: () => whatsappService.getConnectionState(),
  });
}

export function useInitiateWhatsAppConnection() {
  const { csrfToken } = useAuth();
  return useMutation({
    mutationFn: () => whatsappService.initiateConnection(csrfToken ?? ''),
  });
}

export function useCompleteWhatsAppConnection() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: CompleteWhatsAppConnectionPayload) =>
      whatsappService.completeConnection(payload, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['whatsapp'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'WhatsApp Business Connected',
        description: 'Your WhatsApp Business account has been verified and saved securely.',
        tone: 'success',
      });
    },
  });
}

export function useRefreshWhatsAppConnection() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (connectionId: string) =>
      whatsappService.refreshConnectionStatus(connectionId, csrfToken ?? ''),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['whatsapp'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'Connection status refreshed',
        description: `Verified status: ${result.connection.connectionStatus}.`,
        tone: result.connection.connectionStatus === 'CONNECTED' ? 'success' : 'warning',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Could not refresh status',
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Unable to verify Meta connection status.',
        tone: 'error',
      });
    },
  });
}

export function useDisconnectWhatsAppConnection() {
  const { csrfToken } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (connectionId: string) =>
      whatsappService.disconnectConnection(connectionId, csrfToken ?? ''),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['whatsapp'] }),
        queryClient.invalidateQueries({ queryKey: ['userDashboard'] }),
      ]);
      showToast({
        title: 'WhatsApp Business disconnected',
        description: 'Your WhatsApp Business connection and stored tokens have been removed.',
        tone: 'success',
      });
    },
    onError: (error) => {
      showToast({
        title: 'Disconnect failed',
        description:
          error instanceof ApiClientError
            ? error.message
            : 'Could not disconnect WhatsApp account.',
        tone: 'error',
      });
    },
  });
}
