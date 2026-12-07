import { Router } from 'express';
import { Prisma, RfidUpdateType } from '@prisma/client';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireRealAdmin } from '../../middleware/auth.middleware';
import { ExportService } from '../export/export.service';

const router = Router();
router.use(requireAdmin, requireRealAdmin);

router.get('/history', requireAdmin, async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
  const search = String(req.query.search || '').trim();
  const updateType = String(req.query.updateType || '').trim();
  const status = String(req.query.status || '').trim();

  const where: Prisma.RfidUpdateLogWhereInput = {};
  if (search) {
    where.OR = [
      { studentNo: { contains: search, mode: 'insensitive' } },
      { oldRfid: { contains: search.toUpperCase() } },
      { newRfid: { contains: search.toUpperCase() } },
      { student: { fullName: { contains: search, mode: 'insensitive' } } },
    ];
  }
  if (updateType && Object.values(RfidUpdateType).includes(updateType as RfidUpdateType)) {
    where.updateType = updateType as RfidUpdateType;
  }
  if (status) where.status = status;

  const [total, data] = await Promise.all([
    prisma.rfidUpdateLog.count({ where }),
    prisma.rfidUpdateLog.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        student: { select: { fullName: true, department: true, cohort: true } },
        device: { select: { id: true, name: true } },
        admin: { select: { username: true, fullName: true } },
      },
    }),
  ]);

  res.json({
    success: true,
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

router.get('/conflicts', requireAdmin, async (_req, res) => {
  const conflicts = await prisma.rfidUpdateLog.findMany({
    where: { status: 'CONFLICT' },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      student: { select: { fullName: true, department: true, cohort: true } },
      device: { select: { id: true, name: true } },
    },
  });
  res.json({ success: true, data: conflicts });
});

router.get('/history/export', requireAdmin, async (_req, res) => {
  const buffer = await ExportService.exportRfidHistory();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="lich-su-cap-nhat-rfid.xlsx"');
  res.send(buffer);
});

export default router;
