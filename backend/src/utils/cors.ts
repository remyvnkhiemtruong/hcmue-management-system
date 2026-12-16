const PROD_DEFAULT_ORIGINS = [
  'https://tinhnguyen.tmkhiem.id.vn',
  'https://tinhnguyen.tmkhiem.id.vn:8443',
  'https://160.191.242.238:8443',
];

const DEV_DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3001',
];

const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function parseValidOrigin(raw: string, isProduction: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (isProduction && LOCALHOST_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Returns a deduplicated, validated list of allowed CORS origins.
 * - Never permits wildcard '*' (unsafe with credentials: true)
 * - Omits localhost/loopback origins when NODE_ENV === 'production'
 */
export function getAllowedOrigins(): string[] {
  const isProduction = process.env.NODE_ENV === 'production';
  const baseDefaults = isProduction
    ? PROD_DEFAULT_ORIGINS
    : [...DEV_DEFAULT_ORIGINS, ...PROD_DEFAULT_ORIGINS];

  const envOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((entry) => parseValidOrigin(entry, isProduction))
    .filter((entry): entry is string => entry !== null);

  return Array.from(new Set([...baseDefaults, ...envOrigins]));
}

export function createCorsOriginValidator(): (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => void {
  const allowedOrigins = getAllowedOrigins();
  return (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  };
}
