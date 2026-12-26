import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { CryptoKey, JWTPayload } from 'jose';
import { hmacBase64Url } from '../src/auth/crypto.js';
import { generateTotpCode } from '../src/auth/totp.js';
import { hashEmailOtp } from '../src/auth/emailOtp.js';
import { createApp } from '../src/http/app.js';
import { createLogger } from '../src/config/logger.js';
import { createPrismaClient } from '../src/db/prisma.js';
import { startTestDatabase, testConfig, type TestDatabase } from './helpers/database.js';
import {
  CaptureMailer,
  createAgent,
  createAuthTestApp,
  extractOtpFromMessage,
  registerAndVerify,
  updateCookieJar,
  type AgentState,
} from './helpers/auth.js';

let database: TestDatabase;
let signingKey: CryptoKey;
let rogueKey: CryptoKey;
let jwksBody: { keys: Array<Record<string, unknown>> };

const TEST_KID = 'aicms-test-signing-key';
const TENANT_A = '11111111-1111-4111-8111-111111111111';
const TENANT_B = '22222222-2222-4222-8222-222222222222';

const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const googleJwksUrl = 'https://www.googleapis.com/oauth2/v3/certs';
const googleEnv = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  OAUTH_GOOGLE_CLIENT_ID: 'google-client-id',
  OAUTH_GOOGLE_CLIENT_SECRET: 'google-client-secret',
  ...overrides,
});
const microsoftEnv = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  OAUTH_MICROSOFT_CLIENT_ID: 'microsoft-client-id',
  OAUTH_MICROSOFT_CLIENT_SECRET: 'microsoft-client-secret',
  ...overrides,
});

interface FetchCall {
  url: string;
  init?: RequestInit;
}

type FetchHandler = (
  url: string,
  init?: RequestInit
) => Response | Promise<Response>;

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const createProviderFetch = (handler: FetchHandler) => {
  const calls: FetchCall[] = [];
  const fn = async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]
  ): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push({ url, init });
    return handler(url, init);
  };
  return { calls, fn: fn as unknown as typeof fetch };
};

const setCookies = (response: request.Response): string[] => {
  const header = response.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
};

const setCookieText = (response: request.Response): string =>
  setCookies(response).join(';');

const cookieHeaderNamed = (
  response: request.Response,
  name: string
): string | undefined =>
  setCookies(response).find((entry) => entry.startsWith(`${name}=`));

const stateFrom = (response: request.Response): AgentState => {
  const state: AgentState = { cookies: {} };
  updateCookieJar(state, setCookies(response));
  return state;
};

const startOAuth = async (app: Express, provider: string) => {
  const response = await request(app)
    .get(`/api/v1/auth/oauth/${provider}`)
    .redirects(0);
  expect(response.status).toBe(302);
  const location = new URL(response.headers.location as string);
  const state = location.searchParams.get('state');
  const nonce = location.searchParams.get('nonce');
  if (!state) throw new Error('OAuth redirect did not include a state parameter.');
  if (!nonce) throw new Error('OAuth redirect did not include a nonce parameter.');
  const stateCookieHeader = cookieHeaderNamed(response, 'aicms_oauth_state');
  if (!stateCookieHeader) {
    throw new Error('OAuth redirect did not set the state cookie.');
  }
  return {
    response,
    location,
    state,
    nonce,
    stateCookieHeader,
    stateCookiePair: stateCookieHeader.split(';')[0] ?? '',
  };
};

const oauthCallback = (
  app: Express,
  provider: string,
  params: Record<string, string>,
  stateCookiePair?: string
) => {
  const test = request(app)
    .get(
      `/api/v1/auth/oauth/${provider}/callback?${new URLSearchParams(params).toString()}`
    )
    .redirects(0);
  return stateCookiePair ? test.set('Cookie', stateCookiePair) : test;
};

const signIdToken = (
  claims: JWTPayload,
  options: { nonce?: string; key?: CryptoKey; kid?: string } = {}
): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  const payload: JWTPayload = {
    iat: now,
    exp: now + 300,
    ...(options.nonce !== undefined ? { nonce: options.nonce } : {}),
    ...claims,
  };
  return new SignJWT(payload)
    .setProtectedHeader({
      alg: 'RS256',
      kid: options.kid ?? TEST_KID,
      typ: 'JWT',
    })
    .sign(options.key ?? signingKey);
};

const googleClaims = (overrides: JWTPayload = {}): JWTPayload => ({
  iss: 'https://accounts.google.com',
  aud: 'google-client-id',
  sub: 'google-user-1',
  email: 'new.user@gmail.test',
  email_verified: true,
  name: 'New User',
  ...overrides,
});

const microsoftClaims = (overrides: JWTPayload = {}): JWTPayload => ({
  iss: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
  aud: 'microsoft-client-id',
  tid: TENANT_A,
  sub: 'microsoft-user-1',
  name: 'Microsoft User',
  ...overrides,
});

