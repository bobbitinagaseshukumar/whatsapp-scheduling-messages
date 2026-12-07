import crypto from 'node:crypto';
import { z } from 'zod';
import { env, type EnvConfig } from '../../config/env';
import { MetaDispatchError, sendWhatsAppCloudMessage } from '../../shared/messaging/metaDispatch';
import { AppError, IntegrationNotConfiguredError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import { defaultWhatsAppTokenCipher } from '../../utils/tokenCrypto';

/**
 * Official Meta WhatsApp Business Platform configuration & Graph API client.
 * Implements Meta Embedded Signup OAuth code exchange, debug_token permission inspection,
 * and WABA / phone number verification. Unofficial WhatsApp Web automation is strictly prohibited.
 */
export interface MetaWhatsAppConfigStatus {
  configured: boolean;
  graphApiVersion: string;
  embeddedSignupConfigured: boolean;
  webhookVerifyTokenConfigured: boolean;
  encryptionConfigured: boolean;
}

export interface MetaPublicSdkConfig {
  embeddedSignupReady: boolean;
  encryptionReady: boolean;
  appId: string | null;
  configId: string | null;
  graphApiVersion: string;
}

export interface MetaTokenExchangeResult {
  accessToken: string;
  tokenType: string;
  expiresAt: Date | null;
}

export interface MetaDebugTokenResult {
  isValid: boolean;
  appId: string;
  userId?: string;
  scopes: string[];
  authorizedWabaIds: string[];
  authorizedBusinessIds: string[];
  expiresAt: Date | null;
}

export interface MetaWabaDetails {
  wabaId: string;
  name: string;
  businessId: string | null;
  businessName: string | null;
  verificationStatus: string;
  accountReviewStatus: string;
}

export interface MetaPhoneNumberDetails {
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string;
  codeVerificationStatus: string | null;
  qualityRating: string | null;
  status: string | null;
}

export interface MetaTemplateComponent {
  type: string;
  format?: string;
  text?: string;
}

export interface MetaTemplateSummary {
  metaTemplateId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: MetaTemplateComponent[];
}

export interface MetaSendMessageRequest {
  phoneNumberId: string;
  accessToken: string;
  recipientPhoneE164: string;
  messageType: 'TEMPLATE' | 'SESSION_TEXT';
  renderedBody: string;
  templateName?: string | null;
  templateLanguage?: string | null;
  templateVariables?: string[];
}

export interface MetaSendMessageResult {
  metaMessageId: string;
  httpStatus: number;
  rawResponseSanitized: Record<string, unknown>;
}

export interface MetaGraphClient {
  getConfigStatus(): MetaWhatsAppConfigStatus;
  getPublicSdkConfig(): MetaPublicSdkConfig;
  exchangeAuthorizationCode(authorizationCode: string): Promise<MetaTokenExchangeResult>;
  debugAccessToken(inputToken: string): Promise<MetaDebugTokenResult>;
  getWabaAccount(wabaId: string, accessToken: string): Promise<MetaWabaDetails>;
  getWabaPhoneNumbers(wabaId: string, accessToken: string): Promise<MetaPhoneNumberDetails[]>;
  getWabaMessageTemplates(wabaId: string, accessToken: string): Promise<MetaTemplateSummary[]>;
  sendWhatsAppMessage(input: MetaSendMessageRequest): Promise<MetaSendMessageResult>;
}

const META_GRAPH_HOST = 'https://graph.facebook.com';
const GRAPH_TIMEOUT_MS = 12000;

const oauthTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional().default('bearer'),
  expires_in: z.number().int().positive().optional(),
});

const debugTokenResponseSchema = z.object({
  data: z.object({
    app_id: z.string().min(1),
    is_valid: z.boolean(),
    user_id: z.string().optional(),
    expires_at: z.number().optional(),
    data_access_expires_at: z.number().optional(),
    scopes: z.array(z.string()).optional().default([]),
    granular_scopes: z
      .array(
        z.object({
          scope: z.string(),
          target_ids: z.array(z.string()).optional().default([]),
        }),
      )
      .optional()
      .default([]),
  }),
});

const wabaDetailsResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  account_review_status: z.string().optional().default('UNKNOWN'),
  business_verification_status: z.string().optional().default('UNKNOWN'),
  owner_business_info: z
    .object({
      id: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
});

const phoneNumbersResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      display_phone_number: z.string().min(1),
      verified_name: z.string().optional().default('WhatsApp Business'),
      code_verification_status: z.string().nullable().optional(),
      quality_rating: z.string().nullable().optional(),
      status: z.string().nullable().optional(),
    }),
  ),
});

const metaGraphErrorEnvelopeSchema = z.object({
  error: z
    .object({
      message: z.string().optional(),
      type: z.string().optional(),
      code: z.number().optional(),
      error_subcode: z.number().optional(),
    })
    .optional(),
});

const messageTemplatesResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      language: z.string().min(1),
      category: z.string().optional().default('UTILITY'),
      status: z.string().min(1),
      components: z
        .array(
          z
            .object({
              type: z.string(),
              format: z.string().optional(),
              text: z.string().optional(),
            })
            .passthrough(),
        )
        .optional()
        .default([]),
    }),
  ),
});

const RETRYABLE_META_ERROR_CODES = new Set([1, 2, 4, 17, 80007, 130429, 131016, 131056]);

export class MetaGraphHttpClient implements MetaGraphClient {
  constructor(private readonly config: EnvConfig = env) {}

  getConfigStatus(): MetaWhatsAppConfigStatus {
    return {
      configured: Boolean(
        this.config.META_APP_ID &&
        this.config.META_APP_SECRET &&
        this.config.META_CONFIG_ID &&
        defaultWhatsAppTokenCipher.isConfigured(),
      ),
      graphApiVersion: this.config.META_GRAPH_API_VERSION,
      embeddedSignupConfigured: Boolean(this.config.META_APP_ID && this.config.META_CONFIG_ID),
      webhookVerifyTokenConfigured: Boolean(this.config.META_WEBHOOK_VERIFY_TOKEN),
      encryptionConfigured: defaultWhatsAppTokenCipher.isConfigured(),
    };
  }

  getPublicSdkConfig(): MetaPublicSdkConfig {
    const status = this.getConfigStatus();
    return {
      embeddedSignupReady: status.configured,
      encryptionReady: status.encryptionConfigured,
      appId: status.embeddedSignupConfigured ? (this.config.META_APP_ID ?? null) : null,
      configId: status.embeddedSignupConfigured ? (this.config.META_CONFIG_ID ?? null) : null,
      graphApiVersion: status.graphApiVersion,
    };
  }

  private assertMetaCredentials(): { appId: string; appSecret: string; version: string } {
    if (!this.config.META_APP_ID || !this.config.META_APP_SECRET || !this.config.META_CONFIG_ID) {
      throw new IntegrationNotConfiguredError('Meta WhatsApp Embedded Signup');
    }
    return {
      appId: this.config.META_APP_ID,
      appSecret: this.config.META_APP_SECRET,
      version: this.config.META_GRAPH_API_VERSION,
    };
  }

  private buildAppSecretProof(accessToken: string, appSecret: string): string {
    return crypto.createHmac('sha256', appSecret).update(accessToken).digest('hex');
  }

  private async requestGraphJson(params: {
    method: 'GET' | 'POST';
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }): Promise<{ status: number; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GRAPH_TIMEOUT_MS);

