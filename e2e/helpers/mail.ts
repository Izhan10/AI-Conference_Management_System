import fs from 'node:fs';
import path from 'node:path';
import { MAIL_OUTBOX_DIR } from './env';

export interface OutboxMessage {
  file: string;
  id: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  createdAt: string;
}

/** Reads the real file-transport outbox written by the running API server. */
export const readOutbox = (): OutboxMessage[] => {
  if (!fs.existsSync(MAIL_OUTBOX_DIR)) return [];
  const messages: OutboxMessage[] = [];
  for (const file of fs.readdirSync(MAIL_OUTBOX_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(MAIL_OUTBOX_DIR, file), 'utf8'));
      messages.push({ file, ...parsed });
    } catch {
      // A partially written file is retried on the next poll.
    }
  }
  return messages.sort((a, b) => a.file.localeCompare(b.file));
};

export const messagesTo = (email: string): OutboxMessage[] =>
  readOutbox().filter((m) => m.to.toLowerCase() === email.toLowerCase());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const waitForMail = async (
  predicate: (message: OutboxMessage) => boolean,
  timeoutMs = 30000
): Promise<OutboxMessage> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = readOutbox().find(predicate);
    if (found) return found;
    await sleep(500);
  }
  throw new Error(`No outbox message matched within ${timeoutMs}ms`);
};

/** Latest 6-digit verification code e-mailed to an address. */
export const latestOtpFor = async (email: string, timeoutMs = 30000): Promise<string> => {
  const message = await waitForMail(
    (m) =>
      m.to.toLowerCase() === email.toLowerCase() &&
      m.subject.includes('verification code') &&
      /\b\d{6}\b/.test(m.text),
    timeoutMs
  );
  const match = message.text.match(/\b(\d{6})\b/);
  if (!match) throw new Error(`Verification code not found in message ${message.file}`);
  return match[1];
};

/** Latest co-author invitation link e-mailed to an address. */
export const latestCoAuthorInviteFor = async (
  email: string,
  timeoutMs = 30000
): Promise<{ message: OutboxMessage; token: string; path: string }> => {
  const message = await waitForMail(
    (m) =>
      m.to.toLowerCase() === email.toLowerCase() &&
      m.text.includes('/#/invite/co-author/'),
    timeoutMs
  );
  const match = message.text.match(/\/#(\/invite\/co-author\/([A-Za-z0-9_-]+))/);
  if (!match) throw new Error(`Invitation link not found in message ${message.file}`);
  return { message, token: match[2], path: match[1] };
};
