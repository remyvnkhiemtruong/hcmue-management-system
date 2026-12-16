export interface PaginationResult {
  page: number;
  limit: number;
  skip: number;
}

export interface PaginationDefaults {
  page?: number;
  limit?: number;
  maxLimit?: number;
}

/**
 * Safely parse page & limit query params, guarding against NaN, Infinity, floats, zero, and negative values.
 */
export function parsePagination(
  query: { page?: unknown; limit?: unknown },
  defaults: PaginationDefaults = {}
): PaginationResult {
  const defaultPage = defaults.page ?? 1;
  const defaultLimit = defaults.limit ?? 25;
  const maxLimit = defaults.maxLimit ?? 100;

  const MAX_PAGE = 100000;
  const rawPage = Number(query.page);
  const page =
    Number.isFinite(rawPage) && rawPage >= 1
      ? Math.min(MAX_PAGE, Math.floor(rawPage))
      : defaultPage;

  const rawLimit = Number(query.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(maxLimit, Math.floor(rawLimit))
      : defaultLimit;

  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Safely parse a standalone limit query parameter, guarding against NaN, Infinity, zero, and negative values.
 */
export function parseLimit(raw: unknown, defaultLimit = 50, maxLimit = 200): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return defaultLimit;
  return Math.min(maxLimit, Math.floor(parsed));
}
