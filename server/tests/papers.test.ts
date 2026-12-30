import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import request from 'supertest';
import {
  ConferenceStatus,
  MembershipStatus,
  ConferenceRole,
  SystemRole,
  PaperStatus,
  PaperFileKind,
  FileAccessClass,
} from '../src/generated/prisma/enums.js';
import { hashPassword } from '../src/auth/crypto.js';
import { issueSession } from '../src/auth/session.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import { CaptureMailer, createAgent, createAuthTestApp, type AuthAgent } from './helpers/auth.js';

let database: TestDatabase;
let app: Express;
let config: ReturnType<typeof createAuthTestApp>['config'];
let mailer: CaptureMailer;

const PASSWORD = 'Correct-Horse-Battery-9';

const createVerifiedUser = async (name: string, email: string): Promise<{ id: string; agent: AuthAgent }> => {
  const passwordHash = await hashPassword(PASSWORD);
  const user = await database.prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      affiliation: 'Test University',
      country: 'Pakistan',
      emailVerifiedAt: new Date(),
    },
  });
  const session = await issueSession(database.prisma, config, user.id, { ip: '127.0.0.1' });
  const agent = createAgent(app, config, {
    cookies: {
      [config.cookieNames.session]: session.rawToken,
      [config.cookieNames.csrf]: session.csrfToken,
    },
  });
  return { id: user.id, agent };
};

const makeAdmin = async (userId: string) => {
  await database.prisma.userSystemRole.create({ data: { userId, role: SystemRole.ADMIN } });
};

const createConference = async (chairId: string, overrides: Record<string, unknown> = {}) => {
  const conference = await database.prisma.conference.create({
    data: {
      name: 'International Conference on Reliable AI',
      acronym: 'ICRAI',
      description: 'Research on reliable artificial intelligence.',
      venue: 'Islamabad',
      website: 'https://icrai.example.test',
      contactEmail: 'chair@icrai.example.test',
      year: 2027,
      dates: '10-12 August 2027',
      status: ConferenceStatus.ACTIVE,
      requesterId: chairId,
      chairId,
      approvedAt: new Date(),
      tracks: {
        create: [{ name: 'AI Safety', topics: ['Safety'], sortOrder: 0 }],
      },
    },
  });
  await database.prisma.callForPapers.create({
    data: {
      conferenceId: conference.id,
      guidelines: 'Double-blind peer review.',
      published: true,
      publishedAt: new Date(),
      submissionDeadline: new Date('2027-06-01T23:59:59.999Z'),
      biddingDeadline: new Date('2027-06-10T23:59:59.999Z'),
      reviewDeadline: new Date('2027-07-01T23:59:59.999Z'),
      notificationDeadline: new Date('2027-07-15T23:59:59.999Z'),
      cameraReadyDeadline: new Date('2027-08-01T23:59:59.999Z'),
      allowedFileTypes: ['application/pdf'],
      maxFileSizeBytes: 15 * 1024 * 1024,
      maxAuthors: 8,
      paperTypes: ['Full Paper', 'Short Paper'],
      formattingInstructions: 'PDF, two columns.',
      ...overrides,
    },
  });
  await database.prisma.conferenceMembership.create({
    data: {
      userId: chairId,
      conferenceId: conference.id,
      status: MembershipStatus.ACTIVE,
      roles: { create: { role: ConferenceRole.CHAIR } },
    },
  });
  return database.prisma.conference.findUniqueOrThrow({
    where: { id: conference.id },
    include: { cfp: true, tracks: true },
  });
};

const makePdf = (label = 'manuscript') => {
  const bytes = Buffer.from(`%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n${label}-${randomBytes(4).toString('hex')}\n`);
  return {
    originalFileName: `${label}.pdf`,
    mimeType: 'application/pdf' as const,
    sizeBytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    contentBase64: bytes.toString('base64'),
  };
};

