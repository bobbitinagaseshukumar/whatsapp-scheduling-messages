const REDACTED_KEYS = new Set([
  'password',
  'password_hash',
  'passwordhash',
  'confirmpassword',
  'newpassword',
  'otp',
  'otp_hash',
  'otphash',
  'code',
  'token',
  'idtoken',
  'id_token',
  'access_token',
  'refresh_token',
  'session_token',
  'csrf_token',
  'secret',
  'webhook_secret',
  'brevo_webhook_secret',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'service_role_key',
  'supabase_service_role_key',
  'database_url',
  'database_ssl_ca',
  'private_key',
  'firebase_private_key',
  'firebase_service_account_json',
  'encryption_key',
  'whatsapp_token_encryption_key',
  'whatsapp_token_previous_keys',
  'encrypted_access_token',
  'encryptedaccesstoken',
  'token_iv',
  'token_auth_tag',
  'authorizationcode',
  'authorization_code',
  'client_secret',
  'clientsecret',
  'state_nonce',
  'statenonce',
  'input_token',
  'appsecret_proof',
  'x-brevo-webhook-token',
  'x-webhook-secret',
  'x-webhook-token',
  'x-hub-signature-256',
  'x-n8n-api-key',
  'x-cron-signature',
]);

export function sanitizeLogString(raw: string): string {
  return raw
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, '$1[REDACTED]$2')
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]')
    .replace(/(Basic\s+)[A-Za-z0-9+/]+=*/gi, '$1[REDACTED]')
    .replace(/([A-Za-z0-9._%+-])([A-Za-z0-9._%+-]*)(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***$3')
    .replace(/\+\d{6,15}/g, (match) => `${match.slice(0, 3)}***${match.slice(-2)}`);
}

export function redactSensitive(value: unknown): unknown {
  if (typeof value === 'string') {
    return sanitizeLogString(value);
  }

  if (Array.isArray(value)) {
    return value.map(redactSensitive);
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(([key, val]) => {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        return [key, '[REDACTED]'];
      }
      return [key, redactSensitive(val)];
    });
    return Object.fromEntries(entries);
  }

  return value;
}

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

function writeLog(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test' && level !== 'error') {
    return;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta: redactSensitive(meta) } : {}),
  };

  const serialized = JSON.stringify(entry);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.log(serialized);
  }
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => writeLog('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => writeLog('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => writeLog('error', message, meta),
  debug: (message: string, meta?: Record<string, unknown>) => writeLog('debug', message, meta),
};
