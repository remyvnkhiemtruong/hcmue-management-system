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

  it('supports fallback sheet name, missing optional columns, seatCode, and NFC normalization', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Danh sach dai bieu');
    sheet.addRow(['Mã CB', 'Họ và tên', 'Đơn vị', 'Vị trí ngồi']);
    sheet.addRow(['K189', 'Pha\u0323m Thi\u0323 \u0110a\u0300o', 'Phòng CTCT', 'A01']);
    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await parseConferenceWorkbook(buf);
    expect(result.sheetName).toBe('Danh sach dai bieu');
    expect(result.totalRows).toBe(1);
    expect(result.rows[0].code).toBe('K189');
    expect(result.rows[0].fullName).toBe('Phạm Thị Đào');
    expect(result.rows[0].seatCode).toBe('A01');
    expect(result.rows[0].birthplace).toBeNull();
  });

  it('parses mixed staff and student delegates in the same Excel workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Danh sach dai bieu');
    sheet.addRow(['STT', 'Đối tượng', 'Mã CBNV / MSSV', 'Họ và tên', 'Đơn vị / Khoa / Phòng ban', 'Chức danh / Khóa', 'Vị trí ngồi']);
    sheet.addRow([1, 'Cán bộ / GV', 'K182', 'Nguyễn Sỹ Đông', 'Khoa Địa lý', 'Giảng viên', 'a01']);
    sheet.addRow([2, 'Sinh viên', '52.01.104.040', 'Trương Minh Khiêm', 'Công nghệ Thông tin', 'K52', 'b01']);
    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await parseConferenceWorkbook(buf);
    expect(result.totalRows).toBe(2);
    expect(result.rows[0].personTypeHint).toBe('CAN_BO');
    expect(result.rows[0].seatCode).toBe('A01');
    expect(result.rows[1].personTypeHint).toBe('SINH_VIEN');
    expect(result.rows[1].code).toBe('52.01.104.040');
    expect(result.rows[1].seatCode).toBe('B01');
  });

  it('parses delegate roles (VIP/Speaker/Organizer) and notes columns cleanly', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Danh sach dai bieu');
    sheet.addRow(['STT', 'Đối tượng', 'Vai trò (VIP/Đại biểu)', 'Mã CBNV / MSSV', 'Họ và tên', 'Đơn vị', 'Vị trí ngồi', 'Ghi chú']);
    sheet.addRow([1, 'Cán bộ / GV', 'VIP', 'K001', 'Nguyễn Văn A', 'Ban Giám hiệu', 'A01', 'Đoàn Chủ tọa']);
    sheet.addRow([2, 'Cán bộ / GV', 'Khách mời', 'K002', 'Trần Thị B', 'Sở GD&ĐT', 'A02', 'Báo cáo chính']);
    sheet.addRow([3, 'Sinh viên', 'Ban tổ chức', '52.01.104.040', 'Trương Minh Khiêm', 'CNTT', 'B01', 'Hỗ trợ kỹ thuật']);
    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await parseConferenceWorkbook(buf);
    expect(result.totalRows).toBe(3);
    expect(result.rows[0].delegateRole).toBe('VIP');
    expect(result.rows[0].notes).toBe('Đoàn Chủ tọa');
    expect(result.rows[1].delegateRole).toBe('SPEAKER');
    expect(result.rows[2].delegateRole).toBe('ORGANIZER');
  });
});
