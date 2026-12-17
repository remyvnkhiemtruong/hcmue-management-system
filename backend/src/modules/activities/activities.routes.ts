import ExcelJS from 'exceljs';
import { Router } from 'express';
import { ActivityStatus, ApprovalStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { getSignedInStudent, requireAdmin, requirePermission, requireAccount, requirePortalAccount } from '../../middleware/auth.middleware';
import { normalizeStudentNo, normalizeVietnamese, sanitizeSpreadsheetCell } from '../../utils/normalize';
import { recordAuditLog } from '../../services/audit.service';
import { syncDueAttendanceSessions } from '../../services/session-scheduler.service';

const router = Router();

function formatShiftLogLabel(shift: { dayOfWeek?: string | null; shiftDate: Date; sessionLabel: string }) {
  const dateStr = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(shift.shiftDate);
  return `${shift.dayOfWeek ? `${shift.dayOfWeek} (${dateStr})` : dateStr} — Ca ${shift.sessionLabel}`;
}

async function recordActivityLog(params: {
  activityId: string;
  studentId?: string | null;
  adminId?: string | null;
  action: 'REGISTER' | 'CANCEL' | 'CHANGE_GROUP' | 'ADMIN_ADD' | 'ADMIN_REMOVE';
  actorType: 'STUDENT' | 'ADMIN';
  shiftLabel?: string | null;
  fromGroup?: string | null;
  toGroup?: string | null;
  note?: string | null;
}) {
  try {
    let resolvedAdminId: string | null = null;
    if (params.adminId) {
      const exists = await prisma.admin.findUnique({ where: { id: params.adminId }, select: { id: true } });
      if (exists) resolvedAdminId = params.adminId;
    }
    await prisma.activityLog.create({
      data: {
        activityId: params.activityId,
        studentId: params.studentId ?? null,
        adminId: resolvedAdminId,
        action: params.action,
        actorType: params.actorType,
        shiftLabel: params.shiftLabel ?? null,
        fromGroup: params.fromGroup ?? null,
        toGroup: params.toGroup ?? null,
        note: params.note ?? null,
      },
    });
  } catch (err) {
    console.error('[ActivityLog] Failed to write log:', err);
  }
}

/**
 * Public list of ongoing / registration-open volunteer activities
 */
router.get('/public/list', requirePortalAccount, async (_req, res) => {
  const activities = await prisma.activity.findMany({
    where: { status: 'REGISTRATION_OPEN' },
    orderBy: [{ activityDate: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      name: true,
      description: true,
      location: true,
      organizer: true,
      activityDate: true,
      volunteerDays: true,
      capacity: true,
      status: true,
      _count: { select: { registrations: true, shifts: true } },
    },
  });

  res.json({
    success: true,
    data: activities.map((a) => ({
      ...a,
      volunteerDays: Number(a.volunteerDays),
      registeredCount: a._count.registrations,
      shiftCount: a._count.shifts,
    })),
  });
});

/**
 * Public lookup of activities & shifts a student has registered for
 */
router.post('/public/my-registrations', async (req, res) => {
  const account = await getSignedInStudent(req);
  if (!account) {
    res.status(401).json({ success: false, message: 'Vui lòng đăng nhập tài khoản sinh viên' });
    return;
  }
  const student = await prisma.student.findUniqueOrThrow({ where: { id: account.id } });

  const [registrations, shiftRegs, studentAttRecs, studentApprovals] = await Promise.all([
    prisma.activityRegistration.findMany({
      where: { studentId: student.id },
      include: {
        activity: {
          select: { id: true, name: true, activityDate: true, location: true, volunteerDays: true, status: true },
        },
      },
      orderBy: { registrationTime: 'desc' },
    }),
    prisma.activityShiftRegistration.findMany({
      where: { studentId: student.id },
      include: {
        shift: {
          include: {
            groups: {
              orderBy: { createdAt: 'asc' },
              select: { id: true, name: true, maxPerShift: true, volunteerDays: true },
            },
          },
        },
        group: { select: { id: true, name: true, volunteerDays: true } },
        activity: {
          select: {
            id: true,
            name: true,
            volunteerDays: true,
            status: true,
          },
        },
      },
      orderBy: { registeredAt: 'desc' },
    }),
    prisma.attendanceRecord.findMany({
      where: { studentId: student.id, status: { not: 'CANCELLED' } },
      select: {
        activityId: true,
        attendanceTime: true,
        session: { select: { activityId: true, name: true } },
      },
    }),
    prisma.activityApproval.findMany({
      where: { studentId: student.id },
      select: { activityId: true, status: true, approvedDays: true },
    }),
  ]);
  const vnDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  const vnTimeFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const nowMs = Date.now();

  const approvalByActivity = new Map(studentApprovals.map((a) => [a.activityId, a]));
  const shiftsByActivityDate = new Map<string, number>();
  const expectedDaysByActivity = new Map<string, number>();
  const activityNameById = new Map<string, string>();
  for (const sr of shiftRegs) {
    const shiftIso = vnDateFormatter.format(sr.shift.shiftDate);
    const dateKey = `${sr.activity.id}|${shiftIso}`;
    shiftsByActivityDate.set(dateKey, (shiftsByActivityDate.get(dateKey) || 0) + 1);
    const shiftDays =
      sr.group?.volunteerDays !== null && sr.group?.volunteerDays !== undefined
        ? Number(sr.group.volunteerDays)
        : Number(sr.activity.volunteerDays);
    expectedDaysByActivity.set(sr.activity.id, (expectedDaysByActivity.get(sr.activity.id) || 0) + shiftDays);
    if (!activityNameById.has(sr.activity.id)) {
      activityNameById.set(sr.activity.id, normalizeVietnamese(sr.activity.name));
    }
  }

  const recordMatchesActivity = (rec: (typeof studentAttRecs)[number], activityId: string, normalizedActName: string): boolean => {
    if (rec.activityId === activityId || rec.session?.activityId === activityId) return true;
    const isUnlinkedSession = !rec.activityId && !rec.session?.activityId;
    return (
      isUnlinkedSession &&
      normalizedActName.length >= 4 &&
      normalizeVietnamese(rec.session?.name || '').includes(normalizedActName)
    );
  };

  const activityAttCountByActivity = new Map<string, number>();
  for (const [actId, normName] of activityNameById.entries()) {
    let count = 0;
    for (const rec of studentAttRecs) {
      if (recordMatchesActivity(rec, actId, normName)) count++;
    }
    activityAttCountByActivity.set(actId, count);
  }

  const parseShiftEndTime = (timeRange: string | null | undefined, fallback: string): string => {
    if (!timeRange) return fallback;
    const matches = Array.from(timeRange.matchAll(/(\d{1,2})\s*[:hH]\s*(\d{2})/g));
    if (matches.length === 0) return fallback;
    const last = matches[matches.length - 1];
    const hh = Number(last[1]);
    const mm = Number(last[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return fallback;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
  };

  const detectExplicitSessionPeriod = (sessionName: string | null | undefined): 'MORNING' | 'AFTERNOON' | 'EVENING' | null => {
    const norm = normalizeVietnamese(sessionName || '');
    if (!norm) return null;
    if (/(?:^|[\s\-—–(/])(ca|buoi)\s+sang(?=$|[\s\-—–)/,])/.test(norm)) return 'MORNING';
    if (/(?:^|[\s\-—–(/])(ca|buoi)\s+chieu(?=$|[\s\-—–)/,])/.test(norm)) return 'AFTERNOON';
    if (/(?:^|[\s\-—–(/])(ca|buoi)\s+toi(?=$|[\s\-—–)/,])/.test(norm)) return 'EVENING';
    return null;
  };

  const computeShiftAttendance = (sr: (typeof shiftRegs)[number]): 'PRESENT' | 'ABSENT' | 'UPCOMING' => {
    const shiftIso = vnDateFormatter.format(sr.shift.shiftDate);
    const lbl = String(sr.shift.sessionLabel || '').toLowerCase();
    const isMorning = lbl.includes('sáng') || lbl.includes('sang');
    const isAfternoon = lbl.includes('chiều') || lbl.includes('chieu');
    const isEvening = lbl.includes('tối') || lbl.includes('toi');
    const shiftPeriod: 'MORNING' | 'AFTERNOON' | 'EVENING' | null = isMorning
      ? 'MORNING'
      : isAfternoon
      ? 'AFTERNOON'
      : isEvening
      ? 'EVENING'
      : null;
    const normalizedActName = activityNameById.get(sr.activity.id) || normalizeVietnamese(sr.activity.name);
    const sameDayShiftCount = shiftsByActivityDate.get(`${sr.activity.id}|${shiftIso}`) || 1;

    const hasAtt = studentAttRecs.some((rec) => {
      const recDate = vnDateFormatter.format(rec.attendanceTime);
      if (recDate !== shiftIso) return false;
      if (!recordMatchesActivity(rec, sr.activity.id, normalizedActName)) return false;

      const sessionPeriod = detectExplicitSessionPeriod(rec.session?.name);
      if (sessionPeriod && shiftPeriod) {
        return sessionPeriod === shiftPeriod;
      }

      // If the student only registered a single shift on this date for this activity,
      // any attendance record on that date counts even if recorded slightly before/after the shift window.
      if (sameDayShiftCount === 1) {
        return true;
      }

      const [hhStr, mmStr] = vnTimeFormatter.format(rec.attendanceTime).split(':');
      const recMins = (Number(hhStr) % 24) * 60 + Number(mmStr || 0);
      const inSlot =
        (isMorning && recMins < 12 * 60 + 30) ||
        (isAfternoon && recMins >= 12 * 60 && recMins < 17 * 60 + 30) ||
        (isEvening && recMins >= 17 * 60) ||
        (!isMorning && !isAfternoon && !isEvening);
      return inSlot;
    });
    if (hasAtt) return 'PRESENT';

    const fallbackEndHour = isMorning ? '12:00:00' : isAfternoon ? '17:00:00' : '21:30:00';
    const endHour = parseShiftEndTime(sr.shift.timeRange, fallbackEndHour);
    const shiftEndMs = new Date(`${shiftIso}T${endHour}+07:00`).getTime();
    if (nowMs < shiftEndMs) return 'UPCOMING';

    // If admin officially approved the student's volunteer days for this activity
    // covering all registered shifts (or approved manually when no NFC scans were logged),
    // treat the past shift as PRESENT rather than falsely marking it ABSENT.
    const approval = approvalByActivity.get(sr.activity.id);
    if (approval && approval.status === 'APPROVED') {
      const approvedDays = Number(approval.approvedDays);
      const totalExpected = expectedDaysByActivity.get(sr.activity.id) || 0;
      const actAttCount = activityAttCountByActivity.get(sr.activity.id) || 0;
      if (approvedDays > 0 && ((totalExpected > 0 && approvedDays >= totalExpected) || actAttCount === 0)) {
        return 'PRESENT';
      }
    }

    return 'ABSENT';
  };

  res.json({
    success: true,
    student: {
      studentNo: student.studentNo,
      fullName: student.fullName,
      department: student.department,
      cohort: student.cohort,
    },
    registrations: registrations.map((r) => {
      const app = approvalByActivity.get(r.activityId);
      const effectiveStatus =
        app?.status === 'APPROVED'
          ? 'APPROVED'
          : app?.status === 'REJECTED'
          ? 'REJECTED'
          : r.status;
      return {
        id: r.id,
        registrationTime: r.registrationTime,
        status: effectiveStatus,
        approvedDays: app?.status === 'APPROVED' ? Number(app.approvedDays) : null,
        activity: { ...r.activity, volunteerDays: Number(r.activity.volunteerDays) },
      };
    }),
    shiftRegistrations: shiftRegs.map((sr) => ({
      id: sr.id,
      activityId: sr.activity.id,
      shiftId: sr.shiftId,
      groupId: sr.groupId,
      groupName: sr.group?.name || null,
      availableGroups: sr.shift.groups.map((g) => ({
        ...g,
        volunteerDays: g.volunteerDays !== null && g.volunteerDays !== undefined ? Number(g.volunteerDays) : null,
      })),
      registeredAt: sr.registeredAt,
      activityName: sr.activity.name,
      canCancel: sr.activity.status === 'REGISTRATION_OPEN',
      volunteerDaysPerShift:
        sr.group?.volunteerDays !== null && sr.group?.volunteerDays !== undefined
          ? Number(sr.group.volunteerDays)
          : Number(sr.activity.volunteerDays),
      shiftDate: sr.shift.shiftDate,
      dayOfWeek: sr.shift.dayOfWeek,
      sessionLabel: sr.shift.sessionLabel,
      timeRange: sr.shift.timeRange,
      attendanceStatus: computeShiftAttendance(sr),
    })),
  });
});

router.patch('/public/shifts/select-group', async (req, res) => {
  const registrationId = String(req.body?.registrationId || '').trim();
  const groupId = String(req.body?.groupId || '').trim();
  if (!registrationId || !groupId) {
    res.status(400).json({ success: false, message: 'Thiếu thông tin ca đăng ký hoặc nhóm công việc' });
    return;
  }
  const signedIn = await getSignedInStudent(req);
  if (!signedIn) {
    res.status(401).json({ success: false, message: 'Đăng nhập tài khoản sinh viên để thay đổi đăng ký của bạn' });
    return;
  }
  const reg = await prisma.activityShiftRegistration.findUnique({
    where: { id: registrationId },
    include: { student: { select: { studentNoNormalized: true } } },
  });
  if (!reg || reg.studentId !== signedIn.id) {
    res.status(404).json({ success: false, message: 'Không tìm thấy ca đăng ký của bạn' });
    return;
  }
  const result = await assignShiftGroup(reg.shiftId, reg.id, groupId, { actorType: 'STUDENT' });
  res.status(result.status).json({ success: result.status === 200, message: result.message });
});

/**
 * Public Activity Info for Student Registration Page (/register/:id)
 */
router.get('/public/:id', requirePortalAccount, async (req, res) => {
  const activity = await prisma.activity.findUnique({
    where: { id: String(req.params.id) },
    select: {
      id: true,
      name: true,
      description: true,
      location: true,
      organizer: true,
      activityDate: true,
      volunteerDays: true,
      capacity: true,
      status: true,
      requireRegistration: true,
      _count: { select: { registrations: true } },
    },
  });

  if (!activity || activity.status === 'ARCHIVED' || activity.status === 'CANCELLED') {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động hoặc hoạt động đã đóng' });
    return;
  }

  res.json({
    success: true,
    data: {
      ...activity,
      volunteerDays: Number(activity.volunteerDays),
      registeredCount: activity._count.registrations,
    },
  });
});

function lockActivity(tx: Prisma.TransactionClient, activityId: string) {
  return tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM activities WHERE id = ${activityId} FOR UPDATE`;
}

/**
 * Public student registration via NFC, QR, or MSSV.
 */
router.post('/public/:id/register', async (req, res) => {
  const activityId = String(req.params.id);
  const account = await getSignedInStudent(req);
  if (!account) {
    res.status(401).json({ success: false, message: 'Vui lòng đăng nhập tài khoản sinh viên để đăng ký' });
    return;
  }

  const studentId = account.id;
  const studentInfo = await prisma.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { studentNo: true, fullName: true, department: true, cohort: true },
  });

  const regResult = await prisma.$transaction(async (tx) => {
    await lockActivity(tx, activityId);

    const activity = await tx.activity.findUnique({
      where: { id: activityId },
      include: { _count: { select: { registrations: true } } },
    });

    if (!activity) {
      return { status: 404 as const, message: 'Không tìm thấy hoạt động tình nguyện' };
    }

    if (activity.status !== 'REGISTRATION_OPEN') {
      return { status: 400 as const, message: 'Hoạt động này đã đóng đăng ký' };
    }

    const existing = await tx.activityRegistration.findUnique({
      where: { activityId_studentId: { activityId: activity.id, studentId } },
    });

    if (existing) {
      return {
        status: 200 as const,
        alreadyRegistered: true,
        message: 'Sinh viên đã đăng ký tham gia hoạt động này trước đó',
      };
    }

    if (activity.capacity && activity._count.registrations >= activity.capacity) {
      return { status: 400 as const, message: 'Hoạt động đã đủ số lượng sinh viên đăng ký tối đa' };
    }

    await tx.activityRegistration.create({
      data: {
        activityId: activity.id,
        studentId,
        status: 'REGISTERED',
      },
    });

    return {
      status: 201 as const,
      alreadyRegistered: false,
      message: 'Đăng ký tham gia hoạt động tình nguyện thành công!',
    };
  });

  if (regResult.status === 404 || regResult.status === 400) {
    res.status(regResult.status).json({ success: false, message: regResult.message });
    return;
  }

  if (regResult.status === 200) {
    res.json({
      success: true,
      alreadyRegistered: true,
      message: regResult.message,
      student: studentInfo,
    });
    return;
  }

  await recordActivityLog({
    activityId,
    studentId,
    action: 'REGISTER',
    actorType: 'STUDENT',
  });

  res.status(201).json({
    success: true,
    alreadyRegistered: false,
    message: regResult.message,
    student: studentInfo,
  });
});

const activitySchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  organizer: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  activityDate: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  sessionsPerDay: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  shiftCapacity: z.number().int().positive().nullable().optional(),
  startTime: z.string().nullable().optional(),
  endTime: z.string().nullable().optional(),
  volunteerDays: z.number().min(0).max(30).default(1),
  mode: z.string().default('CHECK_IN_OUT'),
  requireRegistration: z.boolean().default(false),
  requireApproval: z.boolean().default(true),
  requiredAttendanceRounds: z.number().int().min(1).default(2),
  capacity: z.number().int().positive().nullable().optional(),
  status: z.nativeEnum(ActivityStatus).default('REGISTRATION_OPEN'),
});

router.get('/', requireAccount, requirePermission('canManageVolunteer', 'canCreateActivity'), async (req, res) => {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim();

  const validStatus =
    status && Object.values(ActivityStatus).includes(status as ActivityStatus)
      ? (status as ActivityStatus)
      : undefined;
  if (status && !validStatus) {
    res.status(400).json({ success: false, message: 'Trạng thái hoạt động không hợp lệ' });
    return;
  }

  const activities = await prisma.activity.findMany({
    where: {
      ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      ...(validStatus ? { status: validStatus } : {}),
    },
    include: {
      _count: {
        select: {
          registrations: true,
          shifts: true,
          sessions: true,
          attendanceRecords: true,
          approvals: true,
        },
      },
    },
    orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
  });

  res.json({ success: true, data: activities });
});

router.post('/', requireAccount, requirePermission('canManageVolunteer', 'canCreateActivity'), async (req, res) => {
  const parsed = activitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu hoạt động không hợp lệ', errors: parsed.error.flatten() });
    return;
  }
  const d = parsed.data;
  const trimmedName = d.name.trim();

  // Prevent accidental double-submit creating duplicate activities within 10 seconds
  const recentDup = await prisma.activity.findFirst({
    where: {
      name: trimmedName,
      createdBy: req.admin!.id,
      createdAt: { gte: new Date(Date.now() - 10_000) },
    },
  });
  if (recentDup) {
    res.status(409).json({ success: false, message: 'Hoạt động này vừa được tạo, vui lòng không bấm lặp lại' });
    return;
  }

  const startDt = d.startDate ? new Date(d.startDate) : d.activityDate ? new Date(d.activityDate) : null;
  const endDt = d.endDate ? new Date(d.endDate) : startDt;

  const activity = await prisma.activity.create({
    data: {
      name: trimmedName,
      description: d.description || null,
      location: d.location || null,
      organizer: d.organizer || null,
      notes: d.notes || null,
      activityDate: startDt,
      startTime: startDt,
      endTime: endDt,
      volunteerDays: new Prisma.Decimal(d.volunteerDays),
      mode: 'CHECK_IN_OUT',
      requireRegistration: d.requireRegistration,
      requireApproval: d.requireApproval,
      requiredAttendanceRounds: Math.max(2, d.requiredAttendanceRounds || 2),
      capacity: d.capacity ?? null,
      status: d.status,
      createdBy: req.admin!.id,
    },
  });

  // Auto-generate Shifts (from startDate to endDate) & corresponding Attendance Sessions (Check-in đầu ca & Check-out cuối ca)
  const daysVN = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const timeMap: Record<string, string> = {
    Sáng: '07:30 - 11:30',
    Chiều: '13:30 - 17:00',
    Tối: '18:00 - 21:00',
  };
  const sessionsList = d.sessionsPerDay && d.sessionsPerDay.length > 0 ? d.sessionsPerDay : [];
  let createdShiftsCount = 0;
  let createdAttendanceCount = 0;

  if (startDt && endDt && sessionsList.length > 0) {
    const allowedDays = d.daysOfWeek && d.daysOfWeek.length > 0 ? new Set(d.daysOfWeek) : null;
    const cur = new Date(startDt);
    let safetyDays = 0;
    while (cur <= endDt && safetyDays < 60) {
      safetyDays++;
      if (allowedDays && !allowedDays.has(cur.getDay())) {
        cur.setDate(cur.getDate() + 1);
        continue;
      }
      const dayLabel = daysVN[cur.getDay()];
      for (const sess of sessionsList) {
        await prisma.activityShift.create({
          data: {
            activityId: activity.id,
            shiftDate: new Date(cur),
            dayOfWeek: dayLabel,
            sessionLabel: sess,
            timeRange: timeMap[sess] || null,
            capacity: d.shiftCapacity ?? null,
          },
        });
        createdShiftsCount++;
      }
      cur.setDate(cur.getDate() + 1);
    }
    // Only auto-create attendance sessions for shifts that are already due today (Sáng 05:00, Chiều 12:00, Tối 17:00)
    createdAttendanceCount = await syncDueAttendanceSessions();
  } else {
    // Always auto-create 1 attendance session with Đầu ca & Cuối ca for this activity
    await prisma.attendanceSession.create({
      data: {
        activityId: activity.id,
        name: `${activity.name} — Điểm danh`,
        location: activity.location,
        sessionType: 'CHECK_IN_OUT',
        requireRegistration: activity.requireRegistration,
        status: 'OPEN',
        openedAt: new Date(),
        createdBy: req.admin!.id,
        rounds: {
          create: [
            { roundNumber: 1, roundName: 'Điểm danh đầu ca (Check-in)', roundType: 'CHECK_IN', status: 'OPEN', startTime: new Date() },
            { roundNumber: 2, roundName: 'Điểm danh cuối ca (Check-out)', roundType: 'CHECK_OUT', status: 'OPEN', startTime: new Date() },
          ],
        },
      },
    });
    createdAttendanceCount = 1;
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ACTIVITY_CREATE',
    targetType: 'ACTIVITY',
    targetId: activity.id,
    newValue: { name: activity.name, volunteerDays: d.volunteerDays, createdShiftsCount, createdAttendanceCount },
  });

  res.status(201).json({ success: true, data: activity, createdShiftsCount, createdAttendanceCount });
});

router.get('/:id', requireAccount, requirePermission('canManageVolunteer', 'canCreateActivity'), async (req, res) => {
  const activity = await prisma.activity.findUnique({
    where: { id: String(req.params.id) },
    include: {
      sessions: { orderBy: { createdAt: 'desc' }, include: { _count: { select: { attendanceRecords: true } } } },
      _count: {
        select: { registrations: true, attendanceRecords: true, approvals: true, volunteerRecords: true },
      },
    },
  });
  if (!activity) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động' });
    return;
  }
  res.json({ success: true, data: activity });
});

router.patch('/:id', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const parsed = activitySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu cập nhật không hợp lệ' });
    return;
  }
  const d = parsed.data;
  const updated = await prisma.activity.update({
    where: { id: String(req.params.id) },
    data: {
      ...(d.name ? { name: d.name.trim() } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.location !== undefined ? { location: d.location } : {}),
      ...(d.organizer !== undefined ? { organizer: d.organizer } : {}),
      ...(d.notes !== undefined ? { notes: d.notes } : {}),
      ...(d.activityDate !== undefined ? { activityDate: d.activityDate ? new Date(d.activityDate) : null } : {}),
      ...(d.volunteerDays !== undefined ? { volunteerDays: new Prisma.Decimal(d.volunteerDays) } : {}),
      ...(d.mode ? { mode: d.mode } : {}),
      ...(d.requireRegistration !== undefined ? { requireRegistration: d.requireRegistration } : {}),
      ...(d.requireApproval !== undefined ? { requireApproval: d.requireApproval } : {}),
      ...(d.requiredAttendanceRounds !== undefined ? { requiredAttendanceRounds: d.requiredAttendanceRounds } : {}),
      ...(d.capacity !== undefined ? { capacity: d.capacity } : {}),
      ...(d.status ? { status: d.status } : {}),
    },
  });
  res.json({ success: true, data: updated });
});

router.delete('/:id', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const id = String(req.params.id);
  const force = req.query.force === 'true';
  const activity = await prisma.activity.findUnique({
    where: { id },
    include: { _count: { select: { volunteerRecords: true, attendanceRecords: true } } },
  });
  if (!activity) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động' });
    return;
  }
  if (!force && (activity._count.volunteerRecords > 0 || activity._count.attendanceRecords > 0)) {
    await prisma.activity.update({ where: { id: activity.id }, data: { status: 'ARCHIVED' } });
    await recordAuditLog({
      adminId: req.admin!.id,
      action: 'ACTIVITY_ARCHIVE',
      targetType: 'ACTIVITY',
      targetId: activity.id,
      oldValue: { name: activity.name },
    });
    res.json({ success: true, archived: true, message: 'Hoạt động đã có dữ liệu nên đã chuyển sang Lưu trữ' });
    return;
  }
  await prisma.activity.delete({ where: { id: activity.id } });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ACTIVITY_DELETE',
    targetType: 'ACTIVITY',
    targetId: activity.id,
    oldValue: { name: activity.name, force },
  });
  res.json({ success: true, deleted: true, message: 'Đã xóa hoạt động tình nguyện' });
});

// Registrations
router.get('/:id/registrations', requireAccount, requirePermission('canManageVolunteer'), async (req, res) => {
  const regs = await prisma.activityRegistration.findMany({
    where: { activityId: String(req.params.id) },
    include: {
      student: { select: { id: true, studentNo: true, fullName: true, department: true, cohort: true } },
    },
    orderBy: { registrationTime: 'desc' },
  });
  res.json({ success: true, data: regs });
});

router.post('/:id/registrations', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const studentNos: string[] = Array.isArray(req.body?.studentNos)
    ? req.body.studentNos
    : req.body?.studentNo
    ? [req.body.studentNo]
    : [];

  if (studentNos.length === 0) {
    res.status(400).json({ success: false, message: 'Vui lòng cung cấp MSSV' });
    return;
  }
  if (studentNos.length > 500) {
    res.status(400).json({ success: false, message: 'Chỉ được thêm tối đa 500 MSSV trong một lần' });
    return;
  }

  const activity = await prisma.activity.findUnique({
    where: { id: String(req.params.id) },
    include: { _count: { select: { registrations: true } } },
  });
  if (!activity) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động' });
    return;
  }

  let added = 0;
  let skipped = 0;
  const notFound: string[] = [];

  for (const raw of studentNos) {
    const norm = normalizeStudentNo(raw);
    const student = await prisma.student.findUnique({ where: { studentNoNormalized: norm } });
    if (!student) {
      notFound.push(raw);
      continue;
    }
    if (activity.capacity && activity._count.registrations + added >= activity.capacity) {
      skipped++;
      continue;
    }
    try {
      await prisma.activityRegistration.create({
        data: {
          activityId: activity.id,
          studentId: student.id,
          status: 'REGISTERED',
          approvedBy: req.admin!.id,
        },
      });
      await recordActivityLog({
        activityId: activity.id,
        studentId: student.id,
        adminId: req.admin!.id,
        action: 'ADMIN_ADD',
        actorType: 'ADMIN',
      });
      added++;
    } catch {
      skipped++;
    }
  }

  res.json({ success: true, added, skipped, notFound });
});

router.delete('/:id/registrations/:registrationId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const activityId = String(req.params.id);
  const registrationId = String(req.params.registrationId);

  const registration = await prisma.activityRegistration.findFirst({
    where: { id: registrationId, activityId },
    select: {
      id: true,
      activityId: true,
      studentId: true,
      status: true,
    },
  });
  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký hoạt động cần xóa' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.activityShiftRegistration.deleteMany({
      where: { activityId, studentId: registration.studentId },
    });
    await tx.activityRegistration.delete({
      where: { id: registration.id },
    });
  });

  await recordActivityLog({
    activityId,
    studentId: registration.studentId,
    adminId: req.admin!.id,
    action: 'ADMIN_REMOVE',
    actorType: 'ADMIN',
    note: 'Quản trị viên đã xóa đăng ký hoạt động',
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ACTIVITY_REGISTRATION_DELETE',
    targetType: 'ACTIVITY_REGISTRATION',
    targetId: registration.id,
    oldValue: {
      activityId,
      studentId: registration.studentId,
      status: registration.status,
    },
  });

  res.json({ success: true, message: 'Đã xóa đăng ký tham gia hoạt động của sinh viên' });
});

class AttendanceEligibilityError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'AttendanceEligibilityError';
  }
}

interface SessionAttendanceSummary {
  sessionId: string;
  sessionName: string;
  hasCheckIn: boolean;
  hasCheckOut: boolean;
  completed: boolean;
}

interface StudentAttendanceEval {
  attendedRounds: number;
  completedSessions: number;
  hasCheckIn: boolean;
  hasCheckOut: boolean;
  eligible: boolean;
  sessionsDetail: SessionAttendanceSummary[];
}

function classifyRoundKind(round: { roundType?: string | null; roundNumber?: number; roundName?: string | null }): 'IN' | 'OUT' | 'OTHER' {
  const rt = (round.roundType || '').toUpperCase();
  if (rt === 'CHECK_IN') return 'IN';
  if (rt === 'CHECK_OUT') return 'OUT';
  const rname = (round.roundName || '').toLowerCase();
  if (rname.includes('check-out') || rname.includes('cuối ca') || rname.includes('(ra)') || rname.includes('điểm danh ra')) {
    return 'OUT';
  }
  if (rname.includes('check-in') || rname.includes('đầu ca') || rname.includes('(vào)') || rname.includes('điểm danh vào')) {
    return 'IN';
  }
  if (round.roundNumber === 1) return 'IN';
  if (round.roundNumber === 2) return 'OUT';
  return 'OTHER';
}

async function evaluateActivityAttendance(activityId: string, studentId?: string): Promise<Map<string, StudentAttendanceEval>> {
  const records = await prisma.attendanceRecord.findMany({
    where: {
      status: { not: 'CANCELLED' },
      ...(studentId ? { studentId } : {}),
      OR: [{ activityId }, { session: { activityId } }],
    },
    include: {
      round: { select: { id: true, roundNumber: true, roundName: true, roundType: true } },
      session: { select: { id: true, name: true } },
    },
  });

  const byStudent = new Map<
    string,
    {
      attendedRounds: number;
      sessions: Map<string, { sessionId: string; sessionName: string; hasCheckIn: boolean; hasCheckOut: boolean }>;
    }
  >();

  for (const rec of records) {
    if (!byStudent.has(rec.studentId)) {
      byStudent.set(rec.studentId, { attendedRounds: 0, sessions: new Map() });
    }
    const st = byStudent.get(rec.studentId)!;
    st.attendedRounds += 1;

    if (!st.sessions.has(rec.sessionId)) {
      st.sessions.set(rec.sessionId, {
        sessionId: rec.sessionId,
        sessionName: rec.session?.name || 'Buổi điểm danh',
        hasCheckIn: false,
        hasCheckOut: false,
      });
    }
    const sess = st.sessions.get(rec.sessionId)!;
    const kind = classifyRoundKind(rec.round || {});
    if (kind === 'IN') sess.hasCheckIn = true;
    else if (kind === 'OUT') sess.hasCheckOut = true;
  }

  const result = new Map<string, StudentAttendanceEval>();
  for (const [sid, data] of byStudent.entries()) {
    const sessionsDetail: SessionAttendanceSummary[] = Array.from(data.sessions.values()).map((s) => ({
      ...s,
      completed: s.hasCheckIn && s.hasCheckOut,
    }));
    const completedSessions = sessionsDetail.filter((s) => s.completed).length;
    const hasCheckIn = sessionsDetail.some((s) => s.hasCheckIn);
    const hasCheckOut = sessionsDetail.some((s) => s.hasCheckOut);
    result.set(sid, {
      attendedRounds: data.attendedRounds,
      completedSessions,
      hasCheckIn,
      hasCheckOut,
      eligible: completedSessions > 0,
      sessionsDetail,
    });
  }

  return result;
}

// Approvals
router.get('/:id/approvals', requireAccount, requirePermission('canManageVolunteer'), async (req, res) => {
  const activity = await prisma.activity.findUnique({ where: { id: String(req.params.id) } });
  if (!activity) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động' });
    return;
  }

  // Gather all participating students from registrations + shiftRegistrations + attendanceRecords + existing approvals
  const [regs, shiftRegs, records, existingApprovals, attendanceEval] = await Promise.all([
    prisma.activityRegistration.findMany({
      where: { activityId: activity.id },
      include: { student: true },
    }),
    prisma.activityShiftRegistration.findMany({
      where: { activityId: activity.id },
      include: { student: true, group: { select: { volunteerDays: true } } },
    }),
    prisma.attendanceRecord.findMany({
      where: {
        status: { not: 'CANCELLED' },
        OR: [{ activityId: activity.id }, { session: { activityId: activity.id } }],
      },
      include: { student: true },
    }),
    prisma.activityApproval.findMany({
      where: { activityId: activity.id },
      include: { student: true },
    }),
    evaluateActivityAttendance(activity.id),
  ]);

  const map = new Map<
    string,
    {
      studentId: string;
      studentNo: string;
      fullName: string;
      department: string | null;
      cohort: string | null;
      registrationStatus: string | null;
      requiredRounds: number;
      attendedRounds: number;
      completedSessions: number;
      hasCheckIn: boolean;
      hasCheckOut: boolean;
      sessionsDetail: SessionAttendanceSummary[];
      eligible: boolean;
      suggestedDays: number;
      approvalId: string | null;
      approvalStatus: ApprovalStatus;
      approvedDays: number;
      reason: string | null;
    }
  >();

  const ensure = (s: { id: string; studentNo: string; fullName: string; department: string | null; cohort: string | null }) => {
    if (!map.has(s.id)) {
      map.set(s.id, {
        studentId: s.id,
        studentNo: s.studentNo,
        fullName: s.fullName,
        department: s.department,
        cohort: s.cohort,
        registrationStatus: null,
        requiredRounds: 2,
        attendedRounds: 0,
        completedSessions: 0,
        hasCheckIn: false,
        hasCheckOut: false,
        sessionsDetail: [],
        eligible: false,
        suggestedDays: 0,
        approvalId: null,
        approvalStatus: 'PENDING',
        approvedDays: 0,
        reason: null,
      });
    }
    return map.get(s.id)!;
  };

  for (const r of regs) {
    ensure(r.student).registrationStatus = r.status;
  }
  const studentShiftDaysMap = new Map<string, number[]>();
  const defaultActivityDays = Number(activity.volunteerDays);
  for (const sr of shiftRegs) {
    const item = ensure(sr.student);
    if (!item.registrationStatus) item.registrationStatus = 'REGISTERED';
    const effDays =
      sr.group?.volunteerDays !== null && sr.group?.volunteerDays !== undefined
        ? Number(sr.group.volunteerDays)
        : defaultActivityDays;
    const list = studentShiftDaysMap.get(sr.studentId) || [];
    list.push(effDays);
    studentShiftDaysMap.set(sr.studentId, list);
  }
  const calcEffectiveDays = (sid: string, completedSessions: number): number => {
    if (completedSessions <= 0) return 0;
    const shiftDays = studentShiftDaysMap.get(sid);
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
  for (const rec of records) {
    ensure(rec.student);
  }

  for (const [sid, ev] of attendanceEval.entries()) {
    const item = map.get(sid);
    if (item) {
      item.attendedRounds = ev.attendedRounds;
      item.completedSessions = ev.completedSessions;
      item.hasCheckIn = ev.hasCheckIn;
      item.hasCheckOut = ev.hasCheckOut;
      item.sessionsDetail = ev.sessionsDetail;
      item.eligible = ev.eligible;
      item.suggestedDays = calcEffectiveDays(sid, ev.completedSessions);
    }
  }

  for (const app of existingApprovals) {
    const item = ensure(app.student);
    item.approvalId = app.id;
    item.approvalStatus = app.status;
    item.approvedDays = Number(app.approvedDays);
    item.reason = app.reason;
  }

  res.json({ success: true, data: Array.from(map.values()) });
});

async function approveStudentForActivity(
  activityId: string,
  studentId: string,
  adminId: string,
  customDays?: number
) {
  const activity = await prisma.activity.findUnique({ where: { id: activityId } });
  if (!activity) throw new Error('Không tìm thấy hoạt động');

  const evalMap = await evaluateActivityAttendance(activityId, studentId);
  const ev = evalMap.get(studentId);
  if (!ev || ev.completedSessions <= 0) {
    if (!ev || (!ev.hasCheckIn && !ev.hasCheckOut)) {
      throw new AttendanceEligibilityError(
        'Sinh viên chưa được điểm danh (cả Vào và Ra) cho buổi nào của hoạt động này, không thể cộng ngày tình nguyện'
      );
    }
    if (ev.hasCheckIn && !ev.hasCheckOut) {
      throw new AttendanceEligibilityError(
        'Sinh viên mới điểm danh Vào (Check-in), chưa điểm danh Ra (Check-out) cho cùng buổi đó, không thể cộng ngày tình nguyện'
      );
    }
    if (!ev.hasCheckIn && ev.hasCheckOut) {
      throw new AttendanceEligibilityError(
        'Sinh viên mới điểm danh Ra (Check-out), chưa điểm danh Vào (Check-in) cho cùng buổi đó, không thể cộng ngày tình nguyện'
      );
    }
    throw new AttendanceEligibilityError(
      'Sinh viên chưa hoàn thành đủ cả điểm danh Vào và Ra trong cùng một buổi, không thể cộng ngày tình nguyện'
    );
  }

  const studentShiftRegs = await prisma.activityShiftRegistration.findMany({
    where: { activityId, studentId },
    include: { group: { select: { volunteerDays: true } } },
  });
  const defaultActivityDays = Number(activity.volunteerDays);
  let computedDays: number;
  if (studentShiftRegs.length > 0) {
    const sorted = studentShiftRegs
      .map((sr) =>
        sr.group?.volunteerDays !== null && sr.group?.volunteerDays !== undefined
          ? Number(sr.group.volunteerDays)
          : defaultActivityDays
      )
      .sort((a, b) => b - a);
    let total = 0;
    for (let i = 0; i < ev.completedSessions; i++) {
      total += i < sorted.length ? sorted[i] : defaultActivityDays;
    }
    computedDays = Number(total.toFixed(2));
  } else {
    computedDays = Number((ev.completedSessions * defaultActivityDays).toFixed(2));
  }
  const days = new Prisma.Decimal(customDays !== undefined ? customDays : computedDays);
  const externalRecordKey = `ACTIVITY:${activityId}:STUDENT:${studentId}`;

  return prisma.$transaction(async (tx) => {
    const approval = await tx.activityApproval.upsert({
      where: { activityId_studentId: { activityId, studentId } },
      update: {
        status: 'APPROVED',
        approvedDays: days,
        approvedBy: adminId,
        approvedAt: new Date(),
        reason: null,
      },
      create: {
        activityId,
        studentId,
        status: 'APPROVED',
        approvedDays: days,
        approvedBy: adminId,
        approvedAt: new Date(),
      },
    });

    // Upsert volunteer record with unique externalRecordKey so re-approving NEVER double-counts!
    await tx.volunteerRecord.upsert({
      where: { externalRecordKey },
      update: {
        volunteerDays: days,
        approvalId: approval.id,
        status: 'APPROVED',
      },
      create: {
        studentId,
        activityId,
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
      where: { activityId, studentId },
      data: { status: 'APPROVED', approvedBy: adminId },
    });

    return approval;
  });
}

const approveInputSchema = z.object({
  studentId: z.string().min(1, 'Thiếu studentId'),
  approvedDays: z
    .number()
    .finite('Số ngày tình nguyện không hợp lệ')
    .min(0, 'Số ngày tình nguyện phải từ 0 đến 30')
    .max(30, 'Số ngày tình nguyện phải từ 0 đến 30')
    .nullable()
    .optional(),
});

router.post('/:id/approve', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const parsed = approveInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu xét duyệt không hợp lệ' });
    return;
  }
  const { studentId, approvedDays } = parsed.data;
  try {
    const approval = await approveStudentForActivity(
      String(req.params.id),
      studentId,
      req.admin!.id,
      approvedDays ?? undefined
    );
    await recordAuditLog({
      adminId: req.admin!.id,
      action: 'ACTIVITY_APPROVE',
      targetType: 'ACTIVITY_APPROVAL',
      targetId: approval.id,
      newValue: { activityId: String(req.params.id), studentId, approvedDays: Number(approval.approvedDays) },
    });
    res.json({ success: true, data: approval });
  } catch (err: any) {
    if (err instanceof AttendanceEligibilityError) {
      res.status(400).json({ success: false, message: err.message });
      return;
    }
    throw err;
  }
});

router.post('/:id/approve-bulk', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const studentIds: string[] = Array.isArray(req.body?.studentIds) ? req.body.studentIds.map(String) : [];
  if (studentIds.length > 500) {
    res.status(400).json({ success: false, message: 'Chỉ được xét duyệt tối đa 500 sinh viên trong một lần' });
    return;
  }
  let approvedCount = 0;
  let skippedIneligible = 0;
  for (const sid of studentIds) {
    try {
      await approveStudentForActivity(String(req.params.id), sid, req.admin!.id);
      approvedCount++;
    } catch (err) {
      if (err instanceof AttendanceEligibilityError) {
        skippedIneligible++;
        continue;
      }
      throw err;
    }
  }
  if (approvedCount === 0 && skippedIneligible > 0) {
    res.status(400).json({
      success: false,
      message: 'Không có sinh viên nào đủ điều kiện (cần điểm danh đủ cả Vào và Ra trong cùng một buổi)',
    });
    return;
  }
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ACTIVITY_APPROVE_BULK',
    targetType: 'ACTIVITY',
    targetId: String(req.params.id),
    newValue: { count: approvedCount, skippedIneligible },
  });
  res.json({ success: true, approvedCount, skippedIneligible });
});

router.post('/:id/reject', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const activityId = String(req.params.id);
  const parsed = z
    .object({
      studentId: z.string().min(1, 'Thiếu studentId'),
      reason: z.string().max(500).nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Thiếu studentId' });
    return;
  }
  const { studentId, reason } = parsed.data;
  const externalRecordKey = `ACTIVITY:${activityId}:STUDENT:${studentId}`;

  const approval = await prisma.$transaction(async (tx) => {
    const app = await tx.activityApproval.upsert({
      where: { activityId_studentId: { activityId, studentId } },
      update: { status: 'REJECTED', approvedDays: new Prisma.Decimal(0), reason: reason || null, approvedBy: req.admin!.id },
      create: {
        activityId,
        studentId,
        status: 'REJECTED',
        approvedDays: new Prisma.Decimal(0),
        reason: reason || null,
        approvedBy: req.admin!.id,
      },
    });
    await tx.volunteerRecord.updateMany({
      where: {
        OR: [{ externalRecordKey }, { approvalId: app.id }],
      },
      data: { status: 'REVOKED' },
    });
    await tx.activityRegistration.updateMany({
      where: { activityId, studentId },
      data: { status: 'REJECTED' },
    });
    return app;
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ACTIVITY_REJECT',
    targetType: 'ACTIVITY_APPROVAL',
    targetId: approval.id,
    newValue: { activityId, studentId, reason: reason || null },
  });

  res.json({ success: true, data: approval });
});

// Activity registration / cancel / group-change logs
router.get('/:id/logs', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const activityId = String(req.params.id);
  const logs = await prisma.activityLog.findMany({
    where: { activityId },
    include: {
      student: { select: { id: true, studentNo: true, fullName: true, department: true } },
      admin: { select: { id: true, fullName: true, username: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  res.json({ success: true, data: logs });
});

// ========================
// ACTIVITY SHIFTS (LỊCH CA TÌNH NGUYỆN)
// ========================

const shiftRoster = {
  orderBy: [{ shiftDate: 'asc' }, { timeRange: 'asc' }],
  include: {
    groups: { orderBy: { createdAt: 'asc' } },
    registrations: {
      include: { student: { select: { id: true, studentNo: true, fullName: true, department: true, cohort: true } } },
      orderBy: [{ student: { fullName: 'asc' } }, { student: { studentNo: 'asc' } }],
    },
    _count: { select: { registrations: true } },
  },
} satisfies Prisma.ActivityShiftFindManyArgs;

router.get('/:id/shifts', requireAccount, requirePermission('canManageVolunteer'), async (req, res) => {
  const shifts = await prisma.activityShift.findMany({ ...shiftRoster, where: { activityId: String(req.params.id) } });
  res.json({ success: true, data: shifts });
});

router.get('/:id/shifts/export', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const activityId = String(req.params.id);
  const shiftId = typeof req.query.shiftId === 'string' && req.query.shiftId.trim() ? req.query.shiftId.trim() : undefined;
  const activity = await prisma.activity.findUnique({
    where: { id: activityId },
    select: {
      name: true,
      volunteerDays: true,
      shifts: { ...shiftRoster, where: shiftId ? { id: shiftId } : undefined },
    },
  });
  if (!activity || (shiftId && !activity.shifts.length)) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hoạt động hoặc ca trực' });
    return;
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Danh sách theo nhóm', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Ngày', width: 14 },
    { header: 'Ca', width: 15 },
    { header: 'Khung giờ', width: 19 },
    { header: 'Nhóm công việc', width: 44 },
    { header: 'Ngày tình nguyện', width: 18 },
    { header: 'STT', width: 8 },
    { header: 'MSSV', width: 18 },
    { header: 'Họ tên', width: 32 },
    { header: 'Đơn vị', width: 28 },
    { header: 'Khóa', width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };

  const defaultDays = Number(activity.volunteerDays);
  for (const shift of activity.shifts) {
    const shiftGroupIds = new Set(shift.groups.map((g) => g.id));
    const dateText = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(shift.shiftDate);

    for (const group of shift.groups) {
      const members = shift.registrations.filter((registration) => registration.groupId === group.id);
      const effectiveDays =
        group.volunteerDays !== null && group.volunteerDays !== undefined
          ? Number(group.volunteerDays)
          : defaultDays;
      members.forEach(({ student }, index) => {
        const row = sheet.addRow([
          sanitizeSpreadsheetCell(dateText),
          sanitizeSpreadsheetCell(shift.sessionLabel),
          sanitizeSpreadsheetCell(shift.timeRange),
          sanitizeSpreadsheetCell(group.name),
          effectiveDays,
          index + 1,
          sanitizeSpreadsheetCell(student.studentNo),
          sanitizeSpreadsheetCell(student.fullName),
          sanitizeSpreadsheetCell(student.department),
          sanitizeSpreadsheetCell(student.cohort),
        ]);
        row.getCell(7).numFmt = '@';
      });
    }

    const unassignedMembers = shift.registrations.filter(
      (registration) => !registration.groupId || !shiftGroupIds.has(registration.groupId)
    );
    unassignedMembers.forEach(({ student }, index) => {
      const row = sheet.addRow([
        sanitizeSpreadsheetCell(dateText),
        sanitizeSpreadsheetCell(shift.sessionLabel),
        sanitizeSpreadsheetCell(shift.timeRange),
        sanitizeSpreadsheetCell('Chưa phân nhóm'),
        defaultDays,
        index + 1,
        sanitizeSpreadsheetCell(student.studentNo),
        sanitizeSpreadsheetCell(student.fullName),
        sanitizeSpreadsheetCell(student.department),
        sanitizeSpreadsheetCell(student.cohort),
      ]);
      row.getCell(7).numFmt = '@';
    });
  }
  sheet.autoFilter = { from: 'A1', to: 'J1' };
  res.attachment('danh-sach-ca-theo-nhom.xlsx').send(Buffer.from(await workbook.xlsx.writeBuffer()));
});

router.post('/:id/shifts', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const activityId = String(req.params.id);
  const items = Array.isArray(req.body?.shifts) ? req.body.shifts : [req.body];
  if (items.length > 100) {
    res.status(400).json({ success: false, message: 'Chỉ được tạo tối đa 100 ca trong một lần' });
    return;
  }

  const created = [];
  for (const item of items) {
    if (!item?.shiftDate || !item?.sessionLabel) continue;
    const d = new Date(item.shiftDate);
    if (Number.isNaN(d.getTime())) continue;
    const daysVN = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
    const shift = await prisma.activityShift.create({
      data: {
        activityId,
        shiftDate: d,
        dayOfWeek: item.dayOfWeek || daysVN[d.getDay()],
        sessionLabel: String(item.sessionLabel).trim(),
        timeRange: item.timeRange ? String(item.timeRange).trim() : null,
        location: item.location ? String(item.location).trim() : null,
        capacity: item.capacity ? Number(item.capacity) : null,
      },
    });
    created.push(shift);
  }

  res.status(201).json({ success: true, createdCount: created.length, data: created });
});

router.patch('/shifts/:shiftId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const shiftId = String(req.params.shiftId);
  const existing = await prisma.activityShift.findUnique({ where: { id: shiftId } });
  if (!existing) {
    res.status(404).json({ success: false, message: 'Không tìm thấy ca trực cần sửa' });
    return;
  }
  const data: Record<string, any> = {};
  if (req.body?.timeRange !== undefined) data.timeRange = String(req.body.timeRange).trim();
  if (req.body?.sessionLabel !== undefined) data.sessionLabel = String(req.body.sessionLabel).trim();
  if (req.body?.capacity !== undefined) {
    const cap = req.body.capacity === '' || req.body.capacity === null ? null : Number(req.body.capacity);
    if (cap === null || (Number.isFinite(cap) && cap > 0)) data.capacity = cap;
  }
  const updated = await prisma.activityShift.update({ where: { id: shiftId }, data });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SHIFT_UPDATE',
    targetType: 'ACTIVITY_SHIFT',
    targetId: shiftId,
    newValue: { sessionLabel: updated.sessionLabel, timeRange: updated.timeRange, capacity: updated.capacity },
  }).catch(() => {});
  res.json({ success: true, data: updated, message: 'Đã cập nhật giờ & thông tin ca trực' });
});

router.delete('/shifts/:shiftId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const shiftId = String(req.params.shiftId);
  const removed = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const existing = await tx.activityShift.findUnique({
      where: { id: shiftId },
      select: {
        id: true,
        activityId: true,
        shiftDate: true,
        dayOfWeek: true,
        sessionLabel: true,
        timeRange: true,
      },
    });
    if (!existing) return null;

    const affectedRegs = await tx.activityShiftRegistration.findMany({
      where: { shiftId },
      select: {
        id: true,
        studentId: true,
        group: { select: { name: true } },
      },
    });

    await tx.activityShiftRegistration.deleteMany({ where: { shiftId } });
    await tx.activityShift.delete({ where: { id: shiftId } });
    return { shift: existing, affectedRegs };
  });

  if (!removed) {
    res.status(404).json({ success: false, message: 'Không tìm thấy ca trực cần xóa' });
    return;
  }

  const shiftLabel = formatShiftLogLabel(removed.shift);
  for (const reg of removed.affectedRegs) {
    await recordActivityLog({
      activityId: removed.shift.activityId,
      studentId: reg.studentId,
      adminId: req.admin!.id,
      action: 'ADMIN_REMOVE',
      actorType: 'ADMIN',
      shiftLabel,
      fromGroup: reg.group?.name || null,
      note: 'Quản trị viên đã xóa ca trực',
    });
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SHIFT_DELETE',
    targetType: 'ACTIVITY_SHIFT',
    targetId: shiftId,
    oldValue: {
      activityId: removed.shift.activityId,
      sessionLabel: removed.shift.sessionLabel,
      timeRange: removed.shift.timeRange,
      affectedRegistrationsCount: removed.affectedRegs.length,
    },
  });
  res.json({ success: true, message: 'Đã xóa ca trực thành công' });
});

const groupInput = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên nhóm công việc').max(200),
  description: z.string().trim().max(1000).nullable().optional(),
  maxPerShift: z.number().int().positive().max(2147483647).nullable().optional(),
  volunteerDays: z.number().min(0).max(30).nullable().optional(),
});

function lockShift(tx: Prisma.TransactionClient, shiftId: string) {
  return tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM activity_shifts WHERE id = ${shiftId} FOR UPDATE`;
}

async function assignShiftGroup(
  shiftId: string,
  registrationId: string,
  groupId: string | null,
  actor: { actorType: 'STUDENT' | 'ADMIN'; adminId?: string | null } = { actorType: 'ADMIN' }
) {
  const result = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const registration = await tx.activityShiftRegistration.findFirst({
      where: { id: registrationId, shiftId },
      include: {
        activity: { select: { status: true } },
        group: { select: { name: true } },
        shift: { select: { dayOfWeek: true, shiftDate: true, sessionLabel: true } },
      },
    });
    if (!registration) return { status: 404, message: 'Không tìm thấy đăng ký trong ca này' };
    if (actor.actorType === 'STUDENT' && registration.activity.status !== 'REGISTRATION_OPEN') {
      return { status: 409, message: 'Hoạt động đã đóng đăng ký, không thể đổi nhóm công việc' };
    }
    let nextGroupName: string | null = null;
    if (groupId !== null) {
      const group = await tx.activityGroup.findFirst({ where: { id: groupId, shiftId } });
      if (!group) return { status: 404, message: 'Nhóm công việc không thuộc ca này' };
      nextGroupName = group.name;
      if (group.maxPerShift !== null && groupId !== registration.groupId) {
        const count = await tx.activityShiftRegistration.count({ where: { shiftId, groupId } });
        if (count >= group.maxPerShift) return { status: 409, message: `Nhóm "${group.name}" đã đủ sinh viên` };
      }
    }
    const changed = registration.groupId !== groupId;
    await tx.activityShiftRegistration.update({ where: { id: registrationId }, data: { groupId } });
    return {
      status: 200,
      message: 'Đã cập nhật nhóm công việc',
      logPayload: changed
        ? {
            activityId: registration.activityId,
            studentId: registration.studentId,
            shiftLabel: formatShiftLogLabel(registration.shift),
            fromGroup: registration.group?.name || 'Chưa phân nhóm',
            toGroup: nextGroupName || 'Chưa phân nhóm',
          }
        : null,
    };
  });
  if (result.status === 200 && result.logPayload) {
    await recordActivityLog({
      ...result.logPayload,
      adminId: actor.adminId ?? null,
      actorType: actor.actorType,
      action: 'CHANGE_GROUP',
    });
  }
  return { status: result.status, message: result.message };
}

router.post('/shifts/:shiftId/groups', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const input = groupInput.safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Tên nhóm hoặc chỉ tiêu không hợp lệ' });
    return;
  }
  const shiftId = String(req.params.shiftId);
  const group = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const shift = await tx.activityShift.findUnique({ where: { id: shiftId }, select: { activityId: true } });
    if (!shift) return null;
    return tx.activityGroup.create({
      data: {
        name: input.data.name,
        description: input.data.description ?? null,
        maxPerShift: input.data.maxPerShift ?? null,
        volunteerDays:
          input.data.volunteerDays === undefined || input.data.volunteerDays === null
            ? null
            : new Prisma.Decimal(input.data.volunteerDays),
        shiftId,
        activityId: shift.activityId,
      },
    });
  });
  if (!group) {
    res.status(404).json({ success: false, message: 'Không tìm thấy ca trực' });
    return;
  }
  await recordAuditLog({
    adminId: req.admin!.id, action: 'GROUP_CREATE', targetType: 'ACTIVITY_GROUP', targetId: group.id,
    newValue: {
      shiftId,
      name: group.name,
      maxPerShift: group.maxPerShift,
      volunteerDays: group.volunteerDays !== null ? Number(group.volunteerDays) : null,
    },
  }).catch(() => {});
  res.status(201).json({ success: true, data: group });
});

