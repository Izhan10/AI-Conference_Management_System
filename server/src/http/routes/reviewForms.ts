import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { requireAuth, requireCsrf, sessionFromRequest } from '../../auth/middleware.js';
import type { ReviewFormService } from '../../reviewForms/reviewFormService.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';

const uuidSchema = z.string().uuid();

const criterionSchema = z.object({
  id: uuidSchema.optional(),
  label: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  type: z.enum(['SCALE', 'TEXT', 'CHOICE']),
  minScore: z.number().int().min(0).max(100).nullable().optional(),
  maxScore: z.number().int().min(0).max(100).nullable().optional(),
  options: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
  required: z.boolean().optional(),
});

const saveReviewFormSchema = z.object({
  mode: z.enum(['SINGLE_BLIND', 'DOUBLE_BLIND', 'OPEN']),
  minOverallScore: z.number().int().min(0).max(100).optional(),
  maxOverallScore: z.number().int().min(0).max(100).optional(),
  criteria: z.array(criterionSchema).min(1, 'At least one criterion is required.').max(50),
});

const paramsWithId = z.object({ id: uuidSchema });
const bodyOf = <T>(req: Request): T => req.validated?.body as T;
const paramsOf = <T>(req: Request): T => req.validated?.params as T;
const actorOf = (req: Request) => sessionFromRequest(req).user;

export interface ReviewFormRouterDependencies {
  config: AppConfig;
  reviewFormService: ReviewFormService;
}

export const createReviewFormRouter = ({
  config,
  reviewFormService,
}: ReviewFormRouterDependencies): Router => {
  const router = Router();
  const windowMs = 15 * 60 * 1000;
  const limitFor = (limit: number): RequestHandler =>
    rateLimit({
      windowMs,
      limit: config.nodeEnv === 'test' ? Math.max(limit, config.rateLimitMax) : limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    });

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  router.use(requireAuth);

  router.get(
    '/conferences/:id/review-form',
    limitFor(60),
    validate({ params: paramsWithId }),
    async (req, res) => {
      const reviewForm = await reviewFormService.getReviewForm(
        actorOf(req),
        paramsOf<{ id: string }>(req).id
      );
      sendData(res, { reviewForm });
    }
  );

  router.put(
    '/conferences/:id/review-form',
    requireCsrf(config),
    limitFor(30),
    validate({ params: paramsWithId, body: saveReviewFormSchema }),
    async (req, res) => {
      const reviewForm = await reviewFormService.saveReviewForm(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf(req)
      );
      sendData(res, { reviewForm });
    }
  );

  return router;
};
