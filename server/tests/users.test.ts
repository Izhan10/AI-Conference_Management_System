import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { issueSession } from '../src/auth/session.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import { CaptureMailer, createAgent, createAuthTestApp, type AuthAgent } from './helpers/auth.js';

let database: TestDatabase;
let app: Express;
let config: ReturnType<typeof createAuthTestApp>['config'];
let mailer: CaptureMailer;

const createSessionAgent = async (user: {
  id: string;
  email: string;
  name: string;
  affiliation?: string;
  country?: string;
}): Promise<AuthAgent> => {
  const session = await issueSession(database.prisma, config, user.id, { ip: '127.0.0.1' });
  return createAgent(app, config, {
    cookies: {
      [config.cookieNames.session]: session.rawToken,
      [config.cookieNames.csrf]: session.csrfToken,
    },
  });
};

const createUser = async (overrides: Record<string, unknown> = {}) =>
  database.prisma.user.create({
    data: {
      name: 'Dr. Maya Registered',
      email: 'maya.registered@lookup.test',
      affiliation: 'Pacific Research Lab',
      country: 'Japan',
      emailVerifiedAt: new Date(),
      ...overrides,
    },
  });

beforeAll(async () => {
  database = await startTestDatabase();
  mailer = new CaptureMailer();
  const setup = createAuthTestApp(database, { mailer });
  app = setup.app;
  config = setup.config;
});

afterAll(async () => {
  await database.close();
});

beforeEach(async () => {
  mailer.messages.length = 0;
  await database.db.exec('TRUNCATE TABLE "Session", "UserSystemRole", "User" CASCADE;');
});

describe('co-author e-mail lookup', () => {
  it('requires an authenticated session', async () => {
    const response = await createAgent(app, config).get(
      '/api/v1/users/co-author-lookup?email=maya.registered@lookup.test'
    );
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('returns only the registered co-author profile fields for an exact e-mail', async () => {
    const user = await createUser();
    const agent = await createSessionAgent(user);

    const response = await agent.get(
      '/api/v1/users/co-author-lookup?email=MAYA.REGISTERED@LOOKUP.TEST'
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      registered: true,
      name: 'Dr. Maya Registered',
      affiliation: 'Pacific Research Lab',
      country: 'Japan',
    });
    expect(Object.keys(response.body.data).sort()).toEqual([
      'affiliation',
      'country',
      'name',
      'registered',
    ]);
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('reports an exact unregistered e-mail without leaking partial matches', async () => {
    const user = await createUser();
    const agent = await createSessionAgent(user);

    const partialResponse = await agent.get(
      '/api/v1/users/co-author-lookup?email=maya.registered%2Bother@lookup.test'
    );
    expect(partialResponse.status).toBe(200);
    expect(partialResponse.body.data).toEqual({
      registered: false,
      name: '',
      affiliation: '',
      country: '',
    });
  });

  it('rejects invalid e-mail input', async () => {
    const user = await createUser();
    const agent = await createSessionAgent(user);

    const response = await agent.get('/api/v1/users/co-author-lookup?email=maya');
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('treats deleted accounts as unregistered', async () => {
    const deleted = await createUser({
      email: 'deleted@lookup.test',
      deletedAt: new Date(),
    });
    const actor = await createUser({ email: 'actor@lookup.test' });
    const agent = await createSessionAgent(actor);

    const response = await agent.get(
      `/api/v1/users/co-author-lookup?email=${encodeURIComponent(deleted.email)}`
    );
    expect(response.status).toBe(200);
    expect(response.body.data.registered).toBe(false);
  });

  it('rate limits repeated lookups per signed-in user', async () => {
    const user = await createUser();
    const agent = await createSessionAgent(user);
    const path = '/api/v1/users/co-author-lookup?email=missing@lookup.test';

    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await agent.get(path);
      expect(response.status).toBe(200);
    }

    const limited = await agent.get(path);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });
});
