import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { hashIpAddress, sanitizeUserAgent } from './audit.js';
import { csrfTokenForSession, generateOpaqueToken, sha256Hex } from './crypto.js';

const MAX_ACTIVE_SESSIONS = 20;

export interface IssuedSession {
  rawToken: string;
  csrfToken: string;
  expiresAt: Date;
}

export interface SessionContext {
  ip: string;
  userAgent?: string;
}

export const sessionTtlMs = (config: Pick<AppConfig, 'sessionTtlHours'>): number =>
  config.sessionTtlHours * 60 * 60 * 1000;

/**
 * Creates an opaque session token, stores only its SHA-256 hash and returns
 * the raw token plus the bound CSRF token for cookies. Older active sessions
 * beyond the cap are revoked so sessions cannot grow without bound.
 */
export const issueSession = async (
  prisma: PrismaClient,
  config: AppConfig,
  userId: string,
  context: SessionContext
): Promise<IssuedSession> => {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + sessionTtlMs(config));

  await prisma.$transaction(async (tx) => {
    const active = await tx.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (active.length >= MAX_ACTIVE_SESSIONS) {
      const overflowIds = active.slice(MAX_ACTIVE_SESSIONS - 1).map((session) => session.id);
      await tx.session.updateMany({
        where: { id: { in: overflowIds }, revokedAt: null },
        data: { revokedAt: now },
      });
    }
    await tx.session.create({
      data: {
        userId,
        tokenHash,
        expiresAt,
        lastUsedAt: now,
        ipHash: hashIpAddress(config.authSecret, context.ip),
        userAgent: sanitizeUserAgent(context.userAgent),
      },
    });
  });

  return {
    rawToken,
    csrfToken: csrfTokenForSession(config.authSecret, rawToken),
    expiresAt,
  };
};

const baseCookieOptions = (config: AppConfig): CookieOptions => ({
  secure: config.isProduction,
  sameSite: 'lax',
  path: '/',
});

export const authCookieOptions = (
  config: AppConfig,
  maxAgeMs: number,
  httpOnly = true
): CookieOptions => ({
  ...baseCookieOptions(config),
  httpOnly,
  maxAge: maxAgeMs,
});

export const clearAuthCookieOptions = (
  config: AppConfig,
  httpOnly = true
): CookieOptions => ({
  ...baseCookieOptions(config),
  httpOnly,
});

/** Writes the session + CSRF cookies exactly as a successful login does. */
export const setSessionCookies = (
  res: Response,
  config: AppConfig,
  session: IssuedSession
): void => {
  const maxAge = Math.max(0, session.expiresAt.getTime() - Date.now());
  res.cookie(config.cookieNames.session, session.rawToken, authCookieOptions(config, maxAge, true));
  res.cookie(config.cookieNames.csrf, session.csrfToken, authCookieOptions(config, maxAge, false));
  res.clearCookie(config.cookieNames.twoFactor, clearAuthCookieOptions(config, true));
};

export const clearSessionCookies = (res: Response, config: AppConfig): void => {
  res.clearCookie(config.cookieNames.session, clearAuthCookieOptions(config, true));
  res.clearCookie(config.cookieNames.csrf, clearAuthCookieOptions(config, false));
};
