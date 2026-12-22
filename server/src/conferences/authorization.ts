import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { ConferenceRole, ConferenceStatus, MembershipStatus, SystemRole } from '../generated/prisma/enums.js';
import { AppError } from '../http/errors.js';
import type { UserWithRoles } from '../auth/authService.js';

type Db = PrismaClient | Prisma.TransactionClient;

export const isSystemAdmin = (user: UserWithRoles): boolean =>
  user.systemRoles.some((entry) => entry.role === SystemRole.ADMIN);

export const requireVerifiedEmail = (user: UserWithRoles): void => {
  if (!user.emailVerifiedAt) {
    throw new AppError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Verify your e-mail address before performing this action.'
    );
  }
};

export const requireSystemAdmin = (user: UserWithRoles): void => {
  requireVerifiedEmail(user);
  if (!isSystemAdmin(user)) {
    throw new AppError(403, 'FORBIDDEN', 'System Administrator privileges are required.');
  }
};

export const isApprovedConference = (status: ConferenceStatus): boolean =>
  status !== ConferenceStatus.PENDING_APPROVAL && status !== ConferenceStatus.REJECTED;

export const getActiveMembership = async (
  db: Db,
  userId: string,
  conferenceId: string
) => {
  return db.conferenceMembership.findUnique({
    where: { userId_conferenceId: { userId, conferenceId } },
    include: { roles: true },
  });
};

export const hasConferenceRole = (
  roles: Array<{ role: ConferenceRole }>,
  role: ConferenceRole
): boolean => roles.some((entry) => entry.role === role);

export const isChairOf = async (
  db: Db,
  user: UserWithRoles,
  conferenceId: string
): Promise<boolean> => {
  if (isSystemAdmin(user)) return true;
  const membership = await getActiveMembership(db, user.id, conferenceId);
  return Boolean(
    membership &&
      membership.status === MembershipStatus.ACTIVE &&
      hasConferenceRole(membership.roles, ConferenceRole.CHAIR)
  );
};

export const requireConferenceChair = async (
  db: Db,
  user: UserWithRoles,
  conferenceId: string
): Promise<void> => {
  requireVerifiedEmail(user);
  if (!(await isChairOf(db, user, conferenceId))) {
    throw new AppError(403, 'FORBIDDEN', 'Conference Chair privileges are required.');
  }
};

export const requireConferenceAccess = async (
  db: Db,
  user: UserWithRoles,
  conferenceId: string
): Promise<void> => {
  const conference = await db.conference.findUnique({ where: { id: conferenceId } });
  if (!conference) {
    throw new AppError(404, 'CONFERENCE_NOT_FOUND', 'Conference not found.');
  }
  if (isSystemAdmin(user) || conference.requesterId === user.id || isApprovedConference(conference.status)) {
    return;
  }
  throw new AppError(404, 'CONFERENCE_NOT_FOUND', 'Conference not found.');
};
