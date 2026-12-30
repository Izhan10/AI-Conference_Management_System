import express, { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { requireAuth, requireCsrf, sessionFromRequest } from '../../auth/middleware.js';
import type { createPaperService } from '../../papers/paperService.js';
import { AppError } from '../errors.js';
import { validate } from '../middleware/validate.js';
import { sendData } from '../respond.js';

const uuidSchema = z.string().uuid();
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

const manuscriptSchema = z.object({
  originalFileName: z.string().trim().min(1).max(255),
  mimeType: z.literal('application/pdf'),
  sizeBytes: z.number().int().min(1).max(50 * 1024 * 1024),
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Use a SHA-256 hexadecimal checksum.'),
  contentBase64: z.string().min(1).max(70_000_000).optional(),
});

const authorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  affiliation: z.string().trim().max(300).optional(),
  country: z.string().trim().max(120).optional(),
  isCorresponding: z.boolean().optional(),
});

const anonymizationSchema = z.object({
  authorBlockFound: z.boolean(),
  redactedItems: z.array(z.string().trim().min(1).max(100)).max(30),
  warning: z.string().trim().max(1000).optional(),
});

const submitSchema = z.object({
  conferenceId: uuidSchema,
  trackId: uuidSchema.optional(),
  title: z.string().trim().min(3).max(300),
  abstract: z.string().trim().min(20).max(20_000),
  keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(30),
  paperType: z.string().trim().min(2).max(80),
  authors: z.array(authorSchema).min(1).max(50),
  coiInstitutions: z.array(z.string().trim().min(1).max(300)).max(100).optional(),
  manuscript: manuscriptSchema,
  anonymizedManuscript: manuscriptSchema.optional(),
  anonymization: anonymizationSchema.optional(),
  supplementaryFiles: z.array(z.object({
    originalFileName: z.string().trim().min(1).max(255),
    mimeType: z.string().trim().min(1).max(100),
    sizeBytes: z.number().int().min(1).max(50 * 1024 * 1024),
    sha256: z.string().regex(/^[a-fA-F0-9]{64}$/),
    contentBase64: z.string().min(1).max(70_000_000).optional(),
  })).max(20).optional(),
  note: z.string().trim().max(5000).optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(3).max(300).optional(),
  abstract: z.string().trim().min(20).max(20_000).optional(),
  keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(30).optional(),
  trackId: uuidSchema.optional(),
  paperType: z.string().trim().min(2).max(80).optional(),
  authors: z.array(authorSchema).min(1).max(50).optional(),
  manuscript: manuscriptSchema.optional(),
  anonymizedManuscript: manuscriptSchema.optional(),
  anonymization: anonymizationSchema.optional(),
  note: z.string().trim().max(5000).optional(),
});

const revisionSchema = z.object({
  manuscript: manuscriptSchema,
  anonymizedManuscript: manuscriptSchema.optional(),
  anonymization: anonymizationSchema.optional(),
  note: z.string().trim().max(5000).optional(),
});

const withdrawSchema = z.object({
  reason: z.string().trim().max(1000).optional(),
});

const coAuthorSchema = z.object({
  invitations: z.array(z.object({
    email: emailSchema,
    name: z.string().trim().min(2).max(120).optional(),
  })).min(1).max(20),
});

const respondCoAuthorSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43,43}$/),
  decision: z.enum(['ACCEPTED', 'DECLINED']),
});

const paramsWithId = z.object({ id: uuidSchema });
const paperParams = z.object({ paperId: uuidSchema });
const fileParams = z.object({ fileId: uuidSchema });

const bodyOf = <T>(req: { validated?: { body?: unknown } }): T => req.validated?.body as T;
const paramsOf = <T>(req: { validated?: { params?: unknown } }): T => req.validated?.params as T;
const actorOf = (req: { auth?: any }) => req.auth!.user;

