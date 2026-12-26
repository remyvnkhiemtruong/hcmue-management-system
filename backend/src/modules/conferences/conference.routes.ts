import { Router, Request, Response } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { ConferenceStatus } from '@prisma/client';
import { ConferenceService } from './conference.service';
import {
  requireAdmin,
  requirePermission,
  requireScopedAccountOrDevice,
  requirePermissionOrDevice,
} from '../../middleware/auth.middleware';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });
const requireConferenceManager = [requireAdmin, requirePermission('canManageAttendance')];
const requireConferenceScanner = [requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance')];

const scanSchema = (body: any) => ({
  uid: typeof body?.uid === 'string' ? body.uid : '',
  requestId: typeof body?.requestId === 'string' ? body.requestId : undefined,
  platform: typeof body?.platform === 'string' ? body.platform : undefined,
  deviceId: typeof body?.deviceId === 'string' ? body.deviceId : undefined,
});

function handleKnownError(res: Response, err: any) {
  const status = typeof err?.httpStatus === 'number' ? err.httpStatus : 400;
  res.status(status).json({
    success: false,
    message: err?.message || 'Thao tác không thành công',
    ...(err?.conflictParticipant ? { conflictParticipant: err.conflictParticipant } : {}),
  });
}

// =========================================================================
// PUBLIC / TOKENIZED ENDPOINTS (Must be mounted BEFORE /:id)
// =========================================================================

router.get('/public/live/:token', async (req: Request, res: Response) => {
  const board = await ConferenceService.publicLiveBoardByToken(String(req.params.token || ''));
  if (!board) {
    res.status(404).json({ success: false, message: 'Liên kết trình chiếu không hợp lệ hoặc đã bị thu hồi' });
    return;
  }
  res.json({ success: true, data: board });
});

router.get('/public/lookup/:code', async (req: Request, res: Response) => {
  try {
    const conf = await ConferenceService.publicLookupConference(String(req.params.code || ''));
    if (!conf) {
      res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
      return;
    }
    res.json({ success: true, data: conf });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.get('/public/lookup/:code/search', async (req: Request, res: Response) => {
  try {
    const data = await ConferenceService.publicSearchSeat(String(req.params.code || ''), String(req.query.q || ''));
    if (!data) {
      res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
      return;
    }
    res.json({ success: true, data });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

// =========================================================================
// AUTHENTICATED CONFERENCE CRUD & MANAGEMENT
// =========================================================================

router.get('/', requireConferenceScanner, async (_req: Request, res: Response) => {
  res.json({ success: true, data: await ConferenceService.list() });
});

router.post('/', requireConferenceManager, async (req: Request, res: Response) => {
  const { code, name, description, eventDate, startTime, endTime, location, status, settings, seatMapConfig } = req.body || {};
  if (typeof code !== 'string' || !code.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ success: false, message: 'Mã và tên Hội nghị là bắt buộc' });
    return;
  }
  const normalizedStatus =
    typeof status === 'string' && ['DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED'].includes(status.toUpperCase())
      ? (status.toUpperCase() as ConferenceStatus)
      : undefined;
  try {
    const conference = await ConferenceService.create(
      {
        code: code.trim(),
        name: name.trim(),
        description,
        eventDate,
        startTime,
        endTime,
        location,
        status: normalizedStatus,
        settings,
        seatMapConfig,
      },
      req.admin!.id
    );
    res.status(201).json({ success: true, data: conference });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.patch('/:id', requireConferenceManager, async (req: Request, res: Response) => {
  const { code, name, description, eventDate, startTime, endTime, location, status, settings } = req.body || {};
  const normalizedStatus =
    typeof status === 'string' && ['DRAFT', 'OPEN', 'CLOSED', 'ARCHIVED'].includes(status.toUpperCase())
      ? (status.toUpperCase() as ConferenceStatus)
      : undefined;
  try {
    const updated = await ConferenceService.update(
      String(req.params.id),
      { code, name, description, eventDate, startTime, endTime, location, status: normalizedStatus, settings },
      req.admin!.id
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
      return;
    }
    res.json({ success: true, message: 'Đã cập nhật Hội nghị', data: updated });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.post('/:id/clone', requireConferenceManager, async (req: Request, res: Response) => {
  const { code, name, eventDate, copyParticipants, copySeats } = req.body || {};
  if (typeof code !== 'string' || !code.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập Mã và Tên cho Hội nghị mới' });
    return;
  }
  try {
    const result = await ConferenceService.clone(
      String(req.params.id),
      {
        code: code.trim(),
        name: name.trim(),
        eventDate: typeof eventDate === 'string' ? eventDate : undefined,
        copyParticipants: Boolean(copyParticipants),
        copySeats: Boolean(copySeats),
      },
      req.admin!.id
    );
    if (!result) {
      res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị gốc' });
      return;
    }
    res.status(201).json({
      success: true,
      message: `Đã nhân bản Hội nghị${result.copiedParticipants ? ` (${result.copiedParticipants} đại biểu)` : ''}`,
      data: result,
    });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.put('/:id/seat-map', requireConferenceManager, async (req: Request, res: Response) => {
  const seatMapConfig = req.body?.seatMapConfig ?? null;
  if (seatMapConfig !== null) {
    if (typeof seatMapConfig !== 'object' || !Array.isArray((seatMapConfig as any).sections)) {
      res.status(400).json({ success: false, message: 'Cấu hình sơ đồ ghế không hợp lệ (cần mảng sections)' });
      return;
    }
  }
  const updated = await ConferenceService.updateSeatMap(String(req.params.id), seatMapConfig, req.admin!.id);
  if (!updated) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã lưu cấu hình sơ đồ hội trường', data: updated });
});

router.post('/:id/live-token', requireConferenceManager, async (req: Request, res: Response) => {
  const token = await ConferenceService.generateLiveDisplayToken(String(req.params.id), req.admin!.id);
  if (!token) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã tạo liên kết trình chiếu Màn hình Live', data: { liveDisplayToken: token } });
});

router.delete('/:id/live-token', requireConferenceManager, async (req: Request, res: Response) => {
  const ok = await ConferenceService.revokeLiveDisplayToken(String(req.params.id), req.admin!.id);
  if (!ok) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã thu hồi liên kết trình chiếu Live' });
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

router.delete('/:id', requireConferenceManager, async (req: Request, res: Response) => {
  const deleted = await ConferenceService.remove(String(req.params.id), req.admin!.id);
  if (!deleted) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã xóa Hội nghị', data: deleted });
});

router.get('/:id/import-template', requireConferenceManager, async (_req: Request, res: Response) => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Danh sach dai bieu');
  const headers = [
    'STT',
    'Đối tượng',
    'Vai trò (VIP/Đại biểu)',
    'Mã CBNV / MSSV',
    'Họ và tên',
    'Đơn vị / Khoa / Phòng ban',
    'Chức danh / Khóa',
    'Vị trí ngồi',
    'Ghi chú',
  ];
  sheet.addRow(headers);
  sheet.addRow([1, 'Cán bộ / GV', 'VIP', 'K182', 'Nguyễn Sỹ Đông', 'Khoa Địa lý', 'Giảng viên', 'A01', 'Đoàn Chủ tọa']);
  sheet.addRow([2, 'Sinh viên', 'Đại biểu', '52.01.104.040', 'Trương Minh Khiêm', 'Công nghệ Thông tin', 'K52', 'B01', '']);
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  for (const colIdx of [4, 8]) sheet.getColumn(colIdx).numFmt = '@';
  sheet.columns.forEach((column) => {
    column.width = 22;
  });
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
  try {
    const summary = await ConferenceService.importParticipants(String(req.params.id), req.file.buffer, {
      dryRun,
      adminId: req.admin!.id,
      fileName: req.file.originalname,
    });
    res.json({ success: true, dryRun, summary });
  } catch (err: any) {
    handleKnownError(res, err);
  }
});

router.get('/:id/live', requireConferenceScanner, async (req: Request, res: Response) => {
  const board = await ConferenceService.liveBoard(String(req.params.id));
  if (!board) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, data: board });
});

router.get('/:id/analytics', requireConferenceScanner, async (req: Request, res: Response) => {
  const data = await ConferenceService.analytics(String(req.params.id));
  if (!data) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, data });
});

router.get('/:id', requireConferenceScanner, async (req: Request, res: Response) => {
  const isManager = Boolean(req.admin && !req.admin.isDelegatedStudent && req.admin.role.toUpperCase() !== 'SINH_VIEN');
  const conference = await ConferenceService.get(String(req.params.id), isManager);
  if (!conference) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, data: conference });
});

router.get('/:id/participants', requireConferenceScanner, async (req: Request, res: Response) => {
  const data = await ConferenceService.participants(String(req.params.id), String(req.query.search || ''), {
    status: String(req.query.status || ''),
    department: String(req.query.department || ''),
    personType: String(req.query.personType || ''),
    delegateRole: String(req.query.delegateRole || ''),
    materials: String(req.query.materials || ''),
  });
  res.json({ success: true, data });
});

router.get('/:id/candidates', requireConferenceScanner, async (req: Request, res: Response) => {
  const data = await ConferenceService.candidates(String(req.params.id), {
    search: String(req.query.search || ''),
    personType: String(req.query.personType || 'ALL'),
    department: String(req.query.department || ''),
    cohort: String(req.query.cohort || ''),
    limit: Number(req.query.limit || 50),
  });
  res.json({ success: true, data });
});

router.post('/:id/participants', requireConferenceScanner, async (req: Request, res: Response) => {
  try {
    const result = await ConferenceService.addParticipants(String(req.params.id), req.body || {}, req.admin?.id || 'device');
    res.status(201).json({
      success: true,
      message: result.added > 0 ? `Đã thêm ${result.added} đại biểu vào Hội nghị` : 'Tất cả đại biểu đã có trong danh sách Hội nghị',
      data: result,
    });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.post('/:id/participants/bulk-check-in', requireConferenceManager, async (req: Request, res: Response) => {
  const participantIds = Array.isArray(req.body?.participantIds) ? req.body.participantIds.map(String) : [];
  if (!participantIds.length) {
    res.status(400).json({ success: false, message: 'Chưa chọn đại biểu để điểm danh' });
    return;
  }
  try {
    const result = await ConferenceService.bulkCheckIn(String(req.params.id), participantIds, req.admin!.id);
    res.json({
      success: true,
      message: `Đã điểm danh ${result.checkedIn} đại biểu${result.alreadyChecked ? ` (${result.alreadyChecked} đã điểm danh trước đó)` : ''}`,
      data: result,
    });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.post('/:id/participants/bulk-update', requireConferenceManager, async (req: Request, res: Response) => {
  const participantIds = Array.isArray(req.body?.participantIds) ? req.body.participantIds.map(String) : [];
  if (!participantIds.length) {
    res.status(400).json({ success: false, message: 'Chưa chọn đại biểu để cập nhật' });
    return;
  }
  const result = await ConferenceService.bulkUpdateParticipants(
    String(req.params.id),
    participantIds,
    {
      delegateRole: req.body?.delegateRole,
      status: req.body?.status,
      materialsReceived: req.body?.materialsReceived,
      cancelCheckIn: Boolean(req.body?.cancelCheckIn),
    },
    req.admin!.id
  );
  res.json({ success: true, message: `Đã cập nhật ${result.updated} đại biểu`, data: result });
});

router.post('/:id/participants/bulk-remove', requireConferenceManager, async (req: Request, res: Response) => {
  const participantIds = Array.isArray(req.body?.participantIds) ? req.body.participantIds.map(String) : [];
  if (!participantIds.length) {
    res.status(400).json({ success: false, message: 'Chưa chọn đại biểu để xóa' });
    return;
  }
  const result = await ConferenceService.bulkRemoveParticipants(String(req.params.id), participantIds, req.admin!.id);
  res.json({ success: true, message: `Đã xóa ${result.removed} đại biểu khỏi Hội nghị`, data: result });
});

router.post('/:id/seats/swap', requireConferenceManager, async (req: Request, res: Response) => {
  const a = typeof req.body?.participantIdA === 'string' ? req.body.participantIdA : '';
  const b = typeof req.body?.participantIdB === 'string' ? req.body.participantIdB : '';
  if (!a || !b || a === b) {
    res.status(400).json({ success: false, message: 'Vui lòng chọn 2 đại biểu khác nhau để hoán đổi ghế' });
    return;
  }
  const result = await ConferenceService.swapSeats(String(req.params.id), a, b, req.admin!.id);
  if (!result) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu trong Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã hoán đổi vị trí ghế thành công', data: result });
});

router.patch('/:id/participants/:participantId', requireConferenceScanner, async (req: Request, res: Response) => {
  try {
    const updated = await ConferenceService.updateParticipant(
      String(req.params.id),
      String(req.params.participantId),
      req.body || {},
      req.admin?.id || 'device'
    );
    if (!updated) {
      res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu trong Hội nghị' });
      return;
    }
    res.json({ success: true, message: 'Đã cập nhật thông tin đại biểu', data: updated });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.delete('/:id/participants/:participantId', requireConferenceManager, async (req: Request, res: Response) => {
  const removed = await ConferenceService.removeParticipant(String(req.params.id), String(req.params.participantId), req.admin!.id);
  if (!removed) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu trong Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã xóa đại biểu khỏi Hội nghị' });
});

router.post('/:id/participants/:participantId/check-in', requireConferenceScanner, async (req: Request, res: Response) => {
  const result = await ConferenceService.checkIn(
    String(req.params.id),
    String(req.params.participantId),
    'MANUAL',
    req.admin?.id || null,
    req.device?.id || null
  );
  if (
    result.status === 'CONFERENCE_NOT_FOUND' ||
    result.status === 'CONFERENCE_CLOSED' ||
    result.status === 'PERSON_NOT_REGISTERED_FOR_CONFERENCE'
  ) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

router.post('/:id/participants/:participantId/spotlight', requireConferenceScanner, async (req: Request, res: Response) => {
  const payload = await ConferenceService.replaySpotlight(String(req.params.id), String(req.params.participantId));
  if (!payload) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu trong Hội nghị' });
    return;
  }
  res.json({ success: true, message: 'Đã gửi hiệu ứng chào mừng lên Màn hình Live', data: payload });
});

router.patch('/:id/participants/:participantId/seat', requireConferenceScanner, async (req: Request, res: Response) => {
  try {
    const participant = await ConferenceService.updateSeat(
      String(req.params.id),
      String(req.params.participantId),
      typeof req.body?.seatCode === 'string' ? req.body.seatCode : null,
      req.admin?.id || 'device',
      {
        forceSwap: Boolean(req.body?.forceSwap),
        forceReplace: Boolean(req.body?.forceReplace),
      }
    );
    if (!participant) {
      res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu' });
      return;
    }
    res.json({ success: true, data: participant });
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
});

router.post('/:id/seats/bulk', requireConferenceManager, async (req: Request, res: Response) => {
  const assignments = Array.isArray(req.body?.assignments) ? req.body.assignments : null;
  if (!assignments) {
    res.status(400).json({ success: false, message: 'Danh sách gán ghế không hợp lệ' });
    return;
  }
  const result = await ConferenceService.bulkUpdateSeats(String(req.params.id), assignments, req.admin!.id);
  if (!result) {
    res.status(404).json({ success: false, message: 'Không tìm thấy Hội nghị' });
    return;
  }
  res.json({ success: true, message: `Đã cập nhật vị trí ngồi cho ${result.updatedCount} đại biểu`, data: result });
});

router.delete('/:id/participants/:participantId/check-in', requireConferenceScanner, async (req: Request, res: Response) => {
  const ok = await ConferenceService.cancelCheckIn(String(req.params.id), String(req.params.participantId), req.admin?.id || 'device');
  if (!ok) {
    res.status(404).json({ success: false, message: 'Không tìm thấy đại biểu' });
    return;
  }
  res.json({ success: true, status: 'CANCELLED', message: 'Đã hủy điểm danh' });
});

router.get('/:id/events', requireConferenceScanner, async (req: Request, res: Response) => {
  const limit = Number(req.query.limit || 150);
  res.json({ success: true, data: await ConferenceService.listEvents(String(req.params.id), limit) });
});

router.post('/:id/bind-rfid', requireConferenceScanner, async (req: Request, res: Response) => {
  const uid = typeof req.body?.uid === 'string' ? req.body.uid : '';
  const code = typeof req.body?.code === 'string' ? req.body.code : '';
  if (!uid.trim() || !code.trim()) {
    res.status(400).json({ success: false, message: 'Cần nhập UID thẻ NFC và Mã CB / MSSV' });
    return;
  }
  try {
    const result = await ConferenceService.bindRfidAndCheckIn(String(req.params.id), uid, code, {
      actorId: req.admin?.id || null,
      deviceId: req.device?.id || null,
      canUpdateRfid: req.admin ? !req.admin.isDelegatedStudent : Boolean(req.device?.canUpdateRfid),
      addIfMissing: Boolean(req.body?.addIfMissing),
    });
    res.json(result);
  } catch (err: any) {
    if (err?.httpStatus) return handleKnownError(res, err);
    throw err;
  }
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
  const httpCode = result.success
    ? 200
    : ['CONFERENCE_NOT_FOUND', 'CONFERENCE_CLOSED', 'INVALID_UID'].includes(result.status)
    ? 400
    : 404;
  res.status(httpCode).json({
    ...result,
    message:
      result.message ||
      (result.status === 'RECORDED'
        ? 'Điểm danh Hội nghị thành công'
        : result.status === 'DUPLICATE'
        ? 'Đại biểu này đã điểm danh trước đó'
        : 'Không thể điểm danh Hội nghị'),
  });
});

router.post('/:id/scan/code', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req: Request, res: Response) => {
  const rawInput = typeof req.body?.code === 'string' ? req.body.code : typeof req.body?.qr === 'string' ? req.body.qr : '';
  const mode = typeof req.body?.qr === 'string' ? 'QR' : 'CODE';
  if (!rawInput.trim() || rawInput.length > 1024) {
    res.status(400).json({ success: false, status: 'INVALID_INPUT', message: 'Vui lòng nhập mã CBNV / MSSV hoặc quét QR' });
    return;
  }
  const result = await ConferenceService.scanCodeOrQr(String(req.params.id), rawInput, {
    requestId: typeof req.body?.requestId === 'string' ? req.body.requestId : undefined,
    mode,
    deviceId: req.device?.id || null,
    actorId: req.admin?.id || null,
  });
  const httpCode = result.success
    ? 200
    : ['CONFERENCE_NOT_FOUND', 'CONFERENCE_CLOSED', 'INVALID_INPUT'].includes(result.status)
    ? 400
    : 404;
  res.status(httpCode).json(result);
});

router.post('/:id/scan/auto', requireScopedAccountOrDevice, requirePermissionOrDevice('canManageAttendance'), async (req: Request, res: Response) => {
  const rawInput = typeof req.body?.input === 'string' ? req.body.input : '';
  if (!rawInput.trim() || rawInput.length > 2048) {
    res.status(400).json({ success: false, status: 'INVALID_INPUT', message: 'Vui lòng quét thẻ NFC, mã QR hoặc nhập mã đại biểu' });
    return;
  }
  const result = await ConferenceService.scanAuto(String(req.params.id), rawInput, {
    requestId: typeof req.body?.requestId === 'string' ? req.body.requestId : undefined,
    platform: typeof req.body?.platform === 'string' ? req.body.platform : req.device?.platform || 'WEB',
    deviceId: req.device?.id || null,
    actorId: req.admin?.id || null,
    canUpdateRfid: req.admin ? !req.admin.isDelegatedStudent : Boolean(req.device?.canUpdateRfid),
  });
  const httpCode = result.success
    ? 200
    : ['CONFERENCE_NOT_FOUND', 'CONFERENCE_CLOSED', 'INVALID_INPUT', 'INVALID_UID'].includes(result.status)
    ? 400
    : 404;
  res.status(httpCode).json(result);
});

router.get('/:id/export.csv', requireConferenceManager, async (req: Request, res: Response) => {
  const buffer = await ConferenceService.exportCsv(String(req.params.id));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="conference-${req.params.id}.csv"`);
  res.send(buffer);
});

router.get('/:id/export.xlsx', requireConferenceScanner, async (req: Request, res: Response) => {
  const buffer = await ConferenceService.exportExcel(String(req.params.id));
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="hoi-nghi-${req.params.id}.xlsx"`);
  res.send(buffer);
});

export default router;
