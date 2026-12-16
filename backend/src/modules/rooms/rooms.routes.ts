import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../utils/prisma';
import { requireAccount, requireAdmin } from '../../middleware/auth.middleware';

const router = Router();

const bookingStatusSchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
});

function isSuperAdminAccount(admin: NonNullable<Request['admin']>): boolean {
  const role = (admin.role || '').toUpperCase();
  return (
    !admin.isDelegatedStudent &&
    role !== 'SINH_VIEN' &&
    (admin.username === 'admin' || role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'QUAN_TRI')
  );
}

function requireRoomAccess(req: Request, res: Response, next: NextFunction): void {
  const admin = req.admin;
  if (!admin) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    return;
  }
  if (isSuperAdminAccount(admin)) {
    next();
    return;
  }
  const perms = (admin.permissions || {}) as Record<string, boolean>;
  if (perms.canBookRoom === true || perms.canManageRooms === true) {
    next();
    return;
  }
  res.status(403).json({ success: false, message: 'Tài khoản không có quyền đăng ký mượn phòng' });
}

function requireRoomManager(req: Request, res: Response, next: NextFunction): void {
  const admin = req.admin;
  if (!admin) {
    res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    return;
  }
  const role = (admin.role || '').toUpperCase();
  if (admin.isDelegatedStudent || role === 'SINH_VIEN') {
    res.status(403).json({ success: false, message: 'Sinh viên chỉ có quyền đăng ký mượn phòng, không có quyền quản lý cơ sở & phòng' });
    return;
  }
  const isSuper = admin.username === 'admin' || role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'QUAN_TRI';
  const perms = (admin.permissions || {}) as Record<string, boolean>;
  if (!isSuper && !perms.canManageRooms) {
    res.status(403).json({ success: false, message: 'Bạn không có quyền quản lý cơ sở & phòng' });
    return;
  }
  next();
}

async function ensureInitialCatalog() {
  const count = await prisma.campus.count();
  if (count > 0) return;

  await prisma.campus.createMany({
    data: [
      { name: 'Cơ sở An Dương Vương', address: '280 An Dương Vương, phường Chợ Quán, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Lê Văn Sỹ', address: '222 Lê Văn Sỹ, phường Nhiêu Lộc, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Nơ Trang Long', address: 'A1 Nơ Trang Long, phường Bình Lợi Trung, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Lạc Long Quân (Ký túc xá)', address: '351A Lạc Long Quân, phường Hòa Bình, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Hai Bà Trưng (Viện Nghiên cứu Giáo dục)', address: '115 Hai Bà Trưng, phường Sài Gòn, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Thuận An (Trung tâm Giáo dục trẻ khuyết tật Thuận An)', address: 'B43, khu phố Bình Đức, phường Lái Thiêu, Thành phố Hồ Chí Minh' },
      { name: 'Cơ sở Nguyễn Tri Phương (Trung tâm Ngoại ngữ - Chi nhánh 3)', address: '223 Nguyễn Tri Phương, phường An Đông, Thành phố Hồ Chí Minh' },
      { name: 'Phân hiệu Long An', address: '934 Quốc lộ 1A, phường Khánh Hậu, tỉnh Tây Ninh' },
      { name: 'Phân hiệu Gia Lai', address: '126 Lê Thánh Tôn, phường Diên Hồng, tỉnh Gia Lai' },
    ],
    skipDuplicates: true,
  });
}

router.get('/catalog', requireAccount, requireRoomAccess, async (_req, res) => {
  await ensureInitialCatalog();
  const campuses = await prisma.campus.findMany({
    orderBy: { name: 'asc' },
    include: { rooms: { orderBy: { name: 'asc' } } },
  });
  res.json({ success: true, data: campuses });
});

router.post('/campuses', requireAdmin, requireRoomManager, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const address = req.body?.address ? String(req.body.address).trim() : null;
  if (!name) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập tên cơ sở' });
    return;
  }
  const created = await prisma.campus.create({ data: { name, address } });
  res.status(201).json({ success: true, data: created });
});

router.delete('/campuses/:id', requireAdmin, requireRoomManager, async (req, res) => {
  await prisma.campus.delete({ where: { id: String(req.params.id) } });
  res.json({ success: true, message: 'Đã xóa cơ sở' });
});

router.post('/catalog', requireAdmin, requireRoomManager, async (req, res) => {
  const { campusId, name, capacity } = req.body || {};
  if (!campusId || !name) {
    res.status(400).json({ success: false, message: 'Vui lòng chọn cơ sở và nhập tên phòng' });
    return;
  }
  const created = await prisma.room.create({
    data: { campusId: String(campusId), name: String(name).trim(), capacity: Number(capacity || 50) },
  });
  res.status(201).json({ success: true, data: created });
});

