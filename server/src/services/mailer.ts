import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { AppConfig } from '../config/env.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface SentMail {
  providerMessageId?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<SentMail>;
}

export class MailDeliveryError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'MailDeliveryError';
    this.code = code;
  }
}

const createFileMailer = (outboxDir: string, logInvitationLinks: boolean): Mailer => ({
  async send(message) {
    await mkdir(outboxDir, { recursive: true });
    const fileName = `${Date.now()}-${randomUUID()}.json`;
    const filePath = path.join(outboxDir, fileName);
    // Development-only transport. Production configuration requires SMTP.
    await writeFile(
      filePath,
      JSON.stringify(
        {
          to: message.to,
          subject: message.subject,
          text: message.text,
          createdAt: new Date().toISOString(),
        },
        null,
        2
      ),
      { encoding: 'utf8', mode: 0o600 }
    );
    if (logInvitationLinks && /invitation/i.test(message.subject)) {
      const links = message.text.match(/https?:\/\/[^\s<>"']+/g) ?? [];
      for (const link of links) {
        console.info(`[MAIL] Invitation link: ${link.replace(/[),.;]+$/, '')}`);
      }
    }
    return { providerMessageId: `file:${fileName}` };
  },
});

const createSmtpMailer = (smtpUrl: string, from: string): Mailer => {
  const transporter = nodemailer.createTransport(smtpUrl);
  return {
    async send(message) {
      const info = await transporter.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      return { providerMessageId: typeof info.messageId === 'string' ? info.messageId : undefined };
    },
  };
};

export const createMailer = (
  config: Pick<AppConfig, 'nodeEnv' | 'mailTransport' | 'mailOutboxDir' | 'smtpUrl' | 'mailFrom'>
): Mailer => {
  if (config.mailTransport === 'smtp') {
    if (!config.smtpUrl) {
      throw new Error('SMTP transport requires smtpUrl');
    }
    return createSmtpMailer(config.smtpUrl, config.mailFrom);
  }
  if (config.mailTransport === 'file') {
    return createFileMailer(config.mailOutboxDir, config.nodeEnv === 'development');
  }
  return {
    async send() {
      throw new MailDeliveryError('MAIL_DISABLED', 'E-mail delivery is disabled.');
    },
  };
};
