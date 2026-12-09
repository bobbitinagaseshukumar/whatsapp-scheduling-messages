import { frontendEnv } from '../config/env';
import { firebaseClient } from '../integrations/firebaseClient';
import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '../types/common';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ field?: string; message: string }>;
  public readonly requestId?: string;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: Array<{ field?: string; message: string }>;
    requestId?: string;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  csrfToken?: string;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessEnvelope<T>> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${frontendEnv.VITE_API_BASE_URL}${normalizedPath}`;

  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.csrfToken) {
    headers.set('X-CSRF-Token', options.csrfToken);
  }
  if (!headers.has('Authorization')) {
    const firebaseToken = await firebaseClient.getCurrentIdToken();
    if (firebaseToken) {
      headers.set('Authorization', `Bearer ${firebaseToken}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the server. Please check your internet connection and try again.',
    });
  }

  let payload: ApiSuccessEnvelope<T> | ApiErrorEnvelope | null = null;
  try {
    payload = (await response.json()) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || !payload.success) {
    const responseRequestId = response.headers.get('x-request-id') ?? undefined;
    const errorInfo =
      payload && !payload.success
        ? payload.error
        : {
            code: response.status >= 500 ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED',
            message:
              response.status >= 500
                ? 'The authentication server is temporarily unavailable. Please try again shortly.'
                : 'Request failed. Please try again.',
            requestId: responseRequestId,
          };

    throw new ApiClientError({
      status: response.status,
      code: errorInfo.code,
      message: errorInfo.message,
      details: errorInfo.details,
      requestId: errorInfo.requestId ?? responseRequestId,
    });
  }

  return payload;
}
