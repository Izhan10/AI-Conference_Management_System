import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import {
  AnonymizationStatus,
  AssignmentStatus,
  CoAuthorInvitationStatus,
  ConferenceRole,
  EmailType,
  FileAccessClass,
  MembershipStatus,
  PaperFileKind,
  PaperStatus,
  PaperVersionKind,
  NotificationType,
} from '../generated/prisma/enums.js';
import type { UserWithRoles } from '../auth/authService.js';
import type { AppConfig } from '../config/env.js';
import type { Mailer } from '../services/mailer.js';
import { sendTransactionalEmail } from '../services/transactionalEmail.js';
import { redactAuthorInfo } from './anonymization.js';
import { AppError } from '../http/errors.js';
import {
  getActiveMembership,
  hasConferenceRole,
  requireConferenceAccess,
  requireVerifiedEmail,
} from '../conferences/authorization.js';

export interface AnonymizationInput {
  authorBlockFound: boolean;
  redactedItems: string[];
  warning?: string;
}

export interface PaperManuscriptInput {
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  contentBase64?: string;
}

export interface PaperInput {
  conferenceId: string;
  trackId?: string;
  title: string;
  abstract: string;
  keywords: string[];
  paperType: string;
  authors: Array<{ name: string; email: string; affiliation?: string; country?: string; isCorresponding?: boolean }>;
  coiInstitutions?: string[];
  manuscript: PaperManuscriptInput;
  anonymizedManuscript?: PaperManuscriptInput;
  anonymization?: AnonymizationInput;
  supplementaryFiles?: Array<{ originalFileName: string; mimeType: string; sizeBytes: number; sha256: string; contentBase64?: string }>;
  note?: string;
}

export interface PaperUpdateInput {
  title?: string;
  abstract?: string;
  keywords?: string[];
  trackId?: string;
  paperType?: string;
  authors?: PaperInput['authors'];
  manuscript?: PaperManuscriptInput;
  anonymizedManuscript?: PaperManuscriptInput;
  anonymization?: AnonymizationInput;
  note?: string;
}

const sha256Hex = (value: string | Buffer): string =>
  createHash('sha256').update(value).digest('hex');

const safeStorageName = (value: string): string =>
  value.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 160);

const decodeAndVerifyFile = (
  file: PaperInput['manuscript'],
  maxSizeBytes: number
): { bytes: Buffer; sha256: string } => {
  if (!file.originalFileName.trim()) throw new AppError(400, 'VALIDATION_ERROR', 'A file name is required.');
  if (file.mimeType !== 'application/pdf') {
    throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'Only application/pdf manuscripts are accepted.');
  }
  if (!file.contentBase64) {
    throw new AppError(400, 'FILE_CONTENT_REQUIRED', 'The manuscript PDF content is required.');
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(file.contentBase64, 'base64');
  } catch {
    throw new AppError(400, 'INVALID_FILE_CONTENT', 'The manuscript PDF content is invalid.');
  }
  if (bytes.length === 0 || bytes.length > maxSizeBytes) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'The manuscript exceeds the conference file-size limit.');
  }
  if (file.sizeBytes !== bytes.length) {
    throw new AppError(400, 'FILE_SIZE_MISMATCH', 'The declared file size does not match the uploaded content.');
  }
  const hash = sha256Hex(bytes);
  if (file.sha256.toLowerCase() !== hash) {
    throw new AppError(400, 'FILE_CHECKSUM_MISMATCH', 'The uploaded file checksum is invalid.');
  }
  return { bytes, sha256: hash };
};

const fileFromDto = (file: any) => ({
  id: file.id,
  kind: file.kind,
  accessClass: file.accessClass,
  originalFileName: file.originalFileName,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
  sha256: file.sha256,
  anonymizationStatus: file.anonymizationStatus,
  redactedItems: file.redactedItems,
  authorBlockFound: file.authorBlockFound,
  anonymizationWarning: file.anonymizationWarning,
  createdAt: file.createdAt.toISOString(),
});

