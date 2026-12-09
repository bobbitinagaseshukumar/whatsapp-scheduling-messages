import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';
import { isLocalDatabaseUrl, isSupabaseDatabaseUrl } from '../database/supabaseRootCa';

dotenv.config();

const optionalNonEmptyString = z
  .string()
  .trim()
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

const booleanFlag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

function isValidAes256KeyEncoding(rawKey: string): boolean {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return true;
  }
  const decoded = Buffer.from(trimmed, 'base64');
  return decoded.length === 32 && trimmed.length >= 43;
}

function areValidPreviousKeys(rawValue: string): boolean {
  const trimmed = rawValue.trim();
  try {
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      return Object.entries(parsed).every(
        ([k, v]) => k.trim().length > 0 && typeof v === 'string' && isValidAes256KeyEncoding(v),
      );
    }
    return trimmed
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .every((entry) => {
        const idx = entry.indexOf(':');
        if (idx <= 0) return false;
        const version = entry.slice(0, idx).trim();
        const key = entry.slice(idx + 1).trim();
        return version.length > 0 && isValidAes256KeyEncoding(key);
      });
  } catch {
    return false;
  }
}

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_PREFIX: z.string().trim().min(1).default('/api/v1'),
    FRONTEND_URL: z
      .string()
      .trim()
      .default('http://localhost:5173')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim().replace(/\/+$/, ''))
          .filter(Boolean)
          .join(','),
      )
      .refine(
        (value) =>
          value.length > 0 &&
          value.split(',').every((origin) => z.string().url().safeParse(origin).success),
        'FRONTEND_URL must be one or more comma-separated valid URLs',
      ),
    TRUST_PROXY: booleanFlag,

    // Supabase & PostgreSQL
    SUPABASE_URL: optionalNonEmptyString.refine(
      (value) => !value || z.string().url().safeParse(value).success,
      'SUPABASE_URL must be a valid URL when provided',
    ),
    SUPABASE_ANON_KEY: optionalNonEmptyString,
    SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyString,
    SUPABASE_STORAGE_BUCKET: z.string().trim().min(1).default('whatsapp-media'),
    DATABASE_URL: optionalNonEmptyString,
    DATABASE_SSL_CA: optionalNonEmptyString,

    // Firebase Authentication (Admin SDK + Optional Identity Toolkit & Web Client Config)
    FIREBASE_PROJECT_ID: optionalNonEmptyString,
    FIREBASE_CLIENT_EMAIL: optionalNonEmptyString.refine(
      (value) => !value || z.string().email().safeParse(value).success,
      'FIREBASE_CLIENT_EMAIL must be a valid service-account email when provided',
    ),
    FIREBASE_PRIVATE_KEY: optionalNonEmptyString,
    FIREBASE_SERVICE_ACCOUNT_JSON: optionalNonEmptyString,
    FIREBASE_WEB_API_KEY: optionalNonEmptyString,
    FIREBASE_AUTH_DOMAIN: optionalNonEmptyString,
    FIREBASE_APP_ID: optionalNonEmptyString,
    FIREBASE_STORAGE_BUCKET: optionalNonEmptyString,
    FIREBASE_MESSAGING_SENDER_ID: optionalNonEmptyString,

    // Security & Cryptography
    SESSION_SECRET: optionalNonEmptyString,
    CSRF_SECRET: optionalNonEmptyString,
    ENCRYPTION_KEY: optionalNonEmptyString,
    WHATSAPP_TOKEN_ENCRYPTION_KEY: optionalNonEmptyString.refine(
      (value) => !value || isValidAes256KeyEncoding(value),
      'WHATSAPP_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 32-byte base64)',
    ),
    WHATSAPP_TOKEN_ENCRYPTION_KEY_VERSION: z.string().trim().min(1).max(32).default('v1'),
    WHATSAPP_TOKEN_PREVIOUS_KEYS: optionalNonEmptyString.refine(
      (value) => !value || areValidPreviousKeys(value),
      'WHATSAPP_TOKEN_PREVIOUS_KEYS must contain valid 32-byte versioned keys',
    ),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
    SESSION_REMEMBER_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    SESSION_IDLE_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
    COOKIE_SECURE: booleanFlag,
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: optionalNonEmptyString,

    // OTP Policies
    OTP_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
    OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(600).default(60),
    OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(5),

    // Brevo
    BREVO_API_KEY: optionalNonEmptyString,
    BREVO_SENDER_EMAIL: optionalNonEmptyString,
    BREVO_SENDER_NAME: z.string().trim().min(1).default('WhatsApp Scheduler'),
    BREVO_WEBHOOK_SECRET: optionalNonEmptyString,
    BREVO_WEBHOOK_ALLOWED_IPS: optionalNonEmptyString,
    ADMIN_NOTIFICATION_EMAIL: optionalNonEmptyString.refine(
      (value) => !value || z.string().email().safeParse(value).success,
      'ADMIN_NOTIFICATION_EMAIL must be a valid email address when provided',
    ),
    SUPPORT_CONTACT_EMAIL: optionalNonEmptyString.refine(
      (value) => !value || z.string().email().safeParse(value).success,
      'SUPPORT_CONTACT_EMAIL must be a valid email address when provided',
    ),

    // Meta WhatsApp Business Platform
    META_APP_ID: optionalNonEmptyString,
    META_APP_SECRET: optionalNonEmptyString,
    META_CONFIG_ID: optionalNonEmptyString,
    META_GRAPH_API_VERSION: z.string().trim().min(1).default('v22.0'),
    META_OAUTH_REDIRECT_URI: optionalNonEmptyString,
    META_WEBHOOK_VERIFY_TOKEN: optionalNonEmptyString,

    // n8n Automation
    N8N_WEBHOOK_BASE_URL: optionalNonEmptyString,
    N8N_WEBHOOK_SECRET: optionalNonEmptyString,
    N8N_DISPATCH_API_KEY: optionalNonEmptyString,

    // Rate Limiting
    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(900000),
    RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(1).default(100),
  })
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      if (!value.SESSION_SECRET || value.SESSION_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET (32+ chars) is required in production',
        });
      }
      if (!value.CSRF_SECRET || value.CSRF_SECRET.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CSRF_SECRET'],
          message: 'CSRF_SECRET (32+ chars) is required in production',
        });
      }
      if (!value.WHATSAPP_TOKEN_ENCRYPTION_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WHATSAPP_TOKEN_ENCRYPTION_KEY'],
          message: 'WHATSAPP_TOKEN_ENCRYPTION_KEY (32-byte hex/base64) is required in production',
        });
      }
      if (
        value.DATABASE_URL &&
        !isLocalDatabaseUrl(value.DATABASE_URL) &&
        !isSupabaseDatabaseUrl(value.DATABASE_URL) &&
        !value.DATABASE_SSL_CA
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_SSL_CA'],
          message:
            'DATABASE_SSL_CA is required for strict PostgreSQL TLS certificate verification in production',
        });
      }
    }

    if (
      (value.META_APP_ID || value.META_APP_SECRET || value.META_CONFIG_ID) &&
      !value.WHATSAPP_TOKEN_ENCRYPTION_KEY
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['WHATSAPP_TOKEN_ENCRYPTION_KEY'],
        message:
          'WHATSAPP_TOKEN_ENCRYPTION_KEY is required whenever Meta WhatsApp credentials are configured',
      });
    }

    if (value.COOKIE_SAME_SITE === 'none' && !value.COOKIE_SECURE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when COOKIE_SAME_SITE is none',
      });
    }

    const hasPartialServiceAccount = Boolean(
      value.FIREBASE_CLIENT_EMAIL || value.FIREBASE_PRIVATE_KEY,
    );
    const hasBareProjectIdOnly = Boolean(value.FIREBASE_PROJECT_ID && !value.FIREBASE_WEB_API_KEY);
    if (hasPartialServiceAccount || hasBareProjectIdOnly) {
      if (!value.FIREBASE_PROJECT_ID) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FIREBASE_PROJECT_ID'],
          message: 'FIREBASE_PROJECT_ID is required when configuring Firebase Admin credentials',
        });
      }
      if (!value.FIREBASE_CLIENT_EMAIL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FIREBASE_CLIENT_EMAIL'],
          message: 'FIREBASE_CLIENT_EMAIL is required when configuring Firebase Admin credentials',
        });
      }
      if (!value.FIREBASE_PRIVATE_KEY) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['FIREBASE_PRIVATE_KEY'],
          message: 'FIREBASE_PRIVATE_KEY is required when configuring Firebase Admin credentials',
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

