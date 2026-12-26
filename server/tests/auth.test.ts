import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pino from 'pino';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/http/app.js';
import { createLogger } from '../src/config/logger.js';
import type { AppConfig } from '../src/config/env.js';
import {
  decryptTwoFactorSecret,
  sha256Hex,
} from '../src/auth/crypto.js';
import { hashEmailOtp } from '../src/auth/emailOtp.js';
import { currentTotpStep, generateTotpCode } from '../src/auth/totp.js';
import { startTestDatabase, testConfig, type TestDatabase } from './helpers/database.js';
import {
  CaptureMailer,
  cookieHeader,
  createAgent,
  createAuthTestApp,
  extractOtpFromMessage,
  extractTokenFromMessage,
  registerAndVerify,
  updateCookieJar,
  type AgentState,
  type AuthAgent,
} from './helpers/auth.js';

let database: TestDatabase;

const PASSWORD = 'Correct-Horse-Battery-9';
const NEW_PASSWORD = 'New-Correct-Horse-42';

const registration = (overrides: Record<string, unknown> = {}) => ({
  name: 'Ayesha Khan',
  email: 'ayesha@example.test',
  password: PASSWORD,
  affiliation: 'NUST',
  country: 'Pakistan',
  interests: ['NLP', 'HCI'],
  ...overrides,
});

const setCookies = (response: request.Response): string[] => {
  const header = response.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
};

const setCookieText = (response: request.Response): string => setCookies(response).join(';');

const cookieString = (response: request.Response, name: string): string | undefined =>
  setCookies(response).find(
    (entry) =>
      entry.startsWith(`${name}=`) &&
      !entry.startsWith(`${name}=;`) &&
      !/Expires=Thu, 01 Jan 1970/i.test(entry)
  );

const cookieValue = (response: request.Response, name: string): string | undefined => {
  const entry = cookieString(response, name);
  if (!entry) return undefined;
  const pair = entry.split(';')[0] ?? '';
  return pair.slice(name.length + 1);
};

const stateFrom = (response: request.Response): AgentState => {
  const state: AgentState = { cookies: {} };
  updateCookieJar(state, setCookies(response));
  return state;
};

const loginUser = async (
  app: Express,
  email: string,
  password = PASSWORD,
  userAgent?: string
) => {
  const base = request(app).post('/api/v1/auth/login');
  const response = await (userAgent ? base.set('User-Agent', userAgent) : base).send({
    email,
    password,
  });
  if (response.status !== 200) {
    throw new Error(`Login failed (${response.status}): ${JSON.stringify(response.body)}`);
  }
  return response;
};

const expectValidationError = (response: request.Response, field: string) => {
  expect(response.status).toBe(422);
  expect(response.body.error.code).toBe('VALIDATION_ERROR');
  expect(response.body.error.fieldErrors[field]).toBeDefined();
};

const wrongSixDigitCode = (validCode: string): string =>
  validCode === '000000' ? '000001' : '000000';

const setupTwoFactor = async (
  app: Express,
  agent: AuthAgent
): Promise<{ secret: string; recoveryCodes: string[]; enableCode: string }> => {
  const setup = await agent.csrfPost('/api/v1/auth/2fa/setup');
  expect(setup.status).toBe(200);
  const secret = setup.body.data.secret as string;
  const enableCode = generateTotpCode(secret);
  const enable = await agent.csrfPost('/api/v1/auth/2fa/enable', { code: enableCode });
  expect(enable.status).toBe(200);
  return { secret, recoveryCodes: enable.body.data.recoveryCodes, enableCode };
};

