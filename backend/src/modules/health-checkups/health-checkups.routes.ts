import { Router } from 'express';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { prisma } from '../../utils/prisma';
import { requireAdmin } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';

const router = Router();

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
    where.examDate = examDate;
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

router.get('/', requireAdmin, async (req, res) => {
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
    data: rows,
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

router.get('/filters', requireAdmin, async (_req, res) => {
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
      .filter((g) => g.examDate && g.examDate.trim() !== '')
      .map((g) => ({ value: g.examDate!, count: g._count._all })),
    classes: classGroups
      .filter((g) => g.className && g.className.trim() !== '')
      .map((g) => ({ value: g.className!, count: g._count._all })),
  });
});

router.get('/export', requireAdmin, async (req, res) => {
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
      examDate: r.examDate || '',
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

router.get('/:id', requireAdmin, async (req, res) => {
  const item = await prisma.healthCheckup.findUnique({ where: { id: String(req.params.id) } });
  if (!item) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ khám sức khỏe' });
    return;
  }
  res.json({ success: true, data: item });
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.healthCheckup.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ khám sức khỏe' });
    return;
  }

  const body = req.body || {};
  const toNum = (v: any) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null);

  const updated = await prisma.healthCheckup.update({
    where: { id },
    data: {
      ...(body.isExamined !== undefined ? { isExamined: Boolean(body.isExamined) } : {}),
      ...(body.examDate !== undefined ? { examDate: body.examDate ? String(body.examDate).trim() : null } : {}),
      ...(body.heightCm !== undefined ? { heightCm: toNum(body.heightCm) } : {}),
      ...(body.weightKg !== undefined ? { weightKg: toNum(body.weightKg) } : {}),
      ...(body.respiratoryRate !== undefined ? { respiratoryRate: toNum(body.respiratoryRate) } : {}),
      ...(body.pulse !== undefined ? { pulse: toNum(body.pulse) } : {}),
      ...(body.bpSystolic !== undefined ? { bpSystolic: toNum(body.bpSystolic) } : {}),
      ...(body.bpDiastolic !== undefined ? { bpDiastolic: toNum(body.bpDiastolic) } : {}),
      ...(body.visionUncorrectedRight !== undefined ? { visionUncorrectedRight: body.visionUncorrectedRight || null } : {}),
      ...(body.visionUncorrectedLeft !== undefined ? { visionUncorrectedLeft: body.visionUncorrectedLeft || null } : {}),
      ...(body.visionCorrectedRight !== undefined ? { visionCorrectedRight: body.visionCorrectedRight || null } : {}),
      ...(body.visionCorrectedLeft !== undefined ? { visionCorrectedLeft: body.visionCorrectedLeft || null } : {}),
      ...(body.diagnoses !== undefined ? { diagnoses: body.diagnoses } : {}),
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'HEALTH_CHECKUP_UPDATE',
    targetType: 'HEALTH_CHECKUP',
    targetId: id,
    newValue: { studentNo: updated.studentNo, isExamined: updated.isExamined, examDate: updated.examDate },
  });

  res.json({ success: true, data: updated });
});

export default router;
