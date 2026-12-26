import { SettingsService, VOLUNTEER_LOOKUP_SETTING } from '../../services/settings.service';
import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { getSessionSecret, isStaffPersonType, studentSelfPermissions, STAFF_PERSON_TYPES, STUDENT_PERMISSION_KEYS, requireAccount, requireAdmin, requireSuperAdmin, SESSION_COOKIE_NAME, signAdminToken } from '../../middleware/auth.middleware';
import { recordAuditLog } from '../../services/audit.service';
import { normalizeStudentNo, normalizeVietnamese } from '../../utils/normalize';
import { parsePagination } from '../../utils/pagination';

const router = Router();
const STUDENT_COOKIE_NAME = 'hcmue_student_session';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().trim().min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự'),
});

router.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu' });
    return;
  }

  const { username, password } = parsed.data;
  const trimmedUser = username.trim();
  const isProd = process.env.NODE_ENV === 'production';

  // 1. Check Admin / Staff accounts first
  const admin = await prisma.admin.findUnique({ where: { username: trimmedUser } });
  if (admin) {
    if (!admin.isActive) {
      res.status(401).json({ success: false, message: 'Tài khoản quản trị đang bị khóa' });
      return;
    }
    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
      return;
    }

    await prisma.admin.update({
      where: { id: admin.id },
      data: { lastLoginAt: new Date() },
    });

    const token = signAdminToken({ id: admin.id, username: admin.username });
    res.clearCookie(STUDENT_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      maxAge: 12 * 60 * 60 * 1000,
      path: '/',
    });

    await recordAuditLog({
      adminId: admin.id,
      action: 'ADMIN_LOGIN',
      targetType: 'ADMIN',
      targetId: admin.id,
      metadata: { ip: req.ip },
    });

    res.json({
      success: true,
      accountType: 'ADMIN',
      role: admin.role || 'ADMIN',
      redirectTo: '/admin',
      admin: {
        id: admin.id,
        username: admin.username,
        role: admin.role,
        permissions: (admin.permissions as Record<string, boolean> | null) || null,
        department: admin.department,
        fullName: admin.fullName,
        mustChangePassword: admin.mustChangePassword,
      },
    });
    return;
  }

  // 2. Fallback: Check all Students & Staff (username = MSSV / Mã CB / staffUsername, default password = username)
  const normMssv = normalizeStudentNo(trimmedUser);
  let student = await prisma.student.findUnique({ where: { studentNoNormalized: normMssv } });
  if (!student) {
    const lowerUser = trimmedUser.toLowerCase();
    const byStaffUsername = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM students
      WHERE person_type IN ('CAN_BO', 'GIANG_VIEN_CBNV')
        AND LOWER(permissions->>'staffUsername') = ${lowerUser}
      LIMIT 1
    `;
    if (byStaffUsername.length > 0) {
      student = await prisma.student.findUnique({ where: { id: byStaffUsername[0].id } });
    }
  }
  if (student) {
    const rawPerms = (student.permissions as Record<string, unknown> | null) || {};
    if (rawPerms.isLocked === true) {
      res.status(403).json({ success: false, message: 'Tài khoản đang bị khóa. Vui lòng liên hệ quản trị viên.' });
      return;
    }
    const rawPw = password.trim();
    const staffAccount = isStaffPersonType(student.personType);
    const staffUname =
      staffAccount && typeof rawPerms.staffUsername === 'string' ? rawPerms.staffUsername.trim().toLowerCase() : '';
    const valid = student.passwordHash
      ? await bcrypt.compare(rawPw, student.passwordHash)
      : rawPw === student.studentNoNormalized ||
        rawPw === student.studentNo ||
        (Boolean(staffUname) && rawPw.toLowerCase() === staffUname);

    if (!valid) {
      res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
      return;
    }

    const delegatedToken = signAdminToken({ id: student.id, username: staffUname || student.studentNo, role: 'DELEGATED_STUDENT' });
    res.cookie(SESSION_COOKIE_NAME, delegatedToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
      path: '/',
    });

    const safeStPerms = studentSelfPermissions(student.permissions);

    if (staffAccount) {
      res.clearCookie(STUDENT_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
      const redirectTo =
        safeStPerms.canManageAttendance
          ? '/admin/conferences'
          : safeStPerms.canManageVolunteer || safeStPerms.canCreateActivity
          ? '/admin/activities'
          : safeStPerms.canBookRoom
          ? '/admin/rooms'
          : '/admin/tools';
      res.json({
        success: true,
        accountType: 'STAFF',
        role: 'CAN_BO',
        redirectTo,
        admin: {
          id: student.id,
          username: staffUname || student.studentNo,
          role: 'CAN_BO',
          permissions: safeStPerms,
          department: student.department,
          position: student.position,
          fullName: student.fullName,
          mustChangePassword: !student.passwordHash,
        },
      });
      return;
    }

    const token = jwt.sign(
      { sub: student.id, studentNo: student.studentNo, role: 'STUDENT' },
      getSessionSecret(),
      { algorithm: 'HS256', expiresIn: '24h' }
    );
    res.cookie(STUDENT_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
      path: '/',
    });

    const redirectTo = safeStPerms.canManageVolunteer || safeStPerms.canCreateActivity ? '/admin/activities' : '/admin/portal';
    res.json({
      success: true,
      accountType: 'STUDENT',
      role: 'SINH_VIEN',
      redirectTo,
      student: {
        id: student.id,
        studentNo: student.studentNo,
        fullName: student.fullName,
        department: student.department,
        cohort: student.cohort,
        permissions: safeStPerms,
        mustChangePassword: !student.passwordHash,
      },
    });
    return;
  }

  res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
});

router.post('/logout', requireAccount, async (req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  const cookieOpts = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/' };
  res.clearCookie(SESSION_COOKIE_NAME, cookieOpts);
  res.clearCookie(STUDENT_COOKIE_NAME, cookieOpts);
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_LOGOUT',
    targetType: 'ADMIN',
    targetId: req.admin!.id,
  });
  res.json({ success: true, message: 'Đã đăng xuất' });
});

router.get('/me', requireAccount, async (req, res) => {
  res.json({
    success: true,
    admin: req.admin,
  });
});

const updateProfileSchema = z.object({
  fullName: z.string().min(1, 'Vui lòng nhập họ và tên').max(120),
  staffCode: z.string().max(60).nullable().optional(),
  position: z.string().max(120).nullable().optional(),
  department: z.string().max(160).nullable().optional(),
  email: z.string().max(160).nullable().optional(),
  phone: z.string().max(30).nullable().optional(),
});

const updateStudentProfileSchema = z.object({
  phone: z.string().max(30).nullable().optional(),
});

router.patch('/profile', requireAccount, async (req, res) => {
  if (req.admin!.isDelegatedStudent || req.admin!.isStudentTableAccount) {
    const parsedStudent = updateStudentProfileSchema.safeParse(req.body);
    if (!parsedStudent.success) {
      res.status(400).json({ success: false, message: parsedStudent.error.errors[0]?.message || 'Số điện thoại không hợp lệ' });
      return;
    }
    const nextPhone = parsedStudent.data.phone !== undefined ? parsedStudent.data.phone?.trim() || null : undefined;
    const updatedStudent = await prisma.student.update({
      where: { id: req.admin!.id },
      data: {
        ...(nextPhone !== undefined ? { phone: nextPhone } : {}),
      },
      select: {
        id: true,
        personType: true,
        studentNo: true,
        studentNoNormalized: true,
        fullName: true,
        position: true,
        department: true,
        email: true,
        phone: true,
        permissions: true,
        passwordHash: true,
      },
    });
    const safeProfilePerms = studentSelfPermissions(updatedStudent.permissions);
    const isStaff = isStaffPersonType(updatedStudent.personType);
    const rawPerms = (updatedStudent.permissions as Record<string, unknown> | null) || {};
    await recordAuditLog({
      adminId: req.admin!.id,
      action: 'STUDENT_PROFILE_UPDATE',
      targetType: isStaff ? 'STAFF' : 'STUDENT',
      targetId: updatedStudent.id,
      newValue: { phone: updatedStudent.phone },
    });
    res.json({
      success: true,
      message: 'Đã cập nhật thông tin tài khoản',
      admin: {
        id: updatedStudent.id,
        username: isStaff && typeof rawPerms.staffUsername === 'string' && rawPerms.staffUsername ? rawPerms.staffUsername : updatedStudent.studentNo,
        role: isStaff ? 'CAN_BO' : 'SINH_VIEN',
        permissions: safeProfilePerms,
        fullName: updatedStudent.fullName,
        staffCode: updatedStudent.studentNo,
        position: updatedStudent.position,
        department: updatedStudent.department,
        email: isStaff ? updatedStudent.email || null : updatedStudent.email || `${updatedStudent.studentNoNormalized.toLowerCase()}@student.hcmue.edu.vn`,
        phone: updatedStudent.phone,
        mustChangePassword: !updatedStudent.passwordHash,
        isDelegatedStudent: !isStaff,
        isStudentTableAccount: true,
      },
    });
    return;
  }

  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }

  const d = parsed.data;
  const updated = await prisma.admin.update({
    where: { id: req.admin!.id },
    data: {
      fullName: d.fullName.trim(),
      staffCode: d.staffCode?.trim() || null,
      position: d.position?.trim() || null,
      department: d.department?.trim() || null,
      email: d.email?.trim() || null,
      phone: d.phone?.trim() || null,
    },
    select: {
      id: true,
      username: true,
      role: true,
      permissions: true,
      fullName: true,
      staffCode: true,
      position: true,
      department: true,
      email: true,
      phone: true,
      mustChangePassword: true,
    },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_PROFILE_UPDATE',
    targetType: 'ADMIN',
    targetId: req.admin!.id,
    newValue: d,
  });

  res.json({ success: true, message: 'Đã cập nhật thông tin tài khoản', admin: updated });
});

router.post('/change-password', requireAccount, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Mật khẩu không hợp lệ' });
    return;
  }

  if (req.admin!.isDelegatedStudent || req.admin!.isStudentTableAccount) {
    const student = await prisma.student.findUnique({ where: { id: req.admin!.id } });
    if (!student) {
      res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
      return;
    }
    const curPw = parsed.data.currentPassword.trim();
    const newPw = parsed.data.newPassword.trim();
    if (newPw.length < 8) {
      res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 8 ký tự' });
      return;
    }
    const staffUname = String((student.permissions as Record<string, unknown> | null)?.staffUsername || '').toLowerCase();
    const valid = student.passwordHash
      ? await bcrypt.compare(curPw, student.passwordHash)
      : curPw === student.studentNoNormalized ||
        curPw === student.studentNo ||
        (Boolean(staffUname) && curPw.toLowerCase() === staffUname);
    if (!valid) {
      res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
      return;
    }
    if (
      newPw === curPw ||
      newPw === student.studentNo ||
      newPw === student.studentNoNormalized ||
      (Boolean(staffUname) && newPw.toLowerCase() === staffUname)
    ) {
      res.status(400).json({ success: false, message: 'Mật khẩu mới phải khác mật khẩu hiện tại và tên đăng nhập' });
      return;
    }
    const newHash = await bcrypt.hash(newPw, 12);
    await prisma.student.update({
      where: { id: student.id },
      data: { passwordHash: newHash },
    });
    res.json({ success: true, message: 'Kích hoạt tài khoản và đổi mật khẩu thành công' });
    return;
  }

  const admin = await prisma.admin.findUnique({ where: { id: req.admin!.id } });
  if (!admin) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.currentPassword, admin.passwordHash);
  if (!valid) {
    res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
    return;
  }

  const newHash = await bcrypt.hash(parsed.data.newPassword, 12);
  await prisma.admin.update({
    where: { id: admin.id },
    data: { passwordHash: newHash, mustChangePassword: false },
  });

  await recordAuditLog({
    adminId: admin.id,
    action: 'ADMIN_CHANGE_PASSWORD',
    targetType: 'ADMIN',
    targetId: admin.id,
  });

  res.json({ success: true, message: 'Đổi mật khẩu thành công' });
});

// ========================
// ADMIN ACCOUNT MANAGEMENT
// ========================

router.get('/admins', requireAdmin, requireSuperAdmin, async (_req, res) => {
  const admins = await prisma.admin.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      username: true,
      role: true,
      fullName: true,
      staffCode: true,
      position: true,
      department: true,
      email: true,
      phone: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
  res.json({ success: true, data: admins });
});

const createAdminSchema = z.object({
  username: z.string().min(3, 'Tên đăng nhập tối thiểu 3 ký tự').max(50),
  password: z.string().trim().min(6, 'Mật khẩu tối thiểu 6 ký tự'),
  role: z.string().default('PHONG_CHUC_NANG'),
  permissions: z.record(z.boolean()).optional(),
  fullName: z.string().min(1, 'Vui lòng nhập họ và tên'),
  staffCode: z.string().optional(),
  position: z.string().optional(),
  department: z.string().optional(),
  email: z.string().optional(),
});

router.post('/admins', requireAdmin, requireSuperAdmin, async (req, res) => {
  const parsed = createAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }
  const d = parsed.data;
  const exists = await prisma.admin.findUnique({ where: { username: d.username.trim() } });
  if (exists) {
    res.status(409).json({ success: false, message: 'Tên đăng nhập đã tồn tại' });
    return;
  }

  const passwordHash = await bcrypt.hash(d.password, 12);
  const safeAdminPerms =
    d.role === 'SINH_VIEN' && d.permissions
      ? Object.fromEntries(Object.entries(d.permissions).filter(([k]) => k !== 'canManageRooms'))
      : d.permissions;
  const created = await prisma.admin.create({
    data: {
      username: d.username.trim(),
      passwordHash,
      role: d.role || 'PHONG_CHUC_NANG',
      permissions: safeAdminPerms || undefined,
      fullName: d.fullName.trim(),
      staffCode: d.staffCode?.trim() || null,
      position: d.position?.trim() || null,
      department: d.department?.trim() || null,
      email: d.email?.trim() || null,
      isActive: true,
      mustChangePassword: true,
    },
    select: { id: true, username: true, role: true, fullName: true, isActive: true, createdAt: true },
  });

  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_CREATE',
    targetType: 'ADMIN',
    targetId: created.id,
    newValue: { username: created.username, fullName: created.fullName },
  });

  res.status(201).json({ success: true, message: 'Đã tạo tài khoản Admin mới', data: created });
});

const updateAdminAccountSchema = z.object({
  isActive: z.boolean().optional(),
  newPassword: z.preprocess(
    (val) => (val === '' || val === null ? undefined : val),
    z.string().trim().min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự').optional()
  ),
});

router.patch('/admins/:id', requireAdmin, requireSuperAdmin, async (req, res) => {
  const id = String(req.params.id);
  const parsed = updateAdminAccountSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Dữ liệu không hợp lệ' });
    return;
  }
  const { isActive, newPassword } = parsed.data;

  const target = await prisma.admin.findUnique({ where: { id }, select: { username: true } });
  if (!target) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản Admin' });
    return;
  }

  if (target.username === 'admin' && req.admin!.username !== 'admin') {
    res.status(403).json({ success: false, message: 'Chỉ tài khoản Admin gốc mới được phép chỉnh sửa tài khoản này' });
    return;
  }

  if (target.username === 'admin' && isActive === false) {
    res.status(403).json({ success: false, message: 'Tài khoản Admin gốc là tài khoản cao nhất, không thể bị khóa' });
    return;
  }

  if (id === req.admin!.id && isActive === false) {
    res.status(400).json({ success: false, message: 'Không thể tự khóa tài khoản đang đăng nhập' });
    return;
  }

  const data: Record<string, unknown> = {};
  if (isActive !== undefined) data.isActive = isActive;
  if (newPassword !== undefined) {
    data.passwordHash = await bcrypt.hash(newPassword, 12);
    data.mustChangePassword = true;
  }

  await prisma.admin.update({ where: { id }, data });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_UPDATE_ACCOUNT',
    targetType: 'ADMIN',
    targetId: id,
    newValue: { isActive, passwordReset: Boolean(newPassword) },
  });
  res.json({ success: true, message: 'Đã cập nhật tài khoản Admin' });
});

router.delete('/admins/:id', requireAdmin, requireSuperAdmin, async (req, res) => {
  const id = String(req.params.id);
  const target = await prisma.admin.findUnique({ where: { id }, select: { username: true } });
  if (!target) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản Admin' });
    return;
  }
  if (target.username === 'admin') {
    res.status(403).json({ success: false, message: 'Tài khoản Admin gốc là tài khoản cao nhất, không thể bị xóa' });
    return;
  }
  if (id === req.admin!.id) {
    res.status(400).json({ success: false, message: 'Không thể tự xóa tài khoản đang đăng nhập' });
    return;
  }
  await prisma.admin.delete({ where: { id } });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'ADMIN_DELETE',
    targetType: 'ADMIN',
    targetId: id,
  });
  res.json({ success: true, message: 'Đã xóa tài khoản Admin' });
});

router.get('/student-accounts', requireAdmin, requireSuperAdmin, async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, { page: 1, limit: 25, maxLimit: 100 });
  const search = String(req.query.search || '').trim();
  const reqType = String(req.query.personType || 'SINH_VIEN').toUpperCase();
  const isStaff = reqType === 'CAN_BO' || reqType === 'GIANG_VIEN_CBNV';

  const where: any = isStaff
    ? { personType: { in: [...STAFF_PERSON_TYPES] } }
    : { personType: 'SINH_VIEN' };
  if (search) {
    const normName = normalizeVietnamese(search);
    const normCode = normalizeStudentNo(search);
    const staffUnameMatches = isStaff
      ? await prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM students
          WHERE person_type IN ('CAN_BO', 'GIANG_VIEN_CBNV')
            AND LOWER(COALESCE(permissions->>'staffUsername', '')) LIKE ${`%${search.toLowerCase()}%`}
          LIMIT 200
        `
      : [];
    where.OR = [
      { studentNo: { contains: search, mode: 'insensitive' as const } },
      ...(normCode ? [{ studentNoNormalized: { contains: normCode } }] : []),
      { fullName: { contains: search, mode: 'insensitive' as const } },
      ...(normName ? [{ fullNameNormalized: { contains: normName } }] : []),
      { department: { contains: search, mode: 'insensitive' as const } },
      { position: { contains: search, mode: 'insensitive' as const } },
      ...(staffUnameMatches.length > 0 ? [{ id: { in: staffUnameMatches.map((r) => r.id) } }] : []),
    ];
  }

  const [total, students] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ stt: 'asc' }, { studentNo: 'asc' }],
      select: {
        id: true,
        personType: true,
        studentNo: true,
        fullName: true,
        department: true,
        position: true,
        cohort: true,
        passwordHash: true,
        permissions: true,
        updatedAt: true,
      },
    }),
  ]);

  res.json({
    success: true,
    data: students.map((s) => {
      const perms = (s.permissions as Record<string, unknown> | null) || {};
      return {
        id: s.id,
        personType: s.personType,
        username: isStaff && typeof perms.staffUsername === 'string' && perms.staffUsername ? perms.staffUsername : s.studentNo,
        staffCode: s.studentNo,
        fullName: s.fullName,
        department: s.department,
        position: s.position,
        cohort: s.cohort,
        isActivated: Boolean(s.passwordHash),
        isLocked: Boolean(perms.isLocked),
        permissions: perms,
        updatedAt: s.updatedAt,
      };
    }),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

router.patch('/student-accounts/:id/permissions', requireAdmin, requireSuperAdmin, async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.student.findUnique({ where: { id }, select: { permissions: true } });
  if (!existing) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' });
    return;
  }
  const input = z.record(z.enum(STUDENT_PERMISSION_KEYS), z.boolean()).safeParse(req.body?.permissions);
  if (!input.success) {
    res.status(400).json({ success: false, message: 'Có quyền không hợp lệ' });
    return;
  }
  const existingPerms = (
    existing.permissions && typeof existing.permissions === 'object' ? existing.permissions : {}
  ) as Record<string, Prisma.InputJsonValue>;
  const mergedPermissions: Record<string, Prisma.InputJsonValue> = {
    ...(existingPerms.isLocked === true ? { isLocked: true } : {}),
    ...(typeof existingPerms.staffUsername === 'string' && existingPerms.staffUsername
      ? { staffUsername: existingPerms.staffUsername }
      : {}),
    ...studentSelfPermissions(input.data),
  };
  const updated = await prisma.student.update({
    where: { id },
    data: { permissions: mergedPermissions },
    select: { id: true, studentNo: true, fullName: true, permissions: true },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'STUDENT_PERMISSIONS_UPDATE',
    targetType: 'STUDENT',
    targetId: id,
    newValue: mergedPermissions,
  });
  res.json({ success: true, message: 'Đã cập nhật quyền cho tài khoản sinh viên', data: updated });
});

