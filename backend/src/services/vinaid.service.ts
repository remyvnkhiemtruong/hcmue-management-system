export interface VinaIdResult {
  success: boolean;
  studentNo?: string;
  error?: string;
  httpStatus?: number;
}

const DEFAULT_NFC_API =
  process.env.VINAID_NFC_API || 'https://api.vinaid.vn:1443/public/getInternalCodeByCardNumber';
const DEFAULT_QR_API =
  process.env.VINAID_QR_API || 'https://api.vinaid.vn:1443/public/getInternalCodeByQrLink';
const DEFAULT_TIMEOUT_MS = Number(process.env.VINAID_TIMEOUT_MS || 8000);
const DEFAULT_MAX_RETRIES = Number(process.env.VINAID_MAX_RETRIES || 2);

async function postVinaId(
  url: string,
  name: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES
): Promise<VinaIdResult> {
  let lastError = 'VinaID API unavailable';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ name }),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        lastError = `VinaID HTTP ${response.status}`;
        if (response.status >= 500 && attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        return { success: false, error: lastError, httpStatus: response.status };
      }

      const data = (await response.json()) as Record<string, unknown>;
      if (data && data.success === true && typeof data.studentNo === 'string' && data.studentNo.trim() !== '') {
        return {
          success: true,
          studentNo: data.studentNo.trim(),
          httpStatus: response.status,
        };
      }

      return {
        success: false,
        error: typeof data?.message === 'string' ? data.message : 'VinaID did not return a valid studentNo',
        httpStatus: response.status,
      };
    } catch (err: unknown) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastError = isAbort ? 'VinaID API timeout' : `VinaID network error: ${err instanceof Error ? err.message : String(err)}`;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        continue;
      }
    }
  }

  return { success: false, error: lastError };
}

export class VinaIdService {
  static async lookupByCardUid(uid: string, timeoutMs?: number): Promise<VinaIdResult> {
    return postVinaId(DEFAULT_NFC_API, uid, timeoutMs);
  }

  static async lookupByQrParam(qrParam: string, timeoutMs?: number): Promise<VinaIdResult> {
    return postVinaId(DEFAULT_QR_API, qrParam, timeoutMs);
  }
}
