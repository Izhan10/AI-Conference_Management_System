import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

const forbiddenMarkers = [
  'DATABASE_URL',
  'TEST_DATABASE_URL',
  'APP_ORIGIN',
  'RATE_LIMIT_MAX',
  'RATE_LIMIT_WINDOW_MS',
  'TRUST_PROXY',
  'STORAGE_ROOT',
  'JSON_BODY_LIMIT',
  'API_PROXY_TARGET',
  'GEMINI_API_KEY',
  'AUTH_SECRET',
  'TWO_FACTOR_ENCRYPTION_KEY',
  'SMTP_URL',
  'OAUTH_GOOGLE_CLIENT_SECRET',
  'OAUTH_MICROSOFT_CLIENT_SECRET',
  'SESSION_COOKIE_NAME',
  'postgresql://',
  'postgres://',
  'server/.env',
];

const textExtensions = new Set(['.html', '.js', '.mjs', '.cjs', '.css', '.json', '.txt', '.svg']);

const walk = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)));
    } else if (entry.isFile() && textExtensions.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }
  return files;
};

let files;
try {
  files = await walk(dist);
} catch {
  console.error('Frontend build output not found. Run "npm run build:web" first.');
  process.exit(1);
}

if (files.length === 0) {
  console.error('No frontend build files were found in dist/.');
  process.exit(1);
}

const findings = [];
for (const file of files) {
  const content = await readFile(file, 'utf8');
  for (const marker of forbiddenMarkers) {
    if (content.includes(marker)) {
      findings.push(`${path.relative(root, file)} contains forbidden marker "${marker}"`);
    }
  }
}

if (findings.length > 0) {
  console.error('Frontend build may expose backend configuration:');
  for (const finding of findings) console.error(`- ${finding}`);
  process.exit(1);
}

console.log(
  `Frontend build verified: ${files.length} text files scanned, no backend configuration markers found.`
);
