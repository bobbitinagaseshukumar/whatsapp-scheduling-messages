// AUTO-SYNCED FROM backend/src/shared/messaging/ — DO NOT EDIT DIRECTLY.

/**
 * Pure Web-Standard Official Meta WhatsApp Cloud API Message Dispatcher.
 * Shared across Node.js backend (`metaClient.ts`) and Supabase Edge Functions.
 */

export const DEFAULT_META_GRAPH_API_VERSION = 'v22.0';
const META_GRAPH_HOST = 'https://graph.facebook.com';
const RETRYABLE_META_ERROR_CODES = new Set([1, 2, 4, 17, 80007, 130429, 131016, 131056]);

export interface SharedMetaSendRequest {
  phoneNumberId: string;
  accessToken: string;
  recipientPhoneE164: string;
  messageType: 'TEMPLATE' | 'SESSION_TEXT';
  renderedBody: string;
  templateName?: string | null;
  templateLanguage?: string | null;
  templateVariables?: string[];
  graphApiVersion?: string;
  appSecret?: string;
  timeoutMs?: number;
}

export interface SharedMetaSendResult {
  metaMessageId: string;
  httpStatus: number;
  rawResponseSanitized: Record<string, unknown>;
}

export class MetaDispatchError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(params: { message: string; statusCode: number; code: string }) {
    super(params.message);
    this.name = 'MetaDispatchError';
    this.statusCode = params.statusCode;
    this.code = params.code;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

export async function buildMetaAppSecretProofWeb(
  accessToken: string,
  appSecret: string,
): Promise<string> {
  const keyBytes = new TextEncoder().encode(appSecret);
  const cryptoKey = await globalThis.crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await globalThis.crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(accessToken),
  );
  return bytesToHex(new Uint8Array(sig));
}

export function buildOfficialWhatsAppPayload(
  input: SharedMetaSendRequest,
): Record<string, unknown> {
  const toDigits = input.recipientPhoneE164.replace(/^\+/, '');
  if (input.messageType === 'TEMPLATE') {
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: toDigits,
      type: 'template',
      template: {
        name: input.templateName,
        language: { code: input.templateLanguage || 'en_US' },
        ...(input.templateVariables && input.templateVariables.length > 0
          ? {
              components: [
                {
                  type: 'body',
                  parameters: input.templateVariables.map((textVal) => ({
                    type: 'text',
                    text: textVal,
                  })),
                },
              ],
            }
          : {}),
      },
    };
  }

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toDigits,
    type: 'text',
    text: {
      preview_url: false,
      body: input.renderedBody,
    },
  };
}

export async function sendWhatsAppCloudMessage(
  input: SharedMetaSendRequest,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<SharedMetaSendResult> {
  const version = input.graphApiVersion?.trim() || DEFAULT_META_GRAPH_API_VERSION;
  const url = new URL(
    `${META_GRAPH_HOST}/${version}/${encodeURIComponent(input.phoneNumberId)}/messages`,
  );

  if (input.appSecret && input.appSecret.trim().length > 0) {
    const proof = await buildMetaAppSecretProofWeb(input.accessToken, input.appSecret);
    url.searchParams.set('appsecret_proof', proof);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 12_000);

  let response: Response;
  let parsedBody: Record<string, unknown> = {};

  try {
    response = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildOfficialWhatsAppPayload(input)),
      signal: controller.signal,
    });

    const rawText = await response.text();
    try {
      parsedBody = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      throw new MetaDispatchError({
        statusCode: 502,
        code: 'META_API_INVALID_RESPONSE',
        message: 'Meta Graph API returned an unreadable response.',
      });
    }
  } catch (error) {
    if (error instanceof MetaDispatchError) {
      throw error;
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new MetaDispatchError({
        statusCode: 504,
        code: 'META_API_TIMEOUT',
        message: 'Meta Graph API request timed out.',
      });
    }
    throw new MetaDispatchError({
      statusCode: 502,
      code: 'META_API_UNREACHABLE',
      message: 'Unable to reach Official Meta WhatsApp Cloud API.',
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const metaErr =
      typeof parsedBody.error === 'object' && parsedBody.error !== null
        ? (parsedBody.error as { message?: string; code?: unknown })
        : undefined;
    const errorCode = typeof metaErr?.code === 'number' ? metaErr.code : undefined;
    const rawMetaMsg = typeof metaErr?.message === 'string' ? metaErr.message : undefined;

    if (response.status === 401 || errorCode === 190) {
      throw new MetaDispatchError({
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
      throw new MetaDispatchError({
        statusCode: 429,
        code: errorCode !== undefined ? `META_RATE_LIMIT_${errorCode}` : 'META_RATE_LIMITED',
        message:
          rawMetaMsg?.slice(0, 240) ||
          'Meta Cloud API rate limit or temporary upstream issue encountered.',
      });
    }

    throw new MetaDispatchError({
      statusCode: response.status >= 500 ? 502 : 400,
      code: errorCode !== undefined ? `META_API_ERR_${errorCode}` : 'META_GRAPH_API_ERROR',
      message:
        rawMetaMsg?.slice(0, 240) ||
        'Meta WhatsApp request failed. Confirm Business Account permissions, template status, and recipient rules.',
    });
  }

  const messages = Array.isArray(parsedBody.messages)
    ? (parsedBody.messages as Array<{ id?: unknown; message_status?: unknown }>)
    : [];
  const firstId =
    typeof messages[0]?.id === 'string' && messages[0].id.trim() ? messages[0].id : null;
  if (!firstId) {
    throw new MetaDispatchError({
      statusCode: 502,
      code: 'META_API_INVALID_RESPONSE',
      message: 'Meta Cloud API did not return a valid WhatsApp message ID.',
    });
  }

  return {
    metaMessageId: firstId,
    httpStatus: response.status,
    rawResponseSanitized: {
      messaging_product:
        typeof parsedBody.messaging_product === 'string'
          ? parsedBody.messaging_product
          : 'whatsapp',
      message_status:
        typeof messages[0]?.message_status === 'string' ? messages[0].message_status : 'accepted',
      message_id: firstId,
    },
  };
}
