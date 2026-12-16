import crypto from 'crypto';

/**
 * Normalize Vietnamese text for accent-insensitive search
 */
export function normalizeVietnamese(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/**
 * Normalize Student Number (MSSV) for matching across dotted (43.01.612.132)
 * and non-dotted (4301612132) formats, preserving leading zeros.
 */
export function normalizeStudentNo(studentNo: string): string {
  return String(studentNo ?? '')
    .trim()
    .replace(/\./g, '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

/**
 * Normalize NFC/RFID UID according to read_nfc.py:
 * - Hexadecimal uppercase
 * - Remove spaces and colons
 * - Preserve leading zeros
 * - Do NOT reverse byte order or convert decimal to hex
 */
export function normalizeRfidUid(uid: string): string {
  return String(uid ?? '')
    .trim()
    .replace(/[\s:-]/g, '')
    .toUpperCase();
}

/**
 * Validate normalized RFID UID (hexadecimal, 8 to 20 chars typical for ISO 14443A/B/15693)
 */
export function isValidRfidUid(uid: string): boolean {
  const normalized = normalizeRfidUid(uid);
  return /^[0-9A-F]{6,24}$/.test(normalized);
}

/**
 * Mask RFID or sensitive identifier for non-admin displays and scan logs
 */
export function maskIdentifier(value: string | null | undefined): string {
  const text = value?.trim() || '';
  if (text.length <= 6) return '*'.repeat(text.length);
  return text.slice(0, 4) + '*'.repeat(text.length - 6) + text.slice(-2);
}

/**
 * SHA-256 hash helper (for QR cards, device tokens)
 */
export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/**
 * Neutralize Excel/CSV formula injection
 */
export function sanitizeSpreadsheetCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^\s*[=+\-@]|^[\t\r\n]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Parse and standardize Date of Birth to DD/MM/YYYY.
 * Accepts DD/MM/YYYY, D/M/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, or YYYY-MM-DD HH:mm:ss.
 */
export function parseDobToVN(raw: string | null | undefined): { ok: boolean; value: string | null } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: null };

  let day = 0;
  let month = 0;
  let year = 0;

  // ISO / SQL datetime: YYYY-MM-DD or YYYY-MM-DD HH:mm:ss or YYYY-MM-DDTHH:mm:ss...
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    // VN format: D/M/YYYY, DD-MM-YYYY, DD.MM.YYYY
    const vnMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (!vnMatch) return { ok: false, value: null };
    day = Number(vnMatch[1]);
    month = Number(vnMatch[2]);
    year = Number(vnMatch[3]);
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { ok: false, value: null };
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return { ok: false, value: null };
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return { ok: true, value: `${dd}/${mm}/${year}` };
}

/**
 * Format Date in Asia/Ho_Chi_Minh timezone as DD/MM/YYYY HH:mm:ss
 */
export function formatDateTimeVN(date: Date | string | null | undefined): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

export function formatDateVN(date: Date | string | null | undefined): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('day')}/${get('month')}/${get('year')}`;
}
