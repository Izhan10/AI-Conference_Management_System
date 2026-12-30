import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';

const DEV_AUTH_SECRET = 'aicms-local-development-auth-secret-do-not-use-in-production';
const DEV_TWO_FACTOR_KEY_SOURCE =
  'aicms-local-development-two-factor-key-do-not-use-in-production';

// Paper submissions carry an original and an anonymized PDF in one JSON body.
// Both are base64-encoded and bounded by the 50 MiB per-file upload schema.
const MAX_PAPER_PDF_BYTES = 50 * 1024 * 1024;
const base64Bytes = (bytes: number): number => Math.ceil(bytes / 3) * 4;
const PAPER_JSON_BODY_LIMIT_BYTES =
  base64Bytes(MAX_PAPER_PDF_BYTES) * 2 + 1024 * 1024;

const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().optional()
);

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required.'),
  APP_ORIGIN: z.string().optional(),
  APP_URL: optionalString,
  API_PUBLIC_URL: optionalString,
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  // A permissive `true` is rejected so Express rate limiting cannot be bypassed
  // by spoofing X-Forwarded-For. Use the number of trusted proxy hops instead.
  TRUST_PROXY: z
    .string()
    .regex(/^(false|[1-9]\d?)$/, 'TRUST_PROXY must be false or a proxy hop count (1-99).')
    .default('false'),
  STORAGE_ROOT: z.string().min(1).default('./storage'),
  // Optional S3-compatible bucket (Neon Object Storage) for paper files in
  // serverless deployments without a durable local filesystem.
  STORAGE_BUCKET: optionalString,
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1_000).max(86_400_000).default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(300),
  JSON_BODY_LIMIT: z
    .string()
    .regex(/^\d+(kb|mb)$/i, 'JSON_BODY_LIMIT must look like 256kb or 1mb.')
    .default('1mb'),

  // Authentication
  REQUIRE_EMAIL_VERIFICATION: z.enum(['true', 'false']).default('true'),
  // Development-only user switcher (never available in production).
  ENABLE_DEV_SWITCHER: z.enum(['true', 'false']).default('false'),
  // Allow the switcher behind a hosted demo origin, limited to the seeded
  // @aicms.local test accounts. Requires ENABLE_DEV_SWITCHER=true.
  DEV_SWITCHER_ALLOW_REMOTE: z.enum(['true', 'false']).default('false'),
  AUTH_SECRET: optionalString,
  TWO_FACTOR_ENCRYPTION_KEY: optionalString,
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(8_760).default(336),
  SESSION_COOKIE_NAME: z
    .string()
    .regex(
      /^(?:__Host-)?[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/,
      'SESSION_COOKIE_NAME must be a safe cookie name (optionally __Host- prefixed).'
    )
    .default('aicms_session'),

  // Transactional e-mail
  MAIL_TRANSPORT: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.enum(['file', 'smtp', 'disabled']).optional()
  ),
  MAIL_OUTBOX_DIR: z.string().min(1).default('./.mail-outbox'),
  MAIL_FROM: z.string().min(3).max(320).default('AICMS <no-reply@aicms.local>'),
  SMTP_URL: optionalString,

  // OAuth providers
  OAUTH_GOOGLE_CLIENT_ID: optionalString,
  OAUTH_GOOGLE_CLIENT_SECRET: optionalString,
  OAUTH_GOOGLE_REDIRECT_URI: optionalString,
  OAUTH_MICROSOFT_CLIENT_ID: optionalString,
  OAUTH_MICROSOFT_CLIENT_SECRET: optionalString,
  OAUTH_MICROSOFT_REDIRECT_URI: optionalString,
  OAUTH_MICROSOFT_TENANT_ID: optionalString,
});

export type LogLevel = z.infer<typeof rawEnvSchema>['LOG_LEVEL'];

export interface OAuthProviderConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tenantId?: string;
}

