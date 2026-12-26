import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requirePermission, requireSuperAdmin, requirePortalAccount } from '../../middleware/auth.middleware';
import { SettingsService, VOLUNTEER_LOOKUP_SETTING } from '../../services/settings.service';
import { recordAuditLog } from '../../services/audit.service';
import { parseLimit } from '../../utils/pagination';

const router = Router();
const settingsBodySchema = z.record(z.string().min(1).max(128), z.string().max(4000));

router.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      service: 'HCMUE Management System',
      timestamp: new Date().toISOString(),
      timezone: process.env.TZ || 'Asia/Ho_Chi_Minh',
    });
  } catch {
    res.status(503).json({ status: 'error', message: 'Database unavailable' });
  }
});

router.get('/dashboard/stats', requireAdmin, requireSuperAdmin, async (req, res) => {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const fiveMinsAgo = new Date(Date.now() - 5 * 60 * 1000);

  const [
    totalStudents,
    studentsWithRfid,
    totalStaff,
    staffWithRfid,
    rfidRegisteredToday,
    rfidReplacedToday,
    totalScans,
    nfcScans,
    qrScans,
    activeSessions,
    totalSessions,
    totalActivities,
    openRegActivities,
    inProgressActivities,
    pendingApprovals,
    totalConferences,
    openConferences,
    onlineDevices,
    recentRfidUpdates,
    recentSessions,
    rfidByDepartmentRaw,
    rfidByCohortRaw,
  ] = await Promise.all([
    prisma.student.count({ where: { personType: 'SINH_VIEN' } }),
    prisma.student.count({ where: { personType: 'SINH_VIEN', rfid: { not: null } } }),
    prisma.student.count({ where: { personType: { in: ['CAN_BO', 'GIANG_VIEN_CBNV'] } } }),
    prisma.student.count({ where: { personType: { in: ['CAN_BO', 'GIANG_VIEN_CBNV'] }, rfid: { not: null } } }),
    prisma.rfidUpdateLog.count({ where: { updateType: 'AUTO_REGISTER', createdAt: { gte: startOfToday } } }),
    prisma.rfidUpdateLog.count({ where: { updateType: 'AUTO_REPLACE', createdAt: { gte: startOfToday } } }),
    prisma.scanLog.count(),
    prisma.scanLog.count({ where: { scanType: 'NFC' } }),
    prisma.scanLog.count({ where: { scanType: 'QR' } }),
    prisma.attendanceSession.count({ where: { status: 'OPEN' } }),
    prisma.attendanceSession.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.activity.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.activity.count({ where: { status: 'REGISTRATION_OPEN' } }),
    prisma.activity.count({ where: { status: 'IN_PROGRESS' } }),
    prisma.activityApproval.count({ where: { status: 'PENDING' } }),
    prisma.conference.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.conference.count({ where: { status: 'OPEN' } }),
    prisma.device.count({ where: { isActive: true, lastSeen: { gte: fiveMinsAgo } } }),
    prisma.rfidUpdateLog.findMany({
      take: 8,
      orderBy: { createdAt: 'desc' },
      include: { student: { select: { fullName: true, department: true } } },
    }),
    prisma.attendanceSession.findMany({
      take: 6,
      where: { status: { not: 'ARCHIVED' } },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { attendanceRecords: true } } },
    }),
    prisma.$queryRaw<Array<{ department: string | null; total: bigint; with_rfid: bigint }>>`
      SELECT department, COUNT(*) AS total, COUNT(rfid) AS with_rfid
      FROM students
      WHERE person_type = 'SINH_VIEN' AND department IS NOT NULL
      GROUP BY department
      ORDER BY total DESC
      LIMIT 10
    `,
    prisma.$queryRaw<Array<{ cohort: string | null; total: bigint; with_rfid: bigint }>>`
      SELECT cohort, COUNT(*) AS total, COUNT(rfid) AS with_rfid
      FROM students
      WHERE person_type = 'SINH_VIEN' AND cohort IS NOT NULL
      GROUP BY cohort
      ORDER BY cohort DESC
      LIMIT 8
    `,
  ]);

  res.json({
    success: true,
    stats: {
      totalStudents,
      studentsWithRfid,
      studentsWithoutRfid: totalStudents - studentsWithRfid,
      totalStaff,
      staffWithRfid,
      rfidRegisteredToday,
      rfidReplacedToday,
      totalScans,
      nfcScans,
      qrScans,
      activeSessions,
      totalSessions,
      totalActivities,
      openRegActivities,
      inProgressActivities,
      pendingApprovals,
      totalConferences,
      openConferences,
      onlineDevices,
    },
    charts: {
      rfidByDepartment: rfidByDepartmentRaw.map((r) => ({
        department: r.department || 'Khác',
        total: Number(r.total),
        withRfid: Number(r.with_rfid),
      })),
      rfidByCohort: rfidByCohortRaw.map((r) => ({
        cohort: `K${r.cohort}`,
        total: Number(r.total),
        withRfid: Number(r.with_rfid),
      })),
    },
    recentRfidUpdates,
    recentSessions,
  });
});