router.patch('/student-accounts/:id/lock', requireAdmin, requireSuperAdmin, async (req, res) => {
  const id = String(req.params.id);
  const isLocked = Boolean(req.body?.isLocked);
  const existing = await prisma.student.findUnique({
    where: { id },
    select: { id: true, studentNo: true, permissions: true },
  });
  if (!existing) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản sinh viên' });
    return;
  }
  const currentPerms = (existing.permissions as Record<string, boolean> | null) || {};
  const nextPerms = { ...currentPerms, isLocked };
  await prisma.student.update({
    where: { id },
    data: { permissions: nextPerms },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: isLocked ? 'STUDENT_ACCOUNT_LOCK' : 'STUDENT_ACCOUNT_UNLOCK',
    targetType: 'STUDENT',
    targetId: id,
    newValue: { isLocked },
  });
  res.json({
    success: true,
    message: isLocked ? `Đã khóa tài khoản ${existing.studentNo}` : `Đã mở khóa tài khoản ${existing.studentNo}`,
  });
});

router.post('/student-accounts/:id/reset-password', requireAdmin, requireSuperAdmin, async (req, res) => {
  const id = String(req.params.id);
  const updated = await prisma.student.update({
    where: { id },
    data: { passwordHash: null },
    select: { id: true, studentNo: true },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'STUDENT_PASSWORD_RESET',
    targetType: 'STUDENT',
    targetId: updated.id,
    newValue: { studentNo: updated.studentNo },
  });
  res.json({ success: true, message: 'Đã đặt lại mật khẩu sinh viên về mặc định (MSSV)' });
});

