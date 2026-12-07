import { env, getIntegrationReadiness, type PlatformReadinessSummary } from '../config/env';
import { checkDatabaseHealth } from '../database/pgPool';

export interface LivenessReport {
  status: 'ok';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  uptimeSeconds: number;
  integrations: PlatformReadinessSummary;
}

export interface ReadinessReport {
  status: 'ready' | 'degraded';
  database: {
    status: 'connected' | 'not_configured' | 'error';
    message?: string;
  };
  integrations: PlatformReadinessSummary;
  timestamp: string;
}

export function getLivenessStatus(): LivenessReport {
  return {
    status: 'ok',
    service: 'whatsapp-scheduler-api',
    version: '0.1.0',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    integrations: getIntegrationReadiness(),
  };
}

export async function getReadinessStatus(): Promise<ReadinessReport> {
  const database = await checkDatabaseHealth();
  const integrations = getIntegrationReadiness();

  return {
    status: database.status === 'connected' ? 'ready' : 'degraded',
    database,
    integrations,
    timestamp: new Date().toISOString(),
  };
}