describe('OAuth sign-in', () => {
  beforeAll(async () => {
    database = await startTestDatabase();
    const keyPair = await generateKeyPair('RS256');
    signingKey = keyPair.privateKey;
    const publicJwk = await exportJWK(keyPair.publicKey);
    jwksBody = {
      keys: [{ ...publicJwk, kid: TEST_KID, use: 'sig', alg: 'RS256' }],
    };
    rogueKey = (await generateKeyPair('RS256')).privateKey;
  }, 60_000);

  afterAll(async () => {
    await database.close();
  });

  beforeEach(async () => {
    await database.prisma.auditLog.deleteMany();
    await database.prisma.emailDelivery.deleteMany();
    await database.prisma.user.deleteMany();
  });

  it('registers Google users as unverified and only signs them in after the emailed six-digit code', async () => {
    const verifierPattern = /^[A-Za-z0-9_-]+$/;
    let nonce = '';
    const provider = createProviderFetch(async (url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({
          access_token: 'provider-access-token',
          token_type: 'Bearer',
          id_token: await signIdToken(googleClaims(), { nonce }),
        });
      }
      if (url === googleJwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({ error: 'unexpected_url' }, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: googleEnv(),
      oauthFetch: provider.fn,
    });

    const start = await startOAuth(app, 'google');
    expect(start.location.origin).toBe('https://accounts.google.com');
    expect(start.location.pathname).toBe('/o/oauth2/v2/auth');
    expect(start.location.searchParams.get('client_id')).toBe('google-client-id');
    expect(start.location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:4000/api/v1/auth/oauth/google/callback'
    );
    expect(start.location.searchParams.get('response_type')).toBe('code');
    expect(start.location.searchParams.get('scope')).toBe('openid email profile');
    expect(start.location.searchParams.get('prompt')).toBe('select_account');
    expect(start.location.searchParams.get('state')).toBe(start.state);
    expect(start.location.searchParams.get('nonce')).toBe(start.nonce);
    expect(start.nonce.length).toBeGreaterThanOrEqual(20);
    expect(start.location.searchParams.get('code_challenge_method')).toBe('S256');
    const challenge = start.location.searchParams.get('code_challenge') ?? '';
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(start.stateCookieHeader).toContain('HttpOnly');
    expect(start.stateCookieHeader).toContain('SameSite=Lax');
    expect(start.stateCookieHeader).toContain('Path=/api/v1/auth/oauth');
    expect(cookieHeaderNamed(start.response, 'aicms_session')).toBeUndefined();

    nonce = start.nonce;
    const callback = await oauthCallback(
      app,
      'google',
      { code: 'google-auth-code', state: start.state },
      start.stateCookiePair
    );
    const verifyUrl = `${config.appUrl}/#/verify-email?email=${encodeURIComponent(
      'new.user@gmail.test'
    )}&sent=1`;
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(verifyUrl);
    expect(callback.headers['cache-control']).toBe('no-store');
    expect(setCookieText(callback)).toMatch(
      /aicms_oauth_state=;.*Path=\/api\/v1\/auth\/oauth/i
    );
    // No session or two-factor challenge may be issued before e-mail verification.
    expect(cookieHeaderNamed(callback, 'aicms_session')).toBeUndefined();
    expect(cookieHeaderNamed(callback, 'aicms_2fa')).toBeUndefined();

    expect(provider.calls.map((call) => call.url)).toEqual([
      googleTokenUrl,
      googleJwksUrl,
    ]);
    const tokenCall = provider.calls[0];
    expect(tokenCall?.url).toBe(googleTokenUrl);
    expect(tokenCall?.init?.method).toBe('POST');
    expect(
      new Headers(tokenCall?.init?.headers).get('content-type')
    ).toContain('application/x-www-form-urlencoded');
    const tokenBody = new URLSearchParams(String(tokenCall?.init?.body ?? ''));
    expect(tokenBody.get('grant_type')).toBe('authorization_code');
    expect(tokenBody.get('code')).toBe('google-auth-code');
    expect(tokenBody.get('client_id')).toBe('google-client-id');
    expect(tokenBody.get('client_secret')).toBe('google-client-secret');
    expect(tokenBody.get('redirect_uri')).toBe(
      'http://localhost:4000/api/v1/auth/oauth/google/callback'
    );
    const verifier = tokenBody.get('code_verifier') ?? '';
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier).toMatch(verifierPattern);
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(
      challenge
    );

    const jwksCall = provider.calls[1];
    expect(jwksCall?.url).toBe(googleJwksUrl);
    expect(jwksCall?.init?.method).toBe('GET');

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'new.user@gmail.test' },
      include: { oauthIdentities: true, systemRoles: true },
    });
    expect(user.name).toBe('New User');
    expect(user.passwordHash).toBeNull();
    expect(user.emailVerifiedAt).toBeNull();
    expect(user.systemRoles).toEqual([]);
    expect(
      await database.prisma.conferenceMembership.count({
        where: { userId: user.id },
      })
    ).toBe(0);
    expect(user.oauthIdentities).toHaveLength(1);
    expect(user.oauthIdentities[0]).toMatchObject({
      provider: 'GOOGLE',
      providerAccountId: 'google-user-1',
      emailAtProvider: 'new.user@gmail.test',
    });

    expect(mailer.messages).toHaveLength(1);
    const verificationMessage = mailer.lastTo('new.user@gmail.test');
    expect(verificationMessage?.subject).toBe('Your AICMS verification code');
    const code = extractOtpFromMessage(verificationMessage?.text ?? '');
    expect(code).toMatch(/^\d{6}$/);
    const storedToken = await database.prisma.emailVerificationToken.findUniqueOrThrow({
      where: { userId: user.id },
    });
    expect(storedToken.codeHash).toBe(hashEmailOtp(config.authSecret, user.id, code));
    expect(storedToken.codeHash).not.toBe(code);
    expect(storedToken.consumedAt).toBeNull();

    const registrationAudits = await database.prisma.auditLog.findMany({
      where: { actorId: user.id },
    });
    const registrationActions = registrationAudits.map((entry) => entry.action);
    expect(registrationActions).toContain('OAUTH_REGISTERED');
    expect(registrationActions).not.toContain('OAUTH_SESSION_ISSUED');
    const registrationAuditText = JSON.stringify(registrationAudits);
    expect(registrationAuditText).not.toContain('provider-access-token');
    expect(registrationAuditText).not.toContain(verifier);
    expect(registrationAuditText).not.toContain('google-client-secret');

    // Clicking Google again before verification stays signed out and respects
    // the 60-second resend cooldown instead of sending another code.
    const retryStart = await startOAuth(app, 'google');
    nonce = retryStart.nonce;
    const retry = await oauthCallback(
      app,
      'google',
      { code: 'google-retry-code', state: retryStart.state },
      retryStart.stateCookiePair
    );
    expect(retry.status).toBe(302);
    expect(retry.headers.location).toBe(verifyUrl);
    expect(cookieHeaderNamed(retry, 'aicms_session')).toBeUndefined();
    expect(mailer.messages).toHaveLength(1);
    const stillUnverified = await database.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(stillUnverified.emailVerifiedAt).toBeNull();

    const verification = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: user.email, code });
    expect(verification.status).toBe(200);
    expect(verification.body.data.user.emailVerified).toBe(true);

    // Once the code is accepted, clicking Google again completes sign-in.
    const loginStart = await startOAuth(app, 'google');
    nonce = loginStart.nonce;
    const loginCallback = await oauthCallback(
      app,
      'google',
      { code: 'google-login-code', state: loginStart.state },
      loginStart.stateCookiePair
    );
    expect(loginCallback.status).toBe(302);
    expect(loginCallback.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    const sessionHeader = cookieHeaderNamed(loginCallback, 'aicms_session');
    expect(sessionHeader).toContain('HttpOnly');
    expect(sessionHeader).toContain('SameSite=Lax');
    expect(sessionHeader).not.toContain('Secure');

    const agent = createAgent(app, config, stateFrom(loginCallback));
    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user).toMatchObject({
      email: 'new.user@gmail.test',
      emailVerified: true,
      name: 'New User',
      systemRoles: [],
    });

    // The session is a database-backed record, not in-memory app state: a
    // fresh app instance and Prisma client accept the same session cookie.
    const freshConfig = testConfig({
      DATABASE_URL: database.databaseUrl,
      ...googleEnv(),
    });
    const freshPrisma = createPrismaClient(database.databaseUrl);
    await freshPrisma.$connect();
    try {
      const freshApp = createApp({
        config: freshConfig,
        logger: createLogger({ logLevel: 'silent', isProduction: false }),
        prisma: freshPrisma,
        mailer: new CaptureMailer(),
        oauthFetch: provider.fn,
        checkDatabase: async () => {},
      });
      const freshAgent = createAgent(freshApp, freshConfig, stateFrom(loginCallback));
      const freshMe = await freshAgent.get('/api/v1/auth/me');
      expect(freshMe.status).toBe(200);
      expect(freshMe.body.data.user.email).toBe('new.user@gmail.test');
    } finally {
      await freshPrisma.$disconnect();
    }

    const audits = await database.prisma.auditLog.findMany({
      where: { actorId: user.id },
    });
    const actions = audits.map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'OAUTH_REGISTERED',
        'OAUTH_VERIFICATION_REQUIRED',
        'EMAIL_VERIFIED',
        'OAUTH_LOGIN',
        'OAUTH_SESSION_ISSUED',
      ])
    );
    const auditText = JSON.stringify(audits);
    expect(auditText).not.toContain('provider-access-token');
    expect(auditText).not.toContain(verifier);
    expect(auditText).not.toContain('google-client-secret');
    expect(auditText).not.toContain(code);
    expect(mailer.messages).toHaveLength(1);
  });

  it('links only verified existing accounts, preserves local credentials and roles, and rejects unverified conflicts', async () => {
    let nonce = '';
    let profile: JWTPayload = {
      sub: 'google-existing-user',
      email: 'AYESHA@example.test',
      email_verified: true,
      name: 'Google Display Name',
    };
    const provider = createProviderFetch(async (url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({
          access_token: 'linked-access-token',
          id_token: await signIdToken(googleClaims(profile), { nonce }),
        });
      }
      if (url === googleJwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({}, 500);
    });
    const { app, mailer, config } = createAuthTestApp(database, {
      env: googleEnv(),
      oauthFetch: provider.fn,
    });
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: 'Correct-Horse-Battery-9',
    });
    const original = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    await database.prisma.userSystemRole.create({
      data: { userId: original.id, role: 'ADMIN' },
    });

    const firstStart = await startOAuth(app, 'google');
    nonce = firstStart.nonce;
    const linked = await oauthCallback(
      app,
      'google',
      { code: 'link-code', state: firstStart.state },
      firstStart.stateCookiePair
    );
    expect(linked.status).toBe(302);
    expect(linked.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);

    expect(
      await database.prisma.user.count({ where: { email: 'ayesha@example.test' } })
    ).toBe(1);
    const linkedUser = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
      include: { oauthIdentities: true, systemRoles: true },
    });
    expect(linkedUser.id).toBe(original.id);
    expect(linkedUser.name).toBe('Ayesha Khan');
    expect(linkedUser.passwordHash).toBe(original.passwordHash);
    expect(linkedUser.systemRoles.map((entry) => entry.role)).toEqual(['ADMIN']);
    expect(linkedUser.oauthIdentities).toHaveLength(1);
    expect(linkedUser.oauthIdentities[0]?.providerAccountId).toBe(
      'google-existing-user'
    );

    // The local password still works after linking.
    const passwordLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'ayesha@example.test',
      password: 'Correct-Horse-Battery-9',
    });
    expect(passwordLogin.status).toBe(200);
    expect(passwordLogin.body.data.requiresTwoFactor).toBe(false);

    // Returning provider identity signs in without creating another user and
    // updates only the provider-side email snapshot.
    profile = {
      sub: 'google-existing-user',
      email: 'changed.address@gmail.test',
      email_verified: true,
      name: 'Updated Name',
    };
    const secondStart = await startOAuth(app, 'google');
    nonce = secondStart.nonce;
    const returning = await oauthCallback(
      app,
      'google',
      { code: 'return-code', state: secondStart.state },
      secondStart.stateCookiePair
    );
    expect(returning.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    expect(cookieHeaderNamed(returning, 'aicms_session')).toBeDefined();
    expect(await database.prisma.user.count()).toBe(1);
    const identity = await database.prisma.oAuthIdentity.findFirstOrThrow({
      where: { provider: 'GOOGLE', providerAccountId: 'google-existing-user' },
    });
    expect(identity.userId).toBe(original.id);
    expect(identity.emailAtProvider).toBe('changed.address@gmail.test');
    const returningUser = await database.prisma.user.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(returningUser.email).toBe('ayesha@example.test');
    expect(returningUser.name).toBe('Ayesha Khan');
    expect(
      await database.prisma.auditLog.count({
        where: { actorId: original.id, action: 'OAUTH_LOGIN' },
      })
    ).toBe(1);
    const audits = await database.prisma.auditLog.findMany({
      where: { actorId: original.id, action: { in: ['OAUTH_LINKED', 'OAUTH_LOGIN'] } },
    });
    expect(audits.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['OAUTH_LINKED', 'OAUTH_LOGIN'])
    );

    // An unverified local pre-registration must not be auto-linked by a later
    // provider sign-in. Only after local OTP verification can linking succeed.
    const registration = await request(app).post('/api/v1/auth/register').send({
      name: 'Unverified User',
      email: 'unverified@example.test',
      password: 'Another-Password-123',
      affiliation: 'Test University',
      country: 'Pakistan',
    });
    expect(registration.status).toBe(201);
    const localCode = extractOtpFromMessage(
      mailer.lastTo('unverified@example.test')?.text ?? ''
    );
    profile = {
      sub: 'google-new-link',
      email: 'unverified@example.test',
      email_verified: true,
      name: 'Unverified User',
    };
    const blockedStart = await startOAuth(app, 'google');
    nonce = blockedStart.nonce;
    const blocked = await oauthCallback(
      app,
      'google',
      { code: 'blocked-link-code', state: blockedStart.state },
      blockedStart.stateCookiePair
    );
    expect(blocked.status).toBe(302);
    expect(blocked.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`
    );
    expect(cookieHeaderNamed(blocked, 'aicms_session')).toBeUndefined();
    const stillUnverified = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'unverified@example.test' },
      include: { oauthIdentities: true },
    });
    expect(stillUnverified.id).not.toBe(original.id);
    expect(stillUnverified.emailVerifiedAt).toBeNull();
    expect(stillUnverified.oauthIdentities).toHaveLength(0);
    expect(await database.prisma.user.count()).toBe(2);

    const localVerify = await request(app)
      .post('/api/v1/auth/email/verify')
      .send({ email: 'unverified@example.test', code: localCode });
    expect(localVerify.status).toBe(200);

    const allowedStart = await startOAuth(app, 'google');
    nonce = allowedStart.nonce;
    const verifiedViaProvider = await oauthCallback(
      app,
      'google',
      { code: 'verify-code', state: allowedStart.state },
      allowedStart.stateCookiePair
    );
    expect(verifiedViaProvider.headers.location).toBe(
      `${config.appUrl}/#/login?oauth=success`
    );
    const linkedAfterVerification = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'unverified@example.test' },
      include: { oauthIdentities: true },
    });
    expect(linkedAfterVerification.id).toBe(stillUnverified.id);
    expect(linkedAfterVerification.emailVerifiedAt).toBeInstanceOf(Date);
    expect(linkedAfterVerification.oauthIdentities).toHaveLength(1);
    expect(await database.prisma.user.count()).toBe(2);
  });

  it('rejects missing, forged, mismatched, and expired OAuth state and provider cancellations', async () => {
    const provider = createProviderFetch(() =>
      jsonResponse({ error: 'should-not-be-called' }, 500)
    );
    const testAuthSecret = 'oauth-state-test-secret-0123456789abcdef';
    const { app, config } = createAuthTestApp(database, {
      env: googleEnv({ AUTH_SECRET: testAuthSecret }),
      oauthFetch: provider.fn,
    });
    const errorRedirect = (code: string) =>
      `${config.appUrl}/#/login?oauth_error=${code}`;

    const first = await startOAuth(app, 'google');
    const second = await startOAuth(app, 'google');

    const noCookie = await oauthCallback(app, 'google', {
      code: 'some-code',
      state: first.state,
    });
    expect(noCookie.status).toBe(302);
    expect(noCookie.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    const mismatched = await oauthCallback(
      app,
      'google',
      { code: 'some-code', state: second.state },
      first.stateCookiePair
    );
    expect(mismatched.status).toBe(302);
    expect(mismatched.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    const tampered = await oauthCallback(
      app,
      'google',
      { code: 'some-code', state: `${first.state}tampered` },
      first.stateCookiePair
    );
    expect(tampered.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    const forgedCookie = await oauthCallback(
      app,
      'google',
      { code: 'some-code', state: first.state },
      'aicms_oauth_state=forged.signature'
    );
    expect(forgedCookie.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    const missingCode = await oauthCallback(
      app,
      'google',
      { state: first.state },
      first.stateCookiePair
    );
    expect(missingCode.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    const denied = await oauthCallback(
      app,
      'google',
      { error: 'access_denied', state: first.state },
      first.stateCookiePair
    );
    expect(denied.headers.location).toBe(errorRedirect('OAUTH_DENIED'));

    // A correctly signed but expired state cookie is rejected before any provider call.
    const expiredReturnedState = 'expired-returned-state-value';
    const expiredPayload = Buffer.from(
      JSON.stringify({
        p: 'google',
        s: expiredReturnedState,
        v: 'expired-verifier',
        n: 'expired-nonce-value-1234567890',
        e: Date.now() - 1_000,
      })
    ).toString('base64url');
    const expiredSignature = hmacBase64Url(
      testAuthSecret,
      `aicms-oauth-state-v1:${expiredPayload}`
    );
    const expired = await oauthCallback(
      app,
      'google',
      { code: 'some-code', state: expiredReturnedState },
      `aicms_oauth_state=${expiredPayload}.${expiredSignature}`
    );
    expect(expired.status).toBe(302);
    expect(expired.headers.location).toBe(errorRedirect('OAUTH_STATE_INVALID'));

    expect(provider.calls).toHaveLength(0);
    expect(await database.prisma.user.count()).toBe(0);
    expect(await database.prisma.oAuthIdentity.count()).toBe(0);
    for (const response of [
      noCookie,
      mismatched,
      tampered,
      forgedCookie,
      missingCode,
      denied,
      expired,
    ]) {
      expect(setCookieText(response)).toMatch(/aicms_oauth_state=;/);
    }
  });

  it('reports unconfigured providers and unknown provider names without throwing', async () => {
    const provider = createProviderFetch(() => jsonResponse({}, 500));
    const { app, config } = createAuthTestApp(database, {
      env: googleEnv(),
      oauthFetch: provider.fn,
    });

    const unknownStart = await request(app).get('/api/v1/auth/oauth/github');
    expect(unknownStart.status).toBe(404);
    expect(unknownStart.body.error.code).toBe('OAUTH_PROVIDER_UNKNOWN');

    const unknownCallback = await oauthCallback(app, 'github', {
      code: 'x',
      state: 'y',
    });
    expect(unknownCallback.status).toBe(302);
    expect(unknownCallback.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_PROVIDER_UNKNOWN`
    );

    const microsoftStart = await request(app).get('/api/v1/auth/oauth/microsoft');
    expect(microsoftStart.status).toBe(503);
    expect(microsoftStart.body.error.code).toBe('OAUTH_NOT_CONFIGURED');

    const microsoftCallback = await oauthCallback(app, 'microsoft', {
      code: 'x',
      state: 'y',
    });
    expect(microsoftCallback.status).toBe(302);
    expect(microsoftCallback.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_NOT_CONFIGURED`
    );
    expect(provider.calls).toHaveLength(0);
  });

  it('rejects provider, JWKS, signature, issuer, audience, expiry, nonce, and Google claim failures without creating accounts', async () => {
    type GoogleFailureMode =
      | 'token-error'
      | 'missing-id-token'
      | 'jwks-error'
      | 'bad-signature'
      | 'wrong-issuer'
      | 'wrong-audience'
      | 'expired'
      | 'wrong-nonce'
      | 'missing-nonce'
      | 'unverified-email'
      | 'missing-email'
      | 'invalid-email'
      | 'missing-sub';
    const scenario: { mode: GoogleFailureMode; nonce: string } = {
      mode: 'token-error',
      nonce: '',
    };
    const provider = createProviderFetch(async (url) => {
      if (url === googleTokenUrl) {
        if (scenario.mode === 'token-error') {
          return jsonResponse(
            { error: 'invalid_grant', error_description: 'Bad code secret' },
            400
          );
        }
        if (scenario.mode === 'missing-id-token') {
          return jsonResponse({
            access_token: 'provider-access-token',
            token_type: 'Bearer',
          });
        }
        const claims = googleClaims();
        let options: { nonce?: string; key?: CryptoKey } = {
          nonce: scenario.nonce,
        };
        const now = Math.floor(Date.now() / 1000);
        switch (scenario.mode) {
          case 'bad-signature':
            options = { ...options, key: rogueKey };
            break;
          case 'wrong-issuer':
            claims.iss = 'https://accounts.google.com.evil.test';
            break;
          case 'wrong-audience':
            claims.aud = 'some-other-client';
            break;
          case 'expired':
            claims.exp = now - 60;
            break;
          case 'wrong-nonce':
            options = { nonce: 'wrong-nonce-value-abcdefghijklmnop' };
            break;
          case 'missing-nonce':
            options = {};
            break;
          case 'unverified-email':
            claims.email_verified = false;
            break;
          case 'missing-email':
            delete claims.email;
            break;
          case 'invalid-email':
            claims.email = 'not-an-email';
            break;
          case 'missing-sub':
            claims.sub = '';
            break;
          default:
            break;
        }
        return jsonResponse({
          access_token: 'provider-access-token',
          token_type: 'Bearer',
          id_token: await signIdToken(claims, options),
        });
      }
      if (url === googleJwksUrl) {
        if (scenario.mode === 'jwks-error') {
          return jsonResponse({ error: 'temporary_unavailable' }, 503);
        }
        return jsonResponse(jwksBody);
      }
      return jsonResponse({}, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: googleEnv({
        OAUTH_GOOGLE_REDIRECT_URI:
          'https://api.example.test/api/v1/auth/oauth/google/callback',
      }),
      oauthFetch: provider.fn,
    });
    const genericError = `${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`;

    const modes: GoogleFailureMode[] = [
      'token-error',
      'missing-id-token',
      'jwks-error',
      'bad-signature',
      'wrong-issuer',
      'wrong-audience',
      'expired',
      'wrong-nonce',
      'missing-nonce',
      'unverified-email',
      'missing-email',
      'invalid-email',
      'missing-sub',
    ];
    for (const currentMode of modes) {
      scenario.mode = currentMode;
      const start = await startOAuth(app, 'google');
      scenario.nonce = start.nonce;
      const callback = await oauthCallback(
        app,
        'google',
        { code: 'provider-code', state: start.state },
        start.stateCookiePair
      );
      expect(callback.status, currentMode).toBe(302);
      expect(callback.headers.location, currentMode).toBe(genericError);
      expect(setCookieText(callback), currentMode).toMatch(/aicms_oauth_state=;/);
      expect(
        cookieHeaderNamed(callback, 'aicms_session'),
        currentMode
      ).toBeUndefined();
      expect(JSON.stringify(callback.body)).not.toContain('Bad code secret');
    }

    expect(
      provider.calls.every(
        (call) => call.url === googleTokenUrl || call.url === googleJwksUrl
      )
    ).toBe(true);
    expect(await database.prisma.user.count()).toBe(0);
    expect(await database.prisma.oAuthIdentity.count()).toBe(0);
    expect(
      await database.prisma.auditLog.count({
        where: { action: { startsWith: 'OAUTH_' } },
      })
    ).toBe(0);
    expect(mailer.messages).toHaveLength(0);
  });

  it('completes Microsoft OAuth with tenant-specific endpoints and verified_primary_email', async () => {
    const tenantDomain = 'contoso.onmicrosoft.com';
    const tokenUrl = `https://login.microsoftonline.com/${tenantDomain}/oauth2/v2.0/token`;
    const jwksUrl = `https://login.microsoftonline.com/${tenantDomain}/discovery/v2.0/keys`;
    const metadataUrl = `https://login.microsoftonline.com/${tenantDomain}/v2.0/.well-known/openid-configuration`;
    let nonce = '';
    const provider = createProviderFetch(async (url) => {
      if (url === tokenUrl) {
        return jsonResponse({
          access_token: 'microsoft-access-token',
          token_type: 'Bearer',
          id_token: await signIdToken(
            microsoftClaims({
              verified_primary_email: 'MS.User@Contoso.Test',
              preferred_username: 'ignored@contoso.test',
            }),
            { nonce }
          ),
        });
      }
      if (url === jwksUrl) return jsonResponse(jwksBody);
      if (url === metadataUrl) {
        return jsonResponse({
          issuer: `https://login.microsoftonline.com/${TENANT_A}/v2.0`,
        });
      }
      return jsonResponse({}, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: microsoftEnv({ OAUTH_MICROSOFT_TENANT_ID: tenantDomain }),
      oauthFetch: provider.fn,
    });

    const start = await startOAuth(app, 'microsoft');
    expect(start.location.origin).toBe('https://login.microsoftonline.com');
    expect(start.location.pathname).toBe(
      `/${tenantDomain}/oauth2/v2.0/authorize`
    );
    expect(start.location.searchParams.get('client_id')).toBe(
      'microsoft-client-id'
    );
    expect(start.location.searchParams.get('scope')).toBe('openid email profile');
    expect(start.location.searchParams.get('scope')).not.toContain('User.Read');
    expect(start.location.searchParams.get('response_mode')).toBe('query');
    expect(start.location.searchParams.get('nonce')).toBe(start.nonce);
    expect(start.location.searchParams.get('state')).toBe(start.state);

    nonce = start.nonce;
    const callback = await oauthCallback(
      app,
      'microsoft',
      { code: 'microsoft-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    expect(provider.calls.map((call) => call.url)).toEqual([
      tokenUrl,
      jwksUrl,
      metadataUrl,
    ]);
    const tokenCall = provider.calls[0];
    const tokenBody = new URLSearchParams(String(tokenCall?.init?.body ?? ''));
    expect(tokenBody.get('grant_type')).toBe('authorization_code');
    expect(tokenBody.get('code')).toBe('microsoft-code');
    expect(tokenBody.get('client_id')).toBe('microsoft-client-id');
    expect(tokenBody.get('client_secret')).toBe('microsoft-client-secret');
    expect(tokenBody.get('redirect_uri')).toBe(
      'http://localhost:4000/api/v1/auth/oauth/microsoft/callback'
    );

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ms.user@contoso.test' },
      include: { oauthIdentities: true, systemRoles: true },
    });
    expect(user.name).toBe('Microsoft User');
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.passwordHash).toBeNull();
    expect(user.systemRoles).toEqual([]);
    expect(user.oauthIdentities).toHaveLength(1);
    expect(user.oauthIdentities[0]).toMatchObject({
      provider: 'MICROSOFT',
      providerAccountId: 'microsoft-user-1',
      emailAtProvider: 'ms.user@contoso.test',
    });
    expect(
      await database.prisma.user.count({
        where: { email: 'ignored@contoso.test' },
      })
    ).toBe(0);
    expect(mailer.messages).toHaveLength(0);
  });

  it('accepts Microsoft email only with xms_edov true and ignores preferred_username', async () => {
    const tokenUrl = `https://login.microsoftonline.com/${TENANT_A}/oauth2/v2.0/token`;
    const jwksUrl = `https://login.microsoftonline.com/${TENANT_A}/discovery/v2.0/keys`;
    let nonce = '';
    const provider = createProviderFetch(async (url) => {
      if (url === tokenUrl) {
        return jsonResponse({
          access_token: 'microsoft-access-token',
          id_token: await signIdToken(
            microsoftClaims({
              email: 'Edov.User@Contoso.Test',
              xms_edov: true,
              preferred_username: 'ignored-username@evil.test',
            }),
            { nonce }
          ),
        });
      }
      if (url === jwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({}, 500);
    });
    const { app, config } = createAuthTestApp(database, {
      env: microsoftEnv({ OAUTH_MICROSOFT_TENANT_ID: TENANT_A }),
      oauthFetch: provider.fn,
    });

    const start = await startOAuth(app, 'microsoft');
    nonce = start.nonce;
    const callback = await oauthCallback(
      app,
      'microsoft',
      { code: 'microsoft-edov-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    expect(provider.calls.map((call) => call.url)).toEqual([tokenUrl, jwksUrl]);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'edov.user@contoso.test' },
      include: { oauthIdentities: true },
    });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.oauthIdentities[0]?.providerAccountId).toBe('microsoft-user-1');
    expect(await database.prisma.user.count()).toBe(1);
  });

  it('rejects unverified or missing Microsoft e-mail, preferred_username-only profiles, and tenant mismatches', async () => {
    type MicrosoftFailureMode =
      | 'email-without-edov'
      | 'edov-false'
      | 'edov-string'
      | 'preferred-username-only'
      | 'tid-issuer-mismatch'
      | 'configured-tenant-mismatch'
      | 'missing-tid';
    const scenario: { mode: MicrosoftFailureMode; nonce: string } = {
      mode: 'email-without-edov',
      nonce: '',
    };
    const claimsFor = (mode: MicrosoftFailureMode): JWTPayload => {
      switch (mode) {
        case 'email-without-edov':
          return microsoftClaims({
            email: 'no-edov@contoso.test',
            preferred_username: 'no-edov@contoso.test',
          });
        case 'edov-false':
          return microsoftClaims({
            email: 'edov-false@contoso.test',
            xms_edov: false,
          });
        case 'edov-string':
          return microsoftClaims({
            email: 'edov-string@contoso.test',
            xms_edov: 'true',
          });
        case 'preferred-username-only':
          return microsoftClaims({
            preferred_username: 'preferred@contoso.test',
          });
        case 'tid-issuer-mismatch':
          return microsoftClaims({
            verified_primary_email: 'tenant-mismatch@contoso.test',
            tid: TENANT_A,
            iss: `https://login.microsoftonline.com/${TENANT_B}/v2.0`,
          });
        case 'configured-tenant-mismatch':
          return microsoftClaims({
            verified_primary_email: 'other-tenant@contoso.test',
            tid: TENANT_B,
            iss: `https://login.microsoftonline.com/${TENANT_B}/v2.0`,
          });
        case 'missing-tid':
          return microsoftClaims({
            verified_primary_email: 'missing-tid@contoso.test',
            tid: undefined,
          });
      }
    };
    const tokenUrl = `https://login.microsoftonline.com/${TENANT_A}/oauth2/v2.0/token`;
    const jwksUrl = `https://login.microsoftonline.com/${TENANT_A}/discovery/v2.0/keys`;
    const provider = createProviderFetch(async (url) => {
      if (url === tokenUrl) {
        return jsonResponse({
          access_token: 'microsoft-access-token',
          id_token: await signIdToken(claimsFor(scenario.mode), {
            nonce: scenario.nonce,
          }),
        });
      }
      if (url === jwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({}, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: microsoftEnv({ OAUTH_MICROSOFT_TENANT_ID: TENANT_A }),
      oauthFetch: provider.fn,
    });
    const genericError = `${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`;

    const modes: MicrosoftFailureMode[] = [
      'email-without-edov',
      'edov-false',
      'edov-string',
      'preferred-username-only',
      'tid-issuer-mismatch',
      'configured-tenant-mismatch',
      'missing-tid',
    ];
    for (const currentMode of modes) {
      scenario.mode = currentMode;
      const start = await startOAuth(app, 'microsoft');
      scenario.nonce = start.nonce;
      const callback = await oauthCallback(
        app,
        'microsoft',
        { code: 'microsoft-failure-code', state: start.state },
        start.stateCookiePair
      );
      expect(callback.status, currentMode).toBe(302);
      expect(callback.headers.location, currentMode).toBe(genericError);
      expect(
        cookieHeaderNamed(callback, 'aicms_session'),
        currentMode
      ).toBeUndefined();
    }

    expect(await database.prisma.user.count()).toBe(0);
    expect(await database.prisma.oAuthIdentity.count()).toBe(0);
    expect(
      await database.prisma.auditLog.count({
        where: { action: { startsWith: 'OAUTH_' } },
      })
    ).toBe(0);
    expect(mailer.messages).toHaveLength(0);
  });

  it('requires a second factor after OAuth sign-in for accounts with two-factor enabled', async () => {
    let nonce = '';
    const provider = createProviderFetch(async (url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({
          access_token: 'provider-access-token',
          id_token: await signIdToken(
            googleClaims({
              sub: 'google-two-factor',
              email: 'ayesha@example.test',
              name: 'Ayesha Khan',
            }),
            { nonce }
          ),
        });
      }
      if (url === googleJwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({}, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: googleEnv(),
      oauthFetch: provider.fn,
    });
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: 'Correct-Horse-Battery-9',
    });

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'ayesha@example.test', password: 'Correct-Horse-Battery-9' });
    const loginState: AgentState = { cookies: {} };
    updateCookieJar(loginState, setCookies(login));
    const agent = createAgent(app, config, loginState);
    const setup = await agent.csrfPost('/api/v1/auth/2fa/setup');
    const secret = setup.body.data.secret as string;
    const enable = await agent.csrfPost('/api/v1/auth/2fa/enable', {
      code: generateTotpCode(secret),
    });
    expect(enable.status).toBe(200);
    expect((await agent.csrfPost('/api/v1/auth/logout')).status).toBe(200);

    const start = await startOAuth(app, 'google');
    nonce = start.nonce;
    const callback = await oauthCallback(
      app,
      'google',
      { code: 'two-factor-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/two-factor`);
    expect(cookieHeaderNamed(callback, 'aicms_2fa')).toBeDefined();
    expect(cookieHeaderNamed(callback, 'aicms_session')).toBeUndefined();

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
      include: { oauthIdentities: true },
    });
    expect(user.oauthIdentities).toHaveLength(1);
    expect(user.oauthIdentities[0]?.providerAccountId).toBe('google-two-factor');

    const challengeAgent = createAgent(app, config, stateFrom(callback));
    expect((await challengeAgent.get('/api/v1/auth/me')).status).toBe(401);
    const verified = await challengeAgent.post('/api/v1/auth/two-factor/verify', {
      code: generateTotpCode(secret, Date.now() + 30_000),
    });
    expect(verified.status).toBe(200);
    expect(verified.body.data.user.email).toBe('ayesha@example.test');
    expect((await challengeAgent.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('does not allow a second provider identity for the same provider on one user', async () => {
    let nonce = '';
    const provider = createProviderFetch(async (url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({
          access_token: 'provider-access-token',
          id_token: await signIdToken(
            googleClaims({
              sub: 'google-second-id',
              email: 'ayesha@example.test',
              name: 'Ayesha Khan',
            }),
            { nonce }
          ),
        });
      }
      if (url === googleJwksUrl) return jsonResponse(jwksBody);
      return jsonResponse({}, 500);
    });
    const { app, config, mailer } = createAuthTestApp(database, {
      env: googleEnv(),
      oauthFetch: provider.fn,
    });
    await registerAndVerify(app, mailer, {
      name: 'Ayesha Khan',
      email: 'ayesha@example.test',
      password: 'Correct-Horse-Battery-9',
    });
    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
    });
    await database.prisma.oAuthIdentity.create({
      data: {
        userId: user.id,
        provider: 'GOOGLE',
        providerAccountId: 'google-first-id',
        emailAtProvider: 'ayesha@example.test',
      },
    });

    const start = await startOAuth(app, 'google');
    nonce = start.nonce;
    const callback = await oauthCallback(
      app,
      'google',
      { code: 'second-identity-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`
    );
    expect(cookieHeaderNamed(callback, 'aicms_session')).toBeUndefined();
    expect(await database.prisma.oAuthIdentity.count()).toBe(1);
  });
});
