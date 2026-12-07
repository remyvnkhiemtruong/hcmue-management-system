import { Router } from 'express';
import crypto from 'crypto';
import { prisma } from '../../utils/prisma';
import { requireAdmin, requireAdminOrDevice, requireRealAdmin } from '../../middleware/auth.middleware';
import { sha256 } from '../../utils/normalize';
import { recordAuditLog } from '../../services/audit.service';

const router = Router();

router.get('/', requireAdmin, requireRealAdmin, async (_req, res) => {
  const devices = await prisma.device.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      currentSession: { select: { id: true, name: true, status: true } },
      _count: { select: { scanLogs: true } },
    },
  });
  res.json({ success: true, data: devices });
});

router.post('/pairing-code', requireAdmin, requireRealAdmin, async (req, res) => {
  const code = crypto.randomBytes(3).toString('hex').toUpperCase(); // 6-char code
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  const pairing = await prisma.devicePairingCode.create({
    data: {
      code,
      deviceName: req.body?.deviceName || null,
      expiresAt,
      createdBy: req.admin!.id,
    },
  });
  res.status(201).json({ success: true, code: pairing.code, expiresAt: pairing.expiresAt });
});

router.post('/pair', async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const name = String(req.body?.name || 'Thiết bị quét').trim();
  const deviceType = String(req.body?.deviceType || 'PC_BRIDGE');
  const platform = String(req.body?.platform || 'UNKNOWN');
  const capabilities = req.body?.capabilities || {};

  const pairing = await prisma.devicePairingCode.findUnique({ where: { code } });
  if (!pairing || pairing.usedAt || pairing.expiresAt < new Date()) {
    res.status(400).json({ success: false, message: 'Mã ghép nối không hợp lệ hoặc đã hết hạn' });
    return;
  }

  const rawToken = `hcmue_dev_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = sha256(rawToken);

  const device = await prisma.$transaction(async (tx) => {
    await tx.devicePairingCode.update({
      where: { id: pairing.id },
      data: { usedAt: new Date() },
    });
    return tx.device.create({
      data: {
        name: pairing.deviceName || name,
        deviceType,
        platform,
        capabilities,
        tokenHash,
        canUpdateRfid: true,
        isActive: true,
        lastSeen: new Date(),
      },
    });
  });

  res.status(201).json({
    success: true,
    deviceId: device.id,
    name: device.name,
    token: rawToken, // Returned ONLY once at pairing time
  });
});

router.post('/heartbeat', requireAdminOrDevice, async (req, res) => {
  if (req.device) {
    await prisma.device.update({
      where: { id: req.device.id },
      data: {
        lastSeen: new Date(),
        ...(req.body?.bridgeVersion ? { bridgeVersion: String(req.body.bridgeVersion) } : {}),
      },
    });
  }
  res.json({ success: true, serverTime: new Date().toISOString() });
});

router.patch('/:id', requireAdmin, requireRealAdmin, async (req, res) => {
  const { name, canUpdateRfid, currentSessionId, isActive } = req.body;
  const device = await prisma.device.update({
    where: { id: String(req.params.id) },
    data: {
      ...(name ? { name: String(name).trim() } : {}),
      ...(canUpdateRfid !== undefined ? { canUpdateRfid: Boolean(canUpdateRfid) } : {}),
      ...(currentSessionId !== undefined ? { currentSessionId: currentSessionId || null } : {}),
      ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
    },
  });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'DEVICE_UPDATE',
    targetType: 'DEVICE',
    targetId: device.id,
    newValue: { name, canUpdateRfid, currentSessionId, isActive },
  });
  res.json({ success: true, data: device });
});

router.delete('/:id', requireAdmin, requireRealAdmin, async (req, res) => {
  await prisma.device.delete({ where: { id: String(req.params.id) } });
  await recordAuditLog({
    adminId: req.admin!.id,
    action: 'DEVICE_DELETE',
    targetType: 'DEVICE',
    targetId: String(req.params.id),
  });
  res.json({ success: true, message: 'Đã thu hồi và xóa thiết bị' });
});

export default router;