// ========================
// STUDENT AUTHENTICATION
// ========================

router.post('/student/login', async (req, res) => {
  const { studentNo, password } = req.body || {};
  if (!studentNo || !password) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập MSSV và mật khẩu' });
    return;
  }

  const norm = normalizeStudentNo(String(studentNo));
  const student = await prisma.student.findUnique({ where: { studentNoNormalized: norm } });
  if (!student) {
    res.status(401).json({ success: false, message: 'MSSV hoặc mật khẩu không đúng' });
    return;
  }

  if ((student.permissions as Record<string, unknown> | null)?.isLocked === true) {
    res.status(403).json({ success: false, message: 'Tài khoản sinh viên đang bị khóa. Vui lòng liên hệ quản trị viên.' });
    return;
  }

  const rawPw = String(password).trim();
  let valid = false;
  if (student.passwordHash) {
    valid = await bcrypt.compare(rawPw, student.passwordHash);
  } else {
    // First-time default password is student's MSSV (with or without dots)
    valid = rawPw === student.studentNoNormalized || rawPw === student.studentNo;
  }

  if (!valid) {
    res.status(401).json({ success: false, message: 'MSSV hoặc mật khẩu không đúng' });
    return;
  }

  const token = jwt.sign({ sub: student.id, studentNo: student.studentNo, role: 'STUDENT' }, getSessionSecret(), {
    algorithm: 'HS256',
    expiresIn: '24h',
  });

  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
  res.cookie(STUDENT_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  });

  res.json({
    success: true,
    student: {
      id: student.id,
      studentNo: student.studentNo,
      fullName: student.fullName,
      department: student.department,
      cohort: student.cohort,
      hasCustomPassword: Boolean(student.passwordHash),
    },
  });
});

