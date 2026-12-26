import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { ConferenceStatus, Prisma, RfidUpdateType } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import {
  formatDateTimeVN,
  formatDateVN,
  isValidRfidUid,
  maskIdentifier,
  normalizeRfidUid,
  normalizeStudentNo,
  normalizeVietnamese,
  sanitizeSpreadsheetCell,
  sha256,
} from '../../utils/normalize';
import { VinaIdService } from '../../services/vinaid.service';
import { parseQrContent } from '../../services/qr.service';
import { SettingsService } from '../../services/settings.service';
import { recordAuditLog } from '../../services/audit.service';
import { emitToAdmin, emitToConference } from '../../sockets/socket.service';
import { isStaffPersonType, STAFF_PERSON_TYPES } from '../../middleware/auth.middleware';

export const VALID_DELEGATE_ROLES = ['VIP', 'SPEAKER', 'DELEGATE', 'ORGANIZER', 'OBSERVER'] as const;
export type DelegateRole = (typeof VALID_DELEGATE_ROLES)[number];

export const VALID_PARTICIPANT_STATUSES = ['REGISTERED', 'CHECKED_IN', 'EXCUSED', 'ABSENT'] as const;
export type ParticipantStatus = (typeof VALID_PARTICIPANT_STATUSES)[number];

const ROLE_LABELS_VN: Record<string, string> = {
  VIP: 'VIP / Đoàn Chủ tọa',
  SPEAKER: 'Khách mời / Báo cáo viên',
  DELEGATE: 'Đại biểu chính thức',
  ORGANIZER: 'Ban tổ chức',
  OBSERVER: 'Khách tham dự',
};

export interface ConferenceImportSummary {
  sheetName?: string;
  totalRows: number;
  newProfiles: number;
  existingProfiles: number;
  matchedStudents: number;
  matchedStaff: number;
  newParticipants: number;
  updatedParticipants: number;
  skippedRows: number;
  failedRows: number;
  conflictRows: number;
  seatConflicts: Array<{ row: number; personCode: string; seatCode: string; reason: string }>;
  errors: Array<{ row: number; reason: string }>;
  conflicts: Array<{ row: number; personCode: string; reason: string }>;
  warnings: Array<{ row: number; reason: string }>;
}

type DelegateRow = {
  row: number;
  code: string;
  personTypeHint: 'SINH_VIEN' | 'CAN_BO' | null;
  delegateRole: DelegateRole | null;
  department: string | null;
  position: string | null;
  cohort: string | null;
  fullName: string;
  dob: string | null;
  gender: string | null;
  cccd: string | null;
  birthplace: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  service: string | null;
  seatCode: string | null;
  notes: string | null;
};

type ConferenceStatsRow = {
  conference_id: string;
  total: bigint | number;
  checked_in: bigint | number;
  assigned_seats: bigint | number;
  staff_total: bigint | number;
  staff_checked_in: bigint | number;
  student_total: bigint | number;
  student_checked_in: bigint | number;
  vip_total: bigint | number;
  vip_checked_in: bigint | number;
  excused_count: bigint | number;
  materials_count: bigint | number;
};

const emptySummary = (): ConferenceImportSummary => ({
  totalRows: 0,
  newProfiles: 0,
  existingProfiles: 0,
  matchedStudents: 0,
  matchedStaff: 0,
  newParticipants: 0,
  updatedParticipants: 0,
  skippedRows: 0,
  failedRows: 0,
  conflictRows: 0,
  seatConflicts: [],
  errors: [],
  conflicts: [],
  warnings: [],
});

export function normalizeDelegateRole(raw?: string | null): DelegateRole {
  const clean = normalizeVietnamese(String(raw || '')).trim();
  if (!clean) return 'DELEGATE';
  if (
    clean === 'vip' ||
    clean.includes('doan chu toa') ||
    clean.includes('chu toa') ||
    clean.includes('ban giam hieu') ||
    clean.includes('lanh dao')
  ) {
    return 'VIP';
  }
  if (clean === 'speaker' || clean.includes('khach moi') || clean.includes('bao cao vien') || clean.includes('dien gia')) {
    return 'SPEAKER';
  }
  if (clean === 'organizer' || clean === 'btc' || clean.includes('ban to chuc') || clean.includes('dieu phoi')) {
    return 'ORGANIZER';
  }
  if (clean === 'observer' || clean.includes('du thinh') || clean.includes('tham du')) {
    return 'OBSERVER';
  }
  const upper = String(raw || '').trim().toUpperCase();
  if ((VALID_DELEGATE_ROLES as readonly string[]).includes(upper)) return upper as DelegateRole;
  return 'DELEGATE';
}

function cellText(value: ExcelJS.CellValue, numberFormat?: string): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && 'richText' in value && Array.isArray((value as any).richText)) {
    return (value as any).richText
      .map((r: any) => String(r?.text ?? ''))
      .join('')
      .normalize('NFC')
      .trim();
  }
  if (typeof value === 'object' && 'text' in value) return String(value.text ?? '').normalize('NFC').trim();
  if (typeof value === 'object' && 'result' in value) return String(value.result ?? '').normalize('NFC').trim();
  if (typeof value === 'number' && /^0+$/.test(numberFormat || '')) {
    return String(Math.trunc(value)).padStart(numberFormat!.length, '0');
  }
  return String(value).normalize('NFC').trim();
}

function inferPersonTypeFromCodeOrHint(code: string, hintRaw: string): 'SINH_VIEN' | 'CAN_BO' {
  const hint = normalizeVietnamese(hintRaw);
  if (hint) {
    if (hint.includes('sinh vien') || hint === 'sv' || hint.includes('hoc vien') || hint.includes('ncs')) {
      return 'SINH_VIEN';
    }
    if (
      hint.includes('can bo') ||
      hint.includes('giang vien') ||
      hint.includes('cbnv') ||
      hint === 'cb' ||
      hint === 'gv' ||
      hint.includes('nhan vien')
    ) {
      return 'CAN_BO';
    }
  }
  const clean = code.trim();
  const norm = normalizeStudentNo(clean);
  if (/^\d{2}\.\d{2}\.\d{3}\.\d{3}$/.test(clean) || /^(4[0-9]|5[0-9]|6[0-9])\d{8}$/.test(norm)) {
    return 'SINH_VIEN';
  }
  return 'CAN_BO';
}

function inferCohortFromMssv(code: string): string | null {
  const norm = normalizeStudentNo(code);
  const m = norm.match(/^(4[0-9]|5[0-9]|6[0-9])\d{8}$/);
  return m ? `K${m[1]}` : null;
}

function findHeaderInSheet(sheet: ExcelJS.Worksheet): { headerRow: number; columns: Map<string, number> } | null {
  let headerRow = 0;
  const columns = new Map<string, number>();
  sheet.eachRow((row, rowNumber) => {
    if (headerRow || rowNumber > 40) return;
    const values = row.values as ExcelJS.CellValue[];
    const found = new Map<string, number>();
    for (let c = 1; c < values.length; c++) {
      const label = normalizeVietnamese(cellText(values[c])).replace(/\s+/g, ' ');
      if (label) found.set(label, c);
    }
    const hasCode =
      found.has('ma cbnv') ||
      found.has('ma cbnv / mssv') ||
      found.has('mssv / ma cb') ||
      found.has('mssv / ma cbnv') ||
      found.has('ma can bo') ||
      found.has('ma cb') ||
      found.has('ma nhan vien') ||
      found.has('ma dinh danh') ||
      found.has('mssv') ||
      found.has('ma so sv') ||
      found.has('ma sinh vien');
    const hasName = found.has('ho ten') || found.has('ho va ten');
    if (hasCode && hasName) {
      headerRow = rowNumber;
      for (const [label, col] of found) columns.set(label, col);
    }
  });
  return headerRow ? { headerRow, columns } : null;
}

export async function parseConferenceWorkbook(buffer: Buffer): Promise<{
  sheetName: string;
  rows: DelegateRow[];
  warnings: ConferenceImportSummary['warnings'];
  totalRows: number;
  failedRows: number;
}> {
  const workbook = new ExcelJS.Workbook();
  const summary = emptySummary();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

  let sheet: ExcelJS.Worksheet | undefined =
    workbook.getWorksheet('Danh sach dai bieu') || workbook.getWorksheet('Giang vien - CBNV');
  let headerInfo = sheet ? findHeaderInSheet(sheet) : null;

  if (!sheet || !headerInfo) {
    for (const ws of workbook.worksheets) {
      const found = findHeaderInSheet(ws);
      if (found) {
        sheet = ws;
        headerInfo = found;
        break;
      }
    }
  }

  if (!sheet) throw new Error('Không tìm thấy sheet dữ liệu hợp lệ (cần cột Mã định danh / MSSV / Mã CBNV và Họ tên)');
  if (!headerInfo) throw new Error('Không tìm thấy dòng tiêu đề có cột Mã định danh (Mã CBNV/MSSV) và Họ tên');

  const { headerRow, columns } = headerInfo;
  const colOf = (...labels: string[]) => {
    for (const label of labels) {
      const idx = columns.get(normalizeVietnamese(label).replace(/\s+/g, ' '));
      if (idx) return idx;
    }
    return 0;
  };

  const rows: DelegateRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const get = (...labels: string[]) => {
      const colIdx = colOf(...labels);
      if (!colIdx) return '';
      const cell = row.getCell(colIdx);
      return cellText(cell.value, cell.numFmt);
    };
    const code = get(
      'Mã CBNV / MSSV',
      'MSSV / Mã CB',
      'MSSV / Mã CBNV',
      'Mã định danh',
      'Mã CBNV',
      'Mã cán bộ',
      'Mã CB',
      'MSSV',
      'Mã số SV',
      'Mã sinh viên',
      'Mã nhân viên'
    );
    const fullName = get('Họ và tên', 'Họ tên');
    if (!code && !fullName) return;
    summary.totalRows++;
    if (!code || !fullName) {
      summary.failedRows++;
      summary.warnings.push({ row: rowNumber, reason: 'Thiếu Mã định danh (Mã CBNV/MSSV) hoặc Họ tên' });
      return;
    }
    const dob = get('Ngày sinh');
    if (dob && (/\b(?:30|31)\/02\b|\b29\/02\/(?!\d{4})/.test(dob) || /\/30(?:5[0-9]|[6-9]\d)\b/.test(dob))) {
      summary.warnings.push({ row: rowNumber, reason: `Ngày sinh bất thường được giữ nguyên dạng văn bản: ${dob}` });
    } else if (dob && /\d{4}/.test(dob) && Number(dob.slice(-4)) > new Date().getFullYear() + 1) {
      summary.warnings.push({ row: rowNumber, reason: `Ngày sinh bất thường được giữ nguyên dạng văn bản: ${dob}` });
    }

    const typeRaw = get('Đối tượng', 'Loại đối tượng', 'Loại', 'Phân loại');
    const personTypeHint = typeRaw ? inferPersonTypeFromCodeOrHint(code, typeRaw) : null;
    const roleRaw = get('Vai trò', 'Vai trò đại biểu', 'Vai trò (VIP/Đại biểu)', 'Nhóm đại biểu');
    const delegateRole = roleRaw ? normalizeDelegateRole(roleRaw) : null;
    const rawSeat = get('Vị trí ngồi', 'Mã ghế', 'Số ghế', 'Ghế');

    rows.push({
      row: rowNumber,
      code,
      personTypeHint,
      delegateRole,
      department: get('Phòng ban/Bộ phận', 'Đơn vị / Khoa / Phòng ban', 'Đơn vị / Phòng ban', 'Khoa / Đơn vị', 'Đơn vị', 'Khoa', 'Phòng ban') || null,
      position: get('Chức danh / Khóa', 'Chức danh', 'Chức vụ') || null,
      cohort: get('Khóa', 'Lớp') || null,
      fullName,
      dob: dob || null,
      gender: get('Giới tính') || null,
      cccd: get('Số CCCD', 'CCCD', 'CMND') || null,
      birthplace: get('Nơi sinh') || null,
      address: get('Địa chỉ') || null,
      phone: get('Số điện thoại', 'SĐT', 'Điện thoại') || null,
      email: get('Email') || null,
      service: get('Đăng ký dịch vụ') || null,
      seatCode: rawSeat ? rawSeat.toUpperCase() : null,
      notes: get('Ghi chú', 'Ghi chú đại biểu', 'Note') || null,
    });
  });

  return {
    sheetName: sheet.name,
    rows,
    warnings: summary.warnings,
    totalRows: summary.totalRows,
    failedRows: summary.failedRows,
  };
}

async function resolveAdminActorId(tx: Prisma.TransactionClient, actorId?: string | null): Promise<string | null> {
  if (!actorId) return null;
  const admin = await tx.admin.findUnique({ where: { id: actorId }, select: { id: true } });
  return admin ? admin.id : null;
}

function parseConferenceStats(row?: ConferenceStatsRow) {
  return {
    totalParticipants: Number(row?.total || 0),
    checkedInCount: Number(row?.checked_in || 0),
    assignedSeatsCount: Number(row?.assigned_seats || 0),
    staffTotal: Number(row?.staff_total || 0),
    staffCheckedIn: Number(row?.staff_checked_in || 0),
    studentTotal: Number(row?.student_total || 0),
    studentCheckedIn: Number(row?.student_checked_in || 0),
    vipTotal: Number(row?.vip_total || 0),
    vipCheckedIn: Number(row?.vip_checked_in || 0),
    excusedCount: Number(row?.excused_count || 0),
    materialsCount: Number(row?.materials_count || 0),
  };
}

