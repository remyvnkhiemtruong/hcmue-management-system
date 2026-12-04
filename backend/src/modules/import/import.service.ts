import ExcelJS from 'exceljs';
import { Prisma, RfidUpdateType } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import {
  isValidRfidUid,
  normalizeRfidUid,
  normalizeStudentNo,
  normalizeVietnamese,
  sha256,
} from '../../utils/normalize';

export interface ImportSummary {
  totalRows: number;
  insertedRows: number;
  updatedRows: number;
  conflictRows: number;
  failedRows: number;
  skippedRows: number;
  conflicts: Array<{ row: number; studentNo: string; reason: string }>;
  errors: Array<{ row: number; reason: string }>;
}

function cellStr(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && 'text' in val) return String((val as { text: string }).text).trim();
  if (typeof val === 'object' && 'result' in val) return String((val as { result: unknown }).result ?? '').trim();
  return String(val).trim();
}

function parseDateValue(val: ExcelJS.CellValue): Date | null {
  if (!val) return null;
  if (val instanceof Date) return val;
  const s = cellStr(val);
  if (!s) return null;
  // Try DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return new Date(Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])));
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export class ImportService {
  /**
   * Import HCMUE - RFID.xlsx (Sheet: Danhsach)
   * Preserves leading zeros, does NOT overwrite newer verified RFID in DB.
   */
  static async importRfidExcel(
    filePathOrBuffer: string | Buffer,
    options?: { dryRun?: boolean; adminId?: string; fileName?: string }
  ): Promise<ImportSummary> {
    const wb = new ExcelJS.Workbook();
    if (typeof filePathOrBuffer === 'string') {
      await wb.xlsx.readFile(filePathOrBuffer);
    } else {
      await wb.xlsx.load(filePathOrBuffer as unknown as ArrayBuffer);
    }

    const ws = wb.getWorksheet('Danhsach') || wb.worksheets[0];
    const summary: ImportSummary = {
      totalRows: 0,
      insertedRows: 0,
      updatedRows: 0,
      conflictRows: 0,
      failedRows: 0,
      skippedRows: 0,
      conflicts: [],
      errors: [],
    };

    if (!ws) return summary;

    // Load existing students and RFIDs into memory for fast batch processing
    const existingStudents = await prisma.student.findMany({
      select: { id: true, studentNo: true, studentNoNormalized: true, rfid: true, rfidUpdatedAt: true },
    });
    const byNormMssv = new Map(existingStudents.map((s) => [s.studentNoNormalized, s]));
    const rfidOwner = new Map<string, string>();
    for (const s of existingStudents) {
      if (s.rfid) rfidOwner.set(s.rfid, s.studentNoNormalized);
    }

    const toInsert: Prisma.StudentCreateManyInput[] = [];
    const seenMssv = new Set<string>();

    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // header
      const sttRaw = cellStr(row.getCell(1).value);
      const studentNo = cellStr(row.getCell(2).value);
      const fullName = cellStr(row.getCell(3).value);
      const department = cellStr(row.getCell(4).value) || null;
      const rfidRaw = cellStr(row.getCell(5).value);
      const cohort = cellStr(row.getCell(6).value) || null;

      if (!studentNo && !fullName) return; // empty row
      summary.totalRows++;

      if (!studentNo || !fullName) {
        summary.failedRows++;
        summary.errors.push({ row: rowNumber, reason: 'Thiếu MSSV hoặc Họ và tên' });
        return;
      }

      const normMssv = normalizeStudentNo(studentNo);
      if (seenMssv.has(normMssv)) {
        summary.skippedRows++;
        return;
      }
      seenMssv.add(normMssv);

      let rfid: string | null = rfidRaw ? normalizeRfidUid(rfidRaw) : null;
      if (rfid && !isValidRfidUid(rfid)) {
        summary.conflicts.push({ row: rowNumber, studentNo, reason: `RFID không hợp lệ: ${rfidRaw}` });
        rfid = null;
      }

      if (rfid) {
        const owner = rfidOwner.get(rfid);
        if (owner && owner !== normMssv) {
          summary.conflictRows++;
          summary.conflicts.push({
            row: rowNumber,
            studentNo,
            reason: `Trùng RFID ${rfid} với MSSV ${owner}`,
          });
          rfid = null;
        }
      }

      const existing = byNormMssv.get(normMssv);
      const stt = sttRaw && Number.isFinite(Number(sttRaw)) ? Math.round(Number(sttRaw)) : null;

      if (!existing) {
        if (rfid) rfidOwner.set(rfid, normMssv);
        toInsert.push({
          stt,
          studentNo,
          studentNoNormalized: normMssv,
          fullName,
          fullNameNormalized: normalizeVietnamese(fullName),
          department,
          cohort,
          rfid,
        });
        summary.insertedRows++;
      } else {
        // Do NOT overwrite an existing verified RFID with a different one from Excel
        if (rfid && existing.rfid && existing.rfid !== rfid) {
          summary.conflictRows++;
          summary.conflicts.push({
            row: rowNumber,
            studentNo,
            reason: `Giữ RFID hiện tại trong DB (${existing.rfid}), không ghi đè bằng Excel (${rfid})`,
          });
        } else {
          summary.skippedRows++;
        }
      }
    });

    if (!options?.dryRun && toInsert.length > 0) {
      const BATCH_SIZE = 1000;
      for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
        const batch = toInsert.slice(i, i + BATCH_SIZE);
        await prisma.student.createMany({ data: batch, skipDuplicates: true });
      }
      // Also create ACTIVE nfc_cards for newly inserted students with RFID
      const insertedWithRfid = await prisma.student.findMany({
        where: { rfid: { not: null }, nfcCards: { none: {} } },
        select: { id: true, rfid: true },
      });
      if (insertedWithRfid.length > 0) {
        for (let i = 0; i < insertedWithRfid.length; i += 1000) {
          const chunk = insertedWithRfid.slice(i, i + 1000);
          await prisma.nfcCard.createMany({
            data: chunk.map((s) => ({
              uid: s.rfid!,
              studentId: s.id,
              status: 'ACTIVE',
            })),
            skipDuplicates: true,
          });
        }
      }
    }

    if (!options?.dryRun) {
      await prisma.importLog.create({
        data: {
          fileName: options?.fileName || 'HCMUE - RFID.xlsx',
          sheetName: ws.name,
          source: 'EXCEL',
          totalRows: summary.totalRows,
          insertedRows: summary.insertedRows,
          updatedRows: summary.updatedRows,
          conflictRows: summary.conflictRows,
          failedRows: summary.failedRows,
          skippedRows: summary.skippedRows,
          importedBy: options?.adminId || null,
          status: 'COMPLETED',
          details: { conflicts: summary.conflicts.slice(0, 100), errors: summary.errors.slice(0, 100) },
        },
      });
    }

    return summary;
  }

  /**
   * Import Thông tin tình nguyện.xlsx (11 sheets, deduplicating DATA and Trang tính2)
   */
  static async importVolunteerExcel(
    filePathOrBuffer: string | Buffer,
    options?: { dryRun?: boolean; adminId?: string; fileName?: string }
  ): Promise<ImportSummary> {
    const wb = new ExcelJS.Workbook();
    if (typeof filePathOrBuffer === 'string') {
      await wb.xlsx.readFile(filePathOrBuffer);
    } else {
      await wb.xlsx.load(filePathOrBuffer as unknown as ArrayBuffer);
    }

    const summary: ImportSummary = {
      totalRows: 0,
      insertedRows: 0,
      updatedRows: 0,
      conflictRows: 0,
      failedRows: 0,
      skippedRows: 0,
      conflicts: [],
      errors: [],
    };

    const students = await prisma.student.findMany({
      select: { id: true, studentNoNormalized: true },
    });
    const studentByNorm = new Map(students.map((s) => [s.studentNoNormalized, s.id]));

    const existingKeys = new Set(
      (
        await prisma.volunteerRecord.findMany({
          where: { externalRecordKey: { not: null } },
          select: { externalRecordKey: true },
        })
      ).map((v) => v.externalRecordKey!)
    );

    const volunteerToInsert: Prisma.VolunteerRecordCreateManyInput[] = [];

    const processVolunteerSheet = (sheetName: string, sourceLabel: string) => {
      const ws = wb.getWorksheet(sheetName);
      if (!ws) return;

      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const fullName = cellStr(row.getCell(1).value);
        const mssv = cellStr(row.getCell(2).value);
        const daysRaw = cellStr(row.getCell(4).value).replace(',', '.');
        const activityName = cellStr(row.getCell(5).value);
        const dateVal = parseDateValue(row.getCell(6).value);

        if (!mssv && !fullName && !activityName) return;
        summary.totalRows++;

        const normMssv = normalizeStudentNo(mssv);
        const studentId = studentByNorm.get(normMssv);
        if (!studentId) {
          summary.skippedRows++;
          return;
        }

        const days = Number(daysRaw);
        if (!Number.isFinite(days) || days <= 0) {
          summary.failedRows++;
          return;
        }

        const dateStr = dateVal ? dateVal.toISOString().slice(0, 10) : 'NODATE';
        // Deterministic dedup key across DATA and Trang tính2 so identical records are NEVER double-counted
        const dedupKey = `HIST:${sha256(`${normMssv}|${normalizeVietnamese(activityName)}|${dateStr}|${days.toFixed(2)}`)}`;

        if (existingKeys.has(dedupKey)) {
          summary.skippedRows++;
          return;
        }
        existingKeys.add(dedupKey);

        volunteerToInsert.push({
          studentId,
          activityName: activityName || 'Hoạt động tình nguyện lịch sử',
          activityDate: dateVal,
          volunteerDays: new Prisma.Decimal(days.toFixed(2)),
          source: sourceLabel,
          externalRecordKey: dedupKey,
          status: 'APPROVED',
        });
        summary.insertedRows++;
      });
    };

    processVolunteerSheet('DATA', 'EXCEL_DATA');
    processVolunteerSheet('Trang tính2', 'EXCEL_SHEET2');

    if (!options?.dryRun && volunteerToInsert.length > 0) {
      for (let i = 0; i < volunteerToInsert.length; i += 1000) {
        const batch = volunteerToInsert.slice(i, i + 1000);
        await prisma.volunteerRecord.createMany({ data: batch, skipDuplicates: true });
      }
    }

    if (!options?.dryRun) {
      await prisma.importLog.create({
        data: {
          fileName: options?.fileName || 'Thông tin tình nguyện.xlsx',
          sheetName: 'DATA + Trang tính2',
          source: 'EXCEL',
          totalRows: summary.totalRows,
          insertedRows: summary.insertedRows,
          updatedRows: summary.updatedRows,
          conflictRows: summary.conflictRows,
          failedRows: summary.failedRows,
          skippedRows: summary.skippedRows,
          importedBy: options?.adminId || null,
          status: 'COMPLETED',
        },
      });
    }

    return summary;
  }
}
