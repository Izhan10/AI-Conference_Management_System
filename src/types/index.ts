export type UserRole = 'Author' | 'Reviewer' | 'Chair' | 'Admin';
export type ConferenceRole = 'Author' | 'Reviewer' | 'Chair';
export type MembershipStatus = 'Active' | 'Invited' | 'Declined';

export interface ConferenceMembership {
  id: string;
  userId: string;
  conferenceId: string;
  roles: ConferenceRole[];
  status: MembershipStatus;
  createdAt: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  password?: string;
  roles: UserRole[];
  activeRole: UserRole;
  affiliation: string;
  country: string;
  interests: string[];
  orcid?: string;
  bio?: string;
  twoFactorEnabled?: boolean;
  emailVerified: boolean;
  avatarUrl?: string;
  coiInstitutions?: string[];
}

export type ConferenceStatus =
  | 'Pending Approval'
  | 'Planning'
  | 'Active'
  | 'Reviewing'
  | 'Decided'
  | 'Concluded'
  | 'Rejected';

export interface CFPDeadlines {
  submission: string; // ISO date string: YYYY-MM-DD
  bidding: string;
  review: string;
  notification: string;
  cameraReady: string;
}

export interface CFPRules {
  allowedFileTypes: string[];
  maxFileSizeBytes: number; // e.g. 15 * 1024 * 1024 (15 MB)
  maxAuthors: number;
  paperTypes: string[]; // ['Full Paper', 'Short Paper', 'Poster', 'Workshop Paper']
  formattingInstructions: string;
}

export interface CallForPapers {
  conferenceId: string;
  tracks: string[];
  /** Optional topic keywords per track, keyed by exact track name. */
  trackTopics?: Record<string, string[]>;
  deadlines: CFPDeadlines;
  rules: CFPRules;
  guidelines: string;
  published: boolean;
}

export interface Conference {
  id: string;
  name: string;
  acronym: string;
  description: string;
  venue: string;
  website: string;
  contactEmail: string;
  /** Creator of the conference request. Always set. */
  requesterId?: string;
  requesterName?: string;
  requesterEmail?: string;
  /** Set only when the conference is approved; the requester becomes Chair at that point. */
  chairId?: string;
  chairName?: string;
  chairEmail?: string;
  status: ConferenceStatus;
  year: number;
  dates: string;
  cfp?: CallForPapers;
  submittedAt?: string;
  approvedAt?: string;
  rejectionReason?: string;
}

export type PaperStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Revision Required'
  | 'Accepted'
  | 'Rejected'
  | 'Camera Ready'
  | 'Published';

/**
 * Anonymized copy of a manuscript that is generated automatically on every
 * upload/update/revision. Reviewers only ever see this version when the
 * conference uses double-blind review.
 */
export interface ReviewVersion {
  fileName: string;
  sourceVersion: number;
  generatedAt: string;
  /** What the anonymizer removed, e.g. "Author names (3)". */
  redactedItems: string[];
  /** Size in bytes of the generated anonymized PDF (kept in the session store). */
  size?: number;
  /** Whether the title-page author block was located and painted over. */
  authorBlockFound?: boolean;
  /** Chair-facing warning when automatic anonymization could not locate the author block. */
  warning?: string;
}

export interface CoAuthorInvitation {
  id: string;
  token: string;
  email: string;
  name: string;
  paperId: string;
  conferenceId: string;
  invitedBy: string;
  invitedAt: string;
  status: 'Pending' | 'Registered';
  registeredAt?: string;
}

export interface PaperAuthor {
  name: string;
  email: string;
  affiliation: string;
  country: string;
  isCorresponding?: boolean;
}

export interface PaperFile {
  name: string;
  size: number;
  uploadedAt: string;
  type: 'manuscript' | 'revision' | 'camera-ready' | 'supplementary';
  version: number;
  url?: string;
}

export interface Paper {
  id: string; // e.g. "P-1042"
  conferenceId: string;
  title: string;
  abstract: string;
  keywords: string[];
  track: string;
  type: string;
  authors: PaperAuthor[];
  authorId: string; // Primary submitter User ID
  coiList: string[]; // List of conflicts of interest (institutions, emails, names)
  status: PaperStatus;
  submittedAt: string;
  updatedAt: string;
  files: PaperFile[];
  /** Auto-generated anonymized copy used for double-blind review. */
  reviewVersion?: ReviewVersion;
  versionHistory: {
    version: number;
    status: PaperStatus;
    note: string;
    timestamp: string;
    fileName: string;
  }[];
  decision?: {
    recommendation: 'Accept' | 'Reject' | 'Revision';
    chairNotes?: string;
    releasedAt: string;
    publishedToAuthor: boolean;
  };
  shortlisted?: boolean;
  shortlistRank?: number;
}