function sanitizeConferenceSettings(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof src.welcomeTitle === 'string') out.welcomeTitle = src.welcomeTitle.trim().slice(0, 160);
  if (typeof src.welcomeSubtitle === 'string') out.welcomeSubtitle = src.welcomeSubtitle.trim().slice(0, 200);
  if (typeof src.stageLabel === 'string') out.stageLabel = src.stageLabel.trim().slice(0, 120);
  if (typeof src.enablePublicSeatLookup === 'boolean') out.enablePublicSeatLookup = src.enablePublicSeatLookup;
  if (typeof src.allowWalkIn === 'boolean') out.allowWalkIn = src.allowWalkIn;
  if (typeof src.trackMaterials === 'boolean') out.trackMaterials = src.trackMaterials;
  if (typeof src.showLookupQrOnLive === 'boolean') out.showLookupQrOnLive = src.showLookupQrOnLive;
  return out;
}

export class ConferenceService {
  private static async fetchConferenceStatsMap(conferenceIds?: string[]): Promise<Map<string, ReturnType<typeof parseConferenceStats>>> {
    if (conferenceIds && conferenceIds.length === 0) return new Map();
    const rows = conferenceIds
      ? await prisma.$queryRaw<ConferenceStatsRow[]>`
          SELECT
            cp.conference_id,
            COUNT(*)::bigint AS total,
            COUNT(*) FILTER (WHERE cp.checked_in_at IS NOT NULL)::bigint AS checked_in,
            COUNT(*) FILTER (WHERE cp.seat_code IS NOT NULL AND BTRIM(cp.seat_code) <> '')::bigint AS assigned_seats,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) IN ('CAN_BO', 'GIANG_VIEN_CBNV'))::bigint AS staff_total,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) IN ('CAN_BO', 'GIANG_VIEN_CBNV') AND cp.checked_in_at IS NOT NULL)::bigint AS staff_checked_in,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) NOT IN ('CAN_BO', 'GIANG_VIEN_CBNV'))::bigint AS student_total,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) NOT IN ('CAN_BO', 'GIANG_VIEN_CBNV') AND cp.checked_in_at IS NOT NULL)::bigint AS student_checked_in,
            COUNT(*) FILTER (WHERE UPPER(cp.delegate_role) = 'VIP')::bigint AS vip_total,
            COUNT(*) FILTER (WHERE UPPER(cp.delegate_role) = 'VIP' AND cp.checked_in_at IS NOT NULL)::bigint AS vip_checked_in,
            COUNT(*) FILTER (WHERE UPPER(cp.status) = 'EXCUSED' AND cp.checked_in_at IS NULL)::bigint AS excused_count,
            COUNT(*) FILTER (WHERE cp.materials_received = TRUE)::bigint AS materials_count
          FROM conference_participants cp
          JOIN students s ON s.id = cp.student_id
          WHERE cp.conference_id IN (${Prisma.join(conferenceIds)})
          GROUP BY cp.conference_id
        `
      : await prisma.$queryRaw<ConferenceStatsRow[]>`
          SELECT
            cp.conference_id,
            COUNT(*)::bigint AS total,
            COUNT(*) FILTER (WHERE cp.checked_in_at IS NOT NULL)::bigint AS checked_in,
            COUNT(*) FILTER (WHERE cp.seat_code IS NOT NULL AND BTRIM(cp.seat_code) <> '')::bigint AS assigned_seats,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) IN ('CAN_BO', 'GIANG_VIEN_CBNV'))::bigint AS staff_total,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) IN ('CAN_BO', 'GIANG_VIEN_CBNV') AND cp.checked_in_at IS NOT NULL)::bigint AS staff_checked_in,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) NOT IN ('CAN_BO', 'GIANG_VIEN_CBNV'))::bigint AS student_total,
            COUNT(*) FILTER (WHERE UPPER(s.person_type) NOT IN ('CAN_BO', 'GIANG_VIEN_CBNV') AND cp.checked_in_at IS NOT NULL)::bigint AS student_checked_in,
            COUNT(*) FILTER (WHERE UPPER(cp.delegate_role) = 'VIP')::bigint AS vip_total,
            COUNT(*) FILTER (WHERE UPPER(cp.delegate_role) = 'VIP' AND cp.checked_in_at IS NOT NULL)::bigint AS vip_checked_in,
            COUNT(*) FILTER (WHERE UPPER(cp.status) = 'EXCUSED' AND cp.checked_in_at IS NULL)::bigint AS excused_count,
            COUNT(*) FILTER (WHERE cp.materials_received = TRUE)::bigint AS materials_count
          FROM conference_participants cp
          JOIN students s ON s.id = cp.student_id
          GROUP BY cp.conference_id
        `;

    const map = new Map<string, ReturnType<typeof parseConferenceStats>>();
    for (const r of rows) {
      map.set(r.conference_id, parseConferenceStats(r));
    }
    return map;
  }

  static async list() {
    const [conferences, statsMap] = await Promise.all([
      prisma.conference.findMany({
        orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          _count: { select: { participants: true, attendanceEvents: true } },
        },
      }),
      this.fetchConferenceStatsMap(),
    ]);

