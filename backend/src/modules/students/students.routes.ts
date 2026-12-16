import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { Prisma, RfidUpdateType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { getSignedInStudent, requireAdmin, requirePermission, SESSION_COOKIE_NAME, verifyAdminToken } from '../../middleware/auth.middleware';
import {
  isValidRfidUid,
  normalizeRfidUid,
  normalizeStudentNo,
  normalizeVietnamese,
  parseDobToVN,
} from '../../utils/normalize';
import { parsePagination } from '../../utils/pagination';
import { recordAuditLog } from '../../services/audit.service';

const router = Router();

const PHOTO_DIR = process.env.STUDENT_PHOTO_DIR || '/opt/hcmue-management/student-photos';

router.get('/photo/:studentNo', async (req, res) => {
  const normalized = normalizeStudentNo(String(req.params.studentNo));
  const adminToken = req.cookies?.[SESSION_COOKIE_NAME];
  const claims = adminToken ? verifyAdminToken(adminToken) : null;
  const admin = claims?.role === 'ADMIN'
    ? await prisma.admin.findUnique({ where: { id: claims.sub }, select: { role: true, isActive: true, permissions: true } })
    : null;
  const permissions = (admin?.permissions || {}) as Record<string, boolean>;
  const adminRoleUpper = (admin?.role || '').toUpperCase();
  const staffCanView = Boolean(
    admin?.isActive &&
      adminRoleUpper !== 'SINH_VIEN' &&
      (['ADMIN', 'QUAN_TRI', 'SUPER_ADMIN'].includes(adminRoleUpper) ||
        permissions.canManageAttendance ||
        permissions.canManageVolunteer)
  );
  const authorized = staffCanView || (await getSignedInStudent(req))?.studentNoNormalized === normalized;
  if (!authorized) {
    res.status(401).json({ success: false, message: 'Không có quyền xem ảnh thẻ' });
    return;
  }

  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalized },
    select: { cardNumber: true, studentNoNormalized: true },
  });
  if (!student) {
    res.status(404).end();
    return;
  }
  const candidates: string[] = [];
  if (student.cardNumber) {
    const cleanCard = student.cardNumber.replace(/[^0-9]/g, '');
    if (cleanCard) candidates.push(cleanCard);
  }
  if (/^[A-Z0-9_-]+$/.test(student.studentNoNormalized)) candidates.push(student.studentNoNormalized);
  for (const base of candidates) {
    for (const ext of ['.png', '.jpg', '.jpeg']) {
      const fp = path.join(PHOTO_DIR, `${base}${ext}`);
      if (fs.existsSync(fp)) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.sendFile(fp);
        return;
      }
    }
  }
  res.status(404).end();
});