router.get('/audit-logs', requireAdmin, requireSuperAdmin, async (req, res) => {
  const limit = parseLimit(req.query.limit, 50, 200);
  const logs = await prisma.auditLog.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    include: { admin: { select: { username: true, fullName: true } } },
  });
  res.json({ success: true, data: logs });
});

router.get('/scan-logs', requireAdmin, requireSuperAdmin, async (req, res) => {
  const limit = parseLimit(req.query.limit, 50, 200);
  const logs = await prisma.scanLog.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    include: {
      student: { select: { studentNo: true, fullName: true } },
      device: { select: { name: true } },
    },
  });
  res.json({ success: true, data: logs });
});

router.get('/settings/volunteer-lookup', requirePortalAccount, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ enabled: await SettingsService.getBool(VOLUNTEER_LOOKUP_SETTING, true) });
});

router.get('/settings', requireAdmin, requireSuperAdmin, async (_req, res) => {
  const settings = await SettingsService.getAll();
  res.json({ success: true, data: settings });
});

router.put('/settings', requireAdmin, requireSuperAdmin, async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    res.status(400).json({ success: false, message: 'Dữ liệu cài đặt phải là đối tượng khóa-giá trị dạng chuỗi' });
    return;
  }
  const parsed = settingsBodySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu cài đặt không hợp lệ (mọi giá trị phải là chuỗi)' });
    return;
  }
  const entries = parsed.data;
  if (entries[VOLUNTEER_LOOKUP_SETTING] !== undefined && !['true', 'false'].includes(entries[VOLUNTEER_LOOKUP_SETTING])) {
    res.status(400).json({ success: false, message: 'Trạng thái tra cứu không hợp lệ' });
    return;
  }
  await SettingsService.setMany(entries);
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'SETTINGS_UPDATE',
    targetType: 'SYSTEM_SETTINGS',
    newValue: entries,
  });
  res.json({ success: true, message: 'Đã lưu cài đặt hệ thống' });
});

router.post('/approvals/:id/revoke', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const reason = String(req.body?.reason || 'Admin thu hồi kết quả');
  const approval = await prisma.activityApproval.findUnique({ where: { id: String(req.params.id) } });
  if (!approval) {
    res.status(404).json({ success: false, message: 'Không tìm thấy bản ghi xét duyệt' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.activityApproval.update({
      where: { id: approval.id },
      data: { status: 'REVOKED', reason },
    });
    await tx.volunteerRecord.updateMany({
      where: { approvalId: approval.id },
      data: { status: 'REVOKED' },
    });
    await tx.activityRegistration.updateMany({
      where: { activityId: approval.activityId, studentId: approval.studentId, status: 'APPROVED' },
      data: { status: 'REGISTERED' },
    });
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'APPROVAL_REVOKE',
    targetType: 'ACTIVITY_APPROVAL',
    targetId: approval.id,
    newValue: { reason },
  });

  res.json({ success: true, message: 'Đã thu hồi kết quả xét duyệt và điều chỉnh ngày tình nguyện' });
});

export default router;
