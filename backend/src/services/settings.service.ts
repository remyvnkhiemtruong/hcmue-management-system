import { prisma } from '../utils/prisma';

const cache = new Map<string, { value: string; expiresAt: number }>();
const TTL_MS = 15_000;

export const VOLUNTEER_LOOKUP_SETTING = 'VOLUNTEER_LOOKUP_ENABLED';

export class SettingsService {
  static async get(key: string, defaultValue = ''): Promise<string> {
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    const val = row?.value ?? defaultValue;
    cache.set(key, { value: val, expiresAt: Date.now() + TTL_MS });
    return val;
  }

  static async getBool(key: string, defaultValue = true): Promise<boolean> {
    const val = await this.get(key, String(defaultValue));
    return val.toLowerCase() === 'true' || val === '1';
  }

  static async getNumber(key: string, defaultValue = 0): Promise<number> {
    const val = await this.get(key, String(defaultValue));
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : defaultValue;
  }

  static async getAll(): Promise<Record<string, string>> {
    const rows = await prisma.systemSetting.findMany({ orderBy: { key: 'asc' } });
    const result: Record<string, string> = {};
    for (const r of rows) {
      result[r.key] = r.value;
      cache.set(r.key, { value: r.value, expiresAt: Date.now() + TTL_MS });
    }
    return result;
  }

  static async setMany(entries: Record<string, string>): Promise<void> {
    await prisma.$transaction(
      Object.entries(entries).map(([key, value]) =>
        prisma.systemSetting.upsert({
          where: { key },
          update: { value: String(value) },
          create: { key, value: String(value) },
        })
      )
    );
    for (const [key, value] of Object.entries(entries)) {
      cache.set(key, { value: String(value), expiresAt: Date.now() + TTL_MS });
    }
  }
}
