import { Router } from 'express';
import { Prisma, SessionStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireScopedAccountOrDevice, requirePermissionOrDevice, requirePermission, requireAccount } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';
import { emitToAdmin, emitToSession } from '../../sockets/socket.service';
import { ExportService } from '../export/export.service';
import { parsePagination } from '../../utils/pagination';
import { normalizeStudentNo, normalizeVietnamese } from '../../utils/normalize';

const router = Router();

const createSessionSchema = z.object({
  name: z.string().min(1, 'Vui lòng nhập tên buổi điểm danh').max(200),
  description: z.string().optional(),
  location: z.string().optional(),
  activityId: z.string().nullable().optional(),
  sessionType: z.enum(['SINGLE_ROUND', 'CHECK_IN_OUT', 'FREE']).default('CHECK_IN_OUT'),
  requireRegistration: z.boolean().default(false),
});

function normalizeSessionMode(sessionType: string | null | undefined, roundsCount?: number): 'SINGLE_ROUND' | 'CHECK_IN_OUT' {
  const t = (sessionType || '').toUpperCase();
  if (t === 'SINGLE_ROUND' || t === 'FREE') return 'SINGLE_ROUND';
  if (t === 'CHECK_IN_OUT') return 'CHECK_IN_OUT';
  if (roundsCount !== undefined && roundsCount <= 1) return 'SINGLE_ROUND';
  return 'CHECK_IN_OUT';
}