const paperDto = (paper: any) => ({
  id: paper.id,
  reference: paper.reference,
  conferenceId: paper.conferenceId,
  trackId: paper.trackId,
  title: paper.title,
  abstract: paper.abstract,
  keywords: paper.keywords,
  paperType: paper.paperType,
  status: paper.status,
  currentVersion: paper.currentVersion,
  submittedAt: paper.submittedAt?.toISOString(),
  updatedAt: paper.updatedAt?.toISOString(),
  withdrawnAt: paper.withdrawnAt?.toISOString() ?? null,
  authors: paper.authors.map((author: any) => ({
    id: author.id,
    userId: author.userId,
    name: author.name,
    email: author.email,
    affiliation: author.affiliation,
    country: author.country,
    isCorresponding: author.isCorresponding,
    authorOrder: author.authorOrder,
  })),
  track: paper.track
    ? { id: paper.track.id, name: paper.track.name, description: paper.track.description, topics: paper.track.topics }
    : null,
  versions: (paper.versions ?? []).map((version: any) => ({
    id: version.id,
    version: version.version,
    kind: version.kind,
    status: version.status,
    note: version.note,
    createdAt: version.createdAt.toISOString(),
    files: (version.files ?? []).map((file: any) => ({
      id: file.id,
      kind: file.kind,
      accessClass: file.accessClass,
      originalFileName: file.originalFileName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      sha256: file.sha256,
      anonymizationStatus: file.anonymizationStatus,
      createdAt: file.createdAt.toISOString(),
    })),
  })),
  files: (paper.files ?? []).map((file: any) => ({
    id: file.id,
    kind: file.kind,
    accessClass: file.accessClass,
    originalFileName: file.originalFileName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
    anonymizationStatus: file.anonymizationStatus,
    redactedItems: file.redactedItems ?? [],
    authorBlockFound: file.authorBlockFound ?? null,
    anonymizationWarning: file.anonymizationWarning ?? null,
    createdAt: file.createdAt.toISOString(),
  })),
});

export interface PaperRouterDependencies {
  config: AppConfig;
  paperService: ReturnType<typeof createPaperService>;
}

export const createPublicCoAuthorInvitationRouter = (
  paperService: ReturnType<typeof createPaperService>
): Router => {
  const router = Router();
  router.get(
    '/co-author-invitations/:token',
    validate({ params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }) }),
    async (req, res) => {
      const { token } = paramsOf<{ token: string }>(req);
      const invitation = await paperService.getCoAuthorInvitation(token);
      sendData(res, { invitation });
    }
  );
  return router;
};

