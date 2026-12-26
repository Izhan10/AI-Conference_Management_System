import type { Logger } from 'pino';
import type { AppConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { EmailType } from '../generated/prisma/enums.js';
import type { Mailer } from '../services/mailer.js';
import {
  buildVerificationEmail,
  sendTransactionalEmail,
} from '../services/transactionalEmail.js';
import {
  EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
  EMAIL_OTP_TTL_MINUTES,
  generateEmailOtp,
  hashEmailOtp,
} from './emailOtp.js';

export interface EmailVerificationUser {
  id: string;
  email: string;
  name: string;
}

export interface IssuedEmailOtp {
  code: string;
  expiresAt: Date;
}

interface EmailOtpRecord {
  email: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  sentAt: Date;
  consumedAt: null;
}

export interface EmailVerificationServiceDependencies {
  config: AppConfig;
  prisma: PrismaClient;
  logger: Logger;
  mailer: Mailer;
}

const isPrismaUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === 'P2002';

/**
 * Builds the OTP record inserted with a new account. Keeping this pure lets
 * local registration and Google registration create the user and first code in
 * the same transaction. The plaintext code is only passed to the mail builder.
 */
export const createEmailOtpRecord = (
  config: Pick<AppConfig, 'authSecret'>,
  user: { id: string; email: string },
  now = new Date()
): { code: string; data: EmailOtpRecord } => {
  const code = generateEmailOtp();
  return {
    code,
    data: {
      email: user.email,
      codeHash: hashEmailOtp(config.authSecret, user.id, code),
      expiresAt: new Date(now.getTime() + EMAIL_OTP_TTL_MINUTES * 60 * 1000),
      attempts: 0,
      sentAt: now,
      consumedAt: null,
    },
  };
};

export const createEmailVerificationService = ({
  config,
  prisma,
  logger,
  mailer,
}: EmailVerificationServiceDependencies) => {
  const issueOtp = async (
    user: { id: string; email: string },
    options: { enforceCooldown: boolean }
  ): Promise<IssuedEmailOtp | null> => {
    const now = new Date();
    const { code, data } = createEmailOtpRecord(config, user, now);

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

  const sendOtp = async (user: EmailVerificationUser, code: string): Promise<void> => {
    const mail = buildVerificationEmail(user.name, code);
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
  };

  return { issueOtp, sendOtp };
};

export type EmailVerificationService = ReturnType<typeof createEmailVerificationService>;
