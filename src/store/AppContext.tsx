import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  UserRole,
  Conference,
  Paper,
  PaperStatus,
  CoAuthorInvitation,
  Bid,
  Assignment,
  AssignmentConstraints,
  ReviewFormConfig,
  Review,
  ReviewerInvitation,
  CommitteeMember,
  Programme,
  Announcement,
  AppNotification,
  OutboxEmail,
  AuditLogEntry,
  ActivityEvent,
  CallForPapers,
  SessionItem,
  ConferenceMembership,
  ConferenceRole,
  MembershipStatus,
} from '../types';
import {
  SEED_USERS,
  SEED_CONFERENCES,
  SEED_REVIEW_FORM_CONFIG,
  SEED_PAPERS,
  SEED_REVIEWERS,
  SEED_INVITATIONS,
  SEED_BIDS,
  SEED_ASSIGNMENTS,
  SEED_REVIEWS,
  SEED_PROGRAMME,
  SEED_ANNOUNCEMENTS,
  SEED_EMAILS,
  SEED_NOTIFICATIONS,
  SEED_AUDIT_LOGS,
  SEED_ACTIVITY_FEED,
  SEED_MEMBERSHIPS,
  buildSeedMemberships,
} from '../data/seed';
import { buildAnonymizedReviewVersion, buildReviewVersion } from '../services/anonymizer';
import { putOriginalPdf } from '../services/reviewPdfStore';
import { currentLocalDate, isCalendarDate, isDeadlinePassed } from '../utils/deadlines';
import {
  submitServerPaper,
  updateServerSubmission,
  reviseServerPaper,
  uploadServerCameraReady,
  withdrawServerPaper,
  listServerPapers,
  listReviewerPapers,
  listServerAssignments,
  createServerAssignment,
  cancelServerAssignment,
  fileToBase64,
  type ServerPaper,
  type PaperManuscriptInput,
  type AnonymizationMetadata,
  type ServerReviewerAssignment,
  type ReviewerPaperSummary,
} from '../services/paperApi';
import {
  ApiClientError,
  authChangePassword,
  authDisableTwoFactor,
  authEnableTwoFactor,
  authForgotPassword,
  authLogin,
  authLogout,
  authMe,
  authRegister,
  authResetPassword,
  authResendVerification,
  authSetupTwoFactor,
  authUpdateMe,
  authVerifyEmail,
  authVerifyTwoFactor,
  getApiErrorMessage,
  type AuthUser,
  type TwoFactorVerifyInput,
  type UpdateProfileInput,
} from '../services/api';
import {
  approveServerConference,
  createServerConference,
  getServerWorkspace,
  inviteServerReviewer,
  isServerInvitationToken,
  isServerRecordId,
  listServerConferences,
  listServerMemberships,
  mapServerConference,
  mapServerInvitation,
  mapServerNotification,
  markAllServerNotificationsRead,
  markServerNotificationRead,
  rejectServerConference,
  respondToServerInvitation,
  updateServerCfp,
  type ServerConferenceDto,
} from '../services/conferenceApi';
import {
  createEmptyReviewFormConfig,
  getServerReviewForm,
  mapServerReviewForm,
  saveServerReviewForm,
  toServerReviewFormInput,
} from '../services/reviewFormApi';

export interface ToastMessage {
  id: string;
  title: string;
  message?: string;
  type: 'info' | 'success' | 'warning' | 'error';
}

interface AppContextType {
  // State
  /** False until the initial `/auth/me` session check has completed. */
  authReady: boolean;
  users: User[];
  currentUser: User | null;
  activeConferenceId: string;
  memberships: ConferenceMembership[];
  availableRoles: UserRole[];
  roleConferences: Conference[];
  lastConferenceByRole: Partial<Record<ConferenceRole, string>>;
  conferences: Conference[];
  papers: Paper[];
  reviewFormConfig: ReviewFormConfig;
  /** True once a review form has been saved for the active conference. */
  reviewFormConfigured: boolean;
  reviewFormLoading: boolean;
  bids: Bid[];
  assignments: Assignment[];
  assignmentConstraints: AssignmentConstraints;
  reviews: Review[];
  invitations: ReviewerInvitation[];
  coAuthorInvitations: CoAuthorInvitation[];
  committee: CommitteeMember[];
  programme: Programme;
  announcements: Announcement[];
  notifications: AppNotification[];
  emails: OutboxEmail[];
  auditLogs: AuditLogEntry[];
  activityFeed: ActivityEvent[];
  simulatedCurrentDate: string; // YYYY-MM-DD
  toasts: ToastMessage[];

  // Helper getters
  activeConference: Conference;
  userNotifications: AppNotification[];
  unreadNotificationCount: number;
  getMemberships: (userId: string) => ConferenceMembership[];
  getConferencesForRole: (userId: string, role: ConferenceRole) => Conference[];
  addRoleToMembership: (userId: string, conferenceId: string, role: ConferenceRole) => void;
  getNotificationsForWorkspace: (role: UserRole, conferenceId: string | null) => AppNotification[];

  // Actions
  login: (
    email: string,
    password: string
  ) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    error?: string;
    errorCode?: string;
    role?: UserRole;
  }>;
  verify2FA: (
    input: TwoFactorVerifyInput
  ) => Promise<{ success: boolean; error?: string; role?: UserRole }>;
  logout: () => Promise<void>;
  switchRole: (role: UserRole) => void;
  registerUser: (
    name: string,
    email: string,
    password: string,
    affiliation: string,
    country: string,
    interests: string[]
  ) => Promise<{
    success: boolean;
    error?: string;
    verificationRequired?: boolean;
    verificationExpiresInSeconds?: number;
    resendAvailableInSeconds?: number;
    role?: UserRole;
  }>;
  verifyEmailCode: (email: string, code: string) => Promise<{ success: boolean; error?: string }>;
  resendVerificationEmail: (
    email: string
  ) => Promise<{ success: boolean; error?: string; retryAfterSeconds?: number }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; error?: string }>;
  resetPassword: (
    token: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  updateUserProfile: (updates: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  startTwoFactorSetup: () => Promise<{
    success: boolean;
    secret?: string;
    otpauthUri?: string;
    error?: string;
  }>;
  enableTwoFactor: (
    code: string
  ) => Promise<{ success: boolean; recoveryCodes?: string[]; error?: string }>;
  disableTwoFactor: (
    password: string,
    code: string
  ) => Promise<{ success: boolean; error?: string }>;
  setActiveConferenceId: (id: string) => void;

  submitPaper: (
    data: Partial<Paper> & {
      manuscriptFile: { name: string; size: number };
      /** The actual uploaded PDF used to build the anonymized review copy. */
      sourceFile?: File;
      supplementaryFiles?: { name: string; size: number }[];
    }
  ) => Promise<string>;
  withdrawPaper: (paperId: string) => Promise<void>;
  getSubmissionUpdateWindow: (paperId: string) => { open: boolean; deadline: string; reason?: string };
  updateSubmission: (
    paperId: string,
    updates: {
      title?: string;
      abstract?: string;
      keywords?: string[];
      track?: string;
      type?: string;
      manuscriptFile?: { name: string; size: number };
      /** The actual uploaded PDF when the manuscript file is replaced. */
      sourceFile?: File;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  revisePaper: (
    paperId: string,
    file: { name: string; size: number; sourceFile?: File },
    notes?: string
  ) => Promise<void>;
  uploadCameraReady: (paperId: string, file: { name: string; size: number; sourceFile?: File }) => Promise<void>;

  saveBids: (
    reviewerId: string,
    newBids: { paperId: string; value: 'Want' | 'Maybe' | 'None' }[],
    conferenceId?: string
  ) => void;
  assignReviewer: (paperId: string, reviewerId: string, conflictOverridden?: boolean, reason?: string) => boolean;
  unassignReviewer: (assignmentId: string) => void;
  refreshServerAssignments: (conferenceId: string) => Promise<void>;
  updateAssignmentConstraints: (constraints: AssignmentConstraints) => void;
  autoAssignReviewers: () => { assignedCount: number; warnings: string[] };

  saveReview: (review: Omit<Review, 'id' | 'updatedAt'>) => { success: boolean; error?: string };
  updateCFP: (conferenceId: string, cfp: CallForPapers) => Promise<{ success: boolean; error?: string }>;
  updateReviewFormConfig: (
    config: ReviewFormConfig
  ) => Promise<{ success: boolean; error?: string }>;
  recordDecision: (paperId: string, recommendation: 'Accept' | 'Reject' | 'Revision', notes?: string) => void;
  requestReviewClarification: (paperId: string, message: string) => void;
  referToAreaChair: (paperId: string, areaChairName: string, note: string) => void;
  saveShortlist: (paperIds: string[]) => void;

  createConference: (conf: Omit<Conference, 'id' | 'chairId' | 'status' | 'requesterId'>) => Promise<Conference | null>;
  inviteReviewer: (email: string, name?: string) => Promise<{ token: string; sent: boolean }>;
  /** Accepts either a raw invitation token (from an e-mail link) or a server invitation id. */
  respondToInvitation: (
    reference: string,
    status: 'Accepted' | 'Declined',
    reason?: string
  ) => Promise<boolean>;

  adminApproveConference: (conferenceId: string) => Promise<void>;
  adminRejectConference: (conferenceId: string, reason: string) => Promise<void>;

  saveProgramme: (sessions: SessionItem[], isPublished: boolean) => { success: boolean; clashes: string[] };
  sendAnnouncement: (title: string, content: string, targetAudience: 'All' | 'Authors' | 'Reviewers' | 'Committee') => void;

  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  addToast: (title: string, message?: string, type?: ToastMessage['type']) => void;
  removeToast: (id: string) => void;

  setSimulatedDate: (date: string) => void;
  resetDemoData: () => void;
  simulateTimeout: () => void;
}

const STORAGE_KEY = 'aicms_prototype_unified_store_v2_memberships';
/** Cached browser state key; cleared when the signed-in user changes. */
export { STORAGE_KEY as PROTOTYPE_STORAGE_KEY };

/**
 * Sentinel used when the active role has no held conference. Layouts and the
 * shared workspace gate render an empty state in that case instead of mounting
 * conference-scoped pages, so this object must never carry real data.
 */
const EMPTY_CONFERENCE: Conference = {
  id: '',
  name: 'No conference selected',
  acronym: '—',
  description: '',
  venue: '',
  website: '',
  contactEmail: '',
  status: 'Active',
  year: new Date().getFullYear(),
  dates: '',
};

// Read storage synchronously once so initial render is accurate
const readInitialStore = (): any => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    console.warn('Failed to parse initial state from localStorage:', e);
    return null;
  }
};

const initialStore = readInitialStore();
const initialSimulatedDatePicked = initialStore?.simulatedDatePicked === true;
const initialSimulatedDate = initialSimulatedDatePicked && isCalendarDate(initialStore?.simulatedCurrentDate)
  ? initialStore.simulatedCurrentDate
  : currentLocalDate();

const initialMemberships: ConferenceMembership[] = (
  Array.isArray(initialStore?.memberships) ? initialStore.memberships : SEED_MEMBERSHIPS
).filter((entry: ConferenceMembership) => !isServerRecordId(entry.id));

const isListedConference = (conference: Conference): boolean =>
  conference.status !== 'Pending Approval' && conference.status !== 'Rejected';

const availableRolesFor = (user: User | null, memberships: ConferenceMembership[]): UserRole[] => {
  if (!user) return [];
  if (user.roles.includes('Admin')) return ['Admin'];
  const roles: UserRole[] = ['Author'];
  const active = memberships.filter((m) => m.userId === user.id && m.status === 'Active');
  if (active.some((m) => m.roles.includes('Reviewer'))) roles.push('Reviewer');
  if (active.some((m) => m.roles.includes('Chair'))) roles.push('Chair');
  return roles;
};

const conferencesForRole = (
  user: User | null,
  role: UserRole,
  memberships: ConferenceMembership[],
  conferences: Conference[]
): Conference[] => {
  if (!user || role === 'Admin') return [];
  const ids = new Set(
    memberships
      .filter(
        (m) =>
          m.userId === user.id &&
          m.status === 'Active' &&
          m.roles.includes(role as ConferenceRole)
      )
      .map((m) => m.conferenceId)
  );
  return conferences.filter((c) => ids.has(c.id) && isListedConference(c));
};

const resolveRole = (user: User, memberships: ConferenceMembership[]): UserRole => {
  const roles = availableRolesFor(user, memberships);
  if (roles.length === 0) return user.activeRole;
  return roles.includes(user.activeRole) ? user.activeRole : roles[0];
};

/**
 * Older persisted demo stores predate per-track topic data. Backfill topics
 * from the seed for the matching conference so semantic track suggestions work
 * without requiring a full demo-data reset. User-edited topics are kept.
 */
const backfillSeedTrackTopics = (conferences: Conference[]): Conference[] => {
  let changed = false;
  const next = conferences.map((conference) => {
    const cfp = conference.cfp;
    if (!cfp || cfp.trackTopics) return conference;
    const seedTopics = SEED_CONFERENCES.find(
      (candidate) => candidate.id === conference.id
    )?.cfp?.trackTopics;
    if (!seedTopics) return conference;
    const retainedTopics = Object.fromEntries(
      Object.entries(seedTopics).filter(([trackName]) => cfp.tracks.includes(trackName))
    );
    if (Object.keys(retainedTopics).length === 0) return conference;
    changed = true;
    return { ...conference, cfp: { ...cfp, trackTopics: retainedTopics } };
  });
  return changed ? next : conferences;
};

const sanitizeUser = (rawUser: any): User | null => {
  if (!rawUser) return null;
  // User.roles is reserved for system-level roles. Conference roles come from memberships.
  const roles: UserRole[] = Array.isArray(rawUser.roles) && rawUser.roles.includes('Admin')
    ? ['Admin']
    : [];
  const activeRole: UserRole = roles.includes('Admin')
    ? 'Admin'
    : (['Author', 'Reviewer', 'Chair'].includes(rawUser.activeRole) ? rawUser.activeRole : 'Author');
  const sanitized = { ...rawUser };
  // Prototype snapshots predate real authentication; never keep passwords in local state.
  delete sanitized.password;
  return {
    ...sanitized,
    roles,
    activeRole,
  };
};

/** Drop any legacy plaintext password before writing the prototype store to localStorage. */
const withoutPassword = (user: User): User => {
  const copy = { ...user };
  delete copy.password;
  return copy;
};

const upsertById = <T extends { id: string }>(current: T[], incoming: T[]): T[] => {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((entry) => [entry.id, entry]));
  for (const entry of incoming) byId.set(entry.id, entry);
  return Array.from(byId.values());
};

const isPrototypeRecord = (record: { id: string }) => !isServerRecordId(record.id);

const mapServerPaperStatus = (status: ServerPaper['status']): PaperStatus => {
  switch (status) {
    case 'SUBMITTED': return 'Submitted';
    case 'UNDER_REVIEW': return 'Under Review';
    case 'REVISION_REQUIRED': return 'Revision Required';
    case 'ACCEPTED': return 'Accepted';
    case 'REJECTED': return 'Rejected';
    case 'CAMERA_READY': return 'Camera Ready';
    case 'PUBLISHED': return 'Published';
    case 'WITHDRAWN': return 'Rejected';
  }
};

const mapServerPaper = (server: ServerPaper): Paper => ({
  id: server.id,
  conferenceId: server.conferenceId,
  title: server.title,
  abstract: server.abstract,
  keywords: server.keywords,
  track: server.track?.name ?? '',
  type: server.paperType,
  authors: server.authors.map((author) => ({
    name: author.name,
    email: author.email,
    affiliation: author.affiliation,
    country: author.country,
    isCorresponding: author.isCorresponding,
  })),
  authorId: server.authors.find((author) => author.isCorresponding)?.userId ?? '',
  coiList: [],
  status: mapServerPaperStatus(server.status),
  submittedAt: server.submittedAt,
  updatedAt: server.updatedAt,
  files: server.files.map((file) => ({
    name: file.originalFileName,
    size: file.sizeBytes,
    uploadedAt: file.createdAt,
    type:
      file.kind === 'SUPPLEMENTARY'
        ? 'supplementary'
        : file.kind === 'REVISION'
          ? 'revision'
          : file.kind === 'CAMERA_READY'
            ? 'camera-ready'
            : 'manuscript',
    version: server.currentVersion,
  })),
  versionHistory: server.versions.map((version) => ({
    version: version.version,
    status: mapServerPaperStatus(version.status),
    note: version.note ?? '',
    timestamp: version.createdAt,
    fileName: version.files[0]?.originalFileName,
  })),
});

const mapReviewerPaperSummary = (summary: ReviewerPaperSummary): Paper => {
  const reviewFileName = `review-copy-v${summary.currentVersion}.pdf`;
  const hasReviewerFile = summary.fileAvailable;
  return {
    id: summary.id,
    conferenceId: summary.conferenceId,
    title: summary.title,
    abstract: summary.abstract,
    keywords: summary.keywords,
    track: summary.track ?? '',
    type: summary.paperType,
    // Reviewers never receive author identities from the server.
    authors: [],
    authorId: '',
    coiList: [],
    status: mapServerPaperStatus(summary.status),
    submittedAt: summary.assignedAt,
    updatedAt: summary.assignedAt,
    files: hasReviewerFile
      ? [{
          name: reviewFileName,
          size: summary.fileSize ?? 0,
          uploadedAt: summary.assignedAt,
          type: 'manuscript',
          version: summary.currentVersion,
        }]
      : [],
    reviewVersion: {
      fileName: reviewFileName,
      sourceVersion: summary.currentVersion,
      generatedAt: summary.assignedAt,
      redactedItems: [
        'Author names',
        'Email addresses',
        'Affiliations',
        'Title-page author block',
        'PDF document properties (author, creator)',
      ],
      ...(summary.fileSize ? { size: summary.fileSize } : {}),
      authorBlockFound: summary.anonymizationStatus === 'COMPLETED',
      ...(hasReviewerFile
        ? {}
        : { warning: 'The anonymized manuscript is unavailable pending Chair review.' }),
    },
    versionHistory: [],
  };
};

