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

function healthSessionScope(date: Date): Prisma.AttendanceSessionWhereInput {
  return { activityId: null, name: `Khám sức khỏe sinh viên — Ngày ${formatDateVN(date)}` };
}

function serializeHealthRow(r: any) {
  return {
    ...r,
    examDate: formatDateIso(r.examDate),
    examDateVN: formatDateVN(r.examDate),
    hasEnteredData: Boolean(r.heightCm !== null || r.weightKg !== null || r.lastEditedAt !== null),
  };
}

const HEALTH_STUDENT_WINDOW_START = new Date('2026-12-10T00:00:00+07:00').getTime();
const HEALTH_STUDENT_WINDOW_END = new Date('2026-12-11T23:59:59+07:00').getTime();

function isWithinHealthStudentWindow(): boolean {
  const now = Date.now();
  return now >= HEALTH_STUDENT_WINDOW_START && now <= HEALTH_STUDENT_WINDOW_END;
}

function canAccessHealthCheckup(admin: Express.Request['admin']): boolean {
  if (!admin) return false;
  if (!admin.isDelegatedStudent) return true; // Admin / Staff accounts always have full access
  if (!admin.permissions?.canInputHealthCheckup) return false;
  return isWithinHealthStudentWindow();
}

function requireHealthAccess(req: any, res: any, next: any) {
  if (!canAccessHealthCheckup(req.admin)) {
    const isDelegatedWithPerm = Boolean(req.admin?.isDelegatedStudent && req.admin?.permissions?.canInputHealthCheckup);
    res.status(403).json({
      success: false,
      message: isDelegatedWithPerm
        ? 'Tính năng Khám sức khỏe chỉ mở cho sinh viên được phân công từ 00:00 ngày 10/12/2026 đến 23:59:59 ngày 11/12/2026'
        : 'Chỉ quản trị viên hoặc sinh viên được phân công nhập liệu khám sức khỏe mới có quyền truy cập',
    });
    return;
  }
  next();
}

interface SpecialtyIcdRule {
  chapters?: string[];
  codeRegex?: RegExp;
  prefixes?: string[];
  commonCodes: string[];
}

const SPECIALTY_ICD_RULES: Record<string, SpecialtyIcdRule> = {
  mat: {
    chapters: ['VII'],
    prefixes: ['H0', 'H1', 'H2', 'H3', 'H4', 'H5'],
    commonCodes: ['H52.1', 'H52.2', 'H52.0', 'H52.7', 'H52.4', 'H53.5', 'H10.9', 'H04.1', 'H50.9', 'H00.0'],
  },
  rangHamMat: {
    prefixes: ['K00', 'K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07', 'K08', 'K09', 'K10', 'K11', 'K12', 'K13', 'K14'],
    commonCodes: ['K02.1', 'K08.3', 'K01.1', 'K02.9', 'K05.1', 'K05.0', 'K04.0', 'K07.3', 'K08.1', 'K12.0'],
  },
  taiMuiHong: {
    chapters: ['VIII'],
    prefixes: ['H6', 'H7', 'H8', 'H9', 'J00', 'J01', 'J02', 'J03', 'J04', 'J05', 'J06', 'J30', 'J31', 'J32', 'J33', 'J34', 'J35', 'J36', 'J37', 'J38', 'J39'],
    commonCodes: ['J32.8', 'J30.4', 'J35.0', 'J31.0', 'J31.2', 'J34.2', 'H66.9', 'H61.2', 'H91.9', 'J02.9'],
  },
  tuanHoan: {
    chapters: ['IX'],
    prefixes: ['I0', 'I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8', 'I9', 'R00', 'R01', 'R02', 'R03'],
    commonCodes: ['R00.0', 'I10', 'R00.1', 'R00.2', 'I49.9', 'I95.9', 'I84.9', 'R01.0', 'I47.1', 'I34.1'],
  },
  hoHap: {
    prefixes: ['J09', 'J1', 'J2', 'J4', 'J6', 'J7', 'J8', 'J9', 'R04', 'R05', 'R06', 'R07', 'R09'],
    commonCodes: ['J45.9', 'J40', 'J42', 'J18.9', 'J20.9', 'R05', 'R06.0', 'J44.9', 'J45.0', 'J98.8'],
  },
  tieuHoa: {
    prefixes: ['K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9'],
    commonCodes: ['K29.5', 'K21.9', 'K29.7', 'K30', 'K58.9', 'K59.0', 'K76.0', 'K25.9', 'K26.9', 'K64.9'],
  },
  thanTietNieu: {
    prefixes: ['N0', 'N1', 'N2', 'N3'],
    commonCodes: ['N20.0', 'N39.0', 'N30.0', 'N20.9', 'N18.9', 'N04.9', 'N10', 'N28.1', 'N39.9', 'N23'],
  },
  noiTiet: {
    chapters: ['IV'],
    prefixes: ['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8'],
    commonCodes: ['E79.0', 'E66.9', 'E04.9', 'E05.9', 'E03.9', 'E11.9', 'E78.5', 'E61.1', 'E55.9', 'E07.9'],
  },
  coXuongKhop: {
    chapters: ['XIII'],
    prefixes: ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'],
    commonCodes: ['M41.9', 'M54.5', 'M54.2', 'M25.5', 'M79.1', 'M47.9', 'M51.2', 'M19.9', 'M65.9', 'M21.4'],
  },
  thanKinh: {
    chapters: ['VI'],
    prefixes: ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'],
    commonCodes: ['G43.9', 'G44.2', 'G47.0', 'G51.0', 'G40.9', 'G90.9', 'G45.9', 'G56.0', 'G44.0', 'G47.9'],
  },
  tamThan: {
    chapters: ['V'],
    prefixes: ['F0', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9'],
    commonCodes: ['F41.9', 'F32.9', 'F41.2', 'F41.1', 'F51.0', 'F43.2', 'F31.9', 'F48.0', 'F90.0', 'F33.9'],
  },
  ngoaiKhoa: {
    chapters: ['XIX', 'II'],
    prefixes: ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'Z98', 'K40', 'K41', 'K42', 'D1', 'D2', 'D3'],
    commonCodes: ['Z98.8', 'K40.9', 'D17.9', 'T92.9', 'T93.9', 'S52.9', 'S82.9', 'D24', 'D22.9', 'Z98.0'],
  },
  daLieu: {
    chapters: ['XII'],
    prefixes: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9'],
    commonCodes: ['L23.9', 'L70.0', 'L20.9', 'L30.9', 'L50.9', 'L21.9', 'L40.9', 'L80', 'L02.9', 'L63.9'],
  },
  sanKhoa: {
    chapters: ['XV'],
    prefixes: ['O0', 'O1', 'O2', 'O3', 'O4', 'O6', 'O7', 'O8', 'O9', 'Z34', 'Z35'],
    commonCodes: ['O82.9', 'O80.9', 'Z34.9', 'O21.9', 'O26.9', 'O34.2', 'O99.0', 'O47.9'],
  },
  phuKhoa: {
    prefixes: ['N6', 'N7', 'N8', 'N9', 'E28'],
    commonCodes: ['N92.6', 'N94.6', 'N76.0', 'N83.2', 'E28.2', 'N91.2', 'N60.1', 'N72', 'N80.9', 'N94.4'],
  },
};

