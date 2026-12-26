import type { Logger } from 'pino';
import type { AppConfig } from '../config/env.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { SystemRole } from '../generated/prisma/enums.js';
import { EmailType } from '../generated/prisma/enums.js';
import { AppError } from '../http/errors.js';
import type { Mailer } from '../services/mailer.js';
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
  PASSWORD_RESET_TTL_MINUTES,
  sendTransactionalEmail,
} from '../services/transactionalEmail.js';
import { hashIpAddress, sanitizeUserAgent, writeAuditLog } from './audit.js';
import {
  constantTimeEqual,
  decryptTwoFactorSecret,
  encryptTwoFactorSecret,
  generateOpaqueToken,
  getDummyPasswordHash,
  hashPassword,
  hmacHex,
  sha256Hex,
  verifyPassword,
} from './crypto.js';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_PATTERN,
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
  EMAIL_OTP_TTL_MINUTES,
  generateEmailOtp,
  hashEmailOtp,
} from './emailOtp.js';
import { issueSession, type IssuedSession, type SessionContext } from './session.js';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotpCode,
} from './totp.js';

const TWO_FACTOR_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const MAX_TWO_FACTOR_ATTEMPTS = 5;
const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const INVALID_EMAIL_CODE_MESSAGE =
  'That verification code is incorrect or has expired. Request a new code.';

export interface AuthRequestContext extends SessionContext {
  ip: string;
  userAgent?: string;
}

export type UserWithRoles = Prisma.UserGetPayload<{ include: { systemRoles: true } }>;

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  affiliation: string;
  country: string;
  interests: string[];
  orcid: string | null;
  bio: string | null;
  avatarUrl: string | null;
  coiInstitutions: string[];
  twoFactorEnabled: boolean;
  emailVerified: boolean;
  systemRoles: SystemRole[];
  createdAt: string;
}

export const toAuthUser = (user: UserWithRoles): AuthUserDto => ({
  id: user.id,
  email: user.email,
  name: user.name,
  affiliation: user.affiliation,
  country: user.country,
  interests: user.interests,
  orcid: user.orcid,
  bio: user.bio,
  avatarUrl: user.avatarUrl,
  coiInstitutions: user.coiInstitutions,
  twoFactorEnabled: user.twoFactorEnabled,
  emailVerified: Boolean(user.emailVerifiedAt),
  systemRoles: user.systemRoles.map((entry) => entry.role),
  createdAt: user.createdAt.toISOString(),
});

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  affiliation?: string;
  country?: string;
  interests?: string[];
}

export interface LoginResult {
  requiresTwoFactor: boolean;
  user?: AuthUserDto;
  session?: IssuedSession;
  challenge?: { rawToken: string; expiresAt: Date };
}

export interface TwoFactorVerifyInput {
  code?: string;
  recoveryCode?: string;
}

export interface AuthenticatedSession {
  sessionId: string;
  rawToken: string;
  user: UserWithRoles;
}

export type AuthService = ReturnType<typeof createAuthService>;

export interface AuthServiceDependencies {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
}

const normalizeEmail = (value: string): string => value.trim().toLowerCase();

const isPrismaUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === 'P2002';

