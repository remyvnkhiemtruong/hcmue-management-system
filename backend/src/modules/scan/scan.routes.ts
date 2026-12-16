import { Router } from 'express';
import { z } from 'zod';
import { requireScopedAccountOrDevice, requirePermissionOrDevice } from '../../middleware/auth.middleware';
import { ScanResultPayload, ScanService } from './scan.service';

const router = Router();

const requireAttendanceScan = requirePermissionOrDevice('canManageAttendance');
const BLOCKED_ATTENDANCE_STATUSES = new Set([
  'MISSING_CHECK_IN',
  'ROUND_CLOSED',
  'ROUND_NOT_FOUND',
  'SESSION_CLOSED',
  'NOT_REGISTERED',
  'SESSION_NOT_FOUND',
]);

function finalizeScanResponse(result: ScanResultPayload): { httpCode: number; payload: ScanResultPayload } {
  const att = result.attendance;
  if (att && BLOCKED_ATTENDANCE_STATUSES.has(att.status)) {
    return {
      httpCode: 400,
      payload: {
        ...result,
        success: false,
        status: att.status,
        message: att.message || result.message,
      },
    };
  }
  if (att && (att.status === 'RECORDED' || att.status === 'DUPLICATE') && att.message) {
    return {
      httpCode: result.success ? 200 : 404,
      payload: {
        ...result,
        message: result.rfidUpdated ? `${att.message} (${result.message})` : att.message,
      },
    };
  }
  return { httpCode: result.success ? 200 : 404, payload: result };
}

const nfcSchema = z.object({
  uid: z.string().min(4).max(64),
  sessionId: z.string().optional(),
  roundId: z.string().optional(),
  platform: z.string().optional(),
  requestId: z.string().optional(),
});

const qrSchema = z.object({
  qr: z.string().min(1).max(2048),
  sessionId: z.string().optional(),
  roundId: z.string().optional(),
  platform: z.string().optional(),
  requestId: z.string().optional(),
});

const studentNoSchema = z.object({
  studentNo: z.string().min(4).max(32),
  sessionId: z.string().optional(),
  roundId: z.string().optional(),
  platform: z.string().optional(),
  requestId: z.string().optional(),
});

router.post('/nfc', requireScopedAccountOrDevice, requireAttendanceScan, async (req, res) => {
  const parsed = nfcSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu UID không hợp lệ', errors: parsed.error.flatten() });
    return;
  }

  try {
    const result = await ScanService.processNfcScan(parsed.data.uid, {
      sessionId: parsed.data.sessionId || req.device?.currentSessionId || undefined,
      roundId: parsed.data.roundId,
      deviceId: req.device?.id,
      platform: parsed.data.platform || req.device?.platform || 'WEB',
      canUpdateRfid: req.admin ? !req.admin.isDelegatedStudent : Boolean(req.device?.canUpdateRfid),
      isAdmin: Boolean(req.admin && !req.admin.isDelegatedStudent),
      requestId: parsed.data.requestId,
    });
    const finalized = finalizeScanResponse(result);
    res.status(finalized.httpCode).json(finalized.payload);
  } catch (err) {
    console.error('[Scan NFC] Error:', err);
    res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý quét NFC' });
  }
});

router.post('/qr', requireScopedAccountOrDevice, requireAttendanceScan, async (req, res) => {
  const parsed = qrSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu QR không hợp lệ', errors: parsed.error.flatten() });
    return;
  }

  try {
    const result = await ScanService.processQrScan(parsed.data.qr, {
      sessionId: parsed.data.sessionId || req.device?.currentSessionId || undefined,
      roundId: parsed.data.roundId,
      deviceId: req.device?.id,
      platform: parsed.data.platform || req.device?.platform || 'WEB',
      canUpdateRfid: false,
      isAdmin: Boolean(req.admin && !req.admin.isDelegatedStudent),
      requestId: parsed.data.requestId,
    });
    const finalized = finalizeScanResponse(result);
    res.status(finalized.httpCode).json(finalized.payload);
  } catch (err) {
    console.error('[Scan QR] Error:', err);
    res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý quét QR' });
  }
});

router.post('/student-no', requireScopedAccountOrDevice, requireAttendanceScan, async (req, res) => {
  const parsed = studentNoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'MSSV không hợp lệ', errors: parsed.error.flatten() });
    return;
  }

  try {
    const result = await ScanService.processStudentNoScan(parsed.data.studentNo, {
      sessionId: parsed.data.sessionId || req.device?.currentSessionId || undefined,
      roundId: parsed.data.roundId,
      deviceId: req.device?.id,
      platform: parsed.data.platform || req.device?.platform || 'WEB',
      canUpdateRfid: false,
      isAdmin: Boolean(req.admin && !req.admin.isDelegatedStudent),
      requestId: parsed.data.requestId,
    });
    const finalized = finalizeScanResponse(result);
    res.status(finalized.httpCode).json(finalized.payload);
  } catch (err) {
    console.error('[Scan MSSV] Error:', err);
    res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý điểm danh MSSV' });
  }
});

export default router;
