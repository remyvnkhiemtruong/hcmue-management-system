import { VinaIdService } from './vinaid.service';

export interface ParsedQrResult {
  type: 'DIRECT_MSSV' | 'BASE64_MSSV' | 'VINAID_URL' | 'FIXED_QR' | 'INVALID';
  studentNo?: string;
  source?: 'QR_DIRECT' | 'QR_BASE64' | 'VINAID_API' | 'QR_FIXED';
  rawParam?: string;
  error?: string;
}

/**
 * Parse QR content strictly following usb_qr.py logic (without legacy wifiQr feature):
 * 1. Split by '-' -> if length >= 5, take index 4 -> URL decode -> Base64 decode -> UTF-8
 * 2. If URL with '?q=' -> safely parse URL, extract 'q' param once -> call VinaID getInternalCodeByQrLink
 * 3. If single token without '-' and looks like MSSV -> direct MSSV
 * 4. Otherwise, return FIXED_QR candidate for database qr_cards lookup
 */
export async function parseQrContent(
  rawInput: string,
  options?: { skipVinaId?: boolean }
): Promise<ParsedQrResult> {
  const input = String(rawInput ?? '').trim();
  if (!input) {
    return { type: 'INVALID', error: 'Nội dung QR trống' };
  }

  // Never allow legacy wifiQr trigger
  if (input.toLowerCase() === 'vinaidwifi') {
    return { type: 'INVALID', error: 'Mã QR không hợp lệ' };
  }

  // 1. Check dash-separated Base64 format (from usb_qr.py lines 119-126)
  const dashParts = input.split('-');
  if (dashParts.length >= 5 && !input.includes('?q=')) {
    try {
      const part4 = decodeURIComponent(dashParts[4]);
      const decoded = Buffer.from(part4, 'base64').toString('utf-8').trim();
      if (decoded && /^[0-9A-Za-z.]{6,20}$/.test(decoded)) {
        return {
          type: 'BASE64_MSSV',
          studentNo: decoded,
          source: 'QR_BASE64',
        };
      }
    } catch {
      // Fall through to other parsers
    }
  }

  // 2. Check URL with ?q= parameter (from usb_qr.py lines 134-143)
  if (input.includes('?q=') || input.includes('&q=')) {
    try {
      const url = new URL(input.startsWith('http') ? input : `https://placeholder.local/${input.replace(/^\//, '')}`);
      const qParam = url.searchParams.get('q');
      if (!qParam || qParam.trim() === '') {
        return { type: 'INVALID', error: 'Tham số q trong QR không hợp lệ' };
      }
      if (options?.skipVinaId) {
        return { type: 'VINAID_URL', rawParam: qParam, source: 'VINAID_API' };
      }
      // Note: URL.searchParams.get() already URL-decodes once; do NOT decode twice
      const vinaRes = await VinaIdService.lookupByQrParam(qParam);
      if (vinaRes.success && vinaRes.studentNo) {
        return {
          type: 'VINAID_URL',
          studentNo: vinaRes.studentNo,
          source: 'VINAID_API',
          rawParam: qParam,
        };
      }
      return {
        type: 'INVALID',
        error: vinaRes.error || 'Không thể tra cứu mã QR qua VinaID',
      };
    } catch {
      return { type: 'INVALID', error: 'Định dạng URL QR không hợp lệ' };
    }
  }

  // 3. Direct MSSV (e.g. 48.01.104.001 or 4801104001)
  if (/^[0-9]{2}(\.[0-9]{2}\.[0-9]{3}\.[0-9]{3}|[0-9]{8,10})$/.test(input)) {
    return {
      type: 'DIRECT_MSSV',
      studentNo: input,
      source: 'QR_DIRECT',
    };
  }

  // 4. Candidate for fixed QR/Barcode in database
  return {
    type: 'FIXED_QR',
    rawParam: input,
    source: 'QR_FIXED',
  };
}
