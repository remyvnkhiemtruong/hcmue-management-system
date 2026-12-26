import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../utils/prisma';
import { sha256 } from '../utils/normalize';

export const STAFF_PERSON_TYPES = ['CAN_BO', 'GIANG_VIEN_CBNV'] as const;

export function isStaffPersonType(personType?: string | null): boolean {
  const upper = String(personType || '').toUpperCase();
  return upper === 'CAN_BO' || upper === 'GIANG_VIEN_CBNV';
}

export interface AuthAdmin {
  id: string;
  username: string;
  role: string;
  permissions?: Record<string, boolean> | null;
  fullName: string;
  staffCode?: string | null;
  position?: string | null;
  department?: string | null;
  email?: string | null;
  phone?: string | null;
  mustChangePassword: boolean;
  isDelegatedStudent?: boolean;
  isStudentTableAccount?: boolean;
}

export const STUDENT_PERMISSION_KEYS = [
  'canBookRoom', 'canCreateActivity', 'canManageAttendance', 'canManageVolunteer',
] as const;

export function studentSelfPermissions(perms: unknown): Record<string, boolean> {
  const values = perms && typeof perms === 'object' ? perms as Record<string, unknown> : {};
  return Object.fromEntries(STUDENT_PERMISSION_KEYS.filter((key) => values[key] === true).map((key) => [key, true]));
}

export interface AuthDevice {
  id: string;
  name: string;
  deviceType: string;
  platform: string | null;
  canUpdateRfid: boolean;
  currentSessionId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthAdmin;
      device?: AuthDevice;
    }
  }
}

export const SESSION_COOKIE_NAME = 'hcmue_session';

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === 'production') throw new Error('SESSION_SECRET must be configured');
    return 'dev-insecure-session-secret-change-in-production';
  }
  return secret;
}

export function signAdminToken(admin: { id: string; username: string; role?: string }): string {
  const tokenRole = admin.role === 'DELEGATED_STUDENT' ? 'DELEGATED_STUDENT' : 'ADMIN';
  return jwt.sign({ sub: admin.id, username: admin.username, role: tokenRole }, getSessionSecret(), {
    algorithm: 'HS256',
    expiresIn: '12h',
  });
}

export function verifyAdminToken(token: string): { sub: string; username: string; role: string } | null {
  try {
    const payload = jwt.verify(token, getSessionSecret(), { algorithms: ['HS256'] }) as {
      sub: string;
      username: string;
      role: string;
    };
    if (payload && (payload.role === 'ADMIN' || payload.role === 'DELEGATED_STUDENT') && payload.sub) {
      return payload;
    }
    return null;
  } catch {
    return null;
  }
}

export async function getSignedInStudent(req: Request) {
  const studentToken = req.cookies?.hcmue_student_session;
  const delegatedToken = req.cookies?.[SESSION_COOKIE_NAME];
  let id: string | undefined;
  try {
    if (studentToken) {
      const payload = jwt.verify(studentToken, getSessionSecret(), { algorithms: ['HS256'] }) as {
        sub?: string;
        role?: string;
      };
      if (payload.role === 'STUDENT') id = payload.sub;
    } else if (delegatedToken) {
      const payload = verifyAdminToken(delegatedToken);
      if (payload?.role === 'DELEGATED_STUDENT') id = payload.sub;
    }
  } catch {
    return null;
  }
  if (!id) return null;
  const student = await prisma.student.findUnique({
    where: { id }, select: { id: true, studentNoNormalized: true, permissions: true },
  });
  if (!student || (student.permissions as Record<string, unknown> | null)?.isLocked === true) return null;
  return student;
}

