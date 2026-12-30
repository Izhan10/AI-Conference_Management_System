import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  ConferenceRole,
  ConferenceStatus,
  MembershipStatus,
} from '../src/generated/prisma/enums.js';
import { hashPassword } from '../src/auth/crypto.js';
import { issueSession } from '../src/auth/session.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import {
  CaptureMailer,
  createAgent,
  createAuthTestApp,
  type AuthAgent,
} from './helpers/auth.js';

let database: TestDatabase;
let app: Express;
let config: ReturnType<typeof createAuthTestApp>['config'];
let mailer: CaptureMailer;

const PASSWORD = 'Correct-Horse-Battery-9';

const createVerifiedUser = async (
  name: string,
  email: string
): Promise<{ id: string; agent: AuthAgent }> => {
  const passwordHash = await hashPassword(PASSWORD);
  const user = await database.prisma.user.create({
    data: {
      name,
      email: email.toLowerCase(),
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

const createConference = async (chairId: string, acronym: string) => {
  const conference = await database.prisma.conference.create({
    data: {
      name: `Review Form Conference ${acronym}`,
      acronym,
      description: 'Review form test conference.',
      venue: 'Test Venue',
      website: `https://${acronym.toLowerCase()}.example.test`,
      contactEmail: `chair-${acronym.toLowerCase()}@example.test`,
      year: 2027,
      dates: '10-12 August 2027',
      status: ConferenceStatus.ACTIVE,
      requesterId: chairId,
      chairId,
      approvedAt: new Date(),
    },
  });
  await database.prisma.conferenceMembership.create({
    data: {
      userId: chairId,
      conferenceId: conference.id,
      status: MembershipStatus.ACTIVE,
      roles: { create: [{ role: ConferenceRole.CHAIR }] },
    },
  });
  return conference;
};

const addMember = async (
  conferenceId: string,
  userId: string,
  role: ConferenceRole,
  status: MembershipStatus = MembershipStatus.ACTIVE
) => {
  await database.prisma.conferenceMembership.create({
    data: {
      userId,
      conferenceId,
      status,
      roles: { create: [{ role }] },
    },
  });
};

const validForm = (overrides: Record<string, unknown> = {}) => ({
  mode: 'DOUBLE_BLIND',
  criteria: [
    {
      label: 'Originality',
      description: 'Evaluate the novelty of the contribution.',
      type: 'SCALE',
      minScore: 1,
      maxScore: 5,
      required: true,
    },
    {
      label: 'Comments for the authors',
      description: 'Explain strengths and weaknesses.',
      type: 'TEXT',
      required: true,
    },
    {
      label: 'Presentation quality',
      description: 'Choose the closest description.',
      type: 'CHOICE',
      options: ['Poor', 'Fair', 'Good', 'Excellent'],
      required: false,
    },
  ],
  minOverallScore: 1,
  maxOverallScore: 5,
  ...overrides,
});

beforeAll(async () => {
  database = await startTestDatabase();
  ({ app, config, mailer } = createAuthTestApp(database));
}, 60_000);

afterAll(async () => {
  await database?.close();
});

beforeEach(async () => {
  mailer.messages.length = 0;
  await database.db.exec(
    `TRUNCATE TABLE "ReviewScore", "Review", "ReviewCriterion", "ReviewFormConfig", "ReviewerProfile", "Notification", "AuditLog", "ActivityEvent", "EmailDelivery", "ReviewerInvitation", "ConferenceMembership", "ConferenceRoleAssignment", "ConferenceApproval", "CallForPapers", "ConferenceTrack", "Conference", "Session", "UserSystemRole", "User" CASCADE;`
  );
});

describe('Review forms API', () => {
  it('restricts reading to active Chairs/Reviewers and writing to the conference Chair', async () => {
    const chairA = await createVerifiedUser('Chair A', 'rf-chair-a@example.test');
    const chairB = await createVerifiedUser('Chair B', 'rf-chair-b@example.test');
    const reviewerA = await createVerifiedUser('Reviewer A', 'rf-reviewer-a@example.test');
    const authorA = await createVerifiedUser('Author A', 'rf-author-a@example.test');
    const conferenceA = await createConference(chairA.id, 'RFA');
    const conferenceB = await createConference(chairB.id, 'RFB');
    await addMember(conferenceA.id, reviewerA.id, ConferenceRole.REVIEWER);
    await addMember(conferenceA.id, authorA.id, ConferenceRole.AUTHOR);

    const pathA = `/api/v1/conferences/${conferenceA.id}/review-form`;
    const pathB = `/api/v1/conferences/${conferenceB.id}/review-form`;

    expect((await request(app).get(pathA)).status).toBe(401);
    expect((await chairB.agent.get(pathA)).status).toBe(403);
    expect((await authorA.agent.get(pathA)).status).toBe(403);
    const initialReviewerRead = await reviewerA.agent.get(pathA);
    expect(initialReviewerRead.status).toBe(200);
    expect(initialReviewerRead.body.data.reviewForm).toBeNull();
    const initialChairRead = await chairA.agent.get(pathA);
    expect(initialChairRead.status).toBe(200);
    expect(initialChairRead.body.data.reviewForm).toBeNull();

    expect((await reviewerA.agent.csrfPut(pathA, validForm())).status).toBe(403);
    expect((await authorA.agent.csrfPut(pathA, validForm())).status).toBe(403);
    expect((await chairB.agent.csrfPut(pathA, validForm())).status).toBe(403);

    const saveResponse = await chairA.agent.csrfPut(pathA, validForm());
    expect(saveResponse.status).toBe(200);
    const saved = saveResponse.body.data.reviewForm as {
      conferenceId: string;
      mode: string;
      minOverallScore: number;
      maxOverallScore: number;
      criteria: Array<{
        id: string;
        label: string;
        description: string;
        type: string;
        minScore: number | null;
        maxScore: number | null;
        options: string[];
        required: boolean;
        sortOrder: number;
      }>;
    };
    expect(saved.conferenceId).toBe(conferenceA.id);
    expect(saved.mode).toBe('DOUBLE_BLIND');
    expect(saved.criteria.map((criterion) => criterion.type)).toEqual(['SCALE', 'TEXT', 'CHOICE']);
    expect(saved.criteria.map((criterion) => criterion.sortOrder)).toEqual([0, 1, 2]);
    expect(saved.criteria[0]).toMatchObject({
      label: 'Originality',
      minScore: 1,
      maxScore: 5,
      required: true,
    });
    expect(saved.criteria[2]?.options).toEqual(['Poor', 'Fair', 'Good', 'Excellent']);

    const reviewerRead = await reviewerA.agent.get(pathA);
    expect(reviewerRead.status).toBe(200);
    expect(reviewerRead.body.data.reviewForm).toEqual(saved);

    const row = await database.prisma.reviewFormConfig.findUniqueOrThrow({
      where: { conferenceId: conferenceA.id },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
    });
    expect(row.mode).toBe('DOUBLE_BLIND');
    expect(row.criteria.map((criterion) => criterion.label)).toEqual([
      'Originality',
      'Comments for the authors',
      'Presentation quality',
    ]);

    const otherConferenceRead = await chairB.agent.get(pathB);
    expect(otherConferenceRead.status).toBe(200);
    expect(otherConferenceRead.body.data.reviewForm).toBeNull();
  });

  it('rejects invalid forms without saving or overwriting an existing form', async () => {
    const chair = await createVerifiedUser('Validation Chair', 'rf-validation-chair@example.test');
    const conference = await createConference(chair.id, 'RFV');
    const path = `/api/v1/conferences/${conference.id}/review-form`;

    const emptyCriteria = await chair.agent.csrfPut(path, {
      mode: 'DOUBLE_BLIND',
      criteria: [],
    });
    expect(emptyCriteria.status).toBe(422);
    expect(emptyCriteria.body.error.fieldErrors.criteria).toBeDefined();

    const missingLabel = await chair.agent.csrfPut(path, {
      mode: 'DOUBLE_BLIND',
      criteria: [{ label: '   ', type: 'TEXT' }],
    });
    expect(missingLabel.status).toBe(422);
    expect(missingLabel.body.error.fieldErrors['criteria.0.label']).toBeDefined();

    const invalidScale = await chair.agent.csrfPut(path, {
      mode: 'DOUBLE_BLIND',
      criteria: [{ label: 'Quality', type: 'SCALE', minScore: 5, maxScore: 5 }],
    });
    expect(invalidScale.status).toBe(400);
    expect(invalidScale.body.error.code).toBe('VALIDATION_ERROR');

    const missingScaleMax = await chair.agent.csrfPut(path, {
      mode: 'DOUBLE_BLIND',
      criteria: [{ label: 'Quality', type: 'SCALE', minScore: 1 }],
    });
    expect(missingScaleMax.status).toBe(400);

    const invalidChoices = await chair.agent.csrfPut(path, {
      mode: 'DOUBLE_BLIND',
      criteria: [{ label: 'Choose one', type: 'CHOICE', options: ['Only option'] }],
    });
    expect(invalidChoices.status).toBe(400);
    expect(
      await database.prisma.reviewFormConfig.count({ where: { conferenceId: conference.id } })
    ).toBe(0);

    const saved = await chair.agent.csrfPut(path, validForm());
    expect(saved.status).toBe(200);
    const firstCriterionId = saved.body.data.reviewForm.criteria[0].id as string;
    const badUpdate = await chair.agent.csrfPut(path, {
      mode: 'OPEN',
      criteria: [
        { id: firstCriterionId, label: 'Quality', type: 'SCALE', minScore: 9, maxScore: 2 },
      ],
    });
    expect(badUpdate.status).toBe(400);

    const persisted = await database.prisma.reviewFormConfig.findUniqueOrThrow({
      where: { conferenceId: conference.id },
      include: { criteria: true },
    });
    expect(persisted.mode).toBe('DOUBLE_BLIND');
    expect(persisted.criteria).toHaveLength(3);
  });

  it('persists criterion edits, reordering, removal, and all review modes per conference', async () => {
    const chairA = await createVerifiedUser('Edit Chair A', 'rf-edit-chair-a@example.test');
    const chairB = await createVerifiedUser('Edit Chair B', 'rf-edit-chair-b@example.test');
    const conferenceA = await createConference(chairA.id, 'RFE');
    const conferenceB = await createConference(chairB.id, 'RFF');
    const pathA = `/api/v1/conferences/${conferenceA.id}/review-form`;
    const pathB = `/api/v1/conferences/${conferenceB.id}/review-form`;

    const firstSave = await chairA.agent.csrfPut(pathA, validForm({ mode: 'DOUBLE_BLIND' }));
    expect(firstSave.status).toBe(200);
    const formAId = firstSave.body.data.reviewForm.id as string;
    const firstCriteria = firstSave.body.data.reviewForm.criteria as Array<{ id: string; label: string }>;
    const idsByLabel = Object.fromEntries(
      firstCriteria.map((criterion) => [criterion.label, criterion.id])
    );

    const reordered = await chairA.agent.csrfPut(pathA, {
      mode: 'OPEN',
      criteria: [
        {
          id: idsByLabel['Presentation quality'],
          label: 'Presentation and clarity',
          description: 'Updated guidance for clarity.',
          type: 'CHOICE',
          options: ['Weak', 'Acceptable', 'Excellent'],
          required: true,
        },
        {
          id: idsByLabel.Originality,
          label: 'Novelty',
          description: 'Updated novelty guidance.',
          type: 'SCALE',
          minScore: 0,
          maxScore: 10,
          required: true,
        },
        {
          label: 'New comment field',
          description: 'New free-text prompt.',
          type: 'TEXT',
          required: false,
        },
      ],
    });
    expect(reordered.status).toBe(200);
    const reopened = reordered.body.data.reviewForm as {
      mode: string;
      criteria: Array<{
        id: string;
        label: string;
        description: string;
        type: string;
        minScore: number | null;
        maxScore: number | null;
        options: string[];
        required: boolean;
        sortOrder: number;
      }>;
    };
    expect(reopened.mode).toBe('OPEN');
    expect(reopened.criteria.map((criterion) => criterion.label)).toEqual([
      'Presentation and clarity',
      'Novelty',
      'New comment field',
    ]);
    expect(reopened.criteria.map((criterion) => criterion.sortOrder)).toEqual([0, 1, 2]);
    expect(reopened.criteria[0]?.id).toBe(idsByLabel['Presentation quality']);
    expect(reopened.criteria[0]?.options).toEqual(['Weak', 'Acceptable', 'Excellent']);
    expect(reopened.criteria[1]?.id).toBe(idsByLabel.Originality);
    expect(reopened.criteria[1]).toMatchObject({ minScore: 0, maxScore: 10 });
    expect(reopened.criteria[2]?.id).not.toBe(idsByLabel['Comments for the authors']);
    expect(
      await database.prisma.reviewCriterion.count({ where: { formConfigId: formAId } })
    ).toBe(3);

    const singleBlind = await chairA.agent.csrfPut(pathA, {
      mode: 'SINGLE_BLIND',
      criteria: reopened.criteria.map((criterion) => ({
        id: criterion.id,
        label: criterion.label,
        description: criterion.description,
        type: criterion.type,
        ...(criterion.type === 'SCALE'
          ? { minScore: criterion.minScore, maxScore: criterion.maxScore }
          : {}),
        ...(criterion.type === 'CHOICE' ? { options: criterion.options } : {}),
        required: criterion.required,
      })),
    });
    expect(singleBlind.status).toBe(200);
    expect(singleBlind.body.data.reviewForm.mode).toBe('SINGLE_BLIND');

    const confBSave = await chairB.agent.csrfPut(pathB, validForm({ mode: 'DOUBLE_BLIND' }));
    expect(confBSave.status).toBe(200);
    const confBCriterionId = confBSave.body.data.reviewForm.criteria[0].id as string;
    const foreignCriterion = await chairA.agent.csrfPut(pathA, {
      mode: 'SINGLE_BLIND',
      criteria: [
        { id: confBCriterionId, label: 'Foreign criterion', type: 'TEXT', required: true },
      ],
    });
    expect(foreignCriterion.status).toBe(400);
    expect(foreignCriterion.body.error.code).toBe('VALIDATION_ERROR');

    const finalForm = await database.prisma.reviewFormConfig.findUniqueOrThrow({
      where: { conferenceId: conferenceA.id },
      include: { criteria: { orderBy: { sortOrder: 'asc' } } },
    });
    expect(finalForm.mode).toBe('SINGLE_BLIND');
    expect(finalForm.criteria).toHaveLength(3);
    const otherForm = await database.prisma.reviewFormConfig.findUniqueOrThrow({
      where: { conferenceId: conferenceB.id },
      include: { criteria: true },
    });
    expect(otherForm.criteria).toHaveLength(3);
  });
});