router.get('/', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { page: 1, limit: 20, maxLimit: 100 });
  const search = String(req.query.search || '').trim();
  const department = String(req.query.department || '').trim();
  const cohort = String(req.query.cohort || '').trim();
  const gender = String(req.query.gender || '').trim();
  const ethnicity = String(req.query.ethnicity || '').trim();
  const hasRfid = String(req.query.hasRfid || '').trim();
  const sortBy = String(req.query.sortBy || 'stt');
  const sortOrder = String(req.query.sortOrder || 'asc') === 'desc' ? 'desc' : 'asc';

  const where: Prisma.StudentWhereInput = {};
  if (search) {
    const normName = normalizeVietnamese(search);
    const normMssv = normalizeStudentNo(search);
    const normRfid = normalizeRfidUid(search);
    where.OR = [
      { studentNo: { contains: search, mode: 'insensitive' } },
      ...(normMssv ? [{ studentNoNormalized: { contains: normMssv } }] : []),
      ...(normName ? [{ fullNameNormalized: { contains: normName } }] : []),
      { cccd: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
      ...(normRfid ? [{ rfid: { contains: normRfid } }] : []),
    ];
  }
  if (department) where.department = department;
  if (cohort) where.cohort = cohort;
  if (gender) where.gender = gender;
  if (ethnicity) where.ethnicity = ethnicity;
  if (hasRfid === 'true') where.rfid = { not: null };
  if (hasRfid === 'false') where.rfid = null;
  where.personType = 'SINH_VIEN';

  const allowedSort: Record<string, Prisma.StudentOrderByWithRelationInput> = {
    stt: { stt: sortOrder },
    studentNo: { studentNo: sortOrder },
    fullName: { fullName: sortOrder },
    department: { department: sortOrder },
    cohort: { cohort: sortOrder },
    rfidUpdatedAt: { rfidUpdatedAt: sortOrder },
  };

  const [total, students] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      skip,
      take: limit,
      orderBy: allowedSort[sortBy] || { stt: 'asc' },
      include: {
        volunteerRecords: {
          where: { status: 'APPROVED' },
          select: { volunteerDays: true },
        },
      },
    }),
  ]);

  const data = students.map((s) => {
    const totalVolunteerDays = s.volunteerRecords.reduce((acc, r) => acc + Number(r.volunteerDays), 0);
    return {
      id: s.id,
      stt: s.stt,
      studentNo: s.studentNo,
      fullName: s.fullName,
      department: s.department,
      cohort: s.cohort,
      dob: s.dob,
      gender: s.gender,
      ethnicity: s.ethnicity,
      cccd: s.cccd,
      phone: s.phone,
      rfid: s.rfid,
      qrBarcode: s.qrBarcode,
      cardNumber: s.cardNumber,
      cardIssuedDate: s.cardIssuedDate,
      rfidUpdatedAt: s.rfidUpdatedAt,
      totalVolunteerDays: Number(totalVolunteerDays.toFixed(2)),
    };
  });

  res.json({
    success: true,
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

const createStudentSchema = z.object({
  studentNo: z.string().min(2, 'Vui lòng nhập MSSV').max(40),
  fullName: z.string().min(1, 'Vui lòng nhập họ và tên').max(150),
  department: z.string().nullable().optional(),
  position: z.string().nullable().optional(),
  cohort: z.string().nullable().optional(),
  dob: z.string().nullable().optional(),
  gender: z.string().nullable().optional(),
  ethnicity: z.string().nullable().optional(),
  cccd: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  rfid: z.string().nullable().optional(),
});

router.post('/', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
  const parsed = createStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }

  const d = parsed.data;
  const studentNo = d.studentNo.trim();
  const normMssv = normalizeStudentNo(studentNo);

  const existing = await prisma.student.findUnique({ where: { studentNoNormalized: normMssv } });
  if (existing) {
    res.status(409).json({ success: false, message: `Mã "${studentNo}" đã tồn tại trong hệ thống` });
    return;
  }

  let rfid: string | null = null;
  if (d.rfid && d.rfid.trim() !== '') {
    rfid = normalizeRfidUid(d.rfid);
    if (!isValidRfidUid(rfid)) {
      res.status(400).json({ success: false, message: 'UID RFID không hợp lệ' });
      return;
    }
    const rfidConflict = await prisma.student.findUnique({ where: { rfid } });
    if (rfidConflict) {
      res.status(409).json({ success: false, message: `RFID ${rfid} đã thuộc về ${rfidConflict.studentNo}` });
      return;
    }
  }

  const dobParsed = parseDobToVN(d.dob);
  if (!dobParsed.ok) {
    res.status(400).json({ success: false, message: 'Ngày sinh không hợp lệ (định dạng chuẩn dd/MM/yyyy)' });
    return;
  }

  const created = await prisma.student.create({
    data: {
      studentNo,
      studentNoNormalized: normMssv,
      fullName: d.fullName.trim(),
      fullNameNormalized: normalizeVietnamese(d.fullName),
      department: d.department?.trim() || null,
      cohort: d.cohort?.trim() || null,
      dob: dobParsed.value,
      gender: d.gender?.trim() || null,
      ethnicity: d.ethnicity?.trim() || null,
      cccd: d.cccd?.trim() || null,
      phone: d.phone?.trim() || null,
      rfid,
      ...(rfid ? { rfidUpdatedAt: new Date() } : {}),
    },
  });

  if (rfid) {
    await prisma.nfcCard.create({
      data: { uid: rfid, studentId: created.id, status: 'ACTIVE' },
    });
  }

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'STUDENT_CREATE',
    targetType: 'STUDENT',
    targetId: created.id,
    newValue: { studentNo: created.studentNo, fullName: created.fullName, department: created.department, cohort: created.cohort },
  });

  const { passwordHash: _passwordHash, ...safeCreated } = created;
  res.status(201).json({ success: true, message: 'Đã thêm hồ sơ mới thành công', data: safeCreated });
});

