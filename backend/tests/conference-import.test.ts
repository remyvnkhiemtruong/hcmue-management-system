import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { parseConferenceWorkbook } from '../src/modules/conferences/conference.service';

async function workbookBuffer() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Giang vien - CBNV');
  sheet.addRow([]);
  sheet.addRow(['Hướng dẫn import']);
  sheet.addRow([]);
  sheet.addRow(['STT', 'Mã CBNV', 'Phòng ban/Bộ phận', 'Chức danh', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Số CCCD', 'Nơi sinh', 'Địa chỉ', 'Số điện thoại', 'Email', 'Đăng ký dịch vụ']);
  sheet.addRow([1, '0007', 'Khoa Địa lý', 'Giảng viên', 'Nguyễn Sỹ Đông', '01/01/3055', 'Nam', '0123', 'TP.HCM', 'Địa chỉ', '0900', 'a@example.test', 'Có']);
  const numericCodeRow = sheet.addRow([2, 8, 'Phòng Tổ chức', '', 'Nguyễn Lâm', '01/01/1980', 'Nam']);
  numericCodeRow.getCell(2).numFmt = '0000';
  sheet.addRow([]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('conference workbook parser', () => {
  it('finds a dynamic header and preserves employee codes as strings', async () => {
    const result = await parseConferenceWorkbook(await workbookBuffer());
    expect(result.sheetName).toBe('Giang vien - CBNV');
    expect(result.totalRows).toBe(2);
    expect(result.failedRows).toBe(0);
    expect(result.rows[0].code).toBe('0007');
    expect(result.rows[1].code).toBe('0008');
    expect(result.rows[0].fullName).toBe('Nguyễn Sỹ Đông');
  });

  it('keeps anomalous dates as text and reports a warning', async () => {
    const result = await parseConferenceWorkbook(await workbookBuffer());
    expect(result.rows[0].dob).toBe('01/01/3055');
    expect(result.warnings.some((warning) => warning.reason.includes('bất thường'))).toBe(true);
  });
});