function buildSpecialtyWhere(specialty: string): Prisma.Icd10CodeWhereInput | null {
  const rule = SPECIALTY_ICD_RULES[specialty];
  if (!rule) return null;
  const ors: Prisma.Icd10CodeWhereInput[] = [];
  if (rule.prefixes && rule.prefixes.length > 0) {
    for (const pref of rule.prefixes) {
      ors.push({ code: { startsWith: pref, mode: 'insensitive' } });
    }
  } else if (rule.chapters && rule.chapters.length > 0) {
    ors.push({ chapterCode: { in: rule.chapters } });
  }
  return ors.length > 0 ? { OR: ors } : null;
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
  const examDate = String(query.examDate || '').trim();

  const where: Prisma.HealthCheckupWhereInput = {};
  if (status === 'EXAMINED') where.isExamined = true;
  else if (status === 'NOT_EXAMINED') where.isExamined = false;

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
      { cccd: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  return where;
}

router.get('/entry-ranking', async (req, res) => {
  const shift = String(req.query.shift || 'ALL').toUpperCase();
  const nowVn = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const todayVn = `${String(nowVn.getUTCDate()).padStart(2, '0')}/${String(nowVn.getUTCMonth() + 1).padStart(2, '0')}/${nowVn.getUTCFullYear()}`;
  const todayIso = `${nowVn.getUTCFullYear()}-${String(nowVn.getUTCMonth() + 1).padStart(2, '0')}-${String(nowVn.getUTCDate()).padStart(2, '0')}`;
  const dayStart = new Date(`${todayIso}T00:00:00+07:00`);
  const noonSplit = new Date(`${todayIso}T12:30:00+07:00`);
  const dayEnd = new Date(`${todayIso}T23:59:59+07:00`);

  const rows = await prisma.healthCheckup.findMany({
    where: {
      lastEditedAt: { gte: dayStart, lte: dayEnd },
      lastEditedBy: { not: null },
    },
    select: {
      id: true,
      lastEditedBy: true,
      lastEditedAt: true,
    },
  });

  let totalMorning = 0;
  let totalAfternoon = 0;
  const counts = new Map<string, { name: string; count: number; morning: number; afternoon: number; lastAt: Date }>();

  for (const r of rows) {
    const editor = String(r.lastEditedBy || '').trim();
    if (!editor || !r.lastEditedAt) continue;
    const isMorning = r.lastEditedAt < noonSplit;
    if (isMorning) totalMorning++;
    else totalAfternoon++;

    const cur = counts.get(editor) || { name: editor, count: 0, morning: 0, afternoon: 0, lastAt: r.lastEditedAt };
    if (isMorning) cur.morning++;
    else cur.afternoon++;
    if (r.lastEditedAt > cur.lastAt) cur.lastAt = r.lastEditedAt;
    counts.set(editor, cur);
  }

  const ranking = Array.from(counts.values())
    .map((x) => ({
      name: x.name,
      count: shift === 'MORNING' ? x.morning : shift === 'AFTERNOON' ? x.afternoon : x.morning + x.afternoon,
      morning: x.morning,
      afternoon: x.afternoon,
      lastAt: x.lastAt,
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count || a.lastAt.getTime() - b.lastAt.getTime());

  res.json({
    success: true,
    todayDate: todayVn,
    shift,
    totalEnteredToday: rows.length,
    totalMorning,
    totalAfternoon,
    ranking,
  });
});

router.get('/live-board', requireAdmin, requireHealthAccess, async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  const date = getTodayVnDateOnly();
  const todayVn = formatDateVN(date);
  const todayStart = new Date(`${formatDateIso(date)}T00:00:00+07:00`);
  const tomorrowStart = new Date(todayStart.getTime() + 86400000);

  const healthSessions = await prisma.attendanceSession.findMany({
    where: healthSessionScope(date),
    select: { id: true },
  });

  if (healthSessions.length === 0) {
    res.json({
      success: true,
      todayDate: todayVn,
      hasHealthSession: false,
      serverTime: new Date().toISOString(),
      counts: { inProgress: 0, waitingEntry: 0, completed: 0 },
      inProgress: [],
      waitingEntry: [],
      completed: [],
    });
    return;
  }

  const recs = await prisma.attendanceRecord.findMany({
    where: {
      sessionId: { in: healthSessions.map((s) => s.id) },
      attendanceTime: { gte: todayStart, lt: tomorrowStart },
      status: { in: ['RECORDED', 'MANUAL'] },
    },
    include: {
      student: { select: { studentNo: true, fullName: true, department: true } },
      round: { select: { roundNumber: true, roundType: true } },
    },
    orderBy: { attendanceTime: 'desc' },
  });

  const checkedOutByNo = new Map<string, { studentNo: string; fullName: string; department: string | null; checkedOutAt: Date }>();
  const checkedInByNo = new Map<string, { studentNo: string; fullName: string; department: string | null; checkedInAt: Date }>();

  for (const r of recs) {
    const sno = r.student.studentNo;
    const isCheckout = r.round?.roundType === 'CHECK_OUT' || r.round?.roundNumber === 2;
    if (isCheckout) {
      if (!checkedOutByNo.has(sno)) {
        checkedOutByNo.set(sno, {
          studentNo: sno,
          fullName: r.student.fullName,
          department: r.student.department,
          checkedOutAt: r.attendanceTime,
        });
      }
    } else if (!checkedInByNo.has(sno)) {
      checkedInByNo.set(sno, {
        studentNo: sno,
        fullName: r.student.fullName,
        department: r.student.department,
        checkedInAt: r.attendanceTime,
      });
    }
  }

  const checkedOutNos = Array.from(checkedOutByNo.keys());
  const checkupRows = checkedOutNos.length
    ? await prisma.healthCheckup.findMany({
        where: { studentNoNormalized: { in: checkedOutNos.map(normalizeStudentNo) } },
        select: {
          id: true,
          stt: true,
          studentNo: true,
          studentNoNormalized: true,
          fullName: true,
          heightCm: true,
          weightKg: true,
          lastEditedAt: true,
          updatedAt: true,
        },
      })
    : [];
  const checkupByNo = new Map(checkupRows.map((c) => [c.studentNoNormalized, c]));

  const completed: Array<{ id: string; stt: number | null; studentNo: string; fullName: string; department: string | null; heightCm: number | null; weightKg: number | null; lastEditedAt: Date | null; updatedAt: Date; hasHealthRecord: boolean }> = [];
  const waitingEntry: Array<{ id: string; stt: number | null; studentNo: string; fullName: string; department: string | null; heightCm: number | null; weightKg: number | null; lastEditedAt: Date | null; updatedAt: Date; hasHealthRecord: boolean }> = [];

  for (const [sno, info] of checkedOutByNo.entries()) {
    const hc = checkupByNo.get(normalizeStudentNo(sno));
    const entry = {
      id: hc?.id || sno,
      hasHealthRecord: Boolean(hc),
      stt: hc?.stt ?? null,
      studentNo: sno,
      fullName: hc?.fullName || info.fullName,
      department: info.department,
      heightCm: hc?.heightCm ?? null,
      weightKg: hc?.weightKg ?? null,
      lastEditedAt: hc?.lastEditedAt ?? null,
      updatedAt: hc?.updatedAt || info.checkedOutAt,
    };
    const hasData = Boolean(hc?.lastEditedAt && hc.lastEditedAt >= todayStart && hc.lastEditedAt < tomorrowStart);
    if (hasData) completed.push(entry);
    else waitingEntry.push(entry);
  }

  const inProgress: Array<{ studentNo: string; fullName: string; department: string | null; checkedInAt: Date }> = [];
  for (const [sno, info] of checkedInByNo.entries()) {
    if (!checkedOutByNo.has(sno)) {
      inProgress.push(info);
    }
  }

  res.json({
    success: true,
    todayDate: todayVn,
    hasHealthSession: true,
    serverTime: new Date().toISOString(),
    counts: {
      inProgress: inProgress.length,
      waitingEntry: waitingEntry.length,
      completed: completed.length,
    },
    inProgress,
    waitingEntry,
    completed,
  });
});

router.get('/', requireAdmin, requireHealthAccess, async (req, res) => {
  const isStudent = Boolean(req.admin?.isDelegatedStudent);
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));

  const nowVn = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const todayVn = `${String(nowVn.getUTCDate()).padStart(2, '0')}/${String(nowVn.getUTCMonth() + 1).padStart(2, '0')}/${nowVn.getUTCFullYear()}`;

  // Privacy rule: delegated student sees ONLY today's checked-out students waiting for data entry (or exact MSSV/CCCD lookup)
  if (isStudent) {
    const rawQuery = String(req.query.search || '').trim();
    if (!rawQuery) {
      const todayIso = `${nowVn.getUTCFullYear()}-${String(nowVn.getUTCMonth() + 1).padStart(2, '0')}-${String(nowVn.getUTCDate()).padStart(2, '0')}`;
      const todayDateObj = parseDateOnly(todayIso);
      const todayStart = new Date(`${todayIso}T00:00:00+07:00`);
      const todayEnd = new Date(`${todayIso}T23:59:59+07:00`);
      const todayRows = await prisma.healthCheckup.findMany({
        where: {
          isExamined: true,
          OR: [
            ...(todayDateObj ? [{ examDate: todayDateObj }] : []),
            { updatedAt: { gte: todayStart, lte: todayEnd } },
          ],
        },
        orderBy: [{ updatedAt: 'desc' }],
        take: limit,
      });
      res.json({
        success: true,
        lookupOnly: false,
        todayOnly: true,
        todayDate: todayVn,
        data: todayRows.map(serializeHealthRow),
        stats: { totalAll: todayRows.length, examinedCount: todayRows.length, notExaminedCount: 0 },
        pagination: { page: 1, limit, total: todayRows.length, totalPages: 1 },
      });
      return;
    }

    const normCode = normalizeStudentNo(rawQuery);
    const digitsOnly = rawQuery.replace(/\D/g, '');
    const exactOr: Prisma.HealthCheckupWhereInput[] = [
      { studentNo: { equals: rawQuery, mode: 'insensitive' } },
      ...(normCode ? [{ studentNoNormalized: normCode }] : []),
      { cccd: rawQuery },
      ...(digitsOnly.length >= 9 ? [{ cccd: digitsOnly }] : []),
    ];

    const rows = await prisma.healthCheckup.findMany({
      where: { OR: exactOr },
      take: 5,
    });

    res.json({
      success: true,
      lookupOnly: true,
      data: rows.map(serializeHealthRow),
      stats: { totalAll: rows.length, examinedCount: rows.filter((r) => r.isExamined).length, notExaminedCount: rows.filter((r) => !r.isExamined).length },
      pagination: { page: 1, limit, total: rows.length, totalPages: 1 },
    });
    return;
  }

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
    lookupOnly: false,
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

router.get('/filters', requireAdmin, requireHealthAccess, async (req, res) => {
  if (req.admin?.isDelegatedStudent) {
    res.json({ success: true, examDates: [], classes: [] });
    return;
  }
  const [dateGroups, classGroups] = await Promise.all([
    prisma.healthCheckup.groupBy({
      by: ['examDate'],
      where: { examDate: { not: null } },
      _count: { _all: true },
      orderBy: { examDate: 'desc' },
    }),
    Promise.resolve([] as Array<{ className: string | null; _count: { _all: number } }>),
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
    where: healthSessionScope(todayDate),
    include: { rounds: { orderBy: { roundNumber: 'asc' } } },
  });

  if (session) {
    const needUpgrade = session.sessionType !== 'CHECK_IN_OUT';
    if (session.status !== 'OPEN' || needUpgrade) {
      session = await prisma.attendanceSession.update({
        where: { id: session.id },
        data: { status: 'OPEN', sessionType: 'CHECK_IN_OUT', openedAt: session.openedAt || new Date() },
        include: { rounds: { orderBy: { roundNumber: 'asc' } } },
      });
    }
    const r1 = session.rounds.find((r) => r.roundNumber === 1);
    if (r1 && (r1.status !== 'OPEN' || r1.roundType !== 'CHECK_IN')) {
      await prisma.attendanceRound.update({
        where: { id: r1.id },
        data: { status: 'OPEN', roundName: 'Điểm danh Vào (Check-in)', roundType: 'CHECK_IN', startTime: r1.startTime || new Date() },
      });
    }
    const r2 = session.rounds.find((r) => r.roundNumber === 2);
    if (!r2) {
      await prisma.attendanceRound.create({
        data: {
          sessionId: session.id,
          roundNumber: 2,
          roundName: 'Điểm danh Ra (Check-out)',
          roundType: 'CHECK_OUT',
          status: 'OPEN',
          startTime: new Date(),
        },
      });
    } else if (r2.status !== 'OPEN' || r2.roundType !== 'CHECK_OUT') {
      await prisma.attendanceRound.update({
        where: { id: r2.id },
        data: { status: 'OPEN', roundName: 'Điểm danh Ra (Check-out)', roundType: 'CHECK_OUT', startTime: r2.startTime || new Date() },
      });
    }
    session = (await prisma.attendanceSession.findUnique({
      where: { id: session.id },
      include: { rounds: { orderBy: { roundNumber: 'asc' } } },
    }))!;
  } else {
    session = await prisma.attendanceSession.create({
      data: {
        name: sessionName,
        description: `Buổi điểm danh khám sức khỏe 2 lượt (Check-in & Check-out) ngày ${todayVN}`,
        sessionType: 'CHECK_IN_OUT',
        requireRegistration: false,
        status: 'OPEN',
        openedAt: new Date(),
        createdBy: req.admin && !req.admin.isDelegatedStudent ? req.admin.id : null,
        rounds: {
          create: [
            {
              roundNumber: 1,
              roundName: 'Điểm danh Vào (Check-in)',
              roundType: 'CHECK_IN',
              status: 'OPEN',
              startTime: new Date(),
            },
            {
              roundNumber: 2,
              roundName: 'Điểm danh Ra (Check-out)',
              roundType: 'CHECK_OUT',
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
      select: {
        studentNo: true,
        studentNoNormalized: true,
        fullName: true,
        fullNameNormalized: true,
        dob: true,
        gender: true,
        ethnicity: true,
        cccd: true,
        phone: true,
      },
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
        dob: student.dob || null,
        gender: student.gender || null,
        ethnicity: student.ethnicity || null,
        cccd: student.cccd || null,
        phone: student.phone || null,
      },
    });
  } else if (markExamined) {
    record = await prisma.healthCheckup.update({
      where: { id: record.id },
      data: {
        isExamined: true,
        examDate: todayDate,
      },
    });
  }

  // When Check-out (markExamined = true), also record Round 2 (CHECK_OUT) in today's health attendance session!
  if (markExamined) {
    try {
      const [sess, st] = await Promise.all([
        prisma.attendanceSession.findFirst({
          where: healthSessionScope(todayDate),
          include: { rounds: { orderBy: { roundNumber: 'asc' } } },
        }),
        prisma.student.findUnique({ where: { studentNoNormalized: norm }, select: { id: true } }),
      ]);
      const r2 = sess?.rounds.find((r) => r.roundType === 'CHECK_OUT' || r.roundNumber === 2);
      if (sess && r2 && st) {
        await prisma.attendanceRecord.createMany({
          data: [{
            sessionId: sess.id,
            roundId: r2.id,
            studentId: st.id,
            scanType: 'QR',
            scanSource: 'PC_BRIDGE',
            attendanceTime: new Date(),
          }],
          skipDuplicates: true,
        });
      }
    } catch {
      // non-blocking
    }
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
  const specialty = String(req.query.specialty || 'mat').trim();
  const limit = Math.min(50, Math.max(5, Number(req.query.limit || 20)));

  // Always enforce strict specialty filtering ("khoa nào thì ghi bệnh khoa đó thôi")
  const specialtyWhere = buildSpecialtyWhere(specialty);
  const rule = SPECIALTY_ICD_RULES[specialty];

  if (!q) {
    const targetCodes = rule?.commonCodes || COMMON_ICD10_CODES;
    let common = await prisma.icd10Code.findMany({
      where: {
        code: { in: targetCodes },
        ...(specialtyWhere || {}),
      },
      select: { code: true, nameVn: true, chapterCode: true, chapterName: true, groupName: true, level: true },
    });
    const orderMap = new Map(targetCodes.map((c, idx) => [c, idx]));
    common.sort((a, b) => (orderMap.get(a.code) ?? 999) - (orderMap.get(b.code) ?? 999));

    // If specialty has fewer common codes matched, top up from that specialty's own codes
    if (common.length < 10 && specialtyWhere) {
      const existingCodes = new Set(common.map((c) => c.code));
      const extra = await prisma.icd10Code.findMany({
        where: {
          ...specialtyWhere,
          level: 'disease',
          ...(existingCodes.size > 0 ? { code: { notIn: Array.from(existingCodes) } } : {}),
        },
        take: 12 - common.length,
        orderBy: { code: 'asc' },
        select: { code: true, nameVn: true, chapterCode: true, chapterName: true, groupName: true, level: true },
      });
      common = [...common, ...extra];
    }

    res.json({ success: true, source: 'LOCAL_DB', specialty: specialty || null, data: common });
    return;
  }

  const normCode = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normName = normalizeText(q);

  const searchOr: Prisma.Icd10CodeWhereInput = {
    OR: [
      ...(normCode ? [{ codeNormalized: { startsWith: normCode, mode: 'insensitive' as const } }] : []),
      { code: { contains: q, mode: 'insensitive' } },
      ...(normName ? [{ nameVnNormalized: { contains: normName, mode: 'insensitive' as const } }] : []),
      { nameVn: { contains: q, mode: 'insensitive' } },
    ],
  };

  const where: Prisma.Icd10CodeWhereInput = specialtyWhere ? { AND: [specialtyWhere, searchOr] } : searchOr;

  const matches = await prisma.icd10Code.findMany({
    where,
    take: limit * 2,
    orderBy: [{ code: 'asc' }],
    select: { code: true, codeNormalized: true, nameVn: true, nameVnNormalized: true, chapterCode: true, chapterName: true, groupName: true, level: true },
  });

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
    specialty: specialty || null,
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

/**
 * Admin only: list active volunteer activities for linking health checkup management.
 */
router.get('/activities', requireAdmin, async (req, res) => {
  if (req.admin?.isDelegatedStudent) {
    res.status(403).json({ success: false, message: 'Chỉ quản trị viên mới có quyền chọn hoạt động tình nguyện' });
    return;
  }
  const activities = await prisma.activity.findMany({
    where: { status: { notIn: ['ARCHIVED', 'CANCELLED'] } },
    orderBy: [{ createdAt: 'desc' }],
    take: 50,
    select: { id: true, name: true, status: true, activityDate: true },
  });
  res.json({ success: true, data: activities });
});

/**
 * Admin: create a FULL Volunteer Activity for Health Checkup (with Shifts / Ca & AttendanceSession / Điểm danh)
 */
router.post('/activities/create', requireAdmin, async (req, res) => {
  if (req.admin?.isDelegatedStudent) {
    res.status(403).json({ success: false, message: 'Chỉ quản trị viên mới có quyền tạo hoạt động tình nguyện' });
    return;
  }
  const name = String(req.body?.name || '').trim();
  const volunteerDays = Number(req.body?.volunteerDays ?? 1);
  const mode = String(req.body?.mode || 'CHECK_IN_OUT').toUpperCase() === 'SINGLE_ROUND' ? 'SINGLE_ROUND' : 'CHECK_IN_OUT';
  const createDefaultShifts = req.body?.createDefaultShifts !== false;
  const location = String(req.body?.location || 'Trường ĐH Sư phạm TP.HCM').trim();
  const rawDate = req.body?.activityDate ? new Date(String(req.body.activityDate)) : new Date();
  const actDate = Number.isNaN(rawDate.getTime()) ? new Date() : rawDate;

  if (!name) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập tên hoạt động tình nguyện' });
    return;
  }

  const dayNames = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const vnDate = new Date(actDate.getTime() + 7 * 60 * 60 * 1000);
  const dayOfWeek = dayNames[vnDate.getUTCDay()];

  const roundsCreate =
    mode === 'CHECK_IN_OUT'
      ? [
          { roundNumber: 1, roundName: 'Điểm danh Vào (Check-in)', roundType: 'CHECK_IN', status: 'OPEN' as const, startTime: new Date() },
          { roundNumber: 2, roundName: 'Điểm danh Ra (Check-out)', roundType: 'CHECK_OUT', status: 'OPEN' as const },
        ]
      : [{ roundNumber: 1, roundName: 'Điểm danh (1 lượt)', roundType: 'SINGLE', status: 'OPEN' as const, startTime: new Date() }];

  const act = await prisma.activity.create({
    data: {
      name,
      description: 'Hoạt động tình nguyện hỗ trợ khám sức khỏe và nhập liệu hồ sơ khám sức khỏe sinh viên HCMUE',
      location,
      organizer: 'Phòng Công tác chính trị và Học sinh, sinh viên',
      activityDate: actDate,
      volunteerDays: new Prisma.Decimal(Number.isFinite(volunteerDays) && volunteerDays > 0 ? volunteerDays.toFixed(2) : '1.00'),
      mode,
      requireRegistration: true,
      requireApproval: true,
      requiredAttendanceRounds: mode === 'CHECK_IN_OUT' ? 2 : 1,
      status: 'REGISTRATION_OPEN',
      createdBy: req.admin!.id,
      ...(createDefaultShifts
        ? {
            shifts: {
              create: [
                { shiftDate: actDate, dayOfWeek, sessionLabel: 'Sáng', timeRange: '07:30 - 11:30', location, capacity: 30 },
                { shiftDate: actDate, dayOfWeek, sessionLabel: 'Chiều', timeRange: '13:30 - 17:00', location, capacity: 30 },
              ],
            },
          }
        : {}),
      sessions: {
        create: [
          {
            name: `Điểm danh — ${name}`,
            description: `Buổi điểm danh tự động cho hoạt động tình nguyện: ${name}`,
            location,
            sessionType: mode,
            requireRegistration: false,
            status: 'OPEN',
            createdBy: req.admin!.id,
            openedAt: new Date(),
            rounds: { create: roundsCreate },
          },
        ],
      },
    },
    select: {
      id: true,
      name: true,
      status: true,
      activityDate: true,
      volunteerDays: true,
      mode: true,
      _count: { select: { shifts: true, sessions: true } },
    },
  });
  res.status(201).json({ success: true, data: act });
});

/**
 * Audit log & productivity summary for health checkup data entry (by activity & by student volunteer).
 * Delegated students only see their own entry logs; Admins see all logs.
 */
router.get('/logs', requireAdmin, requireHealthAccess, async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
  const activityId = String(req.query.activityId || '').trim();
  const actorUsername = req.admin?.isDelegatedStudent
    ? req.admin.username
    : String(req.query.actorUsername || '').trim();
  const actionType = String(req.query.actionType || '').trim().toUpperCase();
  const search = String(req.query.search || '').trim();

  const where: Prisma.HealthCheckupLogWhereInput = {
    ...(activityId ? { activityId } : {}),
    ...(actorUsername ? { actorUsername } : {}),
    ...(actionType && ['CREATED', 'UPDATED', 'SUPPLEMENTED'].includes(actionType) ? { actionType } : {}),
    ...(search
      ? {
          OR: [
            { studentNo: { contains: search, mode: 'insensitive' } },
            { studentFullName: { contains: search, mode: 'insensitive' } },
            { actorUsername: { contains: search, mode: 'insensitive' } },
            { actorFullName: { contains: search, mode: 'insensitive' } },
            { activityName: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [total, logs, allForStats] = await Promise.all([
    prisma.healthCheckupLog.count({ where }),
    prisma.healthCheckupLog.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.healthCheckupLog.findMany({
      where,
      select: {
        healthCheckupId: true,
        actorUsername: true,
        actorFullName: true,
        actorRole: true,
        actionType: true,
      },
    }),
  ]);

  let createdCount = 0;
  let updatedCount = 0;
  let supplementedCount = 0;
  const distinctRecordIds = new Set<string>();
  const actorMap = new Map<
    string,
    {
      actorUsername: string;
      actorFullName: string;
      actorRole: string;
      createdCount: number;
      updatedCount: number;
      supplementedCount: number;
      total: number;
      distinctRecords: Set<string>;
    }
  >();

  for (const row of allForStats) {
    distinctRecordIds.add(row.healthCheckupId);
    if (row.actionType === 'CREATED') createdCount++;
    else if (row.actionType === 'SUPPLEMENTED') supplementedCount++;
    else updatedCount++;

    if (!actorMap.has(row.actorUsername)) {
      actorMap.set(row.actorUsername, {
        actorUsername: row.actorUsername,
        actorFullName: row.actorFullName,
        actorRole: row.actorRole,
        createdCount: 0,
        updatedCount: 0,
        supplementedCount: 0,
        total: 0,
        distinctRecords: new Set<string>(),
      });
    }
    const a = actorMap.get(row.actorUsername)!;
    a.total++;
    a.distinctRecords.add(row.healthCheckupId);
    if (row.actionType === 'CREATED') a.createdCount++;
    else if (row.actionType === 'SUPPLEMENTED') a.supplementedCount++;
    else a.updatedCount++;
  }

  const byActor = Array.from(actorMap.values())
    .map((a) => ({
      actorUsername: a.actorUsername,
      actorFullName: a.actorFullName,
      actorRole: a.actorRole,
      createdCount: a.createdCount,
      updatedCount: a.updatedCount,
      supplementedCount: a.supplementedCount,
      total: a.total,
      distinctRecords: a.distinctRecords.size,
    }))
    .sort((a, b) => b.total - a.total);

  res.json({
    success: true,
    data: logs,
    stats: {
      totalActions: allForStats.length,
      createdCount,
      updatedCount,
      supplementedCount,
      distinctRecords: distinctRecordIds.size,
    },
    byActor,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

const EXPORT_SPECIALTIES: Array<{ key: string; label: string }> = [
  { key: 'mat', label: 'Mắt' },
  { key: 'rangHamMat', label: 'Răng Hàm Mặt' },
  { key: 'taiMuiHong', label: 'Tai Mũi Họng' },
  { key: 'tuanHoan', label: 'Tuần hoàn' },
  { key: 'hoHap', label: 'Hô hấp' },
  { key: 'tieuHoa', label: 'Tiêu hóa' },
  { key: 'daLieu', label: 'Da liễu' },
  { key: 'ngoaiKhoa', label: 'Ngoại khoa' },
  { key: 'noiTiet', label: 'Nội tiết' },
  { key: 'coXuongKhop', label: 'Cơ xương khớp' },
  { key: 'thanKinh', label: 'Thần kinh' },
  { key: 'tamThan', label: 'Tâm thần' },
  { key: 'thanTietNieu', label: 'Thận - Tiết niệu' },
  { key: 'sanKhoa', label: 'Sản khoa' },
  { key: 'phuKhoa', label: 'Phụ khoa' },
];

router.get('/export', requireAdmin, requireHealthAccess, async (req, res) => {
  if (req.admin?.isDelegatedStudent) {
    res.status(403).json({ success: false, message: 'Chỉ quản trị viên mới có quyền xuất toàn bộ danh sách Excel' });
    return;
  }
  const where = buildWhere(req.query);
  const rows = await prisma.healthCheckup.findMany({
    where,
    orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'HCMUE Management System';
  wb.created = new Date();

  const ws = wb.addWorksheet('ThongTinHanhChinh', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 2 }],
  });

  // Column widths (38 columns: A..AL)
  const colWidths = [
    7, 9, 16, 18, 13, 16, 26, 13, 10, 13, 14, // A..K (11 admin cols)
    11, 11, 9, 10, 10, 10, 10, 12, 12, 12, 12, // L..V (11 vital/vision cols)
    14, 15, 15, 14, 13, 14, 14, 14, 14, 15, 14, 14, 15, 13, 13, // W..AK (15 specialties)
    24, // AL (lastEditedBy)
  ];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  // Row 1: Group headers
  const row1 = ws.getRow(1);
  row1.height = 24;
  ws.mergeCells('A1:K1');
  ws.getCell('A1').value = 'THÔNG TIN HÀNH CHÍNH';
  ws.mergeCells('L1:V1');
  ws.getCell('L1').value = 'CHỈ SỐ THỂ LỰC & THỊ LỰC';
  ws.mergeCells('W1:AK1');
  ws.getCell('W1').value = 'CHẨN ĐOÁN 15 CHUYÊN KHOA (ICD-10)';
  ws.getCell('AL1').value = 'THEO DÕI';

  const groupStyles: Array<{ from: number; to: number; bg: string; fg: string }> = [
    { from: 1, to: 11, bg: 'FFDCE6F1', fg: 'FF1E3A5F' },
    { from: 12, to: 22, bg: 'FFE2EFDA', fg: 'FF166534' },
    { from: 23, to: 37, bg: 'FFE0F2FE', fg: 'FF0F766E' },
    { from: 38, to: 38, bg: 'FFF1F5F9', fg: 'FF334155' },
  ];
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
  for (const gs of groupStyles) {
    for (let c = gs.from; c <= gs.to; c++) {
      const cell = row1.getCell(c);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: gs.bg } };
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: gs.fg } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = thinBorder;
    }
  }

  // Row 2: Column headers
  const headers = [
    'STT', 'Đã khám', 'Mã số SV', 'Lớp', 'Ngày khám', 'Số CCCD', 'Họ và tên',
    'Ngày sinh', 'Giới tính', 'Dân tộc', 'Số điện thoại',
    'Cao (cm)', 'Nặng (kg)', 'BMI', 'Nhịp thở', 'Mạch', 'HA TT', 'HA TTr',
    'TL KK (MP)', 'TL KK (MT)', 'TL CK (MP)', 'TL CK (MT)',
    ...EXPORT_SPECIALTIES.map((s) => s.label),
    'Người cập nhật cuối',
  ];
  const row2 = ws.getRow(2);
  row2.height = 24;
  headers.forEach((h, idx) => {
    const cell = row2.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });

  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: headers.length } };

  // Text number format for MSSV, CCCD, Phone to preserve leading zeros
  ws.getColumn(3).numFmt = '@';
  ws.getColumn(6).numFmt = '@';
  ws.getColumn(11).numFmt = '@';

  // Aggregate stats for Sheet 2 while writing Sheet 1
  let examinedCount = 0;
  const dateCounts = new Map<string, number>();
  const specCounts = new Map<string, number>();
  for (const sp of EXPORT_SPECIALTIES) specCounts.set(sp.key, 0);

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.isExamined) examinedCount++;
    const dateVn = formatDateVN(r.examDate);
    if (dateVn) dateCounts.set(dateVn, (dateCounts.get(dateVn) || 0) + 1);

    const diag = (r.diagnoses && typeof r.diagnoses === 'object' ? (r.diagnoses as Record<string, string>) : {}) || {};
    const specVals = EXPORT_SPECIALTIES.map((sp) => {
      const v = String(diag[sp.key] || '').trim();
      if (v) specCounts.set(sp.key, (specCounts.get(sp.key) || 0) + 1);
      return v;
    });

    let bmiVal: number | string = '';
    if (r.heightCm && r.weightKg && r.heightCm > 50) {
      const hm = r.heightCm / 100;
      bmiVal = Number((r.weightKg / (hm * hm)).toFixed(1));
    }

    const excelRow = ws.addRow([
      r.stt ?? i + 1,
      r.isExamined ? 'x' : '',
      r.studentNo || '',
      '',
      dateVn,
      r.cccd || '',
      r.fullName || '',
      r.dob || '',
      r.gender || '',
      r.ethnicity || '',
      r.phone || '',
      r.heightCm ?? '',
      r.weightKg ?? '',
      bmiVal,
      r.respiratoryRate ?? '',
      r.pulse ?? '',
      r.bpSystolic ?? '',
      r.bpDiastolic ?? '',
      r.visionUncorrectedRight || '',
      r.visionUncorrectedLeft || '',
      r.visionCorrectedRight || '',
      r.visionCorrectedLeft || '',
      ...specVals,
      r.lastEditedBy || '',
    ]);
    excelRow.font = { name: 'Calibri', size: 10 };
    excelRow.getCell(1).alignment = { horizontal: 'center' };
    excelRow.getCell(2).alignment = { horizontal: 'center' };
    excelRow.getCell(5).alignment = { horizontal: 'center' };
    excelRow.getCell(9).alignment = { horizontal: 'center' };
    excelRow.getCell(14).alignment = { horizontal: 'center' };
    if (r.isExamined) {
      excelRow.getCell(2).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF15803D' } };
    }
  }

  // Sheet 2: Executive Summary (ThongKeTongHop)
  const wsSum = wb.addWorksheet('ThongKeTongHop');
  wsSum.columns = [
    { header: 'Chỉ tiêu thống kê', key: 'label', width: 38 },
    { header: 'Số lượng', key: 'count', width: 16 },
    { header: 'Tỷ lệ (%)', key: 'pct', width: 14 },
  ];
  wsSum.getRow(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  wsSum.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };

  const totalRows = rows.length;
  const pct = (n: number) => (totalRows > 0 ? `${((n / totalRows) * 100).toFixed(1)}%` : '0.0%');
  wsSum.addRow({ label: 'Tổng số sinh viên', count: totalRows, pct: '100.0%' });
  wsSum.addRow({ label: 'Đã khám sức khỏe (x)', count: examinedCount, pct: pct(examinedCount) });
  wsSum.addRow({ label: 'Chưa khám sức khỏe', count: totalRows - examinedCount, pct: pct(totalRows - examinedCount) });
  wsSum.addRow({ label: '', count: '', pct: '' });

  const spHdr = wsSum.addRow({ label: 'THỐNG KÊ THEO 15 CHUYÊN KHOA (CÓ MÃ BỆNH ICD-10)', count: 'Số SV', pct: 'Tỷ lệ' });
  spHdr.font = { bold: true, color: { argb: 'FF0F766E' } };
  for (const sp of EXPORT_SPECIALTIES) {
    const cnt = specCounts.get(sp.key) || 0;
    wsSum.addRow({ label: sp.label, count: cnt, pct: pct(cnt) });
  }

  if (dateCounts.size > 0) {
    wsSum.addRow({ label: '', count: '', pct: '' });
    const dtHdr = wsSum.addRow({ label: 'THỐNG KÊ THEO NGÀY KHÁM', count: 'Số SV', pct: 'Tỷ lệ' });
    dtHdr.font = { bold: true, color: { argb: 'FF1E3A5F' } };
    for (const [d, cnt] of Array.from(dateCounts.entries()).sort((a, b) => b[1] - a[1])) {
      wsSum.addRow({ label: `Ngày ${d}`, count: cnt, pct: pct(cnt) });
    }
  }

  // Dynamic filename reflecting active filters
  const statusTag = String(req.query.status || 'ALL').toUpperCase();
  const statusLabel = statusTag === 'EXAMINED' ? 'Da-kham' : statusTag === 'NOT_EXAMINED' ? 'Chua-kham' : 'Tat-ca';
  const dateTag = req.query.examDate ? `-${String(req.query.examDate).replace(/[^0-9-]/g, '')}` : '';
  const asciiName = `Kham-suc-khoe-HCMUE-${statusLabel}${dateTag}.xlsx`;
  const utf8Name = `Kham-suc-khoe-HCMUE-${statusLabel}${dateTag}.xlsx`;
  const encoded = encodeURIComponent(utf8Name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

  const buffer = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${asciiName}"; filename*=UTF-8''${encoded}`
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
  const legacyFields = [
    'height', 'weight', 'bloodPressure', 'visionWithoutGlasses', 'visionWithGlasses',
    'internalMedicine', 'surgery', 'ent', 'dental', 'dermatology', 'healthGrade',
    'conclusion', 'note', 'visionLeftUn', 'visionRightUn', 'visionLeftCor', 'visionRightCor',
  ];
  if (legacyFields.some((field) => Object.hasOwn(body, field))) {
    res.status(422).json({
      success: false,
      message: 'Ứng dụng đang gửi định dạng nhập liệu cũ. Vui lòng dùng trang Nhập liệu khám sức khỏe trên web hoặc bản Python để lưu đủ dữ liệu.',
    });
    return;
  }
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

  const nextExamDate = body.examDate !== undefined ? parseDateOnly(body.examDate) : existing.examDate;
  const nextIsExamined = body.isExamined !== undefined ? Boolean(body.isExamined) : existing.isExamined;

  // Compute exact changed fields & classify actionType (CREATED / SUPPLEMENTED / UPDATED)
  const changedFields: string[] = [];
  let addedToEmptyCount = 0;
  let modifiedExistingCount = 0;

  const trackField = (field: string, oldVal: unknown, newVal: unknown) => {
    const o = oldVal === null || oldVal === undefined ? '' : String(oldVal);
    const n = newVal === null || newVal === undefined ? '' : String(newVal);
    if (o !== n) {
      changedFields.push(field);
      if (!o && n) addedToEmptyCount++;
      else modifiedExistingCount++;
    }
  };

  if (body.isExamined !== undefined) trackField('isExamined', existing.isExamined, nextIsExamined);
  if (body.examDate !== undefined) trackField('examDate', formatDateIso(existing.examDate), formatDateIso(nextExamDate));
  if (body.cccd !== undefined) trackField('cccd', existing.cccd, toStr(body.cccd));
  if (body.dob !== undefined) trackField('dob', existing.dob, toStr(body.dob));
  if (body.gender !== undefined) trackField('gender', existing.gender, toStr(body.gender));
  if (body.ethnicity !== undefined) trackField('ethnicity', existing.ethnicity, toStr(body.ethnicity));
  if (body.phone !== undefined) trackField('phone', existing.phone, toStr(body.phone));
  if (body.heightCm !== undefined) trackField('heightCm', existing.heightCm, toNum(body.heightCm));
  if (body.weightKg !== undefined) trackField('weightKg', existing.weightKg, toNum(body.weightKg));
  if (body.respiratoryRate !== undefined) trackField('respiratoryRate', existing.respiratoryRate, toNum(body.respiratoryRate));
  if (body.pulse !== undefined) trackField('pulse', existing.pulse, toNum(body.pulse));
  if (body.bpSystolic !== undefined) trackField('bpSystolic', existing.bpSystolic, toNum(body.bpSystolic));
  if (body.bpDiastolic !== undefined) trackField('bpDiastolic', existing.bpDiastolic, toNum(body.bpDiastolic));
  if (body.visionUncorrectedRight !== undefined) trackField('visionUncorrectedRight', existing.visionUncorrectedRight, toStr(body.visionUncorrectedRight));
  if (body.visionUncorrectedLeft !== undefined) trackField('visionUncorrectedLeft', existing.visionUncorrectedLeft, toStr(body.visionUncorrectedLeft));
  if (body.visionCorrectedRight !== undefined) trackField('visionCorrectedRight', existing.visionCorrectedRight, toStr(body.visionCorrectedRight));
  if (body.visionCorrectedLeft !== undefined) trackField('visionCorrectedLeft', existing.visionCorrectedLeft, toStr(body.visionCorrectedLeft));

  if (cleanDiagnoses !== undefined) {
    const oldD = (existing.diagnoses && typeof existing.diagnoses === 'object' ? (existing.diagnoses as Record<string, string>) : {}) || {};
    const newD = cleanDiagnoses || {};
    const allKeys = new Set([...Object.keys(oldD), ...Object.keys(newD)]);
    for (const k of allKeys) {
      trackField(`diagnoses.${k}`, oldD[k] || '', newD[k] || '');
    }
  }

  let actionType: 'CREATED' | 'SUPPLEMENTED' | 'UPDATED' = 'UPDATED';
  if (!existing.isExamined && nextIsExamined) {
    actionType = 'CREATED';
  } else if (addedToEmptyCount > 0 && modifiedExistingCount === 0) {
    actionType = 'SUPPLEMENTED';
  } else {
    actionType = 'UPDATED';
  }

  // Only real Admins may link a volunteer activity; delegated students cannot select activityId
  const reqActivityId = !req.admin?.isDelegatedStudent && body.activityId ? String(body.activityId).trim() : null;
  let activityName: string | null = null;
  if (reqActivityId) {
    const act = await prisma.activity.findUnique({ where: { id: reqActivityId }, select: { name: true } });
    activityName = act?.name || null;
  }

  const actorLabel = `${req.admin!.fullName} (${req.admin!.username})`;

  const updated = await prisma.healthCheckup.update({
    where: { id },
    data: {
      ...(body.isExamined !== undefined ? { isExamined: nextIsExamined } : {}),
      ...(body.examDate !== undefined ? { examDate: nextExamDate } : {}),
      ...(body.cccd !== undefined ? { cccd: toStr(body.cccd) } : {}),
      ...(body.dob !== undefined ? { dob: toStr(body.dob) } : {}),
      ...(body.gender !== undefined ? { gender: toStr(body.gender) } : {}),
      ...(body.ethnicity !== undefined ? { ethnicity: toStr(body.ethnicity) } : {}),
      ...(body.phone !== undefined ? { phone: toStr(body.phone) } : {}),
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
      lastEditedBy: actorLabel,
      lastEditedAt: new Date(),
    },
  });

  // Keep main Student table in sync for administrative fields
  const studentSyncData: Prisma.StudentUpdateManyMutationInput = {};
  if (body.cccd !== undefined) studentSyncData.cccd = toStr(body.cccd);
  if (body.dob !== undefined) studentSyncData.dob = toStr(body.dob);
  if (body.gender !== undefined) studentSyncData.gender = toStr(body.gender);
  if (body.ethnicity !== undefined) studentSyncData.ethnicity = toStr(body.ethnicity);
  if (body.phone !== undefined) studentSyncData.phone = toStr(body.phone);
  if (Object.keys(studentSyncData).length > 0) {
    await prisma.student.updateMany({
      where: { studentNoNormalized: updated.studentNoNormalized },
      data: studentSyncData,
    }).catch(() => {});
  }

  await prisma.healthCheckupLog.create({
    data: {
      healthCheckupId: updated.id,
      studentNo: updated.studentNo,
      studentFullName: updated.fullName,
      activityId: reqActivityId,
      activityName,
      actorId: req.admin!.id,
      actorUsername: req.admin!.username,
      actorFullName: req.admin!.fullName,
      actorRole: req.admin!.role || (req.admin!.isDelegatedStudent ? 'SINH_VIEN' : 'ADMIN'),
      actionType,
      changedFields: changedFields.length > 0 ? changedFields : Prisma.DbNull,
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: `HEALTH_CHECKUP_${actionType}`,
    targetType: 'HEALTH_CHECKUP',
    targetId: id,
    newValue: {
      studentNo: updated.studentNo,
      actionType,
      activityId: reqActivityId,
      activityName,
      changedFields,
      updatedBy: actorLabel,
    },
  });

  res.json({ success: true, actionType, changedFields, data: serializeHealthRow(updated) });
});

export default router;
