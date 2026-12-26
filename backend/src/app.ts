import 'express-async-errors';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { Prisma } from '@prisma/client';

import authRoutes from './modules/auth/auth.routes';
import studentsRoutes from './modules/students/students.routes';
import rfidRoutes from './modules/rfid/rfid.routes';
import scanRoutes from './modules/scan/scan.routes';
import attendanceRoutes from './modules/attendance/attendance.routes';
import activitiesRoutes from './modules/activities/activities.routes';
import volunteerRoutes from './modules/volunteer/volunteer.routes';
import devicesRoutes from './modules/devices/devices.routes';
import importRoutes from './modules/import/import.routes';
import systemRoutes from './modules/system/system.routes';
import roomsRoutes from './modules/rooms/rooms.routes';
import conferencesRoutes from './modules/conferences/conference.routes';
import { ExportService } from './modules/export/export.service';
import { requireAdmin, requirePermission } from './middleware/auth.middleware';
import { createCorsOriginValidator } from './utils/cors';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  app.use(
    cors({
      origin: createCorsOriginValidator(),
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Quá nhiều lần đăng nhập thất bại, vui lòng thử lại sau 15 phút' },
  });

  const publicLookupLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Bạn tra cứu quá nhanh, vui lòng thử lại sau ít phút' },
  });

  const devicePairLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Quá nhiều yêu cầu ghép nối thiết bị, vui lòng thử lại sau 15 phút' },
  });

  // OpenAPI documentation (protected in production)
  const openApiSpec = {
    openapi: '3.0.3',
    info: {
      title: 'HCMUE Management System API',
      version: '1.0.0',
      description: 'REST API quản lý sinh viên, RFID, điểm danh và hoạt động tình nguyện HCMUE',
    },
    paths: {
      '/api/health': { get: { summary: 'Kiểm tra trạng thái hệ thống' } },
      '/api/auth/login': { post: { summary: 'Đăng nhập Admin' } },
      '/api/scan/nfc': { post: { summary: 'Quét thẻ NFC/RFID (tự động bổ sung & thay thế RFID)' } },
      '/api/scan/qr': { post: { summary: 'Quét mã QR' } },
      '/api/scan/student-no': { post: { summary: 'Điểm danh thủ công bằng MSSV' } },
      '/api/students': { get: { summary: 'Danh sách sinh viên phân trang' } },
      '/api/attendance/sessions': { get: { summary: 'Danh sách buổi điểm danh' }, post: { summary: 'Tạo buổi điểm danh' } },
      '/api/activities': { get: { summary: 'Danh sách hoạt động tình nguyện' }, post: { summary: 'Tạo hoạt động' } },
      '/api/volunteer/records': { get: { summary: 'Danh sách kết quả tình nguyện' } },
      '/api/rfid/history': { get: { summary: 'Lịch sử cập nhật RFID' } },
      '/api/devices': { get: { summary: 'Quản lý thiết bị quét' } },
    },
  };
  if (process.env.NODE_ENV === 'production') {
    app.use('/api/docs', requireAdmin, swaggerUi.serve, swaggerUi.setup(openApiSpec));
  } else {
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
  }

  // Mount routes (only rate-limit failed login attempts, not /me or session checks)
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/auth/student/login', loginLimiter);
  app.use('/api/volunteer/lookup', publicLookupLimiter);
  app.use('/api/activities/public/my-registrations', publicLookupLimiter);
  app.use('/api/conferences/public', publicLookupLimiter);
  app.use('/api/devices/pair', devicePairLimiter);
  app.use('/api/auth', authRoutes);
  app.get('/api/students/export', requireAdmin, requirePermission('canManageAttendance', 'canManageVolunteer'), async (req, res) => {
    const reqType = String(req.query.personType || 'SINH_VIEN').toUpperCase();
    const isStaff = reqType === 'CAN_BO' || reqType === 'GIANG_VIEN_CBNV';
    if (isStaff && (req.admin!.isDelegatedStudent || req.admin!.role.toUpperCase() === 'SINH_VIEN')) {
      res.status(403).json({ success: false, message: 'Không có quyền xuất danh sách cán bộ' });
      return;
    }
    const buffer = await ExportService.exportStudents(isStaff ? 'CAN_BO' : 'SINH_VIEN');
    const filename = isStaff ? 'danh-sach-can-bo-hcmue.xlsx' : 'danh-sach-sinh-vien-hcmue.xlsx';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  });
  app.use('/api/students', studentsRoutes);
  app.use('/api/rfid', rfidRoutes);
  app.use('/api/scan', scanRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/activities', activitiesRoutes);
  app.use('/api/volunteer', volunteerRoutes);
  app.use('/api/devices', devicesRoutes);
  app.use('/api/import', importRoutes);
  app.use('/api/rooms', roomsRoutes);
  app.use('/api/conferences', conferencesRoutes);
  app.get('/api/app-version', (_req, res) => {
    const baseUrl = (process.env.APP_URL || 'https://tinhnguyen.tmkhiem.id.vn').replace(/\/+$/, '');
    const fileNames = {
      windows: {
        nfc: 'HCMUE-NFC-Portable.exe',
        cli: 'HCMUE-DiemDanh-CLI.exe',
      },
      macos: {
        nfc: 'HCMUE-NFC-Portable-macOS.zip',
      },
      linux: {
        nfc: 'HCMUE-NFC-Portable-Ubuntu.tar.gz',
        cli: 'HCMUE-DiemDanh-CLI-Linux.tar.gz',
      },
      android: 'HCMUE-DiemDanh-Android.apk',
    };
    const releases = resolve(process.env.HCMUE_RELEASE_DIR || '../downloads/releases');
    const allFiles = Object.values(fileNames).flatMap((entry) => typeof entry === 'string' ? [entry] : Object.values(entry));
    const fallbackVersion = '2.4.0';
    let version = fallbackVersion;
    let releaseDate = '2026-12-26';
    let releaseNotes = 'Phiên bản 2.4.0 — Hỗ trợ điểm danh thống nhất Cán bộ & Sinh viên cho cả Buổi điểm danh và Hội nghị trên Windows GUI, Android Native, Windows CLI & Linux CLI.';
    let verifiedReleaseVersion: string | null = null;

    const hasReleaseFile = (releaseVersion: string, name: string): boolean => {
      try {
        const file = statSync(join(releases, releaseVersion, name));
        return file.isFile() && file.size > 0;
      } catch {
        return false;
      }
    };

    try {
      const release = JSON.parse(readFileSync(join(releases, 'current.json'), 'utf8'));
      if (
        typeof release.version === 'string' &&
        /^\d+\.\d+\.\d+$/.test(release.version) &&
        typeof release.releaseDate === 'string' &&
        typeof release.releaseNotes === 'string' &&
        allFiles.some((name) => hasReleaseFile(release.version, name))
      ) {
        version = release.version;
        verifiedReleaseVersion = release.version;
        releaseDate = release.releaseDate;
        releaseNotes = release.releaseNotes;
      }
    } catch {
      // Keep announcing the fallback release until at least one package for the new release is available.
    }

    const download = (name: string) => {
      if (verifiedReleaseVersion && hasReleaseFile(verifiedReleaseVersion, name)) {
        return `${baseUrl}/downloads/releases/${verifiedReleaseVersion}/${name}?v=${verifiedReleaseVersion}`;
      }
      return `${baseUrl}/downloads/${name}?v=${fallbackVersion}`;
    };

    const downloads = Object.fromEntries(
      Object.entries(fileNames).map(([key, value]) => [
        key,
        typeof value === 'string'
          ? download(value)
          : Object.fromEntries(Object.entries(value).map(([kind, name]) => [kind, download(name)])),
      ])
    );
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, latestVersion: version, releaseDate, releaseNotes, downloads });
  });

  app.use('/api', systemRoutes);

  app.use((err: Error & { code?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('[Express Error]', err);
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ success: false, message: 'Tệp tải lên vượt quá giới hạn dung lượng cho phép' });
      return;
    }
    if (err instanceof Prisma.PrismaClientValidationError) {
      res.status(400).json({ success: false, message: 'Dữ liệu truy vấn không hợp lệ' });
      return;
    }
    if (err.code === 'P2025') {
      res.status(404).json({ success: false, message: 'Không tìm thấy dữ liệu yêu cầu' });
      return;
    }
    if (err.code === 'P2002') {
      res.status(409).json({ success: false, message: 'Dữ liệu đã tồn tại trong hệ thống' });
      return;
    }
    if (err.code === 'P2003') {
      res.status(400).json({ success: false, message: 'Dữ liệu liên kết không hợp lệ' });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ success: false, message: 'Dữ liệu JSON không hợp lệ' });
      return;
    }
    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ' });
  });

  return app;
}
