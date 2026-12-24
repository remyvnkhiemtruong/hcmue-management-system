import ExcelJS from 'exceljs';
import { ConferenceStatus, Prisma, RfidUpdateType } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import { isValidRfidUid, maskIdentifier, normalizeRfidUid, normalizeStudentNo, normalizeVietnamese, sanitizeSpreadsheetCell } from '../../utils/normalize';
import { VinaIdService } from '../../services/vinaid.service';
import { SettingsService } from '../../services/settings.service';
import { emitToAdmin } from '../../sockets/socket.service';

export interface ConferenceImportSummary {
  totalRows: number;
  newProfiles: number;
  existingProfiles: number;
  newParticipants: number;
  skippedRows: number;
  failedRows: number;
  conflictRows: number;
  errors: Array<{ row: number; reason: string }>;
  conflicts: Array<{ row: number; personCode: string; reason: string }>;
  warnings: Array<{ row: number; reason: string }>;
}

type EmployeeRow = {
  row: number;
  code: string;
  department: string | null;
  position: string | null;
  fullName: string;
  dob: string | null;
  gender: string | null;
  cccd: string | null;
  birthplace: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  service: string | null;
};

const emptySummary = (): ConferenceImportSummary => ({ totalRows: 0, newProfiles: 0, existingProfiles: 0, newParticipants: 0, skippedRows: 0, failedRows: 0, conflictRows: 0, errors: [], conflicts: [], warnings: [] });

function cellText(value: ExcelJS.CellValue, numberFormat?: string): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object' && 'text' in value) return String(value.text ?? '').trim();
  if (typeof value === 'object' && 'result' in value) return String(value.result ?? '').trim();
  if (typeof value === 'number' && /^0+$/.test(numberFormat || '')) return String(Math.trunc(value)).padStart(numberFormat!.length, '0');
  return String(value).trim();
}

export async function parseConferenceWorkbook(buffer: Buffer): Promise<{ sheetName: string; rows: EmployeeRow[]; warnings: ConferenceImportSummary['warnings']; totalRows: number; failedRows: number }> {
  const workbook = new ExcelJS.Workbook();
  const summary = emptySummary();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  {
    const sheet = workbook.getWorksheet('Giang vien - CBNV');
    if (!sheet) throw new Error('Không tìm thấy sheet Giang vien - CBNV');
    let headerRow = 0;
    const columns = new Map<string, number>();
    sheet.eachRow((row, rowNumber) => {
      if (headerRow) return;
      const values = row.values as ExcelJS.CellValue[];
      const found = new Map<string, number>();
      for (let c = 1; c < values.length; c++) {
        const label = normalizeVietnamese(cellText(values[c])).replace(/\s+/g, ' ');
        if (label) found.set(label, c);
      }
      if (found.has('ma cbnv') && found.has('ho ten')) {
        headerRow = rowNumber;
        for (const [label, col] of found) columns.set(label, col);
      }
    });
    if (!headerRow) throw new Error('Không tìm thấy dòng tiêu đề có Mã CBNV và Họ tên');
    const col = (label: string) => columns.get(normalizeVietnamese(label).replace(/\s+/g, ' ')) || 0;
    const rows: EmployeeRow[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber <= headerRow) return;
      const get = (label: string) => { const cell = row.getCell(col(label)); return cellText(cell.value, cell.numFmt); };
      const code = get('Mã CBNV');
      const fullName = get('Họ tên');
      if (!code && !fullName) return;
      summary.totalRows++;
      if (!code || !fullName) {
        summary.failedRows++;
        summary.warnings.push({ row: rowNumber, reason: 'Thiếu Mã CBNV hoặc Họ tên' });
        return;
      }
      const dob = get('Ngày sinh');
      if (dob && (/\b(?:30|31)\/02\b|\b29\/02\/(?!\d{4})/.test(dob) || /\/30(?:5[0-9]|[6-9]\d)\b/.test(dob))) {
        summary.warnings.push({ row: rowNumber, reason: `Ngày sinh bất thường được giữ nguyên dạng văn bản: ${dob}` });
      } else if (dob && /\d{4}/.test(dob) && Number(dob.slice(-4)) > new Date().getFullYear() + 1) {
        summary.warnings.push({ row: rowNumber, reason: `Ngày sinh bất thường được giữ nguyên dạng văn bản: ${dob}` });
      }
      rows.push({ row: rowNumber, code, department: get('Phòng ban/Bộ phận') || null, position: get('Chức danh') || null, fullName, dob: dob || null, gender: get('Giới tính') || null, cccd: get('Số CCCD') || null, birthplace: get('Nơi sinh') || null, address: get('Địa chỉ') || null, phone: get('Số điện thoại') || null, email: get('Email') || null, service: get('Đăng ký dịch vụ') || null });
    });
    return { sheetName: sheet.name, rows, warnings: summary.warnings, totalRows: summary.totalRows, failedRows: summary.failedRows };
  }
}

