import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { SystemRole } from '../src/generated/prisma/enums.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import { CaptureMailer, createAuthTestApp, registerAndVerify } from './helpers/auth.js';

const PASSWORD = 'Correct-Horse-Battery-9';

const cookiePair = (response: request.Response, name: string): string => {
  const header = response.headers['set-cookie'];
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const entry = cookies.find((cookie) => cookie.startsWith(`${name}=`) && !cookie.startsWith(`${name}=;`));
  if (!entry) throw new Error(`Missing ${name} cookie`);
  return entry.split(';')[0] as string;
};

describe('development user switcher', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await startTestDatabase();
  });

  afterAll(async () => {
    await database.close();
  });

  it('does not register the endpoints when the flag is off', async () => {
    const mailer = new CaptureMailer();
    const { app } = createAuthTestApp(database, { mailer });
    await registerAndVerify(app, mailer, {
      name: 'No Switcher',
      email: 'no.switcher@example.test',
      password: PASSWORD,
    });
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'no.switcher@example.test', password: PASSWORD });
    expect(login.status).toBe(200);
    const session = cookiePair(login, 'aicms_session');

    // Signed in: an unknown route is a 404 rather than the generic 401 guard.
    const list = await request(app).get('/api/v1/dev/users').set('Cookie', session);
    expect(list.status).toBe(404);
    expect(list.body.error.code).toBe('ROUTE_NOT_FOUND');

    const switchUser = await request(app)
      .post('/api/v1/dev/switch-user')
      .set('Cookie', session)
      .send({ userId: '00000000-0000-4000-8000-000000000000' });
    expect(switchUser.status).toBe(404);
  });

  it('does not register the endpoints in production even when enabled', async () => {
    const { app } = createAuthTestApp(database, {
      env: {
        ENABLE_DEV_SWITCHER: 'true',
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://app.example.test',
        AUTH_SECRET: 's'.repeat(48),
        TWO_FACTOR_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
        MAIL_TRANSPORT: 'smtp',
        SMTP_URL: 'smtps://mailer:smtp-secret@smtp.example.test:465',
      },
    });

    const list = await request(app).get('/api/v1/dev/users');
    expect(list.status).toBe(401); // generic auth guard: the route is not registered
    expect(list.body.data).toBeUndefined();

    const switchUser = await request(app)
      .post('/api/v1/dev/switch-user')
      .send({ userId: '00000000-0000-4000-8000-000000000000' });
    expect(switchUser.status).toBe(401);
  });

  it('switches sessions with audit logging and keeps the target permissions', async () => {
    const mailer = new CaptureMailer();
    const { app } = createAuthTestApp(database, {
      env: { ENABLE_DEV_SWITCHER: 'true' },
      mailer,
    });

    await registerAndVerify(app, mailer, {
      name: 'Switch Author',
      email: 'switch.author@example.test',
      password: PASSWORD,
    });
    await registerAndVerify(app, mailer, {
      name: 'Switch Admin',
      email: 'switch.admin@example.test',
      password: PASSWORD,
    });

    const author = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'switch.author@example.test' },
    });
    const admin = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'switch.admin@example.test' },
    });
    await database.prisma.userSystemRole.create({ data: { userId: admin.id, role: SystemRole.ADMIN } });

    const users = await request(app).get('/api/v1/dev/users');
    expect(users.status).toBe(200);
    expect(users.body.data.users).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: author.id, email: 'switch.author@example.test' }),
        expect.objectContaining({
          id: admin.id,
          email: 'switch.admin@example.test',
          systemRoles: ['ADMIN'],
        }),
      ])
    );

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: author.email, password: PASSWORD });
    expect(login.status).toBe(200);
    const oldSession = cookiePair(login, 'aicms_session');

    const switched = await request(app)
      .post('/api/v1/dev/switch-user')
      .set('Cookie', oldSession)
      .send({ userId: admin.id });
    expect(switched.status).toBe(200);
    expect(switched.body.data.user.email).toBe('switch.admin@example.test');
    const newSession = cookiePair(switched, 'aicms_session');
    const newCsrf = cookiePair(switched, 'aicms_csrf');
    expect(newSession).not.toBe(oldSession);

    // The previous session is revoked.
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', oldSession)).status).toBe(401);

    // The new session is a normal server session for the target user only.
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', newSession);
    expect(me.status).toBe(200);
    expect(me.body.data.user).toMatchObject({ id: admin.id, email: 'switch.admin@example.test' });

    const audit = await database.prisma.auditLog.findFirstOrThrow({
      where: { action: 'DEV_USER_SWITCHED', actorId: admin.id },
    });
    expect(audit.actorEmail).toBe('switch.admin@example.test');

    // Switch to the plain author: admin-only action is refused.
    const asAuthor = await request(app)
      .post('/api/v1/dev/switch-user')
      .set('Cookie', newSession)
      .send({ userId: author.id });
    expect(asAuthor.status).toBe(200);
    const authorSession = cookiePair(asAuthor, 'aicms_session');
    const authorCsrf = cookiePair(asAuthor, 'aicms_csrf');

    const forbidden = await request(app)
      .post('/api/v1/conferences/00000000-0000-4000-8000-000000000000/approve')
      .set('Cookie', `${authorSession}; ${authorCsrf}`)
      .set('X-CSRF-Token', authorCsrf.split('=')[1] as string);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('works while logged out', async () => {
    const mailer = new CaptureMailer();
    const { app } = createAuthTestApp(database, {
      env: { ENABLE_DEV_SWITCHER: 'true' },
      mailer,
    });
    await registerAndVerify(app, mailer, {
      name: 'Switch Logged Out',
      email: 'switch.loggedout@example.test',
      password: PASSWORD,
    });
    const target = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'switch.loggedout@example.test' },
    });

    const switched = await request(app)
      .post('/api/v1/dev/switch-user')
      .send({ userId: target.id });
    expect(switched.status).toBe(200);
    const session = cookiePair(switched, 'aicms_session');

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', session);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('switch.loggedout@example.test');
  });
});