export interface CookieNames {
  session: string;
  csrf: string;
  twoFactor: string;
  oauthState: string;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  databaseUrl: string;
  appOrigins: string[];
  appUrl: string;
  apiPublicUrl: string;
  logLevel: LogLevel;
  trustProxy: false | number;
  storageRoot: string;
  storageBucket?: string;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  jsonBodyLimit: string;
  paperJsonBodyLimit: number;
  authSecret: string;
  requireEmailVerification: boolean;
  enableDevSwitcher: boolean;
  devSwitcherAllowRemote: boolean;
  twoFactorEncryptionKey: Buffer;
  sessionTtlHours: number;
  sessionCookieName: string;
  cookieNames: CookieNames;
  mailTransport: 'file' | 'smtp' | 'disabled';
  mailOutboxDir: string;
  mailFrom: string;
  smtpUrl?: string;
  oauth: {
    google: OAuthProviderConfig | null;
    microsoft: OAuthProviderConfig | null;
  };
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

const parseOrigin = (value: string, label: string): string => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConfigurationError(`${label} must be a valid absolute URL.`);
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigurationError(`${label} must use http or https.`);
  }
  if (url.username || url.password) {
    throw new ConfigurationError(`${label} must not contain credentials.`);
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    throw new ConfigurationError(`${label} must be an origin without a path, query, or fragment.`);
  }

  return url.origin;
};

const parseBaseUrl = (value: string, label: string): string => {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new ConfigurationError(`${label} must be a valid absolute URL.`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigurationError(`${label} must use http or https.`);
  }
  if (url.username || url.password) {
    throw new ConfigurationError(`${label} must not contain credentials.`);
  }
  if (url.search || url.hash) {
    throw new ConfigurationError(`${label} must not contain a query string or fragment.`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
};

const parseDatabaseUrl = (value: string): string => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigurationError('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new ConfigurationError('DATABASE_URL must use the postgres or postgresql protocol.');
  }
  if (!url.hostname) {
    throw new ConfigurationError('DATABASE_URL must include a database host.');
  }
  return value;
};

const decodeEncryptionKey = (value: string): Buffer => {
  const trimmed = value.trim();
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, 'hex');
  } else if (/^[A-Za-z0-9+/_-]+=*$/.test(trimmed)) {
    // Accept base64url and standard base64 encodings of a 32-byte key.
    key = Buffer.from(trimmed, 'base64url');
    if (key.length !== 32 && /[+/]/.test(trimmed)) {
      key = Buffer.from(trimmed, 'base64');
    }
  }
  if (!key || key.length !== 32) {
    throw new ConfigurationError(
      'TWO_FACTOR_ENCRYPTION_KEY must be exactly 32 bytes encoded as hex or base64url.'
    );
  }
  return key;
};

const buildCookieNames = (sessionCookieName: string): CookieNames => {
  const prefix = sessionCookieName.startsWith('__Host-') ? '__Host-' : '';
  return {
    session: sessionCookieName,
    csrf: `${prefix}aicms_csrf`,
    twoFactor: `${prefix}aicms_2fa`,
    // Scoped to /api/v1/auth/oauth, so it never carries the __Host- prefix,
    // which browsers require to be paired with Path=/.
    oauthState: 'aicms_oauth_state',
  };
};

const looksLikeMailbox = (value: string): boolean => {
  if (/[\r\n]/.test(value)) return false;
  const match = value.match(/<([^<>]+)>$/);
  const address = (match?.[1] ?? value).trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
};

