import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors, { type CorsOptions } from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { AppConfig } from '../config/env.js';
import { summariseError } from '../config/safeError.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { createAuthService } from '../auth/authService.js';
import { attachAuth } from '../auth/middleware.js';
import { createOAuthService } from '../auth/oauthService.js';
import { createConferenceService } from '../conferences/conferenceService.js';
import { createMailer, type Mailer } from '../services/mailer.js';
import { AppError } from './errors.js';
import { requestId } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './routes/auth.js';
import { createConferenceRouter } from './routes/conferences.js';
import { createReviewFormRouter } from './routes/reviewForms.js';
import { createReviewFormService } from '../reviewForms/reviewFormService.js';
import { createPaperService } from '../papers/paperService.js';
import { createPaperRouter, createPublicCoAuthorInvitationRouter } from './routes/papers.js';
import { createMailOutboxRouter } from './routes/mailOutbox.js';
import { createDevSwitcherRouter } from './routes/devSwitcher.js';
import { createUserLookupService } from '../users/userLookupService.js';
import { createUserRouter } from './routes/users.js';
import {
  createApiInfoRouter,
  createHealthRouter,
  type HealthDependencies,
} from './routes/health.js';

export interface AppDependencies extends HealthDependencies {
  config: AppConfig;
  logger: Logger;
  /** Database client required to mount authentication routes. */
  prisma?: PrismaClient;
  /** Injectable mail transport (tests use an in-memory capture mailer). */
  mailer?: Mailer;
  /** Injectable fetch implementation for OAuth provider calls in tests. */
  oauthFetch?: typeof fetch;
}

const isLargePaperBodyRoute = (req: express.Request): boolean => {
  const path = req.path.toLowerCase();
  if (req.method === 'POST' && /^\/api\/v1\/papers\/?$/.test(path)) return true;
  if (req.method === 'PUT' && /^\/api\/v1\/papers\/[^/]+\/?$/.test(path)) return true;
  if (req.method === 'POST' && /^\/api\/v1\/papers\/[^/]+\/revise\/?$/.test(path)) return true;
  return false;
};

const normalizeOrigin = (origin: string): string | null => {
  try {
    const parsed = new URL(origin);
    return parsed.origin;
  } catch {
    return null;
  }
};

const createCorsOptions = (config: AppConfig): CorsOptions => ({
  origin(origin, callback) {
    // Requests without an Origin header are server-to-server, curl, or
    // same-origin navigations and are not granted browser CORS access.
    if (!origin) {
      callback(null, false);
      return;
    }

    const normalized = normalizeOrigin(origin);
    if (normalized && config.appOrigins.includes(normalized)) {
      callback(null, true);
      return;
    }

    callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'This origin is not allowed to access the API.'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Request-Id', 'X-CSRF-Token'],
  exposedHeaders: ['X-Request-Id'],
  maxAge: 600,
});

export const createApp = ({
  config,
  logger,
  checkDatabase,
  prisma,
  mailer: providedMailer,
  oauthFetch,
}: AppDependencies): Express => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).id,
      // Only log non-sensitive request/response metadata. In particular, query
      // strings, headers, cookies, and error messages are never written out.
      serializers: {
        req: (req: { id?: unknown; method?: unknown; url?: unknown }) => ({
          id: req.id,
          method: req.method,
          url: typeof req.url === 'string' ? req.url.split('?')[0] : req.url,
        }),
        res: (res: { statusCode?: unknown }) => ({
          statusCode: res.statusCode,
        }),
        err: (error: { raw?: unknown } | Error) =>
          summariseError((error as { raw?: unknown }).raw ?? error),
      },
      customLogLevel: (_req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    })
  );
  app.use(helmet());
  app.use(cors(createCorsOptions(config)));
  app.use(cookieParser());
  const globalJsonParser = express.json({
    limit: config.jsonBodyLimit,
    type: ['application/json', 'application/*+json'],
  });
  app.use((req, res, next) => {
    if (isLargePaperBodyRoute(req)) {
      next();
      return;
    }
    globalJsonParser(req, res, next);
  });

  app.use(
    '/api/v1',
    rateLimit({
      windowMs: config.rateLimitWindowMs,
      limit: config.rateLimitMax,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    })
  );

  app.use(
    '/api/v1',
    createApiInfoRouter({
      authEnabled: Boolean(prisma),
      oauthProviders: (['google', 'microsoft'] as const).filter(
        (provider) => config.oauth[provider] !== null
      ),
    })
  );
  app.use('/api/v1', createHealthRouter({ checkDatabase }));

  // Development-only: expose the file-mail outbox to this machine so the Mock
  // Email Outbox can show real verification/invitation e-mails before login.
  if (config.mailTransport === 'file' && !config.isProduction) {
    app.use('/api/v1', createMailOutboxRouter({ config }));
  }

  if (prisma) {
    const mailer = providedMailer ?? createMailer(config);
    const authService = createAuthService({ config, prisma, logger, mailer });
    const oauthService = createOAuthService({ config, prisma, logger, mailer, oauthFetch });
    app.use('/api/v1/auth', createAuthRouter({ config, authService, oauthService }));
    app.use('/api/v1', attachAuth(authService, config));

    // Development-only user switcher (flag + non-production + loopback). It is
    // mounted before the authenticated routers so it also works signed out.
    if (config.enableDevSwitcher && !config.isProduction) {
      app.use('/api/v1', createDevSwitcherRouter({ config, authService }));
    }
    const paperService = createPaperService({ config, prisma, logger, mailer });
    app.use('/api/v1', createPublicCoAuthorInvitationRouter(paperService));
    const userLookupService = createUserLookupService({ prisma });
    app.use('/api/v1', createUserRouter({ userLookupService }));
    const conferenceService = createConferenceService({ config, prisma, logger, mailer });
    app.use('/api/v1', createConferenceRouter({ config, conferenceService }));
    const reviewFormService = createReviewFormService({ prisma });
    app.use('/api/v1', createReviewFormRouter({ config, reviewFormService }));
    app.use('/api/v1', createPaperRouter({ config, paperService }));
  }

  app.use((req, _res, next) => {
    next(new AppError(404, 'ROUTE_NOT_FOUND', `No API route matches ${req.method} ${req.path}.`));
  });

  app.use(errorHandler);

  return app;
};
