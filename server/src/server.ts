import 'dotenv/config';
import { createServer } from 'node:http';
import { loadConfig } from './config/env.js';
import { createLogger } from './config/logger.js';
import { summariseError } from './config/safeError.js';
import { createDatabaseProbe, createPrismaClient } from './db/prisma.js';
import { createMailer } from './services/mailer.js';
import { createApp } from './http/app.js';

const config = loadConfig();
const logger = createLogger(config);
const prisma = createPrismaClient(config.databaseUrl);
const mailer = createMailer(config);

const app = createApp({
  config,
  logger,
  prisma,
  mailer,
  checkDatabase: createDatabaseProbe(prisma),
});

const server = createServer(app);

server.listen(config.port, () => {
  logger.info({ port: config.port, environment: config.nodeEnv }, 'AICMS API listening');
});

let shuttingDown = false;

const shutdown = (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down AICMS API');

  const forceTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out');
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close((error) => {
    void prisma
      .$disconnect()
      .catch((disconnectError: unknown) => {
        logger.error({ err: summariseError(disconnectError) }, 'Failed to disconnect Prisma');
      })
      .finally(() => {
        clearTimeout(forceTimer);
        process.exit(error ? 1 : 0);
      });
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: summariseError(reason) }, 'Unhandled promise rejection');
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: summariseError(error) }, 'Uncaught exception');
  shutdown('uncaughtException');
});
