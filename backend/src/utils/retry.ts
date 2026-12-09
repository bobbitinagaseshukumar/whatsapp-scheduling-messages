export interface TransientRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (error: unknown) => boolean;
  onRetry?: (attempt: number, error: unknown, delayMs: number) => void;
}

export function isDefaultTransientError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const errObj = error as {
    code?: unknown;
    status?: unknown;
    statusCode?: unknown;
    message?: unknown;
    errorInfo?: { code?: unknown };
  };

  const code = String(errObj.errorInfo?.code ?? errObj.code ?? '').toLowerCase();
  if (
    code === 'app/network-error' ||
    code === 'app/network-timeout' ||
    code === 'auth/internal-error' ||
    code === 'eai_again' ||
    code === 'enotfound' ||
    code === 'etimedout' ||
    code === 'econnreset' ||
    code === 'econnrefused' ||
    code === 'ehostunreach' ||
    code === 'epipe' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === '57p01' ||
    code === '57p02' ||
    code === '57p03' ||
    code === '08001' ||
    code === '08006'
  ) {
    return true;
  }

  const status = Number(errObj.statusCode ?? errObj.status);
  if (Number.isFinite(status) && (status === 429 || (status >= 500 && status <= 599))) {
    return true;
  }

  const message = typeof errObj.message === 'string' ? errObj.message.toLowerCase() : '';
  return (
    message.includes('timeout') ||
    message.includes('eai_again') ||
    message.includes('enotfound') ||
    message.includes('econnreset') ||
    message.includes('connection terminated') ||
    message.includes('network error') ||
    message.includes('temporarily unavailable')
  );
}

/**
 * Retries transient Firebase/external network calls with bounded exponential backoff and jitter.
 * Deterministic validation, auth, or SQL constraint failures bypass retries immediately.
 */
export async function withTransientRetry<T>(
  operation: () => Promise<T>,
  options: TransientRetryOptions & { jitterRatio?: number } = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 150);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 1500);
  const jitterRatio = Math.min(0.5, Math.max(0, options.jitterRatio ?? 0.2));
  const isRetryable = options.isRetryable ?? isDefaultTransientError;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryable(error)) {
        throw error;
      }

      const rawDelayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const jitterOffset =
        jitterRatio > 0 ? Math.round(rawDelayMs * jitterRatio * Math.random()) : 0;
      const delayMs = Math.min(maxDelayMs, rawDelayMs + jitterOffset);
      options.onRetry?.(attempt, error, delayMs);
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw lastError;
}
