import { Router, type RequestHandler } from 'express';
import { summariseError } from '../../config/safeError.js';
import { AppError } from '../errors.js';
import { sendData } from '../respond.js';

export const SERVICE_NAME = 'aicms-api';
export const SERVICE_VERSION = '0.1.0';

export interface HealthDependencies {
  checkDatabase: () => Promise<void>;
}

export const createHealthRouter = ({ checkDatabase }: HealthDependencies): Router => {
  const router = Router();

  router.get('/health/live', (_req, res) => {
    sendData(res, {
      status: 'ok',
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
    });
  });

  const readiness: RequestHandler = async (req, res) => {
    try {
      await checkDatabase();
    } catch (error) {
      req.log?.error(
        { err: summariseError(error), requestId: req.id },
        'Database readiness check failed'
      );
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'The service is not ready to accept requests.');
    }

    sendData(res, {
      status: 'ready',
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      database: 'reachable',
    });
  };

  router.get('/health/ready', readiness);

  return router;
};

export interface ApiInfoOptions {
  authEnabled?: boolean;
  oauthProviders?: string[];
}

export const createApiInfoRouter = (options: ApiInfoOptions = {}): Router => {
  const { authEnabled = false, oauthProviders = [] } = options;
  const router = Router();

  router.get('/', (_req, res) => {
    sendData(res, {
      service: SERVICE_NAME,
      version: SERVICE_VERSION,
      apiVersion: 'v1',
      endpoints: {
        live: '/api/v1/health/live',
        ready: '/api/v1/health/ready',
        ...(authEnabled ? { auth: '/api/v1/auth' } : {}),
      },
      ...(authEnabled ? { oauthProviders } : {}),
    });
  });

  return router;
};
