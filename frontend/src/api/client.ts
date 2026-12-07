import { frontendEnv } from '../config/env';
import { firebaseClient } from '../integrations/firebaseClient';
import type { ApiErrorEnvelope, ApiSuccessEnvelope } from '../types/common';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ field?: string; message: string }>;

  constructor(options: {
    status: number;
    code: string;
    message: string;
    details?: Array<{ field?: string; message: string }>;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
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

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = (await response.json()) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;

  if (!response.ok || !payload.success) {
    const errorInfo = !payload.success
      ? payload.error
      : { code: 'REQUEST_FAILED', message: 'API request failed' };

    throw new ApiClientError({
      status: response.status,
      code: errorInfo.code,
      message: errorInfo.message,
      details: errorInfo.details,
    });
  }

  return payload;
}
