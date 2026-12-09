import { env, getIntegrationReadiness, type PlatformReadinessSummary } from '../config/env';
import { checkDatabaseHealth } from '../database/pgPool';

export interface FirebasePublicWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface LivenessReport {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  integrations: PlatformReadinessSummary;
  authConfig: {
    firebaseConfigured: boolean;
    firebaseProjectId: string | null;
    firebaseWebConfig: FirebasePublicWebConfig | null;
  };
}

export interface ReadinessReport {
  status: 'ready' | 'degraded';
  database: {
    status: 'connected' | 'not_configured' | 'error';
    message?: string;
  };
  integrations: PlatformReadinessSummary;
  authConfig: {
    firebaseConfigured: boolean;
    firebaseProjectId: string | null;
    firebaseWebConfig: FirebasePublicWebConfig | null;
  };
  timestamp: string;
}

function getFirebasePublicWebConfig(): FirebasePublicWebConfig | null {
  if (!env.FIREBASE_WEB_API_KEY || !env.FIREBASE_PROJECT_ID) {
    return null;
  }

  return {
    apiKey: env.FIREBASE_WEB_API_KEY,
    authDomain: env.FIREBASE_AUTH_DOMAIN ?? `${env.FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: env.FIREBASE_PROJECT_ID,
    ...(env.FIREBASE_APP_ID ? { appId: env.FIREBASE_APP_ID } : {}),
    ...(env.FIREBASE_STORAGE_BUCKET ? { storageBucket: env.FIREBASE_STORAGE_BUCKET } : {}),
    ...(env.FIREBASE_MESSAGING_SENDER_ID
      ? { messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID }
      : {}),
  };
}

export function getLivenessStatus(): LivenessReport {
  const integrations = getIntegrationReadiness();
  return {
    status: 'ok',
    service: 'whatsapp-scheduler-api',
    version: '0.1.0',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    integrations,
    authConfig: {
      firebaseConfigured: integrations.firebase === 'configured',
      firebaseProjectId: env.FIREBASE_PROJECT_ID ?? null,
      firebaseWebConfig: getFirebasePublicWebConfig(),
    },
  };
}

export async function getReadinessStatus(): Promise<ReadinessReport> {
  const database = await checkDatabaseHealth();
  const integrations = getIntegrationReadiness();

  return {
    status: database.status === 'connected' ? 'ready' : 'degraded',
    database,
    integrations,
    authConfig: {
      firebaseConfigured: integrations.firebase === 'configured',
      firebaseProjectId: env.FIREBASE_PROJECT_ID ?? null,
      firebaseWebConfig: getFirebasePublicWebConfig(),
    },
    timestamp: new Date().toISOString(),
  };
}
