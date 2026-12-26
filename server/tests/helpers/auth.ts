import pino from 'pino';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/config/logger.js';
import type { AppConfig } from '../../src/config/env.js';
import type { Mailer, MailMessage, SentMail } from '../../src/services/mailer.js';
import { testConfig, type TestDatabase } from './database.js';

export class CaptureMailer implements Mailer {
  readonly messages: Array<MailMessage & { providerMessageId: string }> = [];
  private counter = 0;
  failNext = false;

  async send(message: MailMessage): Promise<SentMail> {
    if (this.failNext) {
      this.failNext = false;
      const error = new Error('Simulated transport failure with smtp://user:secret@mail');
      error.name = 'MailDeliveryError';
      throw error;
    }
    this.counter += 1;
    const providerMessageId = `capture:${this.counter}`;
    this.messages.push({ ...message, providerMessageId });
    return { providerMessageId };
  }

  lastTo(email: string) {
    return [...this.messages].reverse().find((message) => message.to === email);
  }
}

export interface AuthTestApp {
  app: Express;
  config: AppConfig;
  mailer: CaptureMailer;
  logger: pino.Logger;
}

export const createAuthTestApp = (
  database: TestDatabase,
  options: {
    env?: NodeJS.ProcessEnv;
    mailer?: CaptureMailer;
    oauthFetch?: typeof fetch;
  } = {}
): AuthTestApp => {
  const config = testConfig({
    DATABASE_URL: database.databaseUrl,
    ...options.env,
  });
  const logger = createLogger({ logLevel: 'silent', isProduction: false });
  const mailer = options.mailer ?? new CaptureMailer();
  const app = createApp({
    config,
    logger,
    prisma: database.prisma,
    mailer,
    oauthFetch: options.oauthFetch,
    checkDatabase: async () => {},
  });
  return { app, config, mailer, logger };
};

export interface AgentState {
  cookies: Record<string, string>;
}

export const extractTokenFromMessage = (text: string, route: 'reset-password'): string => {
  const pattern = new RegExp(`/#/${route}\\?token=([A-Za-z0-9_-]+)`);
  const match = text.match(pattern);
  if (!match?.[1]) {
    throw new Error(`Token link for ${route} not found in captured e-mail.`);
  }
  return match[1];
};

export const extractOtpFromMessage = (text: string): string => {
  const match = text.match(/^\s*(\d{6})\s*$/m);
  if (!match?.[1]) {
    throw new Error('Six-digit verification code not found in captured e-mail.');
  }
  return match[1];
};

export const updateCookieJar = (state: AgentState, setCookie: string[] | string | undefined): void => {
  if (!setCookie) return;
  const headers = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const header of headers) {
    const [pair] = header.split(';');
    if (!pair) continue;
    const index = pair.indexOf('=');
    if (index === -1) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (/max-age=0/i.test(header) || /expires=thu, 01 jan 1970/i.test(header)) {
      delete state.cookies[name];
    } else if (value !== '') {
      state.cookies[name] = value;
    }
  }
};

export const cookieHeader = (state: AgentState): string =>
  Object.entries(state.cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');

type AgentResponse = request.Response;

export interface AuthAgent {
  state: AgentState;
  getCsrf: () => string | undefined;
  get: (path: string) => Promise<AgentResponse>;
  post: (path: string, body?: unknown) => Promise<AgentResponse>;
  patch: (path: string, body?: unknown) => Promise<AgentResponse>;
  delete: (path: string) => Promise<AgentResponse>;
  csrfPost: (path: string, body?: unknown) => Promise<AgentResponse>;
  csrfPut: (path: string, body?: unknown) => Promise<AgentResponse>;
  csrfPatch: (path: string, body?: unknown) => Promise<AgentResponse>;
  csrfDelete: (path: string) => Promise<AgentResponse>;
}

/**
 * Minimal cookie-jar client. Supertest requests are independent, so cookies
 * are copied manually from Set-Cookie headers to emulate a browser.
 */
export const createAgent = (app: Express, config: AppConfig, initial?: AgentState): AuthAgent => {
  const state: AgentState = initial ?? { cookies: {} };
  const withCookies = (test: request.Test): request.Test => {
    const withUserAgent = test.set('User-Agent', 'AicmsTestAgent/1.0');
    const header = cookieHeader(state);
    return header ? withUserAgent.set('Cookie', header) : withUserAgent;
  };
  const run = (test: request.Test): Promise<AgentResponse> =>
    test.then((response) => {
      updateCookieJar(state, response.headers['set-cookie']);
      return response;
    });

  const agent: AuthAgent = {
    state,
    getCsrf: () => state.cookies[config.cookieNames.csrf],
    get: (path) => run(withCookies(request(app).get(path))),
    post: (path, body) => run(withCookies(request(app).post(path).send(body as object))),
    patch: (path, body) => run(withCookies(request(app).patch(path).send(body as object))),
    delete: (path) => run(withCookies(request(app).delete(path))),
    csrfPost: (path, body) =>
      run(
        withCookies(
          request(app)
            .post(path)
            .set('X-CSRF-Token', state.cookies[config.cookieNames.csrf] ?? '')
            .send(body as object)
        )
      ),
    csrfPut: (path, body) =>
      run(
        withCookies(
          request(app)
            .put(path)
            .set('X-CSRF-Token', state.cookies[config.cookieNames.csrf] ?? '')
            .send(body as object)
        )
      ),
    csrfPatch: (path, body) =>
      run(
        withCookies(
          request(app)
            .patch(path)
            .set('X-CSRF-Token', state.cookies[config.cookieNames.csrf] ?? '')
            .send(body as object)
        )
      ),
    csrfDelete: (path) =>
      run(
        withCookies(
          request(app)
            .delete(path)
            .set('X-CSRF-Token', state.cookies[config.cookieNames.csrf] ?? '')
        )
      ),
  };
  return agent;
};

export const registerAndVerify = async (
  app: Express,
  mailer: CaptureMailer,
  user: { name: string; email: string; password: string; affiliation?: string }
): Promise<string> => {
  const register = await request(app).post('/api/v1/auth/register').send({
    name: user.name,
    email: user.email,
    password: user.password,
    affiliation: user.affiliation ?? 'Test University',
    country: 'Pakistan',
  });
  if (register.status !== 201) {
    throw new Error(`Registration failed with ${register.status}: ${JSON.stringify(register.body)}`);
  }
  const message = mailer.lastTo(user.email);
  if (!message) throw new Error('Verification e-mail was not captured.');
  const code = extractOtpFromMessage(message.text);
  const verified = await request(app)
    .post('/api/v1/auth/email/verify')
    .send({ email: user.email, code });
  if (verified.status !== 200) {
    throw new Error(`Verification failed with ${verified.status}: ${JSON.stringify(verified.body)}`);
  }
  return code;
};
