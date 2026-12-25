import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type Request } from 'express';
import type { AppConfig } from '../../config/env.js';
import { AppError } from '../errors.js';
import { sendData } from '../respond.js';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Only requests originating from this machine may read the developer outbox. */
export const isLoopbackRequest = (req: Request): boolean =>
  LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '');

interface OutboxFile {
  to?: unknown;
  subject?: unknown;
  text?: unknown;
  createdAt?: unknown;
}

export interface OutboxMessage {
  id: string;
  to: string;
  subject: string;
  body: string;
  date: string;
}

const readOutboxMessages = async (outboxDir: string): Promise<OutboxMessage[]> => {
  let entries: string[];
  try {
    entries = await readdir(outboxDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const messages: OutboxMessage[] = [];
  for (const entry of entries) {
    if (!entry.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(
        await readFile(path.join(outboxDir, entry), 'utf8')
      ) as OutboxFile;
      messages.push({
        id: entry,
        to: typeof parsed.to === 'string' ? parsed.to : '',
        subject: typeof parsed.subject === 'string' ? parsed.subject : '',
        body: typeof parsed.text === 'string' ? parsed.text : '',
        date: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      });
    } catch {
      // Skip files that are not (yet) valid outbox messages.
    }
  }

  return messages
    .sort((left, right) => Date.parse(right.date) - Date.parse(left.date))
    .slice(0, 100);
};

/**
 * Read-only access to the development file-mail outbox. Mounted only when the
 * app runs with the file transport outside production; each request is also
 * restricted to loopback callers.
 */
export const createMailOutboxRouter = ({ config }: { config: AppConfig }): Router => {
  const router = Router();

  router.get('/dev/mail-outbox', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      throw new AppError(404, 'ROUTE_NOT_FOUND', `No API route matches ${req.method} ${req.path}.`);
    }
    sendData(res, { messages: await readOutboxMessages(config.mailOutboxDir) });
  });

  return router;
};
