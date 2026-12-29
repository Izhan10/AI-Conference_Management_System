import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const serverDir = path.join(root, 'server');
const runtimeDir = path.join(root, 'e2e', '.runtime');
const mailOutboxDir = path.join(runtimeDir, 'mail-outbox');
const storageDir = path.join(runtimeDir, 'storage');
const screenshotsDir = path.join(root, 'e2e', 'screenshots');

const API_PORT = 4100;
const WEB_PORT = 3100;
const API_URL = `http://127.0.0.1:${API_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;

const readVar = (file, key) => {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return null;
  const text = fs.readFileSync(full, 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  if (!line) return null;
  return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '') || null;
};

const targetOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return 'INVALID';
  }
};

const testUrl = readVar('.env.e2e', 'TEST_DATABASE_URL');
const mainUrl = readVar('server/.env', 'DATABASE_URL');
if (!testUrl) {
  console.error('TEST_DATABASE_URL is missing from .env.e2e.');
  process.exit(1);
}
if (mainUrl && (mainUrl === testUrl || targetOf(mainUrl) === targetOf(testUrl))) {
  console.error('TEST_DATABASE_URL points at the MAIN database. Refusing to run.');
  process.exit(1);
}

fs.mkdirSync(mailOutboxDir, { recursive: true });
fs.mkdirSync(storageDir, { recursive: true });
fs.mkdirSync(screenshotsDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const waitForUrl = async (url, label, timeoutMs = 90_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        console.log(`[e2e] ${label} is ready at ${url}`);
        return;
      }
    } catch {
      // retry
    }
    await sleep(500);
  }
  throw new Error(`${label} did not become ready at ${url} within ${timeoutMs}ms`);
};

const killTree = (child) => {
  if (!child || !child.pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
};

// 1. Reset test DB and runtime folders
console.log('[e2e] Resetting test database...');
const reset = spawnSync(process.execPath, [path.join(root, 'e2e', 'scripts', 'reset-db.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (reset.status !== 0) {
  process.exit(reset.status ?? 1);
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

let apiProc = null;
let webProc = null;
let exitCode = 1;

try {
  // 2. Start real backend API against TEST_DATABASE_URL with MAIL_TRANSPORT=file
  const apiEnv = {
    ...process.env,
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    DATABASE_URL: testUrl,
    MAIL_TRANSPORT: 'file',
    MAIL_OUTBOX_DIR: mailOutboxDir,
    STORAGE_ROOT: storageDir,
    APP_ORIGIN: WEB_URL,
    APP_URL: WEB_URL,
    API_PUBLIC_URL: API_URL,
    REQUIRE_EMAIL_VERIFICATION: 'true',
    ENABLE_DEV_SWITCHER: 'false',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX: '100000',
    LOG_LEVEL: 'warn',
  };

  console.log(`[e2e] Starting API server on ${API_URL}...`);
  const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  apiProc = spawn(process.execPath, [tsxCli, 'src/server.ts'], {
    cwd: serverDir,
    env: apiEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  apiProc.stdout.on('data', (chunk) => process.stdout.write(`[api] ${chunk}`));
  apiProc.stderr.on('data', (chunk) => process.stderr.write(`[api] ${chunk}`));

  // 3. Start real frontend Vite dev server proxying /api -> 127.0.0.1:4100
  const webEnv = {
    ...process.env,
    API_PROXY_TARGET: API_URL,
    DISABLE_HMR: 'true',
  };

  console.log(`[e2e] Starting Vite dev server on ${WEB_URL}...`);
  const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
  webProc = spawn(process.execPath, [viteCli, '--port', String(WEB_PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: root,
    env: webEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  webProc.stdout.on('data', (chunk) => process.stdout.write(`[web] ${chunk}`));
  webProc.stderr.on('data', (chunk) => process.stderr.write(`[web] ${chunk}`));

  await Promise.all([
    waitForUrl(`${API_URL}/api/v1/health/ready`, 'API server'),
    waitForUrl(`http://127.0.0.1:${WEB_PORT}`, 'Vite web server'),
  ]);

  // 4. Run Playwright test suite
  const extraArgs = process.argv.slice(2);
  console.log('[e2e] Running Playwright tests...');
  const pwCli = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  const pw = spawnSync(
    process.execPath,
    [pwCli, 'test', '--config=playwright.config.ts', ...extraArgs],
    {
      cwd: root,
      env: { ...process.env, E2E_RUN: '1' },
      stdio: 'inherit',
    }
  );
  exitCode = pw.status ?? 1;
} finally {
  console.log('[e2e] Shutting down API and Vite servers...');
  killTree(webProc);
  killTree(apiProc);
}

process.exit(exitCode);
