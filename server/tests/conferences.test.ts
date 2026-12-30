import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { SystemRole } from '../src/generated/prisma/enums.js';
import { hashPassword } from '../src/auth/crypto.js';
import { issueSession } from '../src/auth/session.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import {
  CaptureMailer,
  createAgent,
  createAuthTestApp,
  registerAndVerify,
  updateCookieJar,
  type AgentState,
  type AuthAgent,
} from './helpers/auth.js';

let database: TestDatabase;
let app: Express;
let config: ReturnType<typeof createAuthTestApp>['config'];
let mailer: CaptureMailer;

const PASSWORD = 'Correct-Horse-Battery-9';

const deadlines = {
  submission: '2027-02-01',
  bidding: '2027-02-10',
  review: '2027-03-01',
  notification: '2027-03-20',
  cameraReady: '2027-04-10',
};

const proposal = (overrides: Record<string, unknown> = {}) => ({
  name: 'International Conference on Autonomous Systems',
  acronym: 'ICAS',
  description: 'Research on autonomous systems.',
  venue: 'Islamabad Convention Center',
  website: 'https://icas.example.test',
  contactEmail: 'chair@icas.example.test',
  year: 2027,
  dates: '12-14 August 2027',
  tracks: ['Robotics', 'Perception', 'Planning'],
  cfp: {
    guidelines: 'Double-blind review.',
    deadlines,
    rules: {
      allowedFileTypes: ['application/pdf'],
      maxFileSizeBytes: 15 * 1024 * 1024,
      maxAuthors: 8,
      paperTypes: ['Full Paper', 'Short Paper'],
      formattingInstructions: 'IEEE 2-column.',
    },
  },
  ...overrides,
});

/**
 * Seeds a real user and issues a real server-side session without going
 * through /auth/register, keeping Phase 4 tests independent of auth rate limits.
 */
