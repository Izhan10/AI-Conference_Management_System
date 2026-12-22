import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

export type DatabaseClient = PrismaClient;

export const createPrismaClient = (databaseUrl: string): PrismaClient => {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
};

export const createDatabaseProbe =
  (prisma: Pick<PrismaClient, '$queryRaw'>) =>
  async (): Promise<void> => {
    await prisma.$queryRaw`SELECT 1`;
  };
