import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runtimeDir = path.join(root, 'e2e', '.runtime');
const mailOutboxDir = path.join(runtimeDir, 'mail-outbox');
const storageDir = path.join(runtimeDir, 'storage');
const stateFile = path.join(runtimeDir, 'state.json');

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
  throw new Error('TEST_DATABASE_URL is missing from .env.e2e.');
}
if (mainUrl && (mainUrl === testUrl || targetOf(mainUrl) === targetOf(testUrl))) {
  throw new Error('TEST_DATABASE_URL points at the MAIN database. Refusing to reset.');
}

console.log(`[e2e:reset] Target test DB: ${targetOf(testUrl)}`);

const require = createRequire(path.join(root, 'server/package.json'));
const { Client } = require('pg');

const client = new Client({ connectionString: testUrl, connectionTimeoutMillis: 30000 });
await client.connect();
try {
  const { rows } = await client.query(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `);

  if (rows.length > 0) {
    const tableList = rows.map((r) => `"public"."${r.tablename}"`).join(', ');
    await client.query(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`);
    console.log(`[e2e:reset] Truncated ${rows.length} tables in test DB.`);
  }
} finally {
  await client.end();
}

// Clear runtime artifacts (outbox, uploaded test files, state)
for (const dir of [mailOutboxDir, storageDir]) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}
fs.rmSync(stateFile, { force: true });
console.log('[e2e:reset] Cleared mail-outbox, storage, and state.json.');
