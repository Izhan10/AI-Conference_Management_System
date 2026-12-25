import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import {
  ApprovalDecision,
  AssignmentStatus,
  ConferenceRole,
  ConferenceStatus,
  InvitationStatus,
  MembershipStatus,
  NotificationType,
  EmailType,
  SystemRole,
} from '../generated/prisma/enums.js';
import type { AppConfig } from '../config/env.js';
import type { AuthUserDto, UserWithRoles } from '../auth/authService.js';
import { generateOpaqueToken, sha256Hex } from '../auth/crypto.js';
import { hashIpAddress, sanitizeUserAgent, writeAuditLog } from '../auth/audit.js';
import type { Mailer } from '../services/mailer.js';
import { sendTransactionalEmail } from '../services/transactionalEmail.js';
import { AppError } from '../http/errors.js';
import {
  getActiveMembership,
  hasConferenceRole,
  isApprovedConference,
  isChairOf,
  isSystemAdmin,
  requireConferenceAccess,
  requireConferenceChair,
  requireSystemAdmin,
  requireVerifiedEmail,
} from './authorization.js';

const INVITATION_TTL_DAYS = 7;
const MAX_NOTIFICATION_TEXT = 2000;

export interface DeadlinesInput {
  submission: string;
  bidding: string;
  review: string;
  notification: string;
  cameraReady: string;
}

export interface CfpInput {
  guidelines?: string;
  deadlines: DeadlinesInput;
  rules: {
    allowedFileTypes: string[];
    maxFileSizeBytes: number;
    maxAuthors: number;
    paperTypes: string[];
    formattingInstructions: string;
  };
}

export interface CreateConferenceInput {
  name: string;
  acronym: string;
  description?: string;
  venue?: string;
  website?: string;
  contactEmail: string;
  year: number;
  dates?: string;
  tracks: string[];
  cfp?: CfpInput;
}

export interface UpdateCfpInput {
  tracks: string[];
  cfp: CfpInput;
}

export interface ActionContext {
  ip?: string;
  userAgent?: string;
}

export interface ConferenceDto {
  id: string;
  name: string;
  acronym: string;
  description: string;
  venue: string;
  website: string;
  contactEmail: string;
  year: number;
  dates: string;
  status: ConferenceStatus;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  chairId: string | null;
  chairName: string | null;
  chairEmail: string | null;
  submittedAt: string;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  myRoles: ConferenceRole[];
  tracks: Array<{ id: string; name: string; description: string | null; topics: string[]; sortOrder: number }>;
  cfp: {
    guidelines: string;
    published: boolean;
    publishedAt: string | null;
    deadlines: DeadlinesInput;
    rules: CfpInput['rules'];
  } | null;
  approvalEvents: Array<{
    id: string;
    decision: ApprovalDecision;
    reason: string | null;
    actorId: string;
    actorName: string;
    createdAt: string;
  }>;
  memberships?: MembershipDto[];
  invitations?: InvitationDto[];
}

export interface MembershipDto {
  id: string;
  userId: string;
  conferenceId: string;
  status: MembershipStatus;
  roles: ConferenceRole[];
  createdAt: string;
  userName: string;
  userEmail: string;
  userAffiliation: string;
}

export interface InvitationDto {
  id: string;
  conferenceId: string;
  email: string;
  name: string | null;
  status: InvitationStatus;
  invitedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  declineReason: string | null;
  acceptedById: string | null;
}