export const createAuthService = ({
  config,
  prisma,
  logger,
  mailer,
}: AuthServiceDependencies) => {
  const audit = (
    action: string,
    context: AuthRequestContext,
    extra: {
      actorId?: string | null;
      actorEmail?: string | null;
      metadata?: Record<string, string | number | boolean | null>;
    } = {}
  ) =>
    writeAuditLog(
      { prisma, logger, authSecret: config.authSecret },
      {
        action,
        actorId: extra.actorId,
        actorEmail: extra.actorEmail,
        ipHash: hashIpAddress(config.authSecret, context.ip),
        userAgent: sanitizeUserAgent(context.userAgent),
        metadata: extra.metadata,
      }
    );

  const findUserWithRoles = (where: { id?: string; email?: string }) =>
    prisma.user.findFirst({
      where: { ...where, deletedAt: null },
      include: { systemRoles: true },
    });

  const issueEmailOtp = async (
    user: { id: string; email: string },
    options: { enforceCooldown: boolean }
  ): Promise<{ code: string; expiresAt: Date } | null> => {
    const code = generateEmailOtp();
    const now = new Date();
    const data = {
      email: user.email,
      codeHash: hashEmailOtp(config.authSecret, user.id, code),
      expiresAt: new Date(now.getTime() + EMAIL_OTP_TTL_MINUTES * 60 * 1000),
      attempts: 0,
      sentAt: now,
      consumedAt: null,
    };

    if (!options.enforceCooldown) {
      await prisma.emailVerificationToken.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...data },
        update: data,
      });
      return { code, expiresAt: data.expiresAt };
    }

    const cooldownCutoff = new Date(
      now.getTime() - EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000
    );
    const updated = await prisma.emailVerificationToken.updateMany({
      where: { userId: user.id, sentAt: { lte: cooldownCutoff } },
      data,
    });
    if (updated.count > 0) return { code, expiresAt: data.expiresAt };

    const existing = await prisma.emailVerificationToken.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (existing) return null;

    try {
      await prisma.emailVerificationToken.create({
        data: { userId: user.id, ...data },
      });
      return { code, expiresAt: data.expiresAt };
    } catch (error) {
      // A concurrent request won the first-issue race; keep its cooldown.
      if (isPrismaUniqueViolation(error)) return null;
      throw error;
    }
  };

  const register = async (input: RegisterInput, context: AuthRequestContext) => {
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);
    // New accounts are always unverified: a six-digit OTP is created and no
    // session is issued, so the user must confirm the e-mail before signing in.
    let verificationCode = '';

    let user: UserWithRoles;
    try {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            passwordHash,
            name: input.name.trim(),
            affiliation: input.affiliation?.trim() ?? '',
            country: input.country?.trim() ?? '',
            interests: input.interests ?? [],
          },
          include: { systemRoles: true },
        });
        verificationCode = generateEmailOtp();
        await tx.emailVerificationToken.create({
          data: {
            userId: created.id,
            email,
            codeHash: hashEmailOtp(config.authSecret, created.id, verificationCode),
            expiresAt: new Date(Date.now() + EMAIL_OTP_TTL_MINUTES * 60 * 1000),
          },
        });
        return created;
      });
    } catch (error) {
      if (isPrismaUniqueViolation(error)) {
        throw new AppError(
          409,
          'EMAIL_IN_USE',
          'An account with this e-mail address already exists. Try signing in or resetting your password.'
        );
      }
      throw error;
    }

    await audit('REGISTER', context, { actorId: user.id, actorEmail: user.email });
    const mail = buildVerificationEmail(user.name, verificationCode);
    await sendTransactionalEmail({
      prisma,
      mailer,
      logger,
      userId: user.id,
      to: user.email,
      type: EmailType.VERIFICATION,
      templateKey: 'auth.verify_email',
      subject: mail.subject,
      text: mail.text,
    });

    return {
      user: toAuthUser(user),
      verificationRequired: true,
      verificationExpiresInSeconds: EMAIL_OTP_TTL_MINUTES * 60,
      resendAvailableInSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
    };
  };

  const verifyEmail = async (
    input: { email: string; code: string },
    context: AuthRequestContext
  ) => {
    const email = normalizeEmail(input.email);
    const code = input.code.trim();
    const invalid = () => new AppError(400, 'INVALID_EMAIL_CODE', INVALID_EMAIL_CODE_MESSAGE);
    if (!EMAIL_OTP_PATTERN.test(code)) throw invalid();

    const user = await findUserWithRoles({ email });
    if (!user || user.emailVerifiedAt) throw invalid();

    const token = await prisma.emailVerificationToken.findUnique({
      where: { userId: user.id },
    });
    const now = new Date();
    if (
      !token ||
      token.consumedAt ||
      token.expiresAt <= now ||
      token.attempts >= EMAIL_OTP_MAX_ATTEMPTS ||
      normalizeEmail(token.email) !== email
    ) {
      throw invalid();
    }

    const submittedHash = hashEmailOtp(config.authSecret, user.id, code);
    if (!constantTimeEqual(submittedHash, token.codeHash)) {
      const failed = await prisma.emailVerificationToken.updateMany({
        where: {
          id: token.id,
          consumedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: EMAIL_OTP_MAX_ATTEMPTS },
        },
        data: { attempts: { increment: 1 } },
      });
      if (failed.count > 0) {
        await audit('EMAIL_VERIFICATION_FAILED', context, {
          actorId: user.id,
          actorEmail: user.email,
          metadata: { attempts: token.attempts + 1 },
        });
      }
      throw invalid();
    }

    const verifiedUser = await prisma.$transaction(async (tx) => {
      const consumed = await tx.emailVerificationToken.updateMany({
        where: {
          id: token.id,
          codeHash: token.codeHash,
          consumedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: EMAIL_OTP_MAX_ATTEMPTS },
        },
        data: { consumedAt: now },
      });
      if (consumed.count === 0) throw invalid();

      const marked = await tx.user.updateMany({
        where: { id: user.id, emailVerifiedAt: null, deletedAt: null },
        data: { emailVerifiedAt: now },
      });
      if (marked.count === 0) throw invalid();
      return tx.user.findUniqueOrThrow({
        where: { id: user.id },
        include: { systemRoles: true },
      });
    });

    await audit('EMAIL_VERIFIED', context, { actorId: user.id, actorEmail: user.email });
    return { user: toAuthUser(verifiedUser) };
  };

  const resendVerification = async (emailInput: string, context: AuthRequestContext) => {
    const email = normalizeEmail(emailInput);
    const user = await findUserWithRoles({ email });
    if (!user || user.emailVerifiedAt) {
      return { sent: false, retryAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS };
    }

    const issued = await issueEmailOtp(user, { enforceCooldown: true });
    if (!issued) {
      return { sent: false, retryAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS };
    }

    await audit('VERIFICATION_RESENT', context, { actorId: user.id, actorEmail: user.email });
    const mail = buildVerificationEmail(user.name, issued.code);
    await sendTransactionalEmail({
      prisma,
      mailer,
      logger,
      userId: user.id,
      to: user.email,
      type: EmailType.VERIFICATION,
      templateKey: 'auth.verify_email',
      subject: mail.subject,
      text: mail.text,
    });
    return { sent: true, retryAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS };
  };

  const login = async (
    input: { email: string; password: string },
    context: AuthRequestContext
  ): Promise<LoginResult> => {
    const email = normalizeEmail(input.email);
    const user = await findUserWithRoles({ email });
    const storedHash = user?.passwordHash;
    const hashToCheck = storedHash ?? (await getDummyPasswordHash());
    const passwordValid = await verifyPassword(hashToCheck, input.password);

    if (!user || !storedHash || !passwordValid) {
      await audit('LOGIN_FAILED', context, {
        actorId: user?.id ?? null,
        actorEmail: user?.email ?? null,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid e-mail or password.');
    }

    if (!user.emailVerifiedAt) {
      await audit('LOGIN_BLOCKED', context, {
        actorId: user.id,
        actorEmail: user.email,
        metadata: { reason: 'email_not_verified' },
      });
      throw new AppError(
        403,
        'EMAIL_NOT_VERIFIED',
        'Verify your e-mail address before signing in. You can request a new verification code.'
      );
    }

    const credential = await prisma.twoFactorCredential.findUnique({
      where: { userId: user.id },
    });
    if (user.twoFactorEnabled) {
      if (!credential?.confirmedAt) {
        // Fail closed on an inconsistent credential state rather than allowing
        // a password-only session for an account marked as 2FA-enabled.
        await audit('LOGIN_BLOCKED', context, {
          actorId: user.id,
          actorEmail: user.email,
          metadata: { reason: 'two_factor_state_invalid' },
        });
        throw new AppError(
          409,
          'TWO_FACTOR_UNAVAILABLE',
          'Two-factor authentication is enabled for this account but cannot be completed. Contact support.'
        );
      }
      const rawChallenge = generateOpaqueToken(32);
      const challengeHash = sha256Hex(rawChallenge);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + TWO_FACTOR_CHALLENGE_TTL_MS);

      await prisma.$transaction(async (tx) => {
        await tx.twoFactorChallenge.deleteMany({
          where: { userId: user.id, OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }] },
        });
        await tx.twoFactorChallenge.create({
          data: { userId: user.id, tokenHash: challengeHash, expiresAt },
        });
      });

      await audit('LOGIN_TWO_FACTOR_REQUIRED', context, {
        actorId: user.id,
        actorEmail: user.email,
      });
      return {
        requiresTwoFactor: true,
        challenge: { rawToken: rawChallenge, expiresAt },
      };
    }

    const session = await issueSession(prisma, config, user.id, context);
    await audit('LOGIN_SUCCEEDED', context, { actorId: user.id, actorEmail: user.email });
    return { requiresTwoFactor: false, user: toAuthUser(user), session };
  };

  const verifyTwoFactor = async (
    rawChallengeToken: string,
    input: TwoFactorVerifyInput,
    context: AuthRequestContext
  ): Promise<{ user: AuthUserDto; session: IssuedSession }> => {
    const now = new Date();
    const challenge = await prisma.twoFactorChallenge.findUnique({
      where: { tokenHash: sha256Hex(rawChallengeToken) },
      include: { user: { include: { systemRoles: true } } },
    });

    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt <= now ||
      challenge.user.deletedAt ||
      !challenge.user.twoFactorEnabled
    ) {
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_INVALID',
        'Your verification session is invalid or has expired. Please sign in again.'
      );
    }

    if (challenge.attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
      await prisma.twoFactorChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      throw new AppError(
        429,
        'TWO_FACTOR_LOCKED',
        'Too many verification attempts. Please sign in again.'
      );
    }

    const credential = await prisma.twoFactorCredential.findUnique({
      where: { userId: challenge.userId },
    });

    let verified = false;
    let failureReason = 'invalid_code';

    if (input.code && credential?.confirmedAt) {
      try {
        const secret = decryptTwoFactorSecret(config.twoFactorEncryptionKey, credential.secretEncrypted);
        const step = verifyTotpCode(secret, input.code, now.getTime());
        if (step !== null) {
          const updated = await prisma.twoFactorCredential.updateMany({
            where: {
              userId: challenge.userId,
              OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }],
            },
            data: { lastUsedStep: BigInt(step) },
          });
          if (updated.count > 0) {
            verified = true;
          } else {
            failureReason = 'code_replayed';
          }
        }
      } catch {
        verified = false;
      }
    } else if (input.recoveryCode) {
      const normalized = normalizeRecoveryCode(input.recoveryCode);
      const codeHash = hmacHex(
        config.authSecret,
        `aicms-recovery-v1:${normalized}`
      );
      const recovery = await prisma.twoFactorRecoveryCode.findFirst({
        where: { userId: challenge.userId, codeHash, usedAt: null },
        select: { id: true },
      });
      if (recovery) {
        const consumed = await prisma.twoFactorRecoveryCode.updateMany({
          where: { id: recovery.id, usedAt: null },
          data: { usedAt: now },
        });
        if (consumed.count > 0) {
          verified = true;
        }
      }
    }

    if (!verified || !credential?.confirmedAt) {
      const updated = await prisma.twoFactorChallenge.update({
        where: { id: challenge.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      if (updated.attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        await prisma.twoFactorChallenge.updateMany({
          where: { id: challenge.id, consumedAt: null },
          data: { consumedAt: now },
        });
      }
      await audit('TWO_FACTOR_FAILED', context, {
        actorId: challenge.userId,
        actorEmail: challenge.user.email,
        metadata: { reason: failureReason, attempts: updated.attempts },
      });
      if (updated.attempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        throw new AppError(
          429,
          'TWO_FACTOR_LOCKED',
          'Too many verification attempts. Please sign in again.'
        );
      }
      throw new AppError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid verification code.');
    }

    const consumedChallenge = await prisma.twoFactorChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumedChallenge.count === 0) {
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_INVALID',
        'Your verification session is invalid or has expired. Please sign in again.'
      );
    }

    const session = await issueSession(prisma, config, challenge.userId, context);
    await audit('LOGIN_SUCCEEDED', context, {
      actorId: challenge.userId,
      actorEmail: challenge.user.email,
      metadata: { twoFactor: true },
    });
    return { user: toAuthUser(challenge.user), session };
  };

  const validateSession = async (rawToken: string): Promise<AuthenticatedSession | null> => {
    if (!rawToken) return null;
    const tokenHash = sha256Hex(rawToken);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: { user: { include: { systemRoles: true } } },
    });
    const now = new Date();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= now ||
      session.user.deletedAt
    ) {
      return null;
    }

    const lastUsedMs = session.lastUsedAt?.getTime() ?? 0;
    if (now.getTime() - lastUsedMs > SESSION_TOUCH_INTERVAL_MS) {
      try {
        await prisma.session.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { lastUsedAt: now },
        });
      } catch (error) {
        logger.warn(
          { errorName: error instanceof Error ? error.name : 'UnknownError' },
          'Session activity update failed'
        );
      }
    }

    return { sessionId: session.id, rawToken, user: session.user };
  };

  /** Ensures the session was not revoked between auth middleware and an action. */
  const isSessionActive = async (sessionId: string, userId: string): Promise<boolean> => {
    const session = await prisma.session.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    return Boolean(session);
  };

  const logout = async (
    sessionId: string,
    user: { id: string; email: string },
    context: AuthRequestContext
  ) => {
    await prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await audit('LOGOUT', context, { actorId: user.id, actorEmail: user.email });
  };

  const requestPasswordReset = async (emailInput: string, context: AuthRequestContext) => {
    const email = normalizeEmail(emailInput);
    const user = await findUserWithRoles({ email });
    if (!user || !user.emailVerifiedAt) return;

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: now },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          requestedIp: hashIpAddress(config.authSecret, context.ip),
        },
      });
    });

    await audit('PASSWORD_RESET_REQUESTED', context, {
      actorId: user.id,
      actorEmail: user.email,
    });
    const mail = buildPasswordResetEmail(config.appUrl, user.name, rawToken);
    await sendTransactionalEmail({
      prisma,
      mailer,
      logger,
      userId: user.id,
      to: user.email,
      type: EmailType.PASSWORD_RESET,
      templateKey: 'auth.password_reset',
      subject: mail.subject,
      text: mail.text,
    });
  };

  const resetPassword = async (
    rawToken: string,
    newPassword: string,
    context: AuthRequestContext
  ) => {
    const tokenHash = sha256Hex(rawToken);
    const now = new Date();
    const token = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!token || token.usedAt || token.expiresAt <= now) {
      throw new AppError(
        400,
        'INVALID_OR_EXPIRED_TOKEN',
        'This password reset link is invalid or has expired. Request a new one.'
      );
    }

    const user = await findUserWithRoles({ id: token.userId });
    if (!user || !user.emailVerifiedAt) {
      throw new AppError(
        400,
        'INVALID_OR_EXPIRED_TOKEN',
        'This password reset link is invalid or has expired. Request a new one.'
      );
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count === 0) {
        throw new AppError(
          400,
          'INVALID_OR_EXPIRED_TOKEN',
          'This password reset link is invalid or has expired. Request a new one.'
        );
      }
      await tx.passwordResetToken.updateMany({
        where: { userId: token.userId, usedAt: null },
        data: { usedAt: now },
      });
      await tx.user.update({
        where: { id: token.userId },
        data: { passwordHash },
      });
      await tx.session.updateMany({
        where: { userId: token.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.twoFactorChallenge.deleteMany({ where: { userId: token.userId } });
    });

    await audit('PASSWORD_RESET_COMPLETED', context, {
      actorId: user.id,
      actorEmail: user.email,
    });
    return { reset: true as const };
  };

  const changePassword = async (
    session: AuthenticatedSession,
    currentPassword: string,
    newPassword: string,
    context: AuthRequestContext
  ) => {
    const storedHash = session.user.passwordHash;
    if (!storedHash) {
      throw new AppError(
        400,
        'PASSWORD_NOT_SET',
        'This account signs in with a linked provider and has no password to change.'
      );
    }
    const valid = await verifyPassword(storedHash, currentPassword);
    if (!valid) {
      await audit('PASSWORD_CHANGE_FAILED', context, {
        actorId: session.user.id,
        actorEmail: session.user.email,
      });
      throw new AppError(403, 'INCORRECT_PASSWORD', 'Current password is incorrect.');
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: session.user.id },
        data: { passwordHash },
      });
      await tx.session.updateMany({
        where: {
          userId: session.user.id,
          revokedAt: null,
          id: { not: session.sessionId },
        },
        data: { revokedAt: now },
      });
      await tx.twoFactorChallenge.deleteMany({ where: { userId: session.user.id } });
    });

    await audit('PASSWORD_CHANGED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
    });
    return { changed: true as const };
  };

  const updateProfile = async (
    session: AuthenticatedSession,
    patch: {
      name?: string;
      affiliation?: string;
      country?: string;
      interests?: string[];
      coiInstitutions?: string[];
      orcid?: string | null;
      bio?: string | null;
      avatarUrl?: string | null;
    },
    context: AuthRequestContext
  ) => {
    const data: Prisma.UserUpdateInput = {};
    const changedFields: string[] = [];
    if (patch.name !== undefined) {
      data.name = patch.name.trim();
      changedFields.push('name');
    }
    if (patch.affiliation !== undefined) {
      data.affiliation = patch.affiliation.trim();
      changedFields.push('affiliation');
    }
    if (patch.country !== undefined) {
      data.country = patch.country.trim();
      changedFields.push('country');
    }
    if (patch.interests !== undefined) {
      data.interests = patch.interests;
      changedFields.push('interests');
    }
    if (patch.coiInstitutions !== undefined) {
      data.coiInstitutions = patch.coiInstitutions;
      changedFields.push('coiInstitutions');
    }
    if (patch.orcid !== undefined) {
      data.orcid = patch.orcid === null ? null : patch.orcid.trim() || null;
      changedFields.push('orcid');
    }
    if (patch.bio !== undefined) {
      data.bio = patch.bio === null ? null : patch.bio.trim() || null;
      changedFields.push('bio');
    }
    if (patch.avatarUrl !== undefined) {
      data.avatarUrl = patch.avatarUrl === null ? null : patch.avatarUrl.trim() || null;
      changedFields.push('avatarUrl');
    }

    if (changedFields.length === 0) {
      const current = await findUserWithRoles({ id: session.user.id });
      if (!current) throw new AppError(401, 'AUTH_REQUIRED', 'Authentication is required.');
      return { user: toAuthUser(current) };
    }

    const updated = await prisma.user.update({
      where: { id: session.user.id },
      data,
      include: { systemRoles: true },
    });
    await audit('PROFILE_UPDATED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
      metadata: { fields: changedFields.join(',') },
    });
    return { user: toAuthUser(updated) };
  };

  const startTwoFactorSetup = async (session: AuthenticatedSession, context: AuthRequestContext) => {
    if (session.user.twoFactorEnabled) {
      throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled.');
    }

    const secret = generateTotpSecret();
    const secretEncrypted = encryptTwoFactorSecret(config.twoFactorEncryptionKey, secret);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.twoFactorCredential.upsert({
        where: { userId: session.user.id },
        create: { userId: session.user.id, secretEncrypted },
        update: { secretEncrypted, confirmedAt: null, lastUsedStep: null },
      });
      await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: session.user.id } });
      await tx.twoFactorChallenge.deleteMany({
        where: { userId: session.user.id, OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }] },
      });
    });

    return {
      secret,
      otpauthUri: buildOtpAuthUri(session.user.email, secret),
    };
  };

  const enableTwoFactor = async (
    session: AuthenticatedSession,
    code: string,
    context: AuthRequestContext
  ) => {
    if (session.user.twoFactorEnabled) {
      throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled.');
    }
    const credential = await prisma.twoFactorCredential.findUnique({
      where: { userId: session.user.id },
    });
    if (!credential || credential.confirmedAt) {
      throw new AppError(
        409,
        'TWO_FACTOR_SETUP_REQUIRED',
        'Start two-factor setup before enabling it.'
      );
    }

    const now = new Date();
    let step: number | null = null;
    try {
      const secret = decryptTwoFactorSecret(
        config.twoFactorEncryptionKey,
        credential.secretEncrypted
      );
      step = verifyTotpCode(secret, code, now.getTime());
    } catch {
      step = null;
    }
    if (step === null) {
      throw new AppError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid verification code.');
    }

    const recoveryCodes = generateRecoveryCodes(10);
    const hashes = recoveryCodes.map((recoveryCode) =>
      hmacHex(config.authSecret, `aicms-recovery-v1:${normalizeRecoveryCode(recoveryCode)}`)
    );

    await prisma.$transaction(async (tx) => {
      const confirmed = await tx.twoFactorCredential.updateMany({
        where: { userId: session.user.id, confirmedAt: null },
        data: { confirmedAt: now, lastUsedStep: BigInt(step) },
      });
      if (confirmed.count === 0) {
        throw new AppError(409, 'TWO_FACTOR_ALREADY_ENABLED', 'Two-factor authentication is already enabled.');
      }
      await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: session.user.id } });
      await tx.twoFactorRecoveryCode.createMany({
        data: hashes.map((codeHash) => ({ userId: session.user.id, codeHash })),
      });
      await tx.user.update({
        where: { id: session.user.id },
        data: { twoFactorEnabled: true },
      });
    });

    await audit('TWO_FACTOR_ENABLED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
    });
    return { enabled: true as const, recoveryCodes };
  };

  const disableTwoFactor = async (
    session: AuthenticatedSession,
    password: string,
    code: string,
    context: AuthRequestContext
  ) => {
    if (!session.user.twoFactorEnabled) {
      throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not enabled.');
    }
    const credential = await prisma.twoFactorCredential.findUnique({
      where: { userId: session.user.id },
    });
    if (!credential?.confirmedAt || !session.user.passwordHash) {
      throw new AppError(409, 'TWO_FACTOR_NOT_ENABLED', 'Two-factor authentication is not enabled.');
    }

    const passwordValid = await verifyPassword(session.user.passwordHash, password);
    if (!passwordValid) {
      throw new AppError(403, 'INCORRECT_PASSWORD', 'Current password is incorrect.');
    }

    const now = new Date();
    let verified = false;

    if (/^\d{6}$/.test(code)) {
      try {
        const secret = decryptTwoFactorSecret(
          config.twoFactorEncryptionKey,
          credential.secretEncrypted
        );
        const step = verifyTotpCode(secret, code, now.getTime());
        if (
          step !== null &&
          (credential.lastUsedStep === null || BigInt(step) > credential.lastUsedStep)
        ) {
          verified = true;
        }
      } catch {
        verified = false;
      }
    } else {
      const normalized = normalizeRecoveryCode(code);
      if (normalized.length > 0) {
        const codeHash = hmacHex(config.authSecret, `aicms-recovery-v1:${normalized}`);
        const recovery = await prisma.twoFactorRecoveryCode.findFirst({
          where: { userId: session.user.id, codeHash, usedAt: null },
          select: { id: true },
        });
        if (recovery) {
          const consumed = await prisma.twoFactorRecoveryCode.updateMany({
            where: { id: recovery.id, usedAt: null },
            data: { usedAt: now },
          });
          verified = consumed.count > 0;
        }
      }
    }

    if (!verified) {
      await audit('TWO_FACTOR_DISABLE_FAILED', context, {
        actorId: session.user.id,
        actorEmail: session.user.email,
      });
      throw new AppError(401, 'INVALID_TWO_FACTOR_CODE', 'Invalid verification code.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: session.user.id },
        data: { twoFactorEnabled: false },
      });
      await tx.twoFactorCredential.deleteMany({ where: { userId: session.user.id } });
      await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: session.user.id } });
      await tx.twoFactorChallenge.deleteMany({ where: { userId: session.user.id } });
      await tx.session.updateMany({
        where: { userId: session.user.id, revokedAt: null, id: { not: session.sessionId } },
        data: { revokedAt: now },
      });
    });

    await audit('TWO_FACTOR_DISABLED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
    });
    return { enabled: false as const };
  };

  const listSessions = async (session: AuthenticatedSession) => {
    const now = new Date();
    const sessions = await prisma.session.findMany({
      where: { userId: session.user.id, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        lastUsedAt: true,
        expiresAt: true,
        userAgent: true,
      },
    });
    return sessions.map((entry) => ({
      id: entry.id,
      createdAt: entry.createdAt.toISOString(),
      lastUsedAt: entry.lastUsedAt?.toISOString() ?? null,
      expiresAt: entry.expiresAt.toISOString(),
      userAgent: entry.userAgent,
      current: entry.id === session.sessionId,
    }));
  };

  const revokeSession = async (
    session: AuthenticatedSession,
    targetSessionId: string,
    context: AuthRequestContext
  ) => {
    const target = await prisma.session.findFirst({
      where: { id: targetSessionId, userId: session.user.id },
      select: { id: true, revokedAt: true },
    });
    if (!target) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found.');
    }
    if (!target.revokedAt) {
      await prisma.session.update({
        where: { id: target.id },
        data: { revokedAt: new Date() },
      });
    }
    await audit('SESSION_REVOKED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
      metadata: { sessionId: target.id },
    });
    return { revoked: true as const, revokedCurrent: target.id === session.sessionId };
  };

  const revokeOtherSessions = async (
    session: AuthenticatedSession,
    context: AuthRequestContext
  ) => {
    const result = await prisma.session.updateMany({
      where: { userId: session.user.id, revokedAt: null, id: { not: session.sessionId } },
      data: { revokedAt: new Date() },
    });
    await audit('OTHER_SESSIONS_REVOKED', context, {
      actorId: session.user.id,
      actorEmail: session.user.email,
      metadata: { revokedCount: result.count },
    });
    return { revokedCount: result.count };
  };

  const getUser = async (userId: string): Promise<AuthUserDto | null> => {
    const user = await findUserWithRoles({ id: userId });
    return user ? toAuthUser(user) : null;
  };

  /**
   * Development-only user switcher: ends the caller's session (if any), creates
   * a normal session for the target user and records both in the audit log.
   * It grants no role beyond what the target user already holds.
   */
  const devSwitchUser = async (
    targetUserId: string,
    previous: AuthenticatedSession | null,
    context: AuthRequestContext
  ) => {
    const target = await findUserWithRoles({ id: targetUserId });
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
    }

    if (previous) {
      await prisma.session.updateMany({
        where: { id: previous.sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await audit('LOGOUT', context, {
        actorId: previous.user.id,
        actorEmail: previous.user.email,
        metadata: { reason: 'dev_user_switch' },
      });
    }

    const session = await issueSession(prisma, config, target.id, context);
    await audit('DEV_USER_SWITCHED', context, {
      actorId: target.id,
      actorEmail: target.email,
      metadata: { previousUserId: previous?.user.id ?? null },
    });

    return { user: toAuthUser(target), session };
  };

  /** Accounts available in the development switcher with their current roles. */
  const listSwitchableUsers = async () => {
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: {
        systemRoles: true,
        memberships: {
          include: {
            roles: true,
            conference: { select: { id: true, name: true, acronym: true, year: true } },
          },
        },
      },
    });

    return users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      isTestAccount: user.email.endsWith('@aicms.local'),
      systemRoles: user.systemRoles.map((entry) => entry.role),
      conferenceRoles: user.memberships
        .map((membership) => ({
          conferenceId: membership.conferenceId,
          conference: `${membership.conference.acronym} ${membership.conference.year}`,
          name: membership.conference.name,
          status: membership.status,
          roles: membership.roles.map((entry) => entry.role),
        }))
        .sort((left, right) => left.conference.localeCompare(right.conference)),
    }));
  };

  return {
    register,
    verifyEmail,
    resendVerification,
    login,
    verifyTwoFactor,
    validateSession,
    isSessionActive,
    logout,
    requestPasswordReset,
    resetPassword,
    changePassword,
    updateProfile,
    startTwoFactorSetup,
    enableTwoFactor,
    disableTwoFactor,
    listSessions,
    revokeSession,
    revokeOtherSessions,
    getUser,
    devSwitchUser,
    listSwitchableUsers,
  };
};
