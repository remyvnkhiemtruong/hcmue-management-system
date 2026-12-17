import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requirePermission, requireAccount, requirePortalAccount, getSignedInStudent } from '../../middleware/auth.middleware';
import { SettingsService, VOLUNTEER_LOOKUP_SETTING } from '../../services/settings.service';
import { ExportService } from '../export/export.service';
import { normalizeRfidUid, normalizeStudentNo, normalizeVietnamese } from '../../utils/normalize';
import { parseQrContent } from '../../services/qr.service';
import { recordAuditLog } from '../../services/audit.service';
import { parsePagination } from '../../utils/pagination';

const router = Router();

/**
 * Student Volunteer Lookup (requires either NFC UID, QR, or MSSV + matching Full Name)
 * Never allows arbitrary lookup of other students by MSSV alone.
 */
router.post('/lookup', requirePortalAccount, async (req, res) => {
  if (!await SettingsService.getBool(VOLUNTEER_LOOKUP_SETTING, true)) {
    res.status(403).json({ success: false, message: 'Tra cứu ngày tình nguyện đang tắt' });
    return;
  }
  const account = await getSignedInStudent(req);
  if (!account && req.admin && !['ADMIN', 'SUPER_ADMIN', 'QUAN_TRI'].includes(req.admin.role.toUpperCase())
      && req.admin.permissions?.canManageVolunteer !== true) {
    res.status(403).json({ success: false, message: 'Không có quyền tra cứu ngày tình nguyện' });
    return;
  }
  const { studentNo, fullName, uid, qr, fromDate, toDate } = req.body || {};

  let student = null;

  if (account) {
    student = await prisma.student.findUnique({ where: { id: account.id } });
  } else if (uid && typeof uid === 'string' && uid.trim()) {
    const normUid = normalizeRfidUid(uid);
    student = await prisma.student.findUnique({ where: { rfid: normUid } });
  } else if (qr && typeof qr === 'string' && qr.trim()) {
    const parsed = await parseQrContent(qr);
    if (parsed.studentNo) {
      student = await prisma.student.findUnique({
        where: { studentNoNormalized: normalizeStudentNo(parsed.studentNo) },
      });
    }
  } else if (studentNo && fullName) {
    const normMssv = normalizeStudentNo(String(studentNo));
    const normName = normalizeVietnamese(String(fullName));
    if (normName.length < 2) {
      res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ Họ và tên để xác minh' });
      return;
    }
    const candidate = await prisma.student.findUnique({ where: { studentNoNormalized: normMssv } });
    if (candidate && candidate.fullNameNormalized === normName) {
      student = candidate;
    }
  } else {
    res.status(400).json({
      success: false,
      message: 'Vui lòng nhập MSSV kèm Họ và tên chính xác, hoặc quét thẻ NFC / mã QR của bạn',
    });
    return;
  }

  if (!student) {
    res.status(404).json({
      success: false,
      message: 'Không tìm thấy sinh viên hoặc Họ và tên không khớp với MSSV',
    });
    return;
  }

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (fromDate) {
    const d = new Date(String(fromDate));
    if (!Number.isNaN(d.getTime())) dateFilter.gte = d;
  }
  if (toDate) {
    const d = new Date(String(toDate));
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      dateFilter.lte = d;
    }
  }

  const records = await prisma.volunteerRecord.findMany({
    where: {
      studentId: student.id,
      status: 'APPROVED',
      ...(Object.keys(dateFilter).length > 0 ? { activityDate: dateFilter } : {}),
    },
    orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      activityName: true,
      activityDate: true,
      volunteerDays: true,
      source: true,
    },
  });

  const totalVolunteerDays = Number(
    records.reduce((sum, r) => sum + Number(r.volunteerDays), 0).toFixed(2)
  );

  res.json({
    success: true,
    student: {
      studentNo: student.studentNo,
      fullName: student.fullName,
      department: student.department,
      cohort: student.cohort,
    },
    totalVolunteerDays,
    totalActivities: records.length,
    records: records.map((r) => ({ ...r, volunteerDays: Number(r.volunteerDays) })),
  });
});