const mapReviewerSummaryAssignment = (
  summary: ReviewerPaperSummary,
  reviewerId: string
): Assignment => ({
  id: summary.assignmentId,
  paperId: summary.id,
  reviewerId,
  status:
    summary.assignmentStatus === 'COMPLETED'
      ? 'Completed'
      : summary.assignmentStatus === 'OVERDUE'
        ? 'Overdue'
        : 'Assigned',
  assignedBy: 'server',
  assignedAt: summary.assignedAt,
});

const blobToApiInput = async (blob: Blob, originalFileName: string): Promise<PaperManuscriptInput> => {
  if (blob.type !== 'application/pdf') {
    throw new Error('Only PDF manuscripts are accepted.');
  }
  const encoded = await fileToBase64(blob);
  return {
    originalFileName,
    mimeType: 'application/pdf',
    sizeBytes: blob.size,
    sha256: encoded.sha256,
    contentBase64: encoded.contentBase64,
  };
};

const mapServerAssignment = (assignment: ServerReviewerAssignment): Assignment => ({
  id: assignment.id,
  paperId: assignment.paperId,
  reviewerId: assignment.reviewerId,
  status:
    assignment.status === 'ASSIGNED'
      ? 'Assigned'
      : assignment.status === 'COMPLETED'
        ? 'Completed'
        : assignment.status === 'OVERDUE'
          ? 'Overdue'
          : 'Declined',
  assignedBy: assignment.assignedBy,
  assignedAt: assignment.assignedAt,
  conflictOverridden: assignment.conflictOverridden,
  conflictReason: assignment.conflictReason ?? undefined,
});

const serverFileToApiInput = async (file: File): Promise<PaperManuscriptInput> =>
  blobToApiInput(file, file.name);

const buildServerReviewerCopy = async (
  file: File,
  version: number,
  authors: Paper['authors']
): Promise<{
  anonymizedManuscript?: PaperManuscriptInput;
  anonymization: AnonymizationMetadata;
}> => {
  try {
    const { reviewVersion, blob } = await buildAnonymizedReviewVersion({
      paperId: `server-upload-${Date.now()}`,
      version,
      authors,
      file,
    });
    return {
      anonymizedManuscript: await blobToApiInput(blob, `review-copy-v${version}.pdf`),
      anonymization: {
        authorBlockFound: reviewVersion.authorBlockFound ?? false,
        redactedItems: reviewVersion.redactedItems,
        ...(reviewVersion.warning ? { warning: reviewVersion.warning } : {}),
      },
    };
  } catch {
    return {
      anonymization: {
        authorBlockFound: false,
        redactedItems: [],
        warning: 'The anonymized reviewer copy could not be generated.',
      },
    };
  }
};

/** Map the authenticated server identity onto the prototype's User shape. */
const domainUserFromAuth = (authUser: AuthUser, activeRole: UserRole = 'Author'): User => {
  const roles: UserRole[] = Array.isArray(authUser.systemRoles) && authUser.systemRoles.includes('ADMIN')
    ? ['Admin']
    : [];
  const resolvedRole: UserRole = roles.includes('Admin')
    ? 'Admin'
    : ['Author', 'Reviewer', 'Chair'].includes(activeRole)
      ? activeRole
      : 'Author';
  return {
    id: authUser.id,
    name: authUser.name,
    email: authUser.email,
    roles,
    activeRole: resolvedRole,
    affiliation: authUser.affiliation || '',
    country: authUser.country || '',
    interests: Array.isArray(authUser.interests) ? authUser.interests : [],
    orcid: authUser.orcid ?? undefined,
    bio: authUser.bio ?? undefined,
    twoFactorEnabled: Boolean(authUser.twoFactorEnabled),
    emailVerified: Boolean(authUser.emailVerified),
    avatarUrl: authUser.avatarUrl ?? undefined,
    coiInstitutions: Array.isArray(authUser.coiInstitutions) ? authUser.coiInstitutions : [],
  };
};

const reviewerIdentityIds = (member: CommitteeMember): string[] =>
  Array.from(new Set([member.id, member.userId].filter((id): id is string => Boolean(id))));

const reviewerMatchesId = (member: CommitteeMember, reviewerId: string): boolean =>
  reviewerIdentityIds(member).includes(reviewerId);

const buildPaperConferenceMap = (papers: Paper[]): Map<string, string> => {
  const map = new Map<string, string>();
  papers.forEach((paper) => map.set(paper.id, paper.conferenceId));
  return map;
};

const getReviewerConferenceLoad = (
  member: CommitteeMember,
  assignments: Assignment[],
  paperConference: Map<string, string>
): number => {
  const reviewerIds = new Set(reviewerIdentityIds(member));
  return assignments.filter(
    (assignment) =>
      reviewerIds.has(assignment.reviewerId) &&
      paperConference.get(assignment.paperId) === member.conferenceId
  ).length;
};

const syncCommitteeAssignedCounts = (
  members: CommitteeMember[],
  assignments: Assignment[],
  papers: Paper[]
): CommitteeMember[] => {
  const paperConference = buildPaperConferenceMap(papers);
  let changed = false;

  const next = members.map((member) => {
    const assignedCount = getReviewerConferenceLoad(member, assignments, paperConference);
    if (assignedCount === member.assignedCount) return member;
    changed = true;
    return { ...member, assignedCount };
  });

  return changed ? next : members;
};

interface ReviewerOverload {
  reviewerId: string;
  name: string;
  load: number;
  max: number;
}

const getOverloadedReviewers = (
  members: CommitteeMember[],
  assignments: Assignment[],
  papers: Paper[],
  conferenceId: string,
  maxPapersPerReviewer: number
): ReviewerOverload[] => {
  const paperConference = buildPaperConferenceMap(papers);

  return members
    .filter((member) => member.conferenceId === conferenceId)
    .map((member) => ({
      reviewerId: member.id,
      name: member.name,
      load: getReviewerConferenceLoad(member, assignments, paperConference),
      max: maxPapersPerReviewer,
    }))
    .filter((reviewer) => reviewer.load > reviewer.max);
};