export type BidValue = 'Want' | 'Maybe' | 'None';

export interface Bid {
  id: string;
  reviewerId: string;
  paperId: string;
  value: BidValue;
  updatedAt: string;
}

export type AssignmentStatus = 'Assigned' | 'Declined' | 'Completed' | 'Overdue';

export interface Assignment {
  id: string;
  paperId: string;
  reviewerId: string;
  status: AssignmentStatus;
  assignedBy: string; // User ID of chair or 'auto-assigner'
  assignedAt: string;
  conflictOverridden?: boolean;
  conflictReason?: string;
}

export interface AssignmentConstraints {
  reviewersPerPaper: number;
  maxPapersPerReviewer: number;
}

export interface ReviewCriterion {
  id: string;
  key?: string;
  label: string;
  description: string;
  type: 'scale' | 'text' | 'choice';
  minScore?: number;
  maxScore?: number;
  scaleLabels?: string[]; // e.g. ["Poor", "Fair", "Good", "Very Good", "Excellent"]
  options?: string[];
  required: boolean;
  sortOrder?: number;
}

export interface ReviewFormConfig {
  conferenceId: string;
  model: 'single-blind' | 'double-blind' | 'open';
  criteria: ReviewCriterion[];
  minOverallScore: number;
  maxOverallScore: number;
}

export type ReviewRecommendation =
  | 'Strong Accept'
  | 'Accept'
  | 'Weak Accept'
  | 'Borderline'
  | 'Weak Reject'
  | 'Reject'
  | 'Strong Reject';

export interface Review {
  id: string;
  paperId: string;
  reviewerId: string;
  reviewerName: string;
  isDraft: boolean;
  scores: Record<string, number | string>; // criterionId -> score/choice
  overallScore: number; // 1-5 or 1-7
  confidenceScore: number; // 1-5
  recommendation: ReviewRecommendation;
  commentsForAuthors: string;
  confidentialCommentsForChair: string;
  attestationAccepted: boolean;
  submittedAt?: string;
  updatedAt: string;
  receiptHash?: string;
  editHistory: {
    timestamp: string;
    note: string;
  }[];
}

export interface ReviewerInvitation {
  id: string;
  token: string;
  email: string;
  name?: string;
  conferenceId: string;
  status: 'Pending' | 'Accepted' | 'Declined' | 'Approved' | 'Rejected';
  declineReason?: string;
  rejectionReason?: string;
  invitedBy: string;
  invitedAt: string;
  respondedAt?: string;
  reviewedAt?: string;
}

export interface CommitteeMember {
  id: string;
  userId?: string;
  name: string;
  email: string;
  affiliation: string;
  conferenceId: string;
  role: 'Chair' | 'Track Chair' | 'PC Member' | 'Reviewer';
  status: 'Active' | 'Invited' | 'Declined';
  assignedCount: number;
  completedReviews: number;
  topics: string[];
  coiInstitutions: string[];
}

export interface SessionItem {
  id: string;
  title: string;
  day: string; // e.g. "Day 1 - Nov 15"
  startTime: string; // "09:00"
  endTime: string; // "10:30"
  room: string;
  track: string;
  capacity: number;
  chairName: string;
  paperIds: string[];
  aiReason?: string;
}

export interface Programme {
  conferenceId: string;
  isPublished: boolean;
  publishedAt?: string;
  sessions: SessionItem[];
}

export interface Announcement {
  id: string;
  conferenceId: string;
  title: string;
  content: string;
  targetAudience: 'All' | 'Authors' | 'Reviewers' | 'Committee';
  sentBy: string;
  sentAt: string;
  isAiDrafted?: boolean;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  link: string;
  read: boolean;
  createdAt: string;
  type: 'submission' | 'assignment' | 'review' | 'decision' | 'invitation' | 'system';
  /** Conference this notification belongs to. Omitted for account/system-wide items. */
  conferenceId?: string;
}

export interface OutboxEmail {
  id: string;
  to: string;
  subject: string;
  body: string;
  actionUrl?: string;
  actionText?: string;
  sentAt: string;
  type: 'verification' | 'password_reset' | 'invitation' | 'submission_confirm' | 'decision' | 'reminder' | 'system';
  /** Conference this outbox entry belongs to. Omitted for account-level emails. */
  conferenceId?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userEmail: string;
  userRole: UserRole;
  action: string;
  details: string;
  targetId?: string;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  user: string;
  role: UserRole;
  type: 'login' | 'submission' | 'bidding' | 'review' | 'decision' | 'approval' | 'assignment';
  description: string;
  conferenceId?: string;
}
