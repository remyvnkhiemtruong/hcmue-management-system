import ExcelJS from 'exceljs';
import { prisma } from '../../utils/prisma';
import { formatDateTimeVN, formatDateVN, sanitizeSpreadsheetCell } from '../../utils/normalize';

function styleHeaderRow(ws: ExcelJS.Worksheet, rowNumber: number) {
  const row = ws.getRow(rowNumber);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A5F' }, // Navy Blue
  };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  row.height = 24;
  ws.views = [{ state: 'frozen', ySplit: rowNumber }];
  ws.autoFilter = {
    from: { row: rowNumber, column: 1 },
    to: { row: rowNumber, column: ws.columnCount },
  };
}

export class ExportService {
  static async exportStudents(personType: 'SINH_VIEN' | 'CAN_BO' = 'SINH_VIEN'): Promise<Buffer> {
    const isStaff = personType === 'CAN_BO';
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(isStaff ? 'Danh sách cán bộ' : 'Danh sách sinh viên');

    ws.addRow([
      isStaff
        ? 'HCMUE MANAGEMENT SYSTEM - DANH SÁCH CÁN BỘ / GIẢNG VIÊN'
        : 'HCMUE MANAGEMENT SYSTEM - DANH SÁCH SINH VIÊN',
    ]);
    ws.addRow([`Thời gian xuất: ${formatDateTimeVN(new Date())}`]);
    ws.addRow([]);

    if (isStaff) {
      ws.columns = [
        { key: 'stt', width: 8 },
        { key: 'studentNo', width: 14 },
        { key: 'fullName', width: 28 },
        { key: 'department', width: 32 },
        { key: 'position', width: 22 },
        { key: 'gender', width: 10 },
        { key: 'rfid', width: 20 },
        { key: 'cardNumber', width: 22 },
        { key: 'cardIssuedDate', width: 14 },
      ];
      ws.addRow([
        'STT',
        'Mã cán bộ',
        'Họ và tên',
        'Đơn vị / Phòng ban',
        'Chức danh',
        'Giới tính',
        'RFID',
        'Số thẻ',
        'Ngày cấp thẻ',
      ]);
      styleHeaderRow(ws, 4);

      const staffList = await prisma.student.findMany({
        where: { personType: { in: ['CAN_BO', 'GIANG_VIEN_CBNV'] } },
        orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
      });
      staffList.forEach((s, idx) => {
        const row = ws.addRow([
          idx + 1,
          sanitizeSpreadsheetCell(s.studentNo),
          sanitizeSpreadsheetCell(s.fullName),
          sanitizeSpreadsheetCell(s.department),
          sanitizeSpreadsheetCell(s.position),
          sanitizeSpreadsheetCell(s.gender),
          sanitizeSpreadsheetCell(s.rfid),
          sanitizeSpreadsheetCell(s.cardNumber),
          sanitizeSpreadsheetCell(s.cardIssuedDate),
        ]);
        for (const c of [2, 7, 8, 9]) row.getCell(c).numFmt = '@';
      });
      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    ws.columns = [
      { key: 'stt', width: 8 },
      { key: 'studentNo', width: 18 },
      { key: 'fullName', width: 28 },
      { key: 'department', width: 28 },
      { key: 'cohort', width: 10 },
      { key: 'dob', width: 13 },
      { key: 'gender', width: 10 },
      { key: 'ethnicity', width: 14 },
      { key: 'cccd', width: 16 },
      { key: 'email', width: 32 },
      { key: 'phone', width: 15 },
      { key: 'rfid', width: 20 },
      { key: 'cardNumber', width: 22 },
      { key: 'cardIssuedDate', width: 14 },
    ];

    ws.addRow([
      'STT',
      'MSSV',
      'Họ và tên',
      'Khoa / Đơn vị',
      'Khóa',
      'Ngày sinh',
      'Giới tính',
      'Dân tộc',
      'Số CCCD',
      'Email',
      'Số điện thoại',
      'RFID',
      'Số thẻ',
      'Ngày cấp thẻ',
    ]);
    styleHeaderRow(ws, 4);

    const students = await prisma.student.findMany({
      where: { personType: 'SINH_VIEN' },
      orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
    });
    students.forEach((s, idx) => {
      const row = ws.addRow([
        s.stt ?? idx + 1,
        sanitizeSpreadsheetCell(s.studentNo),
        sanitizeSpreadsheetCell(s.fullName),
        sanitizeSpreadsheetCell(s.department),
        sanitizeSpreadsheetCell(s.cohort),
        sanitizeSpreadsheetCell(s.dob),
        sanitizeSpreadsheetCell(s.gender),
        sanitizeSpreadsheetCell(s.ethnicity),
        sanitizeSpreadsheetCell(s.cccd),
        sanitizeSpreadsheetCell(s.email),
        sanitizeSpreadsheetCell(s.phone),
        sanitizeSpreadsheetCell(s.rfid),
        sanitizeSpreadsheetCell(s.cardNumber),
        sanitizeSpreadsheetCell(s.cardIssuedDate),
      ]);
      for (const c of [2, 6, 9, 11, 12, 13, 14]) row.getCell(c).numFmt = '@';
    });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  static async exportAttendanceSession(sessionId: string): Promise<Buffer> {
    const session = await prisma.attendanceSession.findUnique({
      where: { id: sessionId },
      include: { rounds: true },
    });
    const records = await prisma.attendanceRecord.findMany({
      where: { sessionId, status: { not: 'CANCELLED' } },
      include: {
        student: true,
        round: true,
      },
      orderBy: { attendanceTime: 'asc' },
    });

    const isSingle =
      session?.sessionType === 'SINGLE_ROUND' ||
      session?.sessionType === 'FREE' ||
      (session?.rounds?.length || 0) <= 1;

    const wb = new ExcelJS.Workbook();

    if (isSingle) {
      // Single-round session: 1 clean worksheet
      const ws = wb.addWorksheet('Danh sách điểm danh');
      ws.addRow([`DANH SÁCH ĐIỂM DANH (1 LƯỢT): ${session?.name || sessionId}`]);
      ws.addRow([`Thời gian xuất: ${formatDateTimeVN(new Date())} | Tổng số: ${records.length} sinh viên`]);
      ws.addRow([]);
      ws.columns = [
        { width: 8 },
        { width: 18 },
        { width: 28 },
        { width: 26 },
        { width: 10 },
        { width: 22 },
        { width: 14 },
        { width: 18 },
      ];
      ws.addRow(['STT', 'MSSV', 'Họ và tên', 'Đơn vị', 'Khóa', 'Thời gian điểm danh', 'Phương thức', 'Trạng thái']);
      styleHeaderRow(ws, 4);

      records.forEach((r, idx) => {
        const row = ws.addRow([
          idx + 1,
          sanitizeSpreadsheetCell(r.student.studentNo),
          sanitizeSpreadsheetCell(r.student.fullName),
          sanitizeSpreadsheetCell(r.student.department),
          sanitizeSpreadsheetCell(r.student.cohort),
          formatDateTimeVN(r.attendanceTime),
          sanitizeSpreadsheetCell(r.scanType),
          'Đã điểm danh',
        ]);
        row.getCell(2).numFmt = '@';
      });

      return Buffer.from(await wb.xlsx.writeBuffer());
    }

    // Check-in / Check-out session: Sheet 1 Paired Summary + Sheet 2 Detailed Log
    const wsSummary = wb.addWorksheet('Tổng hợp Đầu - Cuối ca');
    const summaryMap = new Map<
      string,
      {
        studentNo: string;
        fullName: string;
        department: string | null;
        cohort: string | null;
        checkInTime: Date | null;
        checkOutTime: Date | null;
      }
    >();

    for (const r of records) {
      if (!summaryMap.has(r.studentId)) {
        summaryMap.set(r.studentId, {
          studentNo: r.student.studentNo,
          fullName: r.student.fullName,
          department: r.student.department,
          cohort: r.student.cohort,
          checkInTime: null,
          checkOutTime: null,
        });
      }
      const entry = summaryMap.get(r.studentId)!;
      const rt = (r.round.roundType || '').toUpperCase();
      const rname = (r.round.roundName || '').toLowerCase();
      if (rt === 'CHECK_IN' || (rt !== 'CHECK_OUT' && (r.round.roundNumber === 1 || rname.includes('đầu ca') || rname.includes('check-in')))) {
        entry.checkInTime = r.attendanceTime;
      } else if (rt === 'CHECK_OUT' || r.round.roundNumber === 2 || rname.includes('cuối ca') || rname.includes('check-out')) {
        entry.checkOutTime = r.attendanceTime;
      }
    }

    const summaryRows = Array.from(summaryMap.values());
    const completedCount = summaryRows.filter((s) => s.checkInTime && s.checkOutTime).length;
    wsSummary.addRow([`TỔNG HỢP ĐIỂM DANH ĐẦU CA & CUỐI CA: ${session?.name || sessionId}`]);
    wsSummary.addRow([
      `Thời gian xuất: ${formatDateTimeVN(new Date())} | Tổng SV: ${summaryRows.length} | Đủ Đầu & Cuối ca: ${completedCount}`,
    ]);
    wsSummary.addRow([]);
    wsSummary.columns = [
      { width: 8 },
      { width: 18 },
      { width: 28 },
      { width: 26 },
      { width: 10 },
      { width: 22 },
      { width: 22 },
      { width: 16 },
      { width: 22 },
    ];
    wsSummary.addRow([
      'STT',
      'MSSV',
      'Họ và tên',
      'Đơn vị',
      'Khóa',
      'Giờ Đầu ca (Check-in)',
      'Giờ Cuối ca (Check-out)',
      'Thời lượng (phút)',
      'Kết quả điểm danh',
    ]);
    styleHeaderRow(wsSummary, 4);

    summaryRows.forEach((s, idx) => {
      const both = Boolean(s.checkInTime && s.checkOutTime);
      const duration = both
        ? Math.max(0, Math.round((s.checkOutTime!.getTime() - s.checkInTime!.getTime()) / 60000))
        : '';
      const statusText = both
        ? 'Đủ Đầu ca & Cuối ca'
        : s.checkInTime
        ? 'Thiếu Cuối ca (Check-out)'
        : 'Thiếu Đầu ca (Check-in)';
      const row = wsSummary.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(s.studentNo),
        sanitizeSpreadsheetCell(s.fullName),
        sanitizeSpreadsheetCell(s.department),
        sanitizeSpreadsheetCell(s.cohort),
        s.checkInTime ? formatDateTimeVN(s.checkInTime) : '—',
        s.checkOutTime ? formatDateTimeVN(s.checkOutTime) : '—',
        duration,
        statusText,
      ]);
      row.getCell(2).numFmt = '@';
    });

    // Sheet 2: Detailed Raw Scan Log
    const ws = wb.addWorksheet('Chi tiết lượt quét');

    ws.addRow([`DANH SÁCH ĐIỂM DANH: ${session?.name || sessionId}`]);
    ws.addRow([`Thời gian xuất: ${formatDateTimeVN(new Date())} | Tổng số: ${records.length}`]);
    ws.addRow([]);

    ws.columns = [
      { width: 8 },
      { width: 18 },
      { width: 28 },
      { width: 24 },
      { width: 10 },
      { width: 28 },
      { width: 16 },
      { width: 22 },
      { width: 14 },
      { width: 14 },
    ];

    ws.addRow([
      'STT',
      'MSSV',
      'Họ và tên',
      'Đơn vị',
      'Khóa',
      'Tên buổi điểm danh',
      'Lượt',
      'Thời gian điểm danh',
      'Phương thức',
      'Trạng thái',
    ]);
    styleHeaderRow(ws, 4);

    records.forEach((r, idx) => {
      const row = ws.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(r.student.studentNo),
        sanitizeSpreadsheetCell(r.student.fullName),
        sanitizeSpreadsheetCell(r.student.department),
        sanitizeSpreadsheetCell(r.student.cohort),
        sanitizeSpreadsheetCell(session?.name),
        sanitizeSpreadsheetCell(r.round.roundName),
        formatDateTimeVN(r.attendanceTime),
        sanitizeSpreadsheetCell(r.scanType),
        sanitizeSpreadsheetCell(r.status),
      ]);
      row.getCell(2).numFmt = '@';
    });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  static async exportRfidHistory(): Promise<Buffer> {
    const logs = await prisma.rfidUpdateLog.findMany({
      include: {
        student: true,
        device: true,
        admin: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Lịch sử RFID');
    ws.addRow(['LỊCH SỬ CẬP NHẬT RFID - HCMUE MS']);
    ws.addRow([`Thời gian xuất: ${formatDateTimeVN(new Date())}`]);
    ws.addRow([]);

    ws.columns = [
      { width: 8 },
      { width: 18 },
      { width: 26 },
      { width: 20 },
      { width: 20 },
      { width: 22 },
      { width: 18 },
      { width: 18 },
      { width: 20 },
    ];

    ws.addRow([
      'STT',
      'MSSV',
      'Họ tên',
      'RFID cũ',
      'RFID mới',
      'Thời gian',
      'Thiết bị',
      'Phương thức cập nhật',
      'Người thực hiện',
    ]);
    styleHeaderRow(ws, 4);

    logs.forEach((l, idx) => {
      const row = ws.addRow([
        idx + 1,
        sanitizeSpreadsheetCell(l.studentNo),
        sanitizeSpreadsheetCell(l.student?.fullName),
        sanitizeSpreadsheetCell(l.oldRfid),
        sanitizeSpreadsheetCell(l.newRfid),
        formatDateTimeVN(l.createdAt),
        sanitizeSpreadsheetCell(l.device?.name || l.source),
        sanitizeSpreadsheetCell(l.updateType),
        sanitizeSpreadsheetCell(l.admin?.fullName || 'Hệ thống tự động'),
      ]);
      row.getCell(2).numFmt = '@';
      row.getCell(4).numFmt = '@';
      row.getCell(5).numFmt = '@';
    });

    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  static async exportVolunteerRecords(): Promise<Buffer> {
    const records = await prisma.volunteerRecord.findMany({
      where: { status: 'APPROVED' },
      include: { student: true },
      orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('DATA');

    ws.columns = [
      { width: 28 },
      { width: 18 },
      { width: 26 },
      { width: 18 },
      { width: 42 },
      { width: 16 },
    ];

    ws.addRow(['Họ và tên', 'MSSV', 'Đơn vị', 'Số ngày tình nguyện', 'Hoạt động tham gia', 'Ngày']);
    styleHeaderRow(ws, 1);

    for (const r of records) {
      const row = ws.addRow([
        sanitizeSpreadsheetCell(r.student.fullName),
        sanitizeSpreadsheetCell(r.student.studentNo),
        sanitizeSpreadsheetCell(r.student.department),
        Number(r.volunteerDays),
        sanitizeSpreadsheetCell(r.activityName),
        formatDateVN(r.activityDate),
      ]);
      row.getCell(2).numFmt = '@';
    }

    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
