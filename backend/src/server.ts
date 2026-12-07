import { createApp } from './app';
import { env } from './config/env';
import { getPgPool } from './database/pgPool';
import { ensureDatabaseSchemaReadyOnStartup } from './scripts/runMigrations';
import { logger } from './utils/logger';
import { validateWhatsAppTokenEncryptionStartup } from './utils/tokenCrypto';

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
  }

  const server = app.listen(env.PORT, () => {
    logger.info('WhatsApp Scheduler API server listening', {
      port: env.PORT,
      environment: env.NODE_ENV,
      apiPrefix: env.API_PREFIX,
    });
  });

  const shutdown = (signal: string): void => {
    logger.info('Received shutdown signal, closing server gracefully', { signal });
    server.close(() => {
      logger.info('HTTP server closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void startServer();
