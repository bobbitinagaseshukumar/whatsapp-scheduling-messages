import { env, type EnvConfig } from '../../config/env';
import { logger } from '../../utils/logger';

export type BrevoEmailCategory =
  | 'EMAIL_VERIFICATION_OTP'
  | 'EMAIL_VERIFIED_CONFIRMATION'
  | 'ACCOUNT_PENDING_APPROVAL'
  | 'PASSWORD_RESET_OTP'
  | 'PASSWORD_CHANGE_OTP'
  | 'PASSWORD_CHANGED_NOTICE'
  | 'EMAIL_CHANGE_OTP'
  | 'EMAIL_CHANGED_NOTICE'
  | 'PROFILE_CHANGE_OTP'
  | 'PROFILE_CHANGED_NOTICE'
  | 'ADMIN_LOGIN_OTP'
  | 'NEW_APPROVAL_REQUEST_ALERT'
  | 'ACCOUNT_APPROVED'
  | 'ACCOUNT_REJECTED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_REACTIVATED'
  | 'SCHEDULE_CONFIRMATION'
  | 'MESSAGE_DELIVERED_ALERT'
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
  attemptCount?: number;
}

export interface BrevoEmailSender {
  sendEmail(request: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult>;
  warmSenderCache?(): Promise<void>;
}

export interface BrevoConfigStatus {
  configured: boolean;
  senderEmailConfigured: boolean;
  senderName: string;
}

export function getBrevoConfigStatus(): BrevoConfigStatus {
  return {
    configured: Boolean(env.BREVO_API_KEY),
    senderEmailConfigured: Boolean(env.BREVO_SENDER_EMAIL),
    senderName: env.BREVO_SENDER_NAME,
  };
}

interface BrevoSenderIdentity {
  email: string;
  name: string;
}

interface BrevoSendersApiResponse {
  senders?: Array<{
    name?: string;
    email?: string;
    active?: boolean;
  }>;
}

const SENDER_CACHE_TTL_MS = 60 * 60_000;
const BREVO_SEND_TIMEOUT_MS = 5_000;

export class BrevoHttpEmailSender implements BrevoEmailSender {
  private readonly apiEndpoint = 'https://api.brevo.com/v3/smtp/email';
  private readonly sendersEndpoint = 'https://api.brevo.com/v3/senders';
  private cachedSender: (BrevoSenderIdentity & { expiresAt: number }) | null = null;
  private senderDiscoveryInFlight: Promise<BrevoSenderIdentity | null> | null = null;

  constructor(
    private readonly config: Pick<
      EnvConfig,
      'BREVO_API_KEY' | 'BREVO_SENDER_EMAIL' | 'BREVO_SENDER_NAME'
    > = env,
  ) {}

  async warmSenderCache(): Promise<void> {
    await this.resolveSender().catch(() => undefined);
  }

