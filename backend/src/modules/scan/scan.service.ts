import { Prisma, RfidUpdateType } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import {
  isValidRfidUid,
  maskIdentifier,
  normalizeRfidUid,
  normalizeStudentNo,
  sha256,
} from '../../utils/normalize';
import { VinaIdService } from '../../services/vinaid.service';
import { parseQrContent } from '../../services/qr.service';
import { SettingsService } from '../../services/settings.service';
import { emitToAdmin, emitToSession } from '../../sockets/socket.service';
import { isStaffPersonType } from '../../middleware/auth.middleware';

export interface ScanContext {
  sessionId?: string;
  roundId?: string;
  deviceId?: string;
  platform?: string;
  canUpdateRfid: boolean;
  isAdmin: boolean;
  requestId?: string;
}

export interface ScanResultPayload {
  success: boolean;
  status: string;
  message: string;
  source: string;
  rfidUpdated: boolean;
  student?: {
    id: string;
    studentNo: string;
    fullName: string;
    personType?: string;
    position?: string | null;
    department: string | null;
    cohort: string | null;
    maskedRfid: string | null;
    rfid?: string | null;
  };
  rfidChange?: {
    type: string;
    oldRfidMasked: string | null;
    newRfidMasked: string | null;
    oldRfid?: string | null;
    newRfid?: string | null;
  };
  attendance?: {
    status: string;
    sessionId: string;
    roundId: string;
    roundNumber: number;
    roundName: string;
    attendanceTime?: string;
    message?: string;
  } | null;
}

