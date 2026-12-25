import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createMailer } from '../src/services/mailer.js';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const createOutbox = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'aicms-mailer-test-'));
  temporaryDirectories.push(directory);
  return path.join(directory, 'outbox');
};

describe('file mail transport', () => {
  it('prints invitation links to the API terminal only in development', async () => {
    const outbox = await createOutbox();
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const config = loadConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://aicms:aicms@localhost:5432/aicms',
      MAIL_TRANSPORT: 'file',
      MAIL_OUTBOX_DIR: outbox,
    });
    const mailer = createMailer(config);

    await mailer.send({
      to: 'invitee@example.test',
      subject: 'Invitation to the Program Committee',
      text: 'Accept here: https://app.example.test/#/invite/test-token.\n',
    });
    await mailer.send({
      to: 'user@example.test',
      subject: 'Reset your AICMS password',
      text: 'Reset here: https://app.example.test/#/reset-password?token=reset-token',
    });

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      '[MAIL] Invitation link: https://app.example.test/#/invite/test-token'
    );
  });

  it('does not print invitation links outside development', async () => {
    const outbox = await createOutbox();
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://aicms:aicms@localhost:5432/aicms',
      MAIL_TRANSPORT: 'file',
      MAIL_OUTBOX_DIR: outbox,
    });

    await createMailer(config).send({
      to: 'invitee@example.test',
      subject: 'Co-author invitation',
      text: 'Invitation: https://app.example.test/invite/test-token',
    });

    expect(log).not.toHaveBeenCalled();
  });
});
