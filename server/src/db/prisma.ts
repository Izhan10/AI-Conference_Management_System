import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type DatabaseClient = PrismaClient;

export const createPrismaClient = (databaseUrl: string): PrismaClient => {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  // Submission/revision transactions run several sequential queries. Allow a
  // generous interactive-transaction window so high-latency managed databases
  // (for example a remote Neon branch) do not fail mid-transaction with P2028.
  return new PrismaClient({
    adapter,
    transactionOptions: { maxWait: 15_000, timeout: 60_000 },
  });
};

export const createDatabaseProbe =
  (prisma: Pick<PrismaClient, '$queryRaw'>) =>
  async (): Promise<void> => {
    await prisma.$queryRaw`SELECT 1`;
  };
