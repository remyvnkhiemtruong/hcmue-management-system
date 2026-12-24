import { Router, Request, Response } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { ConferenceStatus } from '@prisma/client';
import { ConferenceService } from './conference.service';
import { requireAdmin, requirePermission, requireScopedAccountOrDevice, requirePermissionOrDevice } from '../../middleware/auth.middleware';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });
const requireConferenceManager = [requireAdmin, requirePermission('canManageAttendance')];

const scanSchema = (body: any) => ({
  uid: typeof body?.uid === 'string' ? body.uid : '',
  requestId: typeof body?.requestId === 'string' ? body.requestId : undefined,
  platform: typeof body?.platform === 'string' ? body.platform : undefined,
  deviceId: typeof body?.deviceId === 'string' ? body.deviceId : undefined,
});

router.get('/', requireConferenceManager, async (_req: Request, res: Response) => {
  res.json({ success: true, data: await ConferenceService.list() });
});

router.post('/', requireConferenceManager, async (req: Request, res: Response) => {
  const { code, name, description, eventDate, location } = req.body || {};
  if (typeof code !== 'string' || !code.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ success: false, message: 'Mã và tên Hội nghị là bắt buộc' });
    return;
  }
  const conference = await ConferenceService.create({ code: code.trim(), name: name.trim(), description, eventDate, location }, req.admin!.id);
  res.status(201).json({ success: true, data: conference });
});

router.patch('/:id/status', requireConferenceManager, async (req: Request, res: Response) => {
  const status = String(req.body?.status || '').toUpperCase() as ConferenceStatus;
  if (!['DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED'].includes(status)) {
    res.status(400).json({ success: false, message: 'Trạng thái Hội nghị không hợp lệ' });
    return;
  }
  const conference = await ConferenceService.updateStatus(String(req.params.id), status, req.admin!.id);
  res.json({ success: true, data: conference });
});

router.get('/:id/import-template', requireConferenceManager, async (_req: Request, res: Response) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Giang vien - CBNV');
  const headers = ['STT', 'Mã CBNV', 'Phòng ban/Bộ phận', 'Chức danh', 'Họ tên', 'Ngày sinh', 'Giới tính', 'Số CCCD', 'Nơi sinh', 'Địa chỉ', 'Số điện thoại', 'Email', 'Đăng ký dịch vụ'];
  sheet.addRow(headers);
  sheet.addRow([1, 'K182', 'Khoa Địa lý', 'Giảng viên', 'Nguyễn Sỹ Đông', '01/01/1980', 'Nam', '', '', '', '', '', '']);
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  sheet.getColumn(2).numFmt = '@';
  sheet.getColumn(6).numFmt = '@';
  sheet.columns.forEach((column) => { column.width = 20; });
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="mau-import-hoi-nghi.xlsx"');
  res.send(buffer);
});

router.post('/:id/import', requireConferenceManager, upload.single('file'), async (req: Request, res: Response) => {
  if (!req.file) {
    res.status(400).json({ success: false, message: 'Vui lòng chọn file Excel (.xlsx)' });
    return;
  }
  const dryRun = req.body?.dryRun === true || req.body?.dryRun === 'true';
  const summary = await ConferenceService.importParticipants(String(req.params.id), req.file.buffer, { dryRun, adminId: req.admin!.id, fileName: req.file.originalname });
  res.json({ success: true, dryRun, summary });
});

router.get('/:id', requireConferenceManager, async (req: Request, res: Response) => {
  const conference = await ConferenceService.get(String(req.params.id));
  if (!conference) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, data: conference });
});

router.get('/:id/participants', requireConferenceManager, async (req: Request, res: Response) => {
  res.json({ success: true, data: await ConferenceService.participants(String(req.params.id), String(req.query.search || '')) });
});

router.post('/:id/participants/:participantId/check-in', requireConferenceManager, async (req: Request, res: Response) => {
  const result = await ConferenceService.checkIn(String(req.params.id), String(req.params.participantId), 'MANUAL', req.admin!.id, null);
  if (result.status === 'CONFERENCE_NOT_FOUND' || result.status === 'CONFERENCE_CLOSED' || result.status === 'PERSON_NOT_REGISTERED_FOR_CONFERENCE') {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

router.patch('/:id/participants/:participantId/seat', requireConferenceManager, async (req: Request, res: Response) => {
  const participant = await ConferenceService.updateSeat(String(req.params.id), String(req.params.participantId), typeof req.body?.seatCode === 'string' ? req.body.seatCode : null, req.admin!.id);
  if (!participant) {
    res.status(404).json({ success: false, message: 'Không tìm thấy participant' });
    return;
  }
  res.json({ success: true, data: participant });
});

router.delete('/:id/participants/:participantId/check-in', requireConferenceManager, async (req: Request, res: Response) => {
  const ok = await ConferenceService.cancelCheckIn(String(req.params.id), String(req.params.participantId), req.admin!.id);
  if (!ok) {
    res.status(404).json({ success: false, message: 'Không tìm thấy participant' });
    return;
  }
  res.json({ success: true, status: 'CANCELLED' });
});

router.post('/:id/scan/nfc', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req: Request, res: Response) => {
  const body = scanSchema(req.body);
  if (!body.uid || body.uid.length > 64) {
    res.status(400).json({ success: false, status: 'INVALID_UID', message: 'UID NFC không hợp lệ' });
    return;
  }
  const result = await ConferenceService.scanNfc(String(req.params.id), body.uid, {
    requestId: body.requestId,
    platform: body.platform || req.device?.platform || 'WEB',
    deviceId: req.device?.id || body.deviceId || null,
    actorId: req.admin?.id || null,
    canUpdateRfid: req.admin ? !req.admin.isDelegatedStudent : Boolean(req.device?.canUpdateRfid),
  });
  const httpCode = result.success ? 200 : ['CONFERENCE_NOT_FOUND', 'CONFERENCE_CLOSED', 'INVALID_UID'].includes(result.status) ? 400 : 404;
  res.status(httpCode).json({ ...result, message: result.message || (result.status === 'RECORDED' ? 'Điểm danh Hội nghị thành công' : result.status === 'DUPLICATE' ? 'Người này đã điểm danh' : 'Không thể điểm danh Hội nghị') });
});

router.get('/:id/export.csv', requireConferenceManager, async (req: Request, res: Response) => {
  const buffer = await ConferenceService.exportCsv(String(req.params.id));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="conference-${req.params.id}.csv"`);
  res.send(buffer);
});

export default router;
