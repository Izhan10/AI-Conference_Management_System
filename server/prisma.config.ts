import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration. The runtime reads and validates DATABASE_URL
 * separately in src/config/env.ts. An empty fallback lets `prisma generate`
 * run before a developer has created server/.env; migrate/deploy commands still
 * require a real URL.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