async function recordAttendanceIfApplicable(
  studentId: string,
  scanType: string,
  scanSource: string,
  ctx: ScanContext
): Promise<ScanResultPayload['attendance']> {
  if (!ctx.sessionId) return null;

  const session = await prisma.attendanceSession.findUnique({
    where: { id: ctx.sessionId },
    include: {
      rounds: { orderBy: { roundNumber: 'asc' } },
      activity: true,
    },
  });

  if (!session) {
    return {
      status: 'SESSION_NOT_FOUND',
      sessionId: ctx.sessionId,
      roundId: '',
      roundNumber: 0,
      roundName: '',
      message: 'Không tìm thấy buổi điểm danh',
    };
  }

  if (session.status !== 'OPEN') {
    return {
      status: 'SESSION_CLOSED',
      sessionId: session.id,
      roundId: '',
      roundNumber: 0,
      roundName: '',
      message: 'Buổi điểm danh hiện không ở trạng thái mở',
    };
  }

  const isSingleSession =
    session.sessionType === 'SINGLE_ROUND' ||
    session.sessionType === 'FREE' ||
    session.rounds.length <= 1;

  // Pick target round: if roundId is explicitly supplied, require it to exist in session.rounds
  let round = ctx.roundId
    ? session.rounds.find((r) => r.id === ctx.roundId)
    : isSingleSession
    ? session.rounds[0]
    : session.rounds.find((r) => r.status === 'OPEN') || session.rounds[0];

  if (ctx.roundId && !round) {
    return {
      status: 'ROUND_NOT_FOUND',
      sessionId: session.id,
      roundId: ctx.roundId,
      roundNumber: 0,
      roundName: '',
      message: 'Không tìm thấy lượt điểm danh',
    };
  }

  if (!round) {
    round = await prisma.attendanceRound.create({
      data: {
        sessionId: session.id,
        roundNumber: 1,
        roundName: isSingleSession ? 'Điểm danh (1 lượt)' : 'Điểm danh đầu ca (Check-in)',
        roundType: isSingleSession ? 'SINGLE' : 'CHECK_IN',
        status: 'OPEN',
        startTime: new Date(),
      },
    });
  }

  if (round.status !== 'OPEN') {
    return {
      status: 'ROUND_CLOSED',
      sessionId: session.id,
      roundId: round.id,
      roundNumber: round.roundNumber,
      roundName: round.roundName,
      message: `Lượt điểm danh "${round.roundName}" đã đóng`,
    };
  }

  // Check activity registration requirement if enabled
  const mustRegister = session.requireRegistration || session.activity?.requireRegistration;
  if (mustRegister && session.activityId) {
    const reg = await prisma.activityRegistration.findUnique({
      where: {
        activityId_studentId: {
          activityId: session.activityId,
          studentId,
        },
      },
    });
    if (!reg || reg.status === 'CANCELLED' || reg.status === 'REJECTED') {
      return {
        status: 'NOT_REGISTERED',
        sessionId: session.id,
        roundId: round.id,
        roundNumber: round.roundNumber,
        roundName: round.roundName,
        message: 'Sinh viên chưa đăng ký tham gia hoạt động này',
      };
    }
  }

  // If scanning Check-out (Cuối ca) on a CHECK_IN_OUT session, require prior Check-in (Đầu ca) in the same session
  const isCheckOutRound =
    !isSingleSession &&
    ((round.roundType || '').toUpperCase() === 'CHECK_OUT' ||
      (session.sessionType === 'CHECK_IN_OUT' && round.roundNumber === 2));
  let hasPriorCheckIn = false;

  if (isCheckOutRound) {
    const checkInRound = session.rounds.find(
      (r) => (r.roundType || '').toUpperCase() === 'CHECK_IN' || r.roundNumber === 1
    );
    if (checkInRound && checkInRound.id !== round.id) {
      const checkInRec = await prisma.attendanceRecord.findUnique({
        where: {
          sessionId_roundId_studentId: {
            sessionId: session.id,
            roundId: checkInRound.id,
            studentId,
          },
        },
      });
      if (!checkInRec || checkInRec.status === 'CANCELLED') {
        return {
          status: 'MISSING_CHECK_IN',
          sessionId: session.id,
          roundId: round.id,
          roundNumber: round.roundNumber,
          roundName: round.roundName,
          message: 'Sinh viên chưa điểm danh đầu ca (Check-in) nên không thể điểm danh cuối ca (Check-out)',
        };
      }
      hasPriorCheckIn = true;
    }
  }

  // Check duplicate in same session + round
  const existing = await prisma.attendanceRecord.findUnique({
    where: {
      sessionId_roundId_studentId: {
        sessionId: session.id,
        roundId: round.id,
        studentId,
      },
    },
  });

  if (existing) {
    emitToSession(session.id, 'attendance:duplicate', {
      sessionId: session.id,
      roundId: round.id,
      studentId,
      attendanceTime: existing.attendanceTime.toISOString(),
    });
    return {
      status: 'DUPLICATE',
      sessionId: session.id,
      roundId: round.id,
      roundNumber: round.roundNumber,
      roundName: round.roundName,
      attendanceTime: existing.attendanceTime.toISOString(),
      message: isSingleSession
        ? 'Sinh viên đã điểm danh trong buổi này'
        : `Sinh viên đã điểm danh lượt "${round.roundName}" trước đó`,
    };
  }

  try {
    const record = await prisma.attendanceRecord.create({
      data: {
        sessionId: session.id,
        roundId: round.id,
        activityId: session.activityId,
        studentId,
        scanType,
        scanSource,
        deviceId: ctx.deviceId || null,
        status: scanType === 'MANUAL' ? 'MANUAL' : 'RECORDED',
      },
      include: {
        student: {
          select: {
            id: true,
            studentNo: true,
            fullName: true,
            personType: true,
            position: true,
            department: true,
            cohort: true,
          },
        },
        round: {
          select: { roundNumber: true, roundName: true },
        },
      },
    });

    emitToSession(session.id, 'attendance:created', {
      sessionId: session.id,
      record: {
        id: record.id,
        studentNo: record.student.studentNo,
        fullName: record.student.fullName,
        personType: record.student.personType,
        position: record.student.position,
        department: record.student.department,
        cohort: record.student.cohort,
        scanType: record.scanType,
        roundNumber: record.round.roundNumber,
        roundName: record.round.roundName,
        attendanceTime: record.attendanceTime.toISOString(),
        status: record.status,
      },
    });

    return {
      status: 'RECORDED',
      sessionId: session.id,
      roundId: round.id,
      roundNumber: round.roundNumber,
      roundName: round.roundName,
      attendanceTime: record.attendanceTime.toISOString(),
      message: isSingleSession
        ? 'Điểm danh thành công'
        : hasPriorCheckIn
        ? 'Điểm danh cuối ca (Check-out) thành công — Đã hoàn thành đủ cả Đầu ca & Cuối ca!'
        : (round.roundType || '').toUpperCase() === 'CHECK_IN'
        ? 'Điểm danh đầu ca (Check-in) thành công'
        : 'Điểm danh thành công',
    };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return {
        status: 'DUPLICATE',
        sessionId: session.id,
        roundId: round.id,
        roundNumber: round.roundNumber,
        roundName: round.roundName,
        message: isSingleSession
        ? 'Sinh viên đã điểm danh trong buổi này'
        : `Sinh viên đã điểm danh lượt "${round.roundName}" trước đó`,
      };
    }
    throw err;
  }
}

