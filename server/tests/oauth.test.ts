import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { hmacBase64Url } from '../src/auth/crypto.js';
import { generateTotpCode } from '../src/auth/totp.js';
import { startTestDatabase, type TestDatabase } from './helpers/database.js';
import {
  createAgent,
  createAuthTestApp,
  registerAndVerify,
  updateCookieJar,
  type AgentState,
} from './helpers/auth.js';

let database: TestDatabase;

interface FetchCall {
  url: string;
  init?: RequestInit;
}

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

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

const setCookieText = (response: request.Response): string => setCookies(response).join(';');

const cookieHeaderNamed = (response: request.Response, name: string): string | undefined =>
  setCookies(response).find((entry) => entry.startsWith(`${name}=`));

const stateFrom = (response: request.Response): AgentState => {
  const state: AgentState = { cookies: {} };
  updateCookieJar(state, setCookies(response));
  return state;
};

const startOAuth = async (app: Express, provider: string) => {
  const response = await request(app).get(`/api/v1/auth/oauth/${provider}`).redirects(0);
  expect(response.status).toBe(302);
  const location = new URL(response.headers.location as string);
  const state = location.searchParams.get('state');
  if (!state) throw new Error('OAuth redirect did not include a state parameter.');
  const stateCookieHeader = cookieHeaderNamed(response, 'aicms_oauth_state');
  if (!stateCookieHeader) throw new Error('OAuth redirect did not set the state cookie.');
  return {
    response,
    location,
    state,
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
    .get(`/api/v1/auth/oauth/${provider}/callback?${new URLSearchParams(params).toString()}`)
    .redirects(0);
  return stateCookiePair ? test.set('Cookie', stateCookiePair) : test;
};

const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const googleUserInfoUrl = 'https://openidconnect.googleapis.com/v1/userinfo';
const googleEnv = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  OAUTH_GOOGLE_CLIENT_ID: 'google-client-id',
  OAUTH_GOOGLE_CLIENT_SECRET: 'google-client-secret',
  ...overrides,
});