const AppContext = createContext<AppContextType | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [users, setUsers] = useState<User[]>(() => {
    if (initialStore?.users && Array.isArray(initialStore.users) && initialStore.users.length > 0) {
      return initialStore.users.map((u: any) => sanitizeUser(u)).filter(Boolean) as User[];
    }
    return SEED_USERS.map(withoutPassword);
  });

  const [memberships, setMemberships] = useState<ConferenceMembership[]>(() => initialMemberships);

  const [lastConferenceByRoleByUser, setLastConferenceByRoleByUser] = useState<
    Record<string, Partial<Record<ConferenceRole, string>>>
  >(() => initialStore?.lastConferenceByRoleByUser || {});

  const [authReady, setAuthReady] = useState(false);

  const [currentUser, setCurrentUser] = useState<User | null>(null);

  const [activeConferenceId, setActiveConferenceIdState] = useState<string>(() => {
    const user = currentUser;
    if (!user) return '';
    const role = user.activeRole;
    const list = conferencesForRole(
      user,
      role,
      initialMemberships,
      initialStore?.conferences || SEED_CONFERENCES
    );
    const storedLast = initialStore?.lastConferenceByRoleByUser?.[user.id]?.[role as ConferenceRole];
    if (storedLast && list.some((c) => c.id === storedLast)) return storedLast;
    if (initialStore?.activeConferenceId && list.some((c: Conference) => c.id === initialStore.activeConferenceId)) {
      return initialStore.activeConferenceId;
    }
    return list[0]?.id || '';
  });

  const [conferences, setConferences] = useState<Conference[]>(() =>
    initialStore?.conferences
      ? backfillSeedTrackTopics(initialStore.conferences.filter(isPrototypeRecord))
      : SEED_CONFERENCES
  );

  const [papers, setPapers] = useState<Paper[]>(() =>
    (Array.isArray(initialStore?.papers) ? initialStore.papers : SEED_PAPERS).filter(
      (paper: Paper) => !isServerRecordId(paper.id)
    )
  );

  const [reviewFormConfig, setReviewFormConfig] = useState<ReviewFormConfig>(
    () => SEED_REVIEW_FORM_CONFIG
  );
  const [reviewFormConfigured, setReviewFormConfigured] = useState(false);
  const [reviewFormLoading, setReviewFormLoading] = useState(false);

  const [bids, setBids] = useState<Bid[]>(
    () => initialStore?.bids || SEED_BIDS
  );

  const [assignments, setAssignments] = useState<Assignment[]>(
    () => initialStore?.assignments || SEED_ASSIGNMENTS
  );

  const [assignmentConstraints, setAssignmentConstraints] = useState<AssignmentConstraints>(
    () => initialStore?.assignmentConstraints || {
      reviewersPerPaper: 2,
      maxPapersPerReviewer: 5,
    }
  );

  const [reviews, setReviews] = useState<Review[]>(
    () => initialStore?.reviews || SEED_REVIEWS
  );

  const [invitations, setInvitations] = useState<ReviewerInvitation[]>(() =>
    (Array.isArray(initialStore?.invitations) ? initialStore.invitations : SEED_INVITATIONS).filter(
      isPrototypeRecord
    )
  );

  const [coAuthorInvitations, setCoAuthorInvitations] = useState<CoAuthorInvitation[]>(
    () => (Array.isArray(initialStore?.coAuthorInvitations) ? initialStore.coAuthorInvitations : [])
  );

  const [committee, setCommittee] = useState<CommitteeMember[]>(() =>
    syncCommitteeAssignedCounts(
      initialStore?.committee || SEED_REVIEWERS,
      initialStore?.assignments || SEED_ASSIGNMENTS,
      initialStore?.papers || SEED_PAPERS
    )
  );

  // Keep a synchronous mirror of assignments so rapid calls cannot pass limit
  // checks against a render snapshot that has not committed yet.
  const assignmentsRef = useRef<Assignment[]>(assignments);
  const currentUserRef = useRef<User | null>(currentUser);
  const membershipsRef = useRef<ConferenceMembership[]>(memberships);
  const conferencesRef = useRef<Conference[]>(conferences);

  useEffect(() => {
    assignmentsRef.current = assignments;
    currentUserRef.current = currentUser;
    membershipsRef.current = memberships;
    conferencesRef.current = conferences;
  }, [assignments, currentUser, memberships, conferences]);

  // committee.assignedCount is display state only; assignments are the source
  // of truth. Recompute it whenever assignments, papers, or the roster changes.
  useEffect(() => {
    setCommittee((prev) => syncCommitteeAssignedCounts(prev, assignments, papers));
  }, [assignments, papers, committee]);

  const [programme, setProgramme] = useState<Programme>(
    () => initialStore?.programme || SEED_PROGRAMME
  );

  const [announcements, setAnnouncements] = useState<Announcement[]>(
    () => initialStore?.announcements || SEED_ANNOUNCEMENTS
  );

  const [notifications, setNotifications] = useState<AppNotification[]>(() =>
    (Array.isArray(initialStore?.notifications) ? initialStore.notifications : SEED_NOTIFICATIONS).filter(
      isPrototypeRecord
    )
  );

  const [emails, setEmails] = useState<OutboxEmail[]>(
    () => initialStore?.emails || SEED_EMAILS
  );

  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    () => initialStore?.auditLogs || SEED_AUDIT_LOGS
  );

  const [activityFeed, setActivityFeed] = useState<ActivityEvent[]>(
    () => initialStore?.activityFeed || SEED_ACTIVITY_FEED
  );

  const [simulatedCurrentDate, setSimulatedDateState] = useState<string>(initialSimulatedDate);
  const [simulatedDatePicked, setSimulatedDatePicked] = useState<boolean>(
    () => initialSimulatedDatePicked && isCalendarDate(initialStore?.simulatedCurrentDate)
  );

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Save to localStorage when state changes
  useEffect(() => {
    try {
      const payload = {
        // Identity and server-owned governance records are never persisted in
        // localStorage; they are restored from the API on every page load.
        users: users.map(withoutPassword),
        activeConferenceId,
        memberships: memberships.filter(isPrototypeRecord),
        lastConferenceByRoleByUser,
        conferences: conferences.filter(isPrototypeRecord),
        papers: papers.filter(isPrototypeRecord),
        // Review forms are persisted per conference by the API, never in browser storage.
        bids,
        assignments,
        assignmentConstraints,
        reviews,
        invitations: invitations.filter(isPrototypeRecord),
        coAuthorInvitations,
        committee,
        programme,
        announcements,
        notifications: notifications.filter(isPrototypeRecord),
        emails,
        auditLogs,
        activityFeed,
        simulatedCurrentDate,
        simulatedDatePicked,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('Failed to save to localStorage:', e);
    }
  }, [
    users,
    activeConferenceId,
    memberships,
    lastConferenceByRoleByUser,
    conferences,
    papers,
    bids,
    assignments,
    assignmentConstraints,
    reviews,
    invitations,
    coAuthorInvitations,
    committee,
    programme,
    announcements,
    notifications,
    emails,
    auditLogs,
    activityFeed,
    simulatedCurrentDate,
    simulatedDatePicked,
  ]);

  // Toast Helper
  const addToast = React.useCallback((title: string, message?: string, type: ToastMessage['type'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    setToasts((prev) => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const removeToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Review forms are owned by the API per conference. Only the active
  // conference's Chair or Reviewers may load it; other roles receive no form.
  useEffect(() => {
    let cancelled = false;
    if (!currentUser || !activeConferenceId) {
      setReviewFormLoading(false);
      return;
    }
    if (!isServerRecordId(activeConferenceId)) {
      setReviewFormConfig({ ...SEED_REVIEW_FORM_CONFIG, conferenceId: activeConferenceId });
      setReviewFormConfigured(true);
      setReviewFormLoading(false);
      return;
    }

    const membership = memberships.find(
      (entry) => entry.userId === currentUser.id && entry.conferenceId === activeConferenceId
    );
    const canRead =
      membership?.status === 'Active' &&
      membership.roles.some((role) => role === 'Chair' || role === 'Reviewer');
    if (!canRead) {
      setReviewFormConfig(createEmptyReviewFormConfig(activeConferenceId));
      setReviewFormConfigured(false);
      setReviewFormLoading(false);
      return;
    }

    setReviewFormLoading(true);
    getServerReviewForm(activeConferenceId)
      .then(({ reviewForm }) => {
        if (cancelled) return;
        if (reviewForm) {
          setReviewFormConfig(mapServerReviewForm(reviewForm));
          setReviewFormConfigured(true);
        } else {
          setReviewFormConfig(createEmptyReviewFormConfig(activeConferenceId));
          setReviewFormConfigured(false);
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setReviewFormConfig(createEmptyReviewFormConfig(activeConferenceId));
        setReviewFormConfigured(false);
        addToast(
          'Review Form Load Failed',
          getApiErrorMessage(error, 'Could not load the saved review form.'),
          'warning'
        );
      })
      .finally(() => {
        if (!cancelled) setReviewFormLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser, activeConferenceId, memberships, addToast]);

  // Activity & Audit log append helper
  const recordEvent = (
    action: string,
    details: string,
    type: ActivityEvent['type'] = 'submission',
    targetId?: string,
    conferenceId?: string
  ) => {
    const now = new Date().toISOString();
    const actor = currentUser || { id: 'sys', email: 'system@aicms.org', name: 'System', activeRole: 'Admin' as UserRole };
    const accountActions = [
      'LOGIN',
      'LOGOUT',
      'REGISTER',
      'SWITCH_ROLE',
      'PASSWORD_RESET',
      'CHANGE_PASSWORD',
      'UPDATE_PROFILE',
      'TOGGLE_2FA',
    ];
    const resolvedConferenceId =
      conferenceId ?? (accountActions.includes(action) ? undefined : activeConferenceId || undefined);

    // Audit log (immutable, read-only)
    const auditEntry: AuditLogEntry = {
      id: `aud-${Date.now()}`,
      timestamp: now,
      userId: actor.id,
      userEmail: actor.email,
      userRole: actor.activeRole,
      action,
      details,
      targetId,
    };
    setAuditLogs((prev) => [auditEntry, ...prev]);

    // Activity feed
    const actEntry: ActivityEvent = {
      id: `act-${Date.now()}`,
      timestamp: 'Just now',
      user: actor.name,
      role: actor.activeRole,
      type,
      description: details,
      conferenceId: resolvedConferenceId,
    };
    setActivityFeed((prev) => [actEntry, ...prev]);
  };

  // Membership getters
  const availableRoles = availableRolesFor(currentUser, memberships);
  const roleConferences = currentUser
    ? conferencesForRole(currentUser, currentUser.activeRole, memberships, conferences)
    : [];
  const activeConference =
    roleConferences.find((c) => c.id === activeConferenceId) || roleConferences[0] || EMPTY_CONFERENCE;
  const lastConferenceByRole = currentUser
    ? (lastConferenceByRoleByUser[currentUser.id] || {})
    : {};

  // Keep the active conference aligned with the selected role's held conferences.
  useEffect(() => {
    if (!currentUser || currentUser.roles.includes('Admin')) return;
    if (activeConferenceId && roleConferences.some((c) => c.id === activeConferenceId)) return;
    const next = roleConferences[0]?.id || '';
    if (next !== activeConferenceId) {
      setActiveConferenceIdState(next);
    }
    if (next && currentUser.activeRole !== 'Admin') {
      setLastConferenceByRoleByUser((prev) => ({
        ...prev,
        [currentUser.id]: {
          ...(prev[currentUser.id] || {}),
          [currentUser.activeRole as ConferenceRole]: next,
        },
      }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, currentUser?.activeRole, activeConferenceId, roleConferences.map((c) => c.id).join('|')]);

  const getMemberships = (userId: string) =>
    memberships.filter((m) => m.userId === userId);

  const getConferencesForRole = (userId: string, role: ConferenceRole) => {
    const user = users.find((u) => u.id === userId) || null;
    return conferencesForRole(user, role, memberships, conferences);
  };

  const addRoleToMembership = (userId: string, conferenceId: string, role: ConferenceRole) => {
    if (!userId || !conferenceId) return;
    setMemberships((prev) => {
      const existing = prev.find((m) => m.userId === userId && m.conferenceId === conferenceId);
      if (existing) {
        const hasRole = existing.roles.includes(role);
        if (existing.status === 'Active' && hasRole) return prev;
        const roles = hasRole ? existing.roles : [...existing.roles, role];
        return prev.map((m) =>
          m.id === existing.id ? { ...m, roles, status: 'Active' as MembershipStatus } : m
        );
      }
      return [
        ...prev,
        {
          id: `mem-${userId}-${conferenceId}`,
          userId,
          conferenceId,
          roles: [role],
          status: 'Active',
          createdAt: new Date().toISOString(),
        },
      ];
    });
  };

  const userNotifications = notifications.filter(
    (n) => !currentUser || n.userId === currentUser.id || n.userId === 'all'
  );

  const getNotificationsForWorkspace = (role: UserRole, conferenceId: string | null) => {
    if (!conferenceId) return [];
    return userNotifications.filter((n) => {
      // Requester-scoped governance updates (own conference proposals) follow
      // the user across workspaces; they are not conference dashboard data.
      if (n.link && /^\/requests(\/|$)/.test(n.link)) return true;
      if (n.conferenceId !== conferenceId) return false;
      const rolePrefix = /^\/(author|reviewer|chair|admin)(\/|$)/.exec(n.link)?.[1];
      return !rolePrefix || rolePrefix === role.toLowerCase();
    });
  };

  const unreadNotificationCount = currentUser
    ? currentUser.roles.includes('Admin')
      ? userNotifications.filter((n) => !n.read).length
      : getNotificationsForWorkspace(currentUser.activeRole, activeConferenceId).filter((n) => !n.read).length
    : 0;

  const findConferenceChair = (conferenceId: string): User | undefined => {
    const conf = conferences.find((c) => c.id === conferenceId);
    const chairMembership = memberships.find(
      (m) =>
        m.conferenceId === conferenceId &&
        m.status === 'Active' &&
        m.roles.includes('Chair')
    );
    const chairId = conf?.chairId || chairMembership?.userId;
    return users.find((u) => u.id === chairId);
  };

  const selectWorkspace = (user: User, role: UserRole, nextMemberships = memberships) => {
    const list = conferencesForRole(user, role, nextMemberships, conferences);
    const storedLast = (lastConferenceByRoleByUser[user.id] || {})[role as ConferenceRole];
    const chosen =
      (storedLast && list.some((c) => c.id === storedLast) ? storedLast : list[0]?.id) || '';
    setCurrentUser({ ...user, activeRole: role });
    setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, activeRole: role } : u)));
    setActiveConferenceIdState(chosen);
    if (role !== 'Admin' && chosen) {
      setLastConferenceByRoleByUser((prev) => ({
        ...prev,
        [user.id]: { ...(prev[user.id] || {}), [role as ConferenceRole]: chosen },
      }));
    }
  };

  const applyAuthUser = (authUser: AuthUser, preferredRole?: UserRole): UserRole => {
    const available = availableRolesFor(domainUserFromAuth(authUser), memberships);
    const requested = preferredRole ?? currentUser?.activeRole;
    const role: UserRole = available.includes('Admin')
      ? 'Admin'
      : requested && available.includes(requested)
        ? requested
        : available[0] || 'Author';
    const user = domainUserFromAuth(authUser, role);
    setUsers((prev) =>
      prev.some((entry) => entry.id === user.id)
        ? prev.map((entry) => (entry.id === user.id ? { ...entry, ...user } : entry))
        : [...prev, user]
    );
    selectWorkspace(user, role);
    return role;
  };

  const syncAuthUser = (authUser: AuthUser) => {
    setCurrentUser((prev) => {
      if (!prev || prev.id !== authUser.id) return prev;
      return { ...prev, ...domainUserFromAuth(authUser, prev.activeRole) };
    });
    setUsers((prev) =>
      prev.map((entry) =>
        entry.id === authUser.id
          ? { ...entry, ...domainUserFromAuth(authUser, entry.activeRole) }
          : entry
      )
    );
  };

  /**
   * Synchronizes server-owned Phase 4 data (conference proposals, approvals,
   * CFP/tracks, memberships, invitations, notifications) into local UI state.
   * Prototype domain records not yet migrated remain on localStorage.
   */
  const syncServerWorkspace = async (userId: string): Promise<void> => {
    const [{ conferences: serverConferences }, workspace, { papers: serverPapers }] = await Promise.all([
      listServerConferences(),
      getServerWorkspace(),
      listServerPapers(),
    ]);

    const serverMemberships: ConferenceMembership[] = workspace.memberships.map((entry) => ({
      id: entry.id,
      userId,
      conferenceId: entry.conferenceId,
      status:
        entry.status === 'ACTIVE'
          ? 'Active'
          : entry.status === 'DECLINED'
            ? 'Declined'
            : 'Invited',
      roles: entry.roles.map((role) =>
        role === 'CHAIR' ? 'Chair' : role === 'REVIEWER' ? 'Reviewer' : 'Author'
      ),
      createdAt: entry.createdAt,
    }));
    const mergedMemberships = upsertById(membershipsRef.current, serverMemberships);
    const mergedConferences = upsertById(
      conferencesRef.current,
      serverConferences.map((dto) =>
        mapServerConference(dto, conferencesRef.current.find((entry) => entry.id === dto.id))
      )
    );
    membershipsRef.current = mergedMemberships;
    conferencesRef.current = mergedConferences;
    setConferences(mergedConferences);
    setMemberships(mergedMemberships);

    // Reviewer workspaces load only their assigned papers through the
    // reviewer-safe endpoint, which strips author identities and supplies the
    // anonymized manuscript rather than the private original.
    const hasReviewerMembership = workspace.memberships.some(
      (entry) => entry.status === 'ACTIVE' && entry.roles.includes('REVIEWER')
    );
    let reviewerSummaries: ReviewerPaperSummary[] = [];
    if (hasReviewerMembership) {
      try {
        ({ papers: reviewerSummaries } = await listReviewerPapers());
      } catch (error) {
        addToast(
          'Reviewer Papers Sync Failed',
          getApiErrorMessage(error, 'Could not load reviewer assignments.'),
          'warning'
        );
      }
    }
    const mappedServerPapers = serverPapers.map(mapServerPaper);
    const ownerPaperIds = new Set(mappedServerPapers.map((paper) => paper.id));
    const mappedReviewerPapers = reviewerSummaries
      .filter((summary) => !ownerPaperIds.has(summary.id))
      .map(mapReviewerPaperSummary);
    setPapers((prev) => upsertById(prev, [...mappedServerPapers, ...mappedReviewerPapers]));

    if (hasReviewerMembership) {
      const reviewerAssignments = reviewerSummaries.map((summary) =>
        mapReviewerSummaryAssignment(summary, userId)
      );
      const nextAssignments = upsertById(
        assignmentsRef.current.filter(
          (assignment) => !(assignment.reviewerId === userId && isServerRecordId(assignment.paperId))
        ),
        reviewerAssignments
      );
      assignmentsRef.current = nextAssignments;
      setAssignments(nextAssignments);
    }

    // Chair workspaces must see reviewers who joined through real server
    // invitations, not only legacy prototype committee seeds.
    const chairConferenceIds = workspace.memberships
      .filter((entry) => entry.status === 'ACTIVE' && entry.roles.includes('CHAIR'))
      .map((entry) => entry.conferenceId);
    if (chairConferenceIds.length > 0) {
      const membershipLists = await Promise.all(
        chairConferenceIds.map((conferenceId) =>
          listServerMemberships(conferenceId).catch(() => ({
            memberships: [] as Array<{
              id: string;
              userId: string;
              conferenceId: string;
              status: 'INVITED' | 'ACTIVE' | 'DECLINED';
              roles: Array<'AUTHOR' | 'REVIEWER' | 'CHAIR'>;
              userName: string;
              userEmail: string;
              userAffiliation: string;
            }>,
          }))
        )
      );
      const serverCommittee: CommitteeMember[] = [];
      for (const { memberships: list } of membershipLists) {
        for (const membership of list) {
          if (!membership.roles.includes('REVIEWER')) continue;
          serverCommittee.push({
            id: membership.id,
            userId: membership.userId,
            name: membership.userName,
            email: membership.userEmail,
            affiliation: membership.userAffiliation,
            conferenceId: membership.conferenceId,
            role: 'Reviewer',
            status:
              membership.status === 'ACTIVE'
                ? 'Active'
                : membership.status === 'INVITED'
                  ? 'Invited'
                  : 'Declined',
            assignedCount: 0,
            completedReviews: 0,
            topics: [],
            coiInstitutions: [],
          });
        }
      }
      if (serverCommittee.length > 0) {
        setCommittee((prev) => {
          const byId = new Map(
            prev.filter((member) => !isServerRecordId(member.id)).map((member) => [member.id, member])
          );
          for (const member of serverCommittee) {
            const duplicate = Array.from(byId.values()).find(
              (candidate) =>
                candidate.conferenceId === member.conferenceId &&
                candidate.email.toLowerCase() === member.email.toLowerCase()
            );
            if (duplicate) {
              byId.set(duplicate.id, {
                ...duplicate,
                userId: member.userId,
                name: member.name,
                affiliation: member.affiliation,
                status: member.status,
              });
            } else {
              byId.set(member.id, member);
            }
          }
          return Array.from(byId.values());
        });
      }
    }

    setInvitations((prev) => upsertById(prev, workspace.invitations.map(mapServerInvitation)));
    setNotifications((prev) => upsertById(prev, workspace.notifications.map(mapServerNotification)));

    const activeUser = currentUserRef.current;
    if (activeUser && activeUser.id === userId) {
      const available = availableRolesFor(activeUser, mergedMemberships);
      const activeRole = available.includes(activeUser.activeRole)
        ? activeUser.activeRole
        : (available[0] ?? 'Author');
      if (activeRole !== activeUser.activeRole) {
        const updatedUser = { ...activeUser, activeRole };
        currentUserRef.current = updatedUser;
        setCurrentUser(updatedUser);
      }
      if (activeRole !== 'Admin') {
        const list = conferencesForRole(
          activeUser,
          activeRole,
          mergedMemberships,
          mergedConferences
        );
        setActiveConferenceIdState((prev) =>
          list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? '')
        );
      }
    }
  };

  const refreshServerWorkspace = async (): Promise<void> => {
    if (!currentUser) return;
    try {
      await syncServerWorkspace(currentUser.id);
    } catch (error) {
      addToast(
        'Workspace Sync Failed',
        getApiErrorMessage(error, 'Could not refresh server conference data.'),
        'warning'
      );
    }
  };

  const refreshServerAssignments = async (conferenceId: string): Promise<void> => {
    if (!isServerRecordId(conferenceId)) return;
    try {
      const { assignments: serverAssignments } = await listServerAssignments(conferenceId);
      const prototypeAssignments = assignmentsRef.current.filter(
        (assignment) => !isServerRecordId(assignment.paperId)
      );
      const next = [...prototypeAssignments, ...serverAssignments.map(mapServerAssignment)];
      assignmentsRef.current = next;
      setAssignments(next);
    } catch (error) {
      addToast(
        'Assignment Sync Failed',
        getApiErrorMessage(error, 'Could not load persisted reviewer assignments.'),
        'warning'
      );
    }
  };

  const applyServerConference = (dto: ServerConferenceDto): Conference => {
    const mapped = mapServerConference(
      dto,
      conferencesRef.current.find((entry) => entry.id === dto.id)
    );
    const next = upsertById(conferencesRef.current, [mapped]);
    conferencesRef.current = next;
    setConferences(next);
    return mapped;
  };

  // Restore the signed-in identity from the server session on every page load.
  // There is no client-side or demo fallback when the session is absent.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await authMe();
        if (cancelled) return;
        applyAuthUser(result.user);
        try {
          await syncServerWorkspace(result.user.id);
        } catch (error) {
          addToast(
            'Workspace Sync Failed',
            getApiErrorMessage(error, 'Could not load server conference data.'),
            'warning'
          );
        }
      } catch (error) {
        if (cancelled) return;
        setCurrentUser(null);
        if (!(error instanceof ApiClientError && error.status === 401)) {
          addToast(
            'Session Check Failed',
            'Could not verify your session with the AICMS service. Please sign in again.',
            'error'
          );
        }
      } finally {
        if (!cancelled) setAuthReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After a development user switch, land in the requested workspace once the
  // reloaded user's server memberships have been synchronized. Keep the hint
  // across refreshes until the user switches workspace or logs out.
  useEffect(() => {
    if (!currentUser) return;
    const rawHint = sessionStorage.getItem('aicms_dev_switch_role');
    if (!rawHint) return;
    let hint: { userId?: string; role?: UserRole } | null = null;
    try {
      hint = JSON.parse(rawHint);
    } catch {
      sessionStorage.removeItem('aicms_dev_switch_role');
      return;
    }
    if (!hint || hint.userId !== currentUser.id || !hint.role) return;
    if (!availableRoles.includes(hint.role)) return;
    if (currentUser.activeRole !== hint.role) selectWorkspace(currentUser, hint.role);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, availableRoles]);

  // Authentication & Session
  const login = async (email: string, pass: string) => {
    try {
      const result = await authLogin(email.trim().toLowerCase(), pass);
      if (result.requiresTwoFactor) {
        return { success: true, requires2FA: true };
      }
      if (!result.user) {
        return { success: false, error: 'Authentication failed.' };
      }
      sessionStorage.removeItem('aicms_dev_switch_role');
      const role = applyAuthUser(result.user);
      try {
        await syncServerWorkspace(result.user.id);
      } catch (error) {
        addToast(
          'Workspace Sync Failed',
          getApiErrorMessage(error, 'Could not load server conference data.'),
          'warning'
        );
      }
      recordEvent('LOGIN', `User ${result.user.email} signed into system with role ${role}`, 'login');
      addToast('Welcome back!', `Logged in as ${result.user.name} (${role})`, 'success');
      return { success: true, requires2FA: false, role };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Authentication failed.'),
        errorCode: error instanceof ApiClientError ? error.code : undefined,
      };
    }
  };

  const verify2FA = async (input: TwoFactorVerifyInput) => {
    try {
      const result = await authVerifyTwoFactor(input);
      const role = applyAuthUser(result.user);
      try {
        await syncServerWorkspace(result.user.id);
      } catch (error) {
        addToast(
          'Workspace Sync Failed',
          getApiErrorMessage(error, 'Could not load server conference data.'),
          'warning'
        );
      }
      addToast('2FA Verified', 'Identity authenticated successfully.', 'success');
      return { success: true, role };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Verification failed.') };
    }
  };

  const logout = async () => {
    const actor = currentUser;
    try {
      await authLogout();
    } catch (error) {
      addToast(
        'Sign Out Warning',
        getApiErrorMessage(error, 'Could not confirm sign-out with the server.'),
        'warning'
      );
    }
    if (actor) {
      recordEvent('LOGOUT', `User ${actor.email} logged out of session`, 'login');
    }
    sessionStorage.removeItem('aicms_dev_switch_role');
    setCurrentUser(null);
    addToast('Logged Out', 'Your session has ended successfully.', 'info');
  };

  const switchRole = (newRole: UserRole) => {
    if (!currentUser) return;
    if (!availableRoles.includes(newRole)) {
      addToast('Role Unavailable', `You do not hold the ${newRole} role.`, 'error');
      return;
    }
    sessionStorage.removeItem('aicms_dev_switch_role');
    selectWorkspace(currentUser, newRole);
    recordEvent('SWITCH_ROLE', `User ${currentUser.email} switched active role to ${newRole}`, 'login');
    addToast('Role Switched', `Active workspace changed to ${newRole}.`, 'info');
  };

  const registerUser = async (
    name: string,
    email: string,
    password: string,
    affiliation: string,
    country: string,
    interests: string[]
  ): Promise<{
    success: boolean;
    error?: string;
    verificationRequired?: boolean;
    verificationExpiresInSeconds?: number;
    resendAvailableInSeconds?: number;
    role?: UserRole;
  }> => {
    try {
      const result = await authRegister({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        affiliation: affiliation.trim(),
        country: country.trim(),
        interests,
      });
      const normalizedEmail = result.user.email.toLowerCase();
      const now = new Date().toISOString();
      const newUser = domainUserFromAuth(result.user);

      // Keep the server-created identity in the prototype directory so
      // co-author lookup and admin views can resolve the account.
      setUsers((prev) =>
        prev.some((entry) => entry.id === newUser.id) ? prev : [...prev, newUser]
      );

      // Co-author invitations: when a person registers with an e-mail address that
      // was listed as a co-author, link the account to those papers and make them
      // an Author in each of those conferences.
      const pendingCoAuthor = coAuthorInvitations.filter(
        (inv) => inv.status === 'Pending' && inv.email.toLowerCase() === normalizedEmail
      );
      if (pendingCoAuthor.length > 0) {
        const linkedNotifications: AppNotification[] = [];
        pendingCoAuthor.forEach((inv, idx) => {
          addRoleToMembership(newUser.id, inv.conferenceId, 'Author');
          linkedNotifications.push({
            id: `notif-${Date.now()}-coreg-${idx}`,
            userId: newUser.id,
            title: `Linked to paper ${inv.paperId}`,
            message: `You are listed as a co-author of paper ${inv.paperId}. It now appears on your Author dashboard.`,
            link: `/author/papers/${inv.paperId}`,
            read: false,
            createdAt: now,
            type: 'submission',
            conferenceId: inv.conferenceId,
          });
          if (inv.invitedBy) {
            linkedNotifications.push({
              id: `notif-${Date.now()}-coreg-sub-${idx}`,
              userId: inv.invitedBy,
              title: `Co-author registered: ${inv.paperId}`,
              message: `${newUser.name} (${normalizedEmail}) created an account and is now linked to paper ${inv.paperId}.`,
              link: `/author/papers/${inv.paperId}`,
              read: false,
              createdAt: now,
              type: 'submission',
              conferenceId: inv.conferenceId,
            });
          }
        });
        setCoAuthorInvitations((prev) =>
          prev.map((inv) =>
            pendingCoAuthor.some((p) => p.id === inv.id)
              ? { ...inv, status: 'Registered' as const, registeredAt: now }
              : inv
          )
        );
        // Fetch the remaining details from the new account into the paper.
        setPapers((prev) =>
          prev.map((paper) => {
            if (!pendingCoAuthor.some((inv) => inv.paperId === paper.id)) return paper;
            return {
              ...paper,
              authors: paper.authors.map((a) =>
                a.email.toLowerCase() === normalizedEmail
                  ? {
                      ...a,
                      name: newUser.name,
                      affiliation: newUser.affiliation,
                      country: newUser.country,
                    }
                  : a
              ),
            };
          })
        );
        setNotifications((prev) => [...linkedNotifications, ...prev]);
      }

      recordEvent(
        'REGISTER',
        `New user registered: ${result.user.email} (${affiliation})`,
        'submission'
      );
      addToast(
        'Account Created',
        'Check your inbox for a 6-digit verification code to activate your account.',
        'success'
      );
      if (pendingCoAuthor.length > 0) {
        addToast(
          'Co-author Papers Linked',
          `${pendingCoAuthor.length} paper(s) listing you as co-author were linked to your new account.`,
          'info'
        );
      }
      return {
        success: true,
        verificationRequired: result.verificationRequired,
        verificationExpiresInSeconds: result.verificationExpiresInSeconds,
        resendAvailableInSeconds: result.resendAvailableInSeconds,
      };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Registration failed.') };
    }
  };

  const verifyEmailCode = async (email: string, code: string) => {
    try {
      const result = await authVerifyEmail(email.trim().toLowerCase(), code.trim());
      setUsers((prev) =>
        prev.map((entry) =>
          entry.id === result.user.id
            ? { ...entry, ...domainUserFromAuth(result.user, entry.activeRole) }
            : entry
        )
      );
      addToast(
        'Email Verified',
        'Your account is now activated. You may proceed to sign in.',
        'success'
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Verification failed.') };
    }
  };

  const resendVerificationEmail = async (email: string) => {
    try {
      const result = await authResendVerification(email.trim().toLowerCase());
      addToast(
        'Verification Code Sent',
        'If that account exists and is not yet verified, a new verification code has been sent.',
        'info'
      );
      return { success: true, retryAfterSeconds: result.retryAfterSeconds };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Could not resend the verification code.'),
      };
    }
  };

  const requestPasswordReset = async (email: string) => {
    try {
      await authForgotPassword(email.trim().toLowerCase());
      addToast(
        'Reset Link Requested',
        'If an account exists for that e-mail address, a password reset link has been sent.',
        'success'
      );
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Could not request a password reset.'),
      };
    }
  };

  const resetPassword = async (token: string, newPassword: string) => {
    try {
      await authResetPassword(token, newPassword);
      addToast(
        'Password Reset Complete',
        'Your old credentials have been invalidated. Please sign in with your new password.',
        'success'
      );
      return { success: true };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Unable to reset password.') };
    }
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!currentUser) {
      return { success: false, error: 'You must be signed in to change your password.' };
    }
    try {
      await authChangePassword(currentPassword, newPassword);
      recordEvent('CHANGE_PASSWORD', `User ${currentUser.email} updated account password`, 'login');
      addToast('Password Changed', 'Your account password has been updated.', 'success');
      return { success: true };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Unable to change password.') };
    }
  };

  const updateUserProfile = async (updates: Partial<User>) => {
    if (!currentUser) {
      return { success: false, error: 'You must be signed in to update your profile.' };
    }
    const patch: UpdateProfileInput = {};
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.affiliation !== undefined) patch.affiliation = updates.affiliation;
    if (updates.country !== undefined) patch.country = updates.country;
    if (updates.interests !== undefined) patch.interests = updates.interests;
    if (updates.coiInstitutions !== undefined) patch.coiInstitutions = updates.coiInstitutions;
    if (updates.orcid !== undefined) patch.orcid = updates.orcid ?? null;
    if (updates.bio !== undefined) patch.bio = updates.bio ?? null;
    if (updates.avatarUrl !== undefined) patch.avatarUrl = updates.avatarUrl ?? null;
    try {
      const result = await authUpdateMe(patch);
      syncAuthUser(result.user);
      const updatedUser = domainUserFromAuth(result.user, currentUser.activeRole);
      // Sync committee profile if user is on committee
      setCommittee((prev) =>
        prev.map((c) =>
          c.userId === updatedUser.id || c.email.toLowerCase() === updatedUser.email.toLowerCase()
            ? {
                ...c,
                name: updatedUser.name,
                affiliation: updatedUser.affiliation,
                topics: updatedUser.interests.length > 0 ? updatedUser.interests : c.topics,
              }
            : c
        )
      );
      recordEvent('UPDATE_PROFILE', `Profile details updated for ${updatedUser.email}`, 'submission');
      addToast('Profile Saved', 'Your profile and preferences have been updated.', 'success');
      return { success: true };
    } catch (error) {
      return { success: false, error: getApiErrorMessage(error, 'Unable to update profile.') };
    }
  };

  const startTwoFactorSetup = async () => {
    try {
      const result = await authSetupTwoFactor();
      return { success: true, secret: result.secret, otpauthUri: result.otpauthUri };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Could not start two-factor setup.'),
      };
    }
  };

  const enableTwoFactor = async (code: string) => {
    if (!currentUser) {
      return { success: false, error: 'You must be signed in to enable two-factor authentication.' };
    }
    try {
      const result = await authEnableTwoFactor(code);
      setCurrentUser((prev) => (prev ? { ...prev, twoFactorEnabled: true } : prev));
      setUsers((prev) =>
        prev.map((entry) =>
          entry.id === currentUser.id ? { ...entry, twoFactorEnabled: true } : entry
        )
      );
      recordEvent(
        'TOGGLE_2FA',
        `Two-factor authentication enabled for ${currentUser.email}`,
        'login'
      );
      addToast(
        '2FA Enabled',
        'A verification code will be required at every sign-in. Store your recovery codes safely.',
        'success'
      );
      return { success: true, recoveryCodes: result.recoveryCodes };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Could not enable two-factor authentication.'),
      };
    }
  };

  const disableTwoFactor = async (password: string, code: string) => {
    if (!currentUser) {
      return { success: false, error: 'You must be signed in to disable two-factor authentication.' };
    }
    try {
      await authDisableTwoFactor(password, code);
      setCurrentUser((prev) => (prev ? { ...prev, twoFactorEnabled: false } : prev));
      setUsers((prev) =>
        prev.map((entry) =>
          entry.id === currentUser.id ? { ...entry, twoFactorEnabled: false } : entry
        )
      );
      recordEvent(
        'TOGGLE_2FA',
        `Two-factor authentication disabled for ${currentUser.email}`,
        'login'
      );
      addToast(
        '2FA Disabled',
        'Two-factor verification is turned off. Other sessions were signed out.',
        'warning'
      );
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: getApiErrorMessage(error, 'Could not disable two-factor authentication.'),
      };
    }
  };

  const setActiveConferenceId = (id: string) => {
    if (!currentUser || currentUser.roles.includes('Admin')) return;
    const allowed = conferencesForRole(
      currentUser,
      currentUser.activeRole,
      memberships,
      conferences
    );
    const conf = allowed.find((c) => c.id === id);
    if (!conf) {
      addToast(
        'Conference Unavailable',
        'You can only switch to a conference you hold in the active role.',
        'error'
      );
      return;
    }
    setActiveConferenceIdState(id);
    setLastConferenceByRoleByUser((prev) => ({
      ...prev,
      [currentUser.id]: {
        ...(prev[currentUser.id] || {}),
        [currentUser.activeRole as ConferenceRole]: id,
      },
    }));
    addToast('Conference Selected', `Active context: ${conf.name}`, 'info');
  };

  // Submit Paper (server-backed for real conference UUIDs)
  const submitPaper = async (
    data: Partial<Paper> & {
      manuscriptFile: { name: string; size: number };
      sourceFile?: File;
      supplementaryFiles?: { name: string; size: number }[];
    }
  ): Promise<string> => {
    const targetConferenceId =
      data.conferenceId || activeConferenceId;
    if (isServerRecordId(targetConferenceId)) {
      if (!data.sourceFile) {
        addToast('PDF Required', 'Select a manuscript PDF before submitting.', 'error');
        return '';
      }
      const targetConf = conferences.find((c) => c.id === targetConferenceId);
      if (!targetConf) {
        addToast('Conference Not Available', 'Select a server-backed conference before submitting.', 'error');
        return '';
      }
      if (!currentUser) {
        addToast('Sign In Required', 'Sign in before submitting a paper.', 'error');
        return '';
      }
      try {
        const manuscript = await serverFileToApiInput(data.sourceFile);
        const authors = (data.authors && data.authors.length > 0
          ? data.authors
          : [{
              name: currentUser.name,
              email: currentUser.email,
              affiliation: currentUser.affiliation,
              country: currentUser.country,
              isCorresponding: true,
            }]
        ).map((author) => ({
          name: author.name,
          email: author.email,
          affiliation: author.affiliation,
          country: author.country,
          isCorresponding: author.isCorresponding,
        }));
        const reviewerCopy = await buildServerReviewerCopy(data.sourceFile, 1, authors);
        const trackId = targetConf.cfp?.tracks?.length
          ? undefined
          : undefined;
        const { paper } = await submitServerPaper({
          conferenceId: targetConferenceId,
          ...(trackId ? { trackId } : {}),
          title: data.title || 'Untitled Manuscript',
          abstract: data.abstract || '',
          keywords: data.keywords || [],
          paperType: data.type || 'Full Paper',
          authors,
          coiInstitutions: data.coiList,
          manuscript,
          ...reviewerCopy,
        });
        const mapped = mapServerPaper(paper);
        setPapers((prev) => upsertById(prev, [mapped]));
        await refreshServerWorkspace();
        recordEvent('SUBMIT_PAPER', `Author submitted ${paper.reference}: "${paper.title}"`, 'submission', paper.id, targetConferenceId);
        addToast('Paper Submitted', `Assigned reference ID ${paper.reference}.`, 'success');
        if (!reviewerCopy.anonymization.authorBlockFound || reviewerCopy.anonymization.warning) {
          addToast(
            'Chair Review Required',
            'The anonymized reviewer copy needs manual review before reviewers can access it.',
            'warning'
          );
        }
        return paper.id;
      } catch (error) {
        addToast('Paper Submission Failed', getApiErrorMessage(error, 'Could not submit the manuscript.'), 'error');
        return '';
      }
    }

    const maxNumericId = papers.reduce((max, p) => {
      const match = /^P-(\d+)$/i.exec(p.id);
      if (!match) return max;
      const num = parseInt(match[1], 10);
      return Number.isFinite(num) && num > max ? num : max;
    }, 1000);
    const paperId = `P-${maxNumericId + 1}`;
    const now = new Date().toISOString();
    const authorUser = currentUser || users[0];
    const targetConf =
      conferences.find((c) => c.id === (data.conferenceId || activeConferenceId)) || activeConference;
    if (!targetConferenceId) {
      addToast('Submission Unavailable', 'Select a conference before submitting a paper.', 'error');
      return '';
    }

    const suppEntries = (data.supplementaryFiles || []).map((sf) => ({
      name: sf.name,
      size: sf.size,
      uploadedAt: now,
      type: 'supplementary' as const,
      version: 1,
    }));

    // Resolve the author list. Co-authors that already have an AICMS account use
    // the details from that account; the rest keep what the submitter entered and
    // are invited by e-mail below.
    const submittedAuthors =
      data.authors && data.authors.length > 0
        ? data.authors
        : [
            {
              name: authorUser.name,
              email: authorUser.email,
              affiliation: authorUser.affiliation,
              country: authorUser.country,
              isCorresponding: true,
            },
          ];
    const resolvedAuthors = submittedAuthors.map((a) => {
      const cleanEmail = a.email.trim();
      if (cleanEmail.toLowerCase() === authorUser.email.toLowerCase()) return a;
      const matched = users.find((u) => u.email.toLowerCase() === cleanEmail.toLowerCase());
      if (matched) {
        return {
          ...a,
          name: matched.name,
          email: matched.email,
          affiliation: matched.affiliation,
          country: matched.country || a.country,
        };
      }
      return { ...a, email: cleanEmail, affiliation: a.affiliation || 'Pending registration' };
    });

    const newPaper: Paper = {
      id: paperId,
      conferenceId: targetConferenceId,
      title: data.title || 'Untitled Manuscript',
      abstract: data.abstract || '',
      keywords: data.keywords || ['Artificial Intelligence'],
      track: data.track || targetConf.cfp?.tracks[0] || 'Artificial Intelligence & Machine Learning',
      type: data.type || 'Full Paper',
      authors: resolvedAuthors,
      authorId: authorUser.id,
      coiList: data.coiList || [authorUser.affiliation],
      status: 'Submitted',
      submittedAt: now,
      updatedAt: now,
      files: [
        // Keep the manuscript last: paper detail, reviewer, and chair views
        // treat the final file entry as the current manuscript.
        ...suppEntries,
        {
          name: data.manuscriptFile.name,
          size: data.manuscriptFile.size,
          uploadedAt: now,
          type: 'manuscript',
          version: 1,
        },
      ],
      versionHistory: [
        {
          version: 1,
          status: 'Submitted',
          note: 'Manuscript uploaded via submission portal with AI prefill verification.',
          timestamp: now,
          fileName: data.manuscriptFile.name,
        },
      ],
    };

    // Double-blind: build the anonymized review copy automatically (real PDF).
    if (data.sourceFile) {
      putOriginalPdf(paperId, 1, data.sourceFile);
      const { reviewVersion } = await buildAnonymizedReviewVersion({
        paperId,
        version: 1,
        authors: resolvedAuthors,
        file: data.sourceFile,
        now,
      });
      newPaper.reviewVersion = reviewVersion;
    } else {
      newPaper.reviewVersion = buildReviewVersion(newPaper, now);
    }

    setPapers((prev) => [newPaper, ...prev]);

    // R4: submitting a paper automatically grants Author for that conference.
    addRoleToMembership(authorUser.id, targetConferenceId, 'Author');
    if (currentUser && currentUser.activeRole === 'Author') {
      setActiveConferenceIdState(targetConferenceId);
      setLastConferenceByRoleByUser((prev) => ({
        ...prev,
        [currentUser.id]: {
          ...(prev[currentUser.id] || {}),
          Author: targetConferenceId,
        },
      }));
    }

    // Co-authors: registered users are linked right away, everyone else gets an
    // e-mail invitation to register (their details are linked after they do).
    const coAuthorList = resolvedAuthors.filter(
      (a) => a.email.trim() && a.email.trim().toLowerCase() !== authorUser.email.toLowerCase()
    );
    const newCoInvites: CoAuthorInvitation[] = [];
    const coEmails: OutboxEmail[] = [];
    const coNotifications: AppNotification[] = [];
    coAuthorList.forEach((co, idx) => {
      const stamp = `${Date.now()}-${idx}`;
      const matched = users.find((u) => u.email.toLowerCase() === co.email.trim().toLowerCase());
      if (matched) {
        addRoleToMembership(matched.id, targetConferenceId, 'Author');
        coNotifications.push({
          id: `notif-${stamp}-co`,
          userId: matched.id,
          title: `Added as co-author: ${paperId}`,
          message: `${authorUser.name} listed you as a co-author of "${newPaper.title}" (${targetConf.acronym}).`,
          link: `/author/papers/${paperId}`,
          read: false,
          createdAt: now,
          type: 'submission',
          conferenceId: targetConferenceId,
        });
        coEmails.push({
          id: `mail-${stamp}-co`,
          to: matched.email,
          subject: `You were added as a co-author on ${paperId} - ${targetConf.acronym}`,
          body: `Dear ${matched.name},\n\n${authorUser.name} added you as a co-author of "${newPaper.title}", submitted to ${targetConf.name}.\n\nYou already have an AICMS account, so sign in as usual. The paper now appears on your Author dashboard for this conference.`,
          actionUrl: `#/author/papers/${paperId}`,
          actionText: 'View Paper',
          sentAt: now,
          type: 'submission_confirm',
          conferenceId: targetConferenceId,
        });
      } else {
        const token = `co-${paperId.toLowerCase()}-${stamp}`;
        newCoInvites.push({
          id: `coinv-${stamp}`,
          token,
          email: co.email.trim(),
          name: co.name,
          paperId,
          conferenceId: targetConferenceId,
          invitedBy: authorUser.id,
          invitedAt: now,
          status: 'Pending',
        });
        coEmails.push({
          id: `mail-${stamp}-coinv`,
          to: co.email.trim(),
          subject: `You were added as a co-author on ${paperId} - ${targetConf.acronym}`,
          body: `Dear ${co.name || 'Colleague'},\n\n${authorUser.name} listed you as a co-author of "${newPaper.title}", submitted to ${targetConf.name}.\n\nYou do not have an AICMS account yet. Please register with this e-mail address (${co.email.trim()}). Your account starts as an Author account and is linked to this paper automatically, and your remaining details are taken from your profile.`,
          actionUrl: `#/invite/co-author/${encodeURIComponent(token)}`,
          actionText: 'Register and Join Paper',
          sentAt: now,
          type: 'invitation',
          conferenceId: targetConferenceId,
        });
      }
    });
    if (newCoInvites.length > 0) setCoAuthorInvitations((prev) => [...newCoInvites, ...prev]);
    if (coNotifications.length > 0) setNotifications((prev) => [...coNotifications, ...prev]);
    if (coEmails.length > 0) setEmails((prev) => [...coEmails, ...prev]);

    // Send confirmation email
    const confirmMail: OutboxEmail = {
      id: `mail-${Date.now()}`,
      to: authorUser.email,
      subject: `Submission Receipt: ${paperId} - ${targetConf.name}`,
      body: `Dear ${authorUser.name},\n\nYour manuscript "${newPaper.title}" has been successfully submitted to ${targetConf.name}.\nPaper ID: ${paperId}\nTrack: ${newPaper.track}\n\nYou may monitor review status on your Author dashboard.`,
      actionUrl: `#/author/papers/${paperId}`,
      actionText: 'Track Submission Status',
      sentAt: now,
      type: 'submission_confirm',
      conferenceId: targetConferenceId,
    };
    setEmails((prev) => [confirmMail, ...prev]);

    // Send notification to the conference's Chair
    const chairUser = findConferenceChair(targetConferenceId);
    if (chairUser) {
      const chairNotif: AppNotification = {
        id: `notif-${Date.now()}-chair`,
        userId: chairUser.id,
        title: `New Paper Submitted: ${paperId}`,
        message: `"${newPaper.title}" was submitted to ${newPaper.track} by ${authorUser.name}.`,
        link: `/chair/papers/${paperId}`,
        read: false,
        createdAt: now,
        type: 'submission',
        conferenceId: targetConferenceId,
      };
      setNotifications((prev) => [chairNotif, ...prev]);
    }

    // Send notification to Author
    const authorNotif: AppNotification = {
      id: `notif-${Date.now()}-author`,
      userId: authorUser.id,
      title: `Paper Submitted (${paperId})`,
      message: `Your paper has entered the review pipeline for ${targetConf.acronym}.`,
      link: `/author/papers/${paperId}`,
      read: false,
      createdAt: now,
      type: 'submission',
      conferenceId: targetConferenceId,
    };
    setNotifications((prev) => [authorNotif, ...prev]);

    recordEvent(
      'SUBMIT_PAPER',
      `Author ${authorUser.email} submitted ${paperId}: "${newPaper.title}"`,
      'submission',
      paperId,
      targetConferenceId
    );
    addToast('Paper Submitted!', `Assigned reference ID ${paperId}. Confirmation dispatched to outbox.`, 'success');
    if (newCoInvites.length > 0) {
      addToast(
        'Co-author Invitations Sent',
        `${newCoInvites.length} co-author(s) are not registered yet. Invitation e-mail(s) were sent (see Outbox).`,
        'info'
      );
    }

    return paperId;
  };

  // Authors may update a submitted paper only until the submission deadline.
  const getSubmissionUpdateWindow = (
    paperId: string
  ): { open: boolean; deadline: string; reason?: string } => {
    const paper = papers.find((p) => p.id === paperId);
    if (!paper) return { open: false, deadline: '', reason: 'Paper not found.' };
    const conf = conferences.find((c) => c.id === paper.conferenceId);
    const deadline = conf?.cfp?.deadlines?.submission || '';
    const editable: PaperStatus[] = ['Submitted', 'Under Review'];
    if (!editable.includes(paper.status)) {
      return {
        open: false,
        deadline,
        reason: `Papers with status "${paper.status}" cannot be updated.`,
      };
    }
    if (
      deadline &&
      isDeadlinePassed(deadline, {
        useRealDate: isServerRecordId(conf?.id),
        simulatedDate: simulatedCurrentDate,
      })
    ) {
      return {
        open: false,
        deadline,
        reason: `The submission deadline (${deadline}) has passed. Updates are no longer available.`,
      };
    }
    return { open: true, deadline };
  };

  const updateSubmission = async (
    paperId: string,
    updates: {
      title?: string;
      abstract?: string;
      keywords?: string[];
      track?: string;
      type?: string;
      manuscriptFile?: { name: string; size: number };
      sourceFile?: File;
    }
  ): Promise<{ success: boolean; error?: string }> => {
    const target = papers.find((p) => p.id === paperId);
    if (!target) return { success: false, error: 'Paper not found.' };

    if (isServerRecordId(paperId)) {
      try {
        let manuscript: PaperManuscriptInput | undefined;
        let reviewerCopy:
          | { anonymizedManuscript?: PaperManuscriptInput; anonymization: AnonymizationMetadata }
          | undefined;
        if (updates.sourceFile) {
          manuscript = await serverFileToApiInput(updates.sourceFile);
          const nextVersion = target.files.reduce((max, file) => Math.max(max, file.version || 1), 1) + 1;
          reviewerCopy = await buildServerReviewerCopy(updates.sourceFile, nextVersion, target.authors);
        }
        const trackId = target.track
          ? conferences
              .find((conference) => conference.id === target.conferenceId)
              ?.cfp?.tracks.includes(target.track)
            ? undefined
            : undefined
          : undefined;
        const { paper } = await updateServerSubmission(paperId, {
          ...(updates.title !== undefined ? { title: updates.title } : {}),
          ...(updates.abstract !== undefined ? { abstract: updates.abstract } : {}),
          ...(updates.keywords !== undefined ? { keywords: updates.keywords } : {}),
          ...(updates.type !== undefined ? { paperType: updates.type } : {}),
          authors: target.authors.map((author) => ({
            name: author.name,
            email: author.email,
            affiliation: author.affiliation,
            country: author.country,
            isCorresponding: author.isCorresponding,
          })),
          ...(trackId ? { trackId } : {}),
          ...(manuscript ? { manuscript } : {}),
          ...(reviewerCopy ?? {}),
        });
        setPapers((prev) => upsertById(prev, [mapServerPaper(paper)]));
        await refreshServerWorkspace();
        addToast('Submission Updated', 'Your server-backed submission was updated.', 'success');
        if (reviewerCopy && (!reviewerCopy.anonymization.authorBlockFound || reviewerCopy.anonymization.warning)) {
          addToast(
            'Chair Review Required',
            'The anonymized reviewer copy needs manual review before reviewers can access it.',
            'warning'
          );
        }
        return { success: true };
      } catch (error) {
        const message = getApiErrorMessage(error, 'Could not update the submission.');
        addToast('Update Failed', message, 'error');
        return { success: false, error: message };
      }
    }

    const isOwner =
      Boolean(currentUser) &&
      (target.authorId === currentUser!.id ||
        target.authors.some((a) => a.email.toLowerCase() === currentUser!.email.toLowerCase()));
    if (!isOwner) {
      return { success: false, error: 'Only the authors of this paper can update it.' };
    }

    const updateWindow = getSubmissionUpdateWindow(paperId);
    if (!updateWindow.open) {
      const error = updateWindow.reason || 'Updates are closed for this paper.';
      addToast('Update Not Allowed', error, 'error');
      return { success: false, error };
    }

    const now = new Date().toISOString();
    const nextVersion = updates.manuscriptFile
      ? target.files.reduce((max, f) => Math.max(max, f.version || 1), 1) + 1
      : target.files.reduce((max, f) => Math.max(max, f.version || 1), 1);

    const changed: string[] = [];
    if (updates.title !== undefined && updates.title !== target.title) changed.push('title');
    if (updates.abstract !== undefined && updates.abstract !== target.abstract) changed.push('abstract');
    if (updates.keywords && updates.keywords.join(',') !== target.keywords.join(',')) changed.push('keywords');
    if (updates.track !== undefined && updates.track !== target.track) changed.push('track');
    if (updates.type !== undefined && updates.type !== target.type) changed.push('paper type');
    if (updates.manuscriptFile) changed.push('manuscript file');
    if (changed.length === 0) {
      return { success: false, error: 'No changes to save.' };
    }

    const nextFiles = updates.manuscriptFile
      ? [
          ...target.files,
          {
            name: updates.manuscriptFile.name,
            size: updates.manuscriptFile.size,
            uploadedAt: now,
            type: 'manuscript' as const,
            version: nextVersion,
          },
        ]
      : target.files;

    const updated: Paper = {
      ...target,
      title: updates.title ?? target.title,
      abstract: updates.abstract ?? target.abstract,
      keywords: updates.keywords ?? target.keywords,
      track: updates.track ?? target.track,
      type: updates.type ?? target.type,
      files: nextFiles,
      updatedAt: now,
      versionHistory: [
        ...target.versionHistory,
        {
          version: nextVersion,
          status: target.status,
          note: `Submission updated by author before the deadline (${changed.join(', ')}).`,
          timestamp: now,
          fileName: updates.manuscriptFile?.name || nextFiles[nextFiles.length - 1]?.name || '',
        },
      ],
    };
    // Re-generate the anonymized review copy when a new manuscript is uploaded.
    if (updates.manuscriptFile) {
      if (updates.sourceFile) {
        putOriginalPdf(paperId, nextVersion, updates.sourceFile);
        const { reviewVersion } = await buildAnonymizedReviewVersion({
          paperId,
          version: nextVersion,
          authors: updated.authors,
          file: updates.sourceFile,
          now,
        });
        updated.reviewVersion = reviewVersion;
      } else {
        updated.reviewVersion = buildReviewVersion(updated, now);
      }
    } else if (!updated.reviewVersion) {
      // Text-only updates keep the existing review copy untouched.
      updated.reviewVersion = buildReviewVersion(updated, now);
    }

    setPapers((prev) => prev.map((p) => (p.id === paperId ? updated : p)));

    const chairUser = findConferenceChair(target.conferenceId);
    if (chairUser) {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-upd-chair`,
          userId: chairUser.id,
          title: `Submission Updated: ${paperId}`,
          message: `Author updated ${changed.join(', ')} for "${updated.title}" before the submission deadline.`,
          link: `/chair/papers/${paperId}`,
          read: false,
          createdAt: now,
          type: 'submission',
          conferenceId: target.conferenceId,
        },
        ...prev,
      ]);
    }

    recordEvent(
      'UPDATE_SUBMISSION',
      `Author ${currentUser?.email} updated ${paperId} (${changed.join(', ')})`,
      'submission',
      paperId,
      target.conferenceId
    );
    addToast('Submission Updated', `Changes saved. Update window closes on ${updateWindow.deadline || 'the deadline'}.`, 'success');
    return { success: true };
  };

  const withdrawPaper = async (paperId: string) => {
    const target = papers.find((p) => p.id === paperId);
    if (!target) return;
    if (isServerRecordId(paperId)) {
      try {
        const { paper } = await withdrawServerPaper(paperId);
        setPapers((prev) => upsertById(prev, [mapServerPaper(paper)]));
        addToast('Submission Withdrawn', `Paper ${paper.reference} was withdrawn.`, 'info');
      } catch (error) {
        addToast('Withdrawal Failed', getApiErrorMessage(error, 'Could not withdraw the submission.'), 'error');
      }
      return;
    }
    setPapers((prev) => prev.filter((p) => p.id !== paperId));
    const nextAssignments = assignmentsRef.current.filter((a) => a.paperId !== paperId);
    assignmentsRef.current = nextAssignments;
    setAssignments(nextAssignments);
    recordEvent('WITHDRAW_PAPER', `Author withdrew submission ${paperId}: "${target.title}"`, 'submission', paperId);
    addToast('Submission Withdrawn', `Paper ${paperId} removed from active submissions.`, 'info');
  };

  // Revise Paper
  const revisePaper = async (
    paperId: string,
    file: { name: string; size: number; sourceFile?: File },
    notes?: string
  ) => {
    if (isServerRecordId(paperId)) {
      if (!file.sourceFile) {
        addToast('PDF Required', 'Select the revised manuscript PDF before uploading.', 'error');
        return;
      }
      try {
        const manuscript = await serverFileToApiInput(file.sourceFile);
        const targetPaper = papers.find((paper) => paper.id === paperId);
        const nextVersion = targetPaper
          ? targetPaper.files.reduce((max, existingFile) => Math.max(max, existingFile.version || 1), 1) + 1
          : 1;
        const reviewerCopy = targetPaper
          ? await buildServerReviewerCopy(file.sourceFile, nextVersion, targetPaper.authors)
          : {
              anonymization: {
                authorBlockFound: false,
                redactedItems: [],
                warning: 'The current author list was unavailable during anonymization.',
              },
            };
        const { paper } = await reviseServerPaper(paperId, {
          manuscript,
          ...reviewerCopy,
          ...(notes ? { note: notes } : {}),
        });
        setPapers((prev) => upsertById(prev, [mapServerPaper(paper)]));
        await refreshServerWorkspace();
        addToast('Revision Submitted', `Revision uploaded for ${paper.reference}.`, 'success');
        if (!reviewerCopy.anonymization.authorBlockFound || reviewerCopy.anonymization.warning) {
          addToast(
            'Chair Review Required',
            'The anonymized reviewer copy needs manual review before reviewers can access it.',
            'warning'
          );
        }
      } catch (error) {
        addToast('Revision Failed', getApiErrorMessage(error, 'Could not submit the revision.'), 'error');
      }
      return;
    }

    const now = new Date().toISOString();
    const targetPaper = papers.find((p) => p.id === paperId);
    if (!targetPaper) return;

    const existingMaxVersion = targetPaper.files.reduce((max, f) => Math.max(max, f.version || 1), 1);
    const nextRevisionVersion = existingMaxVersion + 1;
    let resolvedReviewVersion = buildReviewVersion(
      {
        id: targetPaper.id,
        authors: targetPaper.authors,
        files: [
          ...targetPaper.files,
          {
            name: file.name,
            size: file.size,
            uploadedAt: now,
            type: 'revision' as const,
            version: nextRevisionVersion,
          },
        ],
      },
      now
    );
    if (file.sourceFile) {
      putOriginalPdf(paperId, nextRevisionVersion, file.sourceFile);
      const { reviewVersion } = await buildAnonymizedReviewVersion({
        paperId,
        version: nextRevisionVersion,
        authors: targetPaper.authors,
        file: file.sourceFile,
        now,
      });
      resolvedReviewVersion = reviewVersion;
    }

    setPapers((prev) =>
      prev.map((p) => {
        if (p.id !== paperId) return p;
        const maxExistingVersion = p.files.reduce((max, f) => Math.max(max, f.version || 1), 1);
        const nextVersion = maxExistingVersion + 1;
        const newFile = {
          name: file.name,
          size: file.size,
          uploadedAt: now,
          type: 'revision' as const,
          version: nextVersion,
        };
        return {
          ...p,
          status: 'Under Review' as const,
          updatedAt: now,
          files: [...p.files, newFile],
          reviewVersion:
            nextVersion === nextRevisionVersion
              ? resolvedReviewVersion
              : buildReviewVersion({ id: p.id, authors: p.authors, files: [...p.files, newFile] }, now),
          versionHistory: [
            ...p.versionHistory,
            {
              version: nextVersion,
              status: 'Under Review' as const,
              note: notes || 'Revised manuscript uploaded addressing reviewer feedback.',
              timestamp: now,
              fileName: file.name,
            },
          ],
        };
      })
    );

    const newNotifications: AppNotification[] = [];

    // Notify Chair
    const targetConf = targetPaper
      ? conferences.find((c) => c.id === targetPaper.conferenceId) || activeConference
      : activeConference;
    const conferenceId = targetConf.id || undefined;
    const chairUser = conferenceId ? findConferenceChair(conferenceId) : undefined;
    if (chairUser) {
      newNotifications.push({
        id: `notif-${Date.now()}-rev-chair`,
        userId: chairUser.id,
        title: `Revised Manuscript Uploaded: ${paperId}`,
        message: `Author submitted revised draft for ${paperId}. Paper status returned to Under Review.`,
        link: `/chair/papers/${paperId}`,
        read: false,
        createdAt: now,
        type: 'submission',
        conferenceId,
      });
    }

    // Notify Author
    const authorUser =
      (targetPaper && users.find((u) => u.id === targetPaper.authorId || u.email === targetPaper.authors[0]?.email)) ||
      currentUser;
    if (authorUser) {
      newNotifications.push({
        id: `notif-${Date.now()}-rev-author`,
        userId: authorUser.id,
        title: `Revision Submitted: ${paperId}`,
        message: `Your revised manuscript (${file.name}) for ${paperId} was received. Status is now Under Review.`,
        link: `/author/papers/${paperId}`,
        read: false,
        createdAt: now,
        type: 'submission',
        conferenceId,
      });
    }

    if (newNotifications.length > 0) {
      setNotifications((prev) => [...newNotifications, ...prev]);
    }

    recordEvent('REVISE_PAPER', `Author uploaded revision for ${paperId}`, 'submission', paperId);
    addToast('Revision Submitted', 'Paper status returned to Under Review. Author and Chair notified.', 'success');
  };

  // Camera-Ready Upload
  const uploadCameraReady = async (
    paperId: string,
    file: { name: string; size: number; sourceFile?: File }
  ) => {
    if (isServerRecordId(paperId)) {
      if (!file.sourceFile) {
        addToast('PDF Required', 'Select the final camera-ready PDF before uploading.', 'error');
        return;
      }
      try {
        const manuscript = await serverFileToApiInput(file.sourceFile);
        const { paper } = await uploadServerCameraReady(paperId, manuscript);
        setPapers((prev) => upsertById(prev, [mapServerPaper(paper)]));
        addToast('Camera-Ready Uploaded', `Final paper ${paper.reference} is now camera-ready.`, 'success');
      } catch (error) {
        addToast(
          'Camera-Ready Upload Failed',
          getApiErrorMessage(error, 'Could not upload the camera-ready PDF.'),
          'error'
        );
      }
      return;
    }

    const now = new Date().toISOString();
    const targetPaper = papers.find((p) => p.id === paperId);

    setPapers((prev) =>
      prev.map((p) => {
        if (p.id !== paperId) return p;
        const maxExistingVersion = p.files.reduce((max, f) => Math.max(max, f.version || 1), 1);
        const nextVersion = maxExistingVersion + 1;
        const newFile = {
          name: file.name,
          size: file.size,
          uploadedAt: now,
          type: 'camera-ready' as const,
          version: nextVersion,
        };
        return {
          ...p,
          status: 'Camera Ready' as const,
          updatedAt: now,
          files: [...p.files, newFile],
          versionHistory: [
            ...p.versionHistory,
            {
              version: nextVersion,
              status: 'Camera Ready' as const,
              note: 'Final camera-ready publication files and copyright release verified.',
              timestamp: now,
              fileName: file.name,
            },
          ],
        };
      })
    );

    const newNotifications: AppNotification[] = [];
    const targetConf = targetPaper
      ? conferences.find((c) => c.id === targetPaper.conferenceId) || activeConference
      : activeConference;
    const conferenceId = targetConf.id || undefined;
    const chairUser = conferenceId ? findConferenceChair(conferenceId) : undefined;
    if (chairUser) {
      newNotifications.push({
        id: `notif-${Date.now()}-cam-chair`,
        userId: chairUser.id,
        title: `Camera-Ready Uploaded: ${paperId}`,
        message: `Author finalized camera-ready PDF (${file.name}) for ${paperId}.`,
        link: `/chair/papers/${paperId}`,
        read: false,
        createdAt: now,
        type: 'submission',
        conferenceId,
      });
    }

    const authorUser =
      (targetPaper && users.find((u) => u.id === targetPaper.authorId || u.email === targetPaper.authors[0]?.email)) ||
      currentUser;
    if (authorUser) {
      newNotifications.push({
        id: `notif-${Date.now()}-cam-author`,
        userId: authorUser.id,
        title: `Camera-Ready Confirmed: ${paperId}`,
        message: `Your camera-ready manuscript (${file.name}) for ${paperId} was received. Status is now Camera Ready.`,
        link: `/author/papers/${paperId}`,
        read: false,
        createdAt: now,
        type: 'submission',
        conferenceId,
      });
    }

    if (newNotifications.length > 0) {
      setNotifications((prev) => [...newNotifications, ...prev]);
    }

    recordEvent('CAMERA_READY', `Author uploaded camera-ready manuscript for ${paperId}`, 'submission', paperId);
    addToast('Camera-Ready Uploaded', 'Manuscript finalized as Camera Ready. Author and Chair notified.', 'success');
  };

  // Reviewer Bidding
  const saveBids = (
    reviewerId: string,
    newBids: { paperId: string; value: 'Want' | 'Maybe' | 'None' }[],
    conferenceId?: string
  ) => {
    const now = new Date().toISOString();
    setBids((prev) => {
      const filtered = prev.filter((b) => {
        if (b.reviewerId !== reviewerId) return true;
        if (!conferenceId) return false;
        const bidPaper = papers.find((p) => p.id === b.paperId);
        return bidPaper ? bidPaper.conferenceId !== conferenceId : false;
      });
      const additions: Bid[] = newBids.map((nb, i) => ({
        id: `bid-${reviewerId}-${nb.paperId}-${Date.now()}-${i}`,
        reviewerId,
        paperId: nb.paperId,
        value: nb.value,
        updatedAt: now,
      }));
      return [...filtered, ...additions];
    });

    recordEvent(
      'SAVE_BIDS',
      `Reviewer ${reviewerId} saved preferences across ${newBids.length} papers`,
      'bidding',
      undefined,
      conferenceId
    );
    addToast('Bids Saved', 'Your preferences will inform paper assignment rankings.', 'success');
  };

  // Chair Paper Assignment
  const assignReviewer = (paperId: string, reviewerId: string, conflictOverridden?: boolean, reason?: string): boolean => {
    const rev = committee.find((c) => c.userId === reviewerId || c.id === reviewerId);
    const paper = papers.find((p) => p.id === paperId);

    if (!paper) return false;
    if (!rev) {
      addToast('Reviewer Not Found', `Reviewer ${reviewerId} is not on the program committee.`, 'error');
      return false;
    }

    const currentAssignments = assignmentsRef.current;
    const normalizedReviewerId = rev.userId || rev.id || reviewerId;
    const reviewerIds = new Set(reviewerIdentityIds(rev));

    const isDuplicate = currentAssignments.some(
      (assignment) => assignment.paperId === paperId && reviewerIds.has(assignment.reviewerId)
    );
    if (isDuplicate) {
      addToast('Duplicate Assignment', `${rev.name} is already assigned to ${paper.id}.`, 'error');
      return false;
    }

    const paperAssignments = currentAssignments.filter((assignment) => assignment.paperId === paperId);
    if (paperAssignments.length >= assignmentConstraints.reviewersPerPaper) {
      addToast(
        'Paper Quota Full',
        `${paper.id} already has ${paperAssignments.length}/${assignmentConstraints.reviewersPerPaper} reviewers. This assignment would break the per-paper limit.`,
        'error'
      );
      return false;
    }

    const paperConference = buildPaperConferenceMap(papers);
    const currentLoad = getReviewerConferenceLoad(rev, currentAssignments, paperConference);
    if (currentLoad >= assignmentConstraints.maxPapersPerReviewer) {
      addToast(
        'Reviewer Quota Full',
        `${rev.name} already has ${currentLoad}/${assignmentConstraints.maxPapersPerReviewer} papers. This assignment would break the limit.`,
        'error'
      );
      return false;
    }

    // Check conflict of interest
    const hasConflict = rev.coiInstitutions.some((inst) => paper.coiList.includes(inst));
    if (hasConflict && !conflictOverridden) {
      addToast('Conflict Detected', `${rev.name} has an institutional COI with ${paper.id}. Override required.`, 'warning');
      return false;
    }

    const now = new Date().toISOString();
    const newAssignment: Assignment = {
      id: `asgn-${Date.now()}`,
      paperId,
      reviewerId: normalizedReviewerId,
      status: 'Assigned',
      assignedBy: currentUser?.id || 'user-chair',
      assignedAt: now,
      conflictOverridden,
      conflictReason: reason,
    };

    const nextAssignments = [...currentAssignments, newAssignment];
    assignmentsRef.current = nextAssignments;
    setAssignments(nextAssignments);

    if (isServerRecordId(paper.id)) {
      void createServerAssignment(paper.conferenceId, {
        paperId,
        reviewerId: normalizedReviewerId,
        conflictOverridden: conflictOverridden ?? false,
        ...(reason ? { conflictReason: reason } : {}),
      })
        .then(({ assignment }) => {
          const persisted = mapServerAssignment(assignment);
          const next = assignmentsRef.current.map((entry) =>
            entry.id === newAssignment.id ? persisted : entry
          );
          assignmentsRef.current = next;
          setAssignments(next);
          void refreshServerWorkspace();
        })
        .catch((error) => {
          const next = assignmentsRef.current.filter((entry) => entry.id !== newAssignment.id);
          assignmentsRef.current = next;
          setAssignments(next);
          addToast(
            'Assignment Save Failed',
            getApiErrorMessage(error, 'Could not persist the reviewer assignment.'),
            'error'
          );
        });
    }

    // Notify reviewer if they are a registered user
    const targetUser = users.find(
      (u) => u.id === normalizedReviewerId || u.id === reviewerId || u.email === rev.email
    );
    if (targetUser && !isServerRecordId(paper.id)) {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-asgn`,
          userId: targetUser.id,
          title: `New Assignment: ${paper.id}`,
          message: `You have been assigned to review "${paper.title}".`,
          link: `/reviewer/papers/${paper.id}/summary`,
          read: false,
          createdAt: now,
          type: 'assignment',
          conferenceId: paper.conferenceId,
        },
        ...prev,
      ]);
    }

    recordEvent('ASSIGN_REVIEWER', `Assigned reviewer ${rev.name} to ${paperId}`, 'assignment', paperId, paper.conferenceId);
    addToast('Reviewer Assigned', `${rev.name} assigned to ${paperId}.`, 'success');
    return true;
  };

  const unassignReviewer = (assignmentId: string) => {
    const currentAssignments = assignmentsRef.current;
    const target = currentAssignments.find((a) => a.id === assignmentId);
    if (!target) return;
    const nextAssignments = currentAssignments.filter((a) => a.id !== assignmentId);
    assignmentsRef.current = nextAssignments;
    setAssignments(nextAssignments);
    const paper = papers.find((entry) => entry.id === target.paperId);
    if (paper && isServerRecordId(paper.id) && isServerRecordId(target.id)) {
      void cancelServerAssignment(paper.conferenceId, target.id)
        .then(() => refreshServerAssignments(paper.conferenceId))
        .catch((error) => {
          const restored = [...assignmentsRef.current, target];
          assignmentsRef.current = restored;
          setAssignments(restored);
          addToast(
            'Assignment Removal Failed',
            getApiErrorMessage(error, 'Could not cancel the persisted assignment.'),
            'error'
          );
        });
    }
    recordEvent('UNASSIGN_REVIEWER', `Removed assignment on ${target.paperId}`, 'assignment', target.paperId);
    addToast('Assignment Removed', `Assignment for paper ${target.paperId} cancelled.`, 'info');
  };

  const updateAssignmentConstraints = (constraints: AssignmentConstraints) => {
    setAssignmentConstraints(constraints);
    recordEvent('UPDATE_CONSTRAINTS', `Updated assignment constraints (${constraints.reviewersPerPaper}/paper, max ${constraints.maxPapersPerReviewer}/reviewer)`, 'assignment');

    const overloaded = getOverloadedReviewers(
      committee,
      assignmentsRef.current,
      papers,
      activeConferenceId,
      constraints.maxPapersPerReviewer
    );

    if (overloaded.length > 0) {
      const list = overloaded.map((reviewer) => `${reviewer.name} (${reviewer.load}/${reviewer.max})`).join(', ');
      addToast(
        'Constraints Saved — Workload Warning',
        `No assignments were removed. Over the new ${constraints.maxPapersPerReviewer}-paper limit: ${list}.`,
        'warning'
      );
      return;
    }

    addToast('Constraints Updated', `Set ${constraints.reviewersPerPaper} reviewers/paper and max ${constraints.maxPapersPerReviewer} papers/reviewer.`, 'success');
  };

  const autoAssignReviewers = (): { assignedCount: number; warnings: string[] } => {
    const warnings: string[] = [];
    const reviewersPerPaper = assignmentConstraints.reviewersPerPaper;
    const maxPapersPerReviewer = assignmentConstraints.maxPapersPerReviewer;
    const activeReviewers = committee.filter(
      (member) => member.status === 'Active' && member.conferenceId === activeConferenceId
    );

    if (activeReviewers.length === 0) {
      warnings.push('No active committee reviewers available for auto-assignment.');
      return { assignedCount: 0, warnings };
    }

    const conferencePapers = papers.filter((paper) => paper.conferenceId === activeConferenceId);
    const workingAssignments = [...assignmentsRef.current];
    const paperConference = buildPaperConferenceMap(papers);
    const paperCounts = new Map<string, number>();
    const loadByMemberId = new Map<string, number>();

    conferencePapers.forEach((paper) => {
      paperCounts.set(paper.id, workingAssignments.filter((assignment) => assignment.paperId === paper.id).length);
    });
    activeReviewers.forEach((reviewer) => {
      loadByMemberId.set(reviewer.id, getReviewerConferenceLoad(reviewer, workingAssignments, paperConference));
    });

    const newAssignments: Assignment[] = [];
    const now = new Date().toISOString();

    conferencePapers.forEach((paper) => {
      let assignedToPaper = paperCounts.get(paper.id) || 0;
      if (assignedToPaper >= reviewersPerPaper) return;

      const candidates = activeReviewers
        .filter(
          (reviewer) =>
            !workingAssignments.some(
              (assignment) =>
                assignment.paperId === paper.id && reviewerMatchesId(reviewer, assignment.reviewerId)
            )
        )
        .filter((reviewer) => !reviewer.coiInstitutions.some((inst) => paper.coiList.includes(inst)))
        .map((reviewer) => {
          const revId = reviewer.userId || reviewer.id;
          const userBid = bids.find((bid) => bid.reviewerId === revId && bid.paperId === paper.id);
          const currentLoad = loadByMemberId.get(reviewer.id) || 0;
          let score = 0;
          if (userBid?.value === 'Want') score += 10;
          if (userBid?.value === 'Maybe') score += 4;
          if (reviewer.topics.includes(paper.track)) score += 5;
          score -= currentLoad * 2;
          return { reviewer, revId, score };
        })
        .sort((a, b) => b.score - a.score);

      for (const candidate of candidates) {
        if (assignedToPaper >= reviewersPerPaper) break;
        const currentLoad = loadByMemberId.get(candidate.reviewer.id) || 0;
        if (currentLoad >= maxPapersPerReviewer) continue;

        const newAssignment: Assignment = {
          id: `asgn-auto-${Date.now()}-${newAssignments.length}`,
          paperId: paper.id,
          reviewerId: candidate.revId,
          status: 'Assigned',
          assignedBy: currentUser?.id || 'user-chair',
          assignedAt: now,
        };

        workingAssignments.push(newAssignment);
        newAssignments.push(newAssignment);
        loadByMemberId.set(candidate.reviewer.id, currentLoad + 1);
        assignedToPaper += 1;
        paperCounts.set(paper.id, assignedToPaper);
      }

      if (assignedToPaper < reviewersPerPaper) {
        const remaining = reviewersPerPaper - assignedToPaper;
        const reason =
          candidates.length === 0
            ? 'no eligible reviewers remain (COI or already assigned)'
            : `all eligible reviewers reached the ${maxPapersPerReviewer}-paper limit`;
        warnings.push(
          `${paper.id} could not be fully staffed (${assignedToPaper}/${reviewersPerPaper}); ${remaining} slot${
            remaining === 1 ? '' : 's'
          } short: ${reason}.`
        );
      }
    });

    if (newAssignments.length > 0) {
      const nextAssignments = [...workingAssignments];
      assignmentsRef.current = nextAssignments;
      setAssignments(nextAssignments);

      newAssignments.forEach((assignment) => {
        const paper = papers.find((entry) => entry.id === assignment.paperId);
        if (!paper || !isServerRecordId(paper.id)) return;
        void createServerAssignment(paper.conferenceId, {
          paperId: paper.id,
          reviewerId: assignment.reviewerId,
        })
          .then(({ assignment: persisted }) => {
            const mapped = mapServerAssignment(persisted);
            const next = assignmentsRef.current.map((entry) =>
              entry.id === assignment.id ? mapped : entry
            );
            assignmentsRef.current = next;
            setAssignments(next);
          })
          .catch((error) => {
            const next = assignmentsRef.current.filter((entry) => entry.id !== assignment.id);
            assignmentsRef.current = next;
            setAssignments(next);
            addToast(
              'Assignment Save Failed',
              getApiErrorMessage(error, 'Could not persist an automatically generated assignment.'),
              'error'
            );
          });
      });

      const newNotifications: AppNotification[] = [];
      newAssignments.forEach((assignment, index) => {
        const member = committee.find((candidate) => reviewerMatchesId(candidate, assignment.reviewerId));
        const targetUser = users.find(
          (user) => user.id === assignment.reviewerId || user.email === member?.email
        );
        const paper = papers.find((candidate) => candidate.id === assignment.paperId);
        if (!targetUser || (paper && isServerRecordId(paper.id))) return;

        newNotifications.push({
          id: `notif-${Date.now()}-auto-${index}`,
          userId: targetUser.id,
          title: `New Assignment: ${assignment.paperId}`,
          message: `You have been assigned to review "${paper?.title || assignment.paperId}".`,
          link: `/reviewer/papers/${assignment.paperId}/summary`,
          read: false,
          createdAt: now,
          type: 'assignment',
          conferenceId: paper?.conferenceId || activeConferenceId,
        });
      });

      if (newNotifications.length > 0) {
        setNotifications((prev) => [...newNotifications, ...prev]);
      }
    }

    recordEvent(
      'AUTO_ASSIGN',
      `Auto-assigned ${newAssignments.length} review slots respecting match scores, COI, and workload limits${warnings.length ? ` (${warnings.length} paper warnings)` : ''}`,
      'assignment',
      undefined,
      activeConferenceId
    );
    return { assignedCount: newAssignments.length, warnings };
  };

  // Review Submission (with deadline lock after submission for E5-US2)
  const saveReview = (reviewData: Omit<Review, 'id' | 'updatedAt'>): { success: boolean; error?: string } => {
    const now = new Date().toISOString();
    const existing = reviews.find((r) => r.paperId === reviewData.paperId && r.reviewerId === reviewData.reviewerId);
    const reviewDeadline = activeConference.cfp?.deadlines.review || '2026-12-05';
    const isPastReviewDeadline = new Date(simulatedCurrentDate) > new Date(reviewDeadline);

    if (existing && !existing.isDraft && isPastReviewDeadline) {
      const err = `Review deadline (${reviewDeadline}) has passed. Submitted evaluations can no longer be edited.`;
      addToast('Review Locked', err, 'error');
      return { success: false, error: err };
    }

    const reviewId = existing ? existing.id : `rev-${Date.now()}`;
    const hash = existing?.receiptHash || `0x${Math.random().toString(16).substring(2, 10)}${Date.now().toString(16).substring(6)}`;

    const record: Review = {
      ...reviewData,
      id: reviewId,
      receiptHash: reviewData.isDraft ? undefined : hash,
      submittedAt: reviewData.isDraft ? undefined : now,
      updatedAt: now,
      editHistory: existing
        ? [...existing.editHistory, { timestamp: now, note: reviewData.isDraft ? 'Draft updated' : 'Review submitted' }]
        : [{ timestamp: now, note: reviewData.isDraft ? 'Draft initialized' : 'Review submitted' }],
    };

    setReviews((prev) => {
      const filtered = prev.filter((r) => r.id !== reviewId);
      return [...filtered, record];
    });

    // Update assignment status
    if (!reviewData.isDraft) {
      const nextAssignments: Assignment[] = assignmentsRef.current.map((a) =>
        a.paperId === reviewData.paperId && a.reviewerId === reviewData.reviewerId
          ? { ...a, status: 'Completed' as const }
          : a
      );
      assignmentsRef.current = nextAssignments;
      setAssignments(nextAssignments);

      // Check if this triggers a score divergence
      const paperReviews = [...reviews.filter((r) => r.paperId === reviewData.paperId && r.id !== reviewId), record];
      const scores = paperReviews.map((r) => r.overallScore);
      const isDivergent = scores.length >= 2 && Math.max(...scores) - Math.min(...scores) >= 2;

      // Notify the Chair of the paper's conference
      const reviewedPaper = papers.find((p) => p.id === reviewData.paperId);
      const reviewConferenceId = reviewedPaper?.conferenceId || activeConferenceId;
      const chair = findConferenceChair(reviewConferenceId);
      if (chair) {
        setNotifications((prev) => [
          {
            id: `notif-${Date.now()}-rev-done`,
            userId: chair.id,
            title: isDivergent ? `Review Disagreement: ${reviewData.paperId}` : `Review Filed: ${reviewData.paperId}`,
            message: isDivergent
              ? `Reviewer submitted rating ${reviewData.overallScore}/5 on ${reviewData.paperId}, causing score disagreement!`
              : `Review submitted with score ${reviewData.overallScore}/5 for ${reviewData.paperId}.`,
            link: `/chair/decisions`,
            read: false,
            createdAt: now,
            type: 'review',
            conferenceId: reviewConferenceId,
          },
          ...prev,
        ]);
      }

      recordEvent(
        'SUBMIT_REVIEW',
        `Reviewer submitted evaluation for ${reviewData.paperId} (Score: ${reviewData.overallScore}/5, ${reviewData.recommendation})`,
        'review',
        reviewData.paperId,
        reviewConferenceId
      );
      addToast('Review Submitted', `Receipt hash: ${hash}. Thank you for your service!`, 'success');
    } else {
      addToast('Draft Saved', 'Your evaluation draft has been saved locally.', 'info');
    }
    return { success: true };
  };

  // Chair CFP Configuration (server-enforced Chair authorization)
  const updateCFP = async (
    conferenceId: string,
    cfp: CallForPapers
  ): Promise<{ success: boolean; error?: string }> => {
    // Validate chronological deadline ordering
    const { submission, bidding, review, notification, cameraReady } = cfp.deadlines;
    const dSub = new Date(submission).getTime();
    const dBid = new Date(bidding).getTime();
    const dRev = new Date(review).getTime();
    const dNot = new Date(notification).getTime();
    const dCam = new Date(cameraReady).getTime();

    if (dSub >= dBid || dBid >= dRev || dRev >= dNot || dNot >= dCam) {
      const err =
        'Deadline consistency violation: Dates must be strictly sequential (Submission < Bidding < Review < Notification < Camera-Ready).';
      addToast('Validation Failed', err, 'error');
      return { success: false, error: err };
    }

    try {
      const { conference } = await updateServerCfp(conferenceId, {
        tracks: cfp.tracks,
        cfp: {
          guidelines: cfp.guidelines,
          deadlines: cfp.deadlines,
          rules: cfp.rules,
        },
      });
      applyServerConference(conference);
      await refreshServerWorkspace();
      recordEvent('UPDATE_CFP', `Chair published updated Call for Papers for ${conference.acronym}`, 'submission', conferenceId, conferenceId);
      addToast('CFP Published', 'Updated tracks, deadlines, and submission rules published to Author portal.', 'success');
      return { success: true };
    } catch (error) {
      const message = getApiErrorMessage(error, 'Could not publish the Call for Papers.');
      addToast('CFP Publication Failed', message, 'error');
      return { success: false, error: message };
    }
  };

  const updateReviewFormConfig = async (
    config: ReviewFormConfig
  ): Promise<{ success: boolean; error?: string }> => {
    if (isServerRecordId(config.conferenceId)) {
      try {
        const { reviewForm } = await saveServerReviewForm(
          config.conferenceId,
          toServerReviewFormInput(config)
        );
        const saved = mapServerReviewForm(reviewForm);
        setReviewFormConfig(saved);
        setReviewFormConfigured(true);
        recordEvent(
          'UPDATE_REVIEW_FORM',
          `Updated review criteria schema (${saved.criteria.length} criteria, ${saved.model})`,
          'review',
          undefined,
          saved.conferenceId
        );
        addToast(
          'Review Form Saved',
          `Reviewers will now see this saved form (${saved.model}) for this conference.`,
          'success'
        );
        return { success: true };
      } catch (error) {
        const message = getApiErrorMessage(error, 'Could not save the review form.');
        addToast('Review Form Save Failed', message, 'error');
        return { success: false, error: message };
      }
    }

    setReviewFormConfig(config);
    setReviewFormConfigured(true);
    recordEvent(
      'UPDATE_REVIEW_FORM',
      `Updated review criteria schema (${config.criteria.length} criteria, ${config.model})`,
      'review',
      undefined,
      config.conferenceId
    );
    addToast(
      'Review Form Saved',
      `Reviewers will now see this form (${config.model}).`,
      'success'
    );
    return { success: true };
  };

  // Chair Decision Recording
  const recordDecision = (paperId: string, recommendation: 'Accept' | 'Reject' | 'Revision', notes?: string) => {
    const now = new Date().toISOString();
    const targetStatus = recommendation === 'Accept' ? 'Accepted' : recommendation === 'Reject' ? 'Rejected' : 'Revision Required';

    const paper = papers.find((p) => p.id === paperId);
    if (!paper) return;

    setPapers((prev) =>
      prev.map((p) => {
        if (p.id !== paperId) return p;
        return {
          ...p,
          status: targetStatus,
          updatedAt: now,
          decision: {
            recommendation,
            chairNotes: notes || `Official committee decision: ${recommendation}.`,
            releasedAt: now,
            publishedToAuthor: true,
          },
          versionHistory: [
            ...p.versionHistory,
            {
              version: p.files.length,
              status: targetStatus,
              note: `Chair finalized decision: ${recommendation}. Notification sent to author.`,
              timestamp: now,
              fileName: p.files[p.files.length - 1]?.name || 'manuscript.pdf',
            },
          ],
        };
      })
    );

    // Notify author
    const authorUser = users.find((u) => u.id === paper.authorId || u.email === paper.authors[0]?.email);
    if (authorUser) {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-dec`,
          userId: authorUser.id,
          title: `Decision Released: ${paperId} (${recommendation})`,
          message: `Your paper "${paper.title}" has received a decision of ${recommendation}.`,
          link: `/author/papers/${paperId}`,
          read: false,
          createdAt: now,
          type: 'decision',
          conferenceId: paper.conferenceId,
        },
        ...prev,
      ]);

      // Dispatched email
      setEmails((prev) => [
        {
          id: `mail-${Date.now()}`,
          to: authorUser.email,
          subject: `AICMS Decision: ${paperId} - ${recommendation}`,
          body: `Dear ${authorUser.name},\n\nWe have completed review evaluations for your paper "${paper.title}". The program committee has reached a decision of: ${recommendation.toUpperCase()}.\n\nChair notes:\n${notes || 'See portal for full reviewer evaluations.'}\n\nPlease log in to review feedback.`,
          actionUrl: `#/author/papers/${paperId}`,
          actionText: 'View Evaluation & Feedback',
          sentAt: now,
          type: 'decision',
          conferenceId: paper.conferenceId,
        },
        ...prev,
      ]);
    }

    recordEvent('RECORD_DECISION', `Chair recorded final decision ${recommendation} for paper ${paperId}`, 'decision', paperId, paper.conferenceId);
    addToast('Decision Finalized', `Paper ${paperId} set to ${targetStatus}. Author notified via portal and outbox email.`, 'success');
  };

  const requestReviewClarification = (paperId: string, message: string) => {
    const now = new Date().toISOString();
    const clarificationPaper = papers.find((p) => p.id === paperId);
    const clarificationConferenceId = clarificationPaper?.conferenceId || activeConferenceId;
    const paperAssignments = assignments.filter((a) => a.paperId === paperId);
    paperAssignments.forEach((asgn) => {
      const member = committee.find((c) => c.userId === asgn.reviewerId || c.id === asgn.reviewerId);
      const targetUser = users.find((u) => u.id === asgn.reviewerId || u.email === member?.email);
      if (targetUser) {
        setNotifications((prev) => [
          {
            id: `notif-${Date.now()}-clar-${targetUser.id}`,
            userId: targetUser.id,
            title: `Chair Clarification Requested: ${paperId}`,
            message,
            link: `/reviewer/papers/${paperId}/review`,
            read: false,
            createdAt: now,
            type: 'review',
            conferenceId: clarificationConferenceId,
          },
          ...prev,
        ]);
      }
      if (member?.email) {
        setEmails((prev) => [
          {
            id: `mail-${Date.now()}-clar-${member.id}`,
            to: member.email,
            subject: `[${activeConference.acronym}] Clarification Request for Paper ${paperId}`,
            body: `Dear ${member.name},\n\nThe Program Chair has requested clarification regarding score divergence on manuscript ${paperId}:\n\n"${message}"\n\nPlease review your evaluation comments or join committee discussion.`,
            actionUrl: `#/reviewer/papers/${paperId}/review`,
            actionText: 'Open Evaluation',
            sentAt: now,
            type: 'reminder',
            conferenceId: clarificationConferenceId,
          },
          ...prev,
        ]);
      }
    });
    recordEvent('REQUEST_CLARIFICATION', `Chair dispatched clarification request to reviewers of ${paperId}`, 'decision', paperId, clarificationConferenceId);
    addToast('Clarification Dispatched', `Reviewers for ${paperId} notified via portal and email outbox.`, 'success');
  };

  const referToAreaChair = (paperId: string, areaChairName: string, note: string) => {
    const now = new Date().toISOString();
    const referredPaper = papers.find((p) => p.id === paperId);
    const referredConferenceId = referredPaper?.conferenceId || activeConferenceId;
    const chairUser = findConferenceChair(referredConferenceId);
    if (chairUser) {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-sac`,
          userId: chairUser.id,
          title: `Escalated to Senior Area Chair: ${paperId}`,
          message: `Assigned to ${areaChairName} for meta-review arbitration. Note: ${note}`,
          link: '/chair/decisions',
          read: false,
          createdAt: now,
          type: 'decision',
          conferenceId: referredConferenceId,
        },
        ...prev,
      ]);
    }
    setEmails((prev) => [
      {
        id: `mail-${Date.now()}-sac`,
        to: 'sac-committee@aicms.org',
        subject: `[${activeConference.acronym}] Meta-Review Arbitration Request: ${paperId}`,
        body: `Dear ${areaChairName},\n\nManuscript ${paperId} has been referred for Senior Area Chair tie-break arbitration due to reviewer disagreement.\n\nChair Note:\n${note}`,
        actionUrl: '#/chair/decisions',
        actionText: 'Open Decision Desk',
        sentAt: now,
        type: 'decision',
        conferenceId: referredConferenceId,
      },
      ...prev,
    ]);
    recordEvent('REFER_AREA_CHAIR', `Referred ${paperId} to ${areaChairName} for arbitration`, 'decision', paperId, referredConferenceId);
    addToast('Referred to Area Chair', `${paperId} assigned to ${areaChairName} for tie-breaking arbitration.`, 'info');
  };

  const saveShortlist = (paperIds: string[]) => {
    setPapers((prev) =>
      prev.map((p) => {
        const idx = paperIds.indexOf(p.id);
        if (idx >= 0) {
          return { ...p, shortlisted: true, shortlistRank: idx + 1 };
        }
        return { ...p, shortlisted: false, shortlistRank: undefined };
      })
    );
    recordEvent('SAVE_SHORTLIST', `Chair saved editable shortlist (${paperIds.length} papers)`, 'decision', undefined, activeConferenceId);
    addToast('Shortlist Saved', `${paperIds.length} paper(s) pinned to official decision shortlist.`, 'success');
  };

  // Conference Creation (server-enforced; no Chair role until Admin approval)
  const createConference = async (
    confData: Omit<Conference, 'id' | 'chairId' | 'status' | 'requesterId'>
  ): Promise<Conference | null> => {
    const requester = currentUser;
    if (!requester || requester.roles.includes('Admin')) {
      addToast('Not Available', 'Administrators cannot create conference proposals.', 'error');
      return null;
    }

    try {
      const { conference } = await createServerConference({
        name: confData.name,
        acronym: confData.acronym,
        description: confData.description,
        venue: confData.venue,
        website: confData.website,
        contactEmail: confData.contactEmail,
        year: confData.year,
        dates: confData.dates,
        tracks: confData.cfp?.tracks ?? [],
        ...(confData.cfp
          ? {
              cfp: {
                guidelines: confData.cfp.guidelines,
                deadlines: confData.cfp.deadlines,
                rules: confData.cfp.rules,
              },
            }
          : {}),
      });
      const newConf = applyServerConference(conference);
      await refreshServerWorkspace();
      recordEvent(
        'CREATE_CONFERENCE_PENDING',
        `Conference proposal ${newConf.name} (${newConf.acronym}) submitted for Admin Approval`,
        'submission',
        newConf.id,
        newConf.id
      );
      addToast(
        'Conference Proposal Submitted',
        `${newConf.acronym} has been created and is awaiting Administrator approval.`,
        'info'
      );
      return newConf;
    } catch (error) {
      addToast(
        'Conference Proposal Failed',
        getApiErrorMessage(error, 'Could not submit the conference proposal.'),
        'error'
      );
      return null;
    }
  };

  // Reviewer Invitation (server sends the real e-mail with an opaque token)
  const inviteReviewer = async (
    email: string,
    name?: string
  ): Promise<{ token: string; sent: boolean }> => {
    if (!activeConferenceId) {
      addToast('Conference Required', 'Select a conference before inviting reviewers.', 'error');
      return { token: '', sent: false };
    }
    try {
      const { invitation } = await inviteServerReviewer(activeConferenceId, {
        email: email.trim(),
        ...(name?.trim() ? { name: name.trim() } : {}),
      });
      await refreshServerWorkspace();
      recordEvent(
        'INVITE_REVIEWER',
        `Dispatched reviewer invitation to ${invitation.email}`,
        'assignment',
        invitation.id,
        activeConferenceId
      );
      addToast(
        'Invitation Sent',
        `A real invitation e-mail was dispatched to ${invitation.email}.`,
        'success'
      );
      return { token: '', sent: true };
    } catch (error) {
      addToast(
        'Invitation Failed',
        getApiErrorMessage(error, 'Could not dispatch the reviewer invitation.'),
        'error'
      );
      return { token: '', sent: false };
    }
  };

  /**
   * Server-backed invitation responses use either the raw token from an
   * invitation e-mail or the invitation id shown in the reviewer workspace.
   * Legacy prototype invitations still resolve against localStorage state.
   */
  const respondToInvitation = async (
    reference: string,
    status: 'Accepted' | 'Declined',
    reason?: string
  ): Promise<boolean> => {
    const prototypeInvitation = invitations.find((i) => i.token && i.token === reference);
    if (prototypeInvitation) {
      respondToPrototypeInvitation(prototypeInvitation, status, reason);
      return true;
    }

    const isRawToken = isServerInvitationToken(reference);
    try {
      const { invitation } = await respondToServerInvitation({
        ...(isRawToken ? { token: reference } : { invitationId: reference }),
        decision: status === 'Accepted' ? 'ACCEPTED' : 'DECLINED',
        ...(status === 'Declined' && reason ? { declineReason: reason } : {}),
      });
      await refreshServerWorkspace();
      recordEvent(
        status === 'Accepted' ? 'ACCEPT_INVITATION' : 'DECLINE_INVITATION',
        `Reviewer ${invitation.email} responded: ${status}`,
        'approval',
        invitation.id,
        invitation.conferenceId
      );
      if (status === 'Accepted') {
        addToast('Reviewer Role Activated', `${invitation.email} is now an Active Reviewer.`, 'success');
      } else {
        addToast('Invitation Declined', 'Decision transmitted to Program Chairs.', 'info');
      }
      return true;
    } catch (error) {
      const apiError = error instanceof ApiClientError ? error : undefined;
      const message =
        apiError?.status === 401
          ? 'Sign in with the invited e-mail address before responding to this invitation.'
          : getApiErrorMessage(error, 'Could not record your invitation response.');
      addToast('Invitation Response Failed', message, 'error');
      if (apiError?.status === 401) navigateToLogin();
      return false;
    }
  };

  const navigateToLogin = () => {
    if (typeof window !== 'undefined') window.location.hash = '#/login';
  };

  // Legacy prototype invitation responder (localStorage domain data only)
  const respondToPrototypeInvitation = (
    inv: ReviewerInvitation,
    status: 'Accepted' | 'Declined',
    reason?: string
  ) => {
    const token = inv.token;
    const now = new Date().toISOString();
    const conferenceId = inv.conferenceId || activeConferenceId;
    if (!conferenceId) return;

    setInvitations((prev) =>
      prev.map((i) =>
        i.token === token
          ? {
              ...i,
              status: status === 'Accepted' ? 'Accepted' : 'Declined',
              declineReason: reason,
              respondedAt: now,
            }
          : i
      )
    );

    // Update the committee member for this conference (not other conferences).
    setCommittee((prev) => {
      let matched = false;
      const updated = prev.map((c) => {
        if (
          c.email.toLowerCase() === inv.email.toLowerCase() &&
          c.conferenceId === conferenceId
        ) {
          matched = true;
          return {
            ...c,
            userId: c.userId,
            status: status === 'Accepted' ? ('Active' as const) : ('Declined' as const),
          };
        }
        return c;
      });
      if (!matched && status === 'Accepted') {
        return [
          ...prev,
          {
            id: `com-${Date.now()}`,
            name: inv.name || inv.email.split('@')[0],
            email: inv.email,
            affiliation: 'Verified Institution',
            conferenceId,
            role: 'Reviewer' as const,
            status: 'Active' as const,
            assignedCount: 0,
            completedReviews: 0,
            topics: ['Artificial Intelligence & Machine Learning'],
            coiInstitutions: [],
          },
        ];
      }
      return updated;
    });

    const existingUser = users.find((u) => u.email.toLowerCase() === inv.email.toLowerCase());

    if (status === 'Accepted') {
      if (existingUser) {
        // R5: existing login is reused; only Reviewer is granted for this conference.
        addRoleToMembership(existingUser.id, conferenceId, 'Reviewer');
        // Link the committee row to the existing account.
        setCommittee((prev) =>
          prev.map((c) =>
            c.email.toLowerCase() === inv.email.toLowerCase() && c.conferenceId === conferenceId
              ? { ...c, userId: existingUser.id }
              : c
          )
        );
      } else {
        // R5: new invitee gets an account with Author default + Reviewer membership.
        const newUser: User = {
          id: `user-${Date.now()}`,
          name: inv.name || inv.email.split('@')[0],
          email: inv.email,
          roles: [],
          activeRole: 'Author',
          affiliation: 'Verified Institution',
          country: 'United Kingdom',
          interests: ['Artificial Intelligence & Machine Learning', 'Distributed & Cloud Systems'],
          emailVerified: true,
        };
        setUsers((prev) => [...prev, newUser]);
        setCommittee((prev) =>
          prev.map((c) =>
            c.email.toLowerCase() === inv.email.toLowerCase() && c.conferenceId === conferenceId
              ? { ...c, userId: newUser.id }
              : c
          )
        );
        addRoleToMembership(newUser.id, conferenceId, 'Author');
        addRoleToMembership(newUser.id, conferenceId, 'Reviewer');
      }
    } else if (existingUser) {
      setMemberships((prev) => {
        const existing = prev.find(
          (m) => m.userId === existingUser.id && m.conferenceId === conferenceId
        );
        if (!existing) {
          return [
            ...prev,
            {
              id: `mem-${existingUser.id}-${conferenceId}`,
              userId: existingUser.id,
              conferenceId,
              roles: ['Reviewer'] as ConferenceRole[],
              status: 'Declined' as MembershipStatus,
              createdAt: now,
            },
          ];
        }
        // Never downgrade an existing Active membership (e.g. Author) on decline.
        if (existing.status === 'Active') return prev;
        return prev.map((m) =>
          m.id === existing.id ? { ...m, status: 'Declined' as MembershipStatus } : m
        );
      });
    }

    // Notify the Chair of the invitation's conference.
    const chair = findConferenceChair(conferenceId);
    if (chair) {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-resp`,
          userId: chair.id,
          title: `Reviewer Invitation ${status}`,
          message:
            status === 'Accepted'
              ? `${inv.email} accepted invitation and joined as an Active Reviewer on the committee.`
              : `${inv.email} declined invitation. Reason: ${reason || 'Unspecified'}`,
          link: '/chair/committee',
          read: false,
          createdAt: now,
          type: 'invitation',
          conferenceId,
        },
        ...prev,
      ]);
    }

    recordEvent(
      status === 'Accepted' ? 'ACCEPT_INVITATION' : 'DECLINE_INVITATION',
      `Reviewer ${inv.email} responded: ${status} (Active)`,
      'approval',
      undefined,
      conferenceId
    );
    if (status === 'Accepted') {
      addToast('Reviewer Role Activated', `${inv.email} is now an Active Reviewer.`, 'success');
    }
  };

  // Conference Admin Approvals (server-enforced System Administrator role)
  const adminApproveConference = async (conferenceId: string): Promise<void> => {
    try {
      const { conference } = await approveServerConference(conferenceId);
      applyServerConference(conference);
      await refreshServerWorkspace();
      recordEvent(
        'ADMIN_APPROVE_CONFERENCE',
        `Administrator approved conference ${conference.name} (${conference.acronym}) and granted Chair to the requester`,
        'approval',
        conference.id,
        conference.id
      );
      addToast('Conference Approved', `${conference.acronym} has been approved and is now active.`, 'success');
    } catch (error) {
      addToast(
        'Approval Failed',
        getApiErrorMessage(error, 'Could not approve this conference proposal.'),
        'error'
      );
    }
  };

  const adminRejectConference = async (conferenceId: string, reason: string): Promise<void> => {
    try {
      const { conference } = await rejectServerConference(conferenceId, reason);
      applyServerConference(conference);
      await refreshServerWorkspace();
      recordEvent(
        'ADMIN_REJECT_CONFERENCE',
        `Administrator rejected conference ${conference.acronym}. Reason: ${reason}`,
        'approval',
        conference.id,
        conference.id
      );
      addToast('Conference Rejected', `Proposal for ${conference.acronym} has been rejected.`, 'warning');
    } catch (error) {
      addToast(
        'Rejection Failed',
        getApiErrorMessage(error, 'Could not reject this conference proposal.'),
        'error'
      );
    }
  };

  // Programme Scheduling & Clashes
  const saveProgramme = (sessions: SessionItem[], isPublished: boolean): { success: boolean; clashes: string[] } => {
    const clashes: string[] = [];

    // Validate time ranges
    sessions.forEach((s) => {
      if (s.startTime >= s.endTime) {
        clashes.push(`Invalid time range on "${s.title}": Start time (${s.startTime}) must precede end time (${s.endTime}).`);
      }
    });

    // Check for author or room clashes across overlapping sessions
    for (let i = 0; i < sessions.length; i++) {
      for (let j = i + 1; j < sessions.length; j++) {
        const s1 = sessions[i];
        const s2 = sessions[j];
        const overlaps = s1.day === s2.day && s1.startTime < s2.endTime && s2.startTime < s1.endTime;
        if (overlaps) {
          if (s1.room === s2.room) {
            clashes.push(`Room collision: Both "${s1.title}" and "${s2.title}" use ${s1.room} during overlapping hours (${s1.startTime}–${s1.endTime}).`);
          }
          // Check author overlap
          const s1Authors = s1.paperIds.flatMap((pid) => papers.find((p) => p.id === pid)?.authors.map((a) => a.name) || []);
          const s2Authors = s2.paperIds.flatMap((pid) => papers.find((p) => p.id === pid)?.authors.map((a) => a.name) || []);
          const common = Array.from(new Set(s1Authors.filter((name) => s2Authors.includes(name))));
          if (common.length > 0) {
            clashes.push(`Author schedule conflict: ${common.join(', ')} has papers scheduled simultaneously in parallel sessions.`);
          }
        }
      }
    }

    if (clashes.length > 0 && isPublished) {
      addToast('Publish Blocked', 'Cannot publish programme while schedule clashes or invalid slot times exist.', 'error');
      return { success: false, clashes };
    }

    const now = new Date().toISOString();
    setProgramme({
      conferenceId: activeConferenceId,
      isPublished,
      publishedAt: isPublished ? now : undefined,
      sessions,
    });

    if (isPublished) {
      // Notify authors holding an Active Author membership in this conference.
      const authorIds = new Set(
        memberships
          .filter(
            (m) =>
              m.conferenceId === activeConferenceId &&
              m.status === 'Active' &&
              m.roles.includes('Author')
          )
          .map((m) => m.userId)
      );
      users
        .filter((u) => authorIds.has(u.id))
        .forEach((author) => {
          setNotifications((prev) => [
            {
              id: `notif-${Date.now()}-${author.id}`,
              userId: author.id,
              title: 'Conference Programme Published!',
              message: `Official session schedules for ${activeConference.acronym} are now live.`,
              link: '/author/programme',
              read: false,
              createdAt: now,
              type: 'system',
              conferenceId: activeConferenceId,
            },
            ...prev,
          ]);
        });
    }

    recordEvent(
      'SAVE_PROGRAMME',
      `Programme updated (${sessions.length} sessions, Published: ${isPublished})`,
      'decision',
      undefined,
      activeConferenceId
    );
    addToast(isPublished ? 'Programme Published' : 'Draft Saved', 'Session structure updated successfully.', 'success');
    return { success: true, clashes: [] };
  };

  // Announcements
  const sendAnnouncement = (title: string, content: string, targetAudience: 'All' | 'Authors' | 'Reviewers' | 'Committee') => {
    const now = new Date().toISOString();
    const newAnn: Announcement = {
      id: `ann-${Date.now()}`,
      conferenceId: activeConferenceId,
      title,
      content,
      targetAudience,
      sentBy: currentUser?.name || 'Conference Chair',
      sentAt: now,
    };

    setAnnouncements((prev) => [newAnn, ...prev]);

    // Notify members of this conference matching the target audience.
    const confMemberships = memberships.filter(
      (m) => m.conferenceId === activeConferenceId && m.status === 'Active'
    );
    users.forEach((u) => {
      const membership = confMemberships.find((m) => m.userId === u.id);
      const match =
        !!membership &&
        (targetAudience === 'All' ||
          (targetAudience === 'Authors' && membership.roles.includes('Author')) ||
          (targetAudience === 'Reviewers' && membership.roles.includes('Reviewer')) ||
          (targetAudience === 'Committee' &&
            (membership.roles.includes('Chair') || membership.roles.includes('Reviewer'))));

      if (match) {
        const audienceRole = membership.roles.includes('Chair')
          ? 'chair'
          : targetAudience === 'Reviewers' || targetAudience === 'Committee'
          ? 'reviewer'
          : 'author';
        setNotifications((prev) => [
          {
            id: `notif-${Date.now()}-${u.id}`,
            userId: u.id,
            title: `Announcement: ${title}`,
            message: content.substring(0, 90) + '...',
            link: `/${audienceRole}/notifications`,
            read: false,
            createdAt: now,
            type: 'system',
            conferenceId: activeConferenceId,
          },
          ...prev,
        ]);

        setEmails((prev) => [
          {
            id: `mail-${Date.now()}-${u.id}`,
            to: u.email,
            subject: `[${activeConference.acronym}] ${title}`,
            body: `Dear ${u.name},\n\n${content}\n\nOrganizing Committee, ${activeConference.name}`,
            sentAt: now,
            type: 'reminder',
            conferenceId: activeConferenceId,
          },
          ...prev,
        ]);
      }
    });

    recordEvent(
      'SEND_ANNOUNCEMENT',
      `Chair broadcasted announcement: "${title}" to ${targetAudience}`,
      'submission',
      undefined,
      activeConferenceId
    );
    addToast('Announcement Broadcasted', `Delivered to notifications and mock email outbox.`, 'success');
  };

  const markNotificationRead = async (id: string) => {
    if (isServerRecordId(id)) {
      try {
        const { notification } = await markServerNotificationRead(id);
        setNotifications((prev) => upsertById(prev, [mapServerNotification(notification)]));
      } catch (error) {
        addToast(
          'Notification Update Failed',
          getApiErrorMessage(error, 'Could not mark the notification as read.'),
          'error'
        );
      }
      return;
    }
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = async () => {
    if (notifications.some((n) => isServerRecordId(n.id) && !n.read)) {
      try {
        await markAllServerNotificationsRead();
        await refreshServerWorkspace();
      } catch (error) {
        addToast(
          'Notification Update Failed',
          getApiErrorMessage(error, 'Could not mark server notifications as read.'),
          'error'
        );
        return;
      }
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    addToast('Notifications Cleared', 'All notifications marked as read.', 'info');
  };

  const setSimulatedDate = (date: string) => {
    setSimulatedDateState(date);
    setSimulatedDatePicked(true);
    addToast('System Date Adjusted', `Simulated current date set to ${date}`, 'info');
  };

  const resetDemoData = () => {
    // Resets only the prototype domain dataset. The authenticated identity is
    // owned by the server session and is never replaced with a seeded persona.
    localStorage.removeItem(STORAGE_KEY);
    const activeUser = currentUser;
    if (activeUser) {
      const available = availableRolesFor(activeUser, SEED_MEMBERSHIPS);
      const role: UserRole = available.includes('Admin') ? 'Admin' : 'Author';
      const resetUser: User = { ...activeUser, activeRole: role };
      setUsers([
        ...SEED_USERS.map(withoutPassword).filter((entry) => entry.id !== resetUser.id),
        resetUser,
      ]);
      setCurrentUser(resetUser);
    } else {
      setUsers(SEED_USERS.map(withoutPassword));
    }
    setMemberships(SEED_MEMBERSHIPS);
    setLastConferenceByRoleByUser({});
    setActiveConferenceIdState('');
    setConferences(SEED_CONFERENCES);
    setPapers(SEED_PAPERS);
    setReviewFormConfig(SEED_REVIEW_FORM_CONFIG);
    setReviewFormConfigured(false);
    setReviewFormLoading(false);
    setBids(SEED_BIDS);
    assignmentsRef.current = SEED_ASSIGNMENTS;
    setAssignments(SEED_ASSIGNMENTS);
    setAssignmentConstraints({ reviewersPerPaper: 2, maxPapersPerReviewer: 5 });
    setReviews(SEED_REVIEWS);
    setInvitations(SEED_INVITATIONS);
    setCoAuthorInvitations([]);
    setCommittee(SEED_REVIEWERS);
    setProgramme(SEED_PROGRAMME);
    setAnnouncements(SEED_ANNOUNCEMENTS);
    setNotifications(SEED_NOTIFICATIONS);
    setEmails(SEED_EMAILS);
    setAuditLogs(SEED_AUDIT_LOGS);
    setActivityFeed(SEED_ACTIVITY_FEED);
    setSimulatedDateState(currentLocalDate());
    setSimulatedDatePicked(false);
    membershipsRef.current = SEED_MEMBERSHIPS;
    conferencesRef.current = SEED_CONFERENCES;
    if (currentUser) void refreshServerWorkspace();
    addToast('Demo Data Reset', 'Prototype records restored to pristine seed state.', 'success');
  };

  const simulateTimeout = () => {
    logout();
    window.location.hash = '#/session-ended';
  };

  return (
    <AppContext.Provider
      value={{
        authReady,
        users,
        currentUser,
        activeConferenceId,
        memberships,
        availableRoles,
        roleConferences,
        lastConferenceByRole,
        conferences,
        papers,
        reviewFormConfig,
        reviewFormConfigured,
        reviewFormLoading,
        bids,
        assignments,
        assignmentConstraints,
        reviews,
        invitations,
        coAuthorInvitations,
        committee,
        programme,
        announcements,
        notifications,
        emails,
        auditLogs,
        activityFeed,
        simulatedCurrentDate,
        toasts,
        activeConference,
        userNotifications,
        unreadNotificationCount,
        getMemberships,
        getConferencesForRole,
        addRoleToMembership,
        getNotificationsForWorkspace,
        login,
        verify2FA,
        logout,
        switchRole,
        registerUser,
        verifyEmailCode,
        resendVerificationEmail,
        requestPasswordReset,
        resetPassword,
        changePassword,
        updateUserProfile,
        startTwoFactorSetup,
        enableTwoFactor,
        disableTwoFactor,
        setActiveConferenceId,
        submitPaper,
        withdrawPaper,
        getSubmissionUpdateWindow,
        updateSubmission,
        revisePaper,
        uploadCameraReady,
        saveBids,
        assignReviewer,
        unassignReviewer,
        refreshServerAssignments,
        updateAssignmentConstraints,
        autoAssignReviewers,
        saveReview,
        updateCFP,
        updateReviewFormConfig,
        recordDecision,
        requestReviewClarification,
        referToAreaChair,
        saveShortlist,
        createConference,
        inviteReviewer,
        respondToInvitation,
        adminApproveConference,
        adminRejectConference,
        saveProgramme,
        sendAnnouncement,
        markNotificationRead,
        markAllNotificationsRead,
        addToast,
        removeToast,
        setSimulatedDate,
        resetDemoData,
        simulateTimeout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
