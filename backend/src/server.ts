import type { Server } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { closePgPool, getPgPool } from './database/pgPool';
import { defaultBrevoSender } from './integrations/brevo/brevoClient';
import { ensureDatabaseSchemaReadyOnStartup } from './scripts/runMigrations';
import { logger } from './utils/logger';
import { validateWhatsAppTokenEncryptionStartup } from './utils/tokenCrypto';

let activeServer: Server | null = null;
let isShuttingDown = false;

async function shutdownProcess(reason: string, exitCode: number): Promise<never> {
  if (isShuttingDown) {
    process.exit(exitCode);
  }
  isShuttingDown = true;

  const forceTimer = setTimeout(() => {
    logger.error('Forced process termination after graceful shutdown timeout', {
      reason,
      exitCode,
    });
    process.exit(exitCode || 1);
  }, 10_000);
  forceTimer.unref();

  try {
    if (activeServer) {
      await new Promise<void>((resolve) => {
        activeServer?.close(() => resolve());
      });
      logger.info('HTTP server closed cleanly', { reason });
    }
    await closePgPool();
  } catch (closeErr) {
    logger.error('Error while closing server or database pool', {
      reason,
      error: closeErr instanceof Error ? closeErr.message : String(closeErr),
    });
  } finally {
    clearTimeout(forceTimer);
  }

  process.exit(exitCode);
}

process.on('unhandledRejection', (reason: unknown) => {
  logger.error('Unhandled Promise Rejection detected; terminating process safely', {
    error: reason instanceof Error ? reason.message : String(reason),
  });
  void shutdownProcess('unhandledRejection', 1);
});

process.on('uncaughtException', (error: Error) => {
  logger.error('Uncaught Exception detected; terminating process safely', {
    name: error.name,
    error: error.message,
  });
  void shutdownProcess('uncaughtException', 1);
});

validateWhatsAppTokenEncryptionStartup(env);

const app = createApp();

async function startServer(): Promise<void> {
  if (env.DATABASE_URL && env.NODE_ENV !== 'test') {
    try {
      const migrationResult = await ensureDatabaseSchemaReadyOnStartup(getPgPool());
      if (migrationResult.appliedVersions.length > 0) {
        logger.info('Applied pending database migrations at startup', migrationResult);
      }
    } catch (error) {
      logger.error('Startup database migration check failed', {
        error: error instanceof Error ? error.message : String(error),
      });
    }

    // Pre-warm Brevo verified sender cache so first OTP request pays zero discovery RTT
    void defaultBrevoSender.warmSenderCache?.().catch((error) => {
      logger.warn('Brevo sender cache warm-up deferred', {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  activeServer = app.listen(env.PORT, () => {
    logger.info('WhatsApp Scheduler API server listening', {
      port: env.PORT,
      environment: env.NODE_ENV,
      apiPrefix: env.API_PREFIX,
    });
  });

  process.on('SIGINT', () => {
    logger.info('Received SIGINT, initiating graceful shutdown');
    void shutdownProcess('SIGINT', 0);
  });
  process.on('SIGTERM', () => {
    logger.info('Received SIGTERM, initiating graceful shutdown');
    void shutdownProcess('SIGTERM', 0);
  });
}

startServer().catch((error) => {
  logger.error('Fatal server startup error', {
    error: error instanceof Error ? error.message : String(error),
  });
  void shutdownProcess('startupFailure', 1);
});
