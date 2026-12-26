import type { Logger } from 'pino';
import {
  createLocalJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import type { AppConfig, OAuthProviderConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { OAuthProvider } from '../generated/prisma/enums.js';
import { AppError } from '../http/errors.js';
import type { Mailer } from '../services/mailer.js';
import { hashIpAddress, sanitizeUserAgent, writeAuditLog } from './audit.js';
import { constantTimeEqual, generateOpaqueToken, hmacBase64Url, sha256Hex } from './crypto.js';
import {
  createEmailOtpRecord,
  createEmailVerificationService,
} from './emailVerification.js';
import { issueSession, type IssuedSession } from './session.js';
import {
  toAuthUser,
  type AuthRequestContext,
  type AuthUserDto,
  type UserWithRoles,
} from './authService.js';

export type OAuthProviderName = 'google' | 'microsoft';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_HTTP_TIMEOUT_MS = 10_000;
const TWO_FACTOR_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const JWKS_CACHE_TTL_MS = 15 * 60 * 1000;
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const MICROSOFT_CONSUMER_TENANT_ID = '9188040d-6c67-4c5b-b112-36a304b66dad';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MICROSOFT_ISSUER_PATTERN =
  /^https:\/\/login\.microsoftonline\.com\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/v2\.0$/i;

interface OAuthStatePayload {
  p: OAuthProviderName;
  s: string;
  v: string;
  n: string;
  e: number;
}

interface OAuthProfile {
  providerAccountId: string;
  email: string;
  name: string;
}

export type OAuthCompleteResult =
  | {
      status: 'verification_required';
      email: string;
    }
  | {
      status: 'authenticated';
      requiresTwoFactor: boolean;
      user: AuthUserDto;
      session?: IssuedSession;
      challenge?: { rawToken: string; expiresAt: Date };
    };

export class OAuthProviderError extends Error {
  readonly code: string;

  constructor(code: string, message = 'OAuth provider request failed.') {
    super(message);
    this.name = 'OAuthProviderError';
    this.code = code;
  }
}

export interface OAuthServiceDependencies {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
  oauthFetch?: typeof fetch;
}

const providerToPrisma = (provider: OAuthProviderName): OAuthProvider =>
  provider === 'google' ? OAuthProvider.GOOGLE : OAuthProvider.MICROSOFT;

const providerLabel = (provider: OAuthProviderName): string =>
  provider === 'google' ? 'Google' : 'Microsoft';

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === 'P2002';

const stringClaim = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

const isValidEmail = (value: string): boolean =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const createOAuthService = ({
  config,
  prisma,
  logger,
  mailer,
  oauthFetch = globalThis.fetch,
}: OAuthServiceDependencies) => {
  const emailVerification = createEmailVerificationService({
    config,
    prisma,
    logger,
    mailer,
  });

  const getConfig = (provider: OAuthProviderName): OAuthProviderConfig => {
    const providerConfig = provider === 'google' ? config.oauth.google : config.oauth.microsoft;
    if (!providerConfig) {
      throw new AppError(
        503,
        'OAUTH_NOT_CONFIGURED',
        `${providerLabel(provider)} sign-in is not configured on this server.`
      );
    }
    return providerConfig;
  };

  const signState = (payload: OAuthStatePayload): string => {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = hmacBase64Url(config.authSecret, `aicms-oauth-state-v1:${encoded}`);
    return `${encoded}.${signature}`;
  };

  const verifyState = (
    provider: OAuthProviderName,
    cookieValue: string,
    returnedState: string
  ): OAuthStatePayload => {
    const parts = cookieValue.split('.');
    if (parts.length !== 2) {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }
    const [encoded, signature] = parts as [string, string];
    const expected = hmacBase64Url(config.authSecret, `aicms-oauth-state-v1:${encoded}`);
    if (!constantTimeEqual(signature, expected)) {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }

    let payload: OAuthStatePayload;
    try {
      payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    } catch {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }

    if (
      typeof payload !== 'object' ||
      payload === null ||
      payload.p !== provider ||
      typeof payload.s !== 'string' ||
      typeof payload.v !== 'string' ||
      typeof payload.n !== 'string' ||
      payload.n.length < 20 ||
      typeof payload.e !== 'number' ||
      payload.e <= Date.now() ||
      !constantTimeEqual(payload.s, returnedState)
    ) {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }
    return payload;
  };

  const begin = (provider: OAuthProviderName) => {
    const providerConfig = getConfig(provider);
    const state = generateOpaqueToken(24);
    const codeVerifier = generateOpaqueToken(32);
    const nonce = generateOpaqueToken(24);
    // RFC 7636 S256: BASE64URL(SHA-256(ASCII(code_verifier))).
    const challenge = Buffer.from(sha256Hex(codeVerifier), 'hex').toString('base64url');

    const payload: OAuthStatePayload = {
      p: provider,
      s: state,
      v: codeVerifier,
      n: nonce,
      e: Date.now() + OAUTH_STATE_TTL_MS,
    };
    const stateCookieValue = signState(payload);

    const params = new URLSearchParams({
      client_id: providerConfig.clientId,
      redirect_uri: providerConfig.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    if (provider === 'microsoft') {
      params.set('response_mode', 'query');
    }

    const authorizeBase =
      provider === 'google'
        ? 'https://accounts.google.com/o/oauth2/v2/auth'
        : `https://login.microsoftonline.com/${encodeURIComponent(providerConfig.tenantId ?? 'common')}/oauth2/v2.0/authorize`;

    return {
      redirectUrl: `${authorizeBase}?${params.toString()}`,
      stateCookieValue,
      stateCookieMaxAgeMs: OAUTH_STATE_TTL_MS,
    };
  };

  const fetchJson = async (
    url: string,
    init: RequestInit,
    errorCode: string
  ): Promise<Record<string, unknown>> => {
    let response: Response;
    try {
      response = await oauthFetch(url, {
        ...init,
        signal: AbortSignal.timeout(OAUTH_HTTP_TIMEOUT_MS),
      });
    } catch {
      throw new OAuthProviderError(errorCode, `OAuth request to ${url} failed.`);
    }
    if (!response.ok) {
      logger.warn(
        { providerStatus: response.status, errorCode },
        'OAuth provider rejected a request'
      );
      throw new OAuthProviderError(errorCode);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new OAuthProviderError(errorCode);
    }
    if (typeof body !== 'object' || body === null) {
      throw new OAuthProviderError(errorCode);
    }
    return body as Record<string, unknown>;
  };

  interface JwksCacheEntry {
    resolver: JWTVerifyGetKey;
    fetchedAt: number;
  }
  const jwksCache = new Map<string, JwksCacheEntry>();
  const microsoftTenantCache = new Map<string, string>();

  const getJwksResolver = async (url: string): Promise<JWTVerifyGetKey> => {
    const cached = jwksCache.get(url);
    if (cached && Date.now() - cached.fetchedAt < JWKS_CACHE_TTL_MS) {
      return cached.resolver;
    }

    const body = await fetchJson(
      url,
      { method: 'GET', headers: { Accept: 'application/json' } },
      'OAUTH_JWKS_FAILED'
    );
    const keys = body.keys;
    if (!Array.isArray(keys) || keys.length === 0) {
      throw new OAuthProviderError('OAUTH_JWKS_FAILED');
    }
    const resolver = createLocalJWKSet(body as unknown as JSONWebKeySet);
    jwksCache.set(url, { resolver, fetchedAt: Date.now() });
    return resolver;
  };

  const resolveMicrosoftTenantId = async (tenant: string): Promise<string> => {
    const cacheKey = tenant.toLowerCase();
    const cached = microsoftTenantCache.get(cacheKey);
    if (cached) return cached;

    const metadataUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/v2.0/.well-known/openid-configuration`;
    const metadata = await fetchJson(
      metadataUrl,
      { method: 'GET', headers: { Accept: 'application/json' } },
      'OAUTH_PROVIDER_METADATA_FAILED'
    );
    const issuer = stringClaim(metadata.issuer);
    const match = issuer?.match(MICROSOFT_ISSUER_PATTERN);
    const tenantId = match?.[1]?.toLowerCase();
    if (!tenantId) {
      throw new OAuthProviderError('OAUTH_PROVIDER_METADATA_FAILED');
    }
    microsoftTenantCache.set(cacheKey, tenantId);
    return tenantId;
  };

  const validateMicrosoftClaims = async (
    payload: JWTPayload,
    configuredTenant: string | undefined
  ): Promise<void> => {
    const tenantId = stringClaim(payload.tid)?.toLowerCase();
    const issuer = stringClaim(payload.iss);
    const issuerMatch = issuer?.match(MICROSOFT_ISSUER_PATTERN);
    const issuerTenant = issuerMatch?.[1]?.toLowerCase();
    if (!tenantId || !issuerTenant || issuerTenant !== tenantId) {
      throw new OAuthProviderError('OAUTH_ID_TOKEN_INVALID');
    }

    const tenant = (configuredTenant ?? 'common').toLowerCase();
    if (tenant === 'common') return;
    if (tenant === 'organizations') {
      if (tenantId === MICROSOFT_CONSUMER_TENANT_ID) {
        throw new OAuthProviderError('OAUTH_ID_TOKEN_INVALID');
      }
      return;
    }

    const expectedTenant = UUID_PATTERN.test(tenant)
      ? tenant
      : await resolveMicrosoftTenantId(tenant);
    if (tenantId !== expectedTenant) {
      throw new OAuthProviderError('OAUTH_ID_TOKEN_INVALID');
    }
  };

  const verifyIdToken = async (
    provider: OAuthProviderName,
    providerConfig: OAuthProviderConfig,
    idToken: string,
    expectedNonce: string
  ): Promise<JWTPayload> => {
    const jwksUrl =
      provider === 'google'
        ? GOOGLE_JWKS_URL
        : `https://login.microsoftonline.com/${encodeURIComponent(providerConfig.tenantId ?? 'common')}/discovery/v2.0/keys`;
    const resolver = await getJwksResolver(jwksUrl);

    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(idToken, resolver, {
        audience: providerConfig.clientId,
        ...(provider === 'google' ? { issuer: GOOGLE_ISSUERS } : {}),
        clockTolerance: 5,
      });
      payload = verified.payload;
    } catch {
      throw new OAuthProviderError('OAUTH_ID_TOKEN_INVALID');
    }

    const nonce = stringClaim(payload.nonce);
    if (!nonce || !constantTimeEqual(nonce, expectedNonce)) {
      throw new OAuthProviderError('OAUTH_ID_TOKEN_INVALID');
    }
    if (provider === 'microsoft') {
      await validateMicrosoftClaims(payload, providerConfig.tenantId);
    }
    return payload;
  };

  const exchangeCode = async (
    provider: OAuthProviderName,
    providerConfig: OAuthProviderConfig,
    code: string,
    codeVerifier: string
  ): Promise<{ idToken: string }> => {
    const tokenUrl =
      provider === 'google'
        ? 'https://oauth2.googleapis.com/token'
        : `https://login.microsoftonline.com/${encodeURIComponent(providerConfig.tenantId ?? 'common')}/oauth2/v2.0/token`;
    const tokenBody = new URLSearchParams({
      client_id: providerConfig.clientId,
      client_secret: providerConfig.clientSecret,
      code,
      code_verifier: codeVerifier,
      grant_type: 'authorization_code',
      redirect_uri: providerConfig.redirectUri,
    });
    const tokenJson = await fetchJson(
      tokenUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: tokenBody.toString(),
      },
      'OAUTH_TOKEN_EXCHANGE_FAILED'
    );
    const idToken = stringClaim(tokenJson.id_token);
    if (!idToken) {
      throw new OAuthProviderError('OAUTH_TOKEN_EXCHANGE_FAILED');
    }
    return { idToken };
  };

  const profileFromClaims = (
    provider: OAuthProviderName,
    payload: JWTPayload
  ): OAuthProfile => {
    const providerAccountId = stringClaim(payload.sub);
    if (!providerAccountId || providerAccountId.length > 255) {
      throw new OAuthProviderError('OAUTH_PROFILE_INCOMPLETE');
    }

    let rawEmail: string | undefined;
    let emailVerified = false;

    if (provider === 'google') {
      rawEmail = stringClaim(payload.email)?.toLowerCase();
      emailVerified = payload.email_verified === true;
    } else {
      const primaryEmail = stringClaim(payload.verified_primary_email)?.toLowerCase();
      const emailClaim = stringClaim(payload.email)?.toLowerCase();
      if (primaryEmail && isValidEmail(primaryEmail)) {
        rawEmail = primaryEmail;
        emailVerified = true;
      } else if (emailClaim && isValidEmail(emailClaim) && payload.xms_edov === true) {
        rawEmail = emailClaim;
        emailVerified = true;
      } else {
        rawEmail = emailClaim ?? primaryEmail;
      }
    }

    const email = rawEmail;
    if (!email || !isValidEmail(email)) {
      throw new OAuthProviderError('OAUTH_EMAIL_REQUIRED');
    }
    if (!emailVerified) {
      throw new OAuthProviderError('OAUTH_EMAIL_UNVERIFIED');
    }

    const claimedName = stringClaim(payload.name)?.replace(/\s+/g, ' ').trim();
    const name = (claimedName || email.split('@')[0] || 'Researcher').slice(0, 120);
    return { providerAccountId, email, name };
  };

  const resolveUser = async (
    provider: OAuthProviderName,
    profile: OAuthProfile,
    context: AuthRequestContext
  ) => {
    const prismaProvider = providerToPrisma(provider);
    const linkIdentity = async (userId: string) =>
      prisma.$transaction(async (tx) => {
        await tx.oAuthIdentity.create({
          data: {
            userId,
            provider: prismaProvider,
            providerAccountId: profile.providerAccountId,
            emailAtProvider: profile.email,
          },
        });
        return tx.user.findUniqueOrThrow({
          where: { id: userId },
          include: { systemRoles: true },
        });
      });

    const existingLink = await prisma.oAuthIdentity.findUnique({
      where: {
        provider_providerAccountId: {
          provider: prismaProvider,
          providerAccountId: profile.providerAccountId,
        },
      },
      include: { user: { include: { systemRoles: true } } },
    });
    if (existingLink) {
      if (existingLink.user.deletedAt) {
        throw new OAuthProviderError('OAUTH_ACCOUNT_UNAVAILABLE');
      }
      const user = existingLink.user;
      await prisma.oAuthIdentity.update({
        where: { id: existingLink.id },
        data: { emailAtProvider: profile.email },
      });

      // A provider identity on its own is not an AICMS login. Accounts that
      // were created before e-mail verification completed must enter the
      // emailed six-digit code before any session is issued.
      if (!user.emailVerifiedAt) {
        const issued = await emailVerification.issueOtp(user, { enforceCooldown: true });
        if (issued) {
          await emailVerification.sendOtp(user, issued.code);
        }
        await writeAuditLog(
          { prisma, logger, authSecret: config.authSecret },
          {
            action: 'OAUTH_VERIFICATION_REQUIRED',
            actorId: user.id,
            actorEmail: user.email,
            ipHash: hashIpAddress(config.authSecret, context.ip),
            userAgent: sanitizeUserAgent(context.userAgent),
            metadata: { provider, codeSent: Boolean(issued) },
          }
        );
        return { status: 'verification_required' as const, user };
      }

      await writeAuditLog(
        { prisma, logger, authSecret: config.authSecret },
        {
          action: 'OAUTH_LOGIN',
          actorId: user.id,
          actorEmail: user.email,
          ipHash: hashIpAddress(config.authSecret, context.ip),
          userAgent: sanitizeUserAgent(context.userAgent),
          metadata: { provider },
        }
      );
      return { status: 'authenticated' as const, user };
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: profile.email, deletedAt: null },
      include: { systemRoles: true },
    });
    if (existingUser) {
      // Linking by e-mail is only safe when the existing AICMS account has
      // already proven ownership of that address. Otherwise an unverified
      // pre-registration could be hijacked by a later provider sign-in.
      if (!existingUser.emailVerifiedAt) {
        throw new OAuthProviderError('OAUTH_EMAIL_CONFLICT');
      }
      try {
        const linked = await linkIdentity(existingUser.id);
        await writeAuditLog(
          { prisma, logger, authSecret: config.authSecret },
          {
            action: 'OAUTH_LINKED',
            actorId: linked.id,
            actorEmail: linked.email,
            ipHash: hashIpAddress(config.authSecret, context.ip),
            userAgent: sanitizeUserAgent(context.userAgent),
            metadata: { provider },
          }
        );
        return { status: 'authenticated' as const, user: linked };
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new OAuthProviderError('OAUTH_CONFLICT');
        }
        throw error;
      }
    }

    try {
      const requiresEmailVerification = provider === 'google';
      let verificationCode = '';
      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: profile.email,
            name: profile.name,
            // Google registration follows the same e-mail OTP gate as local
            // registration. The OTP is stored in the same transaction so the
            // account and its verification challenge are created atomically.
            emailVerifiedAt: requiresEmailVerification ? null : new Date(),
            passwordHash: null,
          },
          include: { systemRoles: true },
        });
        await tx.oAuthIdentity.create({
          data: {
            userId: user.id,
            provider: prismaProvider,
            providerAccountId: profile.providerAccountId,
            emailAtProvider: profile.email,
          },
        });
        if (requiresEmailVerification) {
          const otp = createEmailOtpRecord(config, { id: user.id, email: user.email });
          verificationCode = otp.code;
          await tx.emailVerificationToken.create({
            data: { userId: user.id, ...otp.data },
          });
        }
        return user;
      });
      await writeAuditLog(
        { prisma, logger, authSecret: config.authSecret },
        {
          action: 'OAUTH_REGISTERED',
          actorId: created.id,
          actorEmail: created.email,
          ipHash: hashIpAddress(config.authSecret, context.ip),
          userAgent: sanitizeUserAgent(context.userAgent),
          metadata: { provider, verificationRequired: requiresEmailVerification },
        }
      );
      if (requiresEmailVerification) {
        await emailVerification.sendOtp(created, verificationCode);
        return { status: 'verification_required' as const, user: created };
      }
      return { status: 'authenticated' as const, user: created };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new OAuthProviderError('OAUTH_CONFLICT');
      }
      throw error;
    }
  };

  const complete = async (
    provider: OAuthProviderName,
    params: { code?: string; state?: string; error?: string; stateCookie?: string },
    context: AuthRequestContext
  ): Promise<OAuthCompleteResult> => {
    const providerConfig = getConfig(provider);
    if (params.error) {
      throw new AppError(400, 'OAUTH_DENIED', 'Sign-in was cancelled or denied by the provider.');
    }
    if (!params.stateCookie || !params.state || !params.code) {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }
    const state = verifyState(provider, params.stateCookie, params.state);
    const { idToken } = await exchangeCode(provider, providerConfig, params.code, state.v);
    const claims = await verifyIdToken(provider, providerConfig, idToken, state.n);
    const profile = profileFromClaims(provider, claims);
    const resolved = await resolveUser(provider, profile, context);
    if (resolved.status === 'verification_required') {
      return { status: 'verification_required', email: resolved.user.email };
    }
    const { user } = resolved;

    if (user.twoFactorEnabled) {
      const credential = await prisma.twoFactorCredential.findUnique({
        where: { userId: user.id },
      });
      if (credential?.confirmedAt) {
        const rawChallenge = generateOpaqueToken(32);
        const now = new Date();
        const expiresAt = new Date(now.getTime() + TWO_FACTOR_CHALLENGE_TTL_MS);
        await prisma.$transaction(async (tx) => {
          await tx.twoFactorChallenge.deleteMany({
            where: {
              userId: user.id,
              OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }],
            },
          });
          await tx.twoFactorChallenge.create({
            data: { userId: user.id, tokenHash: sha256Hex(rawChallenge), expiresAt },
          });
        });
        await writeAuditLog(
          { prisma, logger, authSecret: config.authSecret },
          {
            action: 'LOGIN_TWO_FACTOR_REQUIRED',
            actorId: user.id,
            actorEmail: user.email,
            ipHash: hashIpAddress(config.authSecret, context.ip),
            userAgent: sanitizeUserAgent(context.userAgent),
            metadata: { provider },
          }
        );
        return {
          status: 'authenticated',
          requiresTwoFactor: true,
          user: toAuthUser(user),
          challenge: { rawToken: rawChallenge, expiresAt },
        };
      }
    }

    const session = await issueSession(prisma, config, user.id, context);
    await writeAuditLog(
      { prisma, logger, authSecret: config.authSecret },
      {
        action: 'OAUTH_SESSION_ISSUED',
        actorId: user.id,
        actorEmail: user.email,
        ipHash: hashIpAddress(config.authSecret, context.ip),
        userAgent: sanitizeUserAgent(context.userAgent),
        metadata: { provider },
      }
    );
    return {
      status: 'authenticated',
      requiresTwoFactor: false,
      user: toAuthUser(user),
      session,
    };
  };

  return { begin, complete };
};

export type OAuthService = ReturnType<typeof createOAuthService>;