export class ConferenceService {
  static async list() {
    return prisma.conference.findMany({ orderBy: [{ eventDate: 'desc' }, { createdAt: 'desc' }], include: { _count: { select: { participants: true } }, participants: { where: { checkedInAt: { not: null } }, select: { id: true } } } });
  }

  static async get(id: string) {
    return prisma.conference.findUnique({ where: { id }, include: { _count: { select: { participants: true } }, participants: { where: { checkedInAt: { not: null } }, select: { id: true } } } });
  }

  static async create(data: { code: string; name: string; description?: string; eventDate?: string; location?: string }, actorId: string) {
    const conference = await prisma.conference.create({ data: { ...data, eventDate: data.eventDate ? new Date(data.eventDate) : null, createdBy: actorId } });
    await prisma.auditLog.create({ data: { adminId: actorId, action: 'CONFERENCE_CREATED', targetType: 'Conference', targetId: conference.id, newValue: { code: conference.code, name: conference.name, description: conference.description, eventDate: conference.eventDate?.toISOString() || null, location: conference.location, status: conference.status } } });
    return conference;
  }

  static async updateStatus(id: string, status: ConferenceStatus, actorId: string) {
    const conference = await prisma.conference.update({ where: { id }, data: { status } });
    await prisma.auditLog.create({ data: { adminId: actorId, action: `CONFERENCE_${status}`, targetType: 'Conference', targetId: id, newValue: { status } } });
    emitToAdmin(status === 'OPEN' ? 'conference:opened' : status === 'CLOSED' ? 'conference:closed' : 'conference:updated', { conferenceId: id, status });
    return conference;
  }