function parseFirebaseServiceAccountJson(
  rawJson: string | undefined,
): { projectId?: string; clientEmail?: string; privateKey?: string } | null {
  if (!rawJson) return null;
  const trimmed = rawJson.trim();
  if (!trimmed) return null;

  const candidates = [trimmed];
  if (!trimmed.startsWith('{')) {
    try {
      candidates.push(Buffer.from(trimmed, 'base64').toString('utf8'));
    } catch {
      // Ignore base64 decode errors
    }
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as {
        project_id?: unknown;
        client_email?: unknown;
        private_key?: unknown;
      };
      if (parsed && typeof parsed === 'object') {
        return {
          projectId: typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined,
          clientEmail:
            typeof parsed.client_email === 'string' ? parsed.client_email.trim() : undefined,
          privateKey:
            typeof parsed.private_key === 'string' ? parsed.private_key.trim() : undefined,
        };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function parseEnv(rawEnv: NodeJS.ProcessEnv): EnvConfig {
  const serviceAccount = parseFirebaseServiceAccountJson(rawEnv.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!serviceAccount) {
    return envSchema.parse(rawEnv);
  }

  return envSchema.parse({
    ...rawEnv,
    FIREBASE_PROJECT_ID: rawEnv.FIREBASE_PROJECT_ID || serviceAccount.projectId,
    FIREBASE_CLIENT_EMAIL: rawEnv.FIREBASE_CLIENT_EMAIL || serviceAccount.clientEmail,
    FIREBASE_PRIVATE_KEY: rawEnv.FIREBASE_PRIVATE_KEY || serviceAccount.privateKey,
  });
}

export const env: EnvConfig = parseEnv(process.env);

const ephemeralDevSessionSecret = crypto.randomBytes(32).toString('hex');
const ephemeralDevCsrfSecret = crypto.randomBytes(32).toString('hex');

export function getRuntimeSessionSecret(config: EnvConfig = env): string {
  return config.SESSION_SECRET ?? ephemeralDevSessionSecret;
}

export function getRuntimeCsrfSecret(config: EnvConfig = env): string {
  return config.CSRF_SECRET ?? ephemeralDevCsrfSecret;
}

export function getNormalizedFirebasePrivateKey(config: EnvConfig = env): string | undefined {
  if (!config.FIREBASE_PRIVATE_KEY) return undefined;
  let normalized = config.FIREBASE_PRIVATE_KEY.trim();
  if (
    (normalized.startsWith('"') && normalized.endsWith('"')) ||
    (normalized.startsWith("'") && normalized.endsWith("'"))
  ) {
    normalized = normalized.slice(1, -1);
  }
  return normalized.replace(/\\\\n/g, '\n').replace(/\\n/g, '\n');
}

export type IntegrationReadiness = 'configured' | 'not_configured';

export interface PlatformReadinessSummary {
  supabase: IntegrationReadiness;
  database: IntegrationReadiness;
  firebase: IntegrationReadiness;
  securitySecrets: IntegrationReadiness;
  brevo: IntegrationReadiness;
  metaWhatsapp: IntegrationReadiness;
  n8n: IntegrationReadiness;
}

export function getIntegrationReadiness(config: EnvConfig = env): PlatformReadinessSummary {
  return {
    supabase:
      config.SUPABASE_URL && config.SUPABASE_ANON_KEY && config.SUPABASE_SERVICE_ROLE_KEY
        ? 'configured'
        : 'not_configured',
    database: config.DATABASE_URL ? 'configured' : 'not_configured',
    firebase:
      config.FIREBASE_PROJECT_ID &&
      ((config.FIREBASE_CLIENT_EMAIL && config.FIREBASE_PRIVATE_KEY) || config.FIREBASE_WEB_API_KEY)
        ? 'configured'
        : 'not_configured',
    securitySecrets:
      config.SESSION_SECRET && config.CSRF_SECRET && config.WHATSAPP_TOKEN_ENCRYPTION_KEY
        ? 'configured'
        : 'not_configured',
    brevo: config.BREVO_API_KEY ? 'configured' : 'not_configured',
    metaWhatsapp:
      config.META_APP_ID &&
      config.META_APP_SECRET &&
      config.META_CONFIG_ID &&
      config.WHATSAPP_TOKEN_ENCRYPTION_KEY
        ? 'configured'
        : 'not_configured',
    n8n:
      config.N8N_WEBHOOK_BASE_URL && config.N8N_WEBHOOK_SECRET && config.N8N_DISPATCH_API_KEY
        ? 'configured'
        : 'not_configured',
  };
}
