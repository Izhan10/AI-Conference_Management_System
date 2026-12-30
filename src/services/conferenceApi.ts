/**
 * Browser API boundary for server-backed Phase 4 conference governance.
 * The server is the source of truth for conference proposals, approvals,
 * memberships, CFP/deadlines, reviewer invitations and notifications.
 */

import { apiRequest } from './api';
import type {
  AppNotification,
  CallForPapers,
  Conference,
  ConferenceMembership,
  ConferenceRole,
  ConferenceStatus,
  MembershipStatus,
  ReviewerInvitation,
} from '../types';

export type ServerConferenceStatus =
  | 'PENDING_APPROVAL'
  | 'PLANNING'
  | 'ACTIVE'
  | 'REVIEWING'
  | 'DECIDED'
  | 'CONCLUDED'
  | 'REJECTED';

export type ServerConferenceRole = 'AUTHOR' | 'REVIEWER' | 'CHAIR';
export type ServerMembershipStatus = 'INVITED' | 'ACTIVE' | 'DECLINED';
export type ServerInvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
export type ServerNotificationType = 'SUBMISSION' | 'ASSIGNMENT' | 'REVIEW' | 'DECISION' | 'INVITATION' | 'SYSTEM';

export interface ServerDeadlines {
  submission: string;
  bidding: string;
  review: string;
  notification: string;
  cameraReady: string;
}

export interface ServerCfpRules {
  allowedFileTypes: string[];
  maxFileSizeBytes: number;
  maxAuthors: number;
  paperTypes: string[];
  formattingInstructions: string;
}

export interface ServerCfpInput {
  guidelines?: string;
  deadlines: ServerDeadlines;
  rules: ServerCfpRules;
}

export interface ServerConferenceDto {
  id: string;
  name: string;
  acronym: string;
  description: string;
  venue: string;
  website: string;
  contactEmail: string;
  year: number;
  dates: string;
  status: ServerConferenceStatus;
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
  myRoles: ServerConferenceRole[];
  tracks: Array<{ id: string; name: string; description: string | null; topics: string[]; sortOrder: number }>;
  cfp: {
    guidelines: string;
    published: boolean;
    publishedAt: string | null;
    deadlines: ServerDeadlines;
    rules: ServerCfpRules;
  } | null;
  approvalEvents: Array<{
    id: string;
    decision: 'APPROVED' | 'REJECTED';
    reason: string | null;
    actorId: string;
    actorName: string;
    createdAt: string;
  }>;
  memberships?: ServerMembershipDto[];
  invitations?: ServerInvitationDto[];
}

export interface ServerMembershipDto {
  id: string;
  userId: string;
  conferenceId: string;
  status: ServerMembershipStatus;
  roles: ServerConferenceRole[];
  createdAt: string;
  userName: string;
  userEmail: string;
  userAffiliation: string;
}

export interface ServerInvitationDto {
  id: string;
  conferenceId: string;
  email: string;
  name: string | null;
  status: ServerInvitationStatus;
  invitedAt: string;
  expiresAt: string;
  respondedAt: string | null;
  declineReason: string | null;
  acceptedById: string | null;
  conferenceAcronym?: string;
  conferenceName?: string;
  conferenceYear?: number;
}

export interface ServerNotificationDto {
  id: string;
  userId: string;
  conferenceId: string | null;
  type: ServerNotificationType;
  title: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export interface ServerWorkspaceDto {
  memberships: Array<{
    id: string;
    conferenceId: string;
    status: ServerMembershipStatus;
    roles: ServerConferenceRole[];
    createdAt: string;
    conference: { id: string; name: string; acronym: string; year: number; status: ServerConferenceStatus };
  }>;
  notifications: ServerNotificationDto[];
  invitations: ServerInvitationDto[];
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
  status: ServerInvitationStatus;
  invitedAt: string;
  expiresAt: string;
  invitedByName: string;
}

export interface ServerUserSummary {
  id: string;
  name: string;
  email: string;
  affiliation: string;
  country: string;
}

/** Server records always use UUID identifiers; legacy prototype records do not. */
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isServerRecordId = (id: string | undefined | null): boolean =>
  Boolean(id && UUID_PATTERN.test(id));
/** Raw reviewer invitation tokens are 32 random bytes encoded as base64url. */
export const RAW_TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,50}$/;
export const isServerInvitationToken = (token: string | undefined | null): boolean =>
  Boolean(token && RAW_TOKEN_PATTERN.test(token));