const resolveOAuthProvider = (
  label: 'GOOGLE' | 'MICROSOFT',
  values: { clientId?: string; clientSecret?: string; redirectUri?: string; tenantId?: string },
  apiPublicUrl: string | undefined,
  production: boolean
): OAuthProviderConfig | null => {
  const configured = Boolean(values.clientId || values.clientSecret || values.redirectUri);
  if (!configured) return null;

  if (!values.clientId || !values.clientSecret) {
    throw new ConfigurationError(
      `OAUTH_${label}_CLIENT_ID and OAUTH_${label}_CLIENT_SECRET are both required when configuring ${label} OAuth.`
    );
  }

  let redirectUri = values.redirectUri;
  if (!redirectUri) {
    if (!apiPublicUrl) {
      throw new ConfigurationError(
        `OAUTH_${label}_REDIRECT_URI is required unless API_PUBLIC_URL is configured.`
      );
    }
    redirectUri = `${apiPublicUrl}/api/v1/auth/oauth/${label.toLowerCase()}/callback`;
  }

  let redirectUrl: URL;
  try {
    redirectUrl = new URL(redirectUri);
  } catch {
    throw new ConfigurationError(`OAUTH_${label}_REDIRECT_URI must be a valid absolute URL.`);
  }
  if (redirectUrl.protocol !== 'http:' && redirectUrl.protocol !== 'https:') {
    throw new ConfigurationError(`OAUTH_${label}_REDIRECT_URI must use http or https.`);
  }
  if (redirectUrl.username || redirectUrl.password) {
    throw new ConfigurationError(`OAUTH_${label}_REDIRECT_URI must not contain credentials.`);
  }
  if (production && redirectUrl.protocol !== 'https:') {
    throw new ConfigurationError(`OAUTH_${label}_REDIRECT_URI must use https in production.`);
  }

  if (label === 'MICROSOFT') {
    const tenantId = values.tenantId ?? 'common';
    if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,99}$/.test(tenantId)) {
      throw new ConfigurationError(
        'OAUTH_MICROSOFT_TENANT_ID must be a tenant id, domain, "common", or "organizations".'
      );
    }
    return {
      clientId: values.clientId,
      clientSecret: values.clientSecret,
      redirectUri,
      tenantId,
    };
  }

  return {
    clientId: values.clientId,
    clientSecret: values.clientSecret,
    redirectUri,
  };
};

const formatZodIssues = (error: z.ZodError): string =>
  error.issues
    .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
    .join('; ');

/**
 * Validates configuration without ever including the invalid values in the
 * thrown error. This prevents accidental logging of database passwords.
 */
