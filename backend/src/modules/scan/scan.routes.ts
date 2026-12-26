import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { isValidRfidUid, normalizeRfidUid, normalizeStudentNo } from '../../utils/normalize';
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
  studentNo: z.string().min(2).max(40),
  sessionId: z.string().optional(),
  roundId: z.string().optional(),
  platform: z.string().optional(),
  requestId: z.string().optional(),
});

const autoScanSchema = z.object({
  input: z.string().min(1).max(2048),
  sessionId: z.string().optional(),
  roundId: z.string().optional(),
  platform: z.string().optional(),
  requestId: z.string().optional(),
});

function isQrPayload(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (s.includes('?q=') || s.includes('&q=') || s.includes('?Q=') || s.includes('|')) return true;
  if (s.split('-').length >= 5) return true;
  if (s.length >= 24 && /[^0-9A-Fa-f\s:-]/.test(s)) return true;
  return false;
}

function isLikelyNfcUid(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('.')) return false;
  const uid = normalizeRfidUid(trimmed);
  if (!isValidRfidUid(uid)) return false;
  // Standard 10-digit HCMUE student number (e.g. 5201104040) or short numeric staff code (e.g. 0407)
  if (/^(4[0-9]|5[0-9]|6[0-9])\d{8}$/.test(uid)) return false;
  if (/^\d{3,5}$/.test(uid)) return false;
  // Contains hex letters A-F or standard NFC UID hex lengths (8, 14, 16, 20)
  return /[A-F]/.test(uid) || uid.length === 8 || uid.length === 14 || uid.length === 16 || uid.length === 20;
}

router.post('/auto', requireScopedAccountOrDevice, requireAttendanceScan, async (req, res) => {
  const parsed = autoScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Dữ liệu quét không hợp lệ' });
    return;
  }

  const raw = parsed.data.input.replace(/[\x00-\x1F\x7F]+/g, '').trim();
  if (!raw) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập hoặc quét mã' });
    return;
  }

  const ctx = {
    sessionId: parsed.data.sessionId || req.device?.currentSessionId || undefined,
    roundId: parsed.data.roundId,
    deviceId: req.device?.id,
    platform: parsed.data.platform || req.device?.platform || 'WEB',
    canUpdateRfid: req.admin ? !req.admin.isDelegatedStudent : Boolean(req.device?.canUpdateRfid),
    isAdmin: Boolean(req.admin && !req.admin.isDelegatedStudent),
    requestId: parsed.data.requestId,
  };

  try {
    let result: ScanResultPayload;
    if (isQrPayload(raw)) {
      result = await ScanService.processQrScan(raw, { ...ctx, canUpdateRfid: false });
    } else {
      const normCode = normalizeStudentNo(raw);
      const normUid = normalizeRfidUid(raw);
      const [byCode, byRfid] = await Promise.all([
        normCode ? prisma.student.findUnique({ where: { studentNoNormalized: normCode }, select: { id: true } }) : null,
        isValidRfidUid(normUid) && !raw.includes('.')
          ? prisma.student.findUnique({ where: { rfid: normUid }, select: { id: true } })
          : null,
      ]);

      if (byCode) {
        result = await ScanService.processStudentNoScan(raw, { ...ctx, canUpdateRfid: false });
      } else if (byRfid) {
        result = await ScanService.processNfcScan(normUid, ctx);
      } else if (isLikelyNfcUid(raw)) {
        result = await ScanService.processNfcScan(normUid, ctx);
      } else if (/^[0-9A-Za-z.\s-]{2,32}$/.test(raw)) {
        result = await ScanService.processStudentNoScan(raw, { ...ctx, canUpdateRfid: false });
        if (!result.success && raw.length >= 6) {
          const qrTry = await ScanService.processQrScan(raw, { ...ctx, canUpdateRfid: false });
          if (qrTry.success) result = qrTry;
        }
      } else {
        result = await ScanService.processQrScan(raw, { ...ctx, canUpdateRfid: false });
      }
    }
    const finalized = finalizeScanResponse(result);
    res.status(finalized.httpCode).json(finalized.payload);
  } catch (err) {
    console.error('[Scan Auto] Error:', err);
    res.status(500).json({ success: false, message: 'Lỗi hệ thống khi xử lý điểm danh' });
  }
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