router.post('/student/logout', (_req, res) => {
  const isProd = process.env.NODE_ENV === 'production';
  const cookieOpts = { httpOnly: true, secure: isProd, sameSite: 'lax' as const, path: '/' };
  res.clearCookie(SESSION_COOKIE_NAME, cookieOpts);
  res.clearCookie(STUDENT_COOKIE_NAME, cookieOpts);
  res.json({ success: true });
});

router.get('/student/me', async (req, res) => {
  const token = req.cookies?.[STUDENT_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập sinh viên' });
    return;
  }
  let payload: { sub: string; role: string };
  try {
    payload = jwt.verify(token, getSessionSecret(), { algorithms: ['HS256'] }) as { sub: string; role: string };
    if (payload.role !== 'STUDENT' || !payload.sub) throw new Error('Invalid role');
  } catch {
    res.status(401).json({ success: false, message: 'Phiên đăng nhập sinh viên đã hết hạn' });
    return;
  }

  const student = await prisma.student.findUnique({ where: { id: payload.sub } });
  if (!student || (student.permissions as Record<string, unknown> | null)?.isLocked === true) {
    res.status(401).json({ success: false, message: 'Không tìm thấy sinh viên' });
    return;
  }

  const volunteerLookupEnabled = await SettingsService.getBool(VOLUNTEER_LOOKUP_SETTING, true);
  const [volunteerRecords, registrations, shiftRegs] = await Promise.all([
    volunteerLookupEnabled
      ? prisma.volunteerRecord.findMany({
          where: { studentId: student.id, status: 'APPROVED' },
          orderBy: [{ activityDate: 'desc' }, { createdAt: 'desc' }],
        })
      : Promise.resolve([]),
    prisma.activityRegistration.findMany({
      where: { studentId: student.id },
      include: { activity: { select: { id: true, name: true, activityDate: true, volunteerDays: true, status: true } } },
      orderBy: { registrationTime: 'desc' },
    }),
    prisma.activityShiftRegistration.findMany({
      where: { studentId: student.id },
      include: { shift: true, activity: { select: { id: true, name: true, volunteerDays: true, status: true } } },
      orderBy: { registeredAt: 'desc' },
    }),
  ]);

  const totalVolunteerDays = Number(
    volunteerRecords.reduce((s, r) => s + Number(r.volunteerDays), 0).toFixed(2)
  );

  res.json({
    success: true,
    student: {
      id: student.id,
      studentNo: student.studentNo,
      fullName: student.fullName,
      department: student.department,
      cohort: student.cohort,
      hasRfid: Boolean(student.rfid),
      hasCustomPassword: Boolean(student.passwordHash),
    },
    volunteerLookupEnabled,
    totalVolunteerDays,
    volunteerRecords: volunteerRecords.map((r) => ({ ...r, volunteerDays: Number(r.volunteerDays) })),
    registrations: registrations.map((r) => ({
      ...r,
      activity: { ...r.activity, volunteerDays: Number(r.activity.volunteerDays) },
    })),
    shiftRegistrations: shiftRegs.map((sr) => ({
      id: sr.id,
      activityName: sr.activity.name,
      canCancel: sr.activity.status === 'REGISTRATION_OPEN',
      shiftDate: sr.shift.shiftDate,
      dayOfWeek: sr.shift.dayOfWeek,
      sessionLabel: sr.shift.sessionLabel,
      timeRange: sr.shift.timeRange,
    })),
  });
});

