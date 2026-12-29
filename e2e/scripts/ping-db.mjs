import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'server/package.json'));
const { Client } = require('pg');

const text = fs.readFileSync(path.join(root, '.env.e2e'), 'utf8');
const line = text.split(/\r?\n/).find((l) => l.startsWith('TEST_DATABASE_URL='));
const url = line.slice('TEST_DATABASE_URL='.length).trim();

const client = new Client({ connectionString: url, connectionTimeoutMillis: 30000 });
await client.connect();
const result = await client.query(
  "SELECT count(*)::int AS tables FROM information_schema.tables WHERE table_schema='public'"
);
const migrations = await client
  .query('SELECT count(*)::int AS n FROM "_prisma_migrations"')
  .catch(() => ({ rows: [{ n: 'no migrations table' }] }));
console.log('connected OK; public tables:', result.rows[0].tables, '; migrations:', migrations.rows[0].n);
await client.end();