export const loadConfig = (source: NodeJS.ProcessEnv = process.env): AppConfig => {
  const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new ConfigurationError(`Invalid environment configuration: ${formatZodIssues(parsed.error)}`);
  }

  const env = parsed.data;
  const production = env.NODE_ENV === 'production';
  if (production && env.REQUIRE_EMAIL_VERIFICATION === 'false') {
    throw new ConfigurationError('REQUIRE_EMAIL_VERIFICATION cannot be false in production.');
  }
  const databaseUrl = parseDatabaseUrl(env.DATABASE_URL);

  const originValues =
    env.APP_ORIGIN !== undefined && env.APP_ORIGIN.trim() !== ''
      ? env.APP_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
      : production
        ? []
        : ['http://localhost:3000'];

  if (production && originValues.length === 0) {
    throw new ConfigurationError('APP_ORIGIN is required in production.');
  }

  const appOrigins = Array.from(
    new Set(originValues.map((origin) => parseOrigin(origin, 'APP_ORIGIN')))
  );

  if (production && appOrigins.some((origin) => !origin.startsWith('https://'))) {
    throw new ConfigurationError('APP_ORIGIN must use https in production.');
  }

  const appUrl = env.APP_URL
    ? parseBaseUrl(env.APP_URL, 'APP_URL')
    : (appOrigins[0] as string);
  if (production && !appUrl.startsWith('https://')) {
    throw new ConfigurationError('APP_URL must use https in production.');
  }

  const apiPublicUrl = env.API_PUBLIC_URL
    ? parseBaseUrl(env.API_PUBLIC_URL, 'API_PUBLIC_URL')
    : production
      ? undefined
      : `http://localhost:${env.PORT}`;
  if (production && apiPublicUrl && !apiPublicUrl.startsWith('https://')) {
    throw new ConfigurationError('API_PUBLIC_URL must use https in production.');
  }

  let authSecret: string;
  if (env.AUTH_SECRET !== undefined) {
    if (env.AUTH_SECRET.length < 32) {
      throw new ConfigurationError('AUTH_SECRET must be at least 32 characters long.');
    }
    authSecret = env.AUTH_SECRET;
  } else if (production) {
    throw new ConfigurationError('AUTH_SECRET is required in production.');
  } else {
    authSecret = DEV_AUTH_SECRET;
  }

  let twoFactorEncryptionKey: Buffer;
  if (env.TWO_FACTOR_ENCRYPTION_KEY !== undefined) {
    twoFactorEncryptionKey = decodeEncryptionKey(env.TWO_FACTOR_ENCRYPTION_KEY);
  } else if (production) {
    throw new ConfigurationError('TWO_FACTOR_ENCRYPTION_KEY is required in production.');
  } else {
    twoFactorEncryptionKey = createHash('sha256').update(DEV_TWO_FACTOR_KEY_SOURCE).digest();
  }

  const mailTransport = env.MAIL_TRANSPORT ?? (production ? undefined : 'file');
  if (production && mailTransport !== 'smtp') {
    throw new ConfigurationError('MAIL_TRANSPORT must be "smtp" in production.');
  }
  if (!mailTransport) {
    throw new ConfigurationError('MAIL_TRANSPORT must be configured.');
  }

  let smtpUrl: string | undefined;
  if (mailTransport === 'smtp') {
    if (!env.SMTP_URL) {
      throw new ConfigurationError('SMTP_URL is required when MAIL_TRANSPORT is "smtp".');
    }
    let parsedSmtp: URL;
    try {
      parsedSmtp = new URL(env.SMTP_URL);
    } catch {
      throw new ConfigurationError('SMTP_URL must be a valid smtp:// or smtps:// URL.');
    }
    if (parsedSmtp.protocol !== 'smtp:' && parsedSmtp.protocol !== 'smtps:') {
      throw new ConfigurationError('SMTP_URL must use smtp:// or smtps://.');
    }
    smtpUrl = env.SMTP_URL;
  }

  if (!looksLikeMailbox(env.MAIL_FROM)) {
    throw new ConfigurationError('MAIL_FROM must be a valid e-mail address or "Name <address>".');
  }

  const oauth = {
    google: resolveOAuthProvider(
      'GOOGLE',
      {
        clientId: env.OAUTH_GOOGLE_CLIENT_ID,
        clientSecret: env.OAUTH_GOOGLE_CLIENT_SECRET,
        redirectUri: env.OAUTH_GOOGLE_REDIRECT_URI,
      },
      apiPublicUrl,
      production
    ),
    microsoft: resolveOAuthProvider(
      'MICROSOFT',
      {
        clientId: env.OAUTH_MICROSOFT_CLIENT_ID,
        clientSecret: env.OAUTH_MICROSOFT_CLIENT_SECRET,
        redirectUri: env.OAUTH_MICROSOFT_REDIRECT_URI,
        tenantId: env.OAUTH_MICROSOFT_TENANT_ID,
      },
      apiPublicUrl,
      production
    ),
  };

  const trustProxy = env.TRUST_PROXY === 'false' ? false : Number.parseInt(env.TRUST_PROXY, 10);

  return {
    nodeEnv: env.NODE_ENV,
    isProduction: production,
    port: env.PORT,
    databaseUrl,
    appOrigins,
    appUrl,
    apiPublicUrl: apiPublicUrl ?? `http://localhost:${env.PORT}`,
    logLevel: env.LOG_LEVEL,
    trustProxy,
    storageRoot: path.resolve(env.STORAGE_ROOT),
    storageBucket: env.STORAGE_BUCKET,
    rateLimitWindowMs: env.RATE_LIMIT_WINDOW_MS,
    rateLimitMax: env.RATE_LIMIT_MAX,
    jsonBodyLimit: env.JSON_BODY_LIMIT,
    paperJsonBodyLimit: PAPER_JSON_BODY_LIMIT_BYTES,
    authSecret,
    requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION === 'true',
    enableDevSwitcher: env.ENABLE_DEV_SWITCHER === 'true',
    devSwitcherAllowRemote: env.DEV_SWITCHER_ALLOW_REMOTE === 'true',
    twoFactorEncryptionKey,
    sessionTtlHours: env.SESSION_TTL_HOURS,
    sessionCookieName: env.SESSION_COOKIE_NAME,
    cookieNames: buildCookieNames(env.SESSION_COOKIE_NAME),
    mailTransport,
    mailOutboxDir: path.resolve(env.MAIL_OUTBOX_DIR),
    mailFrom: env.MAIL_FROM,
    smtpUrl,
    oauth,
  };
};