router.patch('/shifts/:shiftId/groups/:groupId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const input = groupInput.partial().safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Tên nhóm hoặc chỉ tiêu không hợp lệ' });
    return;
  }
  const shiftId = String(req.params.shiftId);
  const id = String(req.params.groupId);
  const result = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const group = await tx.activityGroup.findFirst({ where: { id, shiftId }, include: { _count: { select: { registrations: true } } } });
    if (!group) return { status: 404, message: 'Không tìm thấy nhóm trong ca này' };
    if (input.data.maxPerShift != null && input.data.maxPerShift < group._count.registrations) {
      return { status: 409, message: 'Chỉ tiêu thấp hơn số sinh viên đã vào nhóm' };
    }
    const updateData: Prisma.ActivityGroupUpdateInput = {};
    if (input.data.name !== undefined) updateData.name = input.data.name;
    if (input.data.description !== undefined) updateData.description = input.data.description;
    if (input.data.maxPerShift !== undefined) updateData.maxPerShift = input.data.maxPerShift;
    if (input.data.volunteerDays !== undefined) {
      updateData.volunteerDays =
        input.data.volunteerDays === null ? null : new Prisma.Decimal(input.data.volunteerDays);
    }
    await tx.activityGroup.update({ where: { id }, data: updateData });
    return { status: 200, message: 'Đã cập nhật nhóm công việc' };
  });
  res.status(result.status).json({ success: result.status === 200, message: result.message });
});