export class ScanService {
  /**
   * Process NFC/RFID scan with full Cases A, B, C, D, E, F, G
   */
  static async processNfcScan(rawUid: string, ctx: ScanContext): Promise<ScanResultPayload> {
    const startMs = Date.now();
    const uid = normalizeRfidUid(rawUid);

    if (!isValidRfidUid(uid)) {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'NFC',
          maskedIdentifier: maskIdentifier(rawUid),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'LOCAL',
          status: 'INVALID_UID',
          responseTime: Date.now() - startMs,
          message: 'UID NFC không đúng định dạng hex',
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'INVALID_UID',
        message: 'UID thẻ NFC không hợp lệ',
        source: 'LOCAL',
        rfidUpdated: false,
      };
    }

    // Idempotency check via requestId
    if (ctx.requestId) {
      const existingLog = await prisma.scanLog.findUnique({ where: { requestId: ctx.requestId } });
      if (existingLog) {
        return {
          success: ['SUCCESS', 'RFID_REGISTERED', 'RFID_REPLACED'].includes(existingLog.status),
          status: existingLog.status,
          message: existingLog.message || 'Yêu cầu đã được xử lý trước đó',
          source: existingLog.source,
          rfidUpdated: false,
        };
      }
    }

    // CASE A: Active UID already exists in database
    const existingStudent = await prisma.student.findUnique({
      where: { rfid: uid },
    });