  private async resolveSender(): Promise<BrevoSenderIdentity | null> {
    if (!this.config.BREVO_API_KEY) {
      return null;
    }

    if (this.config.BREVO_SENDER_EMAIL) {
      return {
        email: this.config.BREVO_SENDER_EMAIL,
        name: this.config.BREVO_SENDER_NAME,
      };
    }

    if (this.cachedSender && Date.now() < this.cachedSender.expiresAt) {
      return {
        email: this.cachedSender.email,
        name: this.cachedSender.name,
      };
    }

    if (this.senderDiscoveryInFlight) {
      return this.senderDiscoveryInFlight;
    }

    this.senderDiscoveryInFlight = (async () => {
      try {
        const response = await fetch(this.sendersEndpoint, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'api-key': this.config.BREVO_API_KEY!,
          },
          signal: AbortSignal.timeout(BREVO_SEND_TIMEOUT_MS),
        });

        if (!response.ok) {
          logger.warn('Failed to auto-discover verified Brevo sender identity', {
            statusCode: response.status,
          });
          return null;
        }

        const payload = (await response.json()) as BrevoSendersApiResponse;
        const activeSenders = (payload.senders ?? []).filter(
          (candidate): candidate is { email: string; name?: string; active: true } =>
            Boolean(candidate.active) &&
            typeof candidate.email === 'string' &&
            candidate.email.trim().length > 0,
        );

        if (activeSenders.length === 0) {
          logger.warn('No active verified senders found in Brevo account');
          return null;
        }

        const preferred =
          activeSenders.find((candidate) => /whatsapp/i.test(candidate.name ?? '')) ??
          activeSenders[0]!;

        const resolved: BrevoSenderIdentity = {
          email: preferred.email.trim(),
          name: this.config.BREVO_SENDER_NAME || preferred.name?.trim() || 'WhatsApp Scheduler',
        };

        this.cachedSender = {
          ...resolved,
          expiresAt: Date.now() + SENDER_CACHE_TTL_MS,
        };
        return resolved;
      } catch (error) {
        logger.warn('Brevo sender discovery request failed', {
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        return null;
      } finally {
        this.senderDiscoveryInFlight = null;
      }
    })();

    return this.senderDiscoveryInFlight;
  }

  async sendEmail(request: TransactionalEmailRequest): Promise<TransactionalEmailDeliveryResult> {
    if (!this.config.BREVO_API_KEY) {
      logger.warn('Brevo transactional email skipped because BREVO_API_KEY is not configured', {
        category: request.category,
      });
      return {
        status: 'NOT_CONFIGURED',
        errorMessage: 'Brevo email service is not configured.',
        attemptCount: 0,
      };
    }

    const sender = await this.resolveSender();
    if (!sender) {
      logger.warn('Brevo transactional email skipped because no verified sender is available', {
        category: request.category,
      });
      return {
        status: 'NOT_CONFIGURED',
        errorMessage:
          'Brevo sender email is not configured and no active verified sender was found on the Brevo account.',
        attemptCount: 0,
      };
    }

    const maxAttempts = 2;
    let lastError = 'Unknown Brevo transport failure';

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await fetch(this.apiEndpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'api-key': this.config.BREVO_API_KEY,
          },
          body: JSON.stringify({
            sender: {
              name: sender.name,
              email: sender.email,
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
          signal: AbortSignal.timeout(BREVO_SEND_TIMEOUT_MS),
        });

        if (!response.ok) {
          if (
            !this.config.BREVO_SENDER_EMAIL &&
            (response.status === 400 || response.status === 401)
          ) {
            this.cachedSender = null;
          }
          const errorText = await response.text().catch(() => '');
          lastError = `Brevo API error (${response.status})${errorText ? `: ${errorText.slice(0, 200)}` : ''}`;

          if ((response.status >= 500 || response.status === 429) && attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 150));
            continue;
          }

          logger.error('Brevo API rejected transactional email request', {
            category: request.category,
            statusCode: response.status,
            attempt,
          });
          return {
            status: 'FAILED',
            errorMessage: lastError,
            attemptCount: attempt,
          };
        }

        const data = (await response.json()) as { messageId?: string };
        if (!data.messageId) {
          return {
            status: 'FAILED',
            errorMessage: 'Brevo API response did not include a confirmation messageId.',
            attemptCount: attempt,
          };
        }

        logger.info('Brevo transactional email accepted', {
          category: request.category,
          messageId: data.messageId,
          attempt,
        });
        return {
          status: 'SENT',
          messageId: data.messageId,
          attemptCount: attempt,
        };
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Unknown Brevo transport failure';
        if (attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 150));
          continue;
        }
        logger.error('Brevo transactional email request failed', {
          category: request.category,
          error: lastError,
          attempt,
        });
      }
    }

    return {
      status: 'FAILED',
      errorMessage: lastError,
      attemptCount: maxAttempts,
    };
  }
}

export const defaultBrevoSender: BrevoEmailSender = new BrevoHttpEmailSender();
