import { apiRequest } from '../api/client';
import type {
  CompleteWhatsAppConnectionPayload,
  InitiateWhatsAppConnectionResponse,
  SafeWhatsAppConnection,
  WhatsAppConnectionStateResponse,
} from '../types/whatsapp';

export const whatsappService = {
  async getConnectionState(): Promise<WhatsAppConnectionStateResponse> {
    const response = await apiRequest<WhatsAppConnectionStateResponse>('/whatsapp/connection');
    return response.data;
  },

  async initiateConnection(csrfToken: string): Promise<InitiateWhatsAppConnectionResponse> {
    const response = await apiRequest<InitiateWhatsAppConnectionResponse>(
      '/whatsapp/connections/initiate',
      {
        method: 'POST',
        csrfToken,
      },
    );
    return response.data;
  },

  async completeConnection(
    payload: CompleteWhatsAppConnectionPayload,
    csrfToken: string,
  ): Promise<{ connection: SafeWhatsAppConnection }> {
    const response = await apiRequest<{ connection: SafeWhatsAppConnection }>(
      '/whatsapp/connections/complete',
      {
        method: 'POST',
        body: payload,
        csrfToken,
      },
    );
    return response.data;
  },

  async refreshConnectionStatus(
    connectionId: string,
    csrfToken: string,
  ): Promise<{ connection: SafeWhatsAppConnection }> {
    const response = await apiRequest<{ connection: SafeWhatsAppConnection }>(
      `/whatsapp/connections/${encodeURIComponent(connectionId)}/refresh`,
      {
        method: 'POST',
        csrfToken,
      },
    );
    return response.data;
  },

  async disconnectConnection(
    connectionId: string,
    csrfToken: string,
  ): Promise<{ disconnected: true; connection: SafeWhatsAppConnection }> {
    const response = await apiRequest<{ disconnected: true; connection: SafeWhatsAppConnection }>(
      `/whatsapp/connections/${encodeURIComponent(connectionId)}`,
      {
        method: 'DELETE',
        csrfToken,
      },
    );
    return response.data;
  },
};
