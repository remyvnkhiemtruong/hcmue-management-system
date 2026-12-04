import { describe, it, expect } from 'vitest';
import {
  isValidRfidUid,
  maskIdentifier,
  normalizeRfidUid,
  normalizeStudentNo,
  normalizeVietnamese,
  sanitizeSpreadsheetCell,
} from '../src/utils/normalize';
import { parseQrContent } from '../src/services/qr.service';

describe('HCMUE MS Core Normalization & Security', () => {
  it('preserves leading zeros and normalizes RFID UID to uppercase hex', () => {
    expect(normalizeRfidUid('00:fe:12:34:56:78:a3')).toBe('00FE12345678A3');
    expect(normalizeRfidUid(' 04 aa bb cc dd 11 22 ')).toBe('04AABBCCDD1122');
    expect(isValidRfidUid('00FE12345678A3')).toBe(true);
    expect(isValidRfidUid('INVALID-UID!')).toBe(false);
  });

  it('normalizes MSSV across dotted and non-dotted formats', () => {
    expect(normalizeStudentNo('43.01.612.132')).toBe('4301612132');
    expect(normalizeStudentNo('4301612132')).toBe('4301612132');
    expect(normalizeStudentNo(' 50.01.104.005 ')).toBe('5001104005');
  });

  it('normalizes Vietnamese names for accent-insensitive search', () => {
    expect(normalizeVietnamese('Đỗ Hoài Nam')).toBe('do hoai nam');
    expect(normalizeVietnamese('Nguyễn Bách')).toBe('nguyen bach');
  });

  it('masks sensitive identifiers for non-admin displays', () => {
    expect(maskIdentifier('04FFEEDDCC3344')).toBe('04FF********44');
  });

  it('neutralizes Excel/CSV formula injection', () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0')).toBe('\'=CMD|"/C calc"!A0');
    expect(sanitizeSpreadsheetCell('+1234')).toBe("'+1234");
    expect(sanitizeSpreadsheetCell('Nguyễn Văn A')).toBe('Nguyễn Văn A');
  });
});

describe('QR Code Parser (matching usb_qr.py without legacy wifiQr)', () => {
  it('blocks legacy vinaidwifi QR command', async () => {
    const res = await parseQrContent('vinaidwifi', { skipVinaId: true });
    expect(res.type).toBe('INVALID');
  });

  it('parses direct MSSV QR', async () => {
    const res = await parseQrContent('50.01.104.005', { skipVinaId: true });
    expect(res.type).toBe('DIRECT_MSSV');
    expect(res.studentNo).toBe('50.01.104.005');
  });

  it('parses Base64 dash-separated QR (index 4)', async () => {
    const encoded = Buffer.from('50.01.104.143', 'utf-8').toString('base64');
    const qr = `HCMUE-CARD-V1-2026-${encodeURIComponent(encoded)}`;
    const res = await parseQrContent(qr, { skipVinaId: true });
    expect(res.type).toBe('BASE64_MSSV');
    expect(res.studentNo).toBe('50.01.104.143');
  });

  it('extracts q parameter from URL safely without double-decoding', async () => {
    const res = await parseQrContent('https://vinaid.vn/qr?q=abc%2B123', { skipVinaId: true });
    expect(res.type).toBe('VINAID_URL');
    expect(res.rawParam).toBe('abc+123');
  });
});