router.delete('/shifts/:shiftId/groups/:groupId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const shiftId = String(req.params.shiftId);
  const id = String(req.params.groupId);
  const removed = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const group = await tx.activityGroup.findFirst({
      where: { id, shiftId },
      select: {
        id: true,
        name: true,
        activityId: true,
        shift: { select: { shiftDate: true, dayOfWeek: true, sessionLabel: true } },
      },
    });
    if (!group) return null;

    const affectedRegs = await tx.activityShiftRegistration.findMany({
      where: { shiftId, groupId: id },
      select: { id: true, studentId: true },
    });

    const deleted = await tx.activityGroup.deleteMany({ where: { id, shiftId } });
    if (!deleted.count) return null;
    return { group, affectedRegs };
  });

  if (!removed) {
    res.status(404).json({ success: false, message: 'Không tìm thấy nhóm trong ca này' });
    return;
  }

  const shiftLabel = removed.group.shift ? formatShiftLogLabel(removed.group.shift) : null;
  for (const reg of removed.affectedRegs) {
    await recordActivityLog({
      activityId: removed.group.activityId,
      studentId: reg.studentId,
      adminId: req.admin!.id,
      action: 'CHANGE_GROUP',
      actorType: 'ADMIN',
      shiftLabel,
      fromGroup: removed.group.name,
      toGroup: 'Chưa phân nhóm',
      note: 'Quản trị viên đã xóa nhóm công việc',
    });
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'GROUP_DELETE',
    targetType: 'ACTIVITY_GROUP',
    targetId: id,
    oldValue: {
      shiftId,
      activityId: removed.group.activityId,
      name: removed.group.name,
      affectedRegistrationsCount: removed.affectedRegs.length,
    },
  });

  res.json({ success: true, message: 'Đã xóa nhóm công việc' });
});

