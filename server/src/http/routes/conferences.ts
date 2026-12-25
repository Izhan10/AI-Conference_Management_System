import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { requireAuth, requireCsrf, sessionFromRequest } from '../../auth/middleware.js';
import type { ConferenceService } from '../../conferences/conferenceService.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';

const uuidSchema = z.string().uuid();
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

const deadlineSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format.')
  .refine((value) => !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime()), 'Invalid calendar date.');

const deadlinesSchema = z
  .object({
    submission: deadlineSchema,
    bidding: deadlineSchema,
    review: deadlineSchema,
    notification: deadlineSchema,
    cameraReady: deadlineSchema,
  })
  .superRefine((value, ctx) => {
    const ordered = [
      ['submission', value.submission],
      ['bidding', value.bidding],
      ['review', value.review],
      ['notification', value.notification],
      ['cameraReady', value.cameraReady],
    ] as const;
    for (let index = 1; index < ordered.length; index += 1) {
      const [previousKey, previousValue] = ordered[index - 1]!;
      const [currentKey, currentValue] = ordered[index]!;
      if (previousValue >= currentValue) {
        ctx.addIssue({
          code: 'custom',
          path: [currentKey],
          message: `Deadlines must be strictly sequential: Submission < Bidding < Review < Notification < Camera-Ready (${previousKey} must be earlier than ${currentKey}).`,
        });
      }
    }
  });

const trackNamesSchema = z
  .array(z.string().trim().min(2).max(120))
  .min(1, 'At least one track is required.')
  .max(30, 'At most 30 tracks are allowed.')
  .refine(
    (tracks) => new Set(tracks.map((track) => track.toLowerCase())).size === tracks.length,
    'Track names must be unique.'
  );

const cfpSchema = z.object({
  guidelines: z.string().trim().max(10_000).optional(),
  deadlines: deadlinesSchema,
  rules: z.object({
    allowedFileTypes: z.array(z.string().trim().min(1).max(100)).min(1).max(20).default(['application/pdf']),
    maxFileSizeBytes: z.number().int().min(1024).max(50 * 1024 * 1024),
    maxAuthors: z.number().int().min(1).max(50),
    paperTypes: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
    formattingInstructions: z.string().trim().max(5000).default(''),
  }),
});

const createConferenceSchema = z.object({
  name: z.string().trim().min(3).max(200),
  acronym: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[A-Za-z0-9][A-Za-z0-9&-]*$/, 'Use letters, numbers, & or - in the acronym.'),
  description: z.string().trim().max(4000).optional(),
  venue: z.string().trim().max(300).optional(),
  website: z.union([z.literal(''), z.string().trim().url().max(500)]).optional(),
  contactEmail: emailSchema,
  year: z.number().int().min(2020).max(2100),
  dates: z.string().trim().max(200).optional(),
  tracks: trackNamesSchema,
  cfp: cfpSchema.optional(),
});

const updateCfpSchema = z.object({
  tracks: trackNamesSchema,
  cfp: cfpSchema,
});

const rejectSchema = z.object({
  reason: z.string().trim().min(3, 'Provide a rejection reason.').max(1000),
});

const grantRoleSchema = z.object({
  userId: uuidSchema,
  roles: z
    .array(z.enum(['AUTHOR', 'REVIEWER', 'CHAIR']))
    .min(1)
    .max(3)
    .refine((roles) => new Set(roles).size === roles.length, 'Duplicate roles are not allowed.'),
});

const inviteReviewerSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(120).optional(),
});

const reviewerAssignmentSchema = z.object({
  paperId: uuidSchema,
  reviewerId: uuidSchema,
  conflictOverridden: z.boolean().optional(),
  conflictReason: z.string().trim().max(1000).optional(),
});

const rawTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{40,50}$/, 'Invalid invitation link.');

