import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import ExcelJS from 'exceljs';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireRealAdmin } from '../../middleware/auth.middleware';
import { ImportService } from './import.service';

const router = Router();
router.use(requireAdmin, requireRealAdmin);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
});

router.get('/template', requireAdmin, async (req, res) => {
  const type = String(req.query.type || 'VOLUNTEER').toUpperCase();
  const wb = new ExcelJS.Workbook();

  if (type === 'RFID') {
    const ws = wb.addWorksheet('Danhsach');
    ws.columns = [
      { width: 8 },
      { width: 18 },
      { width: 28 },
      { width: 26 },
      { width: 20 },
      { width: 10 },
    ];
    const header = ws.addRow(['STT', 'MSSV', 'Họ và tên', 'Đơn vị', 'RFID', 'Khóa']);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };

    const sample = ws.addRow([1, '50.01.104.001', 'Nguyễn Văn A', 'Công nghệ Thông tin', '04AABBCCDD1122', '50']);
    sample.getCell(2).numFmt = '@';
    sample.getCell(5).numFmt = '@';

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="mau-import-sinh-vien-rfid.xlsx"');
    res.send(buf);
    return;
  }

  const ws = wb.addWorksheet('DATA');
  ws.columns = [
    { width: 28 },
    { width: 18 },
    { width: 26 },
    { width: 20 },
    { width: 42 },
    { width: 16 },
  ];
  const header = ws.addRow(['Họ và tên', 'MSSV', 'Đơn vị', 'Số ngày tình nguyện', 'Hoạt động tham gia', 'Ngày']);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };

  const sample = ws.addRow([
    'Nguyễn Văn A',
    '50.01.104.001',
    'Công nghệ Thông tin',
    1,
    'Hỗ trợ Kỳ thi Đánh giá năng lực 2026',
    '28/05/2026',
  ]);
  sample.getCell(2).numFmt = '@';

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-import-tinh-nguyen.xlsx"');
  res.send(buf);
});

router.get('/history', requireAdmin, async (_req, res) => {
  const logs = await prisma.importLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: { admin: { select: { username: true, fullName: true } } },
  });
  res.json({ success: true, data: logs });
});

router.post('/excel', requireAdmin, upload.single('file'), async (req, res) => {
  const type = String(req.body?.type || 'RFID'); // RFID | VOLUNTEER
  const dryRun = req.body?.dryRun === 'true' || req.body?.dryRun === true;

  if (!req.file) {
    res.status(400).json({ success: false, message: 'Vui lòng chọn file Excel (.xlsx)' });
    return;
  }

  try {
    const summary =
      type === 'VOLUNTEER'
        ? await ImportService.importVolunteerExcel(req.file.buffer, {
            dryRun,
            adminId: req.admin!.id,
            fileName: req.file.originalname,
          })
        : await ImportService.importRfidExcel(req.file.buffer, {
            dryRun,
            adminId: req.admin!.id,
            fileName: req.file.originalname,
          });
    res.json({ success: true, dryRun, summary });
  } catch (err) {
    console.error('[Import Excel] Error:', err);
    res.status(500).json({ success: false, message: 'Lỗi khi xử lý file Excel' });
  }
});

router.post('/local-seed', requireAdmin, async (req, res) => {
  const dataDir = path.resolve(process.cwd(), 'data');
  const rfidPath = path.join(dataDir, 'HCMUE - RFID.xlsx');
  const volPath = path.join(dataDir, 'Thông tin tình nguyện.xlsx');

  const results: Record<string, unknown> = {};
  if (fs.existsSync(rfidPath)) {
    results.rfid = await ImportService.importRfidExcel(rfidPath, {
      adminId: req.admin!.id,
      fileName: 'HCMUE - RFID.xlsx',
    });
  }
  if (fs.existsSync(volPath)) {
    results.volunteer = await ImportService.importVolunteerExcel(volPath, {
      adminId: req.admin!.id,
      fileName: 'Thông tin tình nguyện.xlsx',
    });
  }

  res.json({ success: true, results });
});

router.post('/google-sheets', requireAdmin, async (req, res) => {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    res.status(400).json({
      success: false,
      message: 'Chưa cấu hình GOOGLE_APPLICATION_CREDENTIALS để đồng bộ Google Sheets API.',
    });
    return;
  }
  res.json({
    success: true,
    message: 'Google Sheets sync sẵn sàng khi cung cấp Service Account JSON hợp lệ.',
  });
});

export default router;