export const createPaperRouter = ({ config, paperService }: PaperRouterDependencies): Router => {
  const router = Router();
  const paperJsonParser = express.json({
    limit: config.paperJsonBodyLimit,
    type: ['application/json', 'application/*+json'],
  });
  const windowMs = 15 * 60 * 1000;
  const limitFor = (limit: number): RequestHandler =>
    rateLimit({
      windowMs,
      limit: config.nodeEnv === 'test' ? Math.max(limit, config.rateLimitMax) : limit,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, _res, next) => next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.')),
    });

  router.use(requireAuth);

  router.get('/reviewer/papers', limitFor(60), async (req, res) => {
    const conferenceId = typeof req.query.conferenceId === 'string' ? req.query.conferenceId : undefined;
    if (conferenceId && !uuidSchema.safeParse(conferenceId).success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'conferenceId must be a valid UUID.');
    }
    const papers = await paperService.getReviewerPaperList(actorOf(req), conferenceId);
    res.setHeader('Cache-Control', 'private, no-store');
    sendData(res, { papers });
  });

  router.get(
    '/reviewer/papers/:paperId/file',
    limitFor(30),
    validate({ params: paperParams }),
    async (req, res) => {
      const { paperId } = paramsOf<{ paperId: string }>(req);
      const file = await paperService.downloadReviewerPaperFile(actorOf(req), paperId);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Disposition', 'attachment; filename="review-copy.pdf"');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Length', file.bytes.length.toString());
      res.send(file.bytes);
    }
  );

  router.get('/papers', limitFor(60), async (req, res) => {
    const conferenceId = typeof req.query.conferenceId === 'string' ? req.query.conferenceId : undefined;
    if (conferenceId && !z.string().uuid().safeParse(conferenceId).success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'conferenceId must be a valid UUID.');
    }
    const papers = await paperService.listPapers(actorOf(req), conferenceId);
    sendData(res, { papers: papers.map(paperDto) });
  });

  router.post('/papers', requireCsrf(config), limitFor(10), paperJsonParser, validate({ body: submitSchema }), async (req, res) => {
    const paper = await paperService.createSubmission(actorOf(req), bodyOf(req));
    sendData(res, { paper: paperDto(paper) }, 201);
  });

  router.get('/papers/:id', limitFor(60), validate({ params: paramsWithId }), async (req, res) => {
    const paper = await paperService.getPaper(actorOf(req), paramsOf<{ id: string }>(req).id);
    sendData(res, { paper: paperDto(paper) });
  });

  router.put('/papers/:id', requireCsrf(config), limitFor(20), paperJsonParser, validate({ params: paramsWithId, body: updateSchema }), async (req, res) => {
    const paper = await paperService.updateSubmission(actorOf(req), paramsOf<{ id: string }>(req).id, bodyOf(req));
    sendData(res, { paper: paperDto(paper) });
  });

  router.post('/papers/:paperId/revise', requireCsrf(config), limitFor(20), paperJsonParser, validate({ params: paperParams, body: revisionSchema }), async (req, res) => {
    const input = bodyOf<{
      manuscript: z.infer<typeof manuscriptSchema>;
      anonymizedManuscript?: z.infer<typeof manuscriptSchema>;
      anonymization?: z.infer<typeof anonymizationSchema>;
      note?: string;
    }>(req);
    const paper = await paperService.revisePaper(
      actorOf(req),
      paramsOf<{ paperId: string }>(req).paperId,
      input
    );
    sendData(res, { paper: paperDto(paper) });
  });

  router.post('/papers/:paperId/camera-ready', requireCsrf(config), limitFor(20), validate({ params: paperParams, body: revisionSchema }), async (req, res) => {
    const input = bodyOf<{ manuscript: z.infer<typeof manuscriptSchema>; note?: string }>(req);
    const paper = await paperService.uploadCameraReady(actorOf(req), paramsOf<{ paperId: string }>(req).paperId, input.manuscript);
    sendData(res, { paper: paperDto(paper) });
  });

  router.post('/papers/:id/withdraw', requireCsrf(config), limitFor(20), validate({ params: paramsWithId, body: withdrawSchema }), async (req, res) => {
    const paper = await paperService.withdrawPaper(actorOf(req), paramsOf<{ id: string }>(req).id);
    sendData(res, { paper: paperDto(paper) });
  });

  router.post('/papers/:id/co-authors', requireCsrf(config), limitFor(20), validate({ params: paramsWithId, body: coAuthorSchema }), async (req, res) => {
    const input = bodyOf<z.infer<typeof coAuthorSchema>>(req);
    const invitations = await paperService.createCoAuthorInvitations(
      actorOf(req),
      paramsOf<{ id: string }>(req).id,
      input.invitations
    );
    sendData(res, {
      invitations: invitations.map((invitation) => ({
        id: invitation.id,
        paperId: invitation.paperId,
        email: invitation.email,
        name: invitation.name,
        status: invitation.status,
        expiresAt: invitation.expiresAt.toISOString(),
        createdAt: invitation.createdAt.toISOString(),
      })),
    }, 201);
  });

  router.post('/co-author-invitations/respond', requireCsrf(config), limitFor(20), validate({ body: respondCoAuthorSchema }), async (req, res) => {
    const input = bodyOf<z.infer<typeof respondCoAuthorSchema>>(req);
    const invitation = await paperService.respondToCoAuthorInvitation(
      actorOf(req),
      input.token,
      input.decision
    );
    sendData(res, {
      invitation: {
        id: invitation.id,
        paperId: invitation.paperId,
        email: invitation.email,
        name: invitation.name,
        status: invitation.status,
        respondedAt: invitation.respondedAt?.toISOString() ?? null,
      },
    });
  });

  router.get('/paper-files/:fileId', limitFor(60), validate({ params: fileParams }), async (req, res) => {
    const { file, bytes } = await paperService.downloadPaperFile(actorOf(req), paramsOf<{ fileId: string }>(req).fileId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.originalFileName.replace(/["\\\r\n]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Length', bytes.length.toString());
    res.send(bytes);
  });

  return router;
};
