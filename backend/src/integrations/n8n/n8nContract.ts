import { env } from '../../config/env';

export type DispatchJobStatus =
  | 'SCHEDULED'
  | 'CLAIMED'
  | 'PROCESSING'
  | 'SUBMITTED'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'CANCELLED';

export interface N8nDueJobPayload {
  jobId: string;
  scheduledMessageId: string;
  userId: string;
  whatsappConnectionId: string;
  recipientPhoneE164: string;
  idempotencyKey: string;
  scheduledForUtc: string;
}

export interface N8nConfigStatus {
  configured: boolean;
  webhookBaseUrlConfigured: boolean;
  hmacSecretConfigured: boolean;
}

export function getN8nConfigStatus(): N8nConfigStatus {
  return {
    configured: Boolean(
      env.N8N_WEBHOOK_BASE_URL && env.N8N_WEBHOOK_SECRET && env.N8N_DISPATCH_API_KEY,
    ),
    webhookBaseUrlConfigured: Boolean(env.N8N_WEBHOOK_BASE_URL),
    hmacSecretConfigured: Boolean(env.N8N_WEBHOOK_SECRET),
  };
}