router.get('/filters', requireAdmin, requirePermission('canManageVolunteer', 'canManageAttendance'), async (req, res) => {
  const baseWhere = { personType: 'SINH_VIEN' as const };
  const [departments, cohorts, genders, ethnicities] = await Promise.all([
    prisma.student.findMany({
      where: { ...baseWhere, department: { not: null } },
      distinct: ['department'],
      select: { department: true },
      orderBy: { department: 'asc' },
    }),
    prisma.student.findMany({
      where: { ...baseWhere, cohort: { not: null } },
      distinct: ['cohort'],
      select: { cohort: true },
      orderBy: { cohort: 'asc' },
    }),
    prisma.student.findMany({
      where: { ...baseWhere, gender: { not: null } },
      distinct: ['gender'],
      select: { gender: true },
      orderBy: { gender: 'asc' },
    }),
    prisma.student.findMany({
      where: { ...baseWhere, ethnicity: { not: null } },
      distinct: ['ethnicity'],
      select: { ethnicity: true },
      orderBy: { ethnicity: 'asc' },
    }),
  ]);
  res.json({
    success: true,
    departments: departments.map((d) => d.department).filter(Boolean),
    cohorts: cohorts.map((c) => c.cohort).filter(Boolean),
    genders: genders.map((g) => g.gender).filter(Boolean),
    ethnicities: ethnicities.map((e) => e.ethnicity).filter(Boolean),
  });
});

router.get('/:studentNo', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
  const normalized = normalizeStudentNo(String(req.params.studentNo));
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalized },
    include: {
      nfcCards: { orderBy: { registeredAt: 'desc' } },
      _count: {
        select: {
          attendanceRecords: true,
          registrations: true,
          volunteerRecords: true,
        },
      },
    },
  });

  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }

  const [volunteerSum, pendingApprovals] = await Promise.all([
    prisma.volunteerRecord.aggregate({
      where: { studentId: student.id, status: 'APPROVED' },
      _sum: { volunteerDays: true },
    }),
    prisma.activityApproval.count({
      where: { studentId: student.id, status: 'PENDING' },
    }),
  ]);

  const { passwordHash: _passwordHash, ...safeStudent } = student;
  res.json({
    success: true,
    data: {
      ...safeStudent,
      totalVolunteerDays: Number(volunteerSum._sum.volunteerDays || 0),
      pendingApprovals,
    },
  });
});

const updateStudentSchema = z.object({
  fullName: z.string().min(1).optional(),
  department: z.string().nullable().optional(),
  position: z.string().nullable().optional(),
  cohort: z.string().nullable().optional(),
  dob: z.string().nullable().optional(),
  gender: z.string().nullable().optional(),
  ethnicity: z.string().nullable().optional(),
  cccd: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  qrBarcode: z.string().nullable().optional(),
});

router.patch('/:studentNo', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
  const parsed = updateStudentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu không hợp lệ' });
    return;
  }

  let normalizedDob: string | null | undefined = undefined;
  if (parsed.data.dob !== undefined) {
    const dobParsed = parseDobToVN(parsed.data.dob);
    if (!dobParsed.ok) {
      res.status(400).json({ success: false, message: 'Ngày sinh không hợp lệ (định dạng chuẩn dd/MM/yyyy)' });
      return;
    }
    normalizedDob = dobParsed.value;
  }

  const normalized = normalizeStudentNo(String(req.params.studentNo));
  const student = await prisma.student.findUnique({ where: { studentNoNormalized: normalized } });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }

  const updated = await prisma.student.update({
    where: { id: student.id },
    data: {
      ...(parsed.data.fullName
        ? { fullName: parsed.data.fullName.trim(), fullNameNormalized: normalizeVietnamese(parsed.data.fullName) }
        : {}),
      ...(parsed.data.department !== undefined ? { department: parsed.data.department?.trim() || null } : {}),
      ...(parsed.data.position !== undefined ? { position: parsed.data.position?.trim() || null } : {}),
      ...(parsed.data.cohort !== undefined ? { cohort: parsed.data.cohort } : {}),
      ...(normalizedDob !== undefined ? { dob: normalizedDob } : {}),
      ...(parsed.data.gender !== undefined ? { gender: parsed.data.gender?.trim() || null } : {}),
      ...(parsed.data.ethnicity !== undefined ? { ethnicity: parsed.data.ethnicity?.trim() || null } : {}),
      ...(parsed.data.cccd !== undefined ? { cccd: parsed.data.cccd?.trim() || null } : {}),
      ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone?.trim() || null } : {}),
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'STUDENT_UPDATE',
    targetType: 'STUDENT',
    targetId: student.id,
    oldValue: { fullName: student.fullName, department: student.department, cohort: student.cohort },
    newValue: parsed.data,
  });

  const { passwordHash: _passwordHash, ...safeUpdated } = updated;
  res.json({ success: true, data: safeUpdated });
});

