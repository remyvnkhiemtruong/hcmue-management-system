import { Prisma } from '@prisma/client';
import { prisma } from '../utils/prisma';

export interface AuditInput {
  adminId?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  metadata?: unknown;
}

export async function recordAuditLog(input: AuditInput): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        adminId: input.adminId || null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId || null,
        oldValue: (input.oldValue as Prisma.InputJsonValue) ?? undefined,
        newValue: (input.newValue as Prisma.InputJsonValue) ?? undefined,
        metadata: (input.metadata as Prisma.InputJsonValue) ?? undefined,
      },
    });
  } catch (err) {
    console.error('[AuditLog] Failed to write audit log:', err);
  }
}
