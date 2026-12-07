import { env } from '../../config/env';
import { logger } from '../../utils/logger';

export type BrevoEmailCategory =
  | 'EMAIL_VERIFICATION_OTP'
  | 'EMAIL_VERIFIED_CONFIRMATION'
  | 'ACCOUNT_PENDING_APPROVAL'
  | 'PASSWORD_RESET_OTP'
  | 'PASSWORD_CHANGE_OTP'
  | 'PASSWORD_CHANGED_NOTICE'
  | 'ACCOUNT_APPROVED'
  | 'ACCOUNT_REJECTED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_REACTIVATED'
  | 'SCHEDULE_CONFIRMATION'
  | 'MESSAGE_FAILURE_ALERT'
  | 'SECURITY_ALERT';

export interface TransactionalEmailRequest {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
  textContent: string;
  category: BrevoEmailCategory;
}

export interface TransactionalEmailDeliveryResult {
  status: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  messageId?: string;
  errorMessage?: string;
}

export interface BrevoEmailSender {
  sendEmail(request: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult>;
}

export interface BrevoConfigStatus {
  configured: boolean;
  senderEmailConfigured: boolean;
  senderName: string;
}

export function getBrevoConfigStatus(): BrevoConfigStatus {
  return {
    configured: Boolean(env.BREVO_API_KEY && env.BREVO_SENDER_EMAIL),
    senderEmailConfigured: Boolean(env.BREVO_SENDER_EMAIL),
    senderName: env.BREVO_SENDER_NAME,
  };
}

export class BrevoHttpEmailSender implements BrevoEmailSender {
  private readonly apiEndpoint = 'https://api.brevo.com/v3/smtp/email';

  async sendEmail(request: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult> {
    if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL) {
      logger.warn('Brevo transactional email skipped because integration is not configured', {
        category: request.category,
      });
      return {
        status: 'NOT_CONFIGURED',
        errorMessage: 'Brevo email service is not configured.',
      };
    }

    try {
      const response = await fetch(this.apiEndpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'api-key': env.BREVO_API_KEY,
        },
        body: JSON.stringify({
          sender: {
            name: env.BREVO_SENDER_NAME,
            email: env.BREVO_SENDER_EMAIL,
          },
          to: [
            {
              email: request.toEmail,
              ...(request.toName ? { name: request.toName } : {}),
            },
          ],
          subject: request.subject,
          htmlContent: request.htmlContent,
          textContent: request.textContent,
          tags: [request.category],
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        logger.error('Brevo API rejected transactional email request', {
          category: request.category,
          statusCode: response.status,
        });
        return {
          status: 'FAILED',
          errorMessage: `Brevo API error (${response.status})${errorText ? `: ${errorText.slice(0, 200)}` : ''}`,
        };
      }

      const data = (await response.json()) as { messageId?: string };
      if (!data.messageId) {
        return {
          status: 'FAILED',
          errorMessage: 'Brevo API response did not include a confirmation messageId.',
        };
      }

      logger.info('Brevo transactional email accepted', {
        category: request.category,
        messageId: data.messageId,
      });
      return {
        status: 'SENT',
        messageId: data.messageId,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Brevo transport failure';
      logger.error('Brevo transactional email request failed', {
        category: request.category,
        error: message,
      });
      return {
        status: 'FAILED',
        errorMessage: message,
      };
    }
  }
}

export const defaultBrevoSender: BrevoEmailSender = new BrevoHttpEmailSender();
