import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const readVar = (file, key) => {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const line = text.split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  if (!line) return null;
  return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '');
};

const target = (value) => {
  try {
    const url = new URL(value);
    return `${url.host}${url.pathname}`;
  } catch {
    return 'INVALID';
  }
};

const testUrl = readVar('.env.e2e', 'TEST_DATABASE_URL');
const mainUrl = readVar('server/.env', 'DATABASE_URL');

console.log('test db host+name:', target(testUrl));
console.log('main db host+name:', target(mainUrl));
console.log('SEPARATE:', Boolean(testUrl) && testUrl !== mainUrl && target(testUrl) !== target(mainUrl));
