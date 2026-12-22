import type { Logger } from 'pino';
import type { PrismaClient } from '../generated/prisma/client.js';
import { hmacHex } from './crypto.js';

export interface AuditInput {
  actorId?: string | null;
  actorEmail?: string | null;
  action: string;
  ipHash?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

interface AuditDependencies {
  prisma: PrismaClient;
  logger: Logger;
  authSecret: string;
}

export const hashIpAddress = (authSecret: string, ip: string | undefined): string | null => {
  if (!ip) return null;
  return hmacHex(authSecret, `aicms-ip-v1:${ip}`);
};

export const sanitizeUserAgent = (value: string | undefined): string | null => {
  if (!value) return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, 512);
};

/**
 * Writes a security audit event. Metadata must never contain passwords,
 * tokens, cookies, connection strings or raw e-mail message bodies.
 */
export const writeAuditLog = async (
  deps: AuditDependencies,
  input: AuditInput
): Promise<void> => {
  try {
    await deps.prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        actorEmail: input.actorEmail ?? null,
        action: input.action,
        ipHash: input.ipHash ?? null,
        userAgent: input.userAgent ?? null,
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
    });
  } catch (error) {
    deps.logger.warn(
      {
        action: input.action,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      },
      'Audit log write failed'
    );
  }
};