    try {
      const response = await fetch(params.url, {
        method: params.method,
        headers: {
          Accept: 'application/json',
          ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(params.headers ?? {}),
        },
        body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
        signal: controller.signal,
      });

      const rawText = await response.text();
      let jsonBody: unknown;
      try {
        jsonBody = rawText ? (JSON.parse(rawText) as unknown) : {};
      } catch {
        throw new AppError({
          statusCode: 502,
          code: 'META_API_INVALID_RESPONSE',
          message: 'Meta Graph API returned an unreadable response.',
        });
      }

      if (!response.ok) {
        const parsedError = metaGraphErrorEnvelopeSchema.safeParse(jsonBody);
        const errorCode = parsedError.success ? parsedError.data.error?.code : undefined;
        const errorType = parsedError.success ? parsedError.data.error?.type : undefined;
        const rawMetaMsg = parsedError.success ? parsedError.data.error?.message : undefined;

        logger.warn('Meta Graph API returned an error response', {
          httpStatus: response.status,
          metaErrorCode: errorCode,
          metaErrorType: errorType,
        });

        if (response.status === 401 || errorCode === 190) {
          throw new AppError({
            statusCode: 401,
            code: 'META_AUTHORIZATION_EXPIRED',
            message:
              'Your Meta WhatsApp authorization is expired or revoked. Please reconnect your WhatsApp Business account.',
          });
        }

        if (
          response.status === 429 ||
          (errorCode !== undefined && RETRYABLE_META_ERROR_CODES.has(errorCode))
        ) {
          throw new AppError({
            statusCode: 429,
            code: errorCode ? `META_RATE_LIMIT_${errorCode}` : 'META_RATE_LIMITED',
            message:
              rawMetaMsg?.slice(0, 240) ||
              'Meta Cloud API rate limit or temporary upstream issue encountered.',
          });
        }

        throw new AppError({
          statusCode: response.status >= 500 ? 502 : 400,
          code: errorCode ? `META_API_ERR_${errorCode}` : 'META_GRAPH_API_ERROR',
          message:
            rawMetaMsg?.slice(0, 240) ||
            'Meta WhatsApp request failed. Confirm Business Account permissions, template status, and recipient rules.',
        });
      }

      return { status: response.status, data: jsonBody };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new AppError({
          statusCode: 504,
          code: 'META_API_TIMEOUT',
          message: 'Timed out waiting for a response from Meta Graph API. Please try again.',
        });
      }
      throw new AppError({
        statusCode: 502,
        code: 'META_API_UNREACHABLE',
        message: 'Could not reach Meta Graph API to verify or send WhatsApp Business data.',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchGraphJson(url: string, headers?: Record<string, string>): Promise<unknown> {
    const res = await this.requestGraphJson({ method: 'GET', url, headers });
    return res.data;
  }

  async exchangeAuthorizationCode(authorizationCode: string): Promise<MetaTokenExchangeResult> {
    const { appId, appSecret, version } = this.assertMetaCredentials();
    const url = new URL(`${META_GRAPH_HOST}/${version}/oauth/access_token`);
    url.searchParams.set('client_id', appId);
    url.searchParams.set('client_secret', appSecret);
    url.searchParams.set('code', authorizationCode);

    const payload = await this.fetchGraphJson(url.toString());
    const parsed = oauthTokenResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError({
        statusCode: 400,
        code: 'META_TOKEN_EXCHANGE_FAILED',
        message: 'Meta authorization code exchange did not return a valid access token.',
      });
    }

    const expiresAt = parsed.data.expires_in
      ? new Date(Date.now() + parsed.data.expires_in * 1000)
      : null;

    return {
      accessToken: parsed.data.access_token,
      tokenType: parsed.data.token_type,
      expiresAt,
    };
  }

  async debugAccessToken(inputToken: string): Promise<MetaDebugTokenResult> {
    const { appId, appSecret, version } = this.assertMetaCredentials();
    const appAccessToken = `${appId}|${appSecret}`;
    const url = new URL(`${META_GRAPH_HOST}/${version}/debug_token`);
    url.searchParams.set('input_token', inputToken);
    url.searchParams.set('access_token', appAccessToken);

    const payload = await this.fetchGraphJson(url.toString());
    const parsed = debugTokenResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError({
        statusCode: 502,
        code: 'META_API_INVALID_RESPONSE',
        message: 'Unable to verify Meta token metadata.',
      });
    }

    const data = parsed.data.data;
    const wabaIdSet = new Set<string>();
    const businessIdSet = new Set<string>();

    for (const grant of data.granular_scopes) {
      if (
        grant.scope === 'whatsapp_business_management' ||
        grant.scope === 'whatsapp_business_messaging'
      ) {
        for (const id of grant.target_ids) {
          if (id) wabaIdSet.add(id);
        }
      } else if (grant.scope === 'business_management') {
        for (const id of grant.target_ids) {
          if (id) businessIdSet.add(id);
        }
      }
    }

    const epochSeconds = data.expires_at && data.expires_at > 0 ? data.expires_at : null;

    return {
      isValid: data.is_valid,
      appId: data.app_id,
      userId: data.user_id,
      scopes: data.scopes,
      authorizedWabaIds: Array.from(wabaIdSet),
      authorizedBusinessIds: Array.from(businessIdSet),
      expiresAt: epochSeconds ? new Date(epochSeconds * 1000) : null,
    };
  }