const STATUS_TO_UI: Record<ServerConferenceStatus, ConferenceStatus> = {
  PENDING_APPROVAL: 'Pending Approval',
  PLANNING: 'Planning',
  ACTIVE: 'Active',
  REVIEWING: 'Reviewing',
  DECIDED: 'Decided',
  CONCLUDED: 'Concluded',
  REJECTED: 'Rejected',
};

const ROLE_TO_UI: Record<ServerConferenceRole, ConferenceRole> = {
  AUTHOR: 'Author',
  REVIEWER: 'Reviewer',
  CHAIR: 'Chair',
};

const MEMBERSHIP_TO_UI: Record<ServerMembershipStatus, MembershipStatus> = {
  INVITED: 'Invited',
  ACTIVE: 'Active',
  DECLINED: 'Declined',
};

const INVITATION_TO_UI: Record<ServerInvitationStatus, ReviewerInvitation['status']> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  EXPIRED: 'Declined',
  REVOKED: 'Declined',
};

const NOTIFICATION_TO_UI: Record<ServerNotificationType, AppNotification['type']> = {
  SUBMISSION: 'submission',
  ASSIGNMENT: 'assignment',
  REVIEW: 'review',
  DECISION: 'decision',
  INVITATION: 'invitation',
  SYSTEM: 'system',
};

export const mapServerConference = (
  dto: ServerConferenceDto,
  existing?: Conference
): Conference => {
  const tracks = dto.tracks.map((track) => track.name);
  const cfp: CallForPapers | undefined = dto.cfp
    ? {
        conferenceId: dto.id,
        tracks,
        ...(existing?.cfp?.trackTopics ? { trackTopics: existing.cfp.trackTopics } : {}),
        deadlines: dto.cfp.deadlines,
        rules: dto.cfp.rules,
        guidelines: dto.cfp.guidelines,
        published: dto.cfp.published,
      }
    : undefined;

  return {
    id: dto.id,
    name: dto.name,
    acronym: dto.acronym,
    description: dto.description,
    venue: dto.venue,
    website: dto.website,
    contactEmail: dto.contactEmail,
    requesterId: dto.requesterId,
    requesterName: dto.requesterName,
    requesterEmail: dto.requesterEmail,
    chairId: dto.chairId ?? undefined,
    chairName: dto.chairName ?? undefined,
    chairEmail: dto.chairEmail ?? undefined,
    status: STATUS_TO_UI[dto.status] ?? 'Active',
    year: dto.year,
    dates: dto.dates,
    cfp,
    submittedAt: dto.submittedAt,
    approvedAt: dto.approvedAt ?? undefined,
    rejectionReason: dto.rejectionReason ?? undefined,
  };
};

export const mapServerMembership = (dto: ServerMembershipDto): ConferenceMembership => ({
  id: dto.id,
  userId: dto.userId,
  conferenceId: dto.conferenceId,
  status: MEMBERSHIP_TO_UI[dto.status],
  roles: dto.roles.map((role) => ROLE_TO_UI[role]),
  createdAt: dto.createdAt,
});

export const mapServerInvitation = (dto: ServerInvitationDto): ReviewerInvitation => ({
  id: dto.id,
  // The server stores only a SHA-256 hash of the invitation token; raw tokens
  // are delivered solely by e-mail and are resolved via /invitations/by-token.
  token: '',
  email: dto.email,
  name: dto.name ?? undefined,
  conferenceId: dto.conferenceId,
  status: INVITATION_TO_UI[dto.status],
  declineReason: dto.declineReason ?? undefined,
  invitedBy: '',
  invitedAt: dto.invitedAt,
  respondedAt: dto.respondedAt ?? undefined,
});

