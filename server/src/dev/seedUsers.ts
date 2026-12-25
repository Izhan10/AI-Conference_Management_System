import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../auth/crypto.js';
import { loadConfig } from '../config/env.js';
import { createPrismaClient } from '../db/prisma.js';
import { SystemRole } from '../generated/prisma/enums.js';

/**
 * Creates the local development test accounts if they are missing. Existing
 * accounts and data are never modified or deleted, and no conference roles are
 * assigned: Chair must propose a conference (then Admin approves it), Reviewer
 * must accept an invitation, and Author joins by submitting a paper.
 *
 *   npm run dev:seed-users
 *
 * Passwords are random and are neither printed nor stored anywhere; use the
 * development user switcher (ENABLE_DEV_SWITCHER) to sign in as these accounts.
 */
const TEST_ACCOUNTS = [
  { email: 'dev.admin@aicms.local', name: 'Dev Admin', affiliation: 'AICMS', country: 'Testland', systemAdmin: true },
  { email: 'dev.author.a@aicms.local', name: 'Author A', affiliation: 'AICMS', country: 'Testland', systemAdmin: false },
  { email: 'dev.author.b@aicms.local', name: 'Author B', affiliation: 'AICMS', country: 'Testland', systemAdmin: false },
  { email: 'dev.reviewer@aicms.local', name: 'Dev Reviewer', affiliation: 'AICMS', country: 'Testland', systemAdmin: false },
  { email: 'dev.chair@aicms.local', name: 'Dev Chair', affiliation: 'AICMS', country: 'Testland', systemAdmin: false },
] as const;

const main = async (): Promise<void> => {
  const config = loadConfig();
  const prisma = createPrismaClient(config.databaseUrl);

  try {
    for (const account of TEST_ACCOUNTS) {
      const existing = await prisma.user.findUnique({ where: { email: account.email } });
      if (existing) {
        console.log(`exists   ${account.email} (${account.name})`);
        continue;
      }

      const passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
      const user = await prisma.user.create({
        data: {
          email: account.email,
          name: account.name,
          passwordHash,
          affiliation: account.affiliation,
          country: account.country,
          emailVerifiedAt: new Date(),
        },
      });
      if (account.systemAdmin) {
        await prisma.userSystemRole.create({
          data: { userId: user.id, role: SystemRole.ADMIN },
        });
      }
      console.log(`created  ${account.email} (${account.name})`);
    }
  } finally {
    await prisma.$disconnect();
  }
};

void main().catch((error: unknown) => {
  console.error('Seeding development users failed:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
