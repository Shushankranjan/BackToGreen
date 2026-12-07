import { createSqsQueue } from '@failscope/queue';
import { createDbClient } from '@failscope/db';
import { createApiServer } from './app.js';
import { loadApiConfig } from './config.js';
import { API_SERVICE_NAME } from './index.js';
import { createLogger } from './logger.js';
import { DrizzleWebhookStore } from './webhooks/drizzleStore.js';

function startServer(): void {
  const config = loadApiConfig();
  const logger = createLogger(API_SERVICE_NAME, config.logLevel);
  const { db, pool } = createDbClient();
  const store = new DrizzleWebhookStore(db);

  const server = createApiServer({
    webhookSecret: config.webhookSecret,
    store,
    queue: createSqsQueue(),
    logger,
  });

  server.listen(config.port, () => {
    logger.info('API server listening', { port: config.port });
  });

  const shutdown = (signal: string): void => {
    logger.info('Shutting down API server', { signal });
    server.close(() => {
      void pool.end().then(() => {
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
}

startServer();