  static async importParticipants(id: string, buffer: Buffer, options: { dryRun: boolean; adminId: string; fileName: string }) {
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) throw new Error('CONFERENCE_NOT_FOUND');
    const parsed = await parseConferenceWorkbook(buffer);
    const summary = emptySummary();
    summary.totalRows = parsed.totalRows;
    summary.failedRows = parsed.failedRows;
    summary.warnings = parsed.warnings;
    const seen = new Set<string>();
    for (const employee of parsed.rows) {
      const normalized = normalizeStudentNo(employee.code);
      if (seen.has(normalized)) { summary.skippedRows++; continue; }
      seen.add(normalized);
      const existing = await prisma.student.findUnique({ where: { studentNoNormalized: normalized } });
      if (existing && existing.personType !== 'GIANG_VIEN_CBNV') {
        summary.conflictRows++;
        summary.conflicts.push({ row: employee.row, personCode: employee.code, reason: `Mã CBNV trùng hồ sơ ${existing.personType}` });
        continue;
      }
      if (existing) {
        const duplicates = await prisma.student.findMany({ where: { id: { not: existing.id }, OR: [ ...(employee.cccd ? [{ cccd: employee.cccd }] : []), ...(employee.email ? [{ email: employee.email }] : []), ...(employee.phone ? [{ phone: employee.phone }] : []) ] }, select: { id: true, studentNo: true } });
        if (duplicates.length) {
          summary.conflictRows++;
          summary.conflicts.push({ row: employee.row, personCode: employee.code, reason: `Thông tin CCCD/email/điện thoại trùng hồ sơ khác (${duplicates.map((d) => d.studentNo).join(', ')})` });
          continue;
        }
        summary.existingProfiles++;
        const participantExists = await prisma.conferenceParticipant.findUnique({ where: { conferenceId_studentId: { conferenceId: id, studentId: existing.id } } });
        if (!participantExists) summary.newParticipants++;
        if (!options.dryRun) {
          const updated = await prisma.student.update({ where: { id: existing.id }, data: { fullName: employee.fullName, fullNameNormalized: normalizeVietnamese(employee.fullName), department: employee.department || existing.department, position: employee.position || existing.position, dob: employee.dob || existing.dob, gender: employee.gender || existing.gender, cccd: employee.cccd || existing.cccd, birthplace: employee.birthplace || existing.birthplace, address: employee.address || existing.address, email: employee.email || existing.email, phone: employee.phone || existing.phone, serviceRegistration: employee.service || existing.serviceRegistration, personType: 'GIANG_VIEN_CBNV' } });
          await prisma.conferenceParticipant.upsert({ where: { conferenceId_studentId: { conferenceId: id, studentId: updated.id } }, update: { employeeCodeSnapshot: employee.code, fullNameSnapshot: employee.fullName, departmentSnapshot: employee.department, positionSnapshot: employee.position }, create: { conferenceId: id, studentId: updated.id, employeeCodeSnapshot: employee.code, fullNameSnapshot: employee.fullName, departmentSnapshot: employee.department, positionSnapshot: employee.position } });
          await prisma.auditLog.create({ data: { adminId: options.adminId, action: 'CONFERENCE_PERSON_UPDATED', targetType: 'Student', targetId: updated.id, newValue: { employeeCode: employee.code, fullName: employee.fullName } } });
        }
      } else {
        summary.newProfiles++;
        summary.newParticipants++;
        if (!options.dryRun) {
          const created = await prisma.student.create({ data: { studentNo: employee.code, studentNoNormalized: normalized, fullName: employee.fullName, fullNameNormalized: normalizeVietnamese(employee.fullName), department: employee.department, position: employee.position, dob: employee.dob, gender: employee.gender, cccd: employee.cccd, birthplace: employee.birthplace, address: employee.address, email: employee.email, phone: employee.phone, serviceRegistration: employee.service, personType: 'GIANG_VIEN_CBNV' } });
          await prisma.conferenceParticipant.create({ data: { conferenceId: id, studentId: created.id, employeeCodeSnapshot: employee.code, fullNameSnapshot: employee.fullName, departmentSnapshot: employee.department, positionSnapshot: employee.position } });
          await prisma.auditLog.create({ data: { adminId: options.adminId, action: 'CONFERENCE_PERSON_CREATED', targetType: 'Student', targetId: created.id, newValue: { employeeCode: employee.code, fullName: employee.fullName } } });
        }
      }
    }
    if (!options.dryRun) {
      await prisma.importLog.create({ data: { fileName: options.fileName, sheetName: parsed.sheetName, source: 'CONFERENCE_EXCEL', totalRows: summary.totalRows, insertedRows: summary.newProfiles, updatedRows: summary.existingProfiles, conflictRows: summary.conflictRows, failedRows: summary.failedRows, skippedRows: summary.skippedRows, importedBy: options.adminId, details: { conflicts: summary.conflicts.slice(0, 100), warnings: summary.warnings.slice(0, 100) } } });
      await prisma.auditLog.create({ data: { adminId: options.adminId, action: 'CONFERENCE_IMPORT', targetType: 'Conference', targetId: id, newValue: summary as unknown as Prisma.InputJsonValue } });
    }
    return summary;
  }

  static async participants(id: string, search = '') {
    const q = search.trim();
    return prisma.conferenceParticipant.findMany({ where: { conferenceId: id, ...(q ? { OR: [{ employeeCodeSnapshot: { contains: q, mode: 'insensitive' } }, { fullNameSnapshot: { contains: q, mode: 'insensitive' } }, { departmentSnapshot: { contains: q, mode: 'insensitive' } }, { positionSnapshot: { contains: q, mode: 'insensitive' } }, { student: { studentNoNormalized: { contains: normalizeStudentNo(q) } } }, { student: { fullNameNormalized: { contains: normalizeVietnamese(q) } } }] } : {}) }, orderBy: [{ checkedInAt: 'desc' }, { employeeCodeSnapshot: 'asc' }], include: { student: { select: { id: true, personType: true, studentNo: true, fullName: true, department: true, position: true, dob: true, gender: true, cccd: true, phone: true, email: true, rfid: true } } } });
  }

  static async checkIn(id: string, participantId: string, source: 'NFC' | 'MANUAL' | 'ADMIN', actorId: string | null, deviceId: string | null, requestId?: string) {
    const result = await prisma.$transaction(async (tx) => {
      const conference = await tx.conference.findUnique({ where: { id } });
      if (!conference) return { success: false, status: 'CONFERENCE_NOT_FOUND' };
      if (conference.status !== 'OPEN') return { success: false, status: 'CONFERENCE_CLOSED' };
      const participant = await tx.conferenceParticipant.findUnique({ where: { id: participantId }, include: { student: true } });
      if (!participant || participant.conferenceId !== id) return { success: false, status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE' };
      const checkedInAt = new Date();
      const updatedCount = await tx.conferenceParticipant.updateMany({ where: { id: participantId, conferenceId: id, checkedInAt: null }, data: { checkedInAt } });
      if (updatedCount.count === 0) {
        const current = await tx.conferenceParticipant.findUnique({ where: { id: participantId }, include: { student: true } });
        return { success: true, status: 'DUPLICATE', checkedInAt: current?.checkedInAt || null, participant: current || participant };
      }
      const updated = await tx.conferenceParticipant.findUniqueOrThrow({ where: { id: participantId } });
      await tx.conferenceAttendanceEvent.create({ data: { conferenceId: id, participantId, action: 'CHECK_IN', source, actorId, deviceId, requestId } });
      await tx.auditLog.create({ data: { adminId: actorId, action: 'CONFERENCE_CHECK_IN', targetType: 'ConferenceParticipant', targetId: participantId, newValue: { source, conferenceId: id } } });
      return { success: true, status: 'RECORDED', checkedInAt, participant: { ...participant, checkedInAt: updated.checkedInAt } };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.status === 'RECORDED') emitToAdmin('conference:participant_checked_in', { conferenceId: id, participantId, checkedInAt: result.checkedInAt });
    return result;
  }

  static async updateSeat(id: string, participantId: string, seatCode: string | null, actorId: string) {
    const participant = await prisma.conferenceParticipant.findUnique({ where: { id: participantId } });
    if (!participant || participant.conferenceId !== id) return null;
    const updated = await prisma.conferenceParticipant.update({ where: { id: participantId }, data: { seatCode: seatCode?.trim() || null } });
    await prisma.auditLog.create({ data: { adminId: actorId, action: 'CONFERENCE_SEAT_UPDATED', targetType: 'ConferenceParticipant', targetId: participantId, oldValue: { seatCode: participant.seatCode }, newValue: { seatCode: updated.seatCode } } });
    return updated;
  }

  static async cancelCheckIn(id: string, participantId: string, actorId: string) {
    const result = await prisma.$transaction(async (tx) => {
      const participant = await tx.conferenceParticipant.findUnique({ where: { id: participantId } });
      if (!participant || participant.conferenceId !== id) return false;
      if (participant.checkedInAt) {
        await tx.conferenceAttendanceEvent.create({ data: { conferenceId: id, participantId, action: 'CANCEL_CHECK_IN', source: 'ADMIN', actorId } });
        await tx.conferenceParticipant.update({ where: { id: participantId }, data: { checkedInAt: null } });
        await tx.auditLog.create({ data: { adminId: actorId, action: 'CONFERENCE_CHECK_IN_CANCELLED', targetType: 'ConferenceParticipant', targetId: participantId } });
      }
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result) emitToAdmin('conference:participant_checkin_cancelled', { conferenceId: id, participantId });
    return result;
  }

  static async scanNfc(id: string, rawUid: string, ctx: { requestId?: string; platform?: string; deviceId?: string | null; actorId?: string | null; canUpdateRfid: boolean }) {
    const uid = normalizeRfidUid(rawUid);
    if (!isValidRfidUid(uid)) return { success: false, status: 'INVALID_UID', message: 'UID thẻ NFC không hợp lệ' };
    const conference = await prisma.conference.findUnique({ where: { id } });
    if (!conference) return { success: false, status: 'CONFERENCE_NOT_FOUND', message: 'Không tìm thấy Hội nghị' };
    if (conference.status !== 'OPEN') return { success: false, status: 'CONFERENCE_CLOSED', message: 'Hội nghị chưa mở hoặc đã đóng' };
    if (ctx.requestId) {
      const previous = await prisma.conferenceAttendanceEvent.findUnique({ where: { requestId: ctx.requestId }, include: { participant: { include: { student: true } } } });
      if (previous) return { success: true, status: previous.action === 'CHECK_IN' ? 'DUPLICATE' : 'RECORDED', checkedInAt: previous.participant.checkedInAt, participant: previous.participant, rfidUpdated: false };
    }
    let person = await prisma.student.findUnique({ where: { rfid: uid } });
    let source = 'DATABASE';
    let rfidUpdated = false;
    let rfidUpdateType: string | undefined;
    if (!person) {
      source = 'VINAID_API';
      const timeoutMs = await SettingsService.getNumber('VINAID_TIMEOUT_MS', 8000);
      const result = await VinaIdService.lookupByCardUid(uid, timeoutMs);
      if (!result.success || !result.studentNo) return { success: false, status: 'NOT_FOUND', message: result.error || 'Không tìm thấy người tương ứng với thẻ NFC' };
      person = await prisma.student.findUnique({ where: { studentNoNormalized: normalizeStudentNo(result.studentNo) } });
      if (!person) return { success: false, status: 'PERSON_NOT_IN_DB', message: `Mã ${result.studentNo} không tồn tại trong hệ thống` };
      const autoRegister = await SettingsService.getBool('AUTO_REGISTER_RFID', true);
      const autoReplace = await SettingsService.getBool('AUTO_REPLACE_RFID', true);
      const update = await prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ id: string; student_no: string; rfid: string | null }>>`SELECT id, student_no, rfid FROM students WHERE id = ${person!.id} FOR UPDATE`;
        const other = await tx.student.findFirst({ where: { rfid: uid, id: { not: person!.id } } });
        if (other) {
          await tx.nfcCard.create({ data: { uid, studentId: person!.id, status: 'CONFLICT' } });
          await tx.rfidUpdateLog.create({ data: { studentId: person!.id, studentNo: person!.studentNo, oldRfid: locked.rfid, newRfid: uid, updateType: RfidUpdateType.AUTO_REPLACE, source: 'VINAID_API', deviceId: ctx.deviceId || null, reason: `Xung đột UID với ${other.studentNo}`, status: 'CONFLICT' } });
          return { conflict: true as const, type: '' };
        }
        if (locked.rfid === uid) return { conflict: false as const, type: '' };
        if (!ctx.canUpdateRfid || (!locked.rfid && !autoRegister) || (locked.rfid && !autoReplace)) return { conflict: false as const, type: '' };
        const type = locked.rfid ? 'AUTO_REPLACE' : 'AUTO_REGISTER';
        if (locked.rfid) await tx.nfcCard.updateMany({ where: { studentId: person!.id, status: 'ACTIVE' }, data: { status: 'REPLACED', revokedAt: new Date(), replacedBy: uid } });
        await tx.student.update({ where: { id: person!.id }, data: { rfid: uid, rfidUpdatedAt: new Date() } });
        await tx.nfcCard.create({ data: { uid, studentId: person!.id, status: 'ACTIVE', lastScannedAt: new Date() } });
        await tx.rfidUpdateLog.create({ data: { studentId: person!.id, studentNo: person!.studentNo, oldRfid: locked.rfid, newRfid: uid, updateType: type as RfidUpdateType, source: 'VINAID_API', deviceId: ctx.deviceId || null, reason: 'VinaID xác minh trong chế độ Hội nghị', status: 'SUCCESS' } });
        return { conflict: false as const, type };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      if (update.conflict) return { success: false, status: 'RFID_CONFLICT', message: 'UID đang thuộc về hồ sơ khác' };
      rfidUpdateType = update.type || undefined;
      rfidUpdated = Boolean(update.type);
      person = await prisma.student.findUniqueOrThrow({ where: { id: person.id } });
    }
    const participant = await prisma.conferenceParticipant.findUnique({ where: { conferenceId_studentId: { conferenceId: id, studentId: person.id } }, include: { student: true } });
    if (!participant) return { success: false, status: 'PERSON_NOT_REGISTERED_FOR_CONFERENCE', message: 'Người này chưa có trong danh sách Hội nghị' };
    const checkIn = await this.checkIn(id, participant.id, 'NFC', ctx.actorId || null, ctx.deviceId || null, ctx.requestId);
    if (checkIn.status === 'RECORDED') emitToAdmin('conference:participant_checked_in', { conferenceId: id, participantId: participant.id, checkedInAt: checkIn.checkedInAt });
    if (rfidUpdated) emitToAdmin(rfidUpdateType === 'AUTO_REGISTER' ? 'conference:rfid_registered' : 'conference:rfid_replaced', { conferenceId: id, studentId: person.id, personCode: person.studentNo, rfid: maskIdentifier(uid) });
    return { ...checkIn, personType: person.personType, rfidUpdated, ...(rfidUpdateType ? { rfidUpdateType } : {}), participant: checkIn.participant ? { id: participant.id, personId: person.id, personCode: participant.employeeCodeSnapshot || person.studentNo, fullName: participant.fullNameSnapshot || person.fullName, department: participant.departmentSnapshot || person.department, position: participant.positionSnapshot || person.position, seatCode: participant.seatCode, personType: person.personType } : undefined, source };
  }

  static async exportCsv(id: string) {
    const rows = await this.participants(id);
    const headers = ['Mã CBNV', 'Họ tên', 'Phòng ban/Bộ phận', 'Chức danh', 'Ngày sinh', 'Giới tính', 'Số CCCD', 'Số điện thoại', 'Email', 'Vị trí ngồi', 'RFID', 'Trạng thái điểm danh', 'Thời gian điểm danh'];
    const csv = [headers, ...rows.map((p) => [p.employeeCodeSnapshot || p.student.studentNo, p.fullNameSnapshot || p.student.fullName, p.departmentSnapshot || p.student.department, p.positionSnapshot || p.student.position, p.student.dob, p.student.gender, p.student.cccd, p.student.phone, p.student.email, p.seatCode, p.student.rfid, p.checkedInAt ? 'Đã điểm danh' : 'Chưa điểm danh', p.checkedInAt?.toISOString()])].map((row) => row.map((v) => `"${sanitizeSpreadsheetCell(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csv, 'utf8')]);
  }
}
