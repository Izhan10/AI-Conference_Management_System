import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  AnonymizationStatus,
  ConferenceRole,
  ConferenceStatus,
  FileAccessClass,
  MembershipStatus,
  PaperFileKind,
  PaperStatus,
  PaperVersionKind,
} from '../src/generated/prisma/enums.js';
import { createDatabaseProbe } from '../src/db/prisma.js';
import { createLogger } from '../src/config/logger.js';
import { createApp } from '../src/http/app.js';
import { startTestDatabase, testConfig, type TestDatabase } from './helpers/database.js';

describe('PostgreSQL schema and Prisma integration', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await startTestDatabase();
  });

  afterAll(async () => {
    await database?.close();
  });

  it('applies all committed migrations and passes readiness with the real adapter', async () => {
    const config = testConfig({ DATABASE_URL: database.databaseUrl });
    const app = createApp({
      config,
      logger: createLogger(config),
      checkDatabase: createDatabaseProbe(database.prisma),
    });

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.data.database).toBe('reachable');
  });

  it('enforces unique memberships while supporting multiple roles in one conference', async () => {
    const prisma = database.prisma;
    const requester = await prisma.user.create({
      data: { email: 'requester@example.test', name: 'Requester', emailVerifiedAt: new Date() },
    });
    await prisma.userSystemRole.create({ data: { userId: requester.id, role: 'ADMIN' } });
    const reviewer = await prisma.user.create({
      data: { email: 'reviewer@example.test', name: 'Reviewer', emailVerifiedAt: new Date() },
    });

    const conference = await prisma.conference.create({
      data: {
        name: 'Test Conference',
        acronym: 'TESTCONF',
        contactEmail: 'chairs@example.test',
        year: 2027,
        status: ConferenceStatus.ACTIVE,
        requesterId: requester.id,
        chairId: requester.id,
      },
    });

    const membership = await prisma.conferenceMembership.create({
      data: {
        userId: reviewer.id,
        conferenceId: conference.id,
        status: MembershipStatus.ACTIVE,
        roles: {
          create: [{ role: ConferenceRole.AUTHOR }, { role: ConferenceRole.REVIEWER }],
        },
      },
      include: { roles: true },
    });
    expect(membership.roles.map((entry) => entry.role).sort()).toEqual(['AUTHOR', 'REVIEWER']);

    await expect(
      prisma.conferenceMembership.create({
        data: { userId: reviewer.id, conferenceId: conference.id },
      })
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(
      prisma.conferenceRoleAssignment.create({
        data: { membershipId: membership.id, role: ConferenceRole.REVIEWER },
      })
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('stores original and anonymized files separately and enforces token and version uniqueness', async () => {
    const prisma = database.prisma;
    const author = await prisma.user.create({
      data: { email: 'author@example.test', name: 'Author', emailVerifiedAt: new Date() },
    });
    const conference = await prisma.conference.create({
      data: {
        name: 'File Conference',
        acronym: 'FILECONF',
        contactEmail: 'chairs@example.test',
        year: 2028,
        requesterId: author.id,
        status: ConferenceStatus.ACTIVE,
      },
    });
    const paper = await prisma.paper.create({
      data: {
        reference: 'P-1001',
        conferenceId: conference.id,
        submitterId: author.id,
        title: 'A manuscript',
        abstract: 'Abstract',
        paperType: 'Full Paper',
        status: PaperStatus.SUBMITTED,
      },
    });
    const version = await prisma.paperVersion.create({
      data: {
        paperId: paper.id,
        version: 1,
        kind: PaperVersionKind.SUBMISSION,
        status: PaperStatus.SUBMITTED,
        createdById: author.id,
      },
    });

    const original = await prisma.paperFile.create({
      data: {
        paperId: paper.id,
        versionId: version.id,
        kind: PaperFileKind.ORIGINAL_MANUSCRIPT,
        accessClass: FileAccessClass.AUTHOR_CHAIR_PRIVATE,
        storageKey: 'papers/original-v1.pdf',
        originalFileName: 'manuscript.pdf',
        sizeBytes: 1024,
        sha256: 'a'.repeat(64),
        uploadedById: author.id,
      },
    });

    const anonymized = await prisma.paperFile.create({
      data: {
        paperId: paper.id,
        versionId: version.id,
        kind: PaperFileKind.ANONYMIZED_MANUSCRIPT,
        accessClass: FileAccessClass.REVIEWER_SAFE,
        storageKey: 'papers/anonymized-v1.pdf',
        originalFileName: 'anonymized.pdf',
        sizeBytes: 900,
        sha256: 'b'.repeat(64),
        uploadedById: author.id,
        sourceFileId: original.id,
        anonymizationStatus: AnonymizationStatus.COMPLETED,
        authorBlockFound: true,
      },
    });

    expect(anonymized.sourceFileId).toBe(original.id);
    expect(anonymized.accessClass).not.toBe(original.accessClass);

    await expect(
      prisma.paperFile.create({
        data: {
          paperId: paper.id,
          versionId: version.id,
          kind: PaperFileKind.ANONYMIZED_MANUSCRIPT,
          accessClass: FileAccessClass.REVIEWER_SAFE,
          storageKey: 'papers/anonymized-duplicate.pdf',
          originalFileName: 'duplicate.pdf',
          sizeBytes: 800,
          sha256: 'c'.repeat(64),
          uploadedById: author.id,
          sourceFileId: original.id,
        },
      })
    ).rejects.toMatchObject({ code: 'P2002' });

    await expect(
      prisma.paperVersion.create({
        data: {
          paperId: paper.id,
          version: 1,
          kind: PaperVersionKind.UPDATE,
          status: PaperStatus.SUBMITTED,
          createdById: author.id,
        },
      })
    ).rejects.toMatchObject({ code: 'P2002' });

    const codeHash = 'd'.repeat(64);
    await prisma.emailVerificationToken.create({
      data: {
        userId: author.id,
        email: author.email,
        codeHash,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await expect(
      prisma.emailVerificationToken.create({
        data: {
          userId: author.id,
          email: author.email,
          codeHash: 'e'.repeat(64),
          expiresAt: new Date(Date.now() + 60_000),
        },
      })
    ).rejects.toMatchObject({ code: 'P2002' });

    await prisma.paper.delete({ where: { id: paper.id } });
    expect(await prisma.paperFile.count({ where: { paperId: paper.id } })).toBe(0);
    expect(await prisma.paperVersion.count({ where: { paperId: paper.id } })).toBe(0);
  });

  it('returns a sanitized 503 when the real database probe cannot connect', async () => {
    const probe = createDatabaseProbe({
      $queryRaw: vi.fn(async () => {
        throw new Error('database password=must-not-leak');
      }) as never,
    });
    const config = testConfig();
    const app = createApp({
      config,
      logger: createLogger(config),
      checkDatabase: probe,
    });

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
    expect(JSON.stringify(response.body)).not.toContain('must-not-leak');
  });
});