  async getWabaAccount(wabaId: string, accessToken: string): Promise<MetaWabaDetails> {
    const { appSecret, version } = this.assertMetaCredentials();
    const url = new URL(`${META_GRAPH_HOST}/${version}/${encodeURIComponent(wabaId)}`);
    url.searchParams.set(
      'fields',
      'id,name,account_review_status,business_verification_status,owner_business_info',
    );
    url.searchParams.set('appsecret_proof', this.buildAppSecretProof(accessToken, appSecret));

    const payload = await this.fetchGraphJson(url.toString(), {
      Authorization: `Bearer ${accessToken}`,
    });

    const parsed = wabaDetailsResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError({
        statusCode: 422,
        code: 'META_UNSUPPORTED_ACCOUNT',
        message: 'Could not retrieve verified WhatsApp Business Account details from Meta.',
      });
    }

    return {
      wabaId: parsed.data.id,
      name: parsed.data.name,
      businessId: parsed.data.owner_business_info?.id ?? null,
      businessName: parsed.data.owner_business_info?.name ?? null,
      verificationStatus: parsed.data.business_verification_status,
      accountReviewStatus: parsed.data.account_review_status,
    };
  }

  async getWabaPhoneNumbers(
    wabaId: string,
    accessToken: string,
  ): Promise<MetaPhoneNumberDetails[]> {
    const { appSecret, version } = this.assertMetaCredentials();
    const url = new URL(
      `${META_GRAPH_HOST}/${version}/${encodeURIComponent(wabaId)}/phone_numbers`,
    );
    url.searchParams.set(
      'fields',
      'id,display_phone_number,verified_name,code_verification_status,quality_rating,status',
    );
    url.searchParams.set('appsecret_proof', this.buildAppSecretProof(accessToken, appSecret));

    const payload = await this.fetchGraphJson(url.toString(), {
      Authorization: `Bearer ${accessToken}`,
    });

    const parsed = phoneNumbersResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError({
        statusCode: 422,
        code: 'META_UNSUPPORTED_ACCOUNT',
        message: 'Could not retrieve registered WhatsApp Business phone numbers from Meta.',
      });
    }

    return parsed.data.data.map((item) => ({
      phoneNumberId: item.id,
      displayPhoneNumber: item.display_phone_number,
      verifiedName: item.verified_name,
      codeVerificationStatus: item.code_verification_status ?? null,
      qualityRating: item.quality_rating ?? null,
      status: item.status ?? null,
    }));
  }

  async getWabaMessageTemplates(
    wabaId: string,
    accessToken: string,
  ): Promise<MetaTemplateSummary[]> {
    const version = this.config.META_GRAPH_API_VERSION;
    const url = new URL(
      `${META_GRAPH_HOST}/${version}/${encodeURIComponent(wabaId)}/message_templates`,
    );
    url.searchParams.set('fields', 'id,name,language,category,status,components');
    url.searchParams.set('limit', '100');
    if (this.config.META_APP_SECRET) {
      url.searchParams.set(
        'appsecret_proof',
        this.buildAppSecretProof(accessToken, this.config.META_APP_SECRET),
      );
    }

    const payload = await this.fetchGraphJson(url.toString(), {
      Authorization: `Bearer ${accessToken}`,
    });

    const parsed = messageTemplatesResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError({
        statusCode: 502,
        code: 'META_API_INVALID_RESPONSE',
        message: 'Could not parse message templates from Meta Cloud API.',
      });
    }

    return parsed.data.data.map((tpl) => ({
      metaTemplateId: tpl.id,
      name: tpl.name,
      language: tpl.language,
      category: tpl.category,
      status: tpl.status.toUpperCase(),
      components: tpl.components.map((c) => ({
        type: c.type,
        format: c.format,
        text: c.text,
      })),
    }));
  }

  async sendWhatsAppMessage(input: MetaSendMessageRequest): Promise<MetaSendMessageResult> {
    try {
      return await sendWhatsAppCloudMessage({
        ...input,
        graphApiVersion: this.config.META_GRAPH_API_VERSION,
        appSecret: this.config.META_APP_SECRET,
      });
    } catch (error) {
      if (error instanceof MetaDispatchError) {
        throw new AppError({
          statusCode: error.statusCode,
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }
}

export const defaultMetaGraphClient = new MetaGraphHttpClient();

export function getMetaConfigStatus(): MetaWhatsAppConfigStatus {
  return defaultMetaGraphClient.getConfigStatus();
}
