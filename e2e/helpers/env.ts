import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(E2E_DIR, '..');
export const SERVER_DIR = path.join(ROOT, 'server');
export const RUNTIME_DIR = path.join(E2E_DIR, '.runtime');
export const MAIL_OUTBOX_DIR = path.join(RUNTIME_DIR, 'mail-outbox');
export const STORAGE_DIR = path.join(RUNTIME_DIR, 'storage');
export const SCREENSHOT_DIR = path.join(E2E_DIR, 'screenshots');
export const STATE_FILE = path.join(RUNTIME_DIR, 'state.json');
export const PROCESSES_FILE = path.join(RUNTIME_DIR, 'processes.json');

export const API_PORT = 4100;
export const WEB_PORT = 3100;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
export const WEB_URL = `http://localhost:${WEB_PORT}`;

const readVar = (file: string, key: string): string | null => {
  if (!fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  if (!line) return null;
  return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') || null;
};

export const testDatabaseUrl = (): string => {
  const url = readVar(path.join(ROOT, '.env.e2e'), 'TEST_DATABASE_URL');
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is missing from .env.e2e. Create a separate test database and add it before running E2E tests.'
    );
  }
  return url;
};

const targetOf = (url: string): string => {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return 'INVALID';
  }
};

/** Hard safety gate: the test database must differ from the main database. */
export const assertTestDbIsSeparate = (): void => {
  const testUrl = testDatabaseUrl();
  const mainUrl = readVar(path.join(SERVER_DIR, '.env'), 'DATABASE_URL');
  if (mainUrl && (mainUrl === testUrl || targetOf(mainUrl) === targetOf(testUrl))) {
    throw new Error(
      'TEST_DATABASE_URL points at the MAIN database. Refusing to run: use a separate test database.'
    );
  }
};

export const apiEnv = (): NodeJS.ProcessEnv => ({
  ...process.env,
  NODE_ENV: 'test',
  HOST: '127.0.0.1',
  PORT: String(API_PORT),
  DATABASE_URL: testDatabaseUrl(),
  MAIL_TRANSPORT: 'file',
  MAIL_OUTBOX_DIR,
  STORAGE_ROOT: STORAGE_DIR,
  APP_ORIGIN: WEB_URL,
  APP_URL: WEB_URL,
  API_PUBLIC_URL: API_URL,
  REQUIRE_EMAIL_VERIFICATION: 'true',
  ENABLE_DEV_USER_SWITCHER: 'false',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '100000',
  LOG_LEVEL: 'warn',
});
