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
    let resolvedAdminId: string | null = null;
    let resolvedMetadata: Record<string, unknown> | undefined =
      input.metadata && typeof input.metadata === 'object'
        ? { ...(input.metadata as Record<string, unknown>) }
        : undefined;

    if (input.adminId) {
      const adminExists = await prisma.admin.findUnique({
        where: { id: input.adminId },
        select: { id: true },
      });
      if (adminExists) {
        resolvedAdminId = input.adminId;
      } else {
        resolvedMetadata = { ...(resolvedMetadata || {}), actorStudentId: input.adminId };
      }
    }

    await prisma.auditLog.create({
      data: {
        adminId: resolvedAdminId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId || null,
        oldValue: (input.oldValue as Prisma.InputJsonValue) ?? undefined,
        newValue: (input.newValue as Prisma.InputJsonValue) ?? undefined,
        metadata: (resolvedMetadata as Prisma.InputJsonValue) ?? undefined,
      },
    });
  } catch (err) {
    console.error('[AuditLog] Failed to write audit log:', err);
  }
}