describe('OAuth sign-in', () => {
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

  it('completes Google authorization-code + PKCE sign-in and creates a verified account', async () => {
    const provider = createProviderFetch((url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({ access_token: 'provider-access-token', token_type: 'Bearer' });
      }
      if (url === googleUserInfoUrl) {
        return jsonResponse({
          sub: 'google-user-1',
          email: 'New.User@Gmail.Test',
          email_verified: true,
          name: 'New User',
        });
      }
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
    expect(start.location.searchParams.get('code_challenge_method')).toBe('S256');
    const challenge = start.location.searchParams.get('code_challenge') ?? '';
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(start.stateCookieHeader).toContain('HttpOnly');
    expect(start.stateCookieHeader).toContain('SameSite=Lax');
    expect(start.stateCookieHeader).toContain('Path=/api/v1/auth/oauth');
    expect(cookieHeaderNamed(start.response, 'aicms_session')).toBeUndefined();

    const callback = await oauthCallback(
      app,
      'google',
      { code: 'google-auth-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    expect(callback.headers['cache-control']).toBe('no-store');
    expect(setCookieText(callback)).toMatch(
      /aicms_oauth_state=;.*Path=\/api\/v1\/auth\/oauth/i
    );
    const sessionHeader = cookieHeaderNamed(callback, 'aicms_session');
    expect(sessionHeader).toContain('HttpOnly');
    expect(sessionHeader).toContain('SameSite=Lax');
    expect(sessionHeader).not.toContain('Secure');

    expect(provider.calls).toHaveLength(2);
    const tokenCall = provider.calls[0];
    expect(tokenCall?.url).toBe(googleTokenUrl);
    expect(tokenCall?.init?.method).toBe('POST');
    expect(new Headers(tokenCall?.init?.headers).get('content-type')).toContain(
      'application/x-www-form-urlencoded'
    );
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
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);

    const userInfoCall = provider.calls[1];
    expect(userInfoCall?.url).toBe(googleUserInfoUrl);
    expect(new Headers(userInfoCall?.init?.headers).get('authorization')).toBe(
      'Bearer provider-access-token'
    );

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'new.user@gmail.test' },
      include: { oauthIdentities: true },
    });
    expect(user.name).toBe('New User');
    expect(user.passwordHash).toBeNull();
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.oauthIdentities).toHaveLength(1);
    expect(user.oauthIdentities[0]).toMatchObject({
      provider: 'GOOGLE',
      providerAccountId: 'google-user-1',
      emailAtProvider: 'new.user@gmail.test',
    });

    const agent = createAgent(app, config, stateFrom(callback));
    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user).toMatchObject({
      email: 'new.user@gmail.test',
      emailVerified: true,
      name: 'New User',
    });

    const audits = await database.prisma.auditLog.findMany({ where: { actorId: user.id } });
    const actions = audits.map((entry) => entry.action);
    expect(actions).toContain('OAUTH_REGISTERED');
    expect(actions).toContain('OAUTH_SESSION_ISSUED');
    const auditText = JSON.stringify(audits);
    expect(auditText).not.toContain('provider-access-token');
    expect(auditText).not.toContain(verifier);
    expect(auditText).not.toContain('google-client-secret');
    expect(mailer.messages).toHaveLength(0);
  });

  it('links a verified provider identity to an existing local account without duplicating users', async () => {
    let profile: Record<string, unknown> = {
      sub: 'google-existing-user',
      email: 'AYESHA@example.test',
      email_verified: true,
      name: 'Google Display Name',
    };
    const provider = createProviderFetch((url) => {
      if (url === googleTokenUrl) {
        return jsonResponse({ access_token: 'linked-access-token' });
      }
      if (url === googleUserInfoUrl) return jsonResponse(profile);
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

    const firstStart = await startOAuth(app, 'google');
    const linked = await oauthCallback(
      app,
      'google',
      { code: 'link-code', state: firstStart.state },
      firstStart.stateCookiePair
    );
    expect(linked.status).toBe(302);
    expect(linked.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);

    expect(await database.prisma.user.count({ where: { email: 'ayesha@example.test' } })).toBe(1);
    const linkedUser = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ayesha@example.test' },
      include: { oauthIdentities: true },
    });
    expect(linkedUser.id).toBe(original.id);
    expect(linkedUser.name).toBe('Ayesha Khan');
    expect(linkedUser.passwordHash).toBe(original.passwordHash);
    expect(linkedUser.oauthIdentities).toHaveLength(1);
    expect(linkedUser.oauthIdentities[0]?.providerAccountId).toBe('google-existing-user');

    // The local password still works after linking.
    const passwordLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'ayesha@example.test',
      password: 'Correct-Horse-Battery-9',
    });
    expect(passwordLogin.status).toBe(200);
    expect(passwordLogin.body.data.requiresTwoFactor).toBe(false);

    // Returning provider identity signs in without creating another user.
    profile = {
      sub: 'google-existing-user',
      email: 'changed.address@gmail.test',
      email_verified: true,
      name: 'Updated Name',
    };
    const secondStart = await startOAuth(app, 'google');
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

    // Linking also verifies an existing local account whose e-mail was unverified.
    await request(app).post('/api/v1/auth/register').send({
      name: 'Unverified User',
      email: 'unverified@example.test',
      password: 'Another-Password-123',
    });
    profile = {
      sub: 'google-new-link',
      email: 'unverified@example.test',
      email_verified: true,
      name: 'Unverified User',
    };
    const thirdStart = await startOAuth(app, 'google');
    const verifiedViaProvider = await oauthCallback(
      app,
      'google',
      { code: 'verify-code', state: thirdStart.state },
      thirdStart.stateCookiePair
    );
    expect(verifiedViaProvider.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    const upgraded = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'unverified@example.test' },
      include: { oauthIdentities: true },
    });
    expect(upgraded.emailVerifiedAt).toBeInstanceOf(Date);
    expect(upgraded.oauthIdentities).toHaveLength(1);
  });

  it('rejects missing, forged, mismatched, and expired OAuth state and provider cancellations', async () => {
    const provider = createProviderFetch((url) => {
      if (url === googleTokenUrl) return jsonResponse({ access_token: 'should-not-be-called' });
      if (url === googleUserInfoUrl) {
        return jsonResponse({ sub: 'never', email: 'never@example.test', email_verified: true });
      }
      return jsonResponse({}, 500);
    });
    const testAuthSecret = 'oauth-state-test-secret-0123456789abcdef';
    const { app, config } = createAuthTestApp(database, {
      env: googleEnv({ AUTH_SECRET: testAuthSecret }),
      oauthFetch: provider.fn,
    });
    const errorRedirect = (code: string) => `${config.appUrl}/#/login?oauth_error=${code}`;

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

    const unknownCallback = await oauthCallback(app, 'github', { code: 'x', state: 'y' });
    expect(unknownCallback.status).toBe(302);
    expect(unknownCallback.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_PROVIDER_UNKNOWN`
    );

    const microsoftStart = await request(app).get('/api/v1/auth/oauth/microsoft');
    expect(microsoftStart.status).toBe(503);
    expect(microsoftStart.body.error.code).toBe('OAUTH_NOT_CONFIGURED');

    const microsoftCallback = await oauthCallback(app, 'microsoft', { code: 'x', state: 'y' });
    expect(microsoftCallback.status).toBe(302);
    expect(microsoftCallback.headers.location).toBe(
      `${config.appUrl}/#/login?oauth_error=OAUTH_NOT_CONFIGURED`
    );
    expect(provider.calls).toHaveLength(0);
  });

  it('handles provider failures and unverified provider e-mail without creating accounts', async () => {
    type ProviderMode =
      | 'token-error'
      | 'no-token'
      | 'userinfo-error'
      | 'unverified-email'
      | 'missing-email';
    const scenario: { mode: ProviderMode } = { mode: 'token-error' };
    const provider = createProviderFetch((url) => {
      const mode = scenario.mode;
      if (url === googleTokenUrl) {
        if (mode === 'token-error') {
          return jsonResponse({ error: 'invalid_grant', error_description: 'Bad code secret' }, 400);
        }
        if (mode === 'no-token') return jsonResponse({ token_type: 'Bearer' });
        return jsonResponse({ access_token: 'provider-access-token' });
      }
      if (url === googleUserInfoUrl) {
        if (mode === 'userinfo-error') return jsonResponse({ error: 'server_error' }, 503);
        if (mode === 'unverified-email') {
          return jsonResponse({
            sub: 'google-unverified',
            email: 'unverified@example.test',
            email_verified: false,
            name: 'Unverified',
          });
        }
        if (mode === 'missing-email') {
          return jsonResponse({ sub: 'google-no-email', email_verified: true, name: 'No Email' });
        }
        return jsonResponse({ sub: 'google-failure', email: 'failure@example.test', email_verified: true });
      }
      return jsonResponse({}, 500);
    });
    const { app, config } = createAuthTestApp(database, {
      env: googleEnv({
        OAUTH_GOOGLE_REDIRECT_URI: 'https://api.example.test/api/v1/auth/oauth/google/callback',
      }),
      oauthFetch: provider.fn,
    });
    const genericError = `${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`;

    const modes: ProviderMode[] = [
      'token-error',
      'no-token',
      'userinfo-error',
      'unverified-email',
      'missing-email',
    ];
    for (const currentMode of modes) {
      scenario.mode = currentMode;
      const start = await startOAuth(app, 'google');
      const callback = await oauthCallback(
        app,
        'google',
        { code: 'provider-code', state: start.state },
        start.stateCookiePair
      );
      expect(callback.status).toBe(302);
      expect(callback.headers.location).toBe(genericError);
      expect(setCookieText(callback)).toMatch(/aicms_oauth_state=;/);
      expect(cookieHeaderNamed(callback, 'aicms_session')).toBeUndefined();
      expect(JSON.stringify(callback.body)).not.toContain('Bad code secret');
    }

    expect(await database.prisma.user.count()).toBe(0);
    expect(await database.prisma.oAuthIdentity.count()).toBe(0);
    expect(await database.prisma.auditLog.count({ where: { action: { startsWith: 'OAUTH_' } } })).toBe(0);
  });

  it('supports Microsoft OAuth with tenant-specific endpoints', async () => {
    const tokenUrl = 'https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/token';
    const userInfoUrl = 'https://graph.microsoft.com/oidc/userinfo';
    const provider = createProviderFetch((url) => {
      if (url === tokenUrl) return jsonResponse({ access_token: 'microsoft-access-token' });
      if (url === userInfoUrl) {
        return jsonResponse({
          sub: 'microsoft-user-1',
          email: 'MS.User@Contoso.Test',
          email_verified: true,
          name: 'Microsoft User',
        });
      }
      return jsonResponse({}, 500);
    });
    const { app, config } = createAuthTestApp(database, {
      env: {
        OAUTH_MICROSOFT_CLIENT_ID: 'microsoft-client-id',
        OAUTH_MICROSOFT_CLIENT_SECRET: 'microsoft-client-secret',
        OAUTH_MICROSOFT_TENANT_ID: 'contoso.onmicrosoft.com',
      },
      oauthFetch: provider.fn,
    });

    const start = await startOAuth(app, 'microsoft');
    expect(start.location.origin).toBe('https://login.microsoftonline.com');
    expect(start.location.pathname).toBe('/contoso.onmicrosoft.com/oauth2/v2.0/authorize');
    expect(start.location.searchParams.get('client_id')).toBe('microsoft-client-id');
    expect(start.location.searchParams.get('scope')).toBe('openid email profile User.Read');
    expect(start.location.searchParams.get('response_mode')).toBe('query');

    const callback = await oauthCallback(
      app,
      'microsoft',
      { code: 'microsoft-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/login?oauth=success`);
    expect(provider.calls.map((call) => call.url)).toEqual([tokenUrl, userInfoUrl]);

    const user = await database.prisma.user.findUniqueOrThrow({
      where: { email: 'ms.user@contoso.test' },
      include: { oauthIdentities: true },
    });
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(user.oauthIdentities[0]).toMatchObject({
      provider: 'MICROSOFT',
      providerAccountId: 'microsoft-user-1',
    });
  });

  it('requires a second factor after OAuth sign-in for accounts with two-factor enabled', async () => {
    const provider = createProviderFetch((url) => {
      if (url === googleTokenUrl) return jsonResponse({ access_token: 'provider-access-token' });
      if (url === googleUserInfoUrl) {
        return jsonResponse({
          sub: 'google-two-factor',
          email: 'ayesha@example.test',
          email_verified: true,
          name: 'Ayesha Khan',
        });
      }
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
    const provider = createProviderFetch((url) => {
      if (url === googleTokenUrl) return jsonResponse({ access_token: 'provider-access-token' });
      if (url === googleUserInfoUrl) {
        return jsonResponse({
          sub: 'google-second-id',
          email: 'ayesha@example.test',
          email_verified: true,
          name: 'Ayesha Khan',
        });
      }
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
    const callback = await oauthCallback(
      app,
      'google',
      { code: 'second-identity-code', state: start.state },
      start.stateCookiePair
    );
    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(`${config.appUrl}/#/login?oauth_error=OAUTH_FAILED`);
    expect(cookieHeaderNamed(callback, 'aicms_session')).toBeUndefined();
    expect(await database.prisma.oAuthIdentity.count()).toBe(1);
  });
});
