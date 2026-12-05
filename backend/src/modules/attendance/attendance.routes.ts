import { Router } from 'express';
import { SessionStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireAdminOrDevice } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';
import { emitToAdmin, emitToSession } from '../../sockets/socket.service';
import { ExportService } from '../export/export.service';

const router = Router();

const createSessionSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên buổi điểm danh').max(200),
  description: z.string().optional(),
  location: z.string().optional(),
  activityId: z.string().nullable().optional(),
  sessionType: z.string().default('CHECK_IN_OUT'),
  requireRegistration: z.boolean().default(false),
  rounds: z
    .array(
      z.object({
        roundNumber: z.number().int().positive(),
        roundName: z.string().min(1),
        roundType: z.string().default('STANDARD'),
      })
    )
    .optional(),
});

router.get('/sessions', requireAdminOrDevice, async (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  const includeArchived = req.query.includeArchived === 'true';

  const sessions = await prisma.attendanceSession.findMany({
    where: {
      ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      ...(status ? { status: status as SessionStatus } : includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
    },
    include: {
      rounds: { orderBy: { roundNumber: 'asc' } },
      activity: { select: { id: true, name: true } },
      _count: { select: { attendanceRecords: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json({ success: true, data: sessions });
});

router.post('/sessions', requireAdmin, async (req, res) => {
  const parsed = createSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }

  const { name, description, location, activityId, sessionType, requireRegistration, rounds } = parsed.data;
  const effectiveType = activityId ? 'CHECK_IN_OUT' : sessionType;
  const defaultRounds =
    rounds && rounds.length > 0
      ? rounds
      : effectiveType === 'CHECK_IN_OUT'
      ? [
          { roundNumber: 1, roundName: 'Điểm danh đầu ca (Check-in)', roundType: 'CHECK_IN' },
          { roundNumber: 2, roundName: 'Điểm danh cuối ca (Check-out)', roundType: 'CHECK_OUT' },
        ]
      : [{ roundNumber: 1, roundName: 'Lượt 1', roundType: 'STANDARD' }];

  const session = await prisma.attendanceSession.create({
    data: {
      name: name.trim(),
      description: description || null,
      location: location || null,
      activityId: activityId || null,
      sessionType: effectiveType,
      requireRegistration,
      status: 'OPEN',
      openedAt: new Date(),
      createdBy: req.admin!.id,
      rounds: {
        create: defaultRounds.map((r, idx) => ({
          roundNumber: r.roundNumber,
          roundName: r.roundName,
          roundType: r.roundType,
          status: effectiveType === 'CHECK_IN_OUT' || idx === 0 ? 'OPEN' : 'PENDING',
          startTime: effectiveType === 'CHECK_IN_OUT' || idx === 0 ? new Date() : null,
        })),
      },
    },
    include: {
      rounds: { orderBy: { roundNumber: 'asc' } },
      _count: { select: { attendanceRecords: true } },
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SESSION_CREATE',
    targetType: 'ATTENDANCE_SESSION',
    targetId: session.id,
    newValue: { name: session.name, sessionType },
  });

  emitToAdmin('session:opened', { sessionId: session.id, name: session.name });
  res.status(201).json({ success: true, data: session });
});

router.get('/sessions/:id', requireAdminOrDevice, async (req, res) => {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: String(req.params.id) },
    include: {
      rounds: { orderBy: { roundNumber: 'asc' } },
      activity: { select: { id: true, name: true, volunteerDays: true } },
      _count: { select: { attendanceRecords: true } },
    },
  });
  if (!session) {
    res.status(404).json({ success: false, message: 'Không tìm thấy buổi điểm danh' });
    return;
  }
  res.json({ success: true, data: session });
});

router.patch('/sessions/:id', requireAdmin, async (req, res) => {
  const { name, description, location, requireRegistration } = req.body;
  const session = await prisma.attendanceSession.update({
    where: { id: String(req.params.id) },
    data: {
      ...(name ? { name: String(name).trim() } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(location !== undefined ? { location } : {}),
      ...(requireRegistration !== undefined ? { requireRegistration: Boolean(requireRegistration) } : {}),
    },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SESSION_UPDATE',
    targetType: 'ATTENDANCE_SESSION',
    targetId: session.id,
    newValue: { name, description, location },
  });
  res.json({ success: true, data: session });
});

router.delete('/sessions/:id', requireAdmin, async (req, res) => {
  const session = await prisma.attendanceSession.findUnique({
    where: { id: String(req.params.id) },
    include: { _count: { select: { attendanceRecords: true } } },
  });
  if (!session) {
    res.status(404).json({ success: false, message: 'Không tìm thấy buổi điểm danh' });
    return;
  }

  // Soft delete / archive if attendance records exist to protect history
  if (session._count.attendanceRecords > 0) {
    await prisma.attendanceSession.update({
      where: { id: session.id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    });
    await recordAuditLog({
      adminId: req.admin!.id,
      action: 'SESSION_ARCHIVE',
      targetType: 'ATTENDANCE_SESSION',
      targetId: session.id,
      oldValue: { name: session.name, recordCount: session._count.attendanceRecords },
    });
    res.json({ success: true, archived: true, message: 'Buổi điểm danh đã có dữ liệu nên đã được chuyển sang Lưu trữ' });
    return;
  }

  await prisma.attendanceSession.delete({ where: { id: session.id } });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SESSION_DELETE',
    targetType: 'ATTENDANCE_SESSION',
    targetId: session.id,
    oldValue: { name: session.name },
  });
  res.json({ success: true, deleted: true, message: 'Đã xóa buổi điểm danh' });
});

for (const action of ['open', 'pause', 'close', 'reopen'] as const) {
  router.post(`/sessions/:id/${action}`, requireAdmin, async (req, res) => {
    const statusMap: Record<typeof action, SessionStatus> = {
      open: 'OPEN',
      pause: 'PAUSED',
      close: 'CLOSED',
      reopen: 'OPEN',
    };
    const nextStatus = statusMap[action];
    const updated = await prisma.attendanceSession.update({
      where: { id: String(req.params.id) },
      data: {
        status: nextStatus,
        ...(nextStatus === 'OPEN' ? { openedAt: new Date() } : {}),
        ...(nextStatus === 'CLOSED' ? { closedAt: new Date() } : {}),
      },
    });
    emitToSession(updated.id, nextStatus === 'CLOSED' ? 'session:closed' : 'session:opened', {
      sessionId: updated.id,
      status: updated.status,
    });
    res.json({ success: true, data: updated });
  });
}

router.get('/sessions/:id/records', requireAdminOrDevice, async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
  const search = String(req.query.search || '').trim();
  const roundId = String(req.query.roundId || '').trim();

  const where = {
    sessionId: String(req.params.id),
    ...(roundId ? { roundId } : {}),
    ...(search
      ? {
          student: {
            OR: [
              { studentNo: { contains: search, mode: 'insensitive' as const } },
              { fullName: { contains: search, mode: 'insensitive' as const } },
            ],
          },
        }
      : {}),
  };

  const [total, records] = await Promise.all([
    prisma.attendanceRecord.count({ where }),
    prisma.attendanceRecord.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { attendanceTime: 'desc' },
      include: {
        student: { select: { id: true, studentNo: true, fullName: true, department: true, cohort: true } },
        round: { select: { id: true, roundNumber: true, roundName: true } },
      },
    }),
  ]);

  res.json({
    success: true,
    data: records,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

router.delete('/records/:recordId', requireAdmin, async (req, res) => {
  const record = await prisma.attendanceRecord.findUnique({ where: { id: String(req.params.recordId) } });
  if (!record) {
    res.status(404).json({ success: false, message: 'Không tìm thấy bản ghi điểm danh' });
    return;
  }
  await prisma.attendanceRecord.delete({ where: { id: record.id } });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ATTENDANCE_RECORD_DELETE',
    targetType: 'ATTENDANCE_RECORD',
    targetId: record.id,
    oldValue: record,
  });
  res.json({ success: true, message: 'Đã xóa bản ghi điểm danh' });
});

router.get('/sessions/:id/export', requireAdmin, async (req, res) => {
  const buffer = await ExportService.exportAttendanceSession(String(req.params.id));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="diem-danh-${String(req.params.id)}.xlsx"`);
  res.send(buffer);
});

router.get('/sessions/:id/rounds', requireAdminOrDevice, async (req, res) => {
  const rounds = await prisma.attendanceRound.findMany({
    where: { sessionId: String(req.params.id) },
    orderBy: { roundNumber: 'asc' },
    include: { _count: { select: { attendanceRecords: true } } },
  });
  res.json({ success: true, data: rounds });
});

router.post('/sessions/:id/rounds', requireAdmin, async (req, res) => {
  const existing = await prisma.attendanceRound.findMany({
    where: { sessionId: String(req.params.id) },
    orderBy: { roundNumber: 'desc' },
    take: 1,
  });
  const nextNumber = (existing[0]?.roundNumber || 0) + 1;
  const round = await prisma.attendanceRound.create({
    data: {
      sessionId: String(req.params.id),
      roundNumber: nextNumber,
      roundName: String(req.body?.roundName || `Lượt ${nextNumber}`),
      roundType: String(req.body?.roundType || 'STANDARD'),
      status: 'OPEN',
      startTime: new Date(),
    },
  });
  res.status(201).json({ success: true, data: round });
});

router.post('/rounds/:id/open', requireAdmin, async (req, res) => {
  const round = await prisma.attendanceRound.update({
    where: { id: String(req.params.id) },
    data: { status: 'OPEN', startTime: new Date() },
  });
  res.json({ success: true, data: round });
});

router.post('/rounds/:id/close', requireAdmin, async (req, res) => {
  const round = await prisma.attendanceRound.update({
    where: { id: String(req.params.id) },
    data: { status: 'CLOSED', endTime: new Date() },
  });
  res.json({ success: true, data: round });
});

export default router;
