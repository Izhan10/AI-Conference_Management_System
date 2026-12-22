import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createPrismaClient } from '../../src/db/prisma.js';
import { loadConfig, type AppConfig } from '../../src/config/env.js';

const migrationsRoot = fileURLToPath(new URL('../../prisma/migrations', import.meta.url));

export const testEnvironment = (overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://aicms:aicms@127.0.0.1:5432/aicms_test',
  APP_ORIGIN: 'http://localhost:3000',
  LOG_LEVEL: 'silent',
  ...overrides,
});

export const testConfig = (overrides: NodeJS.ProcessEnv = {}): AppConfig =>
  loadConfig(testEnvironment(overrides));

export const readMigrationSql = async (): Promise<string> => {
  const entries = await readdir(migrationsRoot, { withFileTypes: true });
  const migrationDirs = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const statements: string[] = [];
  for (const directory of migrationDirs) {
    statements.push(await readFile(path.join(migrationsRoot, directory, 'migration.sql'), 'utf8'));
  }
  return statements.join('\n');
};

export interface TestDatabase {
  db: PGlite;
  prisma: PrismaClient;
  databaseUrl: string;
  close: () => Promise<void>;
}

/**
 * Starts the PostgreSQL engine compiled to WASM (PGlite), applies the real
 * committed migrations, and exposes it over the PostgreSQL wire protocol so
 * Prisma runs through the same @prisma/adapter-pg path as production.
 */
export const startTestDatabase = async (): Promise<TestDatabase> => {
  const db = await PGlite.create();
  await db.exec(await readMigrationSql());

  const socketServer = new PGLiteSocketServer({
    db,
    host: '127.0.0.1',
    port: 0,
    maxConnections: 10,
  });
  await socketServer.start();

  const databaseUrl = `postgresql://postgres:postgres@${socketServer.getServerConn()}/postgres`;
  const prisma = createPrismaClient(databaseUrl);
  await prisma.$connect();

  return {
    db,
    prisma,
    databaseUrl,
    close: async () => {
      await prisma.$disconnect();
      await socketServer.stop();
      await db.close();
    },
  };
};