router.post('/shifts/:shiftId/registrations', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const input = z.object({ studentNo: z.string().trim().min(1).max(50), groupId: z.string().min(1).max(128).nullable().optional() }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập MSSV hợp lệ' });
    return;
  }
  const shiftId = String(req.params.shiftId);
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalizeStudentNo(input.data.studentNo) }, select: { id: true },
  });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên theo MSSV' });
    return;
  }
  const result = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const shift = await tx.activityShift.findUnique({
      where: { id: shiftId }, include: { _count: { select: { registrations: true } } },
    });
    if (!shift) return { status: 404, message: 'Không tìm thấy ca trực' };
    const existing = await tx.activityShiftRegistration.findUnique({
      where: { shiftId_studentId: { shiftId, studentId: student.id } },
    });
    if (existing) return { status: 409, message: 'Sinh viên đã có trong ca này' };
    if (shift.capacity !== null && shift._count.registrations >= shift.capacity) {
      return { status: 409, message: 'Ca đã đủ chỉ tiêu. Hãy tăng chỉ tiêu ca trước khi bổ sung.' };
    }
    const groupId = input.data.groupId ?? null;
    let groupName: string | null = null;
    if (groupId) {
      const group = await tx.activityGroup.findFirst({
        where: { id: groupId, shiftId },
        include: { _count: { select: { registrations: true } } },
      });
      if (!group) return { status: 404, message: 'Nhóm không thuộc ca đang chọn' };
      if (group.maxPerShift !== null && group._count.registrations >= group.maxPerShift) {
        return { status: 409, message: 'Nhóm đã đủ chỉ tiêu' };
      }
      groupName = group.name;
    }
    await tx.activityRegistration.upsert({
      where: { activityId_studentId: { activityId: shift.activityId, studentId: student.id } },
      update: {}, create: { activityId: shift.activityId, studentId: student.id },
    });
    const registration = await tx.activityShiftRegistration.create({
      data: { shiftId, activityId: shift.activityId, studentId: student.id, groupId },
    });
    return {
      status: 201,
      message: 'Đã bổ sung sinh viên vào ca',
      registration,
      shiftLabel: formatShiftLogLabel(shift),
      groupName,
    };
  });
  if (result.registration) {
    await recordAuditLog({
      adminId: req.admin!.id, action: 'SHIFT_REGISTRATION_CREATE', targetType: 'ACTIVITY_SHIFT_REGISTRATION',
      targetId: result.registration.id, newValue: { shiftId, studentId: student.id, groupId: result.registration.groupId },
    });
    await recordActivityLog({
      activityId: result.registration.activityId,
      studentId: student.id,
      adminId: req.admin!.id,
      action: 'ADMIN_ADD',
      actorType: 'ADMIN',
      shiftLabel: result.shiftLabel,
      toGroup: result.groupName,
    });
  }
  res.status(result.status).json({ success: result.status === 201, message: result.message });
});

