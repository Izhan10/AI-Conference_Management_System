import type { PrismaClient } from '../generated/prisma/client.js';

export interface CoAuthorLookupResult {
  registered: boolean;
  name: string;
  affiliation: string;
  country: string;
}

export const createUserLookupService = ({ prisma }: { prisma: PrismaClient }) => ({
  lookupCoAuthor: async (email: string): Promise<CoAuthorLookupResult> => {
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        name: true,
        affiliation: true,
        country: true,
        deletedAt: true,
      },
    });

    if (!user || user.deletedAt) {
      return { registered: false, name: '', affiliation: '', country: '' };
    }

    return {
      registered: true,
      name: user.name,
      affiliation: user.affiliation,
      country: user.country,
    };
  },
});