beforeAll(async () => {
  database = await startTestDatabase();
  mailer = new CaptureMailer();
  const setup = createAuthTestApp(database, { mailer, env: { LOG_LEVEL: 'debug' } });
  app = setup.app;
  config = setup.config;
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  mailer.messages.length = 0;
  await database.db.exec(`TRUNCATE TABLE "Notification", "PaperFile", "PaperVersion", "PaperAuthor", "CoAuthorInvitation", "Paper", "ConferenceMembership", "ConferenceRoleAssignment", "CallForPapers", "ConferenceTrack", "ConferenceApproval", "Conference", "Session", "UserSystemRole", "User" CASCADE;`);
});

describe('Phase 5 papers', () => {
  it('submits a paper, stores private originals, and grants Author membership', async () => {
    const chair = await createVerifiedUser('Chair One', 'chair@phase5.test');
    const author = await createVerifiedUser('Author One', 'author@phase5.test');
    const conference = await createConference(chair.id);

    const manuscript = makePdf('submission');
    const response = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      trackId: conference.tracks[0]!.id,
      title: 'Private Manuscript on Reliable AI',
      abstract: 'A sufficiently detailed abstract for server-side Phase 5 submission validation.',
      keywords: ['reliability', 'ai'],
      paperType: 'Full Paper',
      authors: [{
        name: 'Author One',
        email: 'author@phase5.test',
        affiliation: 'Test University',
        country: 'Pakistan',
        isCorresponding: true,
      }],
      coiInstitutions: ['Test University'],
      manuscript,
      note: 'Initial submission.',
    });

    expect(response.status).toBe(201);
    expect(response.body.data.paper.reference).toMatch(/^P-/);
    expect(response.body.data.paper.status).toBe('SUBMITTED');

    const paperId = response.body.data.paper.id as string;
    const stored = await database.prisma.paper.findUniqueOrThrow({
      where: { id: paperId },
      include: { versions: { include: { files: true } }, authors: true },
    });
    expect(stored.status).toBe(PaperStatus.SUBMITTED);
    expect(stored.authors).toHaveLength(1);
    expect(stored.versions[0]?.files[0]?.kind).toBe(PaperFileKind.ORIGINAL_MANUSCRIPT);
    expect(stored.versions[0]?.files[0]?.accessClass).toBe(FileAccessClass.AUTHOR_CHAIR_PRIVATE);

    const membership = await database.prisma.conferenceMembership.findUnique({
      where: { userId_conferenceId: { userId: author.id, conferenceId: conference.id } },
      include: { roles: true },
    });
    expect(membership?.status).toBe(MembershipStatus.ACTIVE);
    expect(membership?.roles.some((entry) => entry.role === ConferenceRole.AUTHOR)).toBe(true);

    const download = await author.agent.get(`/api/v1/paper-files/${stored.versions[0]!.files[0]!.id}`);
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');
  });

  it('rejects unverified submitters and checksum mismatches', async () => {
    const chair = await createVerifiedUser('Chair Two', 'chair2@phase5.test');
    const conference = await createConference(chair.id);
    const unverified = await database.prisma.user.create({
      data: {
        name: 'Unverified Author',
        email: 'unverified@phase5.test',
        passwordHash: await hashPassword(PASSWORD),
        affiliation: 'Test University',
        country: 'Pakistan',
        emailVerifiedAt: null,
      },
    });
    const session = await issueSession(database.prisma, config, unverified.id, { ip: '127.0.0.1' });
    const agent = createAgent(app, config, {
      cookies: {
        [config.cookieNames.session]: session.rawToken,
        [config.cookieNames.csrf]: session.csrfToken,
      },
    });

    const unverifiedResponse = await agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Unverified Manuscript',
      abstract: 'A sufficiently detailed abstract for an unverified submission attempt.',
      keywords: ['test'],
      paperType: 'Full Paper',
      authors: [{ name: 'Unverified Author', email: 'unverified@phase5.test' }],
      manuscript: makePdf('unverified'),
    });
    expect(unverifiedResponse.status).toBe(403);

    const verified = await createVerifiedUser('Verified Author', 'verified@phase5.test');
    const badPdf = makePdf('checksum');
    badPdf.sha256 = '0'.repeat(64);
    const badChecksum = await verified.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Checksum Test Manuscript',
      abstract: 'A sufficiently detailed abstract for checksum mismatch validation.',
      keywords: ['test'],
      paperType: 'Full Paper',
      authors: [{ name: 'Verified Author', email: 'verified@phase5.test' }],
      manuscript: badPdf,
    });
    expect(badChecksum.status).toBe(400);
  });

  it('enforces submission and camera-ready deadlines and revision state transitions', async () => {
    const chair = await createVerifiedUser('Chair Three', 'chair3@phase5.test');
    const author = await createVerifiedUser('Author Three', 'author3@phase5.test');
    await makeAdmin(chair.id);

    const conference = await createConference(chair.id);
    await database.prisma.callForPapers.update({
      where: { conferenceId: conference.id },
      data: { submissionDeadline: new Date('2020-01-01T23:59:59.999Z') },
    });

    const expired = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Expired Manuscript',
      abstract: 'A sufficiently detailed abstract for deadline validation testing.',
      keywords: ['deadline'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Three', email: 'author3@phase5.test' }],
      manuscript: makePdf('expired'),
    });
    expect(expired.status).toBe(409);

    await database.prisma.callForPapers.update({
      where: { conferenceId: conference.id },
      data: { submissionDeadline: new Date('2027-06-01T23:59:59.999Z') },
    });
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Revision State Manuscript',
      abstract: 'A sufficiently detailed abstract for revision state transition testing.',
      keywords: ['revision'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Three', email: 'author3@phase5.test' }],
      manuscript: makePdf('initial'),
    });
    expect(submitted.status).toBe(201);

    const paperId = submitted.body.data.paper.id as string;
    const revisionRejected = await author.agent.csrfPost(`/api/v1/papers/${paperId}/revise`, {
      manuscript: makePdf('revision'),
      note: 'Addressing reviewer comments.',
    });
    expect(revisionRejected.status).toBe(409);

    await database.prisma.paper.update({ where: { id: paperId }, data: { status: PaperStatus.REVISION_REQUIRED } });
    const revisionAccepted = await author.agent.csrfPost(`/api/v1/papers/${paperId}/revise`, {
      manuscript: makePdf('revision'),
      note: 'Addressing reviewer comments.',
    });
    expect(revisionAccepted.status).toBe(200);
    expect(revisionAccepted.body.data.paper.status).toBe('UNDER_REVIEW');

    await database.prisma.paper.update({ where: { id: paperId }, data: { status: PaperStatus.ACCEPTED } });
    const cameraReady = await author.agent.csrfPost(`/api/v1/papers/${paperId}/camera-ready`, {
      manuscript: makePdf('camera-ready'),
    });
    expect(cameraReady.status).toBe(200);
    expect(cameraReady.body.data.paper.status).toBe('CAMERA_READY');
  });

  it('rejects a complete valid paper update after the submission deadline', async () => {
    const chair = await createVerifiedUser('Chair Update Deadline', 'chair-update-deadline@phase5.test');
    const author = await createVerifiedUser('Author Update Deadline', 'author-update-deadline@phase5.test');
    const conference = await createConference(chair.id);
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      trackId: conference.tracks[0]!.id,
      title: 'Original Deadline Manuscript',
      abstract: 'A sufficiently detailed original abstract for update deadline testing.',
      keywords: ['deadline'],
      paperType: 'Full Paper',
      authors: [{
        name: 'Author Update Deadline',
        email: 'author-update-deadline@phase5.test',
        affiliation: 'Test University',
        country: 'Pakistan',
        isCorresponding: true,
      }],
      manuscript: makePdf('deadline-original'),
    });
    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;

    await database.prisma.callForPapers.update({
      where: { conferenceId: conference.id },
      data: { submissionDeadline: new Date('2020-01-01T23:59:59.999Z') },
    });
    const rejected = await author.agent.csrfPut(`/api/v1/papers/${paperId}`, {
      title: 'Complete Valid Update After Deadline',
      abstract: 'A sufficiently detailed updated abstract for complete valid update deadline testing.',
      keywords: ['deadline', 'updated'],
      trackId: conference.tracks[0]!.id,
      paperType: 'Short Paper',
      authors: [{
        name: 'Author Update Deadline',
        email: 'author-update-deadline@phase5.test',
        affiliation: 'Test University',
        country: 'Pakistan',
        isCorresponding: true,
      }],
      manuscript: makePdf('deadline-updated'),
      anonymization: {
        authorBlockFound: true,
        redactedItems: ['Author names (1)'],
      },
      note: 'This complete update attempt must be rejected by the deadline.',
    });

    expect(rejected.status).toBe(409);
    expect(rejected.body.error.code).toBe('SUBMISSION_DEADLINE_PASSED');
    const stored = await database.prisma.paper.findUniqueOrThrow({ where: { id: paperId } });
    expect(stored.title).toBe('Original Deadline Manuscript');
    expect(stored.currentVersion).toBe(1);
  });

  it('links registered co-authors using account details, membership, and notifications on submit', async () => {
    const chair = await createVerifiedUser('Chair Coauthor', 'chair-coauthor@phase5.test');
    const author = await createVerifiedUser('Author Coauthor', 'author-coauthor@phase5.test');
    const coAuthor = await createVerifiedUser('Verified Coauthor', 'coauthor@phase5.test');
    const conference = await createConference(chair.id);

    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Registered Co-author Manuscript',
      abstract: 'A sufficiently detailed abstract for registered co-author testing.',
      keywords: ['collaboration'],
      paperType: 'Full Paper',
      authors: [
        { name: 'Author Coauthor', email: 'author-coauthor@phase5.test', isCorresponding: true },
        {
          name: 'Entered Name',
          email: 'coauthor@phase5.test',
          affiliation: 'Entered Affiliation',
          country: 'Entered Country',
        },
      ],
      manuscript: makePdf('registered-coauthor'),
    });

    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;
    const linkedAuthor = await database.prisma.paperAuthor.findUniqueOrThrow({
      where: { paperId_email: { paperId, email: 'coauthor@phase5.test' } },
    });
    expect(linkedAuthor).toMatchObject({
      userId: coAuthor.id,
      name: 'Verified Coauthor',
      email: 'coauthor@phase5.test',
      affiliation: 'Test University',
      country: 'Pakistan',
    });

    const membership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: coAuthor.id, conferenceId: conference.id } },
      include: { roles: true },
    });
    expect(membership.status).toBe(MembershipStatus.ACTIVE);
    expect(membership.roles.some((role) => role.role === ConferenceRole.AUTHOR)).toBe(true);
    expect(await database.prisma.notification.count({
      where: { userId: coAuthor.id, conferenceId: conference.id, title: { startsWith: 'Added as co-author:' } },
    })).toBe(1);
    expect(await database.prisma.coAuthorInvitation.count({ where: { paperId } })).toBe(0);
    expect(mailer.messages).toHaveLength(0);
  });

  it('invites unregistered co-authors on update and links their account after acceptance', async () => {
    const chair = await createVerifiedUser('Chair Unregistered Coauthor', 'chair-newco@phase5.test');
    const author = await createVerifiedUser('Author New Coauthor', 'author-newco@phase5.test');
    const conference = await createConference(chair.id);
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Unregistered Co-author Manuscript',
      abstract: 'A sufficiently detailed abstract for unregistered co-author testing.',
      keywords: ['collaboration'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author New Coauthor', email: 'author-newco@phase5.test' }],
      manuscript: makePdf('unregistered-coauthor'),
    });
    expect(submitted.status).toBe(201);

    const paperId = submitted.body.data.paper.id as string;
    const updated = await author.agent.csrfPut(`/api/v1/papers/${paperId}`, {
      authors: [
        { name: 'Author New Coauthor', email: 'author-newco@phase5.test', isCorresponding: true },
        {
          name: 'Invited Name',
          email: 'newcoauthor@phase5.test',
          affiliation: 'Pending University',
          country: 'Pending Country',
        },
      ],
    });
    expect(updated.status).toBe(200);

    const invitation = await database.prisma.coAuthorInvitation.findFirstOrThrow({
      where: { paperId, email: 'newcoauthor@phase5.test' },
    });
    expect(invitation.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    const sent = mailer.lastTo('newcoauthor@phase5.test');
    expect(sent?.subject).toContain('Co-author invitation');
    const linkToken = sent?.text.match(/invite\/co-author\/([A-Za-z0-9_-]{43})/)?.[1];
    expect(linkToken).toBeDefined();
    expect(invitation.tokenHash).not.toBe(linkToken);

    const preview = await request(app).get(`/api/v1/co-author-invitations/${linkToken}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.invitation).toMatchObject({
      email: 'newcoauthor@phase5.test',
      paperId,
      paperTitle: 'Unregistered Co-author Manuscript',
    });

    const wrongAccount = await createVerifiedUser('Wrong Coauthor Account', 'wrongcoauthor@phase5.test');
    const wrongAcceptance = await wrongAccount.agent.csrfPost('/api/v1/co-author-invitations/respond', {
      token: linkToken,
      decision: 'ACCEPTED',
    });
    expect(wrongAcceptance.status).toBe(403);

    const newCoAuthor = await createVerifiedUser('New Coauthor Account', 'newcoauthor@phase5.test');
    const accepted = await newCoAuthor.agent.csrfPost('/api/v1/co-author-invitations/respond', {
      token: linkToken,
      decision: 'ACCEPTED',
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.invitation.status).toBe('ACCEPTED');

    const linkedAuthor = await database.prisma.paperAuthor.findUniqueOrThrow({
      where: { paperId_email: { paperId, email: 'newcoauthor@phase5.test' } },
    });
    expect(linkedAuthor).toMatchObject({
      userId: newCoAuthor.id,
      name: 'New Coauthor Account',
      affiliation: 'Test University',
      country: 'Pakistan',
    });
    const membership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: newCoAuthor.id, conferenceId: conference.id } },
      include: { roles: true },
    });
    expect(membership.roles.some((role) => role.role === ConferenceRole.AUTHOR)).toBe(true);
    expect(await database.prisma.notification.count({
      where: { userId: newCoAuthor.id, conferenceId: conference.id, title: { startsWith: 'Co-author invitation accepted:' } },
    })).toBe(1);
  });

  it('rejects duplicate co-author e-mails on submit and update', async () => {
    const chair = await createVerifiedUser('Chair Duplicate Coauthor', 'chair-duplicate@phase5.test');
    const author = await createVerifiedUser('Author Duplicate Coauthor', 'author-duplicate@phase5.test');
    const conference = await createConference(chair.id);
    const duplicateAuthors = [
      { name: 'Author Duplicate Coauthor', email: 'author-duplicate@phase5.test' },
      { name: 'Duplicate One', email: 'duplicate@phase5.test' },
      { name: 'Duplicate Two', email: ' DUPLICATE@phase5.test ' },
    ];

    const duplicateSubmit = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Duplicate Co-author Manuscript',
      abstract: 'A sufficiently detailed abstract for duplicate co-author testing.',
      keywords: ['collaboration'],
      paperType: 'Full Paper',
      authors: duplicateAuthors,
      manuscript: makePdf('duplicate-coauthor'),
    });
    expect(duplicateSubmit.status).toBe(400);
    expect(duplicateSubmit.body.error.code).toBe('DUPLICATE_AUTHOR');

    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Update Duplicate Co-author Manuscript',
      abstract: 'A sufficiently detailed abstract for update duplicate testing.',
      keywords: ['collaboration'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Duplicate Coauthor', email: 'author-duplicate@phase5.test' }],
      manuscript: makePdf('update-duplicate-coauthor'),
    });
    expect(submitted.status).toBe(201);

    const duplicateUpdate = await author.agent.csrfPut(
      `/api/v1/papers/${submitted.body.data.paper.id}`,
      { authors: duplicateAuthors }
    );
    expect(duplicateUpdate.status).toBe(400);
    expect(duplicateUpdate.body.error.code).toBe('DUPLICATE_AUTHOR');
  });

  it('stores original and reviewer-safe versions and limits reviewer access to assigned sanitized data', async () => {
    const chair = await createVerifiedUser('Chair Blind Review', 'chair-blind@phase5.test');
    const author = await createVerifiedUser('Secret Author Name', 'secret.author@phase5.test');
    const reviewer = await createVerifiedUser('Reviewer Blind Review', 'reviewer-blind@phase5.test');
    const outsider = await createVerifiedUser('Unassigned Reviewer', 'unassigned@phase5.test');
    const conference = await createConference(chair.id);
    await database.prisma.user.update({
      where: { id: author.id },
      data: { affiliation: 'Secret Research Lab', country: 'Example Country' },
    });
    for (const userId of [reviewer.id, outsider.id]) {
      await database.prisma.conferenceMembership.create({
        data: {
          userId,
          conferenceId: conference.id,
          status: MembershipStatus.ACTIVE,
          roles: { create: { role: ConferenceRole.REVIEWER } },
        },
      });
    }

    const original = makePdf('original-private-author-manuscript');
    original.originalFileName = 'secret-author-original.pdf';
    const safeCopy = makePdf('reviewer-safe-anonymized-copy');
    safeCopy.originalFileName = 'client-safe-copy.pdf';
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Secret Author Name studies confidential systems',
      abstract: 'Secret Author Name from Secret Research Lab in Example Country presents a blinded abstract. Contact secret.author@phase5.test.',
      keywords: ['privacy'],
      paperType: 'Full Paper',
      authors: [{
        name: 'Secret Author Name',
        email: 'secret.author@phase5.test',
        affiliation: 'Secret Research Lab',
        country: 'Example Country',
      }],
      manuscript: original,
      anonymizedManuscript: safeCopy,
      anonymization: {
        authorBlockFound: true,
        redactedItems: ['Author names (1)', 'Email addresses (1)', 'Affiliations (1)'],
      },
    });
    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;
    const files = await database.prisma.paperFile.findMany({ where: { paperId } });
    const originalRecord = files.find((file) => file.kind === PaperFileKind.ORIGINAL_MANUSCRIPT);
    const safeRecord = files.find((file) => file.kind === 'ANONYMIZED_MANUSCRIPT');
    expect(originalRecord).toBeDefined();
    expect(safeRecord).toMatchObject({
      accessClass: FileAccessClass.REVIEWER_SAFE,
      anonymizationStatus: 'COMPLETED',
      authorBlockFound: true,
      sourceFileId: originalRecord?.id,
      originalFileName: 'review-copy-v1.pdf',
    });

    const assignment = await chair.agent.csrfPost(`/api/v1/conferences/${conference.id}/assignments`, {
      paperId,
      reviewerId: reviewer.id,
    });
    expect(assignment.status).toBe(201);
    const persistedAssignment = await database.prisma.assignment.findUnique({
      where: { paperId_reviewerId: { paperId, reviewerId: reviewer.id } },
    });
    expect(persistedAssignment).toMatchObject({
      status: 'ASSIGNED',
      assignedById: chair.id,
    });

    const reviewerList = await reviewer.agent.get(`/api/v1/reviewer/papers?conferenceId=${conference.id}`);
    expect(reviewerList.status).toBe(200);
    expect(reviewerList.body.data.papers).toHaveLength(1);
    const reviewerPaper = reviewerList.body.data.papers[0];
    expect(reviewerPaper).toMatchObject({ id: paperId, fileAvailable: true });
    const serializedReviewerPaper = JSON.stringify(reviewerPaper);
    for (const privateTerm of [
      'Secret Author Name',
      'secret.author@phase5.test',
      'Secret Research Lab',
      'Example Country',
      'secret-author-original.pdf',
      'client-safe-copy.pdf',
      'authors',
      'originalFileName',
    ]) {
      expect(serializedReviewerPaper).not.toContain(privateTerm);
    }
    expect(reviewerPaper.abstract).toContain('[Author withheld]');
    expect(reviewerPaper.abstract).toContain('[Institution withheld]');
    expect(reviewerPaper.abstract).toContain('[Email withheld]');

    const downloadedSafeCopy = await reviewer.agent.get(`/api/v1/reviewer/papers/${paperId}/file`);
    expect(downloadedSafeCopy.status).toBe(200);
    expect(downloadedSafeCopy.headers['content-type']).toContain('application/pdf');
    expect(downloadedSafeCopy.headers['content-disposition']).toContain('review-copy.pdf');
    expect(downloadedSafeCopy.headers['content-disposition']).not.toContain(original.originalFileName);
    expect(Buffer.from(downloadedSafeCopy.body as Buffer).equals(Buffer.from(safeCopy.contentBase64!, 'base64'))).toBe(true);
    expect(Buffer.from(downloadedSafeCopy.body as Buffer).equals(Buffer.from(original.contentBase64!, 'base64'))).toBe(false);

    const unassignedList = await outsider.agent.get(`/api/v1/reviewer/papers?conferenceId=${conference.id}`);
    expect(unassignedList.status).toBe(200);
    expect(unassignedList.body.data.papers).toHaveLength(0);
    expect((await outsider.agent.get(`/api/v1/reviewer/papers/${paperId}/file`)).status).toBe(404);

    expect((await reviewer.agent.get(`/api/v1/papers/${paperId}`)).status).toBe(403);
    expect((await reviewer.agent.get('/api/v1/papers')).body.data.papers).toHaveLength(0);
    for (const file of files) {
      expect((await reviewer.agent.get(`/api/v1/paper-files/${file.id}`)).status).toBe(403);
    }
  });

  it('marks failed anonymization, warns the Chair, and withholds the file from assigned reviewers', async () => {
    const chair = await createVerifiedUser('Chair Failed Anonymization', 'chair-failed-anon@phase5.test');
    const author = await createVerifiedUser('Author Failed Anonymization', 'author-failed-anon@phase5.test');
    const reviewer = await createVerifiedUser('Reviewer Failed Anonymization', 'reviewer-failed-anon@phase5.test');
    const conference = await createConference(chair.id);
    await database.prisma.conferenceMembership.create({
      data: {
        userId: reviewer.id,
        conferenceId: conference.id,
        status: MembershipStatus.ACTIVE,
        roles: { create: { role: ConferenceRole.REVIEWER } },
      },
    });

    const failedOriginal = makePdf('failure-original');
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Anonymization Failure Manuscript',
      abstract: 'A sufficiently detailed abstract for the anonymization failure test.',
      keywords: ['privacy'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Failed Anonymization', email: 'author-failed-anon@phase5.test' }],
      manuscript: failedOriginal,
      // A broken client must not be able to label the original as reviewer-safe.
      anonymizedManuscript: failedOriginal,
      anonymization: {
        authorBlockFound: true,
        redactedItems: ['Title-page author block'],
      },
    });
    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;
    const originalRecord = await database.prisma.paperFile.findFirstOrThrow({
      where: { paperId, kind: PaperFileKind.ORIGINAL_MANUSCRIPT },
    });
    expect(originalRecord.anonymizationStatus).toBe('FAILED');
    expect(originalRecord.anonymizationWarning).toContain('matched the original');
    expect(await database.prisma.paperFile.count({
      where: { paperId, kind: 'ANONYMIZED_MANUSCRIPT' },
    })).toBe(0);
    expect(await database.prisma.notification.count({
      where: { userId: chair.id, title: { contains: 'anonymization needs review' } },
    })).toBe(1);

    const assigned = await chair.agent.csrfPost(`/api/v1/conferences/${conference.id}/assignments`, {
      paperId,
      reviewerId: reviewer.id,
    });
    expect(assigned.status).toBe(201);
    const list = await reviewer.agent.get(`/api/v1/reviewer/papers?conferenceId=${conference.id}`);
    expect(list.body.data.papers[0]).toMatchObject({ fileAvailable: false, anonymizationStatus: 'FAILED' });
    const unavailableFile = await reviewer.agent.get(`/api/v1/reviewer/papers/${paperId}/file`);
    expect(unavailableFile.status).toBe(409);
  });

  it('uploads reviewer-safe copies for submission updates and revisions', async () => {
    const chair = await createVerifiedUser('Chair Versions', 'chair-versions@phase5.test');
    const author = await createVerifiedUser('Author Versions', 'author-versions@phase5.test');
    const conference = await createConference(chair.id);
    const submitOriginal = makePdf('submit-original');
    const submitSafe = makePdf('submit-safe');
    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Versioned Anonymization Manuscript',
      abstract: 'A sufficiently detailed abstract for anonymized file version testing.',
      keywords: ['privacy'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Versions', email: 'author-versions@phase5.test' }],
      manuscript: submitOriginal,
      anonymizedManuscript: submitSafe,
      anonymization: { authorBlockFound: true, redactedItems: ['Title-page author block'] },
    });
    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;

    const updateOriginal = makePdf('update-original');
    const updateSafe = makePdf('update-safe');
    const updated = await author.agent.csrfPut(`/api/v1/papers/${paperId}`, {
      manuscript: updateOriginal,
      anonymizedManuscript: updateSafe,
      anonymization: { authorBlockFound: true, redactedItems: ['Title-page author block'] },
    });
    expect(updated.status).toBe(200);

    let paper = await database.prisma.paper.findUniqueOrThrow({ where: { id: paperId } });
    expect(paper.currentVersion).toBe(2);
    let versionTwoSafe = await database.prisma.paperFile.findFirstOrThrow({
      where: { paperId, kind: 'ANONYMIZED_MANUSCRIPT', version: { version: 2 } },
    });
    expect(versionTwoSafe.anonymizationStatus).toBe('COMPLETED');

    await database.prisma.paper.update({ where: { id: paperId }, data: { status: PaperStatus.REVISION_REQUIRED } });
    const revisionOriginal = makePdf('revision-original');
    const revisionSafe = makePdf('revision-safe');
    const revised = await author.agent.csrfPost(`/api/v1/papers/${paperId}/revise`, {
      manuscript: revisionOriginal,
      anonymizedManuscript: revisionSafe,
      anonymization: { authorBlockFound: true, redactedItems: ['Title-page author block'] },
    });
    expect(revised.status).toBe(200);

    paper = await database.prisma.paper.findUniqueOrThrow({ where: { id: paperId } });
    expect(paper.currentVersion).toBe(3);
    const versionThreeSafe = await database.prisma.paperFile.findFirstOrThrow({
      where: { paperId, kind: 'ANONYMIZED_MANUSCRIPT', version: { version: 3 } },
    });
    expect(versionThreeSafe.anonymizationStatus).toBe('COMPLETED');
    expect(versionThreeSafe.accessClass).toBe(FileAccessClass.REVIEWER_SAFE);
  });

  it('denies private file download to unrelated authenticated users', async () => {
    const chair = await createVerifiedUser('Chair Four', 'chair4@phase5.test');
    const author = await createVerifiedUser('Author Four', 'author4@phase5.test');
    const outsider = await createVerifiedUser('Outsider Four', 'outsider4@phase5.test');
    const conference = await createConference(chair.id);

    const submitted = await author.agent.csrfPost('/api/v1/papers', {
      conferenceId: conference.id,
      title: 'Private Download Manuscript',
      abstract: 'A sufficiently detailed abstract for private file authorization testing.',
      keywords: ['privacy'],
      paperType: 'Full Paper',
      authors: [{ name: 'Author Four', email: 'author4@phase5.test' }],
      manuscript: makePdf('private'),
    });
    expect(submitted.status).toBe(201);
    const paperId = submitted.body.data.paper.id as string;
    const file = await database.prisma.paperFile.findFirstOrThrow({ where: { paperId } });

    const denied = await outsider.agent.get(`/api/v1/paper-files/${file.id}`);
    expect(denied.status).toBe(403);
  });
});