const createVerifiedUser = async (
  name: string,
  email: string,
  options: { verified?: boolean } = {}
): Promise<{ id: string; agent: AuthAgent }> => {
  const passwordHash = await hashPassword(PASSWORD);
  const user = await database.prisma.user.create({
    data: {
      name,
      email: email.toLowerCase(),
      passwordHash,
      affiliation: 'Test University',
      country: 'Pakistan',
      emailVerifiedAt: options.verified === false ? null : new Date(),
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

const makeAdmin = async (userId: string): Promise<void> => {
  await database.prisma.userSystemRole.create({
    data: { userId, role: SystemRole.ADMIN },
  });
};

const loginAgent = async (email: string): Promise<AuthAgent> => {
  const response = await request(app)
    .post('/api/v1/auth/login')
    .set('User-Agent', 'AicmsTestAgent/1.0')
    .send({ email, password: PASSWORD });
  if (response.status !== 200) {
    throw new Error(`Login failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  const state: AgentState = { cookies: {} };
  updateCookieJar(state, response.headers['set-cookie']);
  return createAgent(app, config, state);
};

const inviteTokenFor = (email: string): string => {
  const message = [...mailer.messages]
    .reverse()
    .find((entry) => entry.to === email && entry.subject.includes('Invitation to Program Committee'));
  if (!message) throw new Error(`Reviewer invitation e-mail not found for ${email}`);
  const match = message.text.match(/#\/invite\/([A-Za-z0-9_-]+)/);
  if (!match?.[1]) throw new Error('Invitation token link not found in captured e-mail.');
  return match[1];
};

beforeAll(async () => {
  database = await startTestDatabase();
  ({ app, config, mailer } = createAuthTestApp(database));
}, 60_000);

afterAll(async () => {
  await database?.close();
});

beforeEach(async () => {
  mailer.messages.length = 0;
  await database.prisma.auditLog.deleteMany();
  await database.prisma.activityEvent.deleteMany();
  await database.prisma.emailDelivery.deleteMany();
  await database.prisma.notification.deleteMany();
  await database.prisma.reviewerInvitation.deleteMany();
  await database.prisma.conferenceRoleAssignment.deleteMany();
  await database.prisma.conferenceMembership.deleteMany();
  await database.prisma.conferenceApproval.deleteMany();
  await database.prisma.reviewerProfile.deleteMany();
  await database.prisma.callForPapers.deleteMany();
  await database.prisma.conferenceTrack.deleteMany();
  await database.prisma.conference.deleteMany();
  await database.prisma.userSystemRole.deleteMany();
  await database.prisma.session.deleteMany();
  await database.prisma.emailVerificationToken.deleteMany();
  await database.prisma.user.deleteMany();
});

describe('Phase 4: conference lifecycle and authorization', () => {
  it('requires authentication, CSRF, and a verified e-mail for proposal submission', async () => {
    const anonymous = await request(app).post('/api/v1/conferences').send(proposal());
    expect(anonymous.status).toBe(401);

    const { agent: unverified } = await createVerifiedUser(
      'Unverified Requester',
      'unverified@example.test',
      { verified: false }
    );
    const blockedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'unverified@example.test', password: PASSWORD });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    const blocked = await unverified.csrfPost('/api/v1/conferences', proposal());
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const { agent } = await createVerifiedUser('Verified Chair', 'chair@example.test');
    const missingCsrf = await agent.post('/api/v1/conferences', proposal());
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('CSRF_INVALID');
  });

  it('validates deadlines, tracks, and acronym uniqueness', async () => {
    const { agent } = await createVerifiedUser('Chair One', 'chair1@example.test');

    const badDeadlines = await agent.csrfPost(
      '/api/v1/conferences',
      proposal({ cfp: { ...proposal().cfp, deadlines: { ...deadlines, bidding: '2027-01-01' } } })
    );
    expect(badDeadlines.status).toBe(422);
    expect(badDeadlines.body.error.fieldErrors['cfp.deadlines.bidding']).toBeDefined();

    const duplicateTracks = await agent.csrfPost('/api/v1/conferences', proposal({ tracks: ['Robotics', 'robotics'] }));
    expect(duplicateTracks.status).toBe(422);

    const created = await agent.csrfPost('/api/v1/conferences', proposal());
    expect(created.status).toBe(201);
    expect(created.body.data.conference.status).toBe('PENDING_APPROVAL');
    expect(created.body.data.conference.tracks).toHaveLength(3);
    expect(created.body.data.conference.cfp.published).toBe(false);

    const duplicate = await agent.csrfPost('/api/v1/conferences', proposal());
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE_CONFERENCE');
  });

  it('keeps pending proposals private and notifies administrators on submission', async () => {
    const { id: requesterId, agent: requester } = await createVerifiedUser('Requester', 'requester@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('System Admin', 'admin@example.test');
    await makeAdmin(adminId);

    const created = await requester.csrfPost('/api/v1/conferences', proposal());
    expect(created.status).toBe(201);
    const conferenceId = created.body.data.conference.id as string;

    const outsider = await createVerifiedUser('Outsider', 'outsider@example.test');
    expect((await outsider.agent.get('/api/v1/conferences')).body.data.conferences).toHaveLength(0);
    expect((await outsider.agent.get(`/api/v1/conferences/${conferenceId}`)).status).toBe(404);
    expect((await admin.get('/api/v1/conferences')).body.data.conferences).toHaveLength(1);

    const adminNotifications = await database.prisma.notification.findMany({ where: { userId: adminId } });
    expect(adminNotifications).toHaveLength(1);
    expect(adminNotifications[0]?.conferenceId).toBe(conferenceId);
    expect(mailer.lastTo('admin@example.test')?.subject).toContain('New Conference Proposal Submitted');

    // Pending proposals cannot publish a CFP or invite reviewers.
    const cfp = await requester.csrfPut(`/api/v1/conferences/${conferenceId}/cfp`, {
      tracks: ['Robotics'],
      cfp: proposal().cfp,
    });
    expect(cfp.status).toBe(409);
    expect(cfp.body.error.code).toBe('CONFERENCE_NOT_ACTIVE');
    expect(requesterId).toBeTruthy();
  });

  it('records approval history and grants Chair membership only on approval', async () => {
    const { id: requesterId, agent: requester } = await createVerifiedUser('Approved Chair', 'approved@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Approver', 'approver@example.test');
    await makeAdmin(adminId);

    const created = await requester.csrfPost('/api/v1/conferences', proposal());
    const conferenceId = created.body.data.conference.id as string;

    const requesterApprove = await requester.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    expect(requesterApprove.status).toBe(403);

    const approved = await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    expect(approved.status).toBe(200);
    expect(approved.body.data.conference.status).toBe('ACTIVE');
    expect(approved.body.data.conference.chairId).toBe(requesterId);
    expect(approved.body.data.conference.approvalEvents).toHaveLength(1);
    expect(approved.body.data.conference.approvalEvents[0].decision).toBe('APPROVED');

    const membership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: requesterId, conferenceId } },
      include: { roles: true },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.roles.map((r) => r.role)).toEqual(['CHAIR']);

    const duplicateApproval = await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    expect(duplicateApproval.status).toBe(409);
    expect(duplicateApproval.body.error.code).toBe('INVALID_CONFERENCE_STATE');

    const requesterNotifications = await database.prisma.notification.findMany({ where: { userId: requesterId } });
    expect(requesterNotifications.some((n) => n.title.includes('Conference Approved'))).toBe(true);
  });

  it('records rejection reasons and grants no Chair membership', async () => {
    const { id: requesterId, agent: requester } = await createVerifiedUser('Rejected Requester', 'rejected@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Rejecter', 'rejecter@example.test');
    await makeAdmin(adminId);

    const created = await requester.csrfPost('/api/v1/conferences', proposal({ acronym: 'REJ' }));
    const conferenceId = created.body.data.conference.id as string;

    const missingReason = await admin.csrfPost(`/api/v1/conferences/${conferenceId}/reject`, { reason: '' });
    expect(missingReason.status).toBe(422);

    const rejected = await admin.csrfPost(`/api/v1/conferences/${conferenceId}/reject`, {
      reason: 'Venue and committee details require verification.',
    });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.conference.status).toBe('REJECTED');
    expect(rejected.body.data.conference.rejectionReason).toContain('Venue');
    expect(rejected.body.data.conference.approvalEvents[0].decision).toBe('REJECTED');
    expect(rejected.body.data.conference.chairId).toBeNull();
    expect(
      await database.prisma.conferenceMembership.count({ where: { userId: requesterId, conferenceId } })
    ).toBe(0);
  });

  it('allows only an active Chair to publish tracks/CFP and notifies active reviewers', async () => {
    const { id: requesterId, agent: requester } = await createVerifiedUser('CFP Chair', 'cfp-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('CFP Admin', 'cfp-admin@example.test');
    const { id: reviewerId } = await createVerifiedUser('Active Reviewer', 'active-reviewer@example.test');
    await makeAdmin(adminId);

    const created = await requester.csrfPost('/api/v1/conferences', proposal({ acronym: 'CFP' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    await database.prisma.conferenceMembership.create({
      data: {
        userId: reviewerId,
        conferenceId,
        status: 'ACTIVE',
        roles: { create: [{ role: 'REVIEWER' }] },
      },
    });

    const outsider = await createVerifiedUser('CFP Outsider', 'cfp-outsider@example.test');
    const updatePayload = {
      tracks: ['Updated Track A', 'Updated Track B'],
      cfp: { ...proposal().cfp, guidelines: 'Updated guidelines' },
    };
    expect((await outsider.agent.csrfPut(`/api/v1/conferences/${conferenceId}/cfp`, updatePayload)).status).toBe(403);
    expect((await requester.csrfPut(`/api/v1/conferences/${conferenceId}/cfp`, updatePayload)).status).toBe(200);

    const conference = await database.prisma.conference.findUniqueOrThrow({
      where: { id: conferenceId },
      include: { tracks: true, cfp: true },
    });
    expect(conference.tracks.map((t) => t.name)).toEqual(['Updated Track A', 'Updated Track B']);
    expect(conference.cfp?.published).toBe(true);
    expect(conference.cfp?.publishedAt).not.toBeNull();
    expect(conference.cfp?.guidelines).toBe('Updated guidelines');
    expect(
      await database.prisma.notification.count({
        where: { userId: reviewerId, title: { contains: 'CFP Updated' } },
      })
    ).toBe(1);
    expect(requesterId).toBeTruthy();
  });

  it('ties reviewer invitations to real accounts and enforces token/email ownership', async () => {
    const { agent: chair } = await createVerifiedUser('Inviting Chair', 'inviting-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Invite Admin', 'invite-admin@example.test');
    const { id: inviteeId, agent: invitee } = await createVerifiedUser('Invited Reviewer', 'invitee@example.test');
    const { agent: otherUser } = await createVerifiedUser('Other User', 'other@example.test');
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'INV' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);

    expect((await otherUser.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'invitee@example.test',
    })).status).toBe(403);

    const sent = await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'invitee@example.test',
      name: 'Invited Reviewer',
    });
    expect(sent.status).toBe(201);
    expect(sent.body.data.invitation.status).toBe('PENDING');
    const duplicate = await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'invitee@example.test',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('INVITATION_ALREADY_PENDING');

    const token = inviteTokenFor('invitee@example.test');
    const previewOther = await otherUser.get(`/api/v1/invitations/by-token/${token}`);
    expect(previewOther.status).toBe(403);
    expect(previewOther.body.error.code).toBe('INVITATION_EMAIL_MISMATCH');
    const preview = await invitee.get(`/api/v1/invitations/by-token/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.invitation.conferenceAcronym).toBe('INV');

    const respondOther = await otherUser.csrfPost('/api/v1/invitations/respond', {
      token,
      decision: 'ACCEPTED',
    });
    expect(respondOther.status).toBe(404);

    const accepted = await invitee.csrfPost('/api/v1/invitations/respond', {
      token,
      decision: 'ACCEPTED',
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.invitation.status).toBe('ACCEPTED');
    expect(accepted.body.data.invitation.acceptedById).toBe(inviteeId);

    const membership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: inviteeId, conferenceId } },
      include: { roles: true },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.roles.map((r) => r.role)).toContain('REVIEWER');
    expect(
      await database.prisma.reviewerProfile.count({ where: { userId: inviteeId, conferenceId } })
    ).toBe(1);
    expect(
      await database.prisma.notification.count({
        where: { userId: inviteeId, type: 'INVITATION' },
      })
    ).toBe(1);

    const myInvitations = await invitee.get('/api/v1/invitations/mine');
    expect(myInvitations.body.data.invitations[0].status).toBe('ACCEPTED');

    const secondResponse = await invitee.csrfPost('/api/v1/invitations/respond', {
      token,
      decision: 'DECLINED',
    });
    expect(secondResponse.status).toBe(410);
  });

  it('supports declining an invitation and notifies the Chair', async () => {
    const { agent: chair } = await createVerifiedUser('Decline Chair', 'decline-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Decline Admin', 'decline-admin@example.test');
    const { agent: declinee } = await createVerifiedUser('Declining Reviewer', 'declinee@example.test');
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'DEC' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'declinee@example.test',
    });
    const token = inviteTokenFor('declinee@example.test');

    const declined = await declinee.csrfPost('/api/v1/invitations/respond', {
      token,
      decision: 'DECLINED',
      declineReason: 'Competing commitments.',
    });
    expect(declined.status).toBe(200);
    expect(declined.body.data.invitation.declineReason).toBe('Competing commitments.');
    expect(
      await database.prisma.notification.count({
        where: { conferenceId, title: { contains: 'Declined' } },
      })
    ).toBe(1);

    const myInvitations = await declinee.get('/api/v1/invitations/mine');
    const invitationId = myInvitations.body.data.invitations[0].id as string;
    const byId = await declinee.csrfPost('/api/v1/invitations/respond', {
      invitationId,
      decision: 'ACCEPTED',
    });
    expect(byId.status).toBe(410);
  });

  it('lets the Chair list Pending, Accepted and Declined invitations including unregistered invitees', async () => {
    const { id: chairId, agent: chair } = await createVerifiedUser('Ledger Chair', 'ledger-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Ledger Admin', 'ledger-admin@example.test');
    const { agent: acceptee } = await createVerifiedUser('Accepting Reviewer', 'acceptee@example.test');
    const { agent: declinee } = await createVerifiedUser('Declining Reviewer', 'declinee@example.test');
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'LED' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);

    const pendingInvite = await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'pending-only@example.test',
      name: 'Pending Person',
    });
    expect(pendingInvite.status).toBe(201);
    await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'acceptee@example.test',
    });
    await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'declinee@example.test',
    });

    const acceptToken = inviteTokenFor('acceptee@example.test');
    const declineToken = inviteTokenFor('declinee@example.test');
    expect((await acceptee.csrfPost('/api/v1/invitations/respond', {
      token: acceptToken,
      decision: 'ACCEPTED',
    })).status).toBe(200);
    expect((await declinee.csrfPost('/api/v1/invitations/respond', {
      token: declineToken,
      decision: 'DECLINED',
      declineReason: 'Not available.',
    })).status).toBe(200);

    const ledger = await chair.get(`/api/v1/conferences/${conferenceId}/invitations`);
    expect(ledger.status).toBe(200);
    const byEmail = Object.fromEntries(
      (ledger.body.data.invitations as Array<{ email: string; status: string; name: string | null }>).map(
        (invitation) => [invitation.email, invitation]
      )
    );
    expect(byEmail['pending-only@example.test']?.status).toBe('PENDING');
    expect(byEmail['pending-only@example.test']?.name).toBe('Pending Person');
    expect(byEmail['acceptee@example.test']?.status).toBe('ACCEPTED');
    expect(byEmail['declinee@example.test']?.status).toBe('DECLINED');

    expect((await acceptee.get(`/api/v1/conferences/${conferenceId}/invitations`)).status).toBe(403);
    expect(
      await database.prisma.notification.count({
        where: { userId: chairId, conferenceId, title: { contains: 'Accepted' } },
      })
    ).toBe(1);
    expect(
      await database.prisma.notification.count({
        where: { userId: chairId, conferenceId, title: { contains: 'Declined' } },
      })
    ).toBe(1);
  });

  it('blocks used or expired invitation links and grants no Reviewer role on decline', async () => {
    const { agent: chair } = await createVerifiedUser('Expiry Chair', 'expiry-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('Expiry Admin', 'expiry-admin@example.test');
    const { id: activeAuthorId, agent: activeAuthor } = await createVerifiedUser(
      'Active Author',
      'active-author@example.test'
    );
    const { id: expiredUserId, agent: expiredUser } = await createVerifiedUser(
      'Expired Invitee',
      'expired-invitee@example.test'
    );
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'EXP' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    await database.prisma.conferenceMembership.create({
      data: {
        userId: activeAuthorId,
        conferenceId,
        status: 'ACTIVE',
        roles: { create: [{ role: 'AUTHOR' }] },
      },
    });

    await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'active-author@example.test',
    });
    const declinedToken = inviteTokenFor('active-author@example.test');
    expect((await activeAuthor.get(`/api/v1/invitations/by-token/${declinedToken}`)).status).toBe(200);
    const declined = await activeAuthor.csrfPost('/api/v1/invitations/respond', {
      token: declinedToken,
      decision: 'DECLINED',
    });
    expect(declined.status).toBe(200);
    expect(declined.body.data.invitation.status).toBe('DECLINED');

    const authorMembership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: activeAuthorId, conferenceId } },
      include: { roles: true },
    });
    expect(authorMembership.status).toBe('ACTIVE');
    expect(authorMembership.roles.map((entry) => entry.role)).toEqual(['AUTHOR']);
    expect((await activeAuthor.get(`/api/v1/invitations/by-token/${declinedToken}`)).status).toBe(410);
    expect((await activeAuthor.csrfPost('/api/v1/invitations/respond', {
      token: declinedToken,
      decision: 'ACCEPTED',
    })).status).toBe(410);

    const expiredInvite = await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'expired-invitee@example.test',
    });
    const expiredToken = inviteTokenFor('expired-invitee@example.test');
    await database.prisma.reviewerInvitation.update({
      where: { id: expiredInvite.body.data.invitation.id as string },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    expect((await expiredUser.get(`/api/v1/invitations/by-token/${expiredToken}`)).status).toBe(410);
    expect((await expiredUser.csrfPost('/api/v1/invitations/respond', {
      token: expiredToken,
      decision: 'ACCEPTED',
    })).status).toBe(410);
    const invitedMembership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: expiredUserId, conferenceId } },
      include: { roles: true },
    });
    expect(invitedMembership.status).toBe('INVITED');
    expect(invitedMembership.roles.map((entry) => entry.role)).toEqual(['REVIEWER']);
  });

  it('lets a new registrant with the invited e-mail verify, sign in, and accept as Reviewer', async () => {
    const { agent: chair } = await createVerifiedUser('New User Chair', 'new-user-chair@example.test');
    const { id: adminId, agent: admin } = await createVerifiedUser('New User Admin', 'new-user-admin@example.test');
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'NEW' }));
    const conferenceId = created.body.data.conference.id as string;
    await admin.csrfPost(`/api/v1/conferences/${conferenceId}/approve`);
    await chair.csrfPost(`/api/v1/conferences/${conferenceId}/invitations`, {
      email: 'brand-new-reviewer@example.test',
      name: 'Brand New Reviewer',
    });
    const token = inviteTokenFor('brand-new-reviewer@example.test');

    await registerAndVerify(app, mailer, {
      name: 'Brand New Reviewer',
      email: 'brand-new-reviewer@example.test',
      password: PASSWORD,
    });
    const newUser = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'brand-new-reviewer@example.test' },
    });
    const agent = await loginAgent('brand-new-reviewer@example.test');

    const preview = await agent.get(`/api/v1/invitations/by-token/${token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.invitation.email).toBe('brand-new-reviewer@example.test');

    const accepted = await agent.csrfPost('/api/v1/invitations/respond', {
      token,
      decision: 'ACCEPTED',
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.invitation.acceptedById).toBe(newUser.id);
    expect(
      await database.prisma.user.count({ where: { email: 'brand-new-reviewer@example.test' } })
    ).toBe(1);

    const membership = await database.prisma.conferenceMembership.findUniqueOrThrow({
      where: { userId_conferenceId: { userId: newUser.id, conferenceId } },
      include: { roles: true },
    });
    expect(membership.status).toBe('ACTIVE');
    expect(membership.roles.map((entry) => entry.role)).toContain('REVIEWER');

    const workspace = await agent.get('/api/v1/workspace');
    expect(workspace.status).toBe(200);
    expect(workspace.body.data.memberships[0]).toMatchObject({
      conferenceId,
      status: 'ACTIVE',
    });
    expect(workspace.body.data.memberships[0].roles).toContain('REVIEWER');
  });

  it('enforces Chair-only multi-role grants and workspace notifications', async () => {
    const { id: chairId, agent: chair } = await createVerifiedUser('Role Chair', 'role-chair@example.test');
    const { id: adminId } = await createVerifiedUser('Role Admin', 'role-admin@example.test');
    const { id: memberId, agent: member } = await createVerifiedUser('Multi Role Member', 'multi@example.test');
    await makeAdmin(adminId);

    const created = await chair.csrfPost('/api/v1/conferences', proposal({ acronym: 'ROL' }));
    const conferenceId = created.body.data.conference.id as string;
    await database.prisma.conference.update({
      where: { id: conferenceId },
      data: { status: 'ACTIVE', chairId, approvedAt: new Date() },
    });
    await database.prisma.conferenceMembership.create({
      data: {
        userId: chairId,
        conferenceId,
        status: 'ACTIVE',
        roles: { create: [{ role: 'CHAIR' }] },
      },
    });

    const unauthorized = await member.csrfPost(`/api/v1/conferences/${conferenceId}/memberships`, {
      userId: memberId,
      roles: ['CHAIR'],
    });
    expect(unauthorized.status).toBe(403);

    const granted = await chair.csrfPost(`/api/v1/conferences/${conferenceId}/memberships`, {
      userId: memberId,
      roles: ['AUTHOR', 'REVIEWER'],
    });
    expect(granted.status).toBe(201);
    expect(granted.body.data.membership.roles.sort()).toEqual(['AUTHOR', 'REVIEWER']);

    const search = await chair.get('/api/v1/users?query=multi');
    expect(search.status).toBe(200);
    expect(search.body.data.users.some((u: { id: string }) => u.id === memberId)).toBe(true);

    const workspace = await member.get('/api/v1/workspace');
    expect(workspace.status).toBe(200);
    expect(workspace.body.data.memberships[0].roles.sort()).toEqual(['AUTHOR', 'REVIEWER']);
    expect(workspace.body.data.notifications.length).toBeGreaterThan(0);

    const notificationId = workspace.body.data.notifications[0].id as string;
    const markRead = await member.csrfPatch(`/api/v1/notifications/${notificationId}/read`);
    expect(markRead.status).toBe(200);
    expect(markRead.body.data.notification.read).toBe(true);

    const readAll = await member.csrfPost('/api/v1/notifications/read-all');
    expect(readAll.status).toBe(200);
    expect(readAll.body.data.updatedCount).toBe(0);
  });

  it('prevents administrators from submitting conference proposals', async () => {
    const { id: adminId, agent: admin } = await createVerifiedUser('Admin Requester', 'admin-requester@example.test');
    await makeAdmin(adminId);
    const blocked = await admin.csrfPost('/api/v1/conferences', proposal({ acronym: 'ADM' }));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
  });
});