router.delete('/catalog/:id', requireAdmin, requireRoomManager, async (req, res) => {
  await prisma.room.delete({ where: { id: String(req.params.id) } });
  res.json({ success: true, message: 'Đã xóa phòng' });
});

router.get('/', requireAccount, requireRoomAccess, async (req, res) => {
  const campus = String(req.query.campus || '').trim();
  const unitName = String(req.query.unitName || '').trim();
  const fromDate = String(req.query.fromDate || '').trim();
  const toDate = String(req.query.toDate || '').trim();
  const studentNo = String(req.query.studentNo || '').trim();

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (fromDate) {
    const d = new Date(fromDate);
    if (!Number.isNaN(d.getTime())) dateFilter.gte = d;
  }
  if (toDate) {
    const d = new Date(toDate);
    if (!Number.isNaN(d.getTime())) {
      d.setHours(23, 59, 59, 999);
      dateFilter.lte = d;
    }
  }

  const bookings = await prisma.roomBooking.findMany({
    where: {
      ...(campus ? { campus } : {}),
      ...(unitName ? { unitName: { contains: unitName, mode: 'insensitive' } } : {}),
      ...(req.admin?.isDelegatedStudent ? { studentNo: req.admin.username } : studentNo ? { studentNo: { contains: studentNo, mode: 'insensitive' } } : {}),
      ...(Object.keys(dateFilter).length > 0 ? { bookingDate: dateFilter } : {}),
    },
    orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
    take: 200,
  });

  res.json({ success: true, data: bookings });
});

function extractStudentPhone(explicitPhone: unknown, requesterText: unknown, accountPhone?: string | null): string | null {
  const cleanCandidate = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) return null;
    if (/^[+0-9][0-9\s.-]{7,18}$/.test(trimmed)) return trimmed.slice(0, 20);
    return null;
  };

  const fromExplicit = cleanCandidate(explicitPhone);
  if (fromExplicit) return fromExplicit;

  if (typeof requesterText === 'string') {
    const match = requesterText.match(/(?:\+?84|0)(?:[\s.-]?\d){8,10}\b/);
    if (match) return match[0].trim().replace(/\s+/g, ' ').slice(0, 20);
  }

  return cleanCandidate(accountPhone);
}

router.post('/', requireAccount, requireRoomAccess, async (req, res) => {
  const { campus, roomName, bookingDate, startTime, endTime, unitName, requester, studentNo, purpose, phone } = req.body || {};
  const requesterProvided = req.admin?.isDelegatedStudent ? true : Boolean(requester && String(requester).trim());
  if (!campus || !roomName || !bookingDate || !startTime || !endTime || !requesterProvided || !purpose) {
    res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin đăng ký mượn phòng' });
    return;
  }

  const parsedBookingDate = new Date(bookingDate);
  if (Number.isNaN(parsedBookingDate.getTime())) {
    res.status(400).json({ success: false, message: 'Ngày mượn phòng không hợp lệ' });
    return;
  }

  let resolvedRequester: string;
  if (req.admin?.isDelegatedStudent) {
    const contactPhone = extractStudentPhone(phone, requester, req.admin.phone);
    resolvedRequester = contactPhone ? `${req.admin.fullName} (${contactPhone})` : req.admin.fullName;
  } else {
    resolvedRequester = String(requester).trim();
  }

  const created = await prisma.roomBooking.create({
    data: {
      campus: String(campus).trim(),
      roomName: String(roomName).trim(),
      bookingDate: parsedBookingDate,
      startTime: String(startTime).trim(),
      endTime: String(endTime).trim(),
      unitName: unitName ? String(unitName).trim() : null,
      requester: resolvedRequester,
      studentNo: req.admin?.isDelegatedStudent ? req.admin.username : studentNo ? String(studentNo).trim() : null,
      purpose: String(purpose).trim(),
      status: 'PENDING',
    },
  });

  res.status(201).json({ success: true, message: 'Đã gửi đăng ký mượn phòng thành công', data: created });
});

router.patch('/:id/status', requireAdmin, requireRoomManager, async (req, res) => {
  const parsed = bookingStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: 'Trạng thái duyệt phòng không hợp lệ (PENDING, APPROVED hoặc REJECTED)' });
    return;
  }
  const updated = await prisma.roomBooking.update({
    where: { id: String(req.params.id) },
    data: { status: parsed.data.status },
  });
  res.json({ success: true, data: updated });
});

router.delete('/:id', requireAdmin, requireRoomManager, async (req, res) => {
  await prisma.roomBooking.delete({ where: { id: String(req.params.id) } });
  res.json({ success: true, message: 'Đã xóa lịch mượn phòng' });
});

export default router;