router.delete('/shifts/:shiftId/registrations/:registrationId', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const shiftId = String(req.params.shiftId);
  const id = String(req.params.registrationId);
  const removed = await prisma.$transaction(async (tx) => {
    await lockShift(tx, shiftId);
    const registration = await tx.activityShiftRegistration.findFirst({
      where: { id, shiftId },
      select: {
        activityId: true,
        studentId: true,
        groupId: true,
        group: { select: { name: true } },
        shift: { select: { dayOfWeek: true, shiftDate: true, sessionLabel: true } },
      },
    });
    if (!registration) return null;
    const { count } = await tx.activityShiftRegistration.deleteMany({ where: { id, shiftId } });
    return count ? registration : null;
  });

  if (!removed) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đăng ký trong ca này' });
    return;
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SHIFT_REGISTRATION_DELETE',
    targetType: 'ACTIVITY_SHIFT_REGISTRATION',
    targetId: id,
    oldValue: { shiftId, activityId: removed.activityId, studentId: removed.studentId, groupId: removed.groupId },
  });
  await recordActivityLog({
    activityId: removed.activityId,
    studentId: removed.studentId,
    adminId: req.admin!.id,
    action: 'ADMIN_REMOVE',
    actorType: 'ADMIN',
    shiftLabel: formatShiftLogLabel(removed.shift),
    fromGroup: removed.group?.name || null,
  });
  res.json({ success: true, message: 'Đã xóa sinh viên khỏi ca' });
});

