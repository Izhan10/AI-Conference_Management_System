import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../../auth/middleware.js';
import type { createUserLookupService } from '../../users/userLookupService.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';

const lookupQuerySchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
});

export const createUserRouter = ({
  userLookupService,
}: {
  userLookupService: ReturnType<typeof createUserLookupService>;
}): Router => {
  const router = Router();

  router.use(requireAuth);

  router.get(
    '/users/co-author-lookup',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      keyGenerator: (req) => req.auth!.user.id,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => {
        next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
      },
    }),
    validate({ query: lookupQuerySchema }),
    async (req, res) => {
      const { email } = req.validated?.query as z.infer<typeof lookupQuerySchema>;
      const result = await userLookupService.lookupCoAuthor(email);
      res.setHeader('Cache-Control', 'private, no-store');
      sendData(res, result);
    }
  );

  return router;
};