const respondInvitationSchema = z
  .object({
    token: rawTokenSchema.optional(),
    invitationId: uuidSchema.optional(),
    decision: z.enum(['ACCEPTED', 'DECLINED']),
    declineReason: z.string().trim().max(1000).optional(),
  })
  .refine((value) => Boolean(value.token) !== Boolean(value.invitationId), {
    message: 'Provide either an invitation token or an invitation identifier.',
  });

const userSearchQuerySchema = z.object({
  query: z.string().trim().min(2).max(100),
});

const paramsWithId = z.object({ id: uuidSchema });
const notificationParams = z.object({ id: uuidSchema });
const tokenParams = z.object({ token: rawTokenSchema });

const bodyOf = <T>(req: Request): T => req.validated?.body as T;
const paramsOf = <T>(req: Request): T => req.validated?.params as T;
const queryOf = <T>(req: Request): T => req.validated?.query as T;
const actorOf = (req: Request) => sessionFromRequest(req).user;
const contextOf = (req: Request) => ({
  ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
  userAgent: req.header('user-agent') ?? undefined,
});

export interface ConferenceRouterDependencies {
  config: AppConfig;
  conferenceService: ConferenceService;
}

export const createConferenceRouter = ({
  config,
  conferenceService,
}: ConferenceRouterDependencies): Router => {
  const router = Router();
  const windowMs = 15 * 60 * 1000;
  const limitFor = (limit: number): RequestHandler =>
    rateLimit({
      windowMs,
      // Integration tests exercise many flows against one app instance; the
      // global RATE_LIMIT_MAX ceiling applies instead of per-route limits.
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

  // Public invitation link preview; the raw token is hashed before lookup and
  // is never stored or logged. Authentication is required only to respond.
  router.get(
    '/invitations/by-token/:token',
    limitFor(30),
    validate({ params: tokenParams }),
    async (req, res) => {
      const invitation = await conferenceService.getInvitationByToken(
        req.auth?.user ?? null,
        paramsOf<{ token: string }>(req).token
      );
      sendData(res, { invitation });
    }
  );

  router.use(requireAuth);

  router.get('/conferences', limitFor(60), async (req, res) => {
    const conferences = await conferenceService.listConferences(actorOf(req));
    sendData(res, { conferences });
  });

  router.post(
    '/conferences',
    requireCsrf(config),
    limitFor(10),
    validate({ body: createConferenceSchema }),
    async (req, res) => {
      const conference = await conferenceService.createConference(
        actorOf(req),
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { conference }, 201);
    }
  );

  router.get('/conferences/:id', limitFor(60), validate({ params: paramsWithId }), async (req, res) => {
    const conference = await conferenceService.getConference(
      actorOf(req),
      paramsOf<{ id: string }>(req).id
    );
    sendData(res, { conference });
  });

  router.put(
    '/conferences/:id/cfp',
    requireCsrf(config),
    limitFor(20),
    validate({ params: paramsWithId, body: updateCfpSchema }),
    async (req, res) => {
      const conference = await conferenceService.updateCfp(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { conference });
    }
  );

  router.post(
    '/conferences/:id/approve',
    requireCsrf(config),
    limitFor(20),
    validate({ params: paramsWithId }),
    async (req, res) => {
      const conference = await conferenceService.approveConference(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        contextOf(req)
      );
      sendData(res, { conference });
    }
  );

  router.post(
    '/conferences/:id/reject',
    requireCsrf(config),
    limitFor(20),
    validate({ params: paramsWithId, body: rejectSchema }),
    async (req, res) => {
      const conference = await conferenceService.rejectConference(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf<{ reason: string }>(req).reason,
        contextOf(req)
      );
      sendData(res, { conference });
    }
  );

  router.get(
    '/conferences/:id/memberships',
    limitFor(60),
    validate({ params: paramsWithId }),
    async (req, res) => {
      const memberships = await conferenceService.listMemberships(
        actorOf(req),
        paramsOf<{ id: string }>(req).id
      );
      sendData(res, { memberships });
    }
  );

  router.post(
    '/conferences/:id/memberships',
    requireCsrf(config),
    limitFor(20),
    validate({ params: paramsWithId, body: grantRoleSchema }),
    async (req, res) => {
      const membership = await conferenceService.grantMembershipRole(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { membership }, 201);
    }
  );

  router.get(
    '/conferences/:id/assignments',
    limitFor(60),
    validate({ params: paramsWithId }),
    async (req, res) => {
      const assignments = await conferenceService.listConferenceAssignments(
        actorOf(req),
        paramsOf<{ id: string }>(req).id
      );
      sendData(res, { assignments });
    }
  );

  router.post(
    '/conferences/:id/assignments',
    requireCsrf(config),
    limitFor(30),
    validate({ params: paramsWithId, body: reviewerAssignmentSchema }),
    async (req, res) => {
      const assignment = await conferenceService.createReviewerAssignment(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { assignment }, 201);
    }
  );

  router.delete(
    '/conferences/:id/assignments/:assignmentId',
    requireCsrf(config),
    limitFor(30),
    validate({ params: z.object({ id: uuidSchema, assignmentId: uuidSchema }) }),
    async (req, res) => {
      const { id, assignmentId } = paramsOf<{ id: string; assignmentId: string }>(req);
      const assignment = await conferenceService.cancelReviewerAssignment(
        actorOf(req),
        id,
        assignmentId,
        contextOf(req)
      );
      sendData(res, { assignment });
    }
  );

  router.get(
    '/conferences/:id/invitations',
    limitFor(60),
    validate({ params: paramsWithId }),
    async (req, res) => {
      const invitations = await conferenceService.listConferenceInvitations(
        actorOf(req),
        paramsOf<{ id: string }>(req).id
      );
      sendData(res, { invitations });
    }
  );

  router.post(
    '/conferences/:id/invitations',
    requireCsrf(config),
    limitFor(20),
    validate({ params: paramsWithId, body: inviteReviewerSchema }),
    async (req, res) => {
      const invitation = await conferenceService.createReviewerInvitation(
        actorOf(req),
        paramsOf<{ id: string }>(req).id,
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { invitation }, 201);
    }
  );

  router.get('/invitations/mine', limitFor(60), async (req, res) => {
    const invitations = await conferenceService.listMyInvitations(actorOf(req));
    sendData(res, { invitations });
  });

  router.post(
    '/invitations/respond',
    requireCsrf(config),
    limitFor(20),
    validate({ body: respondInvitationSchema }),
    async (req, res) => {
      const invitation = await conferenceService.respondToInvitation(
        actorOf(req),
        bodyOf(req),
        contextOf(req)
      );
      sendData(res, { invitation });
    }
  );

  router.get('/users', limitFor(60), validate({ query: userSearchQuerySchema }), async (req, res) => {
    const users = await conferenceService.listUsers(queryOf<{ query: string }>(req).query);
    sendData(res, { users });
  });

  router.get('/workspace', limitFor(60), async (req, res) => {
    const actor = actorOf(req);
    const [memberships, notifications, invitations] = await Promise.all([
      conferenceService.listMyMemberships(actor),
      conferenceService.listMyNotifications(actor),
      conferenceService.listMyInvitations(actor),
    ]);
    sendData(res, { memberships, notifications, invitations });
  });

  router.patch(
    '/notifications/:id/read',
    requireCsrf(config),
    limitFor(60),
    validate({ params: notificationParams }),
    async (req, res) => {
      const notification = await conferenceService.markNotificationRead(
        actorOf(req),
        paramsOf<{ id: string }>(req).id
      );
      sendData(res, { notification });
    }
  );

  router.post(
    '/notifications/read-all',
    requireCsrf(config),
    limitFor(30),
    async (req, res) => {
      const result = await conferenceService.markAllNotificationsRead(actorOf(req));
      sendData(res, result);
    }
  );

  return router;
};