router.patch('/shifts/:shiftId/registrations/:registrationId/group', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const input = z.object({ groupId: z.string().min(1).nullable() }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Nhóm công việc không hợp lệ' });
    return;
  }
  const result = await assignShiftGroup(String(req.params.shiftId), String(req.params.registrationId), input.data.groupId, {
    actorType: 'ADMIN',
    adminId: req.admin!.id,
  });
  res.status(result.status).json({ success: result.status === 200, message: result.message });
});

router.get('/public/:id/shifts', requirePortalAccount, async (req, res) => {
  const activity = await prisma.activity.findUnique({
    where: { id: String(req.params.id) },
    select: {
      id: true,
      name: true,
      description: true,
      location: true,
      volunteerDays: true,
      status: true,
    },
  });
  if (!activity || activity.status === 'ARCHIVED' || activity.status === 'CANCELLED') {
    res.status(404).json({ success: false, message: 'Không tìm thấy đợt tình nguyện' });
    return;
  }

  const [signedInStudent, shifts] = await Promise.all([
    getSignedInStudent(req),
    prisma.activityShift.findMany({
      where: { activityId: activity.id },
      orderBy: [{ shiftDate: 'asc' }, { sessionLabel: 'asc' }],
      include: {
        _count: { select: { registrations: true } },
        registrations: { select: { id: true, studentId: true, groupId: true } },
        groups: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, name: true, description: true, maxPerShift: true, volunteerDays: true },
        },
      },
    }),
  ]);

  res.json({
    success: true,
    activity: { ...activity, volunteerDays: Number(activity.volunteerDays) },
    shifts: shifts.map((s) => {
      const groupCounts: Record<string, number> = {};
      for (const r of s.registrations) {
        if (r.groupId) groupCounts[r.groupId] = (groupCounts[r.groupId] || 0) + 1;
      }
      const myRegRaw = signedInStudent
        ? s.registrations.find((r) => r.studentId === signedInStudent.id)
        : undefined;
      const myGroup = myRegRaw?.groupId
        ? s.groups.find((g) => g.id === myRegRaw.groupId)
        : undefined;
      const myRegistration = myRegRaw
        ? {
            id: myRegRaw.id,
            groupId: myRegRaw.groupId,
            groupName: myGroup?.name || null,
          }
        : null;
      return {
        id: s.id,
        shiftDate: s.shiftDate,
        dayOfWeek: s.dayOfWeek,
        sessionLabel: s.sessionLabel,
        timeRange: s.timeRange,
        location: s.location,
        capacity: s.capacity,
        registeredCount: s._count.registrations,
        groupCounts,
        myRegistration,
        groups: s.groups.map((g) => ({
          ...g,
          volunteerDays: g.volunteerDays !== null && g.volunteerDays !== undefined ? Number(g.volunteerDays) : null,
        })),
      };
    }),
  });
});

