import type { Logger } from 'pino';
import type { AppConfig, OAuthProviderConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { OAuthProvider } from '../generated/prisma/enums.js';
import { AppError } from '../http/errors.js';
import { hashIpAddress, sanitizeUserAgent, writeAuditLog } from './audit.js';
import { constantTimeEqual, generateOpaqueToken, hmacBase64Url, sha256Hex } from './crypto.js';
import { issueSession, type IssuedSession } from './session.js';
import { toAuthUser, type AuthRequestContext, type AuthUserDto } from './authService.js';

export type OAuthProviderName = 'google' | 'microsoft';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_HTTP_TIMEOUT_MS = 10_000;
const TWO_FACTOR_CHALLENGE_TTL_MS = 10 * 60 * 1000;

interface OAuthStatePayload {
  p: OAuthProviderName;
  s: string;
  v: string;
  e: number;
}

interface OAuthProfile {
  providerAccountId: string;
  email: string;
  name: string;
}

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
  oauthFetch = globalThis.fetch,
}: OAuthServiceDependencies) => {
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
    // RFC 7636 S256: BASE64URL(SHA-256(ASCII(code_verifier))).
    const challenge = Buffer.from(sha256Hex(codeVerifier), 'hex').toString('base64url');

    const payload: OAuthStatePayload = {
      p: provider,
      s: state,
      v: codeVerifier,
      e: Date.now() + OAUTH_STATE_TTL_MS,
    };
    const stateCookieValue = signState(payload);

    const params = new URLSearchParams({
      client_id: providerConfig.clientId,
      redirect_uri: providerConfig.redirectUri,
      response_type: 'code',
      scope:
        provider === 'google'
          ? 'openid email profile'
          : 'openid email profile User.Read',
      state,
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

  const exchangeCode = async (
    provider: OAuthProviderName,
    providerConfig: OAuthProviderConfig,
    code: string,
    codeVerifier: string
  ): Promise<{ accessToken: string }> => {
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
    const accessToken = stringClaim(tokenJson.access_token);
    if (!accessToken) {
      throw new OAuthProviderError('OAUTH_TOKEN_EXCHANGE_FAILED');
    }
    return { accessToken };
  };

  const fetchProfile = async (
    provider: OAuthProviderName,
    accessToken: string
  ): Promise<OAuthProfile> => {
    const userInfoUrl =
      provider === 'google'
        ? 'https://openidconnect.googleapis.com/v1/userinfo'
        : 'https://graph.microsoft.com/oidc/userinfo';
    const info = await fetchJson(
      userInfoUrl,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      },
      'OAUTH_PROFILE_FAILED'
    );

    const providerAccountId = stringClaim(info.sub) ?? stringClaim(info.id);
    const rawEmail =
      stringClaim(info.email) ??
      (provider === 'microsoft' ? stringClaim(info.preferred_username) : undefined);
    const email = rawEmail?.toLowerCase();
    const emailVerified =
      info.email_verified === true || (provider === 'microsoft' && info.email_verified !== false);
    const name = (stringClaim(info.name) ?? email?.split('@')[0] ?? 'Researcher').slice(0, 120);

    if (!providerAccountId || providerAccountId.length > 255) {
      throw new OAuthProviderError('OAUTH_PROFILE_INCOMPLETE');
    }
    if (!email || !isValidEmail(email)) {
      throw new OAuthProviderError('OAUTH_EMAIL_REQUIRED');
    }
    if (!emailVerified) {
      throw new OAuthProviderError('OAUTH_EMAIL_UNVERIFIED');
    }
    return { providerAccountId, email, name };
  };

  const resolveUser = async (
    provider: OAuthProviderName,
    profile: OAuthProfile,
    context: AuthRequestContext
  ) => {
    const prismaProvider = providerToPrisma(provider);
    const linkIdentity = async (userId: string, currentEmailVerifiedAt: Date | null) => {
      const now = new Date();
      return prisma.$transaction(async (tx) => {
        await tx.oAuthIdentity.create({
          data: {
            userId,
            provider: prismaProvider,
            providerAccountId: profile.providerAccountId,
            emailAtProvider: profile.email,
          },
        });
        if (!currentEmailVerifiedAt) {
          return tx.user.update({
            where: { id: userId },
            data: { emailVerifiedAt: now },
            include: { systemRoles: true },
          });
        }
        return tx.user.findUniqueOrThrow({
          where: { id: userId },
          include: { systemRoles: true },
        });
      });
    };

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
      let user = existingLink.user;
      if (!user.emailVerifiedAt) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { emailVerifiedAt: new Date() },
          include: { systemRoles: true },
        });
      }
      await prisma.oAuthIdentity.update({
        where: { id: existingLink.id },
        data: { emailAtProvider: profile.email },
      });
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
      return { user, action: 'OAUTH_LOGIN' as const };
    }

    const existingUser = await prisma.user.findFirst({
      where: { email: profile.email, deletedAt: null },
      include: { systemRoles: true },
    });
    if (existingUser) {
      try {
        const linked = await linkIdentity(existingUser.id, existingUser.emailVerifiedAt);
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
        return { user: linked, action: 'OAUTH_LINKED' as const };
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new OAuthProviderError('OAUTH_CONFLICT');
        }
        throw error;
      }
    }

    try {
      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: profile.email,
            name: profile.name,
            emailVerifiedAt: new Date(),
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
          metadata: { provider },
        }
      );
      return { user: created, action: 'OAUTH_REGISTERED' as const };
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
  ): Promise<{
    requiresTwoFactor: boolean;
    user: AuthUserDto;
    session?: IssuedSession;
    challenge?: { rawToken: string; expiresAt: Date };
  }> => {
    const providerConfig = getConfig(provider);
    if (params.error) {
      throw new AppError(400, 'OAUTH_DENIED', 'Sign-in was cancelled or denied by the provider.');
    }
    if (!params.stateCookie || !params.state || !params.code) {
      throw new AppError(400, 'OAUTH_STATE_INVALID', 'The sign-in request could not be verified. Please try again.');
    }
    const state = verifyState(provider, params.stateCookie, params.state);
    const { accessToken } = await exchangeCode(provider, providerConfig, params.code, state.v);
    const profile = await fetchProfile(provider, accessToken);
    const { user } = await resolveUser(provider, profile, context);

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
    return { requiresTwoFactor: false, user: toAuthUser(user), session };
  };

  return { begin, complete };
};

export type OAuthService = ReturnType<typeof createOAuthService>;
