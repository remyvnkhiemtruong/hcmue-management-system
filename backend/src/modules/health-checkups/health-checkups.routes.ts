import { Router } from 'express';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireAdminOrDevice } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';
import { normalizeStudentNo } from '../../utils/normalize';

const router = Router();

/**
 * Parse DD/MM/YYYY or YYYY-MM-DD into a UTC midnight Date suitable for PostgreSQL @db.Date
 */
function parseDateOnly(raw: unknown): Date | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return new Date(Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate()));
  }
  const s = String(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, mo - 1, d));
    }
    return null;
  }

  // DD/MM/YYYY
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    if (y >= 1990 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return new Date(Date.UTC(y, mo - 1, d));
    }
    return null;
  }
  return null;
}

function formatDateIso(d: Date | null | undefined): string | null {
  if (!d) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateVN(d: Date | null | undefined): string {
  if (!d) return '';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${day}/${m}/${y}`;
}

function getTodayVnDateOnly(): Date {
  const vnNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return new Date(Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate()));
}

function serializeHealthRow(r: any) {
  return {
    ...r,
    examDate: formatDateIso(r.examDate),
    examDateVN: formatDateVN(r.examDate),
  };
}

function canAccessHealthCheckup(admin: Express.Request['admin']): boolean {
  if (!admin) return false;
  if (!admin.isDelegatedStudent) return true; // Admin / Staff accounts
  return Boolean(admin.permissions?.canInputHealthCheckup);
}

function requireHealthAccess(req: any, res: any, next: any) {
  if (!canAccessHealthCheckup(req.admin)) {
    res.status(403).json({
      success: false,
      message: 'Chỉ quản trị viên hoặc sinh viên được phân công nhập liệu khám sức khỏe mới có quyền truy cập',
    });
    return;
  }
  next();
}

const COMMON_ICD10_CODES = [
  'H52.1', 'H52.2', 'H52.0', 'H52.7',
  'K02.1', 'K02.9', 'K08.3', 'K01.1', 'K05.1',
  'J32.8', 'J30.4', 'J35.0',
  'K29.5', 'K21.9',
  'L23.9', 'L70.0',
  'R00.0', 'I10', 'E79.0', 'Z98.8',
];

function normalizeText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function buildWhere(query: Record<string, any>): Prisma.HealthCheckupWhereInput {
  const search = String(query.search || '').trim();
  const status = String(query.status || 'ALL').toUpperCase();
  const className = String(query.className || '').trim();
  const examDate = String(query.examDate || '').trim();

  const where: Prisma.HealthCheckupWhereInput = {};
  if (status === 'EXAMINED') where.isExamined = true;
  else if (status === 'NOT_EXAMINED') where.isExamined = false;

  if (className) {
    where.className = { contains: className, mode: 'insensitive' };
  }
  if (examDate) {
    const parsedDate = parseDateOnly(examDate);
    if (parsedDate) {
      where.examDate = parsedDate;
    }
  }

  if (search) {
    const normName = normalizeText(search);
    const normCode = search.toUpperCase().replace(/[^A-Z0-9]/g, '');
    where.OR = [
      { studentNo: { contains: search, mode: 'insensitive' } },
      ...(normCode ? [{ studentNoNormalized: { contains: normCode, mode: 'insensitive' as const } }] : []),
      { fullName: { contains: search, mode: 'insensitive' } },
      ...(normName ? [{ fullNameNormalized: { contains: normName, mode: 'insensitive' as const } }] : []),
      { className: { contains: search, mode: 'insensitive' } },
      { cccd: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  return where;
}

router.get('/', requireAdmin, requireHealthAccess, async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
  const where = buildWhere(req.query);

  const [total, rows, totalAll, examinedCount] = await Promise.all([
    prisma.healthCheckup.count({ where }),
    prisma.healthCheckup.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
    }),
    prisma.healthCheckup.count(),
    prisma.healthCheckup.count({ where: { isExamined: true } }),
  ]);

  res.json({
    success: true,
    data: rows.map(serializeHealthRow),
    stats: {
      totalAll,
      examinedCount,
      notExaminedCount: totalAll - examinedCount,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

router.get('/filters', requireAdmin, requireHealthAccess, async (_req, res) => {
  const [dateGroups, classGroups] = await Promise.all([
    prisma.healthCheckup.groupBy({
      by: ['examDate'],
      where: { examDate: { not: null } },
      _count: { _all: true },
      orderBy: { examDate: 'desc' },
    }),
    prisma.healthCheckup.groupBy({
      by: ['className'],
      where: { className: { not: null } },
      _count: { _all: true },
      orderBy: { className: 'asc' },
    }),
  ]);

  res.json({
    success: true,
    examDates: dateGroups
      .filter((g) => g.examDate !== null)
      .map((g) => ({
        value: formatDateIso(g.examDate)!,
        label: formatDateVN(g.examDate),
        count: g._count._all,
      })),
    classes: classGroups
      .filter((g) => g.className && g.className.trim() !== '')
      .map((g) => ({ value: g.className!, count: g._count._all })),
  });
});

/**
 * Activate (create or reopen) today's Health Checkup Attendance Session (SINGLE_ROUND).
 * Used by HCMUE-KhamSucKhoe-Desktop.exe when the operator clicks "Kích hoạt".
 */
router.post('/session/activate', requireAdminOrDevice, async (req, res) => {
  if (req.admin && !canAccessHealthCheckup(req.admin)) {
    res.status(403).json({
      success: false,
      message: 'Chỉ quản trị viên hoặc sinh viên được phân công khám sức khỏe mới có quyền kích hoạt',
    });
    return;
  }

  const todayDate = getTodayVnDateOnly();
  const todayVN = formatDateVN(todayDate);
  const sessionName = `Khám sức khỏe sinh viên — Ngày ${todayVN}`;

  let session = await prisma.attendanceSession.findFirst({
    where: { name: sessionName },
    include: { rounds: { orderBy: { roundNumber: 'asc' } } },
  });

  if (session) {
    if (session.status !== 'OPEN') {
      session = await prisma.attendanceSession.update({
        where: { id: session.id },
        data: { status: 'OPEN', openedAt: new Date() },
        include: { rounds: { orderBy: { roundNumber: 'asc' } } },
      });
    }
    const firstRound = session.rounds[0];
    if (firstRound && firstRound.status !== 'OPEN') {
      await prisma.attendanceRound.update({
        where: { id: firstRound.id },
        data: { status: 'OPEN', startTime: new Date() },
      });
      firstRound.status = 'OPEN';
    }
  } else {
    session = await prisma.attendanceSession.create({
      data: {
        name: sessionName,
        description: `Buổi điểm danh khám sức khỏe tự động ngày ${todayVN}`,
        sessionType: 'SINGLE_ROUND',
        requireRegistration: false,
        status: 'OPEN',
        openedAt: new Date(),
        createdBy: req.admin && !req.admin.isDelegatedStudent ? req.admin.id : null,
        rounds: {
          create: [
            {
              roundNumber: 1,
              roundName: 'Điểm danh (1 lượt)',
              roundType: 'SINGLE',
              status: 'OPEN',
              startTime: new Date(),
            },
          ],
        },
      },
      include: { rounds: { orderBy: { roundNumber: 'asc' } } },
    });
  }

  res.json({
    success: true,
    session,
    round: session.rounds[0] || null,
    todayVN,
    todayIso: formatDateIso(todayDate),
  });
});

/**
 * Look up a student's Health Checkup STT + Full Name (and optionally mark examined today).
 * Used by HCMUE-KhamSucKhoe-Desktop.exe right after NFC/QR scan to type "{STT}-{FullName}" + Enter.
 */
router.post('/check-in-student', requireAdminOrDevice, async (req, res) => {
  if (req.admin && !canAccessHealthCheckup(req.admin)) {
    res.status(403).json({
      success: false,
      message: 'Không có quyền thực hiện thao tác khám sức khỏe',
    });
    return;
  }

  const rawStudentNo = String(req.body?.studentNo || '').trim();
  const markExamined = req.body?.markExamined !== false;
  if (!rawStudentNo) {
    res.status(400).json({ success: false, message: 'Thiếu mã số sinh viên' });
    return;
  }

  const norm = normalizeStudentNo(rawStudentNo);
  const todayDate = getTodayVnDateOnly();

  let record = await prisma.healthCheckup.findUnique({
    where: { studentNoNormalized: norm },
  });

  if (!record) {
    const student = await prisma.student.findUnique({
      where: { studentNoNormalized: norm },
      select: { studentNo: true, studentNoNormalized: true, fullName: true, fullNameNormalized: true, phone: true },
    });
    if (!student) {
      res.status(404).json({ success: false, message: 'Không tìm thấy sinh viên trong hệ thống' });
      return;
    }
    const maxAgg = await prisma.healthCheckup.aggregate({ _max: { stt: true } });
    const nextStt = (maxAgg._max.stt || 0) + 1;
    record = await prisma.healthCheckup.create({
      data: {
        stt: nextStt,
        isExamined: markExamined,
        studentNo: student.studentNo,
        studentNoNormalized: student.studentNoNormalized,
        examDate: markExamined ? todayDate : null,
        fullName: student.fullName,
        fullNameNormalized: student.fullNameNormalized,
        phone: student.phone || null,
      },
    });
  } else if (markExamined && (!record.isExamined || !record.examDate)) {
    record = await prisma.healthCheckup.update({
      where: { id: record.id },
      data: {
        isExamined: true,
        examDate: record.examDate || todayDate,
      },
    });
  }

  const sttStr = record.stt !== null && record.stt !== undefined ? String(record.stt) : '';
  const keyboardText = sttStr ? `${sttStr}-${record.fullName}` : record.fullName;

  res.json({
    success: true,
    data: {
      ...serializeHealthRow(record),
      keyboardText,
    },
  });
});

router.get('/icd-search', requireAdmin, requireHealthAccess, async (req, res) => {
  const q = String(req.query.q || '').trim();
  const limit = Math.min(50, Math.max(5, Number(req.query.limit || 20)));

  if (!q) {
    const common = await prisma.icd10Code.findMany({
      where: { code: { in: COMMON_ICD10_CODES } },
      select: { code: true, nameVn: true, chapterCode: true, chapterName: true, groupName: true, level: true },
    });
    const orderMap = new Map(COMMON_ICD10_CODES.map((c, idx) => [c, idx]));
    common.sort((a, b) => (orderMap.get(a.code) ?? 999) - (orderMap.get(b.code) ?? 999));
    res.json({ success: true, source: 'LOCAL_DB', data: common });
    return;
  }

  const normCode = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normName = normalizeText(q);

  // Query 100% locally from PostgreSQL icd10_codes (zero external calls!)
  const matches = await prisma.icd10Code.findMany({
    where: {
      OR: [
        ...(normCode ? [{ codeNormalized: { startsWith: normCode, mode: 'insensitive' as const } }] : []),
        { code: { contains: q, mode: 'insensitive' } },
        ...(normName ? [{ nameVnNormalized: { contains: normName, mode: 'insensitive' as const } }] : []),
        { nameVn: { contains: q, mode: 'insensitive' } },
      ],
    },
    take: limit * 2,
    orderBy: [{ code: 'asc' }],
    select: { code: true, codeNormalized: true, nameVn: true, nameVnNormalized: true, chapterCode: true, chapterName: true, groupName: true, level: true },
  });

  // Rank exact code match > code prefix > name starts with > name contains
  matches.sort((a, b) => {
    const score = (x: typeof a) => {
      if (normCode && x.codeNormalized === normCode) return 0;
      if (normCode && x.codeNormalized.startsWith(normCode)) return 1;
      if (normName && x.nameVnNormalized.startsWith(normName)) return 2;
      if (x.level === 'disease') return 3;
      return 4;
    };
    const d = score(a) - score(b);
    return d !== 0 ? d : a.code.localeCompare(b.code);
  });

  res.json({
    success: true,
    source: 'LOCAL_DB',
    data: matches.slice(0, limit).map(({ code, nameVn, chapterCode, chapterName, groupName, level }) => ({
      code,
      nameVn,
      chapterCode,
      chapterName,
      groupName,
      level,
    })),
  });
});

router.get('/export', requireAdmin, requireHealthAccess, async (req, res) => {
  const where = buildWhere(req.query);
  const rows = await prisma.healthCheckup.findMany({
    where,
    orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Khám sức khỏe');

  ws.columns = [
    { header: 'STT', key: 'stt', width: 8 },
    { header: 'Đã khám', key: 'isExamined', width: 10 },
    { header: 'Mã số SV', key: 'studentNo', width: 16 },
    { header: 'Lớp', key: 'className', width: 18 },
    { header: 'Ngày khám', key: 'examDate', width: 13 },
    { header: 'CCCD/CMND', key: 'cccd', width: 15 },
    { header: 'Họ và tên', key: 'fullName', width: 26 },
    { header: 'Ngày sinh', key: 'dob', width: 13 },
    { header: 'Giới tính', key: 'gender', width: 10 },
    { header: 'Dân tộc', key: 'ethnicity', width: 11 },
    { header: 'SĐT', key: 'phone', width: 14 },
    { header: 'Chỗ ở hiện tại', key: 'address', width: 32 },
    { header: 'Tỉnh/TP', key: 'province', width: 22 },
    { header: 'Phường/Xã', key: 'ward', width: 20 },
    { header: 'Chiều cao (cm)', key: 'heightCm', width: 14 },
    { header: 'Cân nặng (kg)', key: 'weightKg', width: 14 },
    { header: 'Nhịp thở', key: 'respiratoryRate', width: 10 },
    { header: 'Mạch', key: 'pulse', width: 10 },
    { header: 'HA tâm thu', key: 'bpSystolic', width: 12 },
    { header: 'HA tâm trương', key: 'bpDiastolic', width: 14 },
    { header: 'Thị lực KK (MP)', key: 'vUr', width: 14 },
    { header: 'Thị lực KK (MT)', key: 'vUl', width: 14 },
    { header: 'Thị lực CK (MP)', key: 'vCr', width: 14 },
    { header: 'Thị lực CK (MT)', key: 'vCl', width: 14 },
    { header: 'Mắt (ICD)', key: 'mat', width: 14 },
    { header: 'Tai Mũi Họng (ICD)', key: 'tmh', width: 18 },
    { header: 'Răng Hàm Mặt (ICD)', key: 'rhm', width: 18 },
    { header: 'Chẩn đoán khác (ICD)', key: 'other', width: 28 },
  ];

  ws.getRow(1).font = { bold: true };

  for (const r of rows) {
    const diag = (r.diagnoses && typeof r.diagnoses === 'object' ? (r.diagnoses as Record<string, string>) : {}) || {};
    const otherParts: string[] = [];
    for (const [k, v] of Object.entries(diag)) {
      if (!v || k === 'mat' || k === 'taiMuiHong' || k === 'rangHamMat') continue;
      otherParts.push(`${k}: ${v}`);
    }
    ws.addRow({
      stt: r.stt ?? '',
      isExamined: r.isExamined ? 'x' : '',
      studentNo: r.studentNo,
      className: r.className || '',
      examDate: formatDateVN(r.examDate),
      cccd: r.cccd || '',
      fullName: r.fullName,
      dob: r.dob || '',
      gender: r.gender || '',
      ethnicity: r.ethnicity || '',
      phone: r.phone || '',
      address: r.address || '',
      province: r.province || '',
      ward: r.ward || '',
      heightCm: r.heightCm ?? '',
      weightKg: r.weightKg ?? '',
      respiratoryRate: r.respiratoryRate ?? '',
      pulse: r.pulse ?? '',
      bpSystolic: r.bpSystolic ?? '',
      bpDiastolic: r.bpDiastolic ?? '',
      vUr: r.visionUncorrectedRight || '',
      vUl: r.visionUncorrectedLeft || '',
      vCr: r.visionCorrectedRight || '',
      vCl: r.visionCorrectedLeft || '',
      mat: diag.mat || '',
      tmh: diag.taiMuiHong || '',
      rhm: diag.rangHamMat || '',
      other: otherParts.join('; '),
    });
  }

  const buffer = await wb.xlsx.writeBuffer();
  const utf8Name = 'Danh sách khám sức khỏe sinh viên HCMUE.xlsx';
  const encoded = encodeURIComponent(utf8Name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="danh-sach-kham-suc-khoe-hcmue.xlsx"; filename*=UTF-8''${encoded}`
  );
  res.send(Buffer.from(buffer));
});

