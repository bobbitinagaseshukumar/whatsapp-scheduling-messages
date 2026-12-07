import { createApp } from './app';
import { env } from './config/env';
import { logger } from './utils/logger';
import { validateWhatsAppTokenEncryptionStartup } from './utils/tokenCrypto';

validateWhatsAppTokenEncryptionStartup(env);

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info('WhatsApp Scheduler API server listening', {
    port: env.PORT,
    environment: env.NODE_ENV,
    apiPrefix: env.API_PREFIX,
  });
});

function shutdown(signal: string): void {
  logger.info('Received shutdown signal, closing server gracefully', { signal });
  server.close(() => {
    logger.info('HTTP server closed');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