export const createPaperService = ({ config, prisma, logger, mailer }: {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
}) => {
  let objectStorageClient: S3Client | undefined;
  const getObjectStorageClient = (): S3Client => {
    if (objectStorageClient) return objectStorageClient;
    const endpoint = process.env.AWS_ENDPOINT_URL_S3;
    const region = process.env.AWS_REGION;
    const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
    if (!endpoint || !region || !accessKeyId || !secretAccessKey) {
      throw new Error('Object storage requires AWS_ENDPOINT_URL_S3, AWS_REGION and AWS credentials.');
    }
    objectStorageClient = new S3Client({
      endpoint,
      region,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
    return objectStorageClient;
  };

  const writePrivateFile = async (
    paperId: string,
    version: number,
    kind: 'original' | 'anonymized' | 'revision' | 'camera-ready',
    fileName: string,
    bytes: Buffer
  ): Promise<string> => {
    const key = `${randomBytes(16).toString('hex')}-${safeStorageName(fileName)}`;
    const storageKey = `papers/${paperId}/v${version}/${kind}/${key}`;
    if (config.storageBucket) {
      await getObjectStorageClient().send(
        new PutObjectCommand({
          Bucket: config.storageBucket,
          Key: storageKey,
          Body: bytes,
          ContentType: 'application/octet-stream',
        })
      );
      return storageKey;
    }
    const directory = path.join(config.storageRoot, 'papers', paperId, `v${version}`, kind);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await writeFile(path.join(directory, key), bytes, { mode: 0o600 });
    return storageKey;
  };

  const readPrivateFile = async (storageKey: string): Promise<Buffer> => {
    const normalized = storageKey.replace(/\\/g, '/');
    if (!normalized.startsWith('papers/') || normalized.includes('..')) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid private file key.');
    }
    if (config.storageBucket) {
      const result = await getObjectStorageClient().send(
        new GetObjectCommand({ Bucket: config.storageBucket, Key: normalized })
      );
      if (!result.Body) {
        throw new AppError(404, 'PAPER_FILE_NOT_FOUND', 'Paper file content is unavailable.');
      }
      return Buffer.from(await result.Body.transformToByteArray());
    }
    return readFile(path.join(config.storageRoot, ...normalized.split('/')));
  };

  const ensurePaperOwner = async (actor: UserWithRoles, paper: { submitterId: string; authors: Array<{ email: string }> }) => {
    requireVerifiedEmail(actor);
    const isOwner = paper.submitterId === actor.id || paper.authors.some((author) =>
      author.email.toLowerCase() === actor.email.toLowerCase()
    );
    if (!isOwner) {
      throw new AppError(403, 'FORBIDDEN', 'Only the submitting author or a listed author may perform this action.');
    }
  };

  const ensureFileReader = async (actor: UserWithRoles, paperId: string) => {
    requireVerifiedEmail(actor);
    const paper = await prisma.paper.findUnique({
      where: { id: paperId },
      include: { authors: true, conference: true },
    });
    if (!paper) throw new AppError(404, 'PAPER_NOT_FOUND', 'Paper not found.');

    const isOwner = paper.submitterId === actor.id || paper.authors.some((author) =>
      author.email.toLowerCase() === actor.email.toLowerCase()
    );
    if (isOwner) return paper;

    const membership = await getActiveMembership(prisma, actor.id, paper.conferenceId);
    const isChair = Boolean(
      membership &&
      membership.status === MembershipStatus.ACTIVE &&
      membership.roles.some((role) => role.role === ConferenceRole.CHAIR)
    );
    if (isChair) return paper;

    throw new AppError(403, 'FORBIDDEN', 'You are not authorized to download this paper file.');
  };

  const deadlineFor = (conference: any, kind: 'submission' | 'cameraReady') => {
    const cfp = conference.cfp;
    if (!cfp) throw new AppError(409, 'CONFERENCE_CFP_NOT_PUBLISHED', 'This conference has no published CFP.');
    if (kind === 'submission') {
      return cfp.submissionDeadline instanceof Date
        ? cfp.submissionDeadline
        : new Date(`${cfp.submissionDeadline}T23:59:59.999Z`);
    }
    return cfp.cameraReadyDeadline instanceof Date
      ? cfp.cameraReadyDeadline
      : new Date(`${cfp.cameraReadyDeadline}T23:59:59.999Z`);
  };

  type ResolvedPaperAuthor = {
    name: string;
    email: string;
    affiliation: string;
    country: string;
    isCorresponding: boolean;
    userId: string | null;
  };
  type CoAuthorInviteToSend = { email: string; name: string; token: string };

  const resolveAuthors = async (
    actor: UserWithRoles,
    inputAuthors: PaperInput['authors']
  ): Promise<ResolvedPaperAuthor[]> => {
    const authors = inputAuthors.map((author, index) => ({
      name: author.name.trim(),
      email: author.email.trim().toLowerCase(),
      affiliation: author.affiliation?.trim() ?? '',
      country: author.country?.trim() ?? '',
      isCorresponding: author.isCorresponding ?? index === 0,
    }));
    const emails = authors.map((author) => author.email);
    if (new Set(emails).size !== emails.length) {
      throw new AppError(400, 'DUPLICATE_AUTHOR', 'Each author must have a distinct e-mail address.');
    }
    if (!emails.includes(actor.email.toLowerCase())) {
      throw new AppError(400, 'SUBMITTER_NOT_AUTHOR', 'The submitting account must be included in the author list.');
    }

    const users = await prisma.user.findMany({
      where: { email: { in: emails, mode: 'insensitive' }, deletedAt: null },
    });
    const usersByEmail = new Map(users.map((user) => [user.email.toLowerCase(), user]));
    usersByEmail.set(actor.email.toLowerCase(), actor);

    return authors.map((author) => {
      const user = usersByEmail.get(author.email);
      return user
        ? {
            ...author,
            name: user.name,
            email: user.email.toLowerCase(),
            affiliation: user.affiliation,
            country: user.country,
            userId: user.id,
          }
        : { ...author, userId: null };
    });
  };

  const syncPaperAuthors = async (
    tx: Prisma.TransactionClient,
    paperId: string,
    conferenceId: string,
    actor: UserWithRoles,
    authors: ResolvedPaperAuthor[]
  ): Promise<CoAuthorInviteToSend[]> => {
    const now = new Date();
    const emails = authors.map((author) => author.email);
    const invitationsToSend: CoAuthorInviteToSend[] = [];

    await tx.paperAuthor.deleteMany({ where: { paperId, email: { notIn: emails } } });
    await tx.coAuthorInvitation.updateMany({
      where: { paperId, status: CoAuthorInvitationStatus.PENDING, email: { notIn: emails } },
      data: { status: CoAuthorInvitationStatus.EXPIRED, respondedAt: now },
    });

    for (const [authorOrder, author] of authors.entries()) {
      await tx.paperAuthor.upsert({
        where: { paperId_email: { paperId, email: author.email } },
        create: {
          paperId,
          userId: author.userId,
          name: author.name,
          email: author.email,
          affiliation: author.affiliation,
          country: author.country,
          isCorresponding: author.isCorresponding || authorOrder === 0,
          authorOrder,
          linkedAt: author.userId ? now : null,
        },
        update: {
          userId: author.userId,
          name: author.name,
          email: author.email,
          affiliation: author.affiliation,
          country: author.country,
          isCorresponding: author.isCorresponding || authorOrder === 0,
          authorOrder,
          linkedAt: author.userId ? now : null,
        },
      });

      if (author.userId) {
        await tx.coAuthorInvitation.updateMany({
          where: { paperId, email: author.email, status: CoAuthorInvitationStatus.PENDING },
          data: {
            status: CoAuthorInvitationStatus.ACCEPTED,
            acceptedById: author.userId,
            respondedAt: now,
          },
        });
        if (author.userId === actor.id) continue;

        await tx.conferenceMembership.upsert({
          where: { userId_conferenceId: { userId: author.userId, conferenceId } },
          update: {
            status: MembershipStatus.ACTIVE,
            roles: { createMany: { data: [{ role: ConferenceRole.AUTHOR }], skipDuplicates: true } },
          },
          create: {
            userId: author.userId,
            conferenceId,
            status: MembershipStatus.ACTIVE,
            roles: { create: { role: ConferenceRole.AUTHOR } },
          },
        });
        await tx.notification.create({
          data: {
            userId: author.userId,
            conferenceId,
            type: NotificationType.SUBMISSION,
            title: `Added as co-author: ${paperId}`,
            message: `${actor.name} added you as a co-author. The paper is available in your Author workspace.`,
            link: `/author/papers/${paperId}`,
          },
        });
        continue;
      }

      const pending = await tx.coAuthorInvitation.findFirst({
        where: {
          paperId,
          email: author.email,
          status: CoAuthorInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
        select: { id: true },
      });
      if (pending) continue;

      await tx.coAuthorInvitation.updateMany({
        where: { paperId, email: author.email, status: CoAuthorInvitationStatus.PENDING },
        data: { status: CoAuthorInvitationStatus.EXPIRED, respondedAt: now },
      });
      const token = randomBytes(32).toString('base64url');
      await tx.coAuthorInvitation.create({
        data: {
          paperId,
          email: author.email,
          name: author.name || null,
          tokenHash: sha256Hex(token),
          invitedById: actor.id,
          status: CoAuthorInvitationStatus.PENDING,
          expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      invitationsToSend.push({ email: author.email, name: author.name, token });
    }

    return invitationsToSend;
  };

  const storeManuscriptPair = async (
    tx: Prisma.TransactionClient,
    input: {
      paperId: string;
      versionId: string;
      version: number;
      conferenceId: string;
      conferenceName: string;
      paperReference: string;
      chairId: string | null;
      actorId: string;
      originalFile: PaperManuscriptInput;
      originalBytes: Buffer;
      originalSha256: string;
      originalKind: 'ORIGINAL_MANUSCRIPT' | 'REVISION';
      maxFileSizeBytes: number;
      anonymizedManuscript?: PaperManuscriptInput;
      anonymization?: AnonymizationInput;
    }
  ) => {
    let reviewerCopy: { bytes: Buffer; sha256: string } | null = null;
    let authorBlockFound = input.anonymization?.authorBlockFound ?? false;
    const redactedItems = input.anonymization?.redactedItems ?? [];
    let warning = input.anonymization?.warning?.trim() || '';
    let status: AnonymizationStatus = AnonymizationStatus.FAILED;

    if (input.anonymizedManuscript) {
      try {
        reviewerCopy = decodeAndVerifyFile(input.anonymizedManuscript, input.maxFileSizeBytes);
        if (reviewerCopy.sha256 === input.originalSha256) {
          reviewerCopy = null;
          warning = 'The reviewer copy matched the original manuscript and was withheld.';
        } else if (authorBlockFound && !warning) {
          status = AnonymizationStatus.COMPLETED;
        } else {
          status = AnonymizationStatus.NEEDS_MANUAL_REVIEW;
          warning ||= 'The author block could not be confirmed as anonymized.';
        }
      } catch {
        reviewerCopy = null;
        warning = 'The uploaded reviewer copy failed integrity validation.';
      }
    } else {
      warning ||= 'An anonymized reviewer copy was not produced.';
    }

    const originalStorageKey = await writePrivateFile(
      input.paperId,
      input.version,
      input.originalKind === 'REVISION' ? 'revision' : 'original',
      input.originalFile.originalFileName,
      input.originalBytes
    );
    const original = await tx.paperFile.create({
      data: {
        paperId: input.paperId,
        versionId: input.versionId,
        kind: input.originalKind,
        accessClass: FileAccessClass.AUTHOR_CHAIR_PRIVATE,
        storageKey: originalStorageKey,
        originalFileName: input.originalFile.originalFileName,
        mimeType: 'application/pdf',
        sizeBytes: input.originalBytes.length,
        sha256: input.originalSha256,
        uploadedById: input.actorId,
        anonymizationStatus: status,
        redactedItems,
        authorBlockFound,
        anonymizationWarning: warning || null,
      },
    });

    let reviewerFile = null;
    if (reviewerCopy) {
      const safeName = `review-copy-v${input.version}.pdf`;
      const storageKey = await writePrivateFile(
        input.paperId,
        input.version,
        'anonymized',
        safeName,
        reviewerCopy.bytes
      );
      reviewerFile = await tx.paperFile.create({
        data: {
          paperId: input.paperId,
          versionId: input.versionId,
          kind: PaperFileKind.ANONYMIZED_MANUSCRIPT,
          accessClass: FileAccessClass.REVIEWER_SAFE,
          storageKey,
          originalFileName: safeName,
          mimeType: 'application/pdf',
          sizeBytes: reviewerCopy.bytes.length,
          sha256: reviewerCopy.sha256,
          uploadedById: input.actorId,
          sourceFileId: original.id,
          anonymizationStatus: status,
          redactedItems,
          authorBlockFound,
          anonymizationWarning: warning || null,
        },
      });
    }

    if (status !== AnonymizationStatus.COMPLETED) {
      logger.warn(
        { paperId: input.paperId, version: input.version, status },
        'Reviewer-safe manuscript is unavailable pending Chair review'
      );
      if (input.chairId) {
        await tx.notification.create({
          data: {
            userId: input.chairId,
            conferenceId: input.conferenceId,
            type: NotificationType.SUBMISSION,
            title: `Manuscript anonymization needs review: ${input.paperReference}`,
            message: `Reviewer access to ${input.paperReference} (${input.conferenceName}) is blocked for version ${input.version}. ${warning}`,
            link: `/chair/papers/${input.paperId}`,
          },
        });
      }
    }

    return { originalFile: original, reviewerFile, status, warning };
  };

  const sendCoAuthorInvitations = async (
    paper: { id: string; reference: string; title: string; conferenceId: string },
    invitations: CoAuthorInviteToSend[]
  ): Promise<void> => {
    for (const invitation of invitations) {
      const link = `${config.appUrl}/#/invite/co-author/${encodeURIComponent(invitation.token)}`;
      await sendTransactionalEmail({
        prisma,
        mailer,
        logger,
        conferenceId: paper.conferenceId,
        to: invitation.email,
        type: EmailType.INVITATION,
        templateKey: 'paper.co_author_invitation',
        subject: `Co-author invitation — ${paper.reference}`,
        text: [
          `Hello ${invitation.name || 'Colleague'},`,
          '',
          `You have been invited to co-author ${paper.reference}: ${paper.title}.`,
          `Open this link to register or sign in with the invited e-mail address: ${link}`,
          '',
          'The link expires in 7 days.',
        ].join('\n'),
      });
    }
  };

  const createSubmission = async (actor: UserWithRoles, input: PaperInput) => {
    requireVerifiedEmail(actor);
    await requireConferenceAccess(prisma, actor, input.conferenceId);

    const conference = await prisma.conference.findUnique({
      where: { id: input.conferenceId },
      include: { cfp: true, tracks: true },
    });
    if (!conference) throw new AppError(404, 'CONFERENCE_NOT_FOUND', 'Conference not found.');
    if (!conference.cfp?.published) {
      throw new AppError(409, 'CONFERENCE_CFP_NOT_PUBLISHED', 'The conference CFP is not published.');
    }
    if (new Date() > deadlineFor(conference, 'submission')) {
      throw new AppError(409, 'SUBMISSION_DEADLINE_PASSED', 'The paper submission deadline has passed.');
    }

    if (input.trackId) {
      const track = conference.tracks.find((entry) => entry.id === input.trackId);
      if (!track) throw new AppError(400, 'INVALID_TRACK', 'The selected conference track does not exist.');
    }
    if (input.authors.length < 1 || input.authors.length > conference.cfp.maxAuthors) {
      throw new AppError(400, 'INVALID_AUTHOR_COUNT', `The author count must be between 1 and ${conference.cfp.maxAuthors}.`);
    }
    if (!conference.cfp.paperTypes.includes(input.paperType)) {
      throw new AppError(400, 'INVALID_PAPER_TYPE', 'The selected paper type is not allowed by the CFP.');
    }

    const authors = await resolveAuthors(actor, input.authors);
    const { bytes, sha256 } = decodeAndVerifyFile(input.manuscript, conference.cfp.maxFileSizeBytes);

    const reference = `P-${randomBytes(5).toString('hex').toUpperCase()}`;
    const { paper, invitations } = await prisma.$transaction(async (tx) => {
      const created = await tx.paper.create({
        data: {
          reference,
          conferenceId: input.conferenceId,
          trackId: input.trackId,
          submitterId: actor.id,
          title: input.title.trim(),
          abstract: input.abstract.trim(),
          keywords: input.keywords,
          paperType: input.paperType,
          status: PaperStatus.SUBMITTED,
          currentVersion: 1,
          authors: {
            create: authors.map((author, index) => ({
              name: author.name,
              email: author.email,
              affiliation: author.affiliation,
              country: author.country,
              isCorresponding: author.isCorresponding || index === 0,
              authorOrder: index,
              userId: author.userId ?? undefined,
            })),
          },
        },
      });
      const invitations = await syncPaperAuthors(
        tx,
        created.id,
        input.conferenceId,
        actor,
        authors
      );

      const version = await tx.paperVersion.create({
        data: {
          paperId: created.id,
          version: 1,
          kind: PaperVersionKind.SUBMISSION,
          status: PaperStatus.SUBMITTED,
          note: input.note?.trim() || null,
          createdById: actor.id,
        },
      });

      await storeManuscriptPair(tx, {
        paperId: created.id,
        versionId: version.id,
        version: 1,
        conferenceId: input.conferenceId,
        conferenceName: conference.name,
        paperReference: created.reference,
        chairId: conference.chairId ?? conference.requesterId,
        actorId: actor.id,
        originalFile: input.manuscript,
        originalBytes: bytes,
        originalSha256: sha256,
        originalKind: 'ORIGINAL_MANUSCRIPT',
        maxFileSizeBytes: conference.cfp!.maxFileSizeBytes,
        anonymizedManuscript: input.anonymizedManuscript,
        anonymization: input.anonymization,
      });

      await tx.conferenceMembership.upsert({
        where: { userId_conferenceId: { userId: actor.id, conferenceId: input.conferenceId } },
        update: {
          status: MembershipStatus.ACTIVE,
          roles: { createMany: { data: [{ role: ConferenceRole.AUTHOR }], skipDuplicates: true } },
        },
        create: {
          userId: actor.id,
          conferenceId: input.conferenceId,
          status: MembershipStatus.ACTIVE,
          roles: { create: { role: ConferenceRole.AUTHOR } },
        },
      });

      await tx.notification.create({
        data: {
          userId: actor.id,
          conferenceId: input.conferenceId,
          type: NotificationType.SUBMISSION,
          title: 'Submission Received',
          message: `Your manuscript "${created.title}" was submitted as ${created.reference}.`,
          link: `/author/papers/${created.id}`,
        },
      });

      return {
        paper: await tx.paper.findUniqueOrThrow({
          where: { id: created.id },
          include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } },
        }),
        invitations,
      };
    });

    await sendCoAuthorInvitations(paper, invitations);
    logger.info({ paperId: paper.id, conferenceId: input.conferenceId }, 'paper submitted');
    return paper;
  };

  const listPapers = async (actor: UserWithRoles, conferenceId?: string) => {
    await (conferenceId ? requireConferenceAccess(prisma, actor, conferenceId) : Promise.resolve());
    const isChairFor = async (conferenceId: string) => {
      if (conferenceId) {
        const membership = await getActiveMembership(prisma, actor.id, conferenceId);
        return Boolean(membership?.status === MembershipStatus.ACTIVE && membership.roles.some((role) => role.role === ConferenceRole.CHAIR));
      }
      return false;
    };

    const papers = await prisma.paper.findMany({
      where: conferenceId ? { conferenceId } : undefined,
      include: { authors: true, track: true, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } },
      orderBy: { submittedAt: 'desc' },
    });

    const visible: typeof papers = [];
    for (const paper of papers) {
      const owned = paper.submitterId === actor.id || paper.authors.some((author) => author.email.toLowerCase() === actor.email.toLowerCase());
      const chair = await isChairFor(paper.conferenceId);
      if (owned || chair) visible.push(paper);
    }
    return visible;
  };

  const getPaper = async (actor: UserWithRoles, paperId: string) => {
    const paper = await prisma.paper.findUnique({
      where: { id: paperId },
      include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } }, coAuthorInvitations: true },
    });
    if (!paper) throw new AppError(404, 'PAPER_NOT_FOUND', 'Paper not found.');

    await ensurePaperOwner(actor, paper);
    return paper;
  };

  const updateSubmission = async (actor: UserWithRoles, paperId: string, input: PaperUpdateInput) => {
    const paper = await getPaper(actor, paperId);
    const conference = await prisma.conference.findUnique({
      where: { id: paper.conferenceId },
      include: { cfp: true, tracks: true },
    });
    if (!conference?.cfp?.published) throw new AppError(409, 'CONFERENCE_CFP_NOT_PUBLISHED', 'The conference CFP is not published.');
    if (new Date() > deadlineFor(conference, 'submission')) {
      throw new AppError(409, 'SUBMISSION_DEADLINE_PASSED', 'The paper submission update deadline has passed.');
    }

    const submittedAuthors = input.authors ?? paper.authors.map((author) => ({
      name: author.name,
      email: author.email,
      affiliation: author.affiliation,
      country: author.country,
      isCorresponding: author.isCorresponding,
    }));
    if (submittedAuthors.length < 1 || submittedAuthors.length > conference.cfp.maxAuthors) {
      throw new AppError(400, 'INVALID_AUTHOR_COUNT', `The author count must be between 1 and ${conference.cfp.maxAuthors}.`);
    }
    const authors = await resolveAuthors(actor, submittedAuthors);

    let nextVersion = paper.currentVersion;
    let manuscriptFile: any = null;
    if (input.manuscript) {
      const { bytes, sha256 } = decodeAndVerifyFile(input.manuscript, conference.cfp.maxFileSizeBytes);
      manuscriptFile = { bytes, sha256 };
      nextVersion += 1;
    }

    const { paper: updatedPaper, invitations } = await prisma.$transaction(async (tx) => {
      const updated = await tx.paper.update({
        where: { id: paper.id },
        data: {
          title: input.title?.trim() ?? paper.title,
          abstract: input.abstract?.trim() ?? paper.abstract,
          keywords: input.keywords ?? paper.keywords,
          trackId: input.trackId ?? paper.trackId,
          paperType: input.paperType ?? paper.paperType,
          currentVersion: nextVersion,
        },
      });
      const invitations = await syncPaperAuthors(
        tx,
        paper.id,
        paper.conferenceId,
        actor,
        authors
      );

      if (manuscriptFile) {
        const version = await tx.paperVersion.create({
          data: {
            paperId: paper.id,
            version: nextVersion,
            kind: PaperVersionKind.UPDATE,
            status: paper.status,
            note: input.note?.trim() || null,
            createdById: actor.id,
          },
        });
        await storeManuscriptPair(tx, {
          paperId: paper.id,
          versionId: version.id,
          version: nextVersion,
          conferenceId: paper.conferenceId,
          conferenceName: conference.name,
          paperReference: paper.reference,
          chairId: conference.chairId ?? conference.requesterId,
          actorId: actor.id,
          originalFile: input.manuscript!,
          originalBytes: manuscriptFile.bytes,
          originalSha256: manuscriptFile.sha256,
          originalKind: 'ORIGINAL_MANUSCRIPT',
          maxFileSizeBytes: conference.cfp!.maxFileSizeBytes,
          anonymizedManuscript: input.anonymizedManuscript,
          anonymization: input.anonymization,
        });
      }

      return {
        paper: await tx.paper.findUniqueOrThrow({
          where: { id: paper.id },
          include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } },
        }),
        invitations,
      };
    });

    await sendCoAuthorInvitations(updatedPaper, invitations);
    return updatedPaper;
  };

  const revisePaper = async (
    actor: UserWithRoles,
    paperId: string,
    input: {
      manuscript: PaperManuscriptInput;
      anonymizedManuscript?: PaperManuscriptInput;
      anonymization?: AnonymizationInput;
      note?: string;
    }
  ) => {
    const { manuscript, anonymizedManuscript, anonymization, note } = input;
    const paper = await getPaper(actor, paperId);
    if (paper.status !== PaperStatus.REVISION_REQUIRED) {
      throw new AppError(409, 'REVISION_NOT_ALLOWED', 'A revision may only be uploaded for a paper requiring revision.');
    }
    const conference = await prisma.conference.findUnique({ where: { id: paper.conferenceId }, include: { cfp: true } });
    if (!conference?.cfp) throw new AppError(409, 'CONFERENCE_CFP_NOT_PUBLISHED', 'The conference CFP is not published.');
    const { bytes, sha256 } = decodeAndVerifyFile(manuscript, conference.cfp.maxFileSizeBytes);
    const nextVersion = paper.currentVersion + 1;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.paper.update({
        where: { id: paper.id },
        data: { status: PaperStatus.UNDER_REVIEW, currentVersion: nextVersion },
      });
      const version = await tx.paperVersion.create({
        data: { paperId: paper.id, version: nextVersion, kind: PaperVersionKind.REVISION, status: PaperStatus.UNDER_REVIEW, note: note?.trim() || null, createdById: actor.id },
      });
      await storeManuscriptPair(tx, {
        paperId: paper.id,
        versionId: version.id,
        version: nextVersion,
        conferenceId: paper.conferenceId,
        conferenceName: conference.name,
        paperReference: paper.reference,
        chairId: conference.chairId ?? conference.requesterId,
        actorId: actor.id,
        originalFile: manuscript,
        originalBytes: bytes,
        originalSha256: sha256,
        originalKind: 'REVISION',
        maxFileSizeBytes: conference.cfp!.maxFileSizeBytes,
        anonymizedManuscript,
        anonymization,
      });
      return tx.paper.findUniqueOrThrow({ where: { id: updated.id }, include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } } });
    });
  };

  const uploadCameraReady = async (actor: UserWithRoles, paperId: string, manuscript: PaperInput['manuscript']) => {
    const paper = await getPaper(actor, paperId);
    if (paper.status !== PaperStatus.ACCEPTED) {
      throw new AppError(409, 'CAMERA_READY_NOT_ALLOWED', 'Camera-ready files may only be uploaded for accepted papers.');
    }
    const conference = await prisma.conference.findUnique({ where: { id: paper.conferenceId }, include: { cfp: true } });
    if (!conference?.cfp) throw new AppError(409, 'CONFERENCE_CFP_NOT_PUBLISHED', 'The conference CFP is not published.');
    if (new Date() > deadlineFor(conference, 'cameraReady')) {
      throw new AppError(409, 'CAMERA_READY_DEADLINE_PASSED', 'The camera-ready deadline has passed.');
    }
    const { bytes, sha256 } = decodeAndVerifyFile(manuscript, conference.cfp.maxFileSizeBytes);
    const nextVersion = paper.currentVersion + 1;

    return prisma.$transaction(async (tx) => {
      const updated = await tx.paper.update({ where: { id: paper.id }, data: { status: PaperStatus.CAMERA_READY, currentVersion: nextVersion } });
      const version = await tx.paperVersion.create({ data: { paperId: paper.id, version: nextVersion, kind: PaperVersionKind.CAMERA_READY, status: PaperStatus.CAMERA_READY, createdById: actor.id } });
      const storageKey = await writePrivateFile(paper.id, nextVersion, 'camera-ready', manuscript.originalFileName, bytes);
      await tx.paperFile.create({ data: { paperId: paper.id, versionId: version.id, kind: PaperFileKind.CAMERA_READY, accessClass: FileAccessClass.PUBLIC, storageKey, originalFileName: manuscript.originalFileName, mimeType: 'application/pdf', sizeBytes: bytes.length, sha256, uploadedById: actor.id, anonymizationStatus: AnonymizationStatus.COMPLETED } });
      return tx.paper.findUniqueOrThrow({ where: { id: updated.id }, include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } } });
    });
  };

  const withdrawPaper = async (actor: UserWithRoles, paperId: string) => {
    const paper = await getPaper(actor, paperId);
    const nextVersion = paper.currentVersion + 1;
    return prisma.$transaction(async (tx) => {
      await tx.paper.update({ where: { id: paper.id }, data: { status: PaperStatus.WITHDRAWN, withdrawnAt: new Date() } });
      await tx.paperVersion.create({ data: { paperId: paper.id, version: nextVersion, kind: PaperVersionKind.WITHDRAWAL, status: PaperStatus.WITHDRAWN, createdById: actor.id } });
      return tx.paper.findUniqueOrThrow({ where: { id: paper.id }, include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } } });
    });
  };

  const createCoAuthorInvitations = async (
    actor: UserWithRoles,
    paperId: string,
    invitations: Array<{ email: string; name?: string }>
  ) => {
    const paper = await getPaper(actor, paperId);
    if (invitations.length > 20) {
      throw new AppError(400, 'VALIDATION_ERROR', 'At most 20 co-author invitations may be created at once.');
    }
    const authors = [
      ...paper.authors.map((author) => ({
        name: author.name,
        email: author.email,
        affiliation: author.affiliation,
        country: author.country,
        isCorresponding: author.isCorresponding,
      })),
      ...invitations.map((invitation) => ({
        name: invitation.name?.trim() || invitation.email.trim(),
        email: invitation.email.trim().toLowerCase(),
      })),
    ];
    const resolvedAuthors = await resolveAuthors(actor, authors);
    if (paper.conference.cfp && resolvedAuthors.length > paper.conference.cfp.maxAuthors) {
      throw new AppError(
        400,
        'INVALID_AUTHOR_COUNT',
        `The author count must be between 1 and ${paper.conference.cfp.maxAuthors}.`
      );
    }

    const invitationEmails = invitations.map((invitation) => invitation.email.trim().toLowerCase());
    const invitationsToSend = await prisma.$transaction((tx) =>
      syncPaperAuthors(tx, paper.id, paper.conferenceId, actor, resolvedAuthors)
    );
    await sendCoAuthorInvitations(paper, invitationsToSend);
    return prisma.coAuthorInvitation.findMany({
      where: { paperId, email: { in: invitationEmails } },
      orderBy: { createdAt: 'asc' },
    });
  };

  const getCoAuthorInvitation = async (rawToken: string) => {
    const invitation = await prisma.coAuthorInvitation.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
      include: {
        paper: {
          include: { conference: { select: { name: true, acronym: true } } },
        },
      },
    });
    if (!invitation) throw new AppError(404, 'COAUTHOR_INVITATION_NOT_FOUND', 'Co-author invitation not found.');

    if (
      invitation.status === CoAuthorInvitationStatus.PENDING &&
      invitation.expiresAt <= new Date()
    ) {
      await prisma.coAuthorInvitation.update({
        where: { id: invitation.id },
        data: { status: CoAuthorInvitationStatus.EXPIRED, respondedAt: new Date() },
      });
      throw new AppError(410, 'COAUTHOR_INVITATION_EXPIRED', 'This co-author invitation has expired.');
    }
    if (
      invitation.status !== CoAuthorInvitationStatus.PENDING &&
      invitation.status !== CoAuthorInvitationStatus.ACCEPTED
    ) {
      throw new AppError(410, 'COAUTHOR_INVITATION_UNAVAILABLE', 'This co-author invitation is no longer available.');
    }

    return {
      id: invitation.id,
      email: invitation.email,
      name: invitation.name,
      paperId: invitation.paperId,
      status: invitation.status,
      acceptedById: invitation.acceptedById,
      expiresAt: invitation.expiresAt.toISOString(),
      paperReference: invitation.paper.reference,
      paperTitle: invitation.paper.title,
      conferenceId: invitation.paper.conferenceId,
      conferenceName: invitation.paper.conference.name,
      conferenceAcronym: invitation.paper.conference.acronym,
    };
  };

  const respondToCoAuthorInvitation = async (
    actor: UserWithRoles,
    token: string,
    decision: 'ACCEPTED' | 'DECLINED'
  ) => {
    requireVerifiedEmail(actor);
    const invitation = await prisma.coAuthorInvitation.findUnique({
      where: { tokenHash: sha256Hex(token) },
      include: { paper: true },
    });
    if (!invitation) throw new AppError(404, 'COAUTHOR_INVITATION_NOT_FOUND', 'Co-author invitation not found.');
    if (invitation.email.toLowerCase() !== actor.email.toLowerCase()) {
      throw new AppError(403, 'FORBIDDEN', 'This invitation is addressed to another e-mail account.');
    }
    if (invitation.status !== CoAuthorInvitationStatus.PENDING) {
      throw new AppError(409, 'COAUTHOR_INVITATION_ALREADY_RESPONDED', 'This invitation has already been resolved.');
    }
    const now = new Date();
    if (invitation.expiresAt <= now) {
      await prisma.coAuthorInvitation.update({
        where: { id: invitation.id },
        data: { status: CoAuthorInvitationStatus.EXPIRED, respondedAt: now },
      });
      throw new AppError(410, 'COAUTHOR_INVITATION_EXPIRED', 'This co-author invitation has expired.');
    }

    const status = decision === 'ACCEPTED'
      ? CoAuthorInvitationStatus.ACCEPTED
      : CoAuthorInvitationStatus.DECLINED;
    return prisma.$transaction(async (tx) => {
      const consumed = await tx.coAuthorInvitation.updateMany({
        where: {
          id: invitation.id,
          status: CoAuthorInvitationStatus.PENDING,
          expiresAt: { gt: now },
        },
        data: {
          status,
          respondedAt: now,
          acceptedById: decision === 'ACCEPTED' ? actor.id : null,
        },
      });
      if (consumed.count === 0) {
        throw new AppError(409, 'COAUTHOR_INVITATION_ALREADY_RESPONDED', 'This invitation has already been resolved.');
      }

      if (decision === 'ACCEPTED') {
        await tx.paperAuthor.upsert({
          where: { paperId_email: { paperId: invitation.paperId, email: actor.email.toLowerCase() } },
          update: {
            userId: actor.id,
            name: actor.name,
            email: actor.email.toLowerCase(),
            affiliation: actor.affiliation,
            country: actor.country,
            linkedAt: now,
          },
          create: {
            paperId: invitation.paperId,
            userId: actor.id,
            name: actor.name,
            email: actor.email.toLowerCase(),
            affiliation: actor.affiliation,
            country: actor.country,
            isCorresponding: false,
            authorOrder: 100,
            linkedAt: now,
          },
        });
        await tx.conferenceMembership.upsert({
          where: { userId_conferenceId: { userId: actor.id, conferenceId: invitation.paper.conferenceId } },
          update: {
            status: MembershipStatus.ACTIVE,
            roles: { createMany: { data: [{ role: ConferenceRole.AUTHOR }], skipDuplicates: true } },
          },
          create: {
            userId: actor.id,
            conferenceId: invitation.paper.conferenceId,
            status: MembershipStatus.ACTIVE,
            roles: { create: { role: ConferenceRole.AUTHOR } },
          },
        });
        await tx.notification.create({
          data: {
            userId: actor.id,
            conferenceId: invitation.paper.conferenceId,
            type: NotificationType.SUBMISSION,
            title: `Co-author invitation accepted: ${invitation.paper.reference}`,
            message: `You are now linked to ${invitation.paper.reference}: ${invitation.paper.title}.`,
            link: `/author/papers/${invitation.paperId}`,
          },
        });
      }

      return tx.coAuthorInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    });
  };

  const getReviewerPaperList = async (actor: UserWithRoles, conferenceId?: string) => {
    requireVerifiedEmail(actor);
    const memberships = await prisma.conferenceMembership.findMany({
      where: {
        userId: actor.id,
        status: MembershipStatus.ACTIVE,
        roles: { some: { role: ConferenceRole.REVIEWER } },
        ...(conferenceId ? { conferenceId } : {}),
      },
      select: { conferenceId: true },
    });
    const conferenceIds = memberships.map((membership) => membership.conferenceId);
    if (conferenceIds.length === 0) return [];

    const assignments = await prisma.assignment.findMany({
      where: {
        reviewerId: actor.id,
        status: { in: [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED, AssignmentStatus.OVERDUE] },
        paper: { conferenceId: { in: conferenceIds } },
      },
      include: {
        paper: {
          include: {
            authors: true,
            track: { select: { name: true } },
            files: { include: { version: { select: { version: true } } } },
          },
        },
      },
      orderBy: { assignedAt: 'desc' },
    });

    return assignments.map((assignment) => {
      const paper = assignment.paper;
      const currentFiles = paper.files.filter((file) => file.version.version === paper.currentVersion);
      const reviewerFile = currentFiles.find(
        (file) =>
          file.kind === PaperFileKind.ANONYMIZED_MANUSCRIPT &&
          file.accessClass === FileAccessClass.REVIEWER_SAFE &&
          file.anonymizationStatus === AnonymizationStatus.COMPLETED &&
          !file.deletedAt
      );
      const anonymizationStatus = currentFiles.find(
        (file) => file.kind === PaperFileKind.ANONYMIZED_MANUSCRIPT || file.kind === PaperFileKind.ORIGINAL_MANUSCRIPT || file.kind === PaperFileKind.REVISION
      )?.anonymizationStatus ?? AnonymizationStatus.FAILED;

      return {
        id: paper.id,
        assignmentId: assignment.id,
        reference: paper.reference,
        conferenceId: paper.conferenceId,
        title: redactAuthorInfo(paper.title, paper.authors),
        abstract: redactAuthorInfo(paper.abstract, paper.authors),
        keywords: paper.keywords.map((keyword) => redactAuthorInfo(keyword, paper.authors)),
        paperType: paper.paperType,
        status: paper.status,
        currentVersion: paper.currentVersion,
        track: paper.track?.name ?? null,
        assignmentStatus: assignment.status,
        assignedAt: assignment.assignedAt.toISOString(),
        anonymizationStatus,
        fileAvailable: Boolean(reviewerFile),
        fileSize: reviewerFile?.sizeBytes ?? null,
      };
    });
  };

  const downloadReviewerPaperFile = async (actor: UserWithRoles, paperId: string) => {
    requireVerifiedEmail(actor);
    const assignment = await prisma.assignment.findFirst({
      where: {
        paperId,
        reviewerId: actor.id,
        status: { in: [AssignmentStatus.ASSIGNED, AssignmentStatus.COMPLETED, AssignmentStatus.OVERDUE] },
      },
      include: {
        paper: {
          include: {
            authors: true,
            files: { include: { version: { select: { version: true } } } },
          },
        },
      },
    });
    if (!assignment) {
      throw new AppError(404, 'REVIEWER_PAPER_NOT_FOUND', 'Assigned paper not found.');
    }

    const membership = await getActiveMembership(prisma, actor.id, assignment.paper.conferenceId);
    if (
      !membership ||
      membership.status !== MembershipStatus.ACTIVE ||
      !hasConferenceRole(membership.roles, ConferenceRole.REVIEWER)
    ) {
      throw new AppError(404, 'REVIEWER_PAPER_NOT_FOUND', 'Assigned paper not found.');
    }

    const reviewerFile = assignment.paper.files.find(
      (file) =>
        file.version.version === assignment.paper.currentVersion &&
        file.kind === PaperFileKind.ANONYMIZED_MANUSCRIPT &&
        file.accessClass === FileAccessClass.REVIEWER_SAFE &&
        file.anonymizationStatus === AnonymizationStatus.COMPLETED &&
        !file.deletedAt
    );
    if (!reviewerFile) {
      throw new AppError(
        409,
        'REVIEWER_FILE_NOT_READY',
        'The anonymized manuscript is not available pending Chair review.'
      );
    }

    return {
      bytes: await readPrivateFile(reviewerFile.storageKey),
      reference: assignment.paper.reference,
      mimeType: reviewerFile.mimeType,
      sizeBytes: reviewerFile.sizeBytes,
    };
  };

  const downloadPaperFile = async (actor: UserWithRoles, fileId: string) => {
    const file = await prisma.paperFile.findUnique({ where: { id: fileId } });
    if (!file || file.deletedAt) throw new AppError(404, 'PAPER_FILE_NOT_FOUND', 'Paper file not found.');
    await ensureFileReader(actor, file.paperId);

    if (file.accessClass === FileAccessClass.REVIEWER_SAFE) {
      throw new AppError(403, 'FORBIDDEN', 'Reviewer-safe copies must be downloaded through the reviewer file endpoint.');
    }
    const bytes = await readPrivateFile(file.storageKey);
    return { file, bytes };
  };

  return {
    createSubmission,
    listPapers,
    getPaper,
    updateSubmission,
    revisePaper,
    uploadCameraReady,
    withdrawPaper,
    createCoAuthorInvitations,
    getCoAuthorInvitation,
    respondToCoAuthorInvitation,
    getReviewerPaperList,
    downloadReviewerPaperFile,
    downloadPaperFile,
  };
};
