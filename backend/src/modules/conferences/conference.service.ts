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
  errors: Array<{ row: number; reason: string }>;
  conflicts: Array<{ row: number; personCode: string; reason: string }>;
  warnings: Array<{ row: number; reason: string }>;
}

type DelegateRow = {
  row: number;
  code: string;
  personTypeHint: 'SINH_VIEN' | 'CAN_BO' | null;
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
  errors: [],
  conflicts: [],
  warnings: [],
});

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
    const rawSeat = get('Vị trí ngồi', 'Mã ghế', 'Số ghế', 'Ghế');

    rows.push({
      row: rowNumber,
      code,
      personTypeHint,
      department: get('Phòng ban/Bộ phận', 'Đơn vị / Phòng ban', 'Khoa / Đơn vị', 'Đơn vị', 'Khoa', 'Phòng ban') || null,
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

function summarizeConferenceParticipants(
  participants: Array<{ id: string; checkedInAt: Date | null; seatCode: string | null; student: { personType: string } }>
) {
  let checkedInCount = 0;
  let assignedSeatsCount = 0;
  let staffTotal = 0;
  let staffCheckedIn = 0;
  let studentTotal = 0;
  let studentCheckedIn = 0;

  for (const p of participants) {
    const checked = Boolean(p.checkedInAt);
    if (checked) checkedInCount++;
    if (p.seatCode && p.seatCode.trim()) assignedSeatsCount++;
    if (isStaffPersonType(p.student.personType)) {
      staffTotal++;
      if (checked) staffCheckedIn++;
    } else {
      studentTotal++;
      if (checked) studentCheckedIn++;
    }
  }
  return {
    totalParticipants: participants.length,
    checkedInCount,
    assignedSeatsCount,
    staffTotal,
    staffCheckedIn,
    studentTotal,
    studentCheckedIn,
  };
}

export class ConferenceService {
  static async list() {
    const conferences = await prisma.conference.findMany({
      orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }],
      include: {
        _count: { select: { participants: true, attendanceEvents: true } },
        participants: {
          select: {
            id: true,
            checkedInAt: true,
            seatCode: true,
            student: { select: { personType: true } },
          },
        },
      },
    });
    return conferences.map((c) => {
      const stats = summarizeConferenceParticipants(c.participants);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        description: c.description,
        eventDate: c.eventDate,
        location: c.location,
        status: c.status,
        createdBy: c.createdBy,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        _count: c._count,
        participants: c.participants.filter((p) => Boolean(p.checkedInAt)).map((p) => ({ id: p.id })),
        ...stats,
      };
    });
  }

  static async get(id: string) {
    const c = await prisma.conference.findUnique({
      where: { id },
      include: {
        _count: { select: { participants: true, attendanceEvents: true } },
        participants: {
          select: {
            id: true,
            checkedInAt: true,
            seatCode: true,
            student: { select: { personType: true } },
          },
        },
      },
    });
    if (!c) return null;
    const stats = summarizeConferenceParticipants(c.participants);
    return {
      ...c,
      participants: c.participants.filter((p) => Boolean(p.checkedInAt)).map((p) => ({ id: p.id })),
      ...stats,
    };
  }

  static async create(
    data: { code: string; name: string; description?: string | null; eventDate?: string | null; location?: string | null; status?: ConferenceStatus },
    actorId: string
  ) {
    const trimmedCode = data.code.trim();
    const existing = await prisma.conference.findUnique({ where: { code: trimmedCode } });
    if (existing) {
      const err: any = new Error(`Mã Hội nghị "${trimmedCode}" đã tồn tại`);
      err.httpStatus = 409;
      throw err;
    }
    const conference = await prisma.conference.create({
      data: {
        code: trimmedCode,
        name: data.name.trim(),
        description: data.description?.trim() || null,
        location: data.location?.trim() || null,
        eventDate: data.eventDate ? new Date(data.eventDate) : null,
        status: data.status || 'DRAFT',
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
        description: conference.description,
        eventDate: conference.eventDate?.toISOString() || null,
        location: conference.location,
        status: conference.status,
      },
    });
    emitToAdmin('conference:created', { conferenceId: conference.id });
    return conference;
  }

  static async update(
    id: string,
    data: { code?: string; name?: string; description?: string | null; eventDate?: string | null; location?: string | null; status?: ConferenceStatus },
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

    const updated = await prisma.conference.update({
      where: { id },
      data: {
        ...(data.code !== undefined ? { code: data.code.trim() } : {}),
        ...(data.name !== undefined ? { name: data.name.trim() } : {}),
        ...(data.description !== undefined ? { description: data.description?.trim() || null } : {}),
        ...(data.location !== undefined ? { location: data.location?.trim() || null } : {}),
        ...(data.eventDate !== undefined ? { eventDate: data.eventDate ? new Date(data.eventDate) : null } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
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
   * Universal Mixed Conference Excel Import: seamlessly supports BOTH Cán bộ/Giảng viên AND Sinh viên
   * in the same workbook, never rejecting existing students as conflicts and never mutating personType!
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
    summary.warnings = parsed.warnings;

    const resolvedAdminId = await prisma.admin
      .findUnique({ where: { id: options.adminId }, select: { id: true } })
      .then((a) => a?.id ?? null);

    const seen = new Set<string>();
    for (const row of parsed.rows) {
      const normalized = normalizeStudentNo(row.code);
      if (seen.has(normalized)) {
        summary.skippedRows++;
        continue;
      }
      seen.add(normalized);

      const existing = await prisma.student.findUnique({ where: { studentNoNormalized: normalized } });

      if (existing) {
        summary.existingProfiles++;
        const isExistingStaff = isStaffPersonType(existing.personType);
        if (isExistingStaff) summary.matchedStaff++;
        else summary.matchedStudents++;

        const participantExists = await prisma.conferenceParticipant.findUnique({
          where: { conferenceId_studentId: { conferenceId: id, studentId: existing.id } },
        });
        if (!participantExists) summary.newParticipants++;
        else summary.updatedParticipants++;

        if (!options.dryRun) {
          // Fill only missing fields on existing profile so we never corrupt official student/staff data
          // Never store dob/cccd/phone/email on staff profiles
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
            await prisma.student.update({ where: { id: existing.id }, data: updateData });
          }

          const snapshotPos = row.position || (isExistingStaff ? existing.position : existing.cohort ? `Sinh viên ${existing.cohort}` : 'Sinh viên');
          await prisma.conferenceParticipant.upsert({
            where: { conferenceId_studentId: { conferenceId: id, studentId: existing.id } },
            update: {
              employeeCodeSnapshot: existing.studentNo,
              fullNameSnapshot: existing.fullName,
              departmentSnapshot: row.department || existing.department,
              positionSnapshot: snapshotPos,
              ...(row.seatCode ? { seatCode: row.seatCode } : {}),
            },
            create: {
              conferenceId: id,
              studentId: existing.id,
              employeeCodeSnapshot: existing.studentNo,
              fullNameSnapshot: existing.fullName,
              departmentSnapshot: row.department || existing.department,
              positionSnapshot: snapshotPos,
              seatCode: row.seatCode || null,
            },
          });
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
          const created = await prisma.student.create({
            data: {
              studentNo: row.code,
              studentNoNormalized: normalized,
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
            },
          });
          await prisma.conferenceParticipant.create({
            data: {
              conferenceId: id,
              studentId: created.id,
              employeeCodeSnapshot: created.studentNo,
              fullNameSnapshot: created.fullName,
              departmentSnapshot: row.department,
              positionSnapshot: row.position || (cohort ? `Sinh viên ${cohort}` : null),
              seatCode: row.seatCode || null,
            },
          });
        }
      }
    }

    if (!options.dryRun) {
      await prisma.importLog.create({
        data: {
          fileName: options.fileName,
          sheetName: parsed.sheetName,
          source: 'CONFERENCE_EXCEL',
          totalRows: summary.totalRows,
          insertedRows: summary.newProfiles,
          updatedRows: summary.existingProfiles,
          conflictRows: summary.conflictRows,
          failedRows: summary.failedRows,
          skippedRows: summary.skippedRows,
          importedBy: resolvedAdminId,
          details: {
            matchedStudents: summary.matchedStudents,
            matchedStaff: summary.matchedStaff,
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
        newValue: summary as unknown as Prisma.InputJsonValue,
      });
      emitToAdmin('conference:participants_updated', { conferenceId: id });
    }
    return summary;
  }

  static async participants(id: string, search = '', filter?: { status?: string; department?: string; personType?: string }) {
    const q = search.trim();
    const where: Prisma.ConferenceParticipantWhereInput = { conferenceId: id };
    if (filter?.status === 'CHECKED_IN') where.checkedInAt = { not: null };
    else if (filter?.status === 'NOT_CHECKED_IN') where.checkedInAt = null;
    if (filter?.department) where.departmentSnapshot = filter.department;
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
            seatCode: m.seatCode?.trim().toUpperCase() || null,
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
      emitToAdmin('conference:participants_updated', { conferenceId: id });
    }
    return { added, skipped, checkInResult };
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
    emitToAdmin('conference:participants_updated', { conferenceId: id });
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
      emitToAdmin('conference:participants_updated', { conferenceId: id });
    }
    return { removed: res.count };
  }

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
    let checkedIn = 0;
    let alreadyChecked = 0;
    for (const pid of participantIds) {
      const r = await this.checkIn(id, pid, 'MANUAL', actorId, null);
      if (r.status === 'RECORDED') checkedIn++;
      else if (r.status === 'DUPLICATE') alreadyChecked++;
    }
    return { checkedIn, alreadyChecked };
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
          data: { checkedInAt },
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
          participant: { ...participant, checkedInAt: updated.checkedInAt },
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
              seatCode: p.seatCode || null,
            }
          : null,
      });
    }
    return result;
  }

  static async updateSeat(id: string, participantId: string, seatCode: string | null, actorId: string) {
    const participant = await prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
    if (!participant || participant.conferenceId !== id) return null;
    const cleanSeat = seatCode?.trim().toUpperCase() || null;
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

    const updatedCount = await prisma.$transaction(async (tx) => {
      let count = 0;
      for (const item of assignments) {
        const cleanSeat = item.seatCode?.trim().toUpperCase() || null;
        const res = await tx.conferenceParticipant.updateMany({
          where: { id: item.participantId, conferenceId: id },
          data: { seatCode: cleanSeat },
        });
        count += res.count;
      }
      return count;
    });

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
        if (!participant || participant.conferenceId !== id) return false;
        if (participant.checkedInAt) {
          const safeActorId = await resolveAdminActorId(tx, actorId);
          await tx.conferenceAttendanceEvent.create({
            data: { conferenceId: id, participantId, action: 'CANCEL_CHECK_IN', source: 'ADMIN', actorId: safeActorId },
          });
          await tx.conferenceParticipant.update({ where: { id: participantId }, data: { checkedInAt: null } });
        }
        return true;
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
      emitToConference(id, 'conference:participant_checkin_cancelled', { conferenceId: id, participantId });
    }
    return result;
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
        location: true,
        status: true,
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
          seatCode: true,
          checkedInAt: true,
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
    let assignedSeats = 0;
    let seatedCheckedIn = 0;

    const deptMap = new Map<
      string,
      { department: string; total: number; checkedIn: number; staffTotal: number; staffCheckedIn: number; studentTotal: number; studentCheckedIn: number }
    >();
    const timelineMap = new Map<string, { label: string; sortKey: number; count: number }>();

    const formatted = participants.map((p) => {
      const staff = isStaffPersonType(p.student.personType);
      const checked = Boolean(p.checkedInAt);
      const dept = (p.departmentSnapshot || p.student.department || 'Chưa phân đơn vị').trim() || 'Chưa phân đơn vị';
      const seat = p.seatCode?.trim() || null;

      if (checked) checkedIn++;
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
        staffTotal: 0,
        staffCheckedIn: 0,
        studentTotal: 0,
        studentCheckedIn: 0,
      };
      dEntry.total++;
      if (checked) dEntry.checkedIn++;
      if (staff) {
        dEntry.staffTotal++;
        if (checked) dEntry.staffCheckedIn++;
      } else {
        dEntry.studentTotal++;
        if (checked) dEntry.studentCheckedIn++;
      }
      deptMap.set(dept, dEntry);

      if (p.checkedInAt) {
        // Bucket into 5-minute intervals in Asia/Ho_Chi_Minh (+7)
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
        seatCode: seat,
        checkedInAt: p.checkedInAt ? p.checkedInAt.toISOString() : null,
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
      .slice(-18)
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
        percent: total > 0 ? Number(((checkedIn / total) * 100).toFixed(1)) : 0,
        staffTotal,
        staffCheckedIn,
        studentTotal,
        studentCheckedIn,
        assignedSeats,
        seatedCheckedIn,
      },
      recentCheckIns,
      departments,
      timeline,
      seats,
    };
  }

  static async listEvents(id: string, limit = 100) {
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
      seatCode: string | null;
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
      seatCode: participant.seatCode,
      personType: person.personType,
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
    let source = 'DATABASE';
    let rfidUpdated = false;
    let rfidUpdateType: string | undefined;

    if (person) {
      await prisma.nfcCard
        .updateMany({ where: { uid, studentId: person.id, status: 'ACTIVE' }, data: { lastScannedAt: new Date() } })
        .catch(() => {});
    } else {
      source = 'VINAID_API';
      const timeoutMs = await SettingsService.getNumber('VINAID_TIMEOUT_MS', 8000);
      const result = await VinaIdService.lookupByCardUid(uid, timeoutMs);
      if (!result.success || !result.studentNo) {
        return { success: false, status: 'NOT_FOUND', message: result.error || 'Không tìm thấy người tương ứng với thẻ NFC' };
      }
      person = await prisma.student.findUnique({ where: { studentNoNormalized: normalizeStudentNo(result.studentNo) } });
      if (!person) {
        return { success: false, status: 'PERSON_NOT_IN_DB', message: `Mã ${result.studentNo} không tồn tại trong hệ thống` };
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

  /**
   * 100% parity with ScanService.processQrScan + Student/Staff code scan:
   * Local DB fast-path (studentNoNormalized, qr_cards ACTIVE, students.qrBarcode) -> full parseQrContent (VinaID QR API, Base64, MSSV, CCCD QR) -> auto-cache verified QR!
   */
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

    // Fast-path local DB QR cache (identical to Attendance processQrScan)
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

    // Full QR parser (VinaID QR API, Base64, direct MSSV, CCCD QR, fixed QR, cardNumber)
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

    // Auto-cache verified QR payload into qr_cards + students.qrBarcode (just like Attendance)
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
      'Mã định danh',
      'Họ tên',
      'Đơn vị / Khoa / Phòng ban',
      'Chức danh / Khóa',
      'Ngày sinh',
      'Giới tính',
      'Số CCCD',
      'Số điện thoại',
      'Email',
      'Vị trí ngồi',
      'RFID',
      'Trạng thái điểm danh',
      'Thời gian điểm danh',
    ];
    const csv = [
      headers,
      ...rows.map((p, idx) => {
        const staff = isStaffPersonType(p.student.personType);
        return [
          idx + 1,
          staff ? 'Cán bộ / GV' : 'Sinh viên',
          p.employeeCodeSnapshot || p.student.studentNo,
          p.fullNameSnapshot || p.student.fullName,
          p.departmentSnapshot || p.student.department,
          p.positionSnapshot || (staff ? p.student.position : p.student.cohort),
          staff ? '' : p.student.dob,
          p.student.gender,
          staff ? '' : p.student.cccd,
          staff ? '' : p.student.phone,
          staff ? '' : p.student.email,
          p.seatCode,
          p.student.rfid,
          p.checkedInAt ? 'Đã điểm danh' : 'Chưa điểm danh',
          p.checkedInAt ? formatDateTimeVN(p.checkedInAt) : '',
        ];
      }),
    ]
      .map((row) => row.map((v) => `"${sanitizeSpreadsheetCell(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csv, 'utf8')]);
  }

  static async exportExcel(id: string): Promise<Buffer> {
    const [conference, rows] = await Promise.all([
      prisma.conference.findUnique({ where: { id } }),
      this.participants(id),
    ]);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Danh sách điểm danh');

    const checkedCount = rows.filter((r) => Boolean(r.checkedInAt)).length;
    const staffRows = rows.filter((r) => isStaffPersonType(r.student.personType));
    const studentRows = rows.filter((r) => !isStaffPersonType(r.student.personType));

    ws.addRow([`DANH SÁCH ĐIỂM DANH HỘI NGHỊ: ${conference?.name || id}`]);
    ws.addRow([
      `Mã: ${conference?.code || '—'} | Ngày: ${formatDateVN(conference?.eventDate) || '—'} | Địa điểm: ${conference?.location || '—'} | Tổng: ${checkedCount}/${rows.length} (CB: ${staffRows.filter((r) => r.checkedInAt).length}/${staffRows.length} • SV: ${studentRows.filter((r) => r.checkedInAt).length}/${studentRows.length}) | Xuất lúc: ${formatDateTimeVN(new Date())}`,
    ]);
    ws.addRow([]);

    ws.columns = [
      { width: 7 },
      { width: 15 },
      { width: 16 },
      { width: 28 },
      { width: 30 },
      { width: 22 },
      { width: 12 },
      { width: 18 },
      { width: 22 },
      { width: 18 },
      { width: 15 },
      { width: 28 },
    ];
    ws.addRow([
      'STT',
      'Đối tượng',
      'Mã CBNV / MSSV',
      'Họ và tên',
      'Đơn vị / Khoa / Phòng ban',
      'Chức danh / Khóa',
      'Vị trí ngồi',
      'Trạng thái',
      'Thời gian điểm danh',
      'Mã RFID',
      'Số điện thoại',
      'Email',
    ]);
    const hdr = ws.getRow(4);
    hdr.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    hdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    hdr.alignment = { vertical: 'middle', horizontal: 'center' };
    hdr.height = 24;
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 12 } };

    const deptMap = new Map<string, { total: number; checked: number; staff: number; student: number }>();

    rows.forEach((p, idx) => {
      const staff = isStaffPersonType(p.student.personType);
      const dept = p.departmentSnapshot || p.student.department || 'Chưa phân đơn vị';
      const entry = deptMap.get(dept) || { total: 0, checked: 0, staff: 0, student: 0 };
      entry.total++;
      if (p.checkedInAt) entry.checked++;
      if (staff) entry.staff++;
      else entry.student++;
      deptMap.set(dept, entry);

      const row = ws.addRow([
        idx + 1,
        staff ? 'Cán bộ / GV' : 'Sinh viên',
        sanitizeSpreadsheetCell(p.employeeCodeSnapshot || p.student.studentNo),
        sanitizeSpreadsheetCell(p.fullNameSnapshot || p.student.fullName),
        sanitizeSpreadsheetCell(p.departmentSnapshot || p.student.department),
        sanitizeSpreadsheetCell(p.positionSnapshot || (staff ? p.student.position : p.student.cohort)),
        sanitizeSpreadsheetCell(p.seatCode),
        p.checkedInAt ? 'Đã điểm danh' : 'Chưa điểm danh',
        p.checkedInAt ? formatDateTimeVN(p.checkedInAt) : '',
        sanitizeSpreadsheetCell(p.student.rfid),
        sanitizeSpreadsheetCell(staff ? '' : p.student.phone),
        sanitizeSpreadsheetCell(staff ? '' : p.student.email),
      ]);
      for (const c of [3, 7, 10, 11]) row.getCell(c).numFmt = '@';
    });

    // Sheet 2: Summary by Department
    const wsDept = wb.addWorksheet('Thống kê theo đơn vị');
    wsDept.addRow([`THỐNG KÊ ĐIỂM DANH THEO ĐƠN VỊ — ${conference?.name || id}`]);
    wsDept.addRow([
      `Tổng số: ${checkedCount}/${rows.length} đại biểu (${rows.length ? ((checkedCount / rows.length) * 100).toFixed(1) : '0'}%) | Cán bộ: ${staffRows.length} | Sinh viên: ${studentRows.length}`,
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
      { width: 12 },
    ];
    wsDept.addRow(['STT', 'Đơn vị / Khoa / Phòng ban', 'Cán bộ / GV', 'Sinh viên', 'Tổng đại biểu', 'Đã điểm danh', 'Chưa điểm danh', 'Tỷ lệ (%)']);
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
          stats.total - stats.checked,
          stats.total ? Number(((stats.checked / stats.total) * 100).toFixed(1)) : 0,
        ]);
      });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