const studentChangePasswordSchema = z.object({
  currentPassword: z.string().trim().min(1, 'Vui lòng nhập mật khẩu hiện tại'),
  newPassword: z.string().trim().min(6, 'Mật khẩu mới phải có ít nhất 6 ký tự'),
});

router.post('/student/change-password', async (req, res) => {
  const token = req.cookies?.[STUDENT_COOKIE_NAME];
  if (!token) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    return;
  }
  const parsed = studentChangePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Mật khẩu không hợp lệ' });
    return;
  }
  const { currentPassword, newPassword } = parsed.data;
  if (newPassword === currentPassword) {
    res.status(400).json({ success: false, message: 'Mật khẩu mới phải khác mật khẩu hiện tại' });
    return;
  }
  let payload: { sub: string; role: string };
  try {
    payload = jwt.verify(token, getSessionSecret(), { algorithms: ['HS256'] }) as { sub: string; role: string };
    if (payload.role !== 'STUDENT' || !payload.sub) throw new Error('Invalid');
  } catch {
    res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ' });
    return;
  }

  const student = await prisma.student.findUnique({ where: { id: payload.sub } });
  if (!student) {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản sinh viên' });
    return;
  }

  if ((student.permissions as Record<string, unknown> | null)?.isLocked === true) {
    res.status(403).json({ success: false, message: 'Tài khoản sinh viên đang bị khóa. Vui lòng liên hệ quản trị viên.' });
    return;
  }

  const validCurrent = student.passwordHash
    ? await bcrypt.compare(currentPassword, student.passwordHash)
    : currentPassword === student.studentNoNormalized || currentPassword === student.studentNo;

  if (!validCurrent) {
    res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
    return;
  }
  if (newPassword === student.studentNo || newPassword === student.studentNoNormalized) {
    res.status(400).json({ success: false, message: 'Mật khẩu mới không được trùng với MSSV' });
    return;
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.student.update({ where: { id: payload.sub }, data: { passwordHash } });
  res.json({ success: true, message: 'Đã đổi mật khẩu sinh viên thành công' });
});

export default router;
