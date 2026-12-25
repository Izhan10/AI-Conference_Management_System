import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pino from 'pino';
import request from 'supertest';
import { createApp } from '../src/http/app.js';
import { createLogger } from '../src/config/logger.js';
import { isLoopbackRequest } from '../src/http/routes/mailOutbox.js';
import { testConfig } from './helpers/database.js';

const makeApp = (overrides: NodeJS.ProcessEnv = {}, checkDatabase = vi.fn(async () => {})) => {
  const config = testConfig(overrides);
  const app = createApp({
    config,
    logger: createLogger(config),
    checkDatabase,
  });
  return { app, checkDatabase };
};

describe('HTTP foundation', () => {
  it('reports liveness and API metadata', async () => {
    const { app } = makeApp();

    const live = await request(app).get('/api/v1/health/live');
    expect(live.status).toBe(200);
    expect(live.body.data).toMatchObject({ status: 'ok', service: 'aicms-api', version: '0.1.0' });

    const info = await request(app).get('/api/v1');
    expect(info.status).toBe(200);
    expect(info.body.data.endpoints.ready).toBe('/api/v1/health/ready');
  });

  it('reports readiness through the injected database probe', async () => {
    const { app, checkDatabase } = makeApp();

    const ready = await request(app).get('/api/v1/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data).toMatchObject({ status: 'ready', database: 'reachable' });
    expect(checkDatabase).toHaveBeenCalledTimes(1);
  });

  it('returns a sanitized 503 when the database probe fails', async () => {
    const { app } = makeApp({}, vi.fn(async () => {
      throw new Error('connect ECONNREFUSED postgres://admin:leaked-secret@db/aicms');
    }));

    const response = await request(app).get('/api/v1/health/ready');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('DATABASE_UNAVAILABLE');
    expect(response.body.error.message).not.toContain('leaked-secret');
    expect(JSON.stringify(response.body)).not.toContain('ECONNREFUSED');
  });

  it('applies security headers and hides Express', async () => {
    const { app } = makeApp();
    const response = await request(app).get('/api/v1/health/live');

    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('preserves a valid request ID and replaces an unsafe one', async () => {
    const { app } = makeApp();

    const preserved = await request(app)
      .get('/api/v1/health/live')
      .set('X-Request-Id', 'trace-123.abc');
    expect(preserved.headers['x-request-id']).toBe('trace-123.abc');

    const replaced = await request(app)
      .get('/api/v1/health/live')
      .set('X-Request-Id', 'bad id/with spaces');
    expect(replaced.headers['x-request-id']).not.toBe('bad id/with spaces');
    expect(replaced.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
  });

  it('returns the standard error envelope for unknown routes', async () => {
    const { app } = makeApp();
    const response = await request(app).get('/api/v1/not-a-route').set('X-Request-Id', 'missing-1');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: 'No API route matches GET /api/v1/not-a-route.',
        requestId: 'missing-1',
      },
    });
  });

  it('handles malformed JSON as a structured 400', async () => {
    const { app } = makeApp();
    const response = await request(app)
      .post('/api/v1/health/live')
      .set('Content-Type', 'application/json')
      .send('{"unterminated":');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_REQUEST_BODY');
    expect(response.body.error.requestId).toBeTruthy();
  });

  it('rejects oversized JSON bodies with 413', async () => {
    const { app } = makeApp({ JSON_BODY_LIMIT: '1kb' });
    const response = await request(app)
      .post('/api/v1/health/live')
      .send({ padding: 'x'.repeat(3_000) });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('allows configured origins and rejects unlisted browser origins', async () => {
    const { app } = makeApp();

    const allowed = await request(app)
      .get('/api/v1/health/live')
      .set('Origin', 'http://localhost:3000');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app)
      .get('/api/v1/health/live')
      .set('Origin', 'https://attacker.example');
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('CORS_ORIGIN_DENIED');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    const preflight = await request(app)
      .options('/api/v1/health/live')
      .set('Origin', 'http://localhost:3000')
      .set('Access-Control-Request-Method', 'GET');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  it('enforces the baseline API rate limit', async () => {
    const { app } = makeApp({ RATE_LIMIT_MAX: '2' });

    expect((await request(app).get('/api/v1/health/live')).status).toBe(200);
    expect((await request(app).get('/api/v1/health/live')).status).toBe(200);

    const limited = await request(app).get('/api/v1/health/live');
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('lists file-transport outbox messages newest first', async () => {
    const outbox = await mkdtemp(path.join(tmpdir(), 'aicms-outbox-'));
    try {
      await writeFile(
        path.join(outbox, 'older.json'),
        JSON.stringify({
          to: 'older@example.test',
          subject: 'Older message',
          text: 'Older body',
          createdAt: '2026-01-01T10:00:00.000Z',
        })
      );
      await writeFile(
        path.join(outbox, 'newer.json'),
        JSON.stringify({
          to: 'newer@example.test',
          subject: 'Newer message',
          text: 'Verify at https://app.example.test/#/verify-email?token=abc123',
          createdAt: '2026-01-02T10:00:00.000Z',
        })
      );
      await writeFile(path.join(outbox, 'notes.txt'), 'ignored');
      await writeFile(path.join(outbox, 'broken.json'), '{not json');

      const { app } = makeApp({ MAIL_OUTBOX_DIR: outbox });
      const response = await request(app).get('/api/v1/dev/mail-outbox');

      expect(response.status).toBe(200);
      expect(response.body.data.messages).toHaveLength(2);
      expect(response.body.data.messages.map((m: { subject: string }) => m.subject)).toEqual([
        'Newer message',
        'Older message',
      ]);
      expect(response.body.data.messages[0]).toMatchObject({
        to: 'newer@example.test',
        body: 'Verify at https://app.example.test/#/verify-email?token=abc123',
        date: '2026-01-02T10:00:00.000Z',
      });
    } finally {
      await rm(outbox, { recursive: true, force: true });
    }
  });

  it('returns an empty outbox list when the outbox directory does not exist', async () => {
    const { app } = makeApp({
      MAIL_OUTBOX_DIR: path.join(tmpdir(), `aicms-missing-outbox-${Date.now()}`),
    });
    const response = await request(app).get('/api/v1/dev/mail-outbox');
    expect(response.status).toBe(200);
    expect(response.body.data.messages).toEqual([]);
  });

  it('does not expose the outbox endpoint with the SMTP transport', async () => {
    const { app } = makeApp({
      MAIL_TRANSPORT: 'smtp',
      SMTP_URL: 'smtp://mailer:smtp-secret@smtp.example.test:25',
    });
    const response = await request(app).get('/api/v1/dev/mail-outbox');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('does not expose the outbox endpoint in production', async () => {
    const { app } = makeApp({
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://app.example.test',
      AUTH_SECRET: 's'.repeat(48),
      TWO_FACTOR_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
      MAIL_TRANSPORT: 'smtp',
      SMTP_URL: 'smtps://mailer:smtp-secret@smtp.example.test:465',
    });
    const response = await request(app).get('/api/v1/dev/mail-outbox');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('only treats loopback addresses as local outbox callers', () => {
    const withAddress = (remoteAddress?: string) =>
      ({ socket: { remoteAddress } }) as unknown as Parameters<typeof isLoopbackRequest>[0];

    expect(isLoopbackRequest(withAddress('127.0.0.1'))).toBe(true);
    expect(isLoopbackRequest(withAddress('::1'))).toBe(true);
    expect(isLoopbackRequest(withAddress('::ffff:127.0.0.1'))).toBe(true);
    expect(isLoopbackRequest(withAddress('203.0.113.5'))).toBe(false);
    expect(isLoopbackRequest(withAddress(undefined))).toBe(false);
  });

  it('never writes secrets, headers, query strings, or raw error messages to logs', async () => {
    const logs: string[] = [];
    const logger = pino(
      { level: 'info' },
      {
        write(chunk: string) {
          logs.push(chunk);
        },
      }
    );
    const config = testConfig();
    const app = createApp({
      config,
      logger,
      checkDatabase: vi.fn(async () => {
        const error = new Error('postgres://admin:log-secret@db.internal/aicms') as Error & {
          code?: string;
        };
        error.code = 'ECONNREFUSED';
        throw error;
      }),
    });

    const response = await request(app)
      .get('/api/v1/health/ready?token=query-secret')
      .set('Authorization', 'Bearer header-secret')
      .set('Cookie', 'session=cookie-secret')
      .set('X-Request-Id', 'redaction-check');

    await new Promise((resolve) => setImmediate(resolve));

    expect(response.status).toBe(503);
    const output = logs.join('');
    expect(output).toContain('redaction-check');
    expect(output).toContain('ECONNREFUSED');
    for (const secret of ['log-secret', 'query-secret', 'header-secret', 'cookie-secret']) {
      expect(output).not.toContain(secret);
    }
    expect(output).not.toContain('postgres://');
  });
});
