import { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "./logger";

type AuditClient = PrismaClient | Prisma.TransactionClient;

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/** Use inside a transaction so the audit row commits or rolls back with the change it describes. */
export const writeAudit = (client: AuditClient, e: AuditEntry) =>
  client.auditLog.create({
    data: { actorId: e.actorId ?? null, action: e.action, entity: e.entity, entityId: e.entityId ?? null, metadata: e.metadata ?? Prisma.JsonNull },
  });

/** For changes that are not transactional. Never throws. */
export const auditAsync = (e: AuditEntry): void => {
  writeAudit(prisma, e).catch((err) => logger.error("audit log write failed", err));
};
