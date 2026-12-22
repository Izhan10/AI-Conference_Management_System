import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import {
  AnonymizationStatus,
  CoAuthorInvitationStatus,
  ConferenceRole,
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
import { AppError } from '../http/errors.js';
import {
  getActiveMembership,
  requireConferenceAccess,
  requireVerifiedEmail,
} from '../conferences/authorization.js';

export interface PaperInput {
  conferenceId: string;
  trackId?: string;
  title: string;
  abstract: string;
  keywords: string[];
  paperType: string;
  authors: Array<{ name: string; email: string; affiliation?: string; country?: string; isCorresponding?: boolean }>;
  coiInstitutions?: string[];
  manuscript: {
    originalFileName: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    contentBase64?: string;
  };
  supplementaryFiles?: Array<{ originalFileName: string; mimeType: string; sizeBytes: number; sha256: string; contentBase64?: string }>;
  note?: string;
}

export interface PaperUpdateInput {
  title?: string;
  abstract?: string;
  keywords?: string[];
  trackId?: string;
  paperType?: string;
  manuscript?: PaperInput['manuscript'];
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
  const writePrivateFile = async (
    paperId: string,
    version: number,
    kind: 'original' | 'anonymized' | 'revision' | 'camera-ready',
    fileName: string,
    bytes: Buffer
  ): Promise<string> => {
    const directory = path.join(config.storageRoot, 'papers', paperId, `v${version}`, kind);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const key = `${randomBytes(16).toString('hex')}-${safeStorageName(fileName)}`;
    await writeFile(path.join(directory, key), bytes, { mode: 0o600 });
    return path.join('papers', paperId, `v${version}`, kind, key).replace(/\\/g, '/');
  };

  const readPrivateFile = async (storageKey: string): Promise<Buffer> => {
    const normalized = storageKey.replace(/\\/g, '/');
    if (!normalized.startsWith('papers/') || normalized.includes('..')) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid private file key.');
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

    const submitterEmail = actor.email.toLowerCase();
    const authors = input.authors.map((author) => ({
      ...author,
      name: author.name.trim(),
      email: author.email.trim().toLowerCase(),
      affiliation: author.affiliation?.trim() ?? '',
      country: author.country?.trim() ?? '',
      isCorresponding: author.isCorresponding ?? false,
    }));
    if (!authors.some((author) => author.email === submitterEmail)) {
      throw new AppError(400, 'SUBMITTER_NOT_AUTHOR', 'The submitting account must be included in the author list.');
    }
    const uniqueEmails = new Set(authors.map((author) => author.email));
    if (uniqueEmails.size !== authors.length) {
      throw new AppError(400, 'DUPLICATE_AUTHOR', 'Each author must have a distinct e-mail address.');
    }

    const { bytes, sha256 } = decodeAndVerifyFile(input.manuscript, conference.cfp.maxFileSizeBytes);

    const reference = `P-${randomBytes(5).toString('hex').toUpperCase()}`;
    const paper = await prisma.$transaction(async (tx) => {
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
              userId: author.email === submitterEmail ? actor.id : undefined,
            })),
          },
        },
      });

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

      const storageKey = await writePrivateFile(created.id, 1, 'original', input.manuscript.originalFileName, bytes);
      await tx.paperFile.create({
        data: {
          paperId: created.id,
          versionId: version.id,
          kind: PaperFileKind.ORIGINAL_MANUSCRIPT,
          accessClass: FileAccessClass.AUTHOR_CHAIR_PRIVATE,
          storageKey,
          originalFileName: input.manuscript.originalFileName,
          mimeType: 'application/pdf',
          sizeBytes: bytes.length,
          sha256,
          uploadedById: actor.id,
          anonymizationStatus: AnonymizationStatus.PENDING,
        },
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

      return tx.paper.findUniqueOrThrow({
        where: { id: created.id },
        include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } },
      });
    });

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

    let nextVersion = paper.currentVersion;
    let manuscriptFile: any = null;
    if (input.manuscript) {
      const { bytes, sha256 } = decodeAndVerifyFile(input.manuscript, conference.cfp.maxFileSizeBytes);
      manuscriptFile = { bytes, sha256 };
      nextVersion += 1;
    }

    return prisma.$transaction(async (tx) => {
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
        const storageKey = await writePrivateFile(paper.id, nextVersion, 'original', input.manuscript!.originalFileName, manuscriptFile.bytes);
        await tx.paperFile.create({
          data: {
            paperId: paper.id,
            versionId: version.id,
            kind: PaperFileKind.ORIGINAL_MANUSCRIPT,
            accessClass: FileAccessClass.AUTHOR_CHAIR_PRIVATE,
            storageKey,
            originalFileName: input.manuscript!.originalFileName,
            mimeType: 'application/pdf',
            sizeBytes: manuscriptFile.bytes.length,
            sha256: manuscriptFile.sha256,
            uploadedById: actor.id,
            anonymizationStatus: AnonymizationStatus.PENDING,
          },
        });
      }

      return tx.paper.findUniqueOrThrow({
        where: { id: paper.id },
        include: { authors: true, track: true, conference: { include: { cfp: true } }, versions: { include: { files: true }, orderBy: { version: 'asc' } }, files: { orderBy: { createdAt: 'asc' } } },
      });
    });
  };

  const revisePaper = async (actor: UserWithRoles, paperId: string, manuscript: PaperInput['manuscript'], note?: string) => {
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
      const storageKey = await writePrivateFile(paper.id, nextVersion, 'revision', manuscript.originalFileName, bytes);
      await tx.paperFile.create({
        data: { paperId: paper.id, versionId: version.id, kind: PaperFileKind.REVISION, accessClass: FileAccessClass.AUTHOR_CHAIR_PRIVATE, storageKey, originalFileName: manuscript.originalFileName, mimeType: 'application/pdf', sizeBytes: bytes.length, sha256, uploadedById: actor.id, anonymizationStatus: AnonymizationStatus.PENDING },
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

    const created = [];
    for (const invitation of invitations) {
      const email = invitation.email.trim().toLowerCase();
      const existing = await prisma.coAuthorInvitation.findFirst({
        where: { paperId, email, status: CoAuthorInvitationStatus.PENDING },
      });
      if (existing) continue;

      const rawToken = randomBytes(32).toString('base64url');
      const tokenHash = sha256Hex(rawToken);
      const row = await prisma.coAuthorInvitation.create({
        data: {
          paperId,
          email,
          name: invitation.name?.trim() || null,
          tokenHash,
          invitedById: actor.id,
          status: CoAuthorInvitationStatus.PENDING,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });
      await mailer.send({
        to: email,
        subject: `Co-author invitation — ${paper.reference}`,
        text: `You have been invited to co-author ${paper.reference}: ${paper.title}.\n\nInvitation: ${config.appUrl}/invite/co-author/${rawToken}\n\nThe link expires in 7 days.`,
      });
      created.push(row);
    }
    return created;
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
    if (invitation.expiresAt.getTime() < Date.now()) {
      await prisma.coAuthorInvitation.update({
        where: { id: invitation.id },
        data: { status: CoAuthorInvitationStatus.EXPIRED },
      });
      throw new AppError(410, 'COAUTHOR_INVITATION_EXPIRED', 'This co-author invitation has expired.');
    }

    const status = decision === 'ACCEPTED'
      ? CoAuthorInvitationStatus.ACCEPTED
      : CoAuthorInvitationStatus.DECLINED;
    return prisma.$transaction(async (tx) => {
      const updated = await tx.coAuthorInvitation.update({
        where: { id: invitation.id },
        data: {
          status,
          respondedAt: new Date(),
          acceptedById: decision === 'ACCEPTED' ? actor.id : null,
        },
      });
      if (decision === 'ACCEPTED') {
        await tx.paperAuthor.upsert({
          where: { paperId_email: { paperId: invitation.paperId, email: actor.email.toLowerCase() } },
          update: { userId: actor.id, linkedAt: new Date() },
          create: {
            paperId: invitation.paperId,
            userId: actor.id,
            name: actor.name,
            email: actor.email.toLowerCase(),
            affiliation: actor.affiliation,
            country: actor.country,
            isCorresponding: false,
            authorOrder: 100,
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
      }
      return updated;
    });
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
    respondToCoAuthorInvitation,
    downloadPaperFile,
  };
};
