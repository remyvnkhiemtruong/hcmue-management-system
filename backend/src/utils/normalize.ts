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
  if (!value) return '';
  const clean = value.trim();
  if (clean.length <= 4) return '****';
  if (clean.length <= 8) {
    return `${clean.slice(0, 2)}${'*'.repeat(clean.length - 4)}${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}${'*'.repeat(Math.max(4, clean.length - 6))}${clean.slice(-2)}`;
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
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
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
