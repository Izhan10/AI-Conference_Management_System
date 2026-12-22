import pino, { type Logger } from 'pino';
import type { AppConfig } from './env.js';

export const createLogger = (config: Pick<AppConfig, 'logLevel' | 'isProduction'>): Logger =>
  pino({
    level: config.logLevel,
    base: {
      service: 'aicms-api',
      environment: config.isProduction ? 'production' : 'non-production',
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'password',
        'token',
        'secret',
      ],
      censor: '[REDACTED]',
    },
  });