export const mapServerNotification = (dto: ServerNotificationDto): AppNotification => ({
  id: dto.id,
  userId: dto.userId,
  title: dto.title,
  message: dto.message,
  link: dto.link ?? '',
  read: dto.read,
  createdAt: dto.createdAt,
  type: NOTIFICATION_TO_UI[dto.type] ?? 'system',
  ...(dto.conferenceId ? { conferenceId: dto.conferenceId } : {}),
});

export const listServerConferences = (): Promise<{ conferences: ServerConferenceDto[] }> =>
  apiRequest('/conferences', { method: 'GET' });

export const getServerConference = (id: string): Promise<{ conference: ServerConferenceDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(id)}`, { method: 'GET' });

export const createServerConference = (
  input: {
    name: string;
    acronym: string;
    description?: string;
    venue?: string;
    website?: string;
    contactEmail: string;
    year: number;
    dates?: string;
    tracks: string[];
    cfp?: ServerCfpInput;
  }
): Promise<{ conference: ServerConferenceDto }> =>
  apiRequest('/conferences', { method: 'POST', json: input });

export const updateServerCfp = (
  conferenceId: string,
  input: { tracks: string[]; cfp: ServerCfpInput }
): Promise<{ conference: ServerConferenceDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/cfp`, {
    method: 'PUT',
    json: input,
  });

export const approveServerConference = (
  conferenceId: string
): Promise<{ conference: ServerConferenceDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/approve`, { method: 'POST' });

export const rejectServerConference = (
  conferenceId: string,
  reason: string
): Promise<{ conference: ServerConferenceDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/reject`, {
    method: 'POST',
    json: { reason },
  });

export const listServerMemberships = (
  conferenceId: string
): Promise<{ memberships: ServerMembershipDto[] }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/memberships`, {
    method: 'GET',
  });

export const grantServerMembershipRole = (
  conferenceId: string,
  input: { userId: string; roles: ServerConferenceRole[] }
): Promise<{ membership: ServerMembershipDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/memberships`, {
    method: 'POST',
    json: input,
  });

export const searchServerUsers = (query: string): Promise<{ users: ServerUserSummary[] }> =>
  apiRequest(`/users?query=${encodeURIComponent(query)}`, { method: 'GET' });

export const listServerInvitations = (
  conferenceId: string
): Promise<{ invitations: ServerInvitationDto[] }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/invitations`, {
    method: 'GET',
  });

export const inviteServerReviewer = (
  conferenceId: string,
  input: { email: string; name?: string }
): Promise<{ invitation: ServerInvitationDto }> =>
  apiRequest(`/conferences/${encodeURIComponent(conferenceId)}/invitations`, {
    method: 'POST',
    json: input,
  });

export const getServerInvitationByToken = (
  token: string
): Promise<{ invitation: PublicInvitationDto }> =>
  apiRequest(`/invitations/by-token/${encodeURIComponent(token)}`, { method: 'GET' });

export const respondToServerInvitation = (input: {
  token?: string;
  invitationId?: string;
  decision: 'ACCEPTED' | 'DECLINED';
  declineReason?: string;
}): Promise<{ invitation: ServerInvitationDto }> =>
  apiRequest('/invitations/respond', { method: 'POST', json: input });

export const getServerWorkspace = (): Promise<ServerWorkspaceDto> =>
  apiRequest('/workspace', { method: 'GET' });

export const markServerNotificationRead = (
  id: string
): Promise<{ notification: ServerNotificationDto }> =>
  apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });

export const markAllServerNotificationsRead = (): Promise<{ updatedCount: number }> =>
  apiRequest('/notifications/read-all', { method: 'POST' });
