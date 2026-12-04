import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const prisma = new PrismaClient();

const DEFAULT_SETTINGS: Record<string, string> = {
  SYSTEM_NAME: 'HCMUE Management System',
  SYSTEM_SHORT_NAME: 'HCMUE MS',
  AUTO_REGISTER_RFID: process.env.AUTO_REGISTER_RFID || 'true',
  AUTO_REPLACE_RFID: process.env.AUTO_REPLACE_RFID || 'true',
  VERIFY_REPLACED_RFID_POLICY: 'ALLOW_AFTER_VINAID_VERIFY',
  SCAN_DEBOUNCE_MS: process.env.SCAN_DEBOUNCE_MS || '3000',
  RESULT_DISPLAY_MS: process.env.RESULT_DISPLAY_MS || '5000',
  VINAID_TIMEOUT_MS: process.env.VINAID_TIMEOUT_MS || '8000',
  DEFAULT_ATTENDANCE_MODE: 'SINGLE_ROUND',
  DEFAULT_ATTENDANCE_ROUNDS: '1',
  VOLUNTEER_TARGET_DAYS: '0',
  TIMEZONE: process.env.TZ || 'Asia/Ho_Chi_Minh',
  SCAN_SOUND_ENABLED: 'true',
  THEME_DEFAULT: 'light',
  LOG_RETENTION_DAYS: '90',
  GOOGLE_RFID_SPREADSHEET_ID:
    process.env.GOOGLE_RFID_SPREADSHEET_ID || '1nFp_yQ2FTpj0cROyywAAM0FnJP0uZWaujs45qxjtGEs',
  GOOGLE_RFID_SHEET_NAME: process.env.GOOGLE_RFID_SHEET_NAME || 'Danhsach',
  GOOGLE_VOLUNTEER_SPREADSHEET_ID:
    process.env.GOOGLE_VOLUNTEER_SPREADSHEET_ID || '1t0cB30rrncARJDqMxByf-OQKsTRQWcWbzlygY05ixlY',
};

async function main() {
  const username = process.env.ADMIN_USERNAME || 'admin';
  const existingAdmin = await prisma.admin.findUnique({ where: { username } });

  if (!existingAdmin) {
    let rawPassword = process.env.ADMIN_PASSWORD;
    let generated = false;
    if (!rawPassword || rawPassword.trim() === '' || rawPassword === 'CHANGE_ME_STRONG_ADMIN_PASSWORD') {
      rawPassword = crypto.randomBytes(12).toString('base64url');
      generated = true;
    }

    const passwordHash = await bcrypt.hash(rawPassword, 12);
    await prisma.admin.create({
      data: {
        username,
        passwordHash,
        fullName: 'Quản trị viên HCMUE',
        isActive: true,
        mustChangePassword: true,
      },
    });

    if (generated) {
      console.log('==========================================================');
      console.log(`[HCMUE MS] Created default Admin account: ${username}`);
      console.log(`[HCMUE MS] One-time initial password: ${rawPassword}`);
      console.log('[HCMUE MS] Please change this password immediately on first login.');
      console.log('==========================================================');
    } else {
      console.log(`[HCMUE MS] Created default Admin account: ${username} (from ADMIN_PASSWORD env)`);
    }
  } else {
    console.log(`[HCMUE MS] Admin account '${username}' already exists. Skipping password reset.`);
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await prisma.systemSetting.upsert({
      where: { key },
      update: {},
      create: { key, value },
    });
  }

  console.log('[HCMUE MS] System settings initialized.');
}

main()
  .catch((err) => {
    console.error('[HCMUE MS] Seed error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