describe('authentication API', () => {
  beforeAll(async () => {
    database = await startTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.prisma.auditLog.deleteMany();
    await database.prisma.emailDelivery.deleteMany();
    await database.prisma.user.deleteMany();
  });

  it('registers unverified accounts with a hashed six-digit OTP and e-mails the code', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    const response = await request(app)
      .post('/api/v1/auth/register')
      .set('User-Agent', 'AuthTest/1.0')
      .send(registration({ email: '  Ayesha@Example.TEST ' }));

    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data.verificationRequired).toBe(true);
    expect(response.body.data.verificationExpiresInSeconds).toBe(600);
    expect(response.body.data.resendAvailableInSeconds).toBe(60);
    expect(response.body.data.user).toMatchObject({
      email: 'ayesha@example.test',
      name: 'Ayesha Khan',
      affiliation: 'NUST',
      country: 'Pakistan',
      interests: ['NLP', 'HCI'],
      emailVerified: false,
      twoFactorEnabled: false,
      systemRoles: [],
    });
    const bodyText = JSON.stringify(response.body);
    expect(bodyText).not.toContain('password');
    expect(bodyText).not.toContain('argon2');

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    expect(user.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(user.emailVerifiedAt).toBeNull();
    expect(await database.prisma.userSystemRole.count({ where: { userId: user.id } })).toBe(0);
    expect(await database.prisma.conferenceMembership.count({ where: { userId: user.id } })).toBe(0);

    const message = mailer.lastTo('ayesha@example.test');
    expect(message).toBeDefined();
    expect(message?.subject).toBe('Your AICMS verification code');
    expect(message?.text).not.toMatch(/verify-email\?token=/);
    const code = extractOtpFromMessage(message?.text ?? '');
    expect(code).toMatch(/^\d{6}$/);
    expect(bodyText).not.toContain(code);

    const storedToken = await database.prisma.emailVerificationToken.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(storedToken.codeHash).toBe(hashEmailOtp(config.authSecret, user.id, code));
    expect(storedToken.codeHash).not.toBe(code);
    expect(storedToken.codeHash).not.toBe(sha256Hex(code));
    expect(storedToken.email).toBe('ayesha@example.test');
    expect(storedToken.attempts).toBe(0);
    expect(storedToken.consumedAt).toBeNull();
    expect(storedToken.expiresAt.getTime() - storedToken.sentAt.getTime()).toBeGreaterThanOrEqual(
      9 * 60 * 1000
    );
    expect(storedToken.expiresAt.getTime() - storedToken.sentAt.getTime()).toBeLessThanOrEqual(
      11 * 60 * 1000
    );

    const delivery = await database.prisma.emailDelivery.findFirstOrThrow({
      where: { userId: user.id },
    });
    expect(delivery).toMatchObject({
      toEmail: 'ayesha@example.test',
      type: 'VERIFICATION',
      templateKey: 'auth.verify_email',
      status: 'SENT',
      providerMessageId: 'capture:1',
    });
    expect(JSON.stringify(delivery)).not.toContain(code);
    expect(delivery.sentAt).toBeInstanceOf(Date);

    const audit = await database.prisma.auditLog.findFirstOrThrow({
      where: { action: 'REGISTER', actorId: user.id },
    });
    expect(audit.actorEmail).toBe('ayesha@example.test');
    expect(audit.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(audit.ipHash).not.toContain('127.0.0.1');
    expect(audit.userAgent).toBe('AuthTest/1.0');
    expect(JSON.stringify(audit)).not.toContain(code);

    const duplicate = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ email: 'AYESHA@example.test', name: 'Someone Else' }));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('EMAIL_IN_USE');
    expect(mailer.messages.filter((entry) => entry.to === 'ayesha@example.test')).toHaveLength(1);
  });

  it('delivers verification codes to Gmail, Outlook, and Hotmail addresses', async () => {
    const { app, mailer } = createAuthTestApp(database);
    const addresses = ['gmail.user@gmail.com', 'outlook.user@outlook.com', 'hotmail.user@hotmail.com'];

    for (const [index, email] of addresses.entries()) {
      const response = await request(app)
        .post('/api/v1/auth/register')
        .send(registration({ email, name: `Researcher ${index + 1}` }));
      expect(response.status).toBe(201);
      expect(response.body.data.verificationRequired).toBe(true);
      const message = mailer.lastTo(email);
      expect(message?.subject).toBe('Your AICMS verification code');
      const code = extractOtpFromMessage(message?.text ?? '');
      expect(code).toMatch(/^\d{6}$/);
      expect(JSON.stringify(response.body)).not.toContain(code);
    }
  });

  it('keeps new accounts unverified and signed out even when REQUIRE_EMAIL_VERIFICATION is false', async () => {
    const { app, mailer } = createAuthTestApp(database, {
      env: { REQUIRE_EMAIL_VERIFICATION: 'false' },
    });
    const response = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ email: '  Ayesha@Example.TEST ' }));

    expect(response.status).toBe(201);
    expect(response.body.data.verificationRequired).toBe(true);
    expect(response.body.data.user).toMatchObject({
      email: 'ayesha@example.test',
      name: 'Ayesha Khan',
      emailVerified: false,
    });
    expect(cookieString(response, 'aicms_session')).toBeUndefined();
    expect(cookieString(response, 'aicms_csrf')).toBeUndefined();
    expect(mailer.messages).toHaveLength(1);
    expect(mailer.messages[0]?.text).not.toMatch(/verify-email\?token=/);
    expect(extractOtpFromMessage(mailer.messages[0]?.text ?? '')).toMatch(/^\d{6}$/);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    expect(user.emailVerifiedAt).toBeNull();
    expect(
      await database.prisma.emailVerificationToken.count({
        where: { userId: user.id, consumedAt: null },
      })
    ).toBe(1);
  });

  it('refuses unverified login even when REQUIRE_EMAIL_VERIFICATION is false', async () => {
    const verifiedMode = createAuthTestApp(database);
    const registrationResponse = await request(verifiedMode.app)
      .post('/api/v1/auth/register')
      .send(registration());
    expect(registrationResponse.body.data.verificationRequired).toBe(true);

    const disabledMailer = new CaptureMailer();
    const disabledMode = createAuthTestApp(database, {
      env: { REQUIRE_EMAIL_VERIFICATION: 'false' },
      mailer: disabledMailer,
    });
    const login = await request(disabledMode.app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: PASSWORD });

    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(login.body.error.message).toMatch(/Verify your e-mail address before signing in/);
    expect(cookieString(login, 'aicms_session')).toBeUndefined();
    expect(disabledMailer.messages).toHaveLength(0);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    expect(user.emailVerifiedAt).toBeNull();
    const verificationTokens = await database.prisma.emailVerificationToken.findMany({
      where: { userId: user.id },
    });
    expect(verificationTokens.length).toBeGreaterThan(0);
    expect(verificationTokens.every((token) => token.consumedAt === null)).toBe(true);
  });

  it('validates registration and login inputs', async () => {
    const { app } = createAuthTestApp(database);

    const weakPassword = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ password: 'short' }));
    expectValidationError(weakPassword, 'password');

    const badEmail = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ email: 'not-an-email' }));
    expectValidationError(badEmail, 'email');

    const missingName = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ name: 'A' }));
    expectValidationError(missingName, 'name');

    const badInterests = await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ interests: Array.from({ length: 21 }, (_, index) => `topic-${index}`) }));
    expectValidationError(badInterests, 'interests');

    const badLogin = await request(app).post('/api/v1/auth/login').send({ email: 'nope' });
    expect(badLogin.status).toBe(422);
    expect(badLogin.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('verifies with a single-use OTP and enforces resend cooldown, expiry, and replay protection', async () => {
    const { app, mailer } = createAuthTestApp(database);
    await request(app).post('/api/v1/auth/register').send(registration());

    const blocked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: PASSWORD });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect(cookieString(blocked, 'aicms_session')).toBeUndefined();

    const firstCode = extractOtpFromMessage(mailer.lastTo('ayesha@example.test')?.text ?? '');
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });

    const immediateResend = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'AYESHA@Example.Test' });
    expect(immediateResend.status).toBe(202);
    const resendMessage = immediateResend.body.data.message;
    expect(resendMessage).toMatch(/If that account exists/);
    expect(immediateResend.body.data.retryAfterSeconds).toBe(60);
    expect(mailer.messages).toHaveLength(1);

    const unknownResend = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'nobody@example.test' });
    expect(unknownResend.status).toBe(202);
    expect(unknownResend.body.data.message).toBe(resendMessage);
    expect(unknownResend.body.data.retryAfterSeconds).toBe(60);
    expect(mailer.messages).toHaveLength(1);

    await database.prisma.emailVerificationToken.update({
      where: { userId: user.id },
      data: { sentAt: new Date(Date.now() - 61_000) },
    });
    const resend = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'ayesha@example.test' });
    expect(resend.status).toBe(202);
    expect(mailer.messages).toHaveLength(2);
    const secondCode = extractOtpFromMessage(mailer.lastTo('ayesha@example.test')?.text ?? '');
    expect(secondCode).not.toBe(firstCode);

    const oldCode = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'ayesha@example.test', code: firstCode });
    expect(oldCode.status).toBe(400);
    expect(oldCode.body.error.code).toBe('INVALID_EMAIL_CODE');

    const wrongCode = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'ayesha@example.test', code: wrongSixDigitCode(secondCode) });
    expect(wrongCode.status).toBe(400);
    expect(wrongCode.body.error.code).toBe('INVALID_EMAIL_CODE');

    const verified = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'AYESHA@example.test', code: secondCode });
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({
      verified: true,
      user: { email: 'ayesha@example.test', emailVerified: true },
    });

    const replay = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'ayesha@example.test', code: secondCode });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('INVALID_EMAIL_CODE');

    const resendVerified = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'ayesha@example.test' });
    expect(resendVerified.status).toBe(202);
    expect(mailer.messages).toHaveLength(2);

    // An expired code is rejected even when it is otherwise correct.
    await request(app)
      .post('/api/v1/auth/register')
      .send(registration({ email: 'expired@example.test', name: 'Expired User' }));
    const expiredUser = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'expired@example.test' },
    });
    const expiredCode = extractOtpFromMessage(
      mailer.lastTo('expired@example.test')?.text ?? ''
    );
    await database.prisma.emailVerificationToken.update({
      where: { userId: expiredUser.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expired = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'expired@example.test', code: expiredCode });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('INVALID_EMAIL_CODE');
    expect(
      (await database.prisma.user.findUniqueOrThrow({ where: { id: expiredUser.id } }))
        .emailVerifiedAt
    ).toBeNull();
  });

  it('limits incorrect OTP attempts and requires a fresh code after lockout', async () => {
    const { app, mailer } = createAuthTestApp(database);
    await request(app).post('/api/v1/auth/register').send(registration());
    const code = extractOtpFromMessage(mailer.lastTo('ayesha@example.test')?.text ?? '');
    const wrong = wrongSixDigitCode(code);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await request(app)
        .post('/api/v1/auth/email/verify')
        .send({ email: 'ayesha@example.test', code: wrong });
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_EMAIL_CODE');
    }

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    const token = await database.prisma.emailVerificationToken.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(token.attempts).toBe(5);
    expect(token.consumedAt).toBeNull();

    const correctAfterLockout = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'ayesha@example.test', code });
    expect(correctAfterLockout.status).toBe(400);
    expect(correctAfterLockout.body.error.code).toBe('INVALID_EMAIL_CODE');
    const stillUnverified = await database.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stillUnverified.emailVerifiedAt).toBeNull();

    await database.prisma.emailVerificationToken.update({
      where: { userId: user.id },
      data: { sentAt: new Date(Date.now() - 61_000) },
    });
    const resend = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'ayesha@example.test' });
    expect(resend.status).toBe(202);
    const freshCode = extractOtpFromMessage(mailer.lastTo('ayesha@example.test')?.text ?? '');
    const fresh = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'ayesha@example.test', code: freshCode });
    expect(fresh.status).toBe(200);
    expect(fresh.body.data.user.emailVerified).toBe(true);
  });

  it('issues hashed server-side sessions, rejects bad credentials uniformly, and enforces CSRF on profile updates', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });

    const unknown = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.test', password: PASSWORD });
    const wrongPassword = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: 'Wrong-Password-123' });
    expect(unknown.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(unknown.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPassword.body.error.code).toBe(unknown.body.error.code);
    expect(wrongPassword.body.error.message).toBe(unknown.body.error.message);
    expect(cookieString(unknown, 'aicms_session')).toBeUndefined();
    expect(
      await database.prisma.auditLog.count({ where: { action: 'LOGIN_FAILED' } })
    ).toBe(2);

    const login = await loginUser(app, '  AYESHA@example.test ', PASSWORD);
    expect(login.body.data.requiresTwoFactor).toBe(false);
    expect(login.body.data.user).toMatchObject({ email: 'ayesha@example.test', emailVerified: true });
    expect(JSON.stringify(login.body)).not.toContain('passwordHash');

    const sessionHeader = cookieString(login, 'aicms_session');
    const csrfHeader = cookieString(login, 'aicms_csrf');
    expect(sessionHeader).toBeDefined();
    expect(sessionHeader).toContain('HttpOnly');
    expect(sessionHeader).toContain('SameSite=Lax');
    expect(sessionHeader).toContain('Path=/');
    expect(sessionHeader).not.toContain('Secure');
    expect(csrfHeader).toBeDefined();
    expect(csrfHeader).not.toContain('HttpOnly');

    const rawSessionToken = cookieValue(login, 'aicms_session') ?? '';
    const csrfToken = cookieValue(login, 'aicms_csrf') ?? '';
    expect(rawSessionToken.length).toBeGreaterThanOrEqual(40);
    expect(csrfToken.length).toBeGreaterThanOrEqual(40);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    const sessionRow = await database.prisma.session.findFirstOrThrow({
      where: { userId: user.id },
    });
    expect(sessionRow.tokenHash).toBe(sha256Hex(rawSessionToken));
    expect(JSON.stringify(sessionRow)).not.toContain(rawSessionToken);
    const ttlMs = sessionRow.expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(13.9 * 24 * 60 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(14 * 24 * 60 * 60 * 1000);
    expect(sessionRow.ipHash).toMatch(/^[0-9a-f]{64}$/);

    const agent = createAgent(app, config, stateFrom(login));
    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('ayesha@example.test');
    expect(me.headers['cache-control']).toBe('no-store');

    const anonymous = await request(app).get('/api/v1/auth/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe('AUTH_REQUIRED');

    const forged = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', 'aicms_session=not-a-real-session-token');
    expect(forged.status).toBe(401);
    expect(setCookieText(forged)).toMatch(/Expires=Thu, 01 Jan 1970/i);

    const noCsrf = await agent.patch('/api/v1/auth/me', { name: 'Changed Name' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const wrongCsrf = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', cookieHeader(agent.state))
      .set('X-CSRF-Token', 'wrong-token')
      .send({ name: 'Changed Name' });
    expect(wrongCsrf.status).toBe(403);
    expect(wrongCsrf.body.error.code).toBe('CSRF_INVALID');

    const secondLogin = await loginUser(app, 'ayesha@example.test', PASSWORD);
    const secondCsrfToken = cookieValue(secondLogin, 'aicms_csrf') ?? '';
    const crossSessionCsrf = await request(app)
      .patch('/api/v1/auth/me')
      .set('Cookie', cookieHeader(agent.state))
      .set('X-CSRF-Token', secondCsrfToken)
      .send({ name: 'Changed Name' });
    expect(crossSessionCsrf.status).toBe(403);

    const updated = await agent.csrfPatch('/api/v1/auth/me', {
      name: 'Dr Ayesha Khan',
      affiliation: 'LUMS',
      orcid: '0000-0002-1825-0097',
      bio: 'Researcher in NLP.',
      interests: ['NLP', 'Reproducibility'],
      coiInstitutions: ['Example Labs'],
      email: 'attacker@example.test',
      systemRoles: ['ADMIN'],
      twoFactorEnabled: true,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.user).toMatchObject({
      name: 'Dr Ayesha Khan',
      affiliation: 'LUMS',
      orcid: '0000-0002-1825-0097',
      bio: 'Researcher in NLP.',
      interests: ['NLP', 'Reproducibility'],
      coiInstitutions: ['Example Labs'],
      email: 'ayesha@example.test',
      systemRoles: [],
      twoFactorEnabled: false,
    });
    const persistedProfile = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    expect(persistedProfile.interests).toEqual(['NLP', 'Reproducibility']);
    expect(persistedProfile.coiInstitutions).toEqual(['Example Labs']);
    expect(updated.body.data.user).not.toHaveProperty('passwordHash');

    const invalidOrcid = await agent.csrfPatch('/api/v1/auth/me', { orcid: '1234-5678' });
    expect(invalidOrcid.status).toBe(422);
    expect(invalidOrcid.body.error.code).toBe('VALIDATION_ERROR');

    expect(
      await database.prisma.auditLog.count({ where: { action: 'PROFILE_UPDATED' } })
    ).toBe(1);
  });

  it('expires sessions and revokes them on logout with CSRF protection', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });

    const login = await loginUser(app, 'ayesha@example.test', PASSWORD);
    const oldCookieHeader = cookieHeader(stateFrom(login));
    const agent = createAgent(app, config, stateFrom(login));

    const noCsrfLogout = await agent.post('/api/v1/auth/logout');
    expect(noCsrfLogout.status).toBe(403);
    expect(noCsrfLogout.body.error.code).toBe('CSRF_INVALID');
    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);

    const logout = await agent.csrfPost('/api/v1/auth/logout');
    expect(logout.status).toBe(200);
    expect(logout.body.data).toEqual({ loggedOut: true });
    expect(setCookies(logout).every((entry) => /Expires=Thu, 01 Jan 1970/i.test(entry))).toBe(true);

    const replay = await request(app).get('/api/v1/auth/me').set('Cookie', oldCookieHeader);
    expect(replay.status).toBe(401);
    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

    // Logging out without a session is idempotent.
    const anonymousLogout = await request(app).post('/api/v1/auth/logout');
    expect(anonymousLogout.status).toBe(200);

    const secondLogin = await loginUser(app, 'ayesha@example.test', PASSWORD);
    const secondAgent = createAgent(app, config, stateFrom(secondLogin));
    expect((await secondAgent.get('/api/v1/auth/me')).status).toBe(200);
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    await database.prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const expired = await secondAgent.get('/api/v1/auth/me');
    expect(expired.status).toBe(401);
    expect(setCookieText(expired)).toMatch(/Expires=Thu, 01 Jan 1970/i);
  });

  it('resets passwords through hashed single-use tokens, revokes sessions, and resists account enumeration', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    const login = await loginUser(app, 'ayesha@example.test', PASSWORD);
    const agent = createAgent(app, config, stateFrom(login));

    const unknown = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'nobody@example.test' });
    expect(unknown.status).toBe(202);
    const genericMessage = unknown.body.data.message;
    expect(genericMessage).toMatch(/If an account exists/);
    expect(mailer.messages).toHaveLength(1);

    const forgot = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: '  AYESHA@Example.Test ' });
    expect(forgot.status).toBe(202);
    expect(forgot.body.data.message).toBe(genericMessage);
    expect(mailer.messages).toHaveLength(2);

    const message = mailer.lastTo('ayesha@example.test');
    expect(message?.subject).toContain('Reset your AICMS password');
    const resetToken = extractTokenFromMessage(message?.text ?? '', 'reset-password');
    const storedToken = await database.prisma.passwordResetToken.findFirstOrThrow({
      where: { usedAt: null },
    });
    expect(storedToken.tokenHash).toBe(sha256Hex(resetToken));
    expect(storedToken.tokenHash).not.toBe(resetToken);
    expect(storedToken.requestedIp).toMatch(/^[0-9a-f]{64}$/);

    // Requesting another reset invalidates earlier reset links.
    const secondForgot = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'ayesha@example.test' });
    expect(secondForgot.status).toBe(202);
    const replacementToken = extractTokenFromMessage(
      mailer.lastTo('ayesha@example.test')?.text ?? '',
      'reset-password'
    );
    const superseded = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: resetToken, newPassword: NEW_PASSWORD });
    expect(superseded.status).toBe(400);
    expect(superseded.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    const weak = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: replacementToken, newPassword: 'short' });
    expectValidationError(weak, 'newPassword');

    const reset = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: replacementToken, newPassword: NEW_PASSWORD });
    expect(reset.status).toBe(200);
    expect(reset.body.data).toEqual({ reset: true });

    const replay = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: replacementToken, newPassword: 'Another-Password-99' });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

    const oldPassword = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: PASSWORD });
    expect(oldPassword.status).toBe(401);
    const newPassword = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: NEW_PASSWORD });
    expect(newPassword.status).toBe(200);

    // An expired reset token is rejected.
    const thirdForgot = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'ayesha@example.test' });
    expect(thirdForgot.status).toBe(202);
    const expiredToken = extractTokenFromMessage(
      mailer.lastTo('ayesha@example.test')?.text ?? '',
      'reset-password'
    );
    await database.prisma.passwordResetToken.updateMany({
      where: { usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const expired = await request(app)
      .post('/api/v1/auth/password/reset')
      .send({ token: expiredToken, newPassword: 'Yet-Another-Password-7' });
    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    expect(
      await database.prisma.auditLog.count({ where: { action: 'PASSWORD_RESET_COMPLETED' } })
    ).toBe(1);
  });

  it('changes passwords for signed-in users and revokes other sessions', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    const agent = createAgent(app, config, stateFrom(await loginUser(app, 'ayesha@example.test')));
    const otherAgent = createAgent(
      app,
      config,
      stateFrom(await loginUser(app, 'ayesha@example.test'))
    );

    const wrongCurrent = await agent.csrfPost('/api/v1/auth/password/change', {
      currentPassword: 'Wrong-Current-Password',
      newPassword: NEW_PASSWORD,
    });
    expect(wrongCurrent.status).toBe(403);
    expect(wrongCurrent.body.error.code).toBe('INCORRECT_PASSWORD');

    const changed = await agent.csrfPost('/api/v1/auth/password/change', {
      currentPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });
    expect(changed.status).toBe(200);
    expect(changed.body.data).toEqual({ changed: true });

    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await otherAgent.get('/api/v1/auth/me')).status).toBe(401);

    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'ayesha@example.test', password: PASSWORD })
      ).status
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: 'ayesha@example.test', password: NEW_PASSWORD })
      ).status
    ).toBe(200);
    expect(
      await database.prisma.auditLog.count({ where: { action: 'PASSWORD_CHANGED' } })
    ).toBe(1);
  });

  it('enrolls TOTP two-factor authentication with encrypted secrets and hashed recovery codes', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    const agent = createAgent(app, config, stateFrom(await loginUser(app, 'ayesha@example.test')));
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });

    const setupWithoutCsrf = await agent.post('/api/v1/auth/2fa/setup');
    expect(setupWithoutCsrf.status).toBe(403);
    expect(setupWithoutCsrf.body.error.code).toBe('CSRF_INVALID');

    const enableBeforeSetup = await agent.csrfPost('/api/v1/auth/2fa/enable', {
      code: '123456',
    });
    expect(enableBeforeSetup.status).toBe(409);
    expect(enableBeforeSetup.body.error.code).toBe('TWO_FACTOR_SETUP_REQUIRED');

    const setup = await agent.csrfPost('/api/v1/auth/2fa/setup');
    expect(setup.status).toBe(200);
    const secret = setup.body.data.secret as string;
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.body.data.otpauthUri).toContain(`secret=${secret}`);
    expect(setup.body.data.otpauthUri).toContain('issuer=AICMS');

    const credential = await database.prisma.twoFactorCredential.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(credential.secretEncrypted).not.toContain(secret);
    expect(credential.confirmedAt).toBeNull();
    expect(decryptTwoFactorSecret(config.twoFactorEncryptionKey, credential.secretEncrypted)).toBe(
      secret
    );

    const stepBefore = currentTotpStep();
    const validCode = generateTotpCode(secret);
    const invalidEnable = await agent.csrfPost('/api/v1/auth/2fa/enable', {
      code: wrongSixDigitCode(validCode),
    });
    expect(invalidEnable.status).toBe(401);
    expect(invalidEnable.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');

    const enable = await agent.csrfPost('/api/v1/auth/2fa/enable', { code: validCode });
    expect(enable.status).toBe(200);
    expect(enable.body.data.enabled).toBe(true);
    const recoveryCodes = enable.body.data.recoveryCodes as string[];
    expect(recoveryCodes).toHaveLength(10);
    expect(new Set(recoveryCodes).size).toBe(10);
    for (const code of recoveryCodes) {
      expect(code).toMatch(/^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/);
    }

    const enabledUser = await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(enabledUser.twoFactorEnabled).toBe(true);
    const confirmed = await database.prisma.twoFactorCredential.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(confirmed.confirmedAt).toBeInstanceOf(Date);
    const stepAfter = currentTotpStep();
    expect(Number(confirmed.lastUsedStep)).toBeGreaterThanOrEqual(stepBefore);
    expect(Number(confirmed.lastUsedStep)).toBeLessThanOrEqual(stepAfter);

    const storedCodes = await database.prisma.twoFactorRecoveryCode.findMany({
      where: { userId: user.id },
    });
    expect(storedCodes).toHaveLength(10);
    expect(storedCodes.every((entry) => entry.codeHash.length === 64)).toBe(true);
    const storedText = JSON.stringify(storedCodes);
    for (const code of recoveryCodes) {
      expect(storedText).not.toContain(code);
      expect(storedText).not.toContain(code.replace(/-/g, ''));
    }

    const secondSetup = await agent.csrfPost('/api/v1/auth/2fa/setup');
    expect(secondSetup.status).toBe(409);
    expect(secondSetup.body.error.code).toBe('TWO_FACTOR_ALREADY_ENABLED');

    const logout = await agent.csrfPost('/api/v1/auth/logout');
    expect(logout.status).toBe(200);

    // Password login now yields only a short-lived 2FA challenge, never a session.
    const challengeLogin = await loginUser(app, 'ayesha@example.test');
    expect(challengeLogin.body.data).toMatchObject({ requiresTwoFactor: true });
    expect(challengeLogin.body.data.user).toBeUndefined();
    expect(cookieString(challengeLogin, 'aicms_session')).toBeUndefined();
    const challengeCookie = cookieString(challengeLogin, 'aicms_2fa');
    expect(challengeCookie).toContain('HttpOnly');
    const challengeState = stateFrom(challengeLogin);
    const challengeAgent = createAgent(app, config, challengeState);
    expect((await challengeAgent.get('/api/v1/auth/me')).status).toBe(401);

    const badVerify = await challengeAgent.post('/api/v1/auth/two-factor/verify', {
      code: wrongSixDigitCode(validCode),
    });
    expect(badVerify.status).toBe(401);
    expect(badVerify.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');
    expect(challengeState.cookies[config.cookieNames.twoFactor]).toBeDefined();

    // The enrollment code cannot be replayed within the same time step.
    const replayedEnrollment = await challengeAgent.post('/api/v1/auth/two-factor/verify', {
      code: validCode,
    });
    expect(replayedEnrollment.status).toBe(401);
    expect(replayedEnrollment.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');

    const nextStepCode = generateTotpCode(secret, Date.now() + 30_000);
    const verified = await challengeAgent.post('/api/v1/auth/two-factor/verify', {
      code: nextStepCode,
    });
    expect(verified.status).toBe(200);
    expect(verified.body.data).toMatchObject({
      requiresTwoFactor: false,
      user: { email: 'ayesha@example.test', twoFactorEnabled: true },
    });
    expect(cookieString(verified, 'aicms_session')).toContain('HttpOnly');
    expect(setCookieText(verified)).toMatch(/aicms_2fa=;.*Expires=Thu, 01 Jan 1970/i);
    expect((await challengeAgent.get('/api/v1/auth/me')).status).toBe(200);

    // A consumed challenge cookie cannot be reused.
    const replayCookie = challengeCookie?.split(';')[0] ?? '';
    const replayChallenge = await request(app)
      .post('/api/v1/auth/two-factor/verify')
      .set('Cookie', replayCookie)
      .send({ code: generateTotpCode(secret, Date.now() + 30_000) });
    expect(replayChallenge.status).toBe(401);
    expect(replayChallenge.body.error.code).toBe('TWO_FACTOR_CHALLENGE_INVALID');

    // Recovery codes work once each.
    expect((await challengeAgent.csrfPost('/api/v1/auth/logout')).status).toBe(200);
    const recoveryLogin = await loginUser(app, 'ayesha@example.test');
    const recoveryAgent = createAgent(app, config, stateFrom(recoveryLogin));
    const recoveryVerify = await recoveryAgent.post('/api/v1/auth/two-factor/verify', {
      recoveryCode: recoveryCodes[0],
    });
    expect(recoveryVerify.status).toBe(200);
    expect((await recoveryAgent.get('/api/v1/auth/me')).status).toBe(200);
    expect(
      await database.prisma.twoFactorRecoveryCode.count({
        where: { userId: user.id, usedAt: { not: null } },
      })
    ).toBe(1);

    expect((await recoveryAgent.csrfPost('/api/v1/auth/logout')).status).toBe(200);
    const replayRecoveryLogin = await loginUser(app, 'ayesha@example.test');
    const replayRecoveryAgent = createAgent(app, config, stateFrom(replayRecoveryLogin));
    const reusedRecovery = await replayRecoveryAgent.post('/api/v1/auth/two-factor/verify', {
      recoveryCode: (recoveryCodes[0] as string).toLowerCase(),
    });
    expect(reusedRecovery.status).toBe(401);
    expect(reusedRecovery.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');

    const freshRecovery = await replayRecoveryAgent.post('/api/v1/auth/two-factor/verify', {
      recoveryCode: recoveryCodes[1] as string,
    });
    expect(freshRecovery.status).toBe(200);
    expect((await replayRecoveryAgent.get('/api/v1/auth/me')).status).toBe(200);

    const audits = await database.prisma.auditLog.findMany({
      where: { actorId: user.id },
      select: { action: true, metadata: true },
    });
    const actions = audits.map((entry) => entry.action);
    expect(actions).toContain('TWO_FACTOR_ENABLED');
    expect(actions).toContain('LOGIN_TWO_FACTOR_REQUIRED');
    expect(actions).toContain('TWO_FACTOR_FAILED');
    expect(actions.filter((action) => action === 'LOGIN_SUCCEEDED')).toHaveLength(4);
    const twoFactorLogins = audits.filter(
      (entry) =>
        entry.action === 'LOGIN_SUCCEEDED' &&
        (entry.metadata as Record<string, unknown> | null)?.twoFactor === true
    );
    expect(twoFactorLogins).toHaveLength(3);
    const auditText = JSON.stringify(audits);
    expect(auditText).not.toContain(secret);
    for (const code of recoveryCodes) {
      expect(auditText).not.toContain(code);
    }
  });

  it('locks two-factor challenges after five failed attempts and clears stale cookies', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    const agent = createAgent(app, config, stateFrom(await loginUser(app, 'ayesha@example.test')));
    const { secret } = await setupTwoFactor(app, agent);
    expect((await agent.csrfPost('/api/v1/auth/logout')).status).toBe(200);

    const challengeLogin = await loginUser(app, 'ayesha@example.test');
    const challengeState = stateFrom(challengeLogin);
    const challengeCookieValue = cookieValue(challengeLogin, 'aicms_2fa') ?? '';
    const challengeAgent = createAgent(app, config, challengeState);
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    const validCode = generateTotpCode(secret, Date.now() + 30_000);
    const badCode = wrongSixDigitCode(validCode);

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await challengeAgent.post('/api/v1/auth/two-factor/verify', {
        code: badCode,
      });
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');
    }
    const fifth = await challengeAgent.post('/api/v1/auth/two-factor/verify', { code: badCode });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('TWO_FACTOR_LOCKED');
    expect(challengeState.cookies[config.cookieNames.twoFactor]).toBeUndefined();

    const challengeRow = await database.prisma.twoFactorChallenge.findFirstOrThrow({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(challengeRow.attempts).toBe(5);
    expect(challengeRow.consumedAt).toBeInstanceOf(Date);

    const afterLock = await request(app)
      .post('/api/v1/auth/two-factor/verify')
      .set('Cookie', `aicms_2fa=${challengeCookieValue}`)
      .send({ code: validCode });
    expect(afterLock.status).toBe(401);
    expect(afterLock.body.error.code).toBe('TWO_FACTOR_CHALLENGE_INVALID');
    expect(
      await database.prisma.auditLog.count({
        where: { actorId: user.id, action: 'TWO_FACTOR_FAILED' },
      })
    ).toBe(5);

    // A fresh login creates a new challenge that accepts a valid code.
    const freshLogin = await loginUser(app, 'ayesha@example.test');
    const freshAgent = createAgent(app, config, stateFrom(freshLogin));
    const verified = await freshAgent.post('/api/v1/auth/two-factor/verify', {
      code: generateTotpCode(secret, Date.now() + 30_000),
    });
    expect(verified.status).toBe(200);
    expect((await freshAgent.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('disables two-factor authentication only with password and a fresh code, then revokes other sessions', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    const agent = createAgent(app, config, stateFrom(await loginUser(app, 'ayesha@example.test')));
    const otherAgent = createAgent(
      app,
      config,
      stateFrom(await loginUser(app, 'ayesha@example.test'))
    );
    const { secret, recoveryCodes } = await setupTwoFactor(app, agent);
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });

    const noCsrf = await agent.post('/api/v1/auth/2fa/disable', {
      password: PASSWORD,
      code: generateTotpCode(secret, Date.now() + 30_000),
    });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_INVALID');

    const wrongPassword = await agent.csrfPost('/api/v1/auth/2fa/disable', {
      password: 'Wrong-Password-1',
      code: recoveryCodes[0],
    });
    expect(wrongPassword.status).toBe(403);
    expect(wrongPassword.body.error.code).toBe('INCORRECT_PASSWORD');
    expect(
      await database.prisma.twoFactorRecoveryCode.count({
        where: { userId: user.id, usedAt: null },
      })
    ).toBe(10);

    const invalidCandidate = generateTotpCode(secret, Date.now() + 30_000);
    const invalidCode = await agent.csrfPost('/api/v1/auth/2fa/disable', {
      password: PASSWORD,
      code: wrongSixDigitCode(invalidCandidate),
    });
    expect(invalidCode.status).toBe(401);
    expect(invalidCode.body.error.code).toBe('INVALID_TWO_FACTOR_CODE');

    const stillEnabled = await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stillEnabled.twoFactorEnabled).toBe(true);

    const disabled = await agent.csrfPost('/api/v1/auth/2fa/disable', {
      password: PASSWORD,
      code: generateTotpCode(secret, Date.now() + 30_000),
    });
    expect(disabled.status).toBe(200);
    expect(disabled.body.data).toEqual({ enabled: false });

    const after = await database.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.twoFactorEnabled).toBe(false);
    expect(
      await database.prisma.twoFactorCredential.count({ where: { userId: user.id } })
    ).toBe(0);
    expect(
      await database.prisma.twoFactorRecoveryCode.count({ where: { userId: user.id } })
    ).toBe(0);
    expect(
      await database.prisma.twoFactorChallenge.count({ where: { userId: user.id } })
    ).toBe(0);

    expect((await agent.get('/api/v1/auth/me')).status).toBe(200);
    expect((await otherAgent.get('/api/v1/auth/me')).status).toBe(401);

    expect((await agent.csrfPost('/api/v1/auth/logout')).status).toBe(200);
    const login = await loginUser(app, 'ayesha@example.test');
    expect(login.body.data.requiresTwoFactor).toBe(false);
    expect(login.body.data.user.twoFactorEnabled).toBe(false);
    expect(cookieString(login, 'aicms_session')).toBeDefined();
    expect(cookieString(login, 'aicms_2fa')).toBeUndefined();
    expect(
      await database.prisma.auditLog.count({ where: { actorId: user.id, action: 'TWO_FACTOR_DISABLED' } })
    ).toBe(1);
  });

  it('lists and revokes sessions with ownership checks', async () => {
    const { app, mailer, config } = createAuthTestApp(database);
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: PASSWORD,
    });
    await registerAndVerify(app, mailer, {
      name: 'Bilal Ahmed',
      email: 'bilal@example.test',
      password: 'Bilal-Password-2026',
    });

    const agentA = createAgent(
      app,
      config,
      stateFrom(await loginUser(app, 'ayesha@example.test', PASSWORD, 'SessionTest/Agent-A'))
    );
    const agentB = createAgent(
      app,
      config,
      stateFrom(await loginUser(app, 'ayesha@example.test', PASSWORD, 'SessionTest/Agent-B'))
    );
    const agentC = createAgent(
      app,
      config,
      stateFrom(
        await loginUser(app, 'bilal@example.test', 'Bilal-Password-2026', 'SessionTest/Agent-C')
      )
    );

    const list = await agentA.get('/api/v1/auth/sessions');
    expect(list.status).toBe(200);
    const sessions = list.body.data.sessions as Array<Record<string, unknown>>;
    expect(sessions).toHaveLength(2);
    expect(sessions.filter((entry) => entry.current === true)).toHaveLength(1);
    expect(JSON.stringify(sessions)).not.toContain('tokenHash');
    expect(JSON.stringify(sessions)).not.toContain('ipHash');
    const currentSession = sessions.find((entry) => entry.current === true);
    const otherSession = sessions.find((entry) => entry.current === false);
    expect(currentSession?.userAgent).toBe('SessionTest/Agent-A');
    expect(otherSession?.userAgent).toBe('SessionTest/Agent-B');

    const noCsrf = await agentA.delete(`/api/v1/auth/sessions/${String(otherSession?.id)}`);
    expect(noCsrf.status).toBe(403);

    const badId = await agentA.csrfDelete('/api/v1/auth/sessions/not-a-uuid');
    expect(badId.status).toBe(422);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const otherList = await agentC.get('/api/v1/auth/sessions');
    const otherUserSession = (otherList.body.data.sessions as Array<Record<string, unknown>>)[0];
    const crossUser = await agentA.csrfDelete(
      `/api/v1/auth/sessions/${String(otherUserSession?.id)}`
    );
    expect(crossUser.status).toBe(404);
    expect(crossUser.body.error.code).toBe('SESSION_NOT_FOUND');
    expect((await agentC.get('/api/v1/auth/me')).status).toBe(200);

    const revokeOther = await agentA.csrfDelete(`/api/v1/auth/sessions/${String(otherSession?.id)}`);
    expect(revokeOther.status).toBe(200);
    expect(revokeOther.body.data).toEqual({ revoked: true, revokedCurrent: false });
    expect((await agentB.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agentA.get('/api/v1/auth/me')).status).toBe(200);

    const unknownId = await agentA.csrfDelete('/api/v1/auth/sessions/00000000-0000-4000-8000-000000000000');
    expect(unknownId.status).toBe(404);

    const agentB2 = createAgent(app, config, stateFrom(await loginUser(app, 'ayesha@example.test')));
    const revokeOthers = await agentA.csrfPost('/api/v1/auth/sessions/revoke-others');
    expect(revokeOthers.status).toBe(200);
    expect(revokeOthers.body.data).toEqual({ revokedCount: 1 });
    expect((await agentB2.get('/api/v1/auth/me')).status).toBe(401);
    expect((await agentA.get('/api/v1/auth/me')).status).toBe(200);

    const revokeSelf = await agentA.csrfDelete(
      `/api/v1/auth/sessions/${String(currentSession?.id)}`
    );
    expect(revokeSelf.status).toBe(200);
    expect(revokeSelf.body.data).toEqual({ revoked: true, revokedCurrent: true });
    expect(setCookies(revokeSelf).every((entry) => /Expires=Thu, 01 Jan 1970/i.test(entry))).toBe(true);
    expect((await agentA.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('applies endpoint-specific rate limits without affecting other auth endpoints', async () => {
    const { app } = createAuthTestApp(database);

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const response = await request(app).post('/api/v1/auth/register').send({});
      expect(response.status).toBe(422);
    }
    const limitedRegister = await request(app).post('/api/v1/auth/register').send({});
    expect(limitedRegister.status).toBe(429);
    expect(limitedRegister.body.error.code).toBe('RATE_LIMITED');
    expect(limitedRegister.headers.ratelimit ?? limitedRegister.headers['ratelimit-policy']).toBeTruthy();

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const response = await request(app)
        .post('/api/v1/auth/password/forgot')
        .send({ email: 'nobody@example.test' });
      expect(response.status).toBe(202);
    }
    const limitedForgot = await request(app)
      .post('/api/v1/auth/password/forgot')
      .send({ email: 'nobody@example.test' });
    expect(limitedForgot.status).toBe(429);
    expect(limitedForgot.body.error.code).toBe('RATE_LIMITED');

    const otherEndpoint = await request(app)
      .post('/api/v1/auth/email/resend')
      .send({ email: 'nobody@example.test' });
    expect(otherEndpoint.status).toBe(202);
  });

  it('records failed mail delivery without leaking message contents or failing registration', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (chunk: string) => void lines.push(chunk) });
    const config = testConfig({ DATABASE_URL: database.databaseUrl });
    const mailer = new CaptureMailer();
    const app = createApp({
      config,
      logger,
      prisma: database.prisma,
      mailer,
      checkDatabase: async () => {},
    });
    mailer.failNext = true;

    const response = await request(app).post('/api/v1/auth/register').send(registration());
    await new Promise((resolve) => setImmediate(resolve));
    expect(response.status).toBe(201);

    const delivery = await database.prisma.emailDelivery.findFirstOrThrow({
      where: { toEmail: 'ayesha@example.test' },
    });
    expect(delivery.status).toBe('FAILED');
    expect(delivery.errorCode).toBe('MAIL_DELIVERY_FAILED');
    expect(delivery.sentAt).toBeNull();

    const output = lines.join('');
    expect(output).toContain('Transactional e-mail delivery failed');
    for (const secret of [PASSWORD, 'smtp://', 'smtp-password', 'mail-secret']) {
      expect(output).not.toContain(secret);
    }
  });

  it('keeps passwords, tokens, cookies, and query strings out of request logs', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'info' }, { write: (chunk: string) => void lines.push(chunk) });
    const config = testConfig({ DATABASE_URL: database.databaseUrl });
    const mailer = new CaptureMailer();
    const app = createApp({
      config,
      logger,
      prisma: database.prisma,
      mailer,
      checkDatabase: async () => {},
    });

    const register = await request(app)
      .post('/api/v1/auth/register')
      .set('User-Agent', 'SecurityTest/1.0')
      .send(registration());
    expect(register.status).toBe(201);
    const verificationCode = extractOtpFromMessage(
      mailer.lastTo('ayesha@example.test')?.text ?? ''
    );
    const verify = await request(app)
      .post('/api/v1/auth/email/verify?token=query-secret-value')
      .set('X-Request-Id', 'auth-log-check')
      .set('User-Agent', 'SecurityTest/1.0')
      .send({ email: 'ayesha@example.test', code: verificationCode });
    expect(verify.status).toBe(200);

    const failedLogin = await request(app)
      .post('/api/v1/auth/login?leak=query-secret-value')
      .set('User-Agent', 'SecurityTest/1.0')
      .send({ email: 'ayesha@example.test', password: 'Wrong-Password-Leak-Me' });
    expect(failedLogin.status).toBe(401);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .set('User-Agent', 'SecurityTest/1.0')
      .send({ email: 'ayesha@example.test', password: PASSWORD });
    expect(login.status).toBe(200);
    const sessionToken = cookieValue(login, 'aicms_session') ?? '';
    const csrfToken = cookieValue(login, 'aicms_csrf') ?? '';
    expect(sessionToken).not.toBe('');

    const agent = createAgent(app, config, stateFrom(login));
    const update = await agent.csrfPatch('/api/v1/auth/me', { name: 'Dr Ayesha Khan' });
    expect(update.status).toBe(200);
    await new Promise((resolve) => setImmediate(resolve));

    const output = lines.join('');
    expect(output).toContain('auth-log-check');
    expect(output).toContain('/api/v1/auth/login');
    for (const secret of [
      PASSWORD,
      'Wrong-Password-Leak-Me',
      verificationCode,
      sessionToken,
      csrfToken,
      'query-secret-value',
      'aicms_session=',
    ]) {
      expect(output).not.toContain(secret);
    }

    const verifyDelivery = await database.prisma.emailDelivery.findFirstOrThrow({
      where: { toEmail: 'ayesha@example.test', type: 'VERIFICATION' },
    });
    expect(JSON.stringify(verifyDelivery)).not.toContain(verificationCode);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    const audits = await database.prisma.auditLog.findMany({ where: { actorId: user.id } });
    expect(audits.length).toBeGreaterThanOrEqual(4);
    for (const audit of audits) {
      expect(audit.ipHash).toMatch(/^[0-9a-f]{64}$/);
    }
    const userAgents = Object.fromEntries(audits.map((audit) => [audit.action, audit.userAgent]));
    expect(userAgents.REGISTER).toBe('SecurityTest/1.0');
    expect(userAgents.EMAIL_VERIFIED).toBe('SecurityTest/1.0');
    expect(userAgents.LOGIN_FAILED).toBe('SecurityTest/1.0');
    expect(userAgents.LOGIN_SUCCEEDED).toBe('SecurityTest/1.0');
    expect(userAgents.PROFILE_UPDATED).toBe('AicmsTestAgent/1.0');
    const auditText = JSON.stringify(audits);
    expect(auditText).not.toContain(verificationCode);
    expect(auditText).not.toContain(sessionToken);
    expect(auditText).not.toContain(PASSWORD);
  });

  it('advertises auth endpoints once the database is attached', async () => {
    const { app } = createAuthTestApp(database);
    const info = await request(app).get('/api/v1');
    expect(info.status).toBe(200);
    expect(info.body.data.endpoints.auth).toBe('/api/v1/auth');
    expect(info.body.data.oauthProviders).toEqual([]);
  });

  it('advertises only configured OAuth providers', async () => {
    const { app } = createAuthTestApp(database, {
      env: {
        OAUTH_GOOGLE_CLIENT_ID: 'google-client-id',
        OAUTH_GOOGLE_CLIENT_SECRET: 'google-client-secret',
      },
    });
    const info = await request(app).get('/api/v1');
    expect(info.status).toBe(200);
    expect(info.body.data.oauthProviders).toEqual(['google']);
  });
});