router.patch('/:studentNo/rfid', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
  const rawUid = String(req.body?.rfid || '');
  const reason = String(req.body?.reason || 'Admin cập nhật thủ công');
  const uid = normalizeRfidUid(rawUid);

  if (!isValidRfidUid(uid)) {
    res.status(400).json({ success: false, message: 'UID RFID không hợp lệ (cần chuỗi hex)' });
    return;
  }

  const normalized = normalizeStudentNo(String(req.params.studentNo));
  const student = await prisma.student.findUnique({ where: { studentNoNormalized: normalized } });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }

  const conflict = await prisma.student.findFirst({
    where: { rfid: uid, id: { not: student.id } },
  });
  if (conflict) {
    res.status(409).json({
      success: false,
      message: `RFID ${uid} đang được gán cho sinh viên ${conflict.studentNo} (${conflict.fullName})`,
    });
    return;
  }

  const oldRfid = student.rfid;
  await prisma.$transaction(async (tx) => {
    if (oldRfid) {
      await tx.nfcCard.updateMany({
        where: { studentId: student.id, status: 'ACTIVE' },
        data: { status: 'REPLACED', revokedAt: new Date(), replacedBy: uid },
      });
    }
    await tx.nfcCard.create({
      data: { uid, studentId: student.id, status: 'ACTIVE' },
    });
    await tx.student.update({
      where: { id: student.id },
      data: { rfid: uid, rfidUpdatedAt: new Date() },
    });
    await tx.rfidUpdateLog.create({
      data: {
        studentId: student.id,
        studentNo: student.studentNo,
        oldRfid,
        newRfid: uid,
        updateType: oldRfid ? RfidUpdateType.ADMIN_REPLACE : RfidUpdateType.ADMIN_UPDATE,
        source: 'ADMIN_PANEL',
        updatedBy: req.admin!.id,
        reason,
        status: 'SUCCESS',
      },
    });
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_RFID_UPDATE',
    targetType: 'STUDENT',
    targetId: student.id,
    oldValue: { rfid: oldRfid },
    newValue: { rfid: uid, reason },
  });

  res.json({ success: true, message: 'Cập nhật RFID thành công', rfid: uid });
});

router.delete('/:studentNo/rfid', requireAdmin, requirePermission('canManageAttendance'), async (req, res) => {
  const reason = String(req.body?.reason || 'Admin gỡ liên kết RFID');
  const normalized = normalizeStudentNo(String(req.params.studentNo));
  const student = await prisma.student.findUnique({ where: { studentNoNormalized: normalized } });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }

  const oldRfid = student.rfid;
  if (!oldRfid) {
    res.status(400).json({ success: false, message: 'Sinh viên chưa có RFID' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    await tx.nfcCard.updateMany({
      where: { studentId: student.id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date() },
    });
    await tx.student.update({
      where: { id: student.id },
      data: { rfid: null, rfidUpdatedAt: new Date() },
    });
    await tx.rfidUpdateLog.create({
      data: {
        studentId: student.id,
        studentNo: student.studentNo,
        oldRfid,
        newRfid: null,
        updateType: RfidUpdateType.ADMIN_REMOVE,
        source: 'ADMIN_PANEL',
        updatedBy: req.admin!.id,
        reason,
        status: 'SUCCESS',
      },
    });
  });

  res.json({ success: true, message: 'Đã gỡ liên kết RFID' });
});

router.get('/:studentNo/volunteer', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalizeStudentNo(String(req.params.studentNo)) },
  });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }
  const records = await prisma.volunteerRecord.findMany({
    where: { studentId: student.id },
    orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
  });
  res.json({ success: true, data: records });
});

router.get('/:studentNo/attendance', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalizeStudentNo(String(req.params.studentNo)) },
  });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }
  const records = await prisma.attendanceRecord.findMany({
    where: { studentId: student.id },
    include: {
      session: { select: { id: true, name: true, location: true } },
      round: { select: { roundNumber: true, roundName: true } },
    },
    orderBy: { attendanceTime: 'desc' },
  });
  res.json({ success: true, data: records });
});

router.get('/:studentNo/rfid-history', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
  const student = await prisma.student.findUnique({
    where: { studentNoNormalized: normalizeStudentNo(String(req.params.studentNo)) },
  });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }
  const logs = await prisma.rfidUpdateLog.findMany({
    where: { studentId: student.id },
    include: {
      device: { select: { id: true, name: true } },
      admin: { select: { id: true, username: true, fullName: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: logs });
});

export default router;