    if (existingStudent) {
      await prisma.nfcCard.updateMany({
        where: { uid, studentId: existingStudent.id, status: 'ACTIVE' },
        data: { lastScannedAt: new Date() },
      });

      const attendance = await recordAttendanceIfApplicable(existingStudent.id, 'NFC', 'DATABASE', ctx);

      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          studentId: existingStudent.id,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'NFC',
          maskedIdentifier: maskIdentifier(uid),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'DATABASE',
          status: 'SUCCESS',
          responseTime: Date.now() - startMs,
          message: 'Nhận diện sinh viên thành công từ database',
        },
      }).catch(() => {});

      const personLabel = isStaffPersonType(existingStudent.personType) ? 'cán bộ' : 'sinh viên';
      const result: ScanResultPayload = {
        success: true,
        status: 'SUCCESS',
        message: `Nhận diện ${personLabel} thành công`,
        source: 'DATABASE',
        rfidUpdated: false,
        student: {
          id: existingStudent.id,
          studentNo: existingStudent.studentNo,
          fullName: existingStudent.fullName,
          personType: existingStudent.personType,
          position: existingStudent.position,
          department: existingStudent.department,
          cohort: existingStudent.cohort,
          maskedRfid: maskIdentifier(existingStudent.rfid),
          ...(ctx.isAdmin ? { rfid: existingStudent.rfid } : {}),
        },
        attendance,
      };

      emitToAdmin('scan:success', result);
      return result;
    }

    // Not found as active RFID in DB -> Check if this UID was previously REPLACED (Case E)
    const replacedCard = await prisma.nfcCard.findFirst({
      where: { uid, status: 'REPLACED' },
      orderBy: { revokedAt: 'desc' },
    });

    // Call VinaID API to verify UID
    const timeoutMs = await SettingsService.getNumber('VINAID_TIMEOUT_MS', 8000);
    const vinaRes = await VinaIdService.lookupByCardUid(uid, timeoutMs);

    // CASE F: VinaID did not return a valid MSSV
    if (!vinaRes.success || !vinaRes.studentNo) {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'NFC',
          maskedIdentifier: maskIdentifier(uid),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'VINAID_API',
          status: 'NOT_FOUND',
          responseTime: Date.now() - startMs,
          message: vinaRes.error || 'Không tìm thấy sinh viên trên VinaID',
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'NOT_FOUND',
        message: vinaRes.error || 'Không tìm thấy sinh viên tương ứng với thẻ NFC này',
        source: 'VINAID_API',
        rfidUpdated: false,
      };
    }

    const normalizedMssv = normalizeStudentNo(vinaRes.studentNo);
    const student = await prisma.student.findUnique({
      where: { studentNoNormalized: normalizedMssv },
    });

    // CASE F: MSSV not in internal database (do NOT auto-create student)
    if (!student) {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'NFC',
          maskedIdentifier: maskIdentifier(uid),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'VINAID_API',
          status: 'STUDENT_NOT_IN_DB',
          responseTime: Date.now() - startMs,
          message: `VinaID trả về MSSV ${vinaRes.studentNo} nhưng không có trong danh sách sinh viên`,
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'STUDENT_NOT_IN_DB',
        message: `Sinh viên ${vinaRes.studentNo} không tồn tại trong hệ thống`,
        source: 'VINAID_API',
        rfidUpdated: false,
      };
    }

    // Check settings for auto-register and auto-replace
    const autoRegister = await SettingsService.getBool('AUTO_REGISTER_RFID', true);
    const autoReplace = await SettingsService.getBool('AUTO_REPLACE_RFID', true);

    // Transactional RFID update with row-level safety (Cases B, C, D, E, G)
    const txResult = await prisma.$transaction(async (tx) => {
      // Lock student row inside transaction to prevent concurrent overwrites (Case G)
      const [lockedStudent] = await tx.$queryRaw<
        Array<{ id: string; student_no: string; rfid: string | null }>
      >`SELECT id, student_no, rfid FROM students WHERE id = ${student.id} FOR UPDATE`;

      // Check if UID is currently owned by ANOTHER student (Case D)
      const otherOwner = await tx.student.findFirst({
        where: { rfid: uid, id: { not: student.id } },
      });

      if (otherOwner) {
        await tx.nfcCard.create({
          data: {
            uid,
            studentId: student.id,
            status: 'CONFLICT',
          },
        });
        await tx.rfidUpdateLog.create({
          data: {
            studentId: student.id,
            studentNo: student.studentNo,
            oldRfid: lockedStudent.rfid,
            newRfid: uid,
            updateType: RfidUpdateType.AUTO_REPLACE,
            source: 'VINAID_API',
            deviceId: ctx.deviceId || null,
            reason: `Xung đột: UID ${uid} đang thuộc về sinh viên ${otherOwner.studentNo}`,
            status: 'CONFLICT',
          },
        });
        return {
          status: 'RFID_CONFLICT' as const,
          rfidUpdated: false,
          oldRfid: lockedStudent.rfid,
          newRfid: uid,
          message: `Cảnh báo xung đột: Thẻ RFID này đang được gán cho sinh viên khác (${otherOwner.studentNo}). Đã ghi nhận để Admin xử lý.`,
        };
      }

      const oldRfid = lockedStudent.rfid;

      // Already same RFID (race condition resolved)
      if (oldRfid === uid) {
        return {
          status: 'SUCCESS' as const,
          rfidUpdated: false,
          oldRfid,
          newRfid: uid,
          message: 'Nhận diện sinh viên thành công',
        };
      }

      // Check device permission to update RFID
      if (!ctx.canUpdateRfid) {
        return {
          status: 'SUCCESS' as const,
          rfidUpdated: false,
          oldRfid,
          newRfid: oldRfid,
          message: 'Nhận diện sinh viên thành công (thiết bị không có quyền cập nhật RFID)',
        };
      }

      // CASE B: Student has no RFID yet -> AUTO_REGISTER
      if (!oldRfid) {
        if (!autoRegister) {
          return {
            status: 'SUCCESS' as const,
            rfidUpdated: false,
            oldRfid: null,
            newRfid: null,
            message: 'Nhận diện sinh viên thành công (tự động đăng ký RFID đang tắt)',
          };
        }

        await tx.student.update({
          where: { id: student.id },
          data: { rfid: uid, rfidUpdatedAt: new Date() },
        });

        await tx.nfcCard.create({
          data: {
            uid,
            studentId: student.id,
            status: 'ACTIVE',
            lastScannedAt: new Date(),
          },
        });

        await tx.rfidUpdateLog.create({
          data: {
            studentId: student.id,
            studentNo: student.studentNo,
            oldRfid: null,
            newRfid: uid,
            updateType: RfidUpdateType.AUTO_REGISTER,
            source: 'VINAID_API',
            deviceId: ctx.deviceId || null,
            reason: 'Tự động bổ sung RFID mới sau khi xác minh qua VinaID',
            status: 'SUCCESS',
          },
        });

        return {
          status: 'RFID_REGISTERED' as const,
          rfidUpdated: true,
          updateType: 'AUTO_REGISTER',
          oldRfid: null,
          newRfid: uid,
          message: 'Nhận diện sinh viên thành công. Đã tự động bổ sung RFID mới.',
        };
      }

      // CASE C (and Case E if replaced card re-verified by VinaID): Student already has an old RFID -> AUTO_REPLACE
      if (!autoReplace) {
        return {
          status: 'SUCCESS' as const,
          rfidUpdated: false,
          oldRfid,
          newRfid: oldRfid,
          message: 'Nhận diện sinh viên thành công (tự động thay thế RFID đang tắt)',
        };
      }

      // Mark old active NFC cards as REPLACED
      await tx.nfcCard.updateMany({
        where: { studentId: student.id, status: 'ACTIVE' },
        data: { status: 'REPLACED', revokedAt: new Date(), replacedBy: uid },
      });

      // Create new ACTIVE NFC card record
      await tx.nfcCard.create({
        data: {
          uid,
          studentId: student.id,
          status: 'ACTIVE',
          lastScannedAt: new Date(),
        },
      });

      // Update students.rfid atomically
      await tx.student.update({
        where: { id: student.id },
        data: { rfid: uid, rfidUpdatedAt: new Date() },
      });

      const reasonNote = replacedCard
        ? 'Quét lại thẻ RFID cũ đã được VinaID xác minh lại — tự động thay thế và ghi nhận luân phiên thẻ'
        : 'Tự động thay thế RFID cũ bằng RFID mới sau khi xác minh đúng MSSV qua VinaID';

      await tx.rfidUpdateLog.create({
        data: {
          studentId: student.id,
          studentNo: student.studentNo,
          oldRfid,
          newRfid: uid,
          updateType: RfidUpdateType.AUTO_REPLACE,
          source: 'VINAID_API',
          deviceId: ctx.deviceId || null,
          reason: reasonNote,
          status: 'SUCCESS',
        },
      });

      return {
        status: 'RFID_REPLACED' as const,
        rfidUpdated: true,
        updateType: 'AUTO_REPLACE',
        oldRfid,
        newRfid: uid,
        message: 'Nhận diện sinh viên thành công. RFID cũ đã được tự động thay thế bằng RFID mới.',
      };
    });

    if (txResult.status === 'RFID_CONFLICT') {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          studentId: student.id,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'NFC',
          maskedIdentifier: maskIdentifier(uid),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'VINAID_API',
          status: 'RFID_CONFLICT',
          responseTime: Date.now() - startMs,
          message: txResult.message,
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'RFID_CONFLICT',
        message: txResult.message,
        source: 'VINAID_API',
        rfidUpdated: false,
      };
    }

    // Record attendance if session is open
    const attendance = await recordAttendanceIfApplicable(student.id, 'NFC', 'VINAID_API', ctx);

    await prisma.scanLog.create({
      data: {
        requestId: ctx.requestId || undefined,
        studentId: student.id,
        sessionId: ctx.sessionId || null,
        roundId: ctx.roundId || null,
        scanType: 'NFC',
        maskedIdentifier: maskIdentifier(uid),
        deviceId: ctx.deviceId || null,
        platform: ctx.platform || null,
        source: 'VINAID_API',
        status: txResult.status,
        responseTime: Date.now() - startMs,
        message: txResult.message,
      },
    }).catch(() => {});

    const responsePayload: ScanResultPayload = {
      success: true,
      status: txResult.status,
      message: txResult.message,
      source: 'VINAID_API',
      rfidUpdated: txResult.rfidUpdated,
      student: {
        id: student.id,
        studentNo: student.studentNo,
        fullName: student.fullName,
        personType: student.personType,
        position: student.position,
        department: student.department,
        cohort: student.cohort,
        maskedRfid: maskIdentifier(txResult.newRfid),
        ...(ctx.isAdmin ? { rfid: txResult.newRfid } : {}),
      },
      ...(txResult.rfidUpdated
        ? {
            rfidChange: {
              type: txResult.updateType || 'AUTO_REPLACE',
              oldRfidMasked: maskIdentifier(txResult.oldRfid),
              newRfidMasked: maskIdentifier(txResult.newRfid),
              ...(ctx.isAdmin ? { oldRfid: txResult.oldRfid, newRfid: txResult.newRfid } : {}),
            },
          }
        : {}),
      attendance,
    };

    if (txResult.status === 'RFID_REGISTERED') {
      emitToAdmin('rfid:registered', responsePayload);
    } else if (txResult.status === 'RFID_REPLACED') {
      emitToAdmin('rfid:replaced', responsePayload);
    }
    emitToAdmin('scan:success', responsePayload);

    return responsePayload;
  }

  /**
   * Process QR Code scan (NEVER writes QR data to RFID field)
   */
  static async processQrScan(rawQr: string, ctx: ScanContext): Promise<ScanResultPayload> {
    const startMs = Date.now();
    const cleanQr = String(rawQr ?? '')
      .replace(/[\x00-\x1F\x7F]+/g, '')
      .trim();

    let student = null;
    let source = 'QR';
    let parsed: Awaited<ReturnType<typeof parseQrContent>> | null = null;

    // 1. Local DB fast-path first (just like NFC): check qr_cards & students.qrBarcode
    if (cleanQr.length >= 6) {
      const qrHash = sha256(cleanQr);
      const cachedCard = await prisma.qrCard.findFirst({
        where: { qrHash, status: 'ACTIVE' },
        include: { student: true },
      });
      if (cachedCard) {
        student = cachedCard.student;
        source = 'DATABASE';
      } else {
        const byBarcode = await prisma.student.findFirst({
          where: { qrBarcode: cleanQr },
        });
        if (byBarcode) {
          student = byBarcode;
          source = 'DATABASE';
        }
      }
    }

    // 2. Fallback to full QR parser (VinaID API, Base64, MSSV, CCCD QR)
    if (!student) {
      parsed = await parseQrContent(cleanQr);
      source = parsed.source || 'QR';

      if (parsed.type === 'FIXED_QR' && parsed.rawParam) {
        const qrHash = sha256(parsed.rawParam);
        const qrCard = await prisma.qrCard.findFirst({
          where: { qrHash, status: 'ACTIVE' },
          include: { student: true },
        });
        if (qrCard) {
          student = qrCard.student;
          source = 'QR_FIXED';
        } else {
          // Also check students.qrBarcode, direct studentNoNormalized (supports staff code QR), cardNumber, and CCCD fallback
          const normRaw = normalizeStudentNo(parsed.rawParam);
          student = await prisma.student.findFirst({
            where: {
              OR: [
                { qrBarcode: parsed.rawParam },
                ...(normRaw ? [{ studentNoNormalized: normRaw }] : []),
                { cardNumber: parsed.rawParam },
                ...(parsed.source === 'QR_CCCD' ? [{ cccd: parsed.rawParam }] : []),
              ],
            },
          });
          if (student) source = parsed.source === 'QR_CCCD' ? 'QR_CCCD' : 'DATABASE';
        }
      } else if (parsed.studentNo) {
        const normalized = normalizeStudentNo(parsed.studentNo);
        student = await prisma.student.findUnique({
          where: { studentNoNormalized: normalized },
        });
      }
    }

    if (!student) {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'QR',
          maskedIdentifier: maskIdentifier(parsed?.studentNo || cleanQr || 'QR_CONTENT'),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source,
          status: 'NOT_FOUND',
          responseTime: Date.now() - startMs,
          message: parsed?.error || 'Không tìm thấy sinh viên từ mã QR',
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'NOT_FOUND',
        message: parsed?.error || 'Không tìm thấy sinh viên từ mã QR',
        source,
        rfidUpdated: false,
      };
    }

    // 3. Auto-save QR into database (qr_cards + students.qrBarcode) just like NFC auto-saves RFID
    if (cleanQr.length >= 6 && source !== 'DATABASE') {
      const qrHash = sha256(cleanQr);
      await prisma.qrCard
        .upsert({
          where: { qrHash },
          update: { studentId: student.id, status: 'ACTIVE' },
          create: { qrHash, studentId: student.id, status: 'ACTIVE' },
        })
        .catch(() => {});
      if (parsed?.source !== 'QR_CCCD' && student.qrBarcode !== cleanQr) {
        await prisma.student
          .update({
            where: { id: student.id },
            data: { qrBarcode: cleanQr },
          })
          .catch(() => {});
      }
    }

    const attendance = await recordAttendanceIfApplicable(student.id, 'QR', source, ctx);

    await prisma.scanLog.create({
      data: {
        requestId: ctx.requestId || undefined,
        studentId: student.id,
        sessionId: ctx.sessionId || null,
        roundId: ctx.roundId || null,
        scanType: 'QR',
        maskedIdentifier: maskIdentifier(student.studentNo),
        deviceId: ctx.deviceId || null,
        platform: ctx.platform || null,
        source,
        status: 'SUCCESS',
        responseTime: Date.now() - startMs,
        message: 'Nhận diện sinh viên bằng QR thành công',
      },
    }).catch(() => {});

    const qrPersonLabel = isStaffPersonType(student.personType) ? 'cán bộ' : 'sinh viên';
    const result: ScanResultPayload = {
      success: true,
      status: 'SUCCESS',
      message: `Nhận diện ${qrPersonLabel} bằng QR thành công`,
      source,
      rfidUpdated: false,
      student: {
        id: student.id,
        studentNo: student.studentNo,
        fullName: student.fullName,
        personType: student.personType,
        position: student.position,
        department: student.department,
        cohort: student.cohort,
        maskedRfid: maskIdentifier(student.rfid),
        ...(ctx.isAdmin ? { rfid: student.rfid } : {}),
      },
      attendance,
    };

    emitToAdmin('scan:success', result);
    return result;
  }

  /**
   * Process manual MSSV entry
   */
  static async processStudentNoScan(studentNoInput: string, ctx: ScanContext): Promise<ScanResultPayload> {
    const startMs = Date.now();
    const normalized = normalizeStudentNo(studentNoInput);
    const student = await prisma.student.findUnique({
      where: { studentNoNormalized: normalized },
    });

    if (!student) {
      await prisma.scanLog.create({
        data: {
          requestId: ctx.requestId || undefined,
          sessionId: ctx.sessionId || null,
          roundId: ctx.roundId || null,
          scanType: 'MANUAL',
          maskedIdentifier: maskIdentifier(studentNoInput),
          deviceId: ctx.deviceId || null,
          platform: ctx.platform || null,
          source: 'MANUAL',
          status: 'NOT_FOUND',
          responseTime: Date.now() - startMs,
          message: 'Không tìm thấy sinh viên với MSSV này',
        },
      }).catch(() => {});

      return {
        success: false,
        status: 'NOT_FOUND',
        message: `Không tìm thấy hồ sơ có mã "${studentNoInput}"`,
        source: 'MANUAL',
        rfidUpdated: false,
      };
    }

    const attendance = await recordAttendanceIfApplicable(student.id, 'MANUAL', 'MANUAL', ctx);
    const manualPersonLabel = isStaffPersonType(student.personType) ? 'cán bộ' : 'sinh viên';

    await prisma.scanLog.create({
      data: {
        requestId: ctx.requestId || undefined,
        studentId: student.id,
        sessionId: ctx.sessionId || null,
        roundId: ctx.roundId || null,
        scanType: 'MANUAL',
        maskedIdentifier: maskIdentifier(student.studentNo),
        deviceId: ctx.deviceId || null,
        platform: ctx.platform || null,
        source: 'MANUAL',
        status: 'SUCCESS',
        responseTime: Date.now() - startMs,
        message: `Điểm danh thủ công theo mã (${manualPersonLabel})`,
      },
    }).catch(() => {});

    return {
      success: true,
      status: 'SUCCESS',
      message: `Nhận diện ${manualPersonLabel} thành công`,
      source: 'MANUAL',
      rfidUpdated: false,
      student: {
        id: student.id,
        studentNo: student.studentNo,
        fullName: student.fullName,
        personType: student.personType,
        position: student.position,
        department: student.department,
        cohort: student.cohort,
        maskedRfid: maskIdentifier(student.rfid),
        ...(ctx.isAdmin ? { rfid: student.rfid } : {}),
      },
      attendance,
    };
  }
}