router.post('/public/shifts/cancel', async (req, res) => {
  const account = await getSignedInStudent(req);
  if (!account) {
    res.status(401).json({ success: false, message: 'Vui lòng đăng nhập để hủy ca' });
    return;
  }
  const input = z.object({ registrationId: z.string().min(1).max(128) }).safeParse(req.body);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Thiếu thông tin ca đăng ký cần hủy' });
    return;
  }
  const registration = await prisma.activityShiftRegistration.findFirst({
    where: { id: input.data.registrationId, studentId: account.id },
    select: {
      id: true,
      shiftId: true,
      activityId: true,
      group: { select: { name: true } },
      shift: { select: { dayOfWeek: true, shiftDate: true, sessionLabel: true } },
    },
  });
  if (!registration) {
    res.status(404).json({ success: false, message: 'Không tìm thấy ca đăng ký của bạn' });
    return;
  }
  const status = await prisma.$transaction(async (tx) => {
    await lockShift(tx, registration.shiftId);
    const removed = await tx.activityShiftRegistration.deleteMany({
      where: { id: registration.id, studentId: account.id, activity: { status: 'REGISTRATION_OPEN' } },
    });
    if (removed.count) return 200;
    return await tx.activityShiftRegistration.findUnique({ where: { id: registration.id } }) ? 409 : 404;
  });
  if (status === 200) {
    await recordActivityLog({
      activityId: registration.activityId,
      studentId: account.id,
      action: 'CANCEL',
      actorType: 'STUDENT',
      shiftLabel: formatShiftLogLabel(registration.shift),
      fromGroup: registration.group?.name || null,
    });
  }
  res.status(status).json({
    success: status === 200,
    message: status === 200 ? 'Đã hủy ca tình nguyện' :
      status === 409 ? 'Hoạt động đã đóng đăng ký, không thể hủy ca' : 'Không tìm thấy ca đăng ký của bạn',
  });
});