router.get('/records', requireAccount, requirePermission('canManageVolunteer'), async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { page: 1, limit: 25, maxLimit: 100 });
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || 'APPROVED').trim();

  const where = {
    ...(status && status !== 'ALL' ? { status } : {}),
    ...(search
      ? {
          OR: [
            { activityName: { contains: search, mode: 'insensitive' as const } },
            { student: { studentNo: { contains: search, mode: 'insensitive' as const } } },
            { student: { fullName: { contains: search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  };

  const [total, data] = await Promise.all([
    prisma.volunteerRecord.count({ where }),
    prisma.volunteerRecord.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
      include: {
        student: { select: { studentNo: true, fullName: true, department: true, cohort: true } },
      },
    }),
  ]);

  res.json({
    success: true,
    data: data.map((r) => ({ ...r, volunteerDays: Number(r.volunteerDays) })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

router.get('/statistics', requireAccount, requirePermission('canManageVolunteer'), async (_req, res) => {
  const [totalDaysAgg, totalRecords, byDepartmentRaw] = await Promise.all([
    prisma.volunteerRecord.aggregate({
      where: { status: 'APPROVED' },
      _sum: { volunteerDays: true },
    }),
    prisma.volunteerRecord.count({ where: { status: 'APPROVED' } }),
    prisma.$queryRaw<Array<{ department: string | null; total_days: number; student_count: bigint }>>`
      SELECT s.department, COALESCE(SUM(v.volunteer_days), 0)::float AS total_days, COUNT(DISTINCT v.student_id) AS student_count
      FROM volunteer_records v
      JOIN students s ON s.id = v.student_id
      WHERE v.status = 'APPROVED'
      GROUP BY s.department
      ORDER BY total_days DESC
      LIMIT 15
    `,
  ]);

  res.json({
    success: true,
    totalVolunteerDays: Number(totalDaysAgg._sum.volunteerDays || 0),
    totalRecords,
    byDepartment: byDepartmentRaw.map((r) => ({
      department: r.department || 'Chưa phân đơn vị',
      totalDays: Number(Number(r.total_days).toFixed(2)),
      studentCount: Number(r.student_count),
    })),
  });
});

router.get('/export', requireAdmin, requirePermission('canManageVolunteer'), async (_req, res) => {
  const buffer = await ExportService.exportVolunteerRecords();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="ket-qua-tinh-nguyen-hcmue.xlsx"');
  res.send(buffer);
});

router.post('/records', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const { studentNo, activityName, activityDate, volunteerDays } = req.body || {};
  const daysNum = Number(volunteerDays);
  if (!studentNo || !activityName || !Number.isFinite(daysNum) || daysNum <= 0 || daysNum > 365) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ MSSV, Tên hoạt động và Số ngày hợp lệ (0 < ngày <= 365)' });
    return;
  }
  const parsedDate = activityDate ? new Date(activityDate) : new Date();
  if (Number.isNaN(parsedDate.getTime())) {
    res.status(400).json({ success: false, message: 'Ngày hoạt động không hợp lệ' });
    return;
  }
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalizeStudentNo(String(studentNo)) },
  });
  if (!student) {
    res.status(404).json({ success: false, message: `Không tìm thấy sinh viên có MSSV "${studentNo}"` });
    return;
  }
  const rec = await prisma.volunteerRecord.create({
    data: {
      studentId: student.id,
      activityName: String(activityName).trim(),
      activityDate: activityDate ? new Date(activityDate) : new Date(),
      volunteerDays: new Prisma.Decimal(Number(volunteerDays).toFixed(2)),
      source: 'ADMIN_MANUAL',
      status: 'APPROVED',
    },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'VOLUNTEER_RECORD_CREATE',
    targetType: 'VOLUNTEER_RECORD',
    targetId: rec.id,
    newValue: { studentNo: student.studentNo, activityName, volunteerDays },
  });
  res.status(201).json({ success: true, data: rec });
});

router.delete('/records/:id', requireAdmin, requirePermission('canManageVolunteer'), async (req, res) => {
  const id = String(req.params.id);
  const rec = await prisma.volunteerRecord.findUnique({ where: { id } });
  if (!rec) {
    res.status(404).json({ success: false, message: 'Không tìm thấy bản ghi kết quả tình nguyện' });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.volunteerRecord.delete({ where: { id } });
    if (rec.approvalId) {
      await tx.activityApproval.updateMany({
        where: { id: rec.approvalId },
        data: { status: 'REVOKED', reason: 'Bản ghi ngày tình nguyện đã bị quản trị viên xóa' },
      });
    }
    if (rec.activityId) {
      await tx.activityRegistration.updateMany({
        where: { activityId: rec.activityId, studentId: rec.studentId, status: 'APPROVED' },
        data: { status: 'REGISTERED' },
      });
    }
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'VOLUNTEER_RECORD_DELETE',
    targetType: 'VOLUNTEER_RECORD',
    targetId: id,
    oldValue: rec,
  });
  res.json({ success: true, message: 'Đã xóa bản ghi kết quả tình nguyện' });
});

export default router;
