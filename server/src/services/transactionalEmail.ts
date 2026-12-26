import type { Logger } from 'pino';
import type { PrismaClient } from '../generated/prisma/client.js';
import { EmailType } from '../generated/prisma/enums.js';
import {
  EMAIL_OTP_MAX_ATTEMPTS,
  EMAIL_OTP_TTL_MINUTES,
} from '../auth/emailOtp.js';
import { MailDeliveryError, type Mailer } from './mailer.js';

interface TransactionalEmailInput {
  prisma: PrismaClient;
  mailer: Mailer;
  logger: Logger;
  userId?: string;
  conferenceId?: string;
  to: string;
  type: EmailType;
  templateKey: string;
  subject: string;
  text: string;
}

const safeErrorCode = (error: unknown): string => {
  if (error instanceof MailDeliveryError) return error.code.slice(0, 64);
  return 'MAIL_DELIVERY_FAILED';
};

/**
 * Sends a transactional e-mail and records delivery metadata only. Message
 * bodies, action links and tokens are intentionally never stored or logged.
 * Delivery failures are recorded and do not throw to callers so account
 * enumeration remains impossible; users can request a resend.
 */
export const sendTransactionalEmail = async (input: TransactionalEmailInput): Promise<void> => {
  let deliveryId: string | null = null;
  try {
    const delivery = await input.prisma.emailDelivery.create({
      data: {
        toEmail: input.to,
        type: input.type,
        templateKey: input.templateKey,
        status: 'QUEUED',
        ...(input.userId ? { userId: input.userId } : {}),
        ...(input.conferenceId ? { conferenceId: input.conferenceId } : {}),
      },
      select: { id: true },
    });
    deliveryId = delivery.id;
  } catch (error) {
    input.logger.warn(
      { errorName: error instanceof Error ? error.name : 'UnknownError', templateKey: input.templateKey },
      'Could not record e-mail delivery metadata'
    );
    return;
  }

  try {
    const result = await input.mailer.send({
      to: input.to,
      subject: input.subject,
      text: input.text,
    });
    await input.prisma.emailDelivery.update({
      where: { id: deliveryId },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        ...(result.providerMessageId
          ? { providerMessageId: result.providerMessageId.slice(0, 255) }
          : {}),
      },
    });
  } catch (error) {
    const errorCode = safeErrorCode(error);
    try {
      await input.prisma.emailDelivery.update({
        where: { id: deliveryId },
        data: { status: 'FAILED', errorCode },
      });
    } catch {
      // Delivery failure is already being logged; metadata update is best effort.
    }
    input.logger.warn(
      { deliveryId, errorCode, templateKey: input.templateKey },
      'Transactional e-mail delivery failed'
    );
  }
};

export const PASSWORD_RESET_TTL_MINUTES = 30;

const firstName = (name: string): string => name.trim().split(/\s+/)[0] || 'there';

export const buildVerificationEmail = (
  name: string,
  code: string
): { subject: string; text: string } => ({
  subject: 'Your AICMS verification code',
  text: [
    `Hello ${firstName(name)},`,
    '',
    'Thank you for registering on AICMS. Enter this verification code to activate your account:',
    '',
    `    ${code}`,
    '',
    `This code expires in ${EMAIL_OTP_TTL_MINUTES} minutes and can be used once.`,
    `You can try the code up to ${EMAIL_OTP_MAX_ATTEMPTS} times before requesting a new one.`,
    'If you did not create this account, you can ignore this message.',
  ].join('\n'),
});

export const buildPasswordResetEmail = (
  appUrl: string,
  name: string,
  token: string
): { subject: string; text: string } => {
  const link = `${appUrl}/#/reset-password?token=${encodeURIComponent(token)}`;
  return {
    subject: 'Reset your AICMS password',
    text: [
      `Hello ${firstName(name)},`,
      '',
      'We received a request to reset your AICMS password. Use the link below to choose a new password:',
      link,
      '',
      `This link expires in ${PASSWORD_RESET_TTL_MINUTES} minutes and can be used once.`,
      'If you did not request a password reset, you can ignore this message; your password has not changed.',
    ].join('\n'),
  };
};