const shiftRegisterInputSchema = z.object({
  shiftIds: z
    .array(z.string().trim().min(1).max(128))
    .min(1, 'Vui lòng chọn ít nhất 1 ca để đăng ký')
    .max(50, 'Chỉ được đăng ký tối đa 50 ca trong một lần'),
  groupId: z.string().trim().max(128).nullable().optional(),
  shiftGroups: z.record(z.string().min(1).max(128), z.string().trim().max(128).nullable().optional()).optional(),
});

router.post('/public/:id/shifts/register', async (req, res) => {
  const activityId = String(req.params.id);
  const account = await getSignedInStudent(req);
  if (!account) {
    res.status(401).json({ success: false, message: 'Vui lòng đăng nhập tài khoản sinh viên để đăng ký ca' });
    return;
  }

  const parsedInput = shiftRegisterInputSchema.safeParse(req.body);
  if (!parsedInput.success) {
    res.status(400).json({
      success: false,
      message: parsedInput.error.errors[0]?.message || 'Danh sách ca đăng ký không hợp lệ',
    });
    return;
  }
  const { shiftIds, groupId, shiftGroups } = parsedInput.data;

  const activity = await prisma.activity.findUnique({ where: { id: activityId }, select: { status: true } });
  if (activity?.status !== 'REGISTRATION_OPEN') {
    res.status(409).json({ success: false, message: 'Hoạt động hiện đã đóng đăng ký ca' });
    return;
  }

  const studentInfo = await prisma.student.findUniqueOrThrow({
    where: { id: account.id },
    select: { studentNo: true, fullName: true, department: true, cohort: true },
  });

  const registeredShifts: string[] = [];
  const skippedShifts: string[] = [];
  const resolvedStudentId = account.id;
  let closedDuringTx = false;

  for (const shiftId of new Set<string>(shiftIds)) {
    await prisma.$transaction(async (tx) => {
      await lockShift(tx, shiftId);
      const currentActivity = await tx.activity.findUnique({
        where: { id: activityId },
        select: { status: true },
      });
      if (currentActivity?.status !== 'REGISTRATION_OPEN') {
        closedDuringTx = true;
        return;
      }

      const shift = await tx.activityShift.findFirst({
        where: { id: shiftId, activityId },
        include: { groups: true, _count: { select: { registrations: true } } },
      });
      if (!shift) return;
      const label = `${shift.dayOfWeek} (${shift.sessionLabel})`;
      const existing = await tx.activityShiftRegistration.findUnique({
        where: { shiftId_studentId: { shiftId, studentId: resolvedStudentId } },
      });
      if (existing) {
        skippedShifts.push(`${label} - Đã đăng ký trước đó`);
        return;
      }
      if (shift.capacity && shift._count.registrations >= shift.capacity) {
        skippedShifts.push(`${label} - Đã đủ chỉ tiêu ca`);
        return;
      }
      const rawChosen = shiftGroups?.[shiftId] || groupId || '';
      const chosenGroupId = rawChosen.trim() || undefined;
      const chosenGroup = chosenGroupId ? shift.groups.find((group) => group.id === chosenGroupId) : undefined;
      if (!chosenGroup && (chosenGroupId || shift.groups.length)) {
        skippedShifts.push(`${label} - Vui lòng chọn nhóm thuộc ca này`);
        return;
      }
      if (chosenGroup?.maxPerShift != null) {
        const count = await tx.activityShiftRegistration.count({ where: { shiftId, groupId: chosenGroup.id } });
        if (count >= chosenGroup.maxPerShift) {
          skippedShifts.push(`${label} - Nhóm "${chosenGroup.name}" đã đủ ${chosenGroup.maxPerShift} SV`);
          return;
        }
      }
      // Race-safe idempotent parent registration (ON CONFLICT DO NOTHING)
      await tx.activityRegistration.createMany({
        data: [{ activityId, studentId: resolvedStudentId, status: 'REGISTERED' }],
        skipDuplicates: true,
      });
      await tx.activityShiftRegistration.create({
        data: { shiftId, activityId, studentId: resolvedStudentId, groupId: chosenGroup?.id ?? null },
      });
      await tx.activityLog.create({
        data: {
          activityId,
          studentId: resolvedStudentId,
          action: 'REGISTER',
          actorType: 'STUDENT',
          shiftLabel: formatShiftLogLabel(shift),
          toGroup: chosenGroup?.name || null,
        },
      });
      registeredShifts.push(`${shift.dayOfWeek} - ${shift.sessionLabel}${chosenGroup ? ` (${chosenGroup.name})` : ''}`);
    });
  }

  if (registeredShifts.length === 0) {
    res.status(409).json({
      success: false,
      message: closedDuringTx
        ? 'Hoạt động hiện đã đóng đăng ký ca'
        : 'Các ca bạn chọn đã được đăng ký trước đó hoặc đã đủ chỉ tiêu.',
      student: studentInfo,
      registeredShifts,
      skippedShifts,
    });
    return;
  }

  res.status(201).json({
    success: true,
    message: `Đăng ký thành công ${registeredShifts.length} ca tình nguyện!`,
    student: studentInfo,
    registeredShifts,
    skippedShifts,
  });
});

export default router;
