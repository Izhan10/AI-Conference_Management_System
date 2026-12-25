import { describe, expect, it } from 'vitest';
import { ConfigurationError, loadConfig } from '../src/config/env.js';
import { testEnvironment } from './helpers/database.js';

describe('environment configuration', () => {
  it('applies safe development defaults', () => {
    const config = loadConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://aicms:aicms@localhost:5432/aicms',
    });

    expect(config.port).toBe(4000);
    expect(config.appOrigins).toEqual(['http://localhost:3000']);
    expect(config.trustProxy).toBe(false);
    expect(config.rateLimitMax).toBe(300);
    expect(config.jsonBodyLimit).toBe('1mb');
    expect(config.requireEmailVerification).toBe(true);
    expect(loadConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://aicms:aicms@localhost:5432/aicms',
      REQUIRE_EMAIL_VERIFICATION: 'false',
    }).requireEmailVerification).toBe(false);
  });

  it('normalizes multiple comma-separated origins', () => {
    const config = loadConfig(
      testEnvironment({ APP_ORIGIN: 'http://localhost:3000/, https://app.example.test/' })
    );

    expect(config.appOrigins).toEqual(['http://localhost:3000', 'https://app.example.test']);
  });

  it('accepts explicit proxy hops and rejects permissive true', () => {
    expect(loadConfig(testEnvironment({ TRUST_PROXY: '2' })).trustProxy).toBe(2);
    expect(loadConfig(testEnvironment({ TRUST_PROXY: 'false' })).trustProxy).toBe(false);
    expect(() => loadConfig(testEnvironment({ TRUST_PROXY: 'true' }))).toThrow(/TRUST_PROXY/);
  });

  it('requires a PostgreSQL URL and never echoes its value', () => {
    let caught: unknown;
    try {
      loadConfig(
        testEnvironment({
          DATABASE_URL: 'mysql://admin:super-secret-password@db.internal/aicms',
        })
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConfigurationError);
    expect((caught as Error).message).toContain('DATABASE_URL');
    expect((caught as Error).message).not.toContain('super-secret-password');
  });

  it('requires APP_ORIGIN in production', () => {
    const env = testEnvironment({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://db.internal/aicms' });
    delete env.APP_ORIGIN;

    expect(() => loadConfig(env)).toThrow(/APP_ORIGIN is required in production/);
  });

  it('requires HTTPS origins in production', () => {
    expect(() =>
      loadConfig(testEnvironment({ NODE_ENV: 'production', APP_ORIGIN: 'http://aicms.example.test' }))
    ).toThrow(/must use https in production/);
  });

  it('rejects origins with paths, credentials, or wildcards', () => {
    expect(() =>
      loadConfig(testEnvironment({ APP_ORIGIN: 'https://aicms.example.test/app' }))
    ).toThrow(/origin without a path/);
    expect(() =>
      loadConfig(testEnvironment({ APP_ORIGIN: 'https://user:pass@aicms.example.test' }))
    ).toThrow(/must not contain credentials/);
    expect(() => loadConfig(testEnvironment({ APP_ORIGIN: '*' }))).toThrow(/valid absolute URL/);
  });

  it('rejects invalid ports and body limits', () => {
    expect(() => loadConfig(testEnvironment({ PORT: '70000' }))).toThrow(/PORT/);
    expect(() => loadConfig(testEnvironment({ JSON_BODY_LIMIT: 'unlimited' }))).toThrow(
      /JSON_BODY_LIMIT/
    );
  });

  describe('production authentication requirements', () => {
    const productionEnv = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv =>
      testEnvironment({
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://app.example.test',
        DATABASE_URL: 'postgresql://aicms:db-password@db.example.test:5432/aicms',
        AUTH_SECRET: 's'.repeat(48),
        TWO_FACTOR_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64url'),
        MAIL_TRANSPORT: 'smtp',
        SMTP_URL: 'smtps://mailer:smtp-password@smtp.example.test:465',
        ...overrides,
      });

    it('loads a valid production configuration and requires e-mail verification', () => {
      const config = loadConfig(productionEnv());

      expect(config.isProduction).toBe(true);
      expect(config.requireEmailVerification).toBe(true);
      expect(config.authSecret).toHaveLength(48);
      expect(config.twoFactorEncryptionKey).toHaveLength(32);
      expect(config.mailTransport).toBe('smtp');
      expect(config.appUrl).toBe('https://app.example.test');
      expect(config.oauth).toEqual({ google: null, microsoft: null });
    });

    it('does not allow e-mail verification to be disabled in production', () => {
      expect(() => loadConfig(productionEnv({ REQUIRE_EMAIL_VERIFICATION: 'false' }))).toThrow(
        /REQUIRE_EMAIL_VERIFICATION cannot be false in production/
      );
    });

    it('requires strong auth secrets without echoing their values', () => {
      const missing = productionEnv();
      delete missing.AUTH_SECRET;
      expect(() => loadConfig(missing)).toThrow(/AUTH_SECRET is required in production/);

      expect(() => loadConfig(productionEnv({ AUTH_SECRET: 'too-short-secret' }))).toThrow(
        /AUTH_SECRET must be at least 32 characters/
      );

      const badKey = productionEnv({ TWO_FACTOR_ENCRYPTION_KEY: 'not-a-valid-key' });
      expect(() => loadConfig(badKey)).toThrow(/TWO_FACTOR_ENCRYPTION_KEY/);

      const missingKey = productionEnv();
      delete missingKey.TWO_FACTOR_ENCRYPTION_KEY;
      expect(() => loadConfig(missingKey)).toThrow(/TWO_FACTOR_ENCRYPTION_KEY is required/);
    });

    it('accepts hex and standard base64 two-factor keys', () => {
      const raw = Buffer.alloc(32, 0xab);
      const hex = loadConfig(productionEnv({ TWO_FACTOR_ENCRYPTION_KEY: raw.toString('hex') }));
      expect(hex.twoFactorEncryptionKey.equals(raw)).toBe(true);

      // Find a key whose standard base64 encoding includes + or /.
      const withSymbols = Buffer.from(Array.from({ length: 32 }, (_, index) => 0xfb - index));
      const standard = withSymbols.toString('base64');
      expect(standard).toMatch(/[+/]/);
      const decoded = loadConfig(productionEnv({ TWO_FACTOR_ENCRYPTION_KEY: standard }));
      expect(decoded.twoFactorEncryptionKey.equals(withSymbols)).toBe(true);

      const urlSafe = Buffer.alloc(32, 0xcd).toString('base64url');
      expect(loadConfig(productionEnv({ TWO_FACTOR_ENCRYPTION_KEY: urlSafe })).twoFactorEncryptionKey)
        .toEqual(Buffer.alloc(32, 0xcd));
    });

    it('requires SMTP delivery in production', () => {
      expect(() => loadConfig(productionEnv({ MAIL_TRANSPORT: 'file' }))).toThrow(
        /MAIL_TRANSPORT must be "smtp" in production/
      );
      const disabled = productionEnv();
      delete disabled.MAIL_TRANSPORT;
      expect(() => loadConfig(disabled)).toThrow(/MAIL_TRANSPORT must be "smtp" in production/);

      const noSmtpUrl = productionEnv();
      delete noSmtpUrl.SMTP_URL;
      expect(() => loadConfig(noSmtpUrl)).toThrow(/SMTP_URL is required/);

      let caught: unknown;
      try {
        loadConfig(productionEnv({ SMTP_URL: 'http://user:smtp-password@smtp.example.test' }));
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ConfigurationError);
      expect((caught as Error).message).toMatch(/SMTP_URL must use smtp/);
      expect((caught as Error).message).not.toContain('smtp-password');
    });

    it('requires HTTPS URLs in production', () => {
      expect(() => loadConfig(productionEnv({ APP_URL: 'http://app.example.test' }))).toThrow(
        /APP_URL must use https in production/
      );
      expect(() => loadConfig(productionEnv({ API_PUBLIC_URL: 'http://api.example.test' }))).toThrow(
        /API_PUBLIC_URL must use https in production/
      );
      expect(() =>
        loadConfig(
          productionEnv({
            OAUTH_GOOGLE_CLIENT_ID: 'client-id',
            OAUTH_GOOGLE_CLIENT_SECRET: 'client-secret',
            OAUTH_GOOGLE_REDIRECT_URI: 'http://api.example.test/api/v1/auth/oauth/google/callback',
          })
        )
      ).toThrow(/OAUTH_GOOGLE_REDIRECT_URI must use https in production/);
    });

    it('derives OAuth callbacks from API_PUBLIC_URL and validates partial provider config', () => {
      const config = loadConfig(
        productionEnv({
          API_PUBLIC_URL: 'https://api.example.test/',
          OAUTH_GOOGLE_CLIENT_ID: 'google-client',
          OAUTH_GOOGLE_CLIENT_SECRET: 'google-secret',
          OAUTH_MICROSOFT_CLIENT_ID: 'ms-client',
          OAUTH_MICROSOFT_CLIENT_SECRET: 'ms-secret',
          OAUTH_MICROSOFT_TENANT_ID: 'organizations',
        })
      );

      expect(config.oauth.google).toEqual({
        clientId: 'google-client',
        clientSecret: 'google-secret',
        redirectUri: 'https://api.example.test/api/v1/auth/oauth/google/callback',
      });
      expect(config.oauth.microsoft).toEqual({
        clientId: 'ms-client',
        clientSecret: 'ms-secret',
        redirectUri: 'https://api.example.test/api/v1/auth/oauth/microsoft/callback',
        tenantId: 'organizations',
      });

      expect(() =>
        loadConfig(productionEnv({ OAUTH_GOOGLE_CLIENT_ID: 'only-client-id' }))
      ).toThrow(/OAUTH_GOOGLE_CLIENT_ID and OAUTH_GOOGLE_CLIENT_SECRET are both required/);

      expect(() =>
        loadConfig(
          productionEnv({
            OAUTH_MICROSOFT_CLIENT_ID: 'ms-client',
            OAUTH_MICROSOFT_CLIENT_SECRET: 'ms-secret',
            API_PUBLIC_URL: 'https://api.example.test',
            OAUTH_MICROSOFT_TENANT_ID: 'bad tenant/value',
          })
        )
      ).toThrow(/OAUTH_MICROSOFT_TENANT_ID/);
    });

    it('keeps the scoped OAuth state cookie free of the __Host- prefix', () => {
      const config = loadConfig(productionEnv({ SESSION_COOKIE_NAME: '__Host-aicms_session' }));

      expect(config.cookieNames).toEqual({
        session: '__Host-aicms_session',
        csrf: '__Host-aicms_csrf',
        twoFactor: '__Host-aicms_2fa',
        oauthState: 'aicms_oauth_state',
      });
    });
  });
});
