import { z } from 'zod';

const frontendEnvSchema = z.object({
  VITE_APP_NAME: z.string().trim().min(1).default('WhatsApp Scheduler'),
  VITE_API_BASE_URL: z.string().trim().url().default('http://localhost:4000/api/v1'),
  VITE_FIREBASE_API_KEY: z.string().trim().min(1).optional(),
  VITE_FIREBASE_AUTH_DOMAIN: z.string().trim().min(1).optional(),
  VITE_FIREBASE_PROJECT_ID: z.string().trim().min(1).optional(),
  VITE_FIREBASE_APP_ID: z.string().trim().min(1).optional(),
  VITE_FIREBASE_STORAGE_BUCKET: z.string().trim().min(1).optional(),
  VITE_FIREBASE_MESSAGING_SENDER_ID: z.string().trim().min(1).optional(),
  VITE_META_APP_ID: z.string().trim().min(1).optional(),
  VITE_META_CONFIG_ID: z.string().trim().min(1).optional(),
  VITE_META_GRAPH_API_VERSION: z.string().trim().min(1).default('v22.0'),
});

export type FrontendEnv = z.infer<typeof frontendEnvSchema>;

export function parseFrontendEnv(raw: Record<string, unknown>): FrontendEnv {
  return frontendEnvSchema.parse({
    VITE_APP_NAME: raw.VITE_APP_NAME || undefined,
    VITE_API_BASE_URL: raw.VITE_API_BASE_URL || undefined,
    VITE_FIREBASE_API_KEY: raw.VITE_FIREBASE_API_KEY || undefined,
    VITE_FIREBASE_AUTH_DOMAIN: raw.VITE_FIREBASE_AUTH_DOMAIN || undefined,
    VITE_FIREBASE_PROJECT_ID: raw.VITE_FIREBASE_PROJECT_ID || undefined,
    VITE_FIREBASE_APP_ID: raw.VITE_FIREBASE_APP_ID || undefined,
    VITE_FIREBASE_STORAGE_BUCKET: raw.VITE_FIREBASE_STORAGE_BUCKET || undefined,
    VITE_FIREBASE_MESSAGING_SENDER_ID: raw.VITE_FIREBASE_MESSAGING_SENDER_ID || undefined,
    VITE_META_APP_ID: raw.VITE_META_APP_ID || undefined,
    VITE_META_CONFIG_ID: raw.VITE_META_CONFIG_ID || undefined,
    VITE_META_GRAPH_API_VERSION: raw.VITE_META_GRAPH_API_VERSION || undefined,
  });
}

export interface RuntimeFirebaseConfigOverride {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface ResolvedFirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

let runtimeFirebaseConfigOverride: RuntimeFirebaseConfigOverride | null = null;

export function hasRuntimeFirebaseConfigOverride(): boolean {
  return Boolean(runtimeFirebaseConfigOverride?.apiKey && runtimeFirebaseConfigOverride?.projectId);
}

export function applyRuntimeFirebaseConfig(
  override: RuntimeFirebaseConfigOverride | null | undefined,
): void {
  if (!override || !override.apiKey?.trim() || !override.projectId?.trim()) {
    runtimeFirebaseConfigOverride = null;
    return;
  }

  const projectId = override.projectId.trim();
  runtimeFirebaseConfigOverride = {
    apiKey: override.apiKey.trim(),
    authDomain: override.authDomain?.trim() || `${projectId}.firebaseapp.com`,
    projectId,
    appId: override.appId?.trim() || undefined,
    storageBucket: override.storageBucket?.trim() || undefined,
    messagingSenderId: override.messagingSenderId?.trim() || undefined,
  };
}

export function getResolvedFirebaseClientConfig(
  config: FrontendEnv = frontendEnv,
): ResolvedFirebaseClientConfig | null {
  const apiKey = config.VITE_FIREBASE_API_KEY || runtimeFirebaseConfigOverride?.apiKey || '';
  const projectId =
    config.VITE_FIREBASE_PROJECT_ID || runtimeFirebaseConfigOverride?.projectId || '';
  const authDomain =
    config.VITE_FIREBASE_AUTH_DOMAIN ||
    runtimeFirebaseConfigOverride?.authDomain ||
    (projectId ? `${projectId}.firebaseapp.com` : '');

  if (!apiKey || !authDomain || !projectId) {
    return null;
  }

  const appId = config.VITE_FIREBASE_APP_ID || runtimeFirebaseConfigOverride?.appId || undefined;
  const storageBucket =
    config.VITE_FIREBASE_STORAGE_BUCKET ||
    runtimeFirebaseConfigOverride?.storageBucket ||
    undefined;
  const messagingSenderId =
    config.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    runtimeFirebaseConfigOverride?.messagingSenderId ||
    undefined;

  return {
    apiKey,
    authDomain,
    projectId,
    ...(appId ? { appId } : {}),
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
  };
}

export function isFirebaseClientConfigured(config: FrontendEnv = frontendEnv): boolean {
  return Boolean(getResolvedFirebaseClientConfig(config));
}

export const frontendEnv: FrontendEnv = parseFrontendEnv(import.meta.env);
