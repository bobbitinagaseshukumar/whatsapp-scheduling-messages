import { describe, expect, it } from 'vitest';
import { redactSensitive, sanitizeLogString } from '../src/utils/logger';

describe('Structured Log Redaction & Server Error Safety (Phase H)', () => {
  it('redacts sensitive credential keys, database URLs, Bearer headers, and PII from log metadata', () => {
    const rawMeta = {
      requestId: 'req-123',
      password: 'SuperSecretPassword!',
      brevo_webhook_secret: 'brevo-token-abc',
      database_url: 'postgresql://postgres:DbSecretPass99@db.example.supabase.co:5432/postgres',
      nested: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret',
        note: 'Connect via postgresql://admin:myPass@host:5432/app for user jane.doe@example.com or +919876543210',
      },
    };

    const sanitized = redactSensitive(rawMeta) as Record<string, unknown>;
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.brevo_webhook_secret).toBe('[REDACTED]');
    expect(sanitized.database_url).toBe('[REDACTED]');
    const nested = sanitized.nested as Record<string, string>;
    expect(nested.authorization).toBe('[REDACTED]');
    expect(nested.note).not.toContain('myPass');
    expect(nested.note).not.toContain('jane.doe@example.com');
    expect(nested.note).not.toContain('+919876543210');

    expect(sanitizeLogString('Bearer top-secret-token')).toBe('Bearer [REDACTED]');
    expect(sanitizeLogString('postgresql://user:p4ssw0rd@db:5432/x')).toBe(
      'postgresql://user:[REDACTED]@db:5432/x',
    );
  });
});