export interface NotificationDto {
  id: string;
  userId: string;
  conferenceId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface PublicInvitationDto {
  id: string;
  conferenceId: string;
  conferenceName: string;
  conferenceAcronym: string;
  conferenceYear: number;
  reviewDeadline: string | null;
  email: string;
  name: string | null;
  status: InvitationStatus;
  invitedAt: string;
  expiresAt: string;
  invitedByName: string;
}

interface ConferenceDependencies {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
}

const conferenceInclude = (actorId: string) =>
  ({
    requester: { select: { id: true, name: true, email: true } },
    chair: { select: { id: true, name: true, email: true } },
    tracks: { orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
    cfp: true,
    approvalEvents: {
      orderBy: { createdAt: 'desc' },
      include: { actor: { select: { name: true } } },
    },
    memberships: {
      where: { userId: actorId },
      include: { roles: true },
    },
  }) satisfies Prisma.ConferenceInclude;

type LoadedConference = Prisma.ConferenceGetPayload<{
  include: ReturnType<typeof conferenceInclude>;
}>;

const dateOnly = (date: Date | null | undefined): string | null =>
  date ? date.toISOString().slice(0, 10) : null;

const parseDeadline = (value: string): Date => new Date(`${value}T00:00:00.000Z`);

const shortText = (value: string | null | undefined, max = MAX_NOTIFICATION_TEXT): string =>
  (value ?? '').trim().slice(0, max);

const toCfpDto = (cfp: LoadedConference['cfp']): ConferenceDto['cfp'] => {
  if (!cfp) return null;
  return {
    guidelines: cfp.guidelines,
    published: cfp.published,
    publishedAt: cfp.publishedAt?.toISOString() ?? null,
    deadlines: {
      submission: dateOnly(cfp.submissionDeadline) ?? '',
      bidding: dateOnly(cfp.biddingDeadline) ?? '',
      review: dateOnly(cfp.reviewDeadline) ?? '',
      notification: dateOnly(cfp.notificationDeadline) ?? '',
      cameraReady: dateOnly(cfp.cameraReadyDeadline) ?? '',
    },
    rules: {
      allowedFileTypes: cfp.allowedFileTypes,
      maxFileSizeBytes: cfp.maxFileSizeBytes,
      maxAuthors: cfp.maxAuthors,
      paperTypes: cfp.paperTypes,
      formattingInstructions: cfp.formattingInstructions,
    },
  };
};

const toConferenceDto = (conference: LoadedConference): ConferenceDto => ({
  id: conference.id,
  name: conference.name,
  acronym: conference.acronym,
  description: conference.description,
  venue: conference.venue,
  website: conference.website,
  contactEmail: conference.contactEmail,
  year: conference.year,
  dates: conference.dates,
  status: conference.status,
  requesterId: conference.requesterId,
  requesterName: conference.requester.name,
  requesterEmail: conference.requester.email,
  chairId: conference.chairId,
  chairName: conference.chair?.name ?? null,
  chairEmail: conference.chair?.email ?? null,
  submittedAt: conference.submittedAt.toISOString(),
  approvedAt: conference.approvedAt?.toISOString() ?? null,
  rejectionReason: conference.rejectionReason,
  createdAt: conference.createdAt.toISOString(),
  updatedAt: conference.updatedAt.toISOString(),
  myRoles: conference.memberships.flatMap((membership) =>
    membership.status === MembershipStatus.ACTIVE ? membership.roles.map((role) => role.role) : []
  ),
  tracks: conference.tracks.map((track) => ({
    id: track.id,
    name: track.name,
    description: track.description,
    topics: track.topics,
    sortOrder: track.sortOrder,
  })),
  cfp: toCfpDto(conference.cfp),
  approvalEvents: conference.approvalEvents.map((event) => ({
    id: event.id,
    decision: event.decision,
    reason: event.reason,
    actorId: event.actorId,
    actorName: event.actor.name,
    createdAt: event.createdAt.toISOString(),
  })),
});

const toMembershipDto = (
  membership: Prisma.ConferenceMembershipGetPayload<{
    include: { roles: true; user: { select: { name: true; email: true; affiliation: true } } };
  }>
): MembershipDto => ({
  id: membership.id,
  userId: membership.userId,
  conferenceId: membership.conferenceId,
  status: membership.status,
  roles: membership.roles.map((entry) => entry.role),
  createdAt: membership.createdAt.toISOString(),
  userName: membership.user.name,
  userEmail: membership.user.email,
  userAffiliation: membership.user.affiliation,
});

const toInvitationDto = (
  invitation: Prisma.ReviewerInvitationGetPayload<Record<string, never>>
): InvitationDto => ({
  id: invitation.id,
  conferenceId: invitation.conferenceId,
  email: invitation.email,
  name: invitation.name,
  status: invitation.status,
  invitedAt: invitation.createdAt.toISOString(),
  expiresAt: invitation.expiresAt.toISOString(),
  respondedAt: invitation.respondedAt?.toISOString() ?? null,
  declineReason: invitation.declineReason,
  acceptedById: invitation.acceptedById,
});

const toNotificationDto = (
  notification: Prisma.NotificationGetPayload<Record<string, never>>
): NotificationDto => ({
  id: notification.id,
  userId: notification.userId,
  conferenceId: notification.conferenceId,
  type: notification.type,
  title: notification.title,
  message: notification.message,
  link: notification.link,
  read: Boolean(notification.readAt),
  createdAt: notification.createdAt.toISOString(),
});

export const createConferenceService = ({
  config,
  prisma,
  logger,
  mailer,
}: ConferenceDependencies) => {
  const audit = async (
    actor: UserWithRoles,
    action: string,
    context: ActionContext,
    metadata: Record<string, string | number | boolean | null>,
    conferenceId?: string
  ) => {
    await writeAuditLog(
      { prisma, logger, authSecret: config.authSecret },
      {
        actorId: actor.id,
        actorEmail: actor.email,
        action,
        ipHash: hashIpAddress(config.authSecret, context.ip),
        userAgent: sanitizeUserAgent(context.userAgent),
        metadata,
      }
    );
    try {
      await prisma.activityEvent.create({
        data: {
          actorId: actor.id,
          conferenceId: conferenceId ?? null,
          type: 'approval',
          description: String(metadata.description ?? action),
        },
      });
    } catch (error) {
      logger.warn(
        { errorName: error instanceof Error ? error.name : 'UnknownError' },
        'Activity event persistence failed'
      );
    }
  };

  const notify = async (
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      conferenceId?: string;
      type: NotificationType;
      title: string;
      message: string;
      link: string;
    }
  ) => {
    await tx.notification.create({
      data: {
        userId: input.userId,
        conferenceId: input.conferenceId ?? null,
        type: input.type,
        title: shortText(input.title, 200),
        message: shortText(input.message),
        link: shortText(input.link, 500),
      },
    });
  };

  const sendEmail = async (
    input: Omit<Parameters<typeof sendTransactionalEmail>[0], 'prisma' | 'mailer' | 'logger'>
  ) => {
    await sendTransactionalEmail({ prisma, logger, mailer, ...input });
  };

  const loadConference = async (conferenceId: string, actorId: string) => {
    const conference = await prisma.conference.findUnique({
      where: { id: conferenceId },
      include: conferenceInclude(actorId),
    });
    if (!conference) {
      throw new AppError(404, 'CONFERENCE_NOT_FOUND', 'Conference not found.');
    }
    return conference;
  };

  const listConferences = async (actor: UserWithRoles): Promise<ConferenceDto[]> => {
    const where: Prisma.ConferenceWhereInput = isSystemAdmin(actor)
      ? {}
      : {
          OR: [
            { status: { notIn: [ConferenceStatus.PENDING_APPROVAL, ConferenceStatus.REJECTED] } },
            { requesterId: actor.id },
          ],
        };
    const rows = await prisma.conference.findMany({
      where,
      include: conferenceInclude(actor.id),
      orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toConferenceDto);
  };

  const getConference = async (
    actor: UserWithRoles,
    conferenceId: string
  ): Promise<ConferenceDto> => {
    await requireConferenceAccess(prisma, actor, conferenceId);
    const conference = await loadConference(conferenceId, actor.id);
    const dto = toConferenceDto(conference);
    if (isSystemAdmin(actor) || (await isChairOf(prisma, actor, conferenceId))) {
      const [memberships, invitations] = await Promise.all([
        prisma.conferenceMembership.findMany({
          where: { conferenceId },
          include: {
            roles: true,
            user: { select: { name: true, email: true, affiliation: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.reviewerInvitation.findMany({
          where: { conferenceId },
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      dto.memberships = memberships.map(toMembershipDto);
      dto.invitations = invitations.map(toInvitationDto);
    }
    return dto;
  };

  const createConference = async (
    actor: UserWithRoles,
    input: CreateConferenceInput,
    context: ActionContext
  ): Promise<ConferenceDto> => {
    requireVerifiedEmail(actor);
    if (isSystemAdmin(actor)) {
      throw new AppError(403, 'FORBIDDEN', 'Administrators cannot submit conference proposals.');
    }

    const duplicate = await prisma.conference.findUnique({
      where: { acronym_year: { acronym: input.acronym.toUpperCase(), year: input.year } },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppError(409, 'DUPLICATE_CONFERENCE', 'A conference with this acronym and year already exists.');
    }

    const deadlines = input.cfp?.deadlines;
    const trackNames = Array.from(new Set(input.tracks.map((track) => track.trim())));

    const created = await prisma.conference.create({
      data: {
        name: input.name,
        acronym: input.acronym.toUpperCase(),
        description: input.description ?? '',
        venue: input.venue ?? '',
        website: input.website ?? '',
        contactEmail: input.contactEmail,
        year: input.year,
        dates: input.dates ?? '',
        status: ConferenceStatus.PENDING_APPROVAL,
        requesterId: actor.id,
        tracks: {
          create: trackNames.map((name, index) => ({ name, sortOrder: index })),
        },
        ...(deadlines && input.cfp
          ? {
              cfp: {
                create: {
                  guidelines: input.cfp.guidelines ?? '',
                  published: false,
                  submissionDeadline: parseDeadline(deadlines.submission),
                  biddingDeadline: parseDeadline(deadlines.bidding),
                  reviewDeadline: parseDeadline(deadlines.review),
                  notificationDeadline: parseDeadline(deadlines.notification),
                  cameraReadyDeadline: parseDeadline(deadlines.cameraReady),
                  allowedFileTypes: input.cfp.rules.allowedFileTypes,
                  maxFileSizeBytes: input.cfp.rules.maxFileSizeBytes,
                  maxAuthors: input.cfp.rules.maxAuthors,
                  paperTypes: input.cfp.rules.paperTypes,
                  formattingInstructions: input.cfp.rules.formattingInstructions,
                },
              },
            }
          : {}),
      },
      include: conferenceInclude(actor.id),
    });

    const admins = await prisma.user.findMany({
      where: {
        deletedAt: null,
        systemRoles: { some: { role: SystemRole.ADMIN } },
      },
      select: { id: true, name: true, email: true },
    });

    await prisma.$transaction(async (tx) => {
      for (const admin of admins) {
        await notify(tx, {
          userId: admin.id,
          conferenceId: created.id,
          type: NotificationType.SYSTEM,
          title: 'New Conference Awaiting Administrator Approval',
          message: `${created.name} (${created.acronym}) was submitted by ${actor.name} and requires verification.`,
          link: '/admin/conferences',
        });
      }
    });

    for (const admin of admins) {
      await sendEmail({
        userId: admin.id,
        conferenceId: created.id,
        to: admin.email,
        type: EmailType.SYSTEM,
        templateKey: 'conference_proposal_pending',
        subject: `[AICMS] New Conference Proposal Submitted: ${created.acronym}`,
        text: [
          `Hello ${admin.name},`,
          '',
          `${actor.name} (${actor.email}) submitted a new conference proposal:`,
          `${created.name} (${created.acronym} ${created.year})`,
          `Venue: ${created.venue || 'Not specified'}`,
          `Dates: ${created.dates || 'Not specified'}`,
          '',
          `Review it in the Administrator approval queue: ${config.appUrl}/#/admin/conferences`,
        ].join('\n'),
      });
    }

    await audit(
      actor,
      'CONFERENCE_PROPOSED',
      context,
      {
        conferenceId: created.id,
        acronym: created.acronym,
        year: created.year,
        description: `Conference proposal ${created.name} (${created.acronym}) submitted for Admin approval`,
      },
      created.id
    );

    return toConferenceDto(created);
  };

  const updateCfp = async (
    actor: UserWithRoles,
    conferenceId: string,
    input: UpdateCfpInput,
    context: ActionContext
  ): Promise<ConferenceDto> => {
    await requireConferenceAccess(prisma, actor, conferenceId);
    const existing = await loadConference(conferenceId, actor.id);
    if (!isApprovedConference(existing.status)) {
      throw new AppError(409, 'CONFERENCE_NOT_ACTIVE', 'CFP can only be published for an approved conference.');
    }
    await requireConferenceChair(prisma, actor, conferenceId);
    const { cfp } = input;
    const trackNames = Array.from(new Set(input.tracks.map((track) => track.trim())));
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.conferenceTrack.deleteMany({ where: { conferenceId } });
      await tx.conferenceTrack.createMany({
        data: trackNames.map((name, index) => ({
          conferenceId,
          name,
          sortOrder: index,
        })),
      });

      const cfpData = {
        guidelines: cfp.guidelines ?? '',
        published: true,
        publishedAt: existing.cfp?.publishedAt ?? now,
        submissionDeadline: parseDeadline(cfp.deadlines.submission),
        biddingDeadline: parseDeadline(cfp.deadlines.bidding),
        reviewDeadline: parseDeadline(cfp.deadlines.review),
        notificationDeadline: parseDeadline(cfp.deadlines.notification),
        cameraReadyDeadline: parseDeadline(cfp.deadlines.cameraReady),
        allowedFileTypes: cfp.rules.allowedFileTypes,
        maxFileSizeBytes: cfp.rules.maxFileSizeBytes,
        maxAuthors: cfp.rules.maxAuthors,
        paperTypes: cfp.rules.paperTypes,
        formattingInstructions: cfp.rules.formattingInstructions,
      };
      await tx.callForPapers.upsert({
        where: { conferenceId },
        create: { conferenceId, ...cfpData },
        update: cfpData,
      });

      const activeReviewers = await tx.conferenceMembership.findMany({
        where: {
          conferenceId,
          status: MembershipStatus.ACTIVE,
          roles: { some: { role: ConferenceRole.REVIEWER } },
        },
        select: { userId: true },
      });
      for (const reviewer of activeReviewers) {
        await notify(tx, {
          userId: reviewer.userId,
          conferenceId,
          type: NotificationType.SYSTEM,
          title: `CFP Updated: ${existing.acronym}`,
          message: `The Program Chair published updated tracks and deadlines for ${existing.name}.`,
          link: '/reviewer/dashboard',
        });
      }
    });

    await audit(
      actor,
      'CFP_PUBLISHED',
      context,
      {
        conferenceId,
        tracks: trackNames.length,
        description: `Chair published updated Call for Papers for ${existing.acronym} (${trackNames.length} tracks)`,
      },
      conferenceId
    );

    return toConferenceDto(await loadConference(conferenceId, actor.id));
  };

  const approveConference = async (
    actor: UserWithRoles,
    conferenceId: string,
    context: ActionContext
  ): Promise<ConferenceDto> => {
    requireSystemAdmin(actor);
    const existing = await loadConference(conferenceId, actor.id);
    if (existing.status !== ConferenceStatus.PENDING_APPROVAL) {
      throw new AppError(409, 'INVALID_CONFERENCE_STATE', 'Only pending proposals can be approved.');
    }
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.conference.update({
        where: { id: conferenceId },
        data: { status: ConferenceStatus.ACTIVE, chairId: existing.requesterId, approvedAt: now },
      });
      await tx.conferenceApproval.create({
        data: {
          conferenceId,
          actorId: actor.id,
          decision: ApprovalDecision.APPROVED,
        },
      });
      const membership = await tx.conferenceMembership.upsert({
        where: {
          userId_conferenceId: { userId: existing.requesterId, conferenceId },
        },
        create: {
          userId: existing.requesterId,
          conferenceId,
          status: MembershipStatus.ACTIVE,
          roles: { create: [{ role: ConferenceRole.CHAIR }] },
        },
        update: { status: MembershipStatus.ACTIVE },
      });
      await tx.conferenceRoleAssignment.upsert({
        where: { membershipId_role: { membershipId: membership.id, role: ConferenceRole.CHAIR } },
        create: { membershipId: membership.id, role: ConferenceRole.CHAIR },
        update: {},
      });
      await notify(tx, {
        userId: existing.requesterId,
        conferenceId,
        type: NotificationType.SYSTEM,
        title: `Conference Approved: ${existing.acronym}`,
        message: `Your conference "${existing.name}" was approved. The Chair role is now available in your workspace.`,
        link: '/requests',
      });
    });

    await sendEmail({
      userId: existing.requesterId,
      conferenceId,
      to: existing.requester.email,
      type: EmailType.SYSTEM,
      templateKey: 'conference_approved',
      subject: `[AICMS] Conference Approved: ${existing.name} (${existing.acronym})`,
      text: [
        `Hello ${existing.requester.name},`,
        '',
        `Your conference "${existing.name}" (${existing.acronym} ${existing.year}) was approved by a System Administrator.`,
        'The Chair role for this conference is now available in your workspace.',
        `Open your requests: ${config.appUrl}/#/requests`,
      ].join('\n'),
    });

    await audit(
      actor,
      'ADMIN_APPROVE_CONFERENCE',
      context,
      {
        conferenceId,
        acronym: existing.acronym,
        description: `Administrator approved conference ${existing.name} (${existing.acronym}) and granted Chair to the requester`,
      },
      conferenceId
    );

    return toConferenceDto(await loadConference(conferenceId, actor.id));
  };

  const rejectConference = async (
    actor: UserWithRoles,
    conferenceId: string,
    reason: string,
    context: ActionContext
  ): Promise<ConferenceDto> => {
    requireSystemAdmin(actor);
    const existing = await loadConference(conferenceId, actor.id);
    if (existing.status !== ConferenceStatus.PENDING_APPROVAL) {
      throw new AppError(409, 'INVALID_CONFERENCE_STATE', 'Only pending proposals can be rejected.');
    }
    const cleanReason = reason.trim();

    await prisma.$transaction(async (tx) => {
      await tx.conference.update({
        where: { id: conferenceId },
        data: { status: ConferenceStatus.REJECTED, rejectionReason: cleanReason },
      });
      await tx.conferenceApproval.create({
        data: {
          conferenceId,
          actorId: actor.id,
          decision: ApprovalDecision.REJECTED,
          reason: cleanReason,
        },
      });
      await notify(tx, {
        userId: existing.requesterId,
        conferenceId,
        type: NotificationType.SYSTEM,
        title: `Conference Proposal Declined: ${existing.acronym}`,
        message: `Your conference proposal was declined by the Administrator. Reason: ${cleanReason}`,
        link: '/requests',
      });
    });

    await sendEmail({
      userId: existing.requesterId,
      conferenceId,
      to: existing.requester.email,
      type: EmailType.SYSTEM,
      templateKey: 'conference_rejected',
      subject: `[AICMS] Notice regarding Conference Proposal: ${existing.acronym}`,
      text: [
        `Hello ${existing.requester.name},`,
        '',
        `Your conference proposal for "${existing.name}" (${existing.acronym}) was declined.`,
        `Reason: ${cleanReason}`,
        '',
        'No Chair role was granted for this proposal.',
        `View your requests: ${config.appUrl}/#/requests`,
      ].join('\n'),
    });

    await audit(
      actor,
      'ADMIN_REJECT_CONFERENCE',
      context,
      {
        conferenceId,
        acronym: existing.acronym,
        reason: cleanReason,
        description: `Administrator rejected conference ${existing.acronym}`,
      },
      conferenceId
    );

    return toConferenceDto(await loadConference(conferenceId, actor.id));
  };

  const listMemberships = async (
    actor: UserWithRoles,
    conferenceId: string
  ): Promise<MembershipDto[]> => {
    await loadConference(conferenceId, actor.id);
    if (!isSystemAdmin(actor) && !(await isChairOf(prisma, actor, conferenceId))) {
      throw new AppError(403, 'FORBIDDEN', 'Conference Chair privileges are required.');
    }
    const rows = await prisma.conferenceMembership.findMany({
      where: { conferenceId },
      include: {
        roles: true,
        user: { select: { name: true, email: true, affiliation: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toMembershipDto);
  };

  const grantMembershipRole = async (
    actor: UserWithRoles,
    conferenceId: string,
    input: { userId: string; roles: ConferenceRole[] },
    context: ActionContext
  ): Promise<MembershipDto> => {
    await requireConferenceChair(prisma, actor, conferenceId);
    const target = await prisma.user.findUnique({ where: { id: input.userId } });
    if (!target || target.deletedAt || !target.emailVerifiedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Verified user not found.');
    }

    const membership = await prisma.$transaction(async (tx) => {
      const existing = await tx.conferenceMembership.findUnique({
        where: { userId_conferenceId: { userId: target.id, conferenceId } },
      });
      const record =
        existing ??
        (await tx.conferenceMembership.create({
          data: {
            userId: target.id,
            conferenceId,
            status: MembershipStatus.ACTIVE,
          },
        }));
      await tx.conferenceMembership.update({
        where: { id: record.id },
        data: { status: MembershipStatus.ACTIVE },
      });
      for (const role of input.roles) {
        await tx.conferenceRoleAssignment.upsert({
          where: { membershipId_role: { membershipId: record.id, role } },
          create: { membershipId: record.id, role },
          update: {},
        });
      }
      if (input.roles.includes(ConferenceRole.REVIEWER)) {
        await tx.reviewerProfile.upsert({
          where: { userId_conferenceId: { userId: target.id, conferenceId } },
          create: { userId: target.id, conferenceId },
          update: {},
        });
      }
      return tx.conferenceMembership.findUniqueOrThrow({
        where: { id: record.id },
        include: {
          roles: true,
          user: { select: { name: true, email: true, affiliation: true } },
        },
      });
    });

    await notify(
      prisma,
      {
        userId: target.id,
        conferenceId,
        type: NotificationType.SYSTEM,
        title: 'Conference Role Granted',
        message: `You were granted ${input.roles.join(', ')} access for this conference.`,
        link: '/author/dashboard',
      }
    );

    await audit(
      actor,
      'CONFERENCE_ROLE_GRANTED',
      context,
      {
        conferenceId,
        targetUserId: target.id,
        roles: input.roles.join(','),
        description: `Granted ${input.roles.join(', ')} role to ${target.email}`,
      },
      conferenceId
    );

    return toMembershipDto(membership);
  };

  const listUsers = async (query: string): Promise<Array<Pick<AuthUserDto, 'id' | 'name' | 'email' | 'affiliation' | 'country'>>> => {
    const rows = await prisma.user.findMany({
      where: {
        deletedAt: null,
        emailVerifiedAt: { not: null },
        OR: [
          { name: { contains: query, mode: 'insensitive' } },
          { email: { contains: query, mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        affiliation: true,
        country: true,
      },
      orderBy: { name: 'asc' },
      take: 20,
    });
    return rows;
  };

  const toAssignmentDto = (assignment: {
    id: string;
    paperId: string;
    reviewerId: string;
    status: AssignmentStatus;
    assignedById: string;
    assignedAt: Date;
    conflictOverridden: boolean;
    conflictReason: string | null;
  }) => ({
    id: assignment.id,
    paperId: assignment.paperId,
    reviewerId: assignment.reviewerId,
    status: assignment.status,
    assignedBy: assignment.assignedById,
    assignedAt: assignment.assignedAt.toISOString(),
    conflictOverridden: assignment.conflictOverridden,
    conflictReason: assignment.conflictReason,
  });

  const listConferenceAssignments = async (actor: UserWithRoles, conferenceId: string) => {
    await requireConferenceChair(prisma, actor, conferenceId);
    const assignments = await prisma.assignment.findMany({
      where: { paper: { conferenceId }, status: { not: AssignmentStatus.CANCELLED } },
      orderBy: { assignedAt: 'desc' },
    });
    return assignments.map(toAssignmentDto);
  };

  const createReviewerAssignment = async (
    actor: UserWithRoles,
    conferenceId: string,
    input: {
      paperId: string;
      reviewerId: string;
      conflictOverridden?: boolean;
      conflictReason?: string;
    },
    context: ActionContext
  ) => {
    await requireConferenceChair(prisma, actor, conferenceId);
    const paper = await prisma.paper.findUnique({
      where: { id: input.paperId },
      select: { id: true, conferenceId: true, reference: true },
    });
    if (!paper || paper.conferenceId !== conferenceId) {
      throw new AppError(404, 'PAPER_NOT_FOUND', 'Paper not found in this conference.');
    }

    const membership = await getActiveMembership(prisma, input.reviewerId, conferenceId);
    if (
      !membership ||
      membership.status !== MembershipStatus.ACTIVE ||
      !hasConferenceRole(membership.roles, ConferenceRole.REVIEWER)
    ) {
      throw new AppError(409, 'REVIEWER_NOT_ACTIVE', 'The selected user is not an active Reviewer in this conference.');
    }

    const now = new Date();
    const assignment = await prisma.$transaction(async (tx) => {
      const saved = await tx.assignment.upsert({
        where: { paperId_reviewerId: { paperId: paper.id, reviewerId: input.reviewerId } },
        create: {
          paperId: paper.id,
          reviewerId: input.reviewerId,
          assignedById: actor.id,
          status: AssignmentStatus.ASSIGNED,
          conflictOverridden: input.conflictOverridden ?? false,
          conflictReason: input.conflictReason?.trim() || null,
          assignedAt: now,
        },
        update: {
          assignedById: actor.id,
          status: AssignmentStatus.ASSIGNED,
          conflictOverridden: input.conflictOverridden ?? false,
          conflictReason: input.conflictReason?.trim() || null,
          assignedAt: now,
        },
      });
      await notify(tx, {
        userId: input.reviewerId,
        conferenceId,
        type: NotificationType.ASSIGNMENT,
        title: `New Assignment: ${paper.reference}`,
        message: `You have been assigned to review paper ${paper.reference}.`,
        link: `/reviewer/papers/${paper.id}/summary`,
      });
      return saved;
    });

    await audit(
      actor,
      'REVIEWER_ASSIGNED',
      context,
      {
        conferenceId,
        paperId: paper.id,
        reviewerId: input.reviewerId,
        conflictOverridden: input.conflictOverridden ?? false,
        description: `Assigned reviewer ${input.reviewerId} to ${paper.reference}`,
      },
      conferenceId
    );
    return toAssignmentDto(assignment);
  };

  const cancelReviewerAssignment = async (
    actor: UserWithRoles,
    conferenceId: string,
    assignmentId: string,
    context: ActionContext
  ) => {
    await requireConferenceChair(prisma, actor, conferenceId);
    const existing = await prisma.assignment.findFirst({
      where: { id: assignmentId, paper: { conferenceId } },
    });
    if (!existing) throw new AppError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    const assignment = await prisma.assignment.update({
      where: { id: existing.id },
      data: { status: AssignmentStatus.CANCELLED },
    });
    await audit(
      actor,
      'REVIEWER_ASSIGNMENT_CANCELLED',
      context,
      {
        conferenceId,
        paperId: assignment.paperId,
        reviewerId: assignment.reviewerId,
        description: `Cancelled reviewer assignment for paper ${assignment.paperId}`,
      },
      conferenceId
    );
    return toAssignmentDto(assignment);
  };

  const createReviewerInvitation = async (
    actor: UserWithRoles,
    conferenceId: string,
    input: { email: string; name?: string },
    context: ActionContext
  ): Promise<InvitationDto> => {
    await requireConferenceChair(prisma, actor, conferenceId);
    const conference = await loadConference(conferenceId, actor.id);
    if (!isApprovedConference(conference.status)) {
      throw new AppError(409, 'CONFERENCE_NOT_ACTIVE', 'Invitations require an approved conference.');
    }
    const email = input.email.trim().toLowerCase();

    const existingPending = await prisma.reviewerInvitation.findFirst({
      where: { conferenceId, email, status: InvitationStatus.PENDING, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (existingPending) {
      throw new AppError(409, 'INVITATION_ALREADY_PENDING', 'An active invitation already exists for this address.');
    }

    const invitee = await prisma.user.findUnique({ where: { email } });
    if (invitee?.emailVerifiedAt) {
      const membership = await getActiveMembership(prisma, invitee.id, conferenceId);
      if (
        membership &&
        membership.status === MembershipStatus.ACTIVE &&
        hasConferenceRole(membership.roles, ConferenceRole.REVIEWER)
      ) {
        throw new AppError(409, 'ALREADY_REVIEWER', 'This user is already an active Reviewer for the conference.');
      }
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);

    const invitation = await prisma.$transaction(async (tx) => {
      const created = await tx.reviewerInvitation.create({
        data: {
          conferenceId,
          email,
          name: input.name?.trim() || null,
          invitedById: actor.id,
          tokenHash,
          expiresAt,
          status: InvitationStatus.PENDING,
        },
      });
      if (invitee?.emailVerifiedAt) {
        const existing = await tx.conferenceMembership.findUnique({
          where: { userId_conferenceId: { userId: invitee.id, conferenceId } },
          include: { roles: true },
        });
        if (!existing) {
          const membership = await tx.conferenceMembership.create({
            data: {
              userId: invitee.id,
              conferenceId,
              status: MembershipStatus.INVITED,
              roles: { create: [{ role: ConferenceRole.REVIEWER }] },
            },
          });
          await tx.reviewerProfile.upsert({
            where: { userId_conferenceId: { userId: invitee.id, conferenceId } },
            create: { userId: invitee.id, conferenceId },
            update: {},
          });
          await notify(tx, {
            userId: invitee.id,
            conferenceId,
            type: NotificationType.INVITATION,
            title: `Reviewer Invitation: ${conference.acronym}`,
            message: `You have been invited to join the Program Committee for ${conference.name}.`,
            link: '/reviewer/invitations',
          });
          void membership;
        } else if (existing.status !== MembershipStatus.ACTIVE) {
          await tx.conferenceMembership.update({
            where: { id: existing.id },
            data: { status: MembershipStatus.INVITED },
          });
          await tx.conferenceRoleAssignment.upsert({
            where: { membershipId_role: { membershipId: existing.id, role: ConferenceRole.REVIEWER } },
            create: { membershipId: existing.id, role: ConferenceRole.REVIEWER },
            update: {},
          });
          await notify(tx, {
            userId: invitee.id,
            conferenceId,
            type: NotificationType.INVITATION,
            title: `Reviewer Invitation: ${conference.acronym}`,
            message: `You have been invited to join the Program Committee for ${conference.name}.`,
            link: '/reviewer/invitations',
          });
        }
      }
      return created;
    });

    const link = `${config.appUrl}/#/invite/${encodeURIComponent(rawToken)}`;
    await sendEmail({
      conferenceId,
      to: email,
      type: EmailType.INVITATION,
      templateKey: 'reviewer_invitation',
      subject: `Invitation to Program Committee - ${conference.name}`,
      text: [
        `Dear ${input.name?.trim() || 'Colleague'},`,
        '',
        `You have been invited by ${actor.name} to join the Program Committee for ${conference.name} (${conference.acronym} ${conference.year}).`,
        '',
        `Accept or decline using this link: ${link}`,
        '',
        `This invitation expires in ${INVITATION_TTL_DAYS} days and requires signing in with the invited e-mail address.`,
      ].join('\n'),
    });

    await audit(
      actor,
      'REVIEWER_INVITED',
      context,
      {
        conferenceId,
        invitationId: invitation.id,
        email,
        description: `Dispatched reviewer invitation to ${email} for ${conference.acronym}`,
      },
      conferenceId
    );

    return toInvitationDto(invitation);
  };

  const listMyInvitations = async (
    actor: UserWithRoles
  ): Promise<Array<InvitationDto & { conferenceAcronym: string; conferenceName: string; conferenceYear: number }>> => {
    const rows = await prisma.reviewerInvitation.findMany({
      where: { email: actor.email.toLowerCase() },
      include: { conference: { select: { acronym: true, name: true, year: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      ...toInvitationDto(row),
      conferenceAcronym: row.conference.acronym,
      conferenceName: row.conference.name,
      conferenceYear: row.conference.year,
    }));
  };

  const listConferenceInvitations = async (
    actor: UserWithRoles,
    conferenceId: string
  ): Promise<InvitationDto[]> => {
    await loadConference(conferenceId, actor.id);
    if (!isSystemAdmin(actor) && !(await isChairOf(prisma, actor, conferenceId))) {
      throw new AppError(403, 'FORBIDDEN', 'Conference Chair privileges are required.');
    }
    const rows = await prisma.reviewerInvitation.findMany({
      where: { conferenceId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toInvitationDto);
  };

  const getInvitationByToken = async (
    actor: UserWithRoles | null,
    rawToken: string
  ): Promise<PublicInvitationDto> => {
    const invitation = await prisma.reviewerInvitation.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
      include: {
        conference: { select: { name: true, acronym: true, year: true, cfp: true } },
        invitedBy: { select: { name: true } },
      },
    });
    if (!invitation) {
      throw new AppError(404, 'INVITATION_INVALID', 'This invitation link is not valid.');
    }
    if (
      invitation.status !== InvitationStatus.PENDING ||
      invitation.expiresAt <= new Date()
    ) {
      throw new AppError(410, 'INVITATION_UNAVAILABLE', 'This invitation has expired or already been answered.');
    }
    if (actor && actor.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new AppError(403, 'INVITATION_EMAIL_MISMATCH', 'Sign in with the e-mail address this invitation was sent to.');
    }
    return {
      id: invitation.id,
      conferenceId: invitation.conferenceId,
      conferenceName: invitation.conference.name,
      conferenceAcronym: invitation.conference.acronym,
      conferenceYear: invitation.conference.year,
      reviewDeadline: dateOnly(invitation.conference.cfp?.reviewDeadline ?? null),
      email: invitation.email,
      name: invitation.name,
      status: invitation.status,
      invitedAt: invitation.createdAt.toISOString(),
      expiresAt: invitation.expiresAt.toISOString(),
      invitedByName: invitation.invitedBy.name,
    };
  };

  const respondToInvitation = async (
    actor: UserWithRoles,
    input: { token?: string; invitationId?: string; decision: 'ACCEPTED' | 'DECLINED'; declineReason?: string },
    context: ActionContext
  ): Promise<InvitationDto> => {
    requireVerifiedEmail(actor);
    if (!input.token && !input.invitationId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'An invitation token or identifier is required.');
    }

    const invitation = input.token
      ? await prisma.reviewerInvitation.findUnique({
          where: { tokenHash: sha256Hex(input.token) },
          include: { conference: { select: { acronym: true, chairId: true } } },
        })
      : await prisma.reviewerInvitation.findUnique({
          where: { id: input.invitationId! },
          include: { conference: { select: { acronym: true, chairId: true } } },
        });

    if (!invitation || invitation.email.toLowerCase() !== actor.email.toLowerCase()) {
      throw new AppError(404, 'INVITATION_INVALID', 'Invitation not found for this account.');
    }
    if (invitation.status !== InvitationStatus.PENDING || invitation.expiresAt <= new Date()) {
      throw new AppError(410, 'INVITATION_UNAVAILABLE', 'This invitation has expired or already been answered.');
    }

    const accepted = input.decision === 'ACCEPTED';
    const declineReason = accepted ? null : shortText(input.declineReason, 1000) || null;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.reviewerInvitation.updateMany({
        where: { id: invitation.id, status: InvitationStatus.PENDING, expiresAt: { gt: now } },
        data: {
          status: accepted ? InvitationStatus.ACCEPTED : InvitationStatus.DECLINED,
          respondedAt: now,
          declineReason,
          acceptedById: accepted ? actor.id : null,
        },
      });
      if (claimed.count !== 1) {
        throw new AppError(410, 'INVITATION_UNAVAILABLE', 'This invitation has already been answered.');
      }

      const existing = await tx.conferenceMembership.findUnique({
        where: { userId_conferenceId: { userId: actor.id, conferenceId: invitation.conferenceId } },
        include: { roles: true },
      });

      if (accepted) {
        const membership =
          existing ??
          (await tx.conferenceMembership.create({
            data: {
              userId: actor.id,
              conferenceId: invitation.conferenceId,
              status: MembershipStatus.ACTIVE,
            },
          }));
        await tx.conferenceMembership.update({
          where: { id: membership.id },
          data: { status: MembershipStatus.ACTIVE },
        });
        await tx.conferenceRoleAssignment.upsert({
          where: { membershipId_role: { membershipId: membership.id, role: ConferenceRole.REVIEWER } },
          create: { membershipId: membership.id, role: ConferenceRole.REVIEWER },
          update: {},
        });
        await tx.reviewerProfile.upsert({
          where: { userId_conferenceId: { userId: actor.id, conferenceId: invitation.conferenceId } },
          create: { userId: actor.id, conferenceId: invitation.conferenceId },
          update: {},
        });
      } else if (existing && existing.status === MembershipStatus.INVITED) {
        // Never downgrade an already Active membership when declining an invite.
        await tx.conferenceMembership.update({
          where: { id: existing.id },
          data: { status: MembershipStatus.DECLINED },
        });
      }

      const chairId = invitation.conference.chairId ?? invitation.invitedById;
      if (chairId && chairId !== actor.id) {
        await notify(tx, {
          userId: chairId,
          conferenceId: invitation.conferenceId,
          type: NotificationType.INVITATION,
          title: `Reviewer Invitation ${accepted ? 'Accepted' : 'Declined'}`,
          message: accepted
            ? `${actor.name} (${actor.email}) accepted the invitation and joined as an Active Reviewer.`
            : `${actor.name} (${actor.email}) declined the invitation.${declineReason ? ` Reason: ${declineReason}` : ''}`,
          link: '/chair/committee',
        });
      }

      return tx.reviewerInvitation.findUniqueOrThrow({ where: { id: invitation.id } });
    });

    await audit(
      actor,
      accepted ? 'ACCEPT_REVIEWER_INVITATION' : 'DECLINE_REVIEWER_INVITATION',
      context,
      {
        conferenceId: invitation.conferenceId,
        invitationId: invitation.id,
        ...(declineReason ? { reason: declineReason } : {}),
        description: `Reviewer ${actor.email} ${accepted ? 'accepted' : 'declined'} invitation for ${invitation.conference.acronym}`,
      },
      invitation.conferenceId
    );

    return toInvitationDto(updated);
  };

  const listMyMemberships = async (actor: UserWithRoles) => {
    const rows = await prisma.conferenceMembership.findMany({
      where: { userId: actor.id, status: { in: [MembershipStatus.ACTIVE, MembershipStatus.INVITED] } },
      include: {
        roles: true,
        conference: { select: { id: true, name: true, acronym: true, year: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      conferenceId: row.conferenceId,
      status: row.status,
      roles: row.roles.map((entry) => entry.role),
      createdAt: row.createdAt.toISOString(),
      conference: {
        id: row.conference.id,
        name: row.conference.name,
        acronym: row.conference.acronym,
        year: row.conference.year,
        status: row.conference.status,
      },
    }));
  };

  const listMyNotifications = async (
    actor: UserWithRoles
  ): Promise<NotificationDto[]> => {
    const rows = await prisma.notification.findMany({
      where: { userId: actor.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map(toNotificationDto);
  };

  const markNotificationRead = async (actor: UserWithRoles, id: string): Promise<NotificationDto> => {
    const existing = await prisma.notification.findFirst({ where: { id, userId: actor.id } });
    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
    }
    const updated = existing.readAt
      ? existing
      : await prisma.notification.update({
          where: { id },
          data: { readAt: new Date() },
        });
    return toNotificationDto(updated);
  };

  const markAllNotificationsRead = async (actor: UserWithRoles): Promise<{ updatedCount: number }> => {
    const result = await prisma.notification.updateMany({
      where: { userId: actor.id, readAt: null },
      data: { readAt: new Date() },
    });
    return { updatedCount: result.count };
  };

  return {
    listConferences,
    getConference,
    createConference,
    updateCfp,
    approveConference,
    rejectConference,
    listMemberships,
    grantMembershipRole,
    listUsers,
    listConferenceAssignments,
    createReviewerAssignment,
    cancelReviewerAssignment,
    createReviewerInvitation,
    listMyInvitations,
    listConferenceInvitations,
    getInvitationByToken,
    respondToInvitation,
    listMyMemberships,
    listMyNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  };
};

export type ConferenceService = ReturnType<typeof createConferenceService>;