    return conferences.map((c) => {
      const stats = statsMap.get(c.id) || parseConferenceStats();
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        eventDate: c.eventDate,
        startTime: c.startTime,
        endTime: c.endTime,
        location: c.location,
        status: c.status,
        settings: c.settings,
        hasSeatMapConfig: Boolean(c.seatMapConfig),
        hasLiveDisplayToken: Boolean(c.liveDisplayToken),
        createdBy: c.createdBy,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        _count: c._count,
        ...stats,
      };
    });
  }

  static async get(id: string, includeSecretToken = false) {
    const [c, statsMap] = await Promise.all([
      prisma.conference.findUnique({
        where: { id },
        include: {
          _count: { select: { participants: true, attendanceEvents: true } },
        },
      }),
      this.fetchConferenceStatsMap([id]),
    ]);
    if (!c) return null;
    const stats = statsMap.get(c.id) || parseConferenceStats();
    return {
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      eventDate: c.eventDate,
      startTime: c.startTime,
      endTime: c.endTime,
      location: c.location,
      status: c.status,
      settings: c.settings,
      seatMapConfig: c.seatMapConfig,
      hasLiveDisplayToken: Boolean(c.liveDisplayToken),
      ...(includeSecretToken ? { liveDisplayToken: c.liveDisplayToken } : {}),
      createdBy: c.createdBy,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      _count: c._count,
      ...stats,
    };
  }

  static async create(
    data: {
      code: string;
      name: string;
      description?: string | null;
      eventDate?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      location?: string | null;
      status?: ConferenceStatus;
      settings?: unknown;
      seatMapConfig?: unknown;
    },
    actorId: string
  ) {
    const trimmedCode = data.code.trim();
    const existing = await prisma.conference.findUnique({ where: { code: trimmedCode } });
    if (existing) {
      const err: any = new Error(`Mã Hội nghị "${trimmedCode}" đã tồn tại`);
      err.httpStatus = 409;
      throw err;
    }
    const cleanSettings = sanitizeConferenceSettings(data.settings);
    const conference = await prisma.conference.create({
      data: {
        code: trimmedCode,
        name: data.name.trim(),
        description: data.description?.trim() || null,
        location: data.location?.trim() || null,
        eventDate: data.eventDate ? new Date(data.eventDate) : null,
        startTime: data.startTime?.trim() || null,
        endTime: data.endTime?.trim() || null,
        status: data.status || 'DRAFT',
        ...(cleanSettings ? { settings: cleanSettings as Prisma.InputJsonValue } : {}),
        ...(data.seatMapConfig !== undefined
          ? { seatMapConfig: data.seatMapConfig === null ? Prisma.JsonNull : (data.seatMapConfig as Prisma.InputJsonValue) }
          : {}),
        createdBy: actorId,
      },
    });
    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_CREATED',
      targetType: 'Conference',
      targetId: conference.id,
      newValue: {
        code: conference.code,
        name: conference.name,
        eventDate: conference.eventDate?.toISOString() || null,
        startTime: conference.startTime,
        endTime: conference.endTime,
        location: conference.location,
        status: conference.status,
      },
    });
    emitToAdmin('conference:created', { conferenceId: conference.id });
    return conference;
  }

  static async update(
    id: string,
    data: {
      code?: string;
      name?: string;
      description?: string | null;
      eventDate?: string | null;
      startTime?: string | null;
      endTime?: string | null;
      location?: string | null;
      status?: ConferenceStatus;
      settings?: unknown;
    },
    actorId: string
  ) {
    const existing = await prisma.conference.findUnique({ where: { id } });
    if (!existing) return null;

    if (data.code !== undefined) {
      const nextCode = data.code.trim();
      if (!nextCode) {
        const err: any = new Error('Mã Hội nghị không được để trống');
        err.httpStatus = 400;
        throw err;
      }
      if (nextCode !== existing.code) {
        const conflict = await prisma.conference.findUnique({ where: { code: nextCode } });
        if (conflict) {
          const err: any = new Error(`Mã Hội nghị "${nextCode}" đã tồn tại`);
          err.httpStatus = 409;
          throw err;
        }
      }
    }

    const cleanSettings = sanitizeConferenceSettings(data.settings);
    const mergedSettings = cleanSettings
      ? {
          ...((existing.settings && typeof existing.settings === 'object' ? existing.settings : {}) as Record<string, unknown>),
          ...cleanSettings,
        }
      : undefined;

    const updated = await prisma.conference.update({
      where: { id },
      data: {
        ...(data.code !== undefined ? { code: data.code.trim() } : {}),
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.location !== undefined ? { location: data.location?.trim() || null } : {}),
        ...(data.eventDate !== undefined ? { eventDate: data.eventDate ? new Date(data.eventDate) : null } : {}),
        ...(data.startTime !== undefined ? { startTime: data.startTime?.trim() || null } : {}),
        ...(data.endTime !== undefined ? { endTime: data.endTime?.trim() || null } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(mergedSettings !== undefined ? { settings: mergedSettings as Prisma.InputJsonValue } : {}),
      },
    });

    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_UPDATED',
      targetType: 'Conference',
      targetId: id,
      oldValue: {
        code: existing.code,
        name: existing.name,
        location: existing.location,
        status: existing.status,
      },
      newValue: {
        code: updated.code,
        name: updated.name,
        location: updated.location,
        status: updated.status,
      },
    });
    emitToConference(id, 'conference:updated', { conferenceId: id, status: updated.status });
    return updated;
  }

  static async clone(
    sourceId: string,
    opts: {
      code: string;
      name: string;
      eventDate?: string | null;
      copyParticipants?: boolean;
      copySeats?: boolean;
    },
    actorId: string
  ) {
    const source = await prisma.conference.findUnique({ where: { id: sourceId } });
    if (!source) return null;

    const trimmedCode = opts.code.trim();
    const conflict = await prisma.conference.findUnique({ where: { code: trimmedCode } });
    if (conflict) {
      const err: any = new Error(`Mã Hội nghị "${trimmedCode}" đã tồn tại`);
      err.httpStatus = 409;
      throw err;
    }

    const created = await prisma.$transaction(async (tx) => {
      const conf = await tx.conference.create({
        data: {
          code: trimmedCode,
          name: opts.name.trim(),
          description: source.description,
          location: source.location,
          eventDate: opts.eventDate ? new Date(opts.eventDate) : source.eventDate,
          startTime: source.startTime,
          endTime: source.endTime,
          status: 'DRAFT',
          settings: source.settings === null ? Prisma.JsonNull : (source.settings as Prisma.InputJsonValue),
          seatMapConfig: source.seatMapConfig === null ? Prisma.JsonNull : (source.seatMapConfig as Prisma.InputJsonValue),
          createdBy: actorId,
        },
      });

      let copiedParticipants = 0;
      if (opts.copyParticipants) {
        const srcParticipants = await tx.conferenceParticipant.findMany({
          where: { conferenceId: sourceId },
          select: {
            studentId: true,
            employeeCodeSnapshot: true,
            fullNameSnapshot: true,
            departmentSnapshot: true,
            positionSnapshot: true,
            delegateRole: true,
            seatCode: true,
            notes: true,
          },
        });
        if (srcParticipants.length > 0) {
          await tx.conferenceParticipant.createMany({
            data: srcParticipants.map((p) => ({
              conferenceId: conf.id,
              studentId: p.studentId,
              employeeCodeSnapshot: p.employeeCodeSnapshot,
              fullNameSnapshot: p.fullNameSnapshot,
              departmentSnapshot: p.departmentSnapshot,
              positionSnapshot: p.positionSnapshot,
              delegateRole: p.delegateRole,
              seatCode: opts.copySeats ? p.seatCode : null,
              notes: p.notes,
              status: 'REGISTERED',
            })),
            skipDuplicates: true,
          });
          copiedParticipants = srcParticipants.length;
        }
      }

      return { conference: conf, copiedParticipants };
    });

    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_CREATED',
      targetType: 'Conference',
      targetId: created.conference.id,
      newValue: {
        clonedFrom: source.code,
        code: created.conference.code,
        name: created.conference.name,
        copiedParticipants: created.copiedParticipants,
      },
    });
    emitToAdmin('conference:created', { conferenceId: created.conference.id });
    return created;
  }

  static async updateSeatMap(id: string, seatMapConfig: unknown, actorId: string) {
    const existing = await prisma.conference.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return null;

    const updated = await prisma.conference.update({
      where: { id },
      data: {
        seatMapConfig:
          seatMapConfig === null || seatMapConfig === undefined
            ? Prisma.JsonNull
            : (seatMapConfig as Prisma.InputJsonValue),
      },
      select: { id: true, seatMapConfig: true },
    });

    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_SEAT_MAP_UPDATED',
      targetType: 'Conference',
      targetId: id,
      newValue: { configured: Boolean(seatMapConfig) },
    });
    emitToConference(id, 'conference:seats_updated', { conferenceId: id, seatMapChanged: true });
    return updated;
  }

  static async generateLiveDisplayToken(id: string, actorId: string) {
    const existing = await prisma.conference.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return null;
    const token = crypto.randomBytes(24).toString('base64url');
    const updated = await prisma.conference.update({
      where: { id },
      data: { liveDisplayToken: token },
      select: { id: true, liveDisplayToken: true },
    });
    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_LIVE_TOKEN_UPDATED',
      targetType: 'Conference',
      targetId: id,
      newValue: { enabled: true },
    });
    return updated.liveDisplayToken;
  }

  static async revokeLiveDisplayToken(id: string, actorId: string) {
    const existing = await prisma.conference.findUnique({ where: { id }, select: { id: true } });
    if (!existing) return null;
    await prisma.conference.update({
      where: { id },
      data: { liveDisplayToken: null },
    });
    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_LIVE_TOKEN_UPDATED',
      targetType: 'Conference',
      targetId: id,
      newValue: { enabled: false },
    });
    return true;
  }

  static async updateStatus(id: string, status: ConferenceStatus, actorId: string) {
    const conference = await prisma.conference.update({ where: { id }, data: { status } });
    await recordAuditLog({
      adminId: actorId,
      action: `CONFERENCE_${status}`,
      targetType: 'Conference',
      targetId: id,
      newValue: { status },
    });
    emitToConference(
      id,
      status === 'OPEN' ? 'conference:opened' : status === 'CLOSED' ? 'conference:closed' : 'conference:updated',
      { conferenceId: id, status }
    );
    return conference;
  }

  static async remove(id: string, actorId: string) {
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.conference.findUnique({
        where: { id },
        include: { _count: { select: { participants: true, attendanceEvents: true } } },
      });
      if (!existing) return null;
      await tx.conference.delete({ where: { id } });
      return {
        id: existing.id,
        code: existing.code,
        name: existing.name,
        status: existing.status,
        participantsDeleted: existing._count.participants,
        eventsDeleted: existing._count.attendanceEvents,
      };
    });
    if (deleted) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_DELETED',
        targetType: 'Conference',
        targetId: id,
        oldValue: deleted,
      });
      emitToConference(id, 'conference:deleted', { conferenceId: id });
    }
    return deleted;
  }

  /**
   * High-speed Batched Mixed Conference Excel Import:
   * - Supports BOTH Cán bộ/GV and Sinh viên in the same workbook
   * - Preloads all existing profiles & conference participants in 2 bulk queries (instead of N*3 roundtrips!)
   * - Detects duplicate seat codes inside workbook & against existing participants
   * - Supports Vai trò (VIP / Khách mời / Đại biểu / Ban tổ chức) and Ghi chú
   * - Strictly omits/blocks dob, cccd, phone, email for all Staff profiles
   */
  static async importParticipants(id: string, buffer: Buffer, options: { dryRun: boolean; adminId: string; fileName: string }) {
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) {
      const err: any = new Error('Không tìm thấy Hội nghị');
      err.httpStatus = 404;
      throw err;
    }
    const parsed = await parseConferenceWorkbook(buffer);
    const summary = emptySummary();
    summary.sheetName = parsed.sheetName;
    summary.totalRows = parsed.totalRows;
    summary.failedRows = parsed.failedRows;
    summary.warnings = [...parsed.warnings];

    const resolvedAdminId = await prisma.admin
      .findUnique({ where: { id: options.adminId }, select: { id: true } })
      .then((a) => a?.id ?? null);

    // Deduplicate rows by normalized code while keeping order
    const seen = new Set<string>();
    const uniqueRows: Array<DelegateRow & { normalizedCode: string }> = [];
    for (const row of parsed.rows) {
      const normalizedCode = normalizeStudentNo(row.code);
      if (seen.has(normalizedCode)) {
        summary.skippedRows++;
        continue;
      }
      seen.add(normalizedCode);
      uniqueRows.push({ ...row, normalizedCode });
    }

    // Bulk preload existing students + existing conference participants in just 2 queries
    const allNormCodes = uniqueRows.map((r) => r.normalizedCode);
    const [existingStudents, existingParticipants] = await Promise.all([
      allNormCodes.length
        ? prisma.student.findMany({ where: { studentNoNormalized: { in: allNormCodes } } })
        : Promise.resolve([]),
      prisma.conferenceParticipant.findMany({
        where: { conferenceId: id },
        select: { id: true, studentId: true, seatCode: true, employeeCodeSnapshot: true, fullNameSnapshot: true },
      }),
    ]);

    const studentByNorm = new Map(existingStudents.map((s) => [s.studentNoNormalized, s]));
    const participantByStudentId = new Map(existingParticipants.map((p) => [p.studentId, p]));
    const existingSeatOwner = new Map<string, { studentId: string; code: string; name: string }>();
    for (const ep of existingParticipants) {
      if (ep.seatCode && ep.seatCode.trim()) {
        existingSeatOwner.set(ep.seatCode.trim().toUpperCase(), {
          studentId: ep.studentId,
          code: ep.employeeCodeSnapshot || '',
          name: ep.fullNameSnapshot || '',
        });
      }
    }

    const fileSeatOwner = new Map<string, { row: number; code: string }>();
    const toCreateStudents: Prisma.StudentCreateManyInput[] = [];
    const existingProfilePatches: Array<{ id: string; data: Prisma.StudentUpdateInput }> = [];
    const newParticipantRows: Array<{
      studentNorm: string;
      studentId?: string;
      code: string;
      fullName: string;
      department: string | null;
      position: string | null;
      delegateRole: DelegateRole;
      seatCode: string | null;
      notes: string | null;
    }> = [];
    const updateParticipantRows: Array<{
      participantId: string;
      data: Prisma.ConferenceParticipantUpdateInput;
    }> = [];

    for (const row of uniqueRows) {
      const existing = studentByNorm.get(row.normalizedCode);

      // Seat collision detection (within file + against existing conference seats)
      if (row.seatCode) {
        const seatKey = row.seatCode.trim().toUpperCase();
        const prevInFile = fileSeatOwner.get(seatKey);
        if (prevInFile) {
          summary.seatConflicts.push({
            row: row.row,
            personCode: row.code,
            seatCode: seatKey,
            reason: `Trùng ghế ${seatKey} với dòng ${prevInFile.row} (${prevInFile.code}) trong cùng file`,
          });
          summary.warnings.push({
            row: row.row,
            reason: `Trùng mã ghế ${seatKey} với dòng ${prevInFile.row} (${prevInFile.code})`,
          });
        } else {
          fileSeatOwner.set(seatKey, { row: row.row, code: row.code });
          const existingHolder = existingSeatOwner.get(seatKey);
          if (existingHolder && (!existing || existingHolder.studentId !== existing.id)) {
            summary.seatConflicts.push({
              row: row.row,
              personCode: row.code,
              seatCode: seatKey,
              reason: `Ghế ${seatKey} đang được gán cho ${existingHolder.name} (${existingHolder.code})`,
            });
            summary.warnings.push({
              row: row.row,
              reason: `Ghế ${seatKey} đang được gán cho ${existingHolder.name} (${existingHolder.code})`,
            });
          }
        }
      }

      if (existing) {
        summary.existingProfiles++;
        const isExistingStaff = isStaffPersonType(existing.personType);
        if (isExistingStaff) summary.matchedStaff++;
        else summary.matchedStudents++;

        const existingParticipant = participantByStudentId.get(existing.id);
        if (!existingParticipant) summary.newParticipants++;
        else summary.updatedParticipants++;

        if (!options.dryRun) {
          const updateData: Prisma.StudentUpdateInput = {};
          if (!existing.department && row.department) updateData.department = row.department;
          if (!existing.position && row.position && isExistingStaff) updateData.position = row.position;
          if (!existing.gender && row.gender) updateData.gender = row.gender;
          if (!existing.birthplace && row.birthplace) updateData.birthplace = row.birthplace;
          if (!existing.address && row.address) updateData.address = row.address;
          if (!existing.serviceRegistration && row.service) updateData.serviceRegistration = row.service;
          if (!isExistingStaff) {
            if (!existing.dob && row.dob) updateData.dob = row.dob;
            if (!existing.cccd && row.cccd) updateData.cccd = row.cccd;
            if (!existing.email && row.email) updateData.email = row.email;
            if (!existing.phone && row.phone) updateData.phone = row.phone;
          }
          if (Object.keys(updateData).length > 0) {
            existingProfilePatches.push({ id: existing.id, data: updateData });
          }

          const snapshotPos =
            row.position || (isExistingStaff ? existing.position : existing.cohort ? `Sinh viên ${existing.cohort}` : 'Sinh viên');

          if (existingParticipant) {
            updateParticipantRows.push({
              participantId: existingParticipant.id,
              data: {
                employeeCodeSnapshot: existing.studentNo,
                fullNameSnapshot: existing.fullName,
                departmentSnapshot: row.department || existing.department,
                positionSnapshot: snapshotPos,
                ...(row.delegateRole ? { delegateRole: row.delegateRole } : {}),
                ...(row.seatCode ? { seatCode: row.seatCode } : {}),
                ...(row.notes ? { notes: row.notes } : {}),
              },
            });
          } else {
            newParticipantRows.push({
              studentNorm: row.normalizedCode,
              studentId: existing.id,
              code: existing.studentNo,
              fullName: existing.fullName,
              department: row.department || existing.department,
              position: snapshotPos,
              delegateRole: row.delegateRole || 'DELEGATE',
              seatCode: row.seatCode || null,
              notes: row.notes || null,
            });
          }
        }
      } else {
        const inferredType = row.personTypeHint || inferPersonTypeFromCodeOrHint(row.code, '');
        const cohort = inferredType === 'SINH_VIEN' ? row.cohort || inferCohortFromMssv(row.code) : null;
        summary.newProfiles++;
        summary.newParticipants++;
        if (inferredType === 'SINH_VIEN') summary.matchedStudents++;
        else summary.matchedStaff++;

        if (!options.dryRun) {
          const isNewStaff = isStaffPersonType(inferredType);
          toCreateStudents.push({
            studentNo: row.code,
            studentNoNormalized: row.normalizedCode,
            fullName: row.fullName,
            fullNameNormalized: normalizeVietnamese(row.fullName),
            department: row.department,
            position: isNewStaff ? row.position : null,
            cohort,
            dob: isNewStaff ? null : row.dob,
            gender: row.gender,
            cccd: isNewStaff ? null : row.cccd,
            birthplace: row.birthplace,
            address: row.address,
            email: isNewStaff ? null : row.email,
            phone: isNewStaff ? null : row.phone,
            serviceRegistration: row.service,
            personType: inferredType,
          });
          newParticipantRows.push({
            studentNorm: row.normalizedCode,
            code: row.code,
            fullName: row.fullName,
            department: row.department,
            position: row.position || (cohort ? `Sinh viên ${cohort}` : null),
            delegateRole: row.delegateRole || 'DELEGATE',
            seatCode: row.seatCode || null,
            notes: row.notes || null,
          });
        }
      }
    }

    if (!options.dryRun) {
      // 1. Batch-create new student/staff profiles
      if (toCreateStudents.length > 0) {
        await prisma.student.createMany({ data: toCreateStudents, skipDuplicates: true });
        const freshlyCreated = await prisma.student.findMany({
          where: { studentNoNormalized: { in: toCreateStudents.map((s) => s.studentNoNormalized) } },
          select: { id: true, studentNoNormalized: true },
        });
        for (const s of freshlyCreated) studentByNorm.set(s.studentNoNormalized, s as any);
      }

      // 2. Patch missing fields on existing profiles in small parallel batches
      for (let i = 0; i < existingProfilePatches.length; i += 50) {
        const batch = existingProfilePatches.slice(i, i + 50);
        await prisma.$transaction(batch.map((p) => prisma.student.update({ where: { id: p.id }, data: p.data })));
      }

      // 3. Batch-insert all new ConferenceParticipants
      const participantCreatePayload: Prisma.ConferenceParticipantCreateManyInput[] = [];
      for (const np of newParticipantRows) {
        const sid = np.studentId || studentByNorm.get(np.studentNorm)?.id;
        if (!sid) continue;
        participantCreatePayload.push({
          conferenceId: id,
          studentId: sid,
          employeeCodeSnapshot: np.code,
          fullNameSnapshot: np.fullName,
          departmentSnapshot: np.department,
          positionSnapshot: np.position,
          delegateRole: np.delegateRole,
          seatCode: np.seatCode,
          notes: np.notes,
        });
      }
      if (participantCreatePayload.length > 0) {
        await prisma.conferenceParticipant.createMany({
          data: participantCreatePayload,
          skipDuplicates: true,
        });
      }

      // 4. Update existing ConferenceParticipants in transactions of 80
      for (let i = 0; i < updateParticipantRows.length; i += 80) {
        const batch = updateParticipantRows.slice(i, i + 80);
        await prisma.$transaction(
          batch.map((u) => prisma.conferenceParticipant.update({ where: { id: u.participantId }, data: u.data }))
        );
      }

      await prisma.importLog.create({
        data: {
          fileName: options.fileName,
          sheetName: parsed.sheetName,
          source: 'CONFERENCE_EXCEL',
          totalRows: summary.totalRows,
          insertedRows: summary.newProfiles,
          updatedRows: summary.existingProfiles,
          conflictRows: summary.conflictRows + summary.seatConflicts.length,
          failedRows: summary.failedRows,
          skippedRows: summary.skippedRows,
          importedBy: resolvedAdminId,
          details: {
            matchedStudents: summary.matchedStudents,
            matchedStaff: summary.matchedStaff,
            seatConflicts: summary.seatConflicts.slice(0, 100),
            conflicts: summary.conflicts.slice(0, 100),
            warnings: summary.warnings.slice(0, 100),
          },
        },
      });
      await recordAuditLog({
        adminId: options.adminId,
        action: 'CONFERENCE_IMPORT',
        targetType: 'Conference',
        targetId: id,
        newValue: {
          sheetName: summary.sheetName,
          totalRows: summary.totalRows,
          newParticipants: summary.newParticipants,
          updatedParticipants: summary.updatedParticipants,
          matchedStaff: summary.matchedStaff,
          matchedStudents: summary.matchedStudents,
        },
      });
      emitToConference(id, 'conference:participants_updated', { conferenceId: id });
    }
    return summary;
  }

  static async participants(
    id: string,
    search = '',
    filter?: { status?: string; department?: string; personType?: string; delegateRole?: string; materials?: string }
  ) {
    const q = search.trim();
    const where: Prisma.ConferenceParticipantWhereInput = { conferenceId: id };
    if (filter?.status === 'CHECKED_IN') where.checkedInAt = { not: null };
    else if (filter?.status === 'NOT_CHECKED_IN') where.checkedInAt = null;
    else if (filter?.status === 'EXCUSED') {
      where.checkedInAt = null;
      where.status = 'EXCUSED';
    } else if (filter?.status === 'ABSENT') {
      where.checkedInAt = null;
      where.status = 'ABSENT';
    }
    if (filter?.department) where.departmentSnapshot = filter.department;
    if (filter?.delegateRole && (VALID_DELEGATE_ROLES as readonly string[]).includes(filter.delegateRole.toUpperCase())) {
      where.delegateRole = filter.delegateRole.toUpperCase();
    }
    if (filter?.materials === 'RECEIVED') where.materialsReceived = true;
    else if (filter?.materials === 'NOT_RECEIVED') where.materialsReceived = false;

    if (filter?.personType === 'CAN_BO') {
      where.student = { personType: { in: [...STAFF_PERSON_TYPES] } };
    } else if (filter?.personType === 'SINH_VIEN') {
      where.student = { personType: 'SINH_VIEN' };
    }
    if (q) {
      const normCode = normalizeStudentNo(q);
      const normName = normalizeVietnamese(q);
      where.OR = [
        { employeeCodeSnapshot: { contains: q, mode: 'insensitive' } },
        { fullNameSnapshot: { contains: q, mode: 'insensitive' } },
        { departmentSnapshot: { contains: q, mode: 'insensitive' } },
        { positionSnapshot: { contains: q, mode: 'insensitive' } },
        { seatCode: { contains: q, mode: 'insensitive' } },
        { notes: { contains: q, mode: 'insensitive' } },
        ...(normCode ? [{ student: { studentNoNormalized: { contains: normCode } } }] : []),
        ...(normName ? [{ student: { fullNameNormalized: { contains: normName } } }] : []),
      ];
    }
    const rows = await prisma.conferenceParticipant.findMany({
      where,
      orderBy: [{ checkedInAt: 'desc' }, { employeeCodeSnapshot: 'asc' }],
      include: {
        student: {
          select: {
            id: true,
            personType: true,
            studentNo: true,
            fullName: true,
            department: true,
            position: true,
            cohort: true,
            dob: true,
            gender: true,
            cccd: true,
            phone: true,
            email: true,
            rfid: true,
          },
        },
      },
    });
    return rows.map((p) =>
      isStaffPersonType(p.student.personType)
        ? { ...p, student: { ...p.student, dob: null, cccd: null, phone: null, email: null } }
        : p
    );
  }

  static async candidates(
    id: string,
    params: { search?: string; personType?: string; department?: string; cohort?: string; limit?: number }
  ) {
    const q = (params.search || '').trim();
    const pt = (params.personType || 'ALL').toUpperCase();
    const limit = Math.min(100, Math.max(10, params.limit || 50));

    const where: Prisma.StudentWhereInput = {};
    if (pt === 'CAN_BO' || pt === 'GIANG_VIEN_CBNV') {
      where.personType = { in: [...STAFF_PERSON_TYPES] };
    } else if (pt === 'SINH_VIEN') {
      where.personType = 'SINH_VIEN';
    }
    if (params.department) where.department = params.department;
    if (params.cohort) where.cohort = params.cohort;
    if (q) {
      const normCode = normalizeStudentNo(q);
      const normName = normalizeVietnamese(q);
      where.OR = [
        { studentNo: { contains: q, mode: 'insensitive' } },
        ...(normCode ? [{ studentNoNormalized: { contains: normCode } }] : []),
        ...(normName ? [{ fullNameNormalized: { contains: normName } }] : []),
        { department: { contains: q, mode: 'insensitive' } },
        { position: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [existingParticipants, people] = await Promise.all([
      prisma.conferenceParticipant.findMany({
        where: { conferenceId: id },
        select: { studentId: true },
      }),
      prisma.student.findMany({
        where,
        take: limit,
        orderBy: [{ personType: 'asc' }, { stt: 'asc' }, { fullName: 'asc' }],
        select: {
          id: true,
          personType: true,
          studentNo: true,
          fullName: true,
          department: true,
          position: true,
          cohort: true,
          rfid: true,
        },
      }),
    ]);

    const addedSet = new Set(existingParticipants.map((p) => p.studentId));
    return people.map((p) => ({
      ...p,
      alreadyAdded: addedSet.has(p.id),
    }));
  }

  static async addParticipants(
    id: string,
    payload: {
      studentIds?: string[];
      department?: string;
      cohort?: string;
      allStaff?: boolean;
      personType?: string;
      delegateRole?: string;
      autoCheckIn?: boolean;
      manual?: {
        code: string;
        fullName: string;
        department?: string;
        position?: string;
        cohort?: string;
        email?: string;
        phone?: string;
        seatCode?: string;
        delegateRole?: string;
        notes?: string;
        personType?: 'CAN_BO' | 'SINH_VIEN';
      };
    },
    actorId: string
  ) {
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) {
      const err: any = new Error('Không tìm thấy Hội nghị');
      err.httpStatus = 404;
      throw err;
    }

    let added = 0;
    let skipped = 0;
    const createdParticipantIds: string[] = [];
    const defaultRole = normalizeDelegateRole(payload.delegateRole);

    if (payload.manual) {
      const m = payload.manual;
      const code = m.code.trim();
      const fullName = m.fullName.trim().normalize('NFC');
      if (!code || !fullName) {
        const err: any = new Error('Vui lòng nhập Mã định danh và Họ và tên');
        err.httpStatus = 400;
        throw err;
      }
      const normCode = normalizeStudentNo(code);
      let person = await prisma.student.findUnique({ where: { studentNoNormalized: normCode } });
      if (!person) {
        const pType = m.personType || inferPersonTypeFromCodeOrHint(code, '');
        const isManualStaff = isStaffPersonType(pType);
        const cohortVal = pType === 'SINH_VIEN' ? m.cohort?.trim() || inferCohortFromMssv(code) : null;
        person = await prisma.student.create({
          data: {
            studentNo: code,
            studentNoNormalized: normCode,
            fullName,
            fullNameNormalized: normalizeVietnamese(fullName),
            department: m.department?.trim() || null,
            position: isManualStaff ? m.position?.trim() || null : null,
            cohort: cohortVal,
            email: isManualStaff ? null : m.email?.trim() || null,
            phone: isManualStaff ? null : m.phone?.trim() || null,
            personType: pType,
          },
        });
      }
      const exists = await prisma.conferenceParticipant.findUnique({
        where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } },
      });
      if (exists) {
        skipped++;
        createdParticipantIds.push(exists.id);
      } else {
        const p = await prisma.conferenceParticipant.create({
          data: {
            conferenceId: id,
            studentId: person.id,
            employeeCodeSnapshot: person.studentNo,
            fullNameSnapshot: person.fullName,
            departmentSnapshot: m.department?.trim() || person.department,
            positionSnapshot:
              m.position?.trim() ||
              person.position ||
              (!isStaffPersonType(person.personType) && person.cohort ? `Sinh viên ${person.cohort}` : null),
            delegateRole: normalizeDelegateRole(m.delegateRole || defaultRole),
            seatCode: m.seatCode?.trim().toUpperCase() || null,
            notes: m.notes?.trim() || null,
          },
        });
        added++;
        createdParticipantIds.push(p.id);
      }
    } else {
      let targetPeople: Array<{
        id: string;
        personType: string;
        studentNo: string;
        fullName: string;
        department: string | null;
        position: string | null;
        cohort: string | null;
      }> = [];

      if (payload.studentIds && payload.studentIds.length > 0) {
        targetPeople = await prisma.student.findMany({
          where: { id: { in: payload.studentIds } },
          select: { id: true, personType: true, studentNo: true, fullName: true, department: true, position: true, cohort: true },
        });
      } else if (payload.allStaff) {
        targetPeople = await prisma.student.findMany({
          where: { personType: { in: [...STAFF_PERSON_TYPES] } },
          select: { id: true, personType: true, studentNo: true, fullName: true, department: true, position: true, cohort: true },
        });
      } else if (payload.department || payload.cohort) {
        const pt = (payload.personType || 'ALL').toUpperCase();
        const where: Prisma.StudentWhereInput = {};
        if (payload.department) where.department = payload.department;
        if (payload.cohort) where.cohort = payload.cohort;
        if (pt === 'CAN_BO' || pt === 'GIANG_VIEN_CBNV') {
          where.personType = { in: [...STAFF_PERSON_TYPES] };
        } else if (pt === 'SINH_VIEN') {
          where.personType = 'SINH_VIEN';
        }
        targetPeople = await prisma.student.findMany({
          where,
          select: { id: true, personType: true, studentNo: true, fullName: true, department: true, position: true, cohort: true },
        });
      }

      if (targetPeople.length > 0) {
        const existing = await prisma.conferenceParticipant.findMany({
          where: { conferenceId: id, studentId: { in: targetPeople.map((p) => p.id) } },
          select: { id: true, studentId: true },
        });
        const existingSet = new Set(existing.map((e) => e.studentId));
        const toCreate = targetPeople.filter((p) => !existingSet.has(p.id));
        skipped = targetPeople.length - toCreate.length;
        if (toCreate.length > 0) {
          await prisma.conferenceParticipant.createMany({
            data: toCreate.map((p) => ({
              conferenceId: id,
              studentId: p.id,
              employeeCodeSnapshot: p.studentNo,
              fullNameSnapshot: p.fullName,
              departmentSnapshot: p.department,
              positionSnapshot:
                p.position || (!isStaffPersonType(p.personType) && p.cohort ? `Sinh viên ${p.cohort}` : null),
              delegateRole: defaultRole,
            })),
            skipDuplicates: true,
          });
          added = toCreate.length;
        }
        if (payload.autoCheckIn && targetPeople.length <= 20) {
          const allTargetRows = await prisma.conferenceParticipant.findMany({
            where: { conferenceId: id, studentId: { in: targetPeople.map((p) => p.id) } },
            select: { id: true },
          });
          for (const row of allTargetRows) createdParticipantIds.push(row.id);
        }
      }
    }

    let checkInResult: any = null;
    if (payload.autoCheckIn && conference.status === 'OPEN' && createdParticipantIds.length > 0) {
      for (const pid of createdParticipantIds) {
        checkInResult = await this.checkIn(id, pid, 'MANUAL', actorId, null);
      }
    }

    if (added > 0) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_PARTICIPANTS_ADDED',
        targetType: 'Conference',
        targetId: id,
        newValue: { added, skipped, department: payload.department || null, cohort: payload.cohort || null },
      });
      emitToConference(id, 'conference:participants_updated', { conferenceId: id });
    }
    return { added, skipped, participantIds: createdParticipantIds, checkInResult };
  }

  static async updateParticipant(
    id: string,
    participantId: string,
    patch: {
      delegateRole?: string;
      status?: string;
      materialsReceived?: boolean;
      notes?: string | null;
      seatCode?: string | null;
      forceSwap?: boolean;
      fullNameSnapshot?: string;
      departmentSnapshot?: string | null;
      positionSnapshot?: string | null;
    },
    actorId: string
  ) {
    const existing = await prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
    if (!existing || existing.conferenceId !== id) return null;

    if (patch.seatCode !== undefined) {
      const cleanSeat = patch.seatCode?.trim().toUpperCase() || null;
      if (cleanSeat !== (existing.seatCode || null)) {
        await this.updateSeat(id, participantId, cleanSeat, actorId, { forceSwap: patch.forceSwap });
      }
    }

    const data: Prisma.ConferenceParticipantUpdateInput = {};
    if (patch.delegateRole !== undefined) data.delegateRole = normalizeDelegateRole(patch.delegateRole);
    if (patch.materialsReceived !== undefined) data.materialsReceived = Boolean(patch.materialsReceived);
    if (patch.notes !== undefined) data.notes = patch.notes?.trim() || null;
    if (patch.fullNameSnapshot !== undefined && patch.fullNameSnapshot.trim()) {
      data.fullNameSnapshot = patch.fullNameSnapshot.trim().normalize('NFC');
    }
    if (patch.departmentSnapshot !== undefined) data.departmentSnapshot = patch.departmentSnapshot?.trim() || null;
    if (patch.positionSnapshot !== undefined) data.positionSnapshot = patch.positionSnapshot?.trim() || null;

    if (patch.status !== undefined) {
      const st = String(patch.status).toUpperCase();
      if ((VALID_PARTICIPANT_STATUSES as readonly string[]).includes(st)) {
        data.status = st;
        if (st === 'EXCUSED' || st === 'ABSENT' || st === 'REGISTERED') {
          if (existing.checkedInAt) data.checkedInAt = null;
        }
      }
    }

    const updated =
      Object.keys(data).length > 0
        ? await prisma.conferenceParticipant.update({ where: { id: participantId }, data })
        : await prisma.conferenceParticipant.findUniqueOrThrow({ where: { id: participantId } });

    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_PARTICIPANT_UPDATED',
      targetType: 'ConferenceParticipant',
      targetId: participantId,
      newValue: {
        delegateRole: updated.delegateRole,
        status: updated.status,
        materialsReceived: updated.materialsReceived,
        notes: updated.notes,
        seatCode: updated.seatCode,
      },
    });
    emitToConference(id, 'conference:participants_updated', { conferenceId: id, participantId });
    return updated;
  }

  static async bulkUpdateParticipants(
    id: string,
    participantIds: string[],
    updates: {
      delegateRole?: string;
      status?: string;
      materialsReceived?: boolean;
      cancelCheckIn?: boolean;
    },
    actorId: string
  ) {
    if (!participantIds.length) return { updated: 0 };
    const data: Prisma.ConferenceParticipantUpdateManyMutationInput = {};
    if (updates.delegateRole !== undefined) data.delegateRole = normalizeDelegateRole(updates.delegateRole);
    if (updates.materialsReceived !== undefined) data.materialsReceived = Boolean(updates.materialsReceived);
    if (updates.cancelCheckIn) {
      data.checkedInAt = null;
      data.status = 'REGISTERED';
    } else if (updates.status !== undefined) {
      const st = String(updates.status).toUpperCase();
      if ((VALID_PARTICIPANT_STATUSES as readonly string[]).includes(st) && st !== 'CHECKED_IN') {
        data.status = st;
        data.checkedInAt = null;
      }
    }

    if (Object.keys(data).length === 0) return { updated: 0 };
    const res = await prisma.conferenceParticipant.updateMany({
      where: { conferenceId: id, id: { in: participantIds } },
      data,
    });

    if (res.count > 0) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_PARTICIPANT_UPDATED',
        targetType: 'Conference',
        targetId: id,
        newValue: { bulkUpdated: res.count, ...data },
      });
      emitToConference(id, 'conference:participants_updated', { conferenceId: id });
    }
    return { updated: res.count };
  }

  static async removeParticipant(id: string, participantId: string, actorId: string) {
    const existing = await prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
    if (!existing || existing.conferenceId !== id) return null;
    await prisma.conferenceParticipant.delete({ where: { id: participantId } });
    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_PARTICIPANT_REMOVED',
      targetType: 'ConferenceParticipant',
      targetId: participantId,
      oldValue: {
        conferenceId: id,
        code: existing.employeeCodeSnapshot,
        fullName: existing.fullNameSnapshot,
      },
    });
    emitToConference(id, 'conference:participants_updated', { conferenceId: id });
    return existing;
  }

  static async bulkRemoveParticipants(id: string, participantIds: string[], actorId: string) {
    if (!participantIds.length) return { removed: 0 };
    const res = await prisma.conferenceParticipant.deleteMany({
      where: { conferenceId: id, id: { in: participantIds } },
    });
    if (res.count > 0) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_PARTICIPANT_REMOVED',
        targetType: 'Conference',
        targetId: id,
        newValue: { bulkRemoved: res.count },
      });
      emitToConference(id, 'conference:participants_updated', { conferenceId: id });
    }
    return { removed: res.count };
  }

  /**
   * Batched bulk check-in inside a single transaction (no N sequential transactions or N live animation floods!)
   */
  static async bulkCheckIn(id: string, participantIds: string[], actorId: string) {
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) {
      const err: any = new Error('Không tìm thấy Hội nghị');
      err.httpStatus = 404;
      throw err;
    }
    if (conference.status !== 'OPEN') {
      const err: any = new Error('Hội nghị chưa mở hoặc đã kết thúc');
      err.httpStatus = 400;
      throw err;
    }

    const result = await prisma.$transaction(async (tx) => {
      const targets = await tx.conferenceParticipant.findMany({
        where: { conferenceId: id, id: { in: participantIds } },
        select: { id: true, checkedInAt: true },
      });
      const toCheckIn = targets.filter((t) => !t.checkedInAt).map((t) => t.id);
      const alreadyChecked = targets.length - toCheckIn.length;
      if (toCheckIn.length === 0) return { checkedIn: 0, alreadyChecked };

      const now = new Date();
      const safeActorId = await resolveAdminActorId(tx, actorId);
      await tx.conferenceParticipant.updateMany({
        where: { conferenceId: id, id: { in: toCheckIn }, checkedInAt: null },
        data: { checkedInAt: now, status: 'CHECKED_IN' },
      });
      await tx.conferenceAttendanceEvent.createMany({
        data: toCheckIn.map((pid) => ({
          conferenceId: id,
          participantId: pid,
          action: 'CHECK_IN',
          source: 'MANUAL',
          actorId: safeActorId,
        })),
      });
      return { checkedIn: toCheckIn.length, alreadyChecked };
    });

    if (result.checkedIn > 0) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_CHECK_IN',
        targetType: 'Conference',
        targetId: id,
        newValue: { bulkCheckedIn: result.checkedIn },
      });
      emitToConference(id, 'conference:participants_updated', { conferenceId: id, bulkCheckedIn: result.checkedIn });
    }
    return result;
  }

  static async checkIn(
    id: string,
    participantId: string,
    source: 'NFC' | 'QR' | 'CODE' | 'MANUAL' | 'ADMIN',
    actorId: string | null,
    deviceId: string | null,
    requestId?: string
  ) {
    const result = await prisma.$transaction(
      async (tx) => {
        const conference = await tx.conference.findUnique({ where: { id } });
        if (!conference) return { success: false, status: 'CONFERENCE_NOT_FOUND', message: 'Không tìm thấy Hội nghị' };
        if (conference.status !== 'OPEN') {
          return { success: false, status: 'CONFERENCE_CLOSED', message: 'Hội nghị chưa mở hoặc đã kết thúc' };
        }
        const participant = await tx.conferenceParticipant.findUnique({
          where: { id: participantId },
          include: { student: true },
        });
        if (!participant || participant.conferenceId !== id) {
          return {
            success: false,
            status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE',
            message: 'Người này chưa có trong danh sách Hội nghị',
          };
        }
        const checkedInAt = new Date();
        const updatedCount = await tx.conferenceParticipant.updateMany({
          where: { id: participantId, conferenceId: id, checkedInAt: null },
          data: { checkedInAt, status: 'CHECKED_IN' },
        });
        if (updatedCount.count === 0) {
          const current = await tx.conferenceParticipant.findUnique({
            where: { id: participantId },
            include: { student: true },
          });
          return {
            success: true,
            status: 'DUPLICATE',
            message: 'Đại biểu này đã điểm danh trước đó',
            checkedInAt: current?.checkedInAt || null,
            participant: current || participant,
          };
        }
        const safeActorId = await resolveAdminActorId(tx, actorId);
        const updated = await tx.conferenceParticipant.findUniqueOrThrow({ where: { id: participantId } });
        await tx.conferenceAttendanceEvent.create({
          data: {
            conferenceId: id,
            participantId,
            action: 'CHECK_IN',
            source,
            actorId: safeActorId,
            deviceId,
            requestId: requestId || null,
          },
        });
        return {
          success: true,
          status: 'RECORDED',
          message: 'Điểm danh Hội nghị thành công',
          checkedInAt,
          participant: { ...participant, checkedInAt: updated.checkedInAt, status: updated.status },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    if (result.status === 'RECORDED') {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_CHECK_IN',
        targetType: 'ConferenceParticipant',
        targetId: participantId,
        newValue: { source, conferenceId: id },
      });
      const p = (result as any).participant;
      emitToConference(id, 'conference:participant_checked_in', {
        conferenceId: id,
        participantId,
        checkedInAt: result.checkedInAt,
        source,
        participant: p
          ? {
              id: p.id,
              personId: p.student?.id || p.studentId,
              personCode: p.employeeCodeSnapshot || p.student?.studentNo || '',
              fullName: p.fullNameSnapshot || p.student?.fullName || '',
              department: p.departmentSnapshot || p.student?.department || null,
              position: p.positionSnapshot || p.student?.position || null,
              cohort: p.student?.cohort || null,
              personType: p.student?.personType || 'SINH_VIEN',
              delegateRole: p.delegateRole || 'DELEGATE',
              seatCode: p.seatCode || null,
              materialsReceived: Boolean(p.materialsReceived),
              notes: p.notes || null,
            }
          : null,
      });
    }
    return result;
  }

  static async replaySpotlight(id: string, participantId: string) {
    const p = await prisma.conferenceParticipant.findUnique({
      where: { id: participantId },
      include: { student: true },
    });
    if (!p || p.conferenceId !== id) return null;
    const payload = {
      conferenceId: id,
      participantId: p.id,
      checkedInAt: (p.checkedInAt || new Date()).toISOString(),
      source: 'REPLAY',
      participant: {
        id: p.id,
        personId: p.student.id,
        personCode: p.employeeCodeSnapshot || p.student.studentNo,
        fullName: p.fullNameSnapshot || p.student.fullName,
        department: p.departmentSnapshot || p.student.department || null,
        position: p.positionSnapshot || p.student.position || null,
        cohort: p.student.cohort || null,
        personType: p.student.personType || 'SINH_VIEN',
        delegateRole: p.delegateRole || 'DELEGATE',
        seatCode: p.seatCode || null,
        materialsReceived: Boolean(p.materialsReceived),
      },
    };
    emitToConference(id, 'conference:spotlight_replay', payload);
    return payload;
  }

  static async updateSeat(
    id: string,
    participantId: string,
    seatCode: string | null,
    actorId: string,
    options?: { forceSwap?: boolean; forceReplace?: boolean }
  ) {
    const participant = await prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
    if (!participant || participant.conferenceId !== id) return null;
    const cleanSeat = seatCode?.trim().toUpperCase() || null;

    if (cleanSeat) {
      const conflict = await prisma.conferenceParticipant.findFirst({
        where: { conferenceId: id, seatCode: cleanSeat, id: { not: participantId } },
        select: { id: true, fullNameSnapshot: true, employeeCodeSnapshot: true, seatCode: true },
      });
      if (conflict) {
        if (options?.forceSwap) {
          await this.swapSeats(id, participantId, conflict.id, actorId);
          return prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
        }
        if (options?.forceReplace) {
          await prisma.conferenceParticipant.update({ where: { id: conflict.id }, data: { seatCode: null } });
        } else {
          const err: any = new Error(
            `Ghế ${cleanSeat} đang được gán cho ${conflict.fullNameSnapshot || 'đại biểu khác'} (${conflict.employeeCodeSnapshot || ''})`
          );
          err.httpStatus = 409;
          err.conflictParticipant = {
            id: conflict.id,
            fullName: conflict.fullNameSnapshot || '',
            personCode: conflict.employeeCodeSnapshot || '',
            seatCode: conflict.seatCode,
          };
          throw err;
        }
      }
    }

    const updated = await prisma.conferenceParticipant.update({
      where: { id: participantId },
      data: { seatCode: cleanSeat },
    });
    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_SEAT_UPDATED',
      targetType: 'ConferenceParticipant',
      targetId: participantId,
      oldValue: { seatCode: participant.seatCode },
      newValue: { seatCode: updated.seatCode },
    });
    emitToConference(id, 'conference:seats_updated', { conferenceId: id, participantId, seatCode: updated.seatCode });
    return updated;
  }

  static async swapSeats(id: string, participantIdA: string, participantIdB: string, actorId: string) {
    const result = await prisma.$transaction(async (tx) => {
      const [a, b] = await Promise.all([
        tx.conferenceParticipant.findUnique({ where: { id: participantIdA } }),
        tx.conferenceParticipant.findUnique({ where: { id: participantIdB } }),
      ]);
      if (!a || !b || a.conferenceId !== id || b.conferenceId !== id) return null;
      await tx.conferenceParticipant.update({ where: { id: a.id }, data: { seatCode: b.seatCode } });
      await tx.conferenceParticipant.update({ where: { id: b.id }, data: { seatCode: a.seatCode } });
      return { a: { id: a.id, seatCode: b.seatCode }, b: { id: b.id, seatCode: a.seatCode } };
    });
    if (result) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_SEAT_UPDATED',
        targetType: 'Conference',
        targetId: id,
        newValue: { swapped: result },
      });
      emitToConference(id, 'conference:seats_updated', { conferenceId: id });
    }
    return result;
  }

  static async bulkUpdateSeats(
    id: string,
    assignments: Array<{ participantId: string; seatCode: string | null }>,
    actorId: string
  ) {
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) return null;

    let updatedCount = 0;
    for (let i = 0; i < assignments.length; i += 100) {
      const batch = assignments.slice(i, i + 100);
      const batchCount = await prisma.$transaction(async (tx) => {
        let count = 0;
        for (const item of batch) {
          const cleanSeat = item.seatCode?.trim().toUpperCase() || null;
          const res = await tx.conferenceParticipant.updateMany({
            where: { id: item.participantId, conferenceId: id },
            data: { seatCode: cleanSeat },
          });
          count += res.count;
        }
        return count;
      });
      updatedCount += batchCount;
    }

    await recordAuditLog({
      adminId: actorId,
      action: 'CONFERENCE_SEAT_BULK_UPDATED',
      targetType: 'Conference',
      targetId: id,
      newValue: { count: updatedCount },
    });
    emitToConference(id, 'conference:seats_updated', { conferenceId: id, bulkCount: updatedCount });
    return { updatedCount };
  }

  static async cancelCheckIn(id: string, participantId: string, actorId: string) {
    const result = await prisma.$transaction(
      async (tx) => {
        const participant = await tx.conferenceParticipant.findUnique({ where: { id: participantId } });
        if (!participant || participant.conferenceId !== id) return null;
        if (participant.checkedInAt) {
          const safeActorId = await resolveAdminActorId(tx, actorId);
          await tx.conferenceAttendanceEvent.create({
            data: { conferenceId: id, participantId, action: 'CANCEL_CHECK_IN', source: 'ADMIN', actorId: safeActorId },
          });
          await tx.conferenceParticipant.update({
            where: { id: participantId },
            data: { checkedInAt: null, status: 'REGISTERED' },
          });
        }
        return { seatCode: participant.seatCode || null };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );
    if (result) {
      await recordAuditLog({
        adminId: actorId,
        action: 'CONFERENCE_CHECK_IN_CANCELLED',
        targetType: 'ConferenceParticipant',
        targetId: participantId,
      });
      emitToConference(id, 'conference:participant_checkin_cancelled', {
        conferenceId: id,
        participantId,
        seatCode: result.seatCode,
      });
    }
    return Boolean(result);
  }

  static async liveBoard(id: string) {
    const conference = await prisma.conference.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        eventDate: true,
        startTime: true,
        endTime: true,
        location: true,
        status: true,
        settings: true,
        seatMapConfig: true,
      },
    });
    if (!conference) return null;

    const [participants, recentEvents] = await Promise.all([
      prisma.conferenceParticipant.findMany({
        where: { conferenceId: id },
        select: {
          id: true,
          employeeCodeSnapshot: true,
          fullNameSnapshot: true,
          departmentSnapshot: true,
          positionSnapshot: true,
          delegateRole: true,
          seatCode: true,
          checkedInAt: true,
          materialsReceived: true,
          status: true,
          student: {
            select: {
              id: true,
              studentNo: true,
              fullName: true,
              department: true,
              position: true,
              cohort: true,
              personType: true,
            },
          },
        },
      }),
      prisma.conferenceAttendanceEvent.findMany({
        where: { conferenceId: id, action: 'CHECK_IN' },
        orderBy: { createdAt: 'desc' },
        take: 150,
        select: { participantId: true, source: true, createdAt: true },
      }),
    ]);

    const latestSourceByPid = new Map<string, string>();
    for (const ev of recentEvents) {
      if (!latestSourceByPid.has(ev.participantId)) {
        latestSourceByPid.set(ev.participantId, ev.source);
      }
    }

    let checkedIn = 0;
    let staffTotal = 0;
    let staffCheckedIn = 0;
    let studentTotal = 0;
    let studentCheckedIn = 0;
    let vipTotal = 0;
    let vipCheckedIn = 0;
    let excusedCount = 0;
    let materialsReceivedCount = 0;
    let assignedSeats = 0;
    let seatedCheckedIn = 0;

    const deptMap = new Map<
      string,
      {
        department: string;
        total: number;
        checkedIn: number;
        excused: number;
        staffTotal: number;
        staffCheckedIn: number;
        studentTotal: number;
        studentCheckedIn: number;
      }
    >();
    const timelineMap = new Map<string, { label: string; sortKey: number; count: number }>();

    const formatted = participants.map((p) => {
      const staff = isStaffPersonType(p.student.personType);
      const checked = Boolean(p.checkedInAt);
      const excused = !checked && p.status === 'EXCUSED';
      const role = normalizeDelegateRole(p.delegateRole);
      const dept = (p.departmentSnapshot || p.student.department || 'Chưa phân đơn vị').trim() || 'Chưa phân đơn vị';
      const seat = p.seatCode?.trim().toUpperCase() || null;

      if (checked) checkedIn++;
      if (excused) excusedCount++;
      if (p.materialsReceived) materialsReceivedCount++;
      if (role === 'VIP') {
        vipTotal++;
        if (checked) vipCheckedIn++;
      }
      if (staff) {
        staffTotal++;
        if (checked) staffCheckedIn++;
      } else {
        studentTotal++;
        if (checked) studentCheckedIn++;
      }
      if (seat) {
        assignedSeats++;
        if (checked) seatedCheckedIn++;
      }

      const dEntry = deptMap.get(dept) || {
        department: dept,
        total: 0,
        checkedIn: 0,
        excused: 0,
        staffTotal: 0,
        staffCheckedIn: 0,
        studentTotal: 0,
        studentCheckedIn: 0,
      };
      dEntry.total++;
      if (checked) dEntry.checkedIn++;
      if (excused) dEntry.excused++;
      if (staff) {
        dEntry.staffTotal++;
        if (checked) dEntry.staffCheckedIn++;
      } else {
        dEntry.studentTotal++;
        if (checked) dEntry.studentCheckedIn++;
      }
      deptMap.set(dept, dEntry);

      if (p.checkedInAt) {
        const vnMs = p.checkedInAt.getTime() + 7 * 60 * 60 * 1000;
        const bucketMs = Math.floor(vnMs / (5 * 60 * 1000)) * (5 * 60 * 1000);
        const dt = new Date(bucketMs);
        const hh = String(dt.getUTCHours()).padStart(2, '0');
        const mm = String(dt.getUTCMinutes()).padStart(2, '0');
        const label = `${hh}:${mm}`;
        const key = String(bucketMs);
        const b = timelineMap.get(key) || { label, sortKey: bucketMs, count: 0 };
        b.count++;
        timelineMap.set(key, b);
      }

      return {
        id: p.id,
        personId: p.student.id,
        personCode: p.employeeCodeSnapshot || p.student.studentNo,
        fullName: p.fullNameSnapshot || p.student.fullName,
        department: dept,
        position: p.positionSnapshot || p.student.position || null,
        cohort: p.student.cohort || null,
        personType: p.student.personType,
        delegateRole: role,
        seatCode: seat,
        checkedInAt: p.checkedInAt ? p.checkedInAt.toISOString() : null,
        status: p.status,
        materialsReceived: Boolean(p.materialsReceived),
        source: latestSourceByPid.get(p.id) || 'MANUAL',
      };
    });

    const recentCheckIns = formatted
      .filter((x) => x.checkedInAt !== null)
      .sort((a, b) => new Date(b.checkedInAt!).getTime() - new Date(a.checkedInAt!).getTime())
      .slice(0, 30);

    const departments = Array.from(deptMap.values())
      .map((d) => ({
        ...d,
        percent: d.total > 0 ? Math.round((d.checkedIn / d.total) * 100) : 0,
      }))
      .sort((a, b) => b.checkedIn - a.checkedIn || b.percent - a.percent || a.department.localeCompare(b.department, 'vi'));

    const timeline = Array.from(timelineMap.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(-24)
      .map(({ label, count }) => ({ label, count }));

    const seats = formatted
      .filter((x) => Boolean(x.seatCode))
      .map((x) => ({
        id: x.id,
        seatCode: x.seatCode!,
        fullName: x.fullName,
        personCode: x.personCode,
        department: x.department,
        personType: x.personType,
        delegateRole: x.delegateRole,
        checkedInAt: x.checkedInAt,
      }));

    const total = participants.length;
    return {
      conference,
      serverTime: new Date().toISOString(),
      stats: {
        total,
        checkedIn,
        pending: Math.max(0, total - checkedIn),
        excusedCount,
        materialsReceivedCount,
        percent: total > 0 ? Number(((checkedIn / total) * 100).toFixed(1)) : 0,
        staffTotal,
        staffCheckedIn,
        studentTotal,
        studentCheckedIn,
        vipTotal,
        vipCheckedIn,
        assignedSeats,
        seatedCheckedIn,
      },
      recentCheckIns,
      departments,
      timeline,
      seats,
    };
  }

  static async publicLiveBoardByToken(token: string) {
    const clean = token.trim();
    if (!clean || clean.length < 16) return null;
    const conf = await prisma.conference.findUnique({
      where: { liveDisplayToken: clean },
      select: { id: true },
    });
    if (!conf) return null;
    return this.liveBoard(conf.id);
  }

  static async publicLookupConference(codeOrId: string) {
    const clean = codeOrId.trim();
    if (!clean) return null;
    const conf = await prisma.conference.findFirst({
      where: {
        OR: [{ code: { equals: clean, mode: 'insensitive' } }, { id: clean }],
        status: { not: 'ARCHIVED' },
      },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        eventDate: true,
        startTime: true,
        endTime: true,
        location: true,
        status: true,
        settings: true,
        seatMapConfig: true,
      },
    });
    if (!conf) return null;
    const settings = (conf.settings && typeof conf.settings === 'object' ? conf.settings : {}) as Record<string, unknown>;
    if (settings.enablePublicSeatLookup === false) {
      const err: any = new Error('Hội nghị này hiện đã tắt tính năng tra cứu vị trí ngồi công khai');
      err.httpStatus = 403;
      throw err;
    }
    return conf;
  }

  static async publicSearchSeat(codeOrId: string, query: string) {
    const conf = await this.publicLookupConference(codeOrId);
    if (!conf) return null;
    const q = query.trim();
    if (q.length < 2) return { conference: conf, results: [] };

    const normCode = normalizeStudentNo(q);
    const normName = normalizeVietnamese(q);

    const rows = await prisma.conferenceParticipant.findMany({
      where: {
        conferenceId: conf.id,
        OR: [
          { employeeCodeSnapshot: { contains: q, mode: 'insensitive' } },
          { fullNameSnapshot: { contains: q, mode: 'insensitive' } },
          { seatCode: { equals: q.toUpperCase() } },
          ...(normCode ? [{ student: { studentNoNormalized: { contains: normCode } } }] : []),
          ...(normName ? [{ student: { fullNameNormalized: { contains: normName } } }] : []),
        ],
      },
      take: 15,
      orderBy: [{ seatCode: 'asc' }, { fullNameSnapshot: 'asc' }],
      select: {
        id: true,
        employeeCodeSnapshot: true,
        fullNameSnapshot: true,
        departmentSnapshot: true,
        positionSnapshot: true,
        delegateRole: true,
        seatCode: true,
        checkedInAt: true,
        student: {
          select: {
            studentNo: true,
            fullName: true,
            department: true,
            position: true,
            cohort: true,
            personType: true,
          },
        },
      },
    });

    return {
      conference: conf,
      results: rows.map((r) => ({
        id: r.id,
        personCode: r.employeeCodeSnapshot || r.student.studentNo,
        fullName: r.fullNameSnapshot || r.student.fullName,
        department: r.departmentSnapshot || r.student.department || null,
        position: r.positionSnapshot || (isStaffPersonType(r.student.personType) ? r.student.position : r.student.cohort),
        personType: r.student.personType,
        delegateRole: normalizeDelegateRole(r.delegateRole),
        seatCode: r.seatCode || null,
        checkedIn: Boolean(r.checkedInAt),
      })),
    };
  }

  static async analytics(id: string) {
    const board = await this.liveBoard(id);
    if (!board) return null;

    const [eventsBySource, participantsByRole] = await Promise.all([
      prisma.conferenceAttendanceEvent.groupBy({
        by: ['source'],
        where: { conferenceId: id, action: 'CHECK_IN' },
        _count: { _all: true },
      }),
      prisma.conferenceParticipant.groupBy({
        by: ['delegateRole'],
        where: { conferenceId: id },
        _count: { _all: true },
      }),
    ]);

    const checkedByRole = await prisma.conferenceParticipant.groupBy({
      by: ['delegateRole'],
      where: { conferenceId: id, checkedInAt: { not: null } },
      _count: { _all: true },
    });

    const checkedRoleMap = new Map(checkedByRole.map((r) => [r.delegateRole, r._count._all]));
    const roles = participantsByRole
      .map((r) => ({
        role: normalizeDelegateRole(r.delegateRole),
        total: r._count._all,
        checkedIn: checkedRoleMap.get(r.delegateRole) || 0,
      }))
      .sort((a, b) => b.total - a.total);

    const sources = eventsBySource
      .map((s) => ({ source: s.source, count: s._count._all }))
      .sort((a, b) => b.count - a.count);

    return {
      conference: board.conference,
      stats: board.stats,
      roles,
      sources,
      departments: board.departments,
      timeline: board.timeline,
    };
  }

  static async listEvents(id: string, limit = 150) {
    return prisma.conferenceAttendanceEvent.findMany({
      where: { conferenceId: id },
      take: Math.min(500, Math.max(10, limit)),
      orderBy: { createdAt: 'desc' },
      include: {
        participant: {
          select: {
            id: true,
            employeeCodeSnapshot: true,
            fullNameSnapshot: true,
            departmentSnapshot: true,
            positionSnapshot: true,
            delegateRole: true,
            seatCode: true,
            student: { select: { personType: true, cohort: true } },
          },
        },
        actor: { select: { id: true, username: true, fullName: true } },
        device: { select: { id: true, name: true } },
      },
    });
  }

  private static formatParticipantPayload(
    participant: {
      id: string;
      employeeCodeSnapshot: string | null;
      fullNameSnapshot: string | null;
      departmentSnapshot: string | null;
      positionSnapshot: string | null;
      delegateRole?: string | null;
      seatCode: string | null;
      materialsReceived?: boolean | null;
      notes?: string | null;
    },
    person: {
      id: string;
      studentNo: string;
      fullName: string;
      department: string | null;
      position: string | null;
      cohort: string | null;
      personType: string;
    }
  ) {
    return {
      id: participant.id,
      personId: person.id,
      personCode: participant.employeeCodeSnapshot || person.studentNo,
      fullName: participant.fullNameSnapshot || person.fullName,
      department: participant.departmentSnapshot || person.department,
      position: participant.positionSnapshot || person.position,
      cohort: person.cohort,
      delegateRole: normalizeDelegateRole(participant.delegateRole),
      seatCode: participant.seatCode,
      materialsReceived: Boolean(participant.materialsReceived),
      notes: participant.notes || null,
      personType: person.personType,
    };
  }

  static async bindRfidAndCheckIn(
    id: string,
    rawUid: string,
    personCode: string,
    ctx: { actorId?: string | null; deviceId?: string | null; canUpdateRfid: boolean; addIfMissing?: boolean }
  ) {
    if (!ctx.canUpdateRfid) {
      const err: any = new Error('Tài khoản hoặc thiết bị không có quyền gán thẻ NFC');
      err.httpStatus = 403;
      throw err;
    }
    const uid = normalizeRfidUid(rawUid);
    if (!isValidRfidUid(uid)) {
      const err: any = new Error('UID thẻ NFC không hợp lệ');
      err.httpStatus = 400;
      throw err;
    }
    const normCode = normalizeStudentNo(personCode);
    const person = await prisma.student.findUnique({ where: { studentNoNormalized: normCode } });
    if (!person) {
      const err: any = new Error(`Không tìm thấy hồ sơ cho mã "${personCode}"`);
      err.httpStatus = 404;
      throw err;
    }

    await prisma.$transaction(
      async (tx) => {
        const conflict = await tx.student.findFirst({ where: { rfid: uid, id: { not: person.id } } });
        if (conflict) {
          const err: any = new Error(`Thẻ NFC này đang được gán cho ${conflict.fullName} (${conflict.studentNo})`);
          err.httpStatus = 409;
          throw err;
        }
        if (person.rfid && person.rfid !== uid) {
          await tx.nfcCard.updateMany({
            where: { studentId: person.id, status: 'ACTIVE' },
            data: { status: 'REPLACED', revokedAt: new Date(), replacedBy: uid },
          });
        }
        await tx.student.update({ where: { id: person.id }, data: { rfid: uid, rfidUpdatedAt: new Date() } });
        await tx.nfcCard.create({ data: { uid, studentId: person.id, status: 'ACTIVE', lastScannedAt: new Date() } });
        const safeActorId = await resolveAdminActorId(tx, ctx.actorId);
        await tx.rfidUpdateLog.create({
          data: {
            studentId: person.id,
            studentNo: person.studentNo,
            oldRfid: person.rfid,
            newRfid: uid,
            updateType: person.rfid ? RfidUpdateType.ADMIN_REPLACE : RfidUpdateType.ADMIN_UPDATE,
            source: 'ADMIN_PANEL',
            deviceId: ctx.deviceId || null,
            updatedBy: safeActorId,
            reason: 'Liên kết thẻ NFC trực tiếp tại màn hình Hội nghị',
            status: 'SUCCESS',
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    let participant = await prisma.conferenceParticipant.findUnique({
      where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } },
      include: { student: true },
    });
    if (!participant && ctx.addIfMissing) {
      await this.addParticipants(id, { studentIds: [person.id] }, ctx.actorId || 'device');
      participant = await prisma.conferenceParticipant.findUnique({
        where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } },
        include: { student: true },
      });
    }

    if (!participant) {
      return {
        success: false,
        status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE',
        message: `Đã gán thẻ NFC cho ${person.fullName} (${person.studentNo}), nhưng người này chưa có trong danh sách Hội nghị`,
        rfidUpdated: true,
        personType: person.personType,
        participant: {
          id: '',
          personId: person.id,
          personCode: person.studentNo,
          fullName: person.fullName,
          department: person.department,
          position: person.position,
          cohort: person.cohort,
          delegateRole: 'DELEGATE',
          seatCode: null,
          personType: person.personType,
        },
      };
    }

    const checkIn = await this.checkIn(id, participant.id, 'NFC', ctx.actorId || null, ctx.deviceId || null);
    return {
      ...checkIn,
      personType: person.personType,
      rfidUpdated: true,
      rfidUpdateType: person.rfid ? 'ADMIN_REPLACE' : 'ADMIN_UPDATE',
      participant: this.formatParticipantPayload(participant, person),
      source: 'NFC',
    };
  }

  static async scanNfc(
    id: string,
    rawUid: string,
    ctx: { requestId?: string; platform?: string; deviceId?: string | null; actorId?: string | null; canUpdateRfid: boolean }
  ) {
    const uid = normalizeRfidUid(rawUid);
    if (!isValidRfidUid(uid)) return { success: false, status: 'INVALID_UID', message: 'UID thẻ NFC không hợp lệ' };
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) return { success: false, status: 'CONFERENCE_NOT_FOUND', message: 'Không tìm thấy Hội nghị' };
    if (conference.status !== 'OPEN') return { success: false, status: 'CONFERENCE_CLOSED', message: 'Hội nghị chưa mở hoặc đã đóng' };

    if (ctx.requestId) {
      const previous = await prisma.conferenceAttendanceEvent.findUnique({
        where: { requestId: ctx.requestId },
        include: { participant: { include: { student: true } } },
      });
      if (previous) {
        const p = previous.participant;
        return {
          success: true,
          status: previous.action === 'CHECK_IN' ? 'DUPLICATE' : 'RECORDED',
          message: 'Đại biểu này đã điểm danh trước đó',
          checkedInAt: p.checkedInAt,
          personType: p.student.personType,
          participant: this.formatParticipantPayload(p, p.student),
          rfidUpdated: false,
          source: 'NFC',
        };
      }
    }

    let person = await prisma.student.findUnique({ where: { rfid: uid } });
    let rfidUpdated = false;
    let rfidUpdateType: string | undefined;

    if (person) {
      await prisma.nfcCard
        .updateMany({ where: { uid, studentId: person.id, status: 'ACTIVE' }, data: { lastScannedAt: new Date() } })
        .catch(() => {});
    } else {
      const timeoutMs = await SettingsService.getNumber('VINAID_TIMEOUT_MS', 8000);
      const result = await VinaIdService.lookupByCardUid(uid, timeoutMs);
      if (!result.success || !result.studentNo) {
        return {
          success: false,
          status: 'NOT_FOUND',
          uid,
          message: result.error || 'Không tìm thấy người tương ứng với thẻ NFC',
        };
      }
      person = await prisma.student.findUnique({ where: { studentNoNormalized: normalizeStudentNo(result.studentNo) } });
      if (!person) {
        return {
          success: false,
          status: 'PERSON_NOT_IN_DB',
          uid,
          message: `Mã ${result.studentNo} không tồn tại trong hệ thống`,
        };
      }
      const autoRegister = await SettingsService.getBool('AUTO_REGISTER_RFID', true);
      const autoReplace = await SettingsService.getBool('AUTO_REPLACE_RFID', true);
      const update = await prisma.$transaction(
        async (tx) => {
          const [locked] = await tx.$queryRaw<Array<{ id: string; student_no: string; rfid: string | null }>>`
            SELECT id, student_no, rfid FROM students WHERE id = ${person!.id} FOR UPDATE
          `;
          const other = await tx.student.findFirst({ where: { rfid: uid, id: { not: person!.id } } });
          if (other) {
            await tx.nfcCard.create({ data: { uid, studentId: person!.id, status: 'CONFLICT' } });
            await tx.rfidUpdateLog.create({
              data: {
                studentId: person!.id,
                studentNo: person!.studentNo,
                oldRfid: locked.rfid,
                newRfid: uid,
                updateType: RfidUpdateType.AUTO_REPLACE,
                source: 'VINAID_API',
                deviceId: ctx.deviceId || null,
                reason: `Xung đột UID với ${other.studentNo}`,
                status: 'CONFLICT',
              },
            });
            return { conflict: true as const, type: '' };
          }
          if (locked.rfid === uid) return { conflict: false as const, type: '' };
          if (!ctx.canUpdateRfid || (!locked.rfid && !autoRegister) || (locked.rfid && !autoReplace)) {
            return { conflict: false as const, type: '' };
          }
          const type = locked.rfid ? 'AUTO_REPLACE' : 'AUTO_REGISTER';
          if (locked.rfid) {
            await tx.nfcCard.updateMany({
              where: { studentId: person!.id, status: 'ACTIVE' },
              data: { status: 'REPLACED', revokedAt: new Date(), replacedBy: uid },
            });
          }
          await tx.student.update({ where: { id: person!.id }, data: { rfid: uid, rfidUpdatedAt: new Date() } });
          await tx.nfcCard.create({ data: { uid, studentId: person!.id, status: 'ACTIVE', lastScannedAt: new Date() } });
          await tx.rfidUpdateLog.create({
            data: {
              studentId: person!.id,
              studentNo: person!.studentNo,
              oldRfid: locked.rfid,
              newRfid: uid,
              updateType: type as RfidUpdateType,
              source: 'VINAID_API',
              deviceId: ctx.deviceId || null,
              reason: 'VinaID xác minh trong chế độ Hội nghị',
              status: 'SUCCESS',
            },
          });
          return { conflict: false as const, type };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
      if (update.conflict) return { success: false, status: 'RFID_CONFLICT', message: 'UID đang thuộc về hồ sơ khác' };
      rfidUpdateType = update.type || undefined;
      rfidUpdated = Boolean(update.type);
      person = await prisma.student.findUniqueOrThrow({ where: { id: person.id } });
    }

    const participant = await prisma.conferenceParticipant.findUnique({
      where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } },
      include: { student: true },
    });
    if (!participant) {
      return {
        success: false,
        status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE',
        message: `${person.fullName} (${person.studentNo}) chưa có trong danh sách Hội nghị`,
        personType: person.personType,
        rfidUpdated,
        ...(rfidUpdateType ? { rfidUpdateType } : {}),
        participant: {
          id: '',
          personId: person.id,
          personCode: person.studentNo,
          fullName: person.fullName,
          department: person.department,
          position: person.position,
          cohort: person.cohort,
          delegateRole: 'DELEGATE',
          seatCode: null,
          personType: person.personType,
        },
        source: 'NFC',
      };
    }

    const checkIn = await this.checkIn(id, participant.id, 'NFC', ctx.actorId || null, ctx.deviceId || null, ctx.requestId);
    if (rfidUpdated) {
      emitToAdmin(rfidUpdateType === 'AUTO_REGISTER' ? 'conference:rfid_registered' : 'conference:rfid_replaced', {
        conferenceId: id,
        studentId: person.id,
        personCode: person.studentNo,
        rfid: maskIdentifier(uid),
      });
    }
    return {
      ...checkIn,
      personType: person.personType,
      rfidUpdated,
      ...(rfidUpdateType ? { rfidUpdateType } : {}),
      participant: this.formatParticipantPayload(participant, person),
      source: 'NFC',
    };
  }

  static async scanCodeOrQr(
    id: string,
    rawInput: string,
    ctx: { requestId?: string; mode?: 'QR' | 'CODE'; deviceId?: string | null; actorId?: string | null }
  ) {
    const trimmed = String(rawInput || '').replace(/[\x00-\x1F\x7F]+/g, '').trim();
    if (!trimmed) return { success: false, status: 'INVALID_INPUT', message: 'Vui lòng nhập mã hoặc quét QR' };

    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) return { success: false, status: 'CONFERENCE_NOT_FOUND', message: 'Không tìm thấy Hội nghị' };
    if (conference.status !== 'OPEN') return { success: false, status: 'CONFERENCE_CLOSED', message: 'Hội nghị chưa mở hoặc đã đóng' };

    let person = await prisma.student.findUnique({
      where: { studentNoNormalized: normalizeStudentNo(trimmed) },
    });
    let resolvedSource: 'QR' | 'CODE' = ctx.mode === 'QR' ? 'QR' : 'CODE';
    let matchedFromDbQrCache = false;
    let parsedQr: Awaited<ReturnType<typeof parseQrContent>> | null = null;

    if (!person && trimmed.length >= 6) {
      const qrHash = sha256(trimmed);
      const cachedCard = await prisma.qrCard.findFirst({
        where: { qrHash, status: 'ACTIVE' },
        include: { student: true },
      });
      if (cachedCard?.student) {
        person = cachedCard.student;
        resolvedSource = 'QR';
        matchedFromDbQrCache = true;
      } else {
        const byBarcode = await prisma.student.findFirst({ where: { qrBarcode: trimmed } });
        if (byBarcode) {
          person = byBarcode;
          resolvedSource = 'QR';
          matchedFromDbQrCache = true;
        }
      }
    }

    if (!person) {
      parsedQr = await parseQrContent(trimmed);
      if (parsedQr.studentNo) {
        resolvedSource = 'QR';
        person = await prisma.student.findUnique({
          where: { studentNoNormalized: normalizeStudentNo(parsedQr.studentNo) },
        });
      } else if (parsedQr.source === 'QR_CCCD' && parsedQr.rawParam) {
        resolvedSource = 'QR';
        person = await prisma.student.findFirst({ where: { cccd: parsedQr.rawParam } });
      } else if (parsedQr.type === 'FIXED_QR' && parsedQr.rawParam) {
        const qrCard = await prisma.qrCard.findFirst({
          where: { qrHash: sha256(parsedQr.rawParam), status: 'ACTIVE' },
          include: { student: true },
        });
        if (qrCard?.student) {
          resolvedSource = 'QR';
          person = qrCard.student;
          matchedFromDbQrCache = true;
        } else {
          person = await prisma.student.findFirst({
            where: {
              OR: [{ qrBarcode: parsedQr.rawParam }, { cardNumber: parsedQr.rawParam }, { cccd: parsedQr.rawParam }],
            },
          });
          if (person) resolvedSource = 'QR';
        }
      }
    }

    if (!person) {
      return {
        success: false,
        status: 'NOT_FOUND',
        message: parsedQr?.error || `Không tìm thấy hồ sơ cho mã "${trimmed.slice(0, 48)}"`,
        source: resolvedSource,
      };
    }

    if (resolvedSource === 'QR' && trimmed.length >= 6 && !matchedFromDbQrCache) {
      const qrHash = sha256(trimmed);
      await prisma.qrCard
        .upsert({
          where: { qrHash },
          update: { studentId: person.id, status: 'ACTIVE' },
          create: { qrHash, studentId: person.id, status: 'ACTIVE' },
        })
        .catch(() => {});
      if (parsedQr?.source !== 'QR_CCCD' && person.qrBarcode !== trimmed) {
        await prisma.student.update({ where: { id: person.id }, data: { qrBarcode: trimmed } }).catch(() => {});
      }
    }

    const participant = await prisma.conferenceParticipant.findUnique({
      where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } },
      include: { student: true },
    });
    if (!participant) {
      return {
        success: false,
        status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE',
        message: `${person.fullName} (${person.studentNo}) chưa có trong danh sách Hội nghị`,
        personType: person.personType,
        participant: {
          id: '',
          personId: person.id,
          personCode: person.studentNo,
          fullName: person.fullName,
          department: person.department,
          position: person.position,
          cohort: person.cohort,
          delegateRole: 'DELEGATE',
          seatCode: null,
          personType: person.personType,
        },
        source: resolvedSource,
      };
    }

    const checkIn = await this.checkIn(id, participant.id, resolvedSource, ctx.actorId || null, ctx.deviceId || null, ctx.requestId);
    return {
      ...checkIn,
      personType: person.personType,
      rfidUpdated: false,
      participant: this.formatParticipantPayload(participant, person),
      source: resolvedSource,
    };
  }

  static async scanAuto(
    id: string,
    rawInput: string,
    ctx: { requestId?: string; platform?: string; deviceId?: string | null; actorId?: string | null; canUpdateRfid: boolean }
  ) {
    const raw = String(rawInput || '').replace(/[\x00-\x1F\x7F]+/g, '').trim();
    if (!raw) return { success: false, status: 'INVALID_INPUT', message: 'Vui lòng nhập mã hoặc quét thẻ' };

    const looksQr =
      /^https?:\/\//i.test(raw) ||
      raw.includes('?q=') ||
      raw.includes('&q=') ||
      raw.includes('?Q=') ||
      raw.includes('|') ||
      raw.split('-').length >= 5 ||
      (raw.length >= 24 && /[^0-9A-Fa-f\s:-]/.test(raw));

    if (looksQr) {
      return this.scanCodeOrQr(id, raw, { ...ctx, mode: 'QR' });
    }

    const normCode = normalizeStudentNo(raw);
    const normUid = normalizeRfidUid(raw);
    const [byCode, byRfid] = await Promise.all([
      normCode ? prisma.student.findUnique({ where: { studentNoNormalized: normCode }, select: { id: true } }) : null,
      isValidRfidUid(normUid) && !raw.includes('.')
        ? prisma.student.findUnique({ where: { rfid: normUid }, select: { id: true } })
        : null,
    ]);

    if (byCode) {
      return this.scanCodeOrQr(id, raw, { ...ctx, mode: 'CODE' });
    }
    if (byRfid) {
      return this.scanNfc(id, normUid, ctx);
    }

    const likelyNfc =
      !raw.includes('.') &&
      isValidRfidUid(normUid) &&
      !/^(4[0-9]|5[0-9]|6[0-9])\d{8}$/.test(normUid) &&
      !/^\d{3,5}$/.test(normUid) &&
      (/[A-F]/.test(normUid) || normUid.length === 8 || normUid.length === 14 || normUid.length === 16 || normUid.length === 20);

    if (likelyNfc) {
      return this.scanNfc(id, normUid, ctx);
    }
    return this.scanCodeOrQr(id, raw, { ...ctx, mode: 'CODE' });
  }

  static async exportCsv(id: string) {
    const rows = await this.participants(id);
    const headers = [
      'STT',
      'Đối tượng',
      'Vai trò',
      'Mã định danh',
      'Họ tên',
      'Đơn vị / Khoa / Phòng ban',
      'Chức danh / Khóa',
      'Vị trí ngồi',
      'Trạng thái điểm danh',
      'Thời gian điểm danh',
      'Nhận tài liệu',
      'Ghi chú',
      'RFID',
      'Số điện thoại (SV)',
      'Email (SV)',
    ];
    const csv = [
      headers,
      ...rows.map((p, idx) => {
        const staff = isStaffPersonType(p.student.personType);
        const statusLabel = p.checkedInAt ? 'Đã điểm danh' : p.status === 'EXCUSED' ? 'Vắng có phép' : 'Chưa điểm danh';
        return [
          idx + 1,
          staff ? 'Cán bộ / GV' : 'Sinh viên',
          ROLE_LABELS_VN[normalizeDelegateRole(p.delegateRole)] || 'Đại biểu chính thức',
          p.employeeCodeSnapshot || p.student.studentNo,
          p.fullNameSnapshot || p.student.fullName,
          p.departmentSnapshot || p.student.department,
          p.positionSnapshot || (staff ? p.student.position : p.student.cohort),
          p.seatCode,
          statusLabel,
          p.checkedInAt ? formatDateTimeVN(p.checkedInAt) : '',
          p.materialsReceived ? 'Đã nhận' : 'Chưa nhận',
          p.notes || '',
          p.student.rfid,
          staff ? '' : p.student.phone,
          staff ? '' : p.student.email,
        ];
      }),
    ]
      .map((row) => row.map((v) => `"${sanitizeSpreadsheetCell(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csv, 'utf8')]);
  }

  /**
   * 4-Sheet Executive Conference Report Workbook:
   * 1) Danh sách điểm danh (full list with Roles, Seats, Status, Materials, Notes)
   * 2) Thống kê theo đơn vị
   * 3) Danh sách chưa điểm danh (Absent / Excused quick follow-up list)
   * 4) Nhật ký điểm danh (Event audit log)
   */
  static async exportExcel(id: string): Promise<Buffer> {
    const [conference, rows, events] = await Promise.all([
      prisma.conference.findUnique({ where: { id } }),
      this.participants(id),
      this.listEvents(id, 500),
    ]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Danh sách điểm danh');

    const checkedCount = rows.filter((r) => Boolean(r.checkedInAt)).length;
    const excusedCount = rows.filter((r) => !r.checkedInAt && r.status === 'EXCUSED').length;
    const staffRows = rows.filter((r) => isStaffPersonType(r.student.personType));
    const studentRows = rows.filter((r) => !isStaffPersonType(r.student.personType));

    const timeMeta = conference?.startTime
      ? ` (${conference.startTime}${conference.endTime ? ` - ${conference.endTime}` : ''})`
      : '';
    ws.addRow([`DANH SÁCH ĐIỂM DANH HỘI NGHỊ: ${conference?.name || id}`]);
    ws.addRow([
      `Mã: ${conference?.code || '—'} | Ngày: ${formatDateVN(conference?.eventDate) || '—'}${timeMeta} | Địa điểm: ${conference?.location || '—'} | Có mặt: ${checkedCount}/${rows.length} (CB: ${staffRows.filter((r) => r.checkedInAt).length}/${staffRows.length} • SV: ${studentRows.filter((r) => r.checkedInAt).length}/${studentRows.length} • Có phép: ${excusedCount}) | Xuất lúc: ${formatDateTimeVN(new Date())}`,
    ]);
    ws.addRow([]);

    ws.columns = [
      { width: 7 },
      { width: 15 },
      { width: 20 },
      { width: 16 },
      { width: 28 },
      { width: 30 },
      { width: 20 },
      { width: 12 },
      { width: 17 },
      { width: 21 },
      { width: 14 },
      { width: 24 },
      { width: 16 },
      { width: 15 },
      { width: 26 },
    ];
    ws.addRow([
      'STT',
      'Đối tượng',
      'Vai trò',
      'Mã CBNV / MSSV',
      'Họ và tên',
      'Đơn vị / Khoa / Phòng ban',
      'Chức danh / Khóa',
      'Vị trí ngồi',
      'Trạng thái',
      'Thời gian điểm danh',
      'Nhận tài liệu',
      'Ghi chú',
      'Mã RFID',
      'SĐT (SV)',
      'Email (SV)',
    ]);
    const hdr = ws.getRow(4);
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    hdr.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr.height = 24;
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 15 } };

    const deptMap = new Map<string, { total: number; checked: number; excused: number; staff: number; student: number }>();

    rows.forEach((p, idx) => {
      const staff = isStaffPersonType(p.student.personType);
      const dept = p.departmentSnapshot || p.student.department || 'Chưa phân đơn vị';
      const entry = deptMap.get(dept) || { total: 0, checked: 0, excused: 0, staff: 0, student: 0 };
      entry.total++;
      if (p.checkedInAt) entry.checked++;
      else if (p.status === 'EXCUSED') entry.excused++;
      if (staff) entry.staff++;
      else entry.student++;
      deptMap.set(dept, entry);

      const statusLabel = p.checkedInAt ? 'Đã điểm danh' : p.status === 'EXCUSED' ? 'Vắng có phép' : 'Chưa điểm danh';
      const row = ws.addRow([
        idx + 1,
        staff ? 'Cán bộ / GV' : 'Sinh viên',
        ROLE_LABELS_VN[normalizeDelegateRole(p.delegateRole)] || 'Đại biểu chính thức',
        sanitizeSpreadsheetCell(p.employeeCodeSnapshot || p.student.studentNo),
        sanitizeSpreadsheetCell(p.fullNameSnapshot || p.student.fullName),
        sanitizeSpreadsheetCell(p.departmentSnapshot || p.student.department),
        sanitizeSpreadsheetCell(p.positionSnapshot || (staff ? p.student.position : p.student.cohort)),
        sanitizeSpreadsheetCell(p.seatCode),
        statusLabel,
        p.checkedInAt ? formatDateTimeVN(p.checkedInAt) : '',
        p.materialsReceived ? 'Đã nhận' : '',
        sanitizeSpreadsheetCell(p.notes),
        sanitizeSpreadsheetCell(p.student.rfid),
        sanitizeSpreadsheetCell(staff ? '' : p.student.phone),
        sanitizeSpreadsheetCell(staff ? '' : p.student.email),
      ]);
      for (const c of [4, 8, 13, 14]) row.getCell(c).numFmt = '@';
    });

    // Sheet 2: Summary by Department
    const wsDept = wb.addWorksheet('Thống kê theo đơn vị');
    wsDept.addRow([`THỐNG KÊ ĐIỂM DANH THEO ĐƠN VỊ — ${conference?.name || id}`]);
    wsDept.addRow([
      `Tổng số: ${checkedCount}/${rows.length} đại biểu (${rows.length ? ((checkedCount / rows.length) * 100).toFixed(1) : '0'}%) | Cán bộ: ${staffRows.length} | Sinh viên: ${studentRows.length} | Có phép: ${excusedCount}`,
    ]);
    wsDept.addRow([]);
    wsDept.columns = [
      { width: 8 },
      { width: 36 },
      { width: 12 },
      { width: 12 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 14 },
      { width: 12 },
    ];
    wsDept.addRow([
      'STT',
      'Đơn vị / Khoa / Phòng ban',
      'Cán bộ / GV',
      'Sinh viên',
      'Tổng đại biểu',
      'Đã điểm danh',
      'Vắng có phép',
      'Chưa điểm danh',
      'Tỷ lệ (%)',
    ]);
    const hdr2 = wsDept.getRow(4);
    hdr2.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    hdr2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    hdr2.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr2.height = 24;
    wsDept.views = [{ state: 'frozen', ySplit: 4 }];

    Array.from(deptMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .forEach(([dept, stats], idx) => {
        wsDept.addRow([
          idx + 1,
          sanitizeSpreadsheetCell(dept),
          stats.staff,
          stats.student,
          stats.total,
          stats.checked,
          stats.excused,
          Math.max(0, stats.total - stats.checked - stats.excused),
          stats.total ? Number(((stats.checked / stats.total) * 100).toFixed(1)) : 0,
        ]);
      });

    // Sheet 3: Pending / Absent Delegates
    const wsAbsent = wb.addWorksheet('Chưa điểm danh');
    const pendingRows = rows.filter((r) => !r.checkedInAt);
    wsAbsent.addRow([`DANH SÁCH ĐẠI BIỂU CHƯA ĐIỂM DANH (${pendingRows.length} người) — ${conference?.name || id}`]);
    wsAbsent.addRow([]);
    wsAbsent.columns = [
      { width: 7 },
      { width: 15 },
      { width: 20 },
      { width: 16 },
      { width: 28 },
      { width: 30 },
      { width: 12 },
      { width: 16 },
      { width: 28 },
    ];
    wsAbsent.addRow(['STT', 'Đối tượng', 'Vai trò', 'Mã CBNV / MSSV', 'Họ và tên', 'Đơn vị', 'Vị trí ngồi', 'Trạng thái', 'Ghi chú']);
    const hdr3 = wsAbsent.getRow(3);
    hdr3.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    hdr3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFB45309' } };
    hdr3.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr3.height = 24;
    wsAbsent.views = [{ state: 'frozen', ySplit: 3 }];

    pendingRows.forEach((p, idx) => {
      const staff = isStaffPersonType(p.student.personType);
      const r = wsAbsent.addRow([
        idx + 1,
        staff ? 'Cán bộ / GV' : 'Sinh viên',
        ROLE_LABELS_VN[normalizeDelegateRole(p.delegateRole)] || 'Đại biểu chính thức',
        sanitizeSpreadsheetCell(p.employeeCodeSnapshot || p.student.studentNo),
        sanitizeSpreadsheetCell(p.fullNameSnapshot || p.student.fullName),
        sanitizeSpreadsheetCell(p.departmentSnapshot || p.student.department),
        sanitizeSpreadsheetCell(p.seatCode),
        p.status === 'EXCUSED' ? 'Vắng có phép' : 'Chưa điểm danh',
        sanitizeSpreadsheetCell(p.notes),
      ]);
      r.getCell(4).numFmt = '@';
      r.getCell(7).numFmt = '@';
    });

    // Sheet 4: Attendance Event Audit Log
    const wsEvents = wb.addWorksheet('Nhật ký điểm danh');
    wsEvents.addRow([`NHẬT KÝ SỰ KIỆN ĐIỂM DANH (${events.length} lượt gần nhất) — ${conference?.name || id}`]);
    wsEvents.addRow([]);
    wsEvents.columns = [
      { width: 22 },
      { width: 16 },
      { width: 28 },
      { width: 12 },
      { width: 18 },
      { width: 16 },
      { width: 24 },
    ];
    wsEvents.addRow(['Thời gian', 'Mã định danh', 'Họ và tên', 'Ghế', 'Hành động', 'Phương thức', 'Thiết bị / Người thao tác']);
    const hdr4 = wsEvents.getRow(3);
    hdr4.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    hdr4.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    hdr4.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr4.height = 24;
    wsEvents.views = [{ state: 'frozen', ySplit: 3 }];

    events.forEach((ev) => {
      wsEvents.addRow([
        formatDateTimeVN(ev.createdAt),
        sanitizeSpreadsheetCell(ev.participant?.employeeCodeSnapshot),
        sanitizeSpreadsheetCell(ev.participant?.fullNameSnapshot),
        sanitizeSpreadsheetCell(ev.participant?.seatCode),
        ev.action === 'CHECK_IN' ? 'Điểm danh vào' : 'Hủy điểm danh',
        ev.source,
        sanitizeSpreadsheetCell(ev.device?.name || ev.actor?.fullName || 'Hệ thống'),
      ]);
    });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