export async function requireAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token =
    req.cookies?.[SESSION_COOKIE_NAME] ||
    (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined);

  if (!token) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập quản trị viên' });
    return;
  }

  const payload = verifyAdminToken(token);
  if (!payload) {
    res.status(401).json({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn' });
    return;
  }

  if (payload.role === 'DELEGATED_STUDENT') {
    const student = await prisma.student.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        personType: true,
        studentNo: true,
        studentNoNormalized: true,
        fullName: true,
        department: true,
        position: true,
        email: true,
        phone: true,
        permissions: true,
        passwordHash: true,
      },
    });
    if (!student) {
      res.status(401).json({ success: false, message: 'Không tìm thấy tài khoản' });
      return;
    }
    const rawStudentPerms = (student.permissions as Record<string, unknown>) || {};
    if (rawStudentPerms.isLocked === true) {
      res.status(401).json({ success: false, message: 'Tài khoản đang bị khóa' });
      return;
    }
    const safeStudentPerms = studentSelfPermissions(rawStudentPerms);
    const staffAccount = isStaffPersonType(student.personType);
    const staffUname =
      staffAccount && typeof rawStudentPerms.staffUsername === 'string' && rawStudentPerms.staffUsername.trim()
        ? rawStudentPerms.staffUsername.trim()
        : student.studentNo;
    req.admin = {
      id: student.id,
      username: staffAccount ? staffUname : student.studentNo,
      role: staffAccount ? 'CAN_BO' : 'SINH_VIEN',
      permissions: safeStudentPerms,
      fullName: student.fullName,
      staffCode: student.studentNo,
      position: student.position || null,
      department: student.department,
      email: staffAccount ? student.email || null : student.email || `${student.studentNoNormalized.toLowerCase()}@student.hcmue.edu.vn`,
      phone: student.phone || null,
      mustChangePassword: !student.passwordHash,
      isDelegatedStudent: !staffAccount,
      isStudentTableAccount: true,
    };
    next();
    return;
  }

  const admin = await prisma.admin.findUnique({
    where: { id: payload.sub },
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
      isActive: true,
      mustChangePassword: true,
    },
  });

  if (!admin || !admin.isActive) {
    res.status(401).json({ success: false, message: 'Tài khoản quản trị không hoạt động' });
    return;
  }

  req.admin = {
    id: admin.id,
    username: admin.username,
    role: admin.role || 'ADMIN',
    permissions: (admin.permissions as Record<string, boolean> | null) || null,
    fullName: admin.fullName,
    staffCode: admin.staffCode,
    position: admin.position,
    department: admin.department,
    email: admin.email,
    phone: admin.phone,
    mustChangePassword: admin.mustChangePassword,
  };
  next();
}

export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  await requireAccount(req, res, () => requireRealAdmin(req, res, next));
}

function isSuperAdmin(admin: AuthAdmin): boolean {
  return admin.username === 'admin' || ['ADMIN', 'SUPER_ADMIN', 'QUAN_TRI'].includes(admin.role.toUpperCase());
}

export function requirePermission(...keys: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const admin = req.admin;
    const explicitlyGranted = keys.some((key) => admin?.permissions?.[key] === true);
    if (admin && (explicitlyGranted || (!admin.isDelegatedStudent && admin.role !== 'SINH_VIEN' && isSuperAdmin(admin)))) {
      next();
      return;
    }
    res.status(403).json({ success: false, message: 'Tài khoản không có quyền thực hiện thao tác này' });
  };
}

export async function requirePortalAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (await getSignedInStudent(req)) {
    next();
    return;
  }
  await requireAdmin(req, res, next);
}

export function requirePermissionOrDevice(...keys: string[]) {
  const checkAdmin = requirePermission(...keys);
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.device) return next();
    checkAdmin(req, res, next);
  };
}

export function requireRealAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.admin || req.admin.isDelegatedStudent || req.admin.role.toUpperCase() === 'SINH_VIEN') {
    res.status(403).json({ success: false, message: 'Chỉ quản trị viên mới có quyền thực hiện thao tác này' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  const admin = req.admin;
  if (!admin) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập quản trị viên' });
    return;
  }
  if (admin.isDelegatedStudent || !isSuperAdmin(admin)) {
    res.status(403).json({ success: false, message: 'Chỉ Quản trị viên cấp cao mới có quyền thực hiện thao tác này' });
    return;
  }
  next();
}

export function requireAdminOrDevice(req: Request, res: Response, next: NextFunction): Promise<void> {
  return authenticateDeviceOrAccount(req, res, next, requireAdmin);
}

export function requireScopedAccountOrDevice(req: Request, res: Response, next: NextFunction): Promise<void> {
  return authenticateDeviceOrAccount(req, res, next, requireAccount);
}

async function authenticateDeviceOrAccount(req: Request, res: Response, next: NextFunction, fallback: typeof requireAccount): Promise<void> {
  // 1. Check Device Token header
  const deviceToken = req.headers['x-device-token'] as string | undefined;
  if (deviceToken) {
    const tokenHash = sha256(deviceToken.trim());
    const device = await prisma.device.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        name: true,
        deviceType: true,
        platform: true,
        canUpdateRfid: true,
        currentSessionId: true,
        isActive: true,
      },
    });
    if (!device || !device.isActive) {
      res.status(401).json({ success: false, message: 'Thiết bị chưa được cấp quyền hoặc đã bị thu hồi' });
      return;
    }
    req.device = {
      id: device.id,
      name: device.name,
      deviceType: device.deviceType,
      platform: device.platform,
      canUpdateRfid: device.canUpdateRfid,
      currentSessionId: device.currentSessionId,
    };
    await prisma.device.update({
      where: { id: device.id },
      data: { lastSeen: new Date() },
    });
    next();
    return;
  }

  // 2. Fallback to Admin session
  await fallback(req, res, next);
}
