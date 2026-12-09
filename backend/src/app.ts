import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
﻿import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';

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
import healthCheckupsRoutes from './modules/health-checkups/health-checkups.routes';
import { ExportService } from './modules/export/export.service';
import { requireAdmin, requireRealAdmin } from './middleware/auth.middleware';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  const defaultOrigins = [
    'http://localhost:5173',
    'http://localhost:3001',
    'https://tinhnguyen.tmkhiem.id.vn',
    'https://tinhnguyen.tmkhiem.id.vn:8443',
    'https://160.191.242.238:8443',
  ];
  const corsOrigins = Array.from(
    new Set([
      ...defaultOrigins,
      ...(process.env.CORS_ORIGIN || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ])
  );

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || corsOrigins.includes('*') || corsOrigins.includes(origin)) {
          cb(null, true);
        } else {
          cb(null, false);
        }
      },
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
  app.use('/api/students/public', publicLookupLimiter);
  app.use('/api/activities/public/my-registrations', publicLookupLimiter);
  app.use('/api/auth', authRoutes);
  app.get('/api/students/export', requireAdmin, requireRealAdmin, async (_req, res) => {
    const buffer = await ExportService.exportStudents();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="danh-sach-sinh-vien-hcmue.xlsx"');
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
  app.use('/api/health-checkups', healthCheckupsRoutes);
  app.get('/api/app-version', (_req, res) => {
    const baseUrl = (process.env.APP_URL || 'https://tinhnguyen.tmkhiem.id.vn').replace(/\/+$/, '');
    const fileNames = {
      windows: {
        nfc: 'HCMUE-NFC-Portable.exe',
        health: 'HCMUE-KhamSucKhoe-Desktop.exe',
        health_entry: 'HCMUE-NhapLieu-KSK.exe',
        python_installer: 'HCMUE-Desktop-Python-Setup.exe',
        rust_installer: 'HCMUE-Desktop-Rust-Setup.exe',
        suite_installer: 'HCMUE-Desktop-Suite-Setup.exe',
      },
      macos: {
        nfc: 'HCMUE-NFC-Portable-macOS.zip',
        health: 'HCMUE-KhamSucKhoe-Desktop-macOS.zip',
        health_entry: 'HCMUE-NhapLieu-KSK-macOS.zip',
      },
      linux: {
        nfc: 'HCMUE-NFC-Portable-Ubuntu.tar.gz',
        health: 'HCMUE-KhamSucKhoe-Desktop-Ubuntu.tar.gz',
        health_entry: 'HCMUE-NhapLieu-KSK-Ubuntu.tar.gz',
      },
      android: 'HCMUE-DiemDanh-Android.apk',
      ios: 'HCMUE-DiemDanh-iOS.ipa',
    };
    const releases = resolve(process.env.HCMUE_RELEASE_DIR || '../downloads/releases');
    const allFiles = Object.values(fileNames).flatMap((entry) => typeof entry === 'string' ? [entry] : Object.values(entry));
    let version = '1.3.10';
    let releaseDate = '2026-12-08';
    let releaseNotes = 'Phiên bản 1.3.10 cho Windows, macOS, Ubuntu, Android và iOS.';
    let directory = 'downloads';
    try {
      const release = JSON.parse(readFileSync(join(releases, 'current.json'), 'utf8'));
      if (typeof release.version === 'string' && /^\d+\.\d+\.\d+$/.test(release.version) &&
          typeof release.releaseDate === 'string' && typeof release.releaseNotes === 'string' &&
          allFiles.every((name) => {
            const file = statSync(join(releases, release.version, name));
            return file.isFile() && file.size > 0;
          })) {
        version = release.version;
        directory = `downloads/releases/${version}`;
        releaseDate = release.releaseDate;
        releaseNotes = release.releaseNotes;
      }
    } catch {
      // Keep announcing the previous release until the complete package set is available.
    }
    const download = (name: string) => `${baseUrl}/${directory}/${name}?v=${version}`;
    const downloads = Object.fromEntries(Object.entries(fileNames).map(([key, value]) => [
      key,
      typeof value === 'string' ? download(value) : Object.fromEntries(Object.entries(value).map(([kind, name]) => [kind, download(name)])),
    ]));
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, latestVersion: version, releaseDate, releaseNotes, downloads });
  });

  app.use('/api', systemRoutes);

  app.use((err: Error & { code?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Express Error]', err);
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
    res.status(500).json({ success: false, message: 'Lỗi máy chủ nội bộ' });
  });

  return app;
}
