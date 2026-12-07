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
  'access_token',
  'refresh_token',
  'session_token',
  'csrf_token',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'service_role_key',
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
]);

function redactSensitive(value: unknown): unknown {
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
