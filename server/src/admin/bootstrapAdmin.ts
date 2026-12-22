import 'dotenv/config';
import { loadConfig } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { createPrismaClient } from '../db/prisma.js';
import { writeAuditLog } from '../auth/audit.js';
import { SystemRole } from '../generated/prisma/enums.js';

/**
 * Local operator CLI to grant System Administrator privileges to an existing,
 * e-mail-verified account. Run with direct database access:
 *
 *   npm run admin:bootstrap -- user@example.com
 *
 * There is intentionally no HTTP endpoint for privilege escalation.
 */
const main = async (): Promise<void> => {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: npm run admin:bootstrap -- <verified-user-email>');
    process.exitCode = 1;
    return;
  }

  const config = loadConfig();
  const logger = createLogger(config);
  const prisma = createPrismaClient(config.databaseUrl);

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt || !user.emailVerifiedAt) {
      console.error('A verified, active account with that e-mail address was not found.');
      process.exitCode = 1;
      return;
    }

    await prisma.userSystemRole.upsert({
      where: { userId_role: { userId: user.id, role: SystemRole.ADMIN } },
      create: { userId: user.id, role: SystemRole.ADMIN },
      update: {},
    });

    await writeAuditLog(
      { prisma, logger, authSecret: config.authSecret },
      {
        actorId: user.id,
        actorEmail: user.email,
        action: 'ADMIN_ROLE_BOOTSTRAPPED',
        metadata: { role: SystemRole.ADMIN, source: 'operator-cli' },
      }
    );

    console.log(`System Administrator role granted to ${user.email}.`);
  } finally {
    await prisma.$disconnect();
  }
};

void main().catch((error: unknown) => {
  console.error('Administrator bootstrap failed:', error instanceof Error ? error.message : 'Unknown error');
  process.exitCode = 1;
});