router.get('/sessions', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();
  const includeArchived = req.query.includeArchived === 'true';

  const validStatus =
    status && Object.values(SessionStatus).includes(status as SessionStatus)
      ? (status as SessionStatus)
      : undefined;
  if (status && !validStatus) {
    res.status(400).json({ success: false, message: 'Trạng thái buổi điểm danh không hợp lệ' });
    return;
  }

  const sessions = await prisma.attendanceSession.findMany({
    where: {
      ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      ...(validStatus ? { status: validStatus } : includeArchived ? {} : { status: { not: 'ARCHIVED' } }),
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

router.post('/sessions', requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
  if (String(req.body?.sessionType || '').toUpperCase() === 'MULTI_ROUND') {
    res.status(400).json({
      success: false,
      message: 'Chế độ nhiều lượt đã bị loại bỏ. Vui lòng chọn Điểm danh 1 lượt hoặc Đầu ca & Cuối ca.',
    });
    return;
  }
  const parsed = createSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }

  const { name, description, location, activityId, sessionType, requireRegistration } = parsed.data;
  const effectiveType: 'SINGLE_ROUND' | 'CHECK_IN_OUT' = activityId
    ? 'CHECK_IN_OUT'
    : normalizeSessionMode(sessionType);
  const defaultRounds =
    effectiveType === 'CHECK_IN_OUT'
      ? [
          { roundNumber: 1, roundName: 'Điểm danh đầu ca (Check-in)', roundType: 'CHECK_IN' },
          { roundNumber: 2, roundName: 'Điểm danh cuối ca (Check-out)', roundType: 'CHECK_OUT' },
        ]
      : [{ roundNumber: 1, roundName: 'Điểm danh (1 lượt)', roundType: 'SINGLE' }];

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
        create: defaultRounds.map((r) => ({
          roundNumber: r.roundNumber,
          roundName: r.roundName,
          roundType: r.roundType,
          status: 'OPEN',
          startTime: new Date(),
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

router.get('/sessions/:id', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req, res) => {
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

router.patch('/sessions/:id', requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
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

router.delete('/sessions/:id', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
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
  router.post(`/sessions/:id/${action}`, requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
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

router.get('/sessions/:id/records', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { page: 1, limit: 50, maxLimit: 200 });
  const search = String(req.query.search || '').trim();
  const roundId = String(req.query.roundId || '').trim();

  const normSearch = search ? normalizeVietnamese(search) : '';
  const normSno = search ? normalizeStudentNo(search) : '';
  const where = {
    sessionId: String(req.params.id),
    ...(roundId ? { roundId } : {}),
    ...(search
      ? {
          student: {
            OR: [
              { studentNo: { contains: search, mode: 'insensitive' as const } },
              ...(normSno ? [{ studentNoNormalized: { contains: normSno, mode: 'insensitive' as const } }] : []),
              { fullName: { contains: search, mode: 'insensitive' as const } },
              ...(normSearch ? [{ fullNameNormalized: { contains: normSearch, mode: 'insensitive' as const } }] : []),
              { department: { contains: search, mode: 'insensitive' as const } },
            ],
          },
        }
      : {}),
  };

  const [total, records] = await Promise.all([
    prisma.attendanceRecord.count({ where }),
    prisma.attendanceRecord.findMany({
      where,
      skip,
      take: limit,
      orderBy: { attendanceTime: 'desc' },
      include: {
        student: { select: { id: true, studentNo: true, fullName: true, personType: true, position: true, department: true, cohort: true } },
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

router.delete('/records/:recordId', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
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

router.get('/sessions/:id/summary', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req, res) => {
  const sessionId = String(req.params.id);
  const search = String(req.query.search || '').trim().toLowerCase();

  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: {
      rounds: { orderBy: { roundNumber: 'asc' } },
      activity: { select: { id: true, name: true, volunteerDays: true } },
    },
  });
  if (!session) {
    res.status(404).json({ success: false, message: 'Không tìm thấy buổi điểm danh' });
    return;
  }

  const records = await prisma.attendanceRecord.findMany({
    where: { sessionId, status: { not: 'CANCELLED' } },
    orderBy: { attendanceTime: 'asc' },
    include: {
      student: { select: { id: true, studentNo: true, fullName: true, personType: true, position: true, department: true, cohort: true } },
      round: { select: { id: true, roundNumber: true, roundName: true, roundType: true } },
    },
  });

  const sessionMode = normalizeSessionMode(session.sessionType, session.rounds.length);
  const isSingle = sessionMode === 'SINGLE_ROUND';

  const isCheckIn = (r: { roundType?: string | null; roundNumber: number; roundName: string }) => {
    if (isSingle) return true;
    const rt = (r.roundType || '').toUpperCase();
    if (rt === 'CHECK_IN' || rt === 'SINGLE') return true;
    if (rt === 'CHECK_OUT') return false;
    const n = r.roundName.toLowerCase();
    if (n.includes('cuối ca') || n.includes('check-out') || n.includes('(ra)')) return false;
    return r.roundNumber === 1 || n.includes('đầu ca') || n.includes('check-in') || n.includes('(vào)');
  };

  const isCheckOut = (r: { roundType?: string | null; roundNumber: number; roundName: string }) => {
    if (isSingle) return false;
    const rt = (r.roundType || '').toUpperCase();
    if (rt === 'CHECK_OUT') return true;
    if (rt === 'CHECK_IN' || rt === 'SINGLE') return false;
    const n = r.roundName.toLowerCase();
    return r.roundNumber === 2 || n.includes('cuối ca') || n.includes('check-out') || n.includes('(ra)');
  };

  const map = new Map<
    string,
    {
      studentId: string;
      studentNo: string;
      fullName: string;
      personType: string;
      position: string | null;
      department: string | null;
      cohort: string | null;
      checkInRecordId: string | null;
      checkInTime: string | null;
      checkInMethod: string | null;
      checkOutRecordId: string | null;
      checkOutTime: string | null;
      checkOutMethod: string | null;
      durationMinutes: number | null;
      status: 'COMPLETED' | 'MISSING_CHECK_OUT' | 'MISSING_CHECK_IN';
      approvedVolunteer: boolean;
    }
  >();

  for (const rec of records) {
    if (!map.has(rec.studentId)) {
      map.set(rec.studentId, {
        studentId: rec.studentId,
        studentNo: rec.student.studentNo,
        fullName: rec.student.fullName,
        personType: rec.student.personType,
        position: rec.student.position,
        department: rec.student.department,
        cohort: rec.student.cohort,
        checkInRecordId: null,
        checkInTime: null,
        checkInMethod: null,
        checkOutRecordId: null,
        checkOutTime: null,
        checkOutMethod: null,
        durationMinutes: null,
        status: 'MISSING_CHECK_OUT',
        approvedVolunteer: false,
      });
    }
    const row = map.get(rec.studentId)!;
    if (isCheckIn(rec.round)) {
      row.checkInRecordId = rec.id;
      row.checkInTime = rec.attendanceTime.toISOString();
      row.checkInMethod = rec.scanType;
    } else if (isCheckOut(rec.round)) {
      row.checkOutRecordId = rec.id;
      row.checkOutTime = rec.attendanceTime.toISOString();
      row.checkOutMethod = rec.scanType;
    }
  }

  let approvedSet = new Set<string>();
  if (session.activityId && map.size > 0) {
    const approvals = await prisma.activityApproval.findMany({
      where: {
        activityId: session.activityId,
        studentId: { in: Array.from(map.keys()) },
        status: 'APPROVED',
      },
      select: { studentId: true },
    });
    approvedSet = new Set(approvals.map((a) => a.studentId));
  }

  let checkedInCount = 0;
  let checkedOutCount = 0;
  let completedCount = 0;
  let missingCheckOutCount = 0;

  const rows = Array.from(map.values()).map((row) => {
    const hasIn = Boolean(row.checkInTime);
    const hasOut = Boolean(row.checkOutTime);
    if (isSingle) {
      if (hasIn) {
        checkedInCount++;
        completedCount++;
        row.status = 'COMPLETED';
      }
    } else {
      if (hasIn) checkedInCount++;
      if (hasOut) checkedOutCount++;
      if (hasIn && hasOut) {
        row.status = 'COMPLETED';
        completedCount++;
        const diffMs = new Date(row.checkOutTime!).getTime() - new Date(row.checkInTime!).getTime();
        row.durationMinutes = Math.max(0, Math.round(diffMs / 60000));
      } else if (hasIn) {
        row.status = 'MISSING_CHECK_OUT';
        missingCheckOutCount++;
      } else {
        row.status = 'MISSING_CHECK_IN';
      }
    }
    row.approvedVolunteer = approvedSet.has(row.studentId);
    return row;
  });

  const filtered = search
    ? rows.filter(
        (r) =>
          r.studentNo.toLowerCase().includes(search) ||
          r.fullName.toLowerCase().includes(search) ||
          (r.department || '').toLowerCase().includes(search)
      )
    : rows;

  res.json({
    success: true,
    sessionMode,
    stats: {
      sessionMode,
      totalStudents: rows.length,
      checkedInCount,
      checkedOutCount,
      completedCount,
      missingCheckOutCount,
    },
    data: filtered,
  });
});

router.post('/sessions/:id/approve-completed', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const sessionId = String(req.params.id);
  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    include: { activity: true },
  });
  if (!session) {
    res.status(404).json({ success: false, message: 'Không tìm thấy buổi điểm danh' });
    return;
  }
  if (!session.activityId || !session.activity) {
    res.status(400).json({ success: false, message: 'Buổi điểm danh này không gắn với hoạt động tình nguyện nào' });
    return;
  }

  const activity = session.activity;
  const allActivityRecords = await prisma.attendanceRecord.findMany({
    where: {
      status: { not: 'CANCELLED' },
      OR: [{ activityId: activity.id }, { session: { activityId: activity.id } }],
    },
    include: {
      round: { select: { roundNumber: true, roundName: true, roundType: true } },
    },
  });

  // Group by studentId -> sessionId -> { hasIn, hasOut }
  const studentSessions = new Map<string, Map<string, { hasIn: boolean; hasOut: boolean }>>();
  for (const rec of allActivityRecords) {
    if (!studentSessions.has(rec.studentId)) studentSessions.set(rec.studentId, new Map());
    const smap = studentSessions.get(rec.studentId)!;
    if (!smap.has(rec.sessionId)) smap.set(rec.sessionId, { hasIn: false, hasOut: false });
    const st = smap.get(rec.sessionId)!;
    const rt = (rec.round?.roundType || '').toUpperCase();
    const rn = rec.round?.roundNumber || 0;
    const rname = (rec.round?.roundName || '').toLowerCase();
    if (rt === 'CHECK_IN' || (rt !== 'CHECK_OUT' && (rn === 1 || rname.includes('đầu ca') || rname.includes('check-in')))) {
      st.hasIn = true;
    } else if (rt === 'CHECK_OUT' || rn === 2 || rname.includes('cuối ca') || rname.includes('check-out')) {
      st.hasOut = true;
    }
  }

  // Only students who completed BOTH check-in & check-out in THIS session
  const eligibleStudentIds: Array<{ studentId: string; completedSessions: number }> = [];
  for (const [sid, smap] of studentSessions.entries()) {
    const thisSess = smap.get(sessionId);
    if (!thisSess || !thisSess.hasIn || !thisSess.hasOut) continue;
    let totalCompleted = 0;
    for (const s of smap.values()) {
      if (s.hasIn && s.hasOut) totalCompleted++;
    }
    eligibleStudentIds.push({ studentId: sid, completedSessions: totalCompleted });
  }

  if (eligibleStudentIds.length === 0) {
    res.status(400).json({
      success: false,
      message: 'Chưa có sinh viên nào điểm danh đủ cả Đầu ca (Check-in) và Cuối ca (Check-out) trong buổi này',
    });
    return;
  }

  // Compute per-group effective volunteer days for each eligible student (matching activity approval calculation)
  const shiftRegs = await prisma.activityShiftRegistration.findMany({
    where: {
      activityId: activity.id,
      studentId: { in: eligibleStudentIds.map((item) => item.studentId) },
    },
    include: { group: { select: { volunteerDays: true } } },
  });
  const defaultActivityDays = Number(activity.volunteerDays);
  const studentShiftDaysMap = new Map<string, number[]>();
  for (const sr of shiftRegs) {
    const effDays =
      sr.group?.volunteerDays !== null && sr.group?.volunteerDays !== undefined
        ? Number(sr.group.volunteerDays)
        : defaultActivityDays;
    const list = studentShiftDaysMap.get(sr.studentId) || [];
    list.push(effDays);
    studentShiftDaysMap.set(sr.studentId, list);
  }
  const calcEffectiveDays = (studentId: string, completedSessions: number): number => {
    if (completedSessions <= 0) return 0;
    const shiftDays = studentShiftDaysMap.get(studentId);
    if (!shiftDays || shiftDays.length === 0) {
      return Number((completedSessions * defaultActivityDays).toFixed(2));
    }
    const sorted = [...shiftDays].sort((a, b) => b - a);
    let total = 0;
    for (let i = 0; i < completedSessions; i++) {
      total += i < sorted.length ? sorted[i] : defaultActivityDays;
    }
    return Number(total.toFixed(2));
  };

  let approvedCount = 0;
  for (const item of eligibleStudentIds) {
    const computedDays = calcEffectiveDays(item.studentId, item.completedSessions);
    const days = new Prisma.Decimal(computedDays.toFixed(2));
    const externalRecordKey = `ACTIVITY:${activity.id}:STUDENT:${item.studentId}`;
    await prisma.$transaction(async (tx) => {
      const approval = await tx.activityApproval.upsert({
        where: { activityId_studentId: { activityId: activity.id, studentId: item.studentId } },
        update: {
          status: 'APPROVED',
          approvedDays: days,
          approvedBy: req.admin!.id,
          approvedAt: new Date(),
          reason: null,
        },
        create: {
          activityId: activity.id,
          studentId: item.studentId,
          status: 'APPROVED',
          approvedDays: days,
          approvedBy: req.admin!.id,
          approvedAt: new Date(),
        },
      });

      await tx.volunteerRecord.upsert({
        where: { externalRecordKey },
        update: {
          volunteerDays: days,
          approvalId: approval.id,
          status: 'APPROVED',
        },
        create: {
          studentId: item.studentId,
          activityId: activity.id,
          activityName: activity.name,
          activityDate: activity.activityDate || new Date(),
          volunteerDays: days,
          source: 'ACTIVITY_APPROVAL',
          externalRecordKey,
          approvalId: approval.id,
          status: 'APPROVED',
        },
      });

      await tx.activityRegistration.updateMany({
        where: { activityId: activity.id, studentId: item.studentId },
        data: { status: 'APPROVED', approvedBy: req.admin!.id },
      });
    });
    approvedCount++;
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SESSION_APPROVE_COMPLETED_VOLUNTEER',
    targetType: 'ATTENDANCE_SESSION',
    targetId: sessionId,
    newValue: { activityId: activity.id, approvedCount },
  });

  res.json({
    success: true,
    approvedCount,
    message: `Đã duyệt & cộng ngày tình nguyện cho ${approvedCount} sinh viên đủ Đầu ca & Cuối ca`,
  });
});

function sanitizeDownloadBaseName(raw: string, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[\/\\]+/g, '-')
    .replace(/[:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return cleaned || fallback;
}

function toAsciiFallback(raw: string, fallback: string): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._ -]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return ascii || fallback;
}

function encodeRFC5987(str: string): string {
  return encodeURIComponent(str).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

router.get('/sessions/:id/export', requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
  const sessionId = String(req.params.id);
  const [session, buffer] = await Promise.all([
    prisma.attendanceSession.findUnique({ where: { id: sessionId }, select: { name: true } }),
    ExportService.exportAttendanceSession(sessionId),
  ]);
  const fallback = `diem-danh-${sessionId}`;
  const baseName = sanitizeDownloadBaseName(session?.name || '', fallback);
  const utf8FileName = `${baseName}.xlsx`;
  const asciiFileName = `${toAsciiFallback(baseName, fallback)}.xlsx`;

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiFileName}"; filename*=UTF-8''${encodeRFC5987(utf8FileName)}`
  );
  res.send(buffer);
});

router.get('/sessions/:id/rounds', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req, res) => {
  const rounds = await prisma.attendanceRound.findMany({
    where: { sessionId: String(req.params.id) },
    orderBy: { roundNumber: 'asc' },
    include: { _count: { select: { attendanceRecords: true } } },
  });
  res.json({ success: true, data: rounds });
});

router.post('/sessions/:id/rounds', requireAccount, requirePermission('canManageAttendance'), async (_req, res) => {
  res.status(400).json({
    success: false,
    message: 'Chế độ điểm danh nhiều lượt đã bị loại bỏ. Hệ thống chỉ hỗ trợ chế độ 1 lượt hoặc Đầu ca & Cuối ca.',
  });
});

router.post('/rounds/:id/open', requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
  const round = await prisma.attendanceRound.update({
    where: { id: String(req.params.id) },
    data: { status: 'OPEN', startTime: new Date() },
  });
  res.json({ success: true, data: round });
});

router.post('/rounds/:id/close', requireAccount, requirePermission('canManageAttendance'), async (req, res) => {
  const round = await prisma.attendanceRound.update({
    where: { id: String(req.params.id) },
    data: { status: 'CLOSED', endTime: new Date() },
  });
  res.json({ success: true, data: round });
});

export default router;