router.get('/:id', requireAdmin, requireHealthAccess, async (req, res) => {
  const item = await prisma.healthCheckup.findUnique({ where: { id: String(req.params.id) } });
  if (!item) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ khám sức khỏe' });
    return;
  }
  res.json({ success: true, data: serializeHealthRow(item) });
});

router.patch('/:id', requireAdmin, requireHealthAccess, async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.healthCheckup.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ khám sức khỏe' });
    return;
  }

  const body = req.body || {};
  const toNum = (v: any) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);
  const toStr = (v: any) => (v === undefined ? undefined : v === null || String(v).trim() === '' ? null : String(v).trim());

  let cleanDiagnoses: Record<string, string> | null | undefined = undefined;
  if (body.diagnoses !== undefined) {
    if (body.diagnoses && typeof body.diagnoses === 'object') {
      const cleaned: Record<string, string> = {};
      for (const [k, v] of Object.entries(body.diagnoses)) {
        const sv = String(v ?? '').trim();
        if (sv) cleaned[k] = sv;
      }
      cleanDiagnoses = Object.keys(cleaned).length > 0 ? cleaned : null;
    } else {
      cleanDiagnoses = null;
    }
  }

  const updated = await prisma.healthCheckup.update({
    where: { id },
    data: {
      ...(body.isExamined !== undefined ? { isExamined: Boolean(body.isExamined) } : {}),
      ...(body.className !== undefined ? { className: toStr(body.className) } : {}),
      ...(body.examDate !== undefined ? { examDate: parseDateOnly(body.examDate) } : {}),
      ...(body.cccd !== undefined ? { cccd: toStr(body.cccd) } : {}),
      ...(body.dob !== undefined ? { dob: toStr(body.dob) } : {}),
      ...(body.gender !== undefined ? { gender: toStr(body.gender) } : {}),
      ...(body.ethnicity !== undefined ? { ethnicity: toStr(body.ethnicity) } : {}),
      ...(body.phone !== undefined ? { phone: toStr(body.phone) } : {}),
      ...(body.address !== undefined ? { address: toStr(body.address) } : {}),
      ...(body.province !== undefined ? { province: toStr(body.province) } : {}),
      ...(body.ward !== undefined ? { ward: toStr(body.ward) } : {}),
      ...(body.heightCm !== undefined ? { heightCm: toNum(body.heightCm) } : {}),
      ...(body.weightKg !== undefined ? { weightKg: toNum(body.weightKg) } : {}),
      ...(body.respiratoryRate !== undefined ? { respiratoryRate: toNum(body.respiratoryRate) } : {}),
      ...(body.pulse !== undefined ? { pulse: toNum(body.pulse) } : {}),
      ...(body.bpSystolic !== undefined ? { bpSystolic: toNum(body.bpSystolic) } : {}),
      ...(body.bpDiastolic !== undefined ? { bpDiastolic: toNum(body.bpDiastolic) } : {}),
      ...(body.visionUncorrectedRight !== undefined ? { visionUncorrectedRight: toStr(body.visionUncorrectedRight) } : {}),
      ...(body.visionUncorrectedLeft !== undefined ? { visionUncorrectedLeft: toStr(body.visionUncorrectedLeft) } : {}),
      ...(body.visionCorrectedRight !== undefined ? { visionCorrectedRight: toStr(body.visionCorrectedRight) } : {}),
      ...(body.visionCorrectedLeft !== undefined ? { visionCorrectedLeft: toStr(body.visionCorrectedLeft) } : {}),
      ...(cleanDiagnoses !== undefined ? { diagnoses: cleanDiagnoses === null ? Prisma.DbNull : cleanDiagnoses } : {}),
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'HEALTH_CHECKUP_UPDATE',
    targetType: 'HEALTH_CHECKUP',
    targetId: id,
    newValue: {
      studentNo: updated.studentNo,
      isExamined: updated.isExamined,
      examDate: updated.examDate,
      updatedBy: req.admin!.username,
    },
  });

  res.json({ success: true, data: serializeHealthRow(updated) });
});

export default router;
