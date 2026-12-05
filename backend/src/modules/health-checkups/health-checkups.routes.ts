import { Router } from 'express';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { prisma } from '../../utils/prisma';
import { requireAdmin } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';

const router = Router();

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

interface IcdItem {
  code: string;
  nameVn: string;
  nameEn: string;
  url: string;
}

const COMMON_ICD10_FALLBACK: IcdItem[] = [
  { code: 'H52.1', nameVn: 'Cận thị', nameEn: 'Myopia', url: 'https://medsen.vn/ma-icd-10/H52.1' },
  { code: 'H52.2', nameVn: 'Loạn thị', nameEn: 'Astigmatism', url: 'https://medsen.vn/ma-icd-10/H52.2' },
  { code: 'H52.0', nameVn: 'Viễn thị', nameEn: 'Hypermetropia', url: 'https://medsen.vn/ma-icd-10/H52.0' },
  { code: 'H52.7', nameVn: 'Tật khúc xạ, không đặc hiệu', nameEn: 'Disorder of refraction, unspecified', url: 'https://medsen.vn/ma-icd-10/H52.7' },
  { code: 'K02.1', nameVn: 'Sâu ngà răng', nameEn: 'Caries of dentine', url: 'https://medsen.vn/ma-icd-10/K02.1' },
  { code: 'K02.9', nameVn: 'Sâu răng, không đặc hiệu', nameEn: 'Dental caries, unspecified', url: 'https://medsen.vn/ma-icd-10/K02.9' },
  { code: 'K08.3', nameVn: 'Chân răng còn sót lại', nameEn: 'Retained dental root', url: 'https://medsen.vn/ma-icd-10/K08.3' },
  { code: 'K01.1', nameVn: 'Răng ngầm', nameEn: 'Impacted teeth', url: 'https://medsen.vn/ma-icd-10/K01.1' },
  { code: 'K05.1', nameVn: 'Viêm nướu mạn tính', nameEn: 'Chronic gingivitis', url: 'https://medsen.vn/ma-icd-10/K05.1' },
  { code: 'J32.8', nameVn: 'Viêm xoang mạn tính khác', nameEn: 'Other chronic sinusitis', url: 'https://medsen.vn/ma-icd-10/J32.8' },
  { code: 'J30.4', nameVn: 'Viêm mũi dị ứng, không đặc hiệu', nameEn: 'Allergic rhinitis, unspecified', url: 'https://medsen.vn/ma-icd-10/J30.4' },
  { code: 'J35.0', nameVn: 'Viêm amidan mạn tính', nameEn: 'Chronic tonsillitis', url: 'https://medsen.vn/ma-icd-10/J35.0' },
  { code: 'K29.5', nameVn: 'Viêm dạ dày mạn tính, không đặc hiệu', nameEn: 'Chronic gastritis, unspecified', url: 'https://medsen.vn/ma-icd-10/K29.5' },
  { code: 'K21.9', nameVn: 'Bệnh trào ngược dạ dày - thực quản không có viêm thực quản', nameEn: 'Gastro-oesophageal reflux disease without oesophagitis', url: 'https://medsen.vn/ma-icd-10/K21.9' },
  { code: 'L23.9', nameVn: 'Viêm da tiếp xúc dị ứng, nguyên nhân không đặc hiệu', nameEn: 'Allergic contact dermatitis, unspecified cause', url: 'https://medsen.vn/ma-icd-10/L23.9' },
  { code: 'L70.0', nameVn: 'Trứng cá thông thường', nameEn: 'Acne vulgaris', url: 'https://medsen.vn/ma-icd-10/L70.0' },
  { code: 'R00.0', nameVn: 'Nhịp tim nhanh, không đặc hiệu', nameEn: 'Tachycardia, unspecified', url: 'https://medsen.vn/ma-icd-10/R00.0' },
  { code: 'I10', nameVn: 'Bệnh tăng huyết áp vô căn (nguyên phát)', nameEn: 'Essential (primary) hypertension', url: 'https://medsen.vn/ma-icd-10/I10' },
  { code: 'E79.0', nameVn: 'Tăng acid uric máu không có dấu hiệu của viêm khớp và bệnh có hạt tophi', nameEn: 'Hyperuricaemia without signs of inflammatory arthritis and tophaceous disease', url: 'https://medsen.vn/ma-icd-10/E79.0' },
  { code: 'Z98.8', nameVn: 'Tình trạng sau phẫu thuật đặc biệt khác', nameEn: 'Other specified postsurgical states', url: 'https://medsen.vn/ma-icd-10/Z98.8' },
];

