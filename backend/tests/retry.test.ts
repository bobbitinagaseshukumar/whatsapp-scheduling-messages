import { describe, expect, it, vi } from 'vitest';
import { withTransientRetry } from '../src/utils/retry';

describe('Transient Retry Helper', () => {
  it('retries transient network errors up to maxAttempts and succeeds on recovery', async () => {
    const onRetry = vi.fn();
    let attempts = 0;

    const result = await withTransientRetry(
      async () => {
        attempts += 1;
        if (attempts < 3) {
          const err = new Error('Simulated timeout') as Error & { code?: string };
          err.code = 'ETIMEDOUT';
          throw err;
        }
        return 'ok';
      },
      { maxAttempts: 3, baseDelayMs: 0, onRetry },
    );

    expect(result).toBe('ok');
    expect(attempts).toBe(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('does not retry deterministic non-transient domain errors', async () => {
    let attempts = 0;
    await expect(
      withTransientRetry(
        async () => {
          attempts += 1;
          const err = new Error('Invalid token') as Error & { code?: string };
          err.code = 'auth/invalid-id-token';
          throw err;
        },
        { maxAttempts: 3, baseDelayMs: 0 },
      ),
    ).rejects.toThrow('Invalid token');

    expect(attempts).toBe(1);
  });
});