const icdCache = new Map<string, { ts: number; items: IcdItem[] }>();
const ICD_CACHE_TTL_MS = 1000 * 60 * 30;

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
      .filter((g) => g.examDate && g.examDate.trim() !== '')
      .map((g) => ({ value: g.examDate!, count: g._count._all })),
    classes: classGroups
      .filter((g) => g.className && g.className.trim() !== '')
      .map((g) => ({ value: g.className!, count: g._count._all })),
  });
});

router.get('/icd-search', requireAdmin, requireHealthAccess, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ success: true, source: 'COMMON', data: COMMON_ICD10_FALLBACK });
    return;
  }

  const cacheKey = q.toLowerCase();
  const cached = icdCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ICD_CACHE_TTL_MS) {
    res.json({ success: true, source: 'MEDSEN_CACHE', data: cached.items });
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const url = `https://ccs.whiteneuron.com/api/ICDSmartSearch/search?q=${encodeURIComponent(q)}&catalog=ICD10_TT06_2026_BYT`;
    const r = await fetch(url, {
      signal: controller.signal,
      headers: {
        Origin: 'https://medsen.vn',
        Referer: 'https://medsen.vn/',
        'User-Agent': 'HCMUE-MS/1.0',
      },
    });
    clearTimeout(timer);

    if (r.ok) {
      const json: any = await r.json();
      const rawList: any[] = Array.isArray(json?.result) ? json.result : [];
      const seen = new Set<string>();
      const items: IcdItem[] = [];
      for (const item of rawList) {
        const code = String(item?.code || '').trim().toUpperCase();
        const catalog = String(item?.catalog || '');
        const app = String(item?.app || '');
        if (!code || seen.has(code)) continue;
        if (catalog && catalog !== 'ICD10_TT06_2026_BYT' && app !== 'ICD10') continue;
        seen.add(code);
        items.push({
          code,
          nameVn: String(item?.name_vn || item?.name || '').trim(),
          nameEn: String(item?.name || '').trim(),
          url: `https://medsen.vn/ma-icd-10/${encodeURIComponent(code)}`,
        });
        if (items.length >= 20) break;
      }

      if (icdCache.size > 500) {
        const firstKey = icdCache.keys().next().value;
        if (firstKey) icdCache.delete(firstKey);
      }
      icdCache.set(cacheKey, { ts: Date.now(), items });
      res.json({ success: true, source: 'MEDSEN', data: items });
      return;
    }
  } catch {
    // Fallback to local common ICD-10 catalog
  }

  const normQ = normalizeText(q);
  const fallback = COMMON_ICD10_FALLBACK.filter(
    (it) =>
      it.code.toLowerCase().includes(cacheKey) ||
      normalizeText(it.nameVn).includes(normQ) ||
      it.nameEn.toLowerCase().includes(cacheKey)
  );
  res.json({ success: true, source: 'FALLBACK', data: fallback });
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

router.get('/:id', requireAdmin, requireHealthAccess, async (req, res) => {
  const item = await prisma.healthCheckup.findUnique({ where: { id: String(req.params.id) } });
  if (!item) {
    res.status(404).json({ success: false, message: 'Không tìm thấy hồ sơ khám sức khỏe' });
    return;
  }
  res.json({ success: true, data: item });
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
      ...(body.examDate !== undefined ? { examDate: toStr(body.examDate) } : {}),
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

  res.json({ success: true, data: updated });
});

export default router;
