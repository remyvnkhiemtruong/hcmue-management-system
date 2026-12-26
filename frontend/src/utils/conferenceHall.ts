export type DelegateRole = 'VIP' | 'SPEAKER' | 'DELEGATE' | 'ORGANIZER' | 'OBSERVER';

export interface ConferenceSettings {
  welcomeTitle?: string;
  welcomeSubtitle?: string;
  stageLabel?: string;
  enablePublicSeatLookup?: boolean;
  allowWalkIn?: boolean;
  trackMaterials?: boolean;
  showLookupQrOnLive?: boolean;
}

export interface HallSeatRowConfig {
  row: string;
  label?: string;
  zone?: 'VIP' | 'STAFF' | 'STUDENT' | 'GUEST' | string;
  /** Number of physical seats in each wing/block, e.g. [6, 6] (2 wings) or [5, 8, 5] (3 blocks) */
  blocks: number[];
  startNum?: number;
  disabledSeats?: string[];
}

export interface HallSectionConfig {
  id: string;
  name: string;
  wingLabels?: string[];
  aisleLabels?: string[];
  rows: HallSeatRowConfig[];
}

export interface SeatMapConfig {
  version: 1;
  presetName?: string;
  stageLabel?: string;
  sections: HallSectionConfig[];
}

export interface SeatSlot {
  seatCode: string;
  row: string;
  num: number;
  blockIndex: number;
  zone?: string;
  disabled?: boolean;
}

export const DELEGATE_ROLE_META: Record<
  DelegateRole,
  { label: string; short: string; badgeClass: string; darkBadgeClass: string; priority: number }
> = {
  VIP: {
    label: 'VIP / Đoàn Chủ tọa',
    short: 'VIP',
    badgeClass: 'bg-amber-100 text-amber-800 border border-amber-300',
    darkBadgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-400/50',
    priority: 0,
  },
  SPEAKER: {
    label: 'Khách mời / Báo cáo viên',
    short: 'Khách mời',
    badgeClass: 'bg-purple-100 text-purple-800 border border-purple-200',
    darkBadgeClass: 'bg-purple-500/20 text-purple-300 border border-purple-400/40',
    priority: 1,
  },
  DELEGATE: {
    label: 'Đại biểu chính thức',
    short: 'Đại biểu',
    badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
    darkBadgeClass: 'bg-slate-700/60 text-slate-200 border border-slate-600',
    priority: 2,
  },
  ORGANIZER: {
    label: 'Ban tổ chức / Điều phối',
    short: 'BTC',
    badgeClass: 'bg-teal-100 text-teal-800 border border-teal-200',
    darkBadgeClass: 'bg-teal-500/20 text-teal-300 border border-teal-400/40',
    priority: 3,
  },
  OBSERVER: {
    label: 'Khách tham dự',
    short: 'Tham dự',
    badgeClass: 'bg-sky-50 text-sky-700 border border-sky-200',
    darkBadgeClass: 'bg-sky-500/20 text-sky-300 border border-sky-400/40',
    priority: 4,
  },
};

export function normalizeDelegateRole(role?: string | null): DelegateRole {
  const u = String(role || 'DELEGATE').trim().toUpperCase();
  if (u === 'VIP' || u === 'SPEAKER' || u === 'DELEGATE' || u === 'ORGANIZER' || u === 'OBSERVER') return u;
  return 'DELEGATE';
}

export function isStaffType(personType?: string | null): boolean {
  const u = String(personType || '').toUpperCase();
  return u === 'CAN_BO' || u === 'GIANG_VIEN_CBNV';
}

export function rowLetterToIndex(letter: string): number {
  const clean = letter.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    idx = idx * 26 + (clean.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export function indexToRowLetter(idx: number): string {
  let n = Math.max(0, idx);
  let res = '';
  do {
    res = String.fromCharCode(65 + (n % 26)) + res;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return res;
}

export function splitSeatRow(seatCode: string): { row: string; num: number; raw: string } {
  const clean = seatCode.trim().toUpperCase();
  const m = clean.match(/^([A-Z]+)[-\s]?(\d+)$/);
  if (m) return { row: m[1], num: Number(m[2]), raw: clean };
  return { row: clean.slice(0, 1) || '#', num: 9999, raw: clean };
}

export function compareSeatRows(a: string, b: string): number {
  const isAlphaA = /^[A-Z]+$/.test(a);
  const isAlphaB = /^[A-Z]+$/.test(b);
  if (isAlphaA && isAlphaB) {
    if (a.length !== b.length) return a.length - b.length;
    return a.localeCompare(b, 'en');
  }
  return a.localeCompare(b, 'en', { numeric: true });
}

export function getShortDisplayName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 2) return name.trim();
  return `${parts[parts.length - 2][0]}. ${parts[parts.length - 1]}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ĐB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatSeatCode(row: string, num: number): string {
  return `${row.trim().toUpperCase()}${String(num).padStart(2, '0')}`;
}

/** Generate physical seat slots for a single configured row */
export function expandRowSlots(rowCfg: HallSeatRowConfig): SeatSlot[][] {
  const disabledSet = new Set((rowCfg.disabledSeats || []).map((s) => s.trim().toUpperCase()));
  let num = Math.max(1, rowCfg.startNum || 1);
  return rowCfg.blocks.map((count, blockIndex) => {
    const slots: SeatSlot[] = [];
    for (let i = 0; i < Math.max(0, count); i++) {
      const seatCode = formatSeatCode(rowCfg.row, num);
      slots.push({
        seatCode,
        row: rowCfg.row.toUpperCase(),
        num,
        blockIndex,
        zone: rowCfg.zone,
        disabled: disabledSet.has(seatCode),
      });
      num++;
    }
    return slots;
  });
}

/** Flatten all non-disabled physical seat codes in natural hall order (great for auto-assign!) */
export function listPhysicalSeatCodes(config: SeatMapConfig | null | undefined): Array<{
  seatCode: string;
  sectionName: string;
  row: string;
  zone?: string;
}> {
  if (!config || !Array.isArray(config.sections)) return [];
  const out: Array<{ seatCode: string; sectionName: string; row: string; zone?: string }> = [];
  for (const sec of config.sections) {
    for (const r of sec.rows || []) {
      const blocks = expandRowSlots(r);
      for (const blk of blocks) {
        for (const slot of blk) {
          if (!slot.disabled) {
            out.push({ seatCode: slot.seatCode, sectionName: sec.name, row: slot.row, zone: slot.zone });
          }
        }
      }
    }
  }
  return out;
}

/** Locate section/wing info for a seatCode (used in Delegate Lookup & tooltips) */
export function describeSeatLocation(
  seatCode: string | null | undefined,
  config?: SeatMapConfig | null
): { sectionName: string; wingLabel: string; rowLabel: string; zone?: string } | null {
  if (!seatCode) return null;
  const target = seatCode.trim().toUpperCase();
  if (config && Array.isArray(config.sections)) {
    for (const sec of config.sections) {
      for (const r of sec.rows || []) {
        const blocks = expandRowSlots(r);
        for (let bi = 0; bi < blocks.length; bi++) {
          const hit = blocks[bi].find((s) => s.seatCode === target);
          if (hit) {
            const wingLabel =
              sec.wingLabels?.[bi] ||
              (blocks.length === 2
                ? bi === 0
                  ? 'Khu vực bên trái'
                  : 'Khu vực bên phải'
                : blocks.length === 3
                ? ['Cánh trái', 'Khu giữa', 'Cánh phải'][bi]
                : `Khu ${bi + 1}`);
            return {
              sectionName: sec.name,
              wingLabel,
              rowLabel: r.label || `Dãy ${r.row}`,
              zone: r.zone,
            };
          }
        }
      }
    }
  }
  const parsed = splitSeatRow(target);
  return {
    sectionName: 'Hội trường chính',
    wingLabel: 'Khu vực hội trường',
    rowLabel: `Dãy ${parsed.row}`,
  };
}

/** Built-in HCMUE Auditorium Presets */
export function buildHallPreset(
  preset: 'TWO_WING' | 'THREE_BLOCK' | 'TWO_FLOOR',
  opts?: { rows?: number; leftSeats?: number; midSeats?: number; rightSeats?: number; vipRows?: number; stageLabel?: string }
): SeatMapConfig {
  const stageLabel = opts?.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA';
  const vipRows = Math.max(0, opts?.vipRows ?? 2);

  if (preset === 'THREE_BLOCK') {
    const totalRows = Math.max(1, Math.min(40, opts?.rows ?? 16));
    const l = Math.max(1, opts?.leftSeats ?? 5);
    const m = Math.max(1, opts?.midSeats ?? 8);
    const r = Math.max(1, opts?.rightSeats ?? 5);
    return {
      version: 1,
      presetName: 'Hội trường 3 khối (Trái • Giữa • Phải)',
      stageLabel,
      sections: [
        {
          id: 'main',
          name: 'Hội trường chính',
          wingLabels: ['Cánh trái', 'Khu trung tâm', 'Cánh phải'],
          aisleLabels: ['Lối đi trái', 'Lối đi phải'],
          rows: Array.from({ length: totalRows }, (_, i) => ({
            row: indexToRowLetter(i),
            zone: i < vipRows ? 'VIP' : i < vipRows + 5 ? 'STAFF' : 'STUDENT',
            blocks: [l, m, r],
            startNum: 1,
          })),
        },
      ],
    };
  }

  if (preset === 'TWO_FLOOR') {
    const groundRows = Math.max(2, Math.min(30, opts?.rows ?? 14));
    const l = Math.max(1, opts?.leftSeats ?? 6);
    const r = Math.max(1, opts?.rightSeats ?? 6);
    const balconyRows = Math.max(2, Math.min(12, Math.ceil(groundRows / 2)));
    return {
      version: 1,
      presetName: 'Hội trường 2 tầng (Tầng trệt + Ban công)',
      stageLabel,
      sections: [
        {
          id: 'ground',
          name: 'Tầng trệt (Khu vực chính)',
          wingLabels: ['Khu vực bên trái', 'Khu vực bên phải'],
          aisleLabels: ['Lối đi giữa'],
          rows: Array.from({ length: groundRows }, (_, i) => ({
            row: indexToRowLetter(i),
            zone: i < vipRows ? 'VIP' : 'STAFF',
            blocks: [l, r],
            startNum: 1,
          })),
        },
        {
          id: 'balcony',
          name: 'Tầng lầu / Ban công',
          wingLabels: ['Ban công trái', 'Ban công phải'],
          aisleLabels: ['Lối đi giữa'],
          rows: Array.from({ length: balconyRows }, (_, i) => ({
            row: indexToRowLetter(groundRows + i),
            zone: 'STUDENT',
            blocks: [l, r],
            startNum: 1,
          })),
        },
      ],
    };
  }

  // Default: TWO_WING symmetric auditorium
  const totalRows = Math.max(1, Math.min(50, opts?.rows ?? 20));
  const l = Math.max(1, opts?.leftSeats ?? 6);
  const r = Math.max(1, opts?.rightSeats ?? 6);
  return {
    version: 1,
    presetName: 'Hội trường 2 cánh cân đối',
    stageLabel,
    sections: [
      {
        id: 'main',
        name: 'Hội trường chính',
        wingLabels: ['Khu vực bên trái', 'Khu vực bên phải'],
        aisleLabels: ['Lối đi giữa'],
        rows: Array.from({ length: totalRows }, (_, i) => ({
          row: indexToRowLetter(i),
          zone: i < vipRows ? 'VIP' : i < vipRows + 6 ? 'STAFF' : 'STUDENT',
          blocks: [l, r],
          startNum: 1,
        })),
      },
    ],
  };
}

export function isValidSeatMapConfig(raw: any): raw is SeatMapConfig {
  return Boolean(
    raw &&
      typeof raw === 'object' &&
      Array.isArray(raw.sections) &&
      raw.sections.length > 0 &&
      raw.sections.every((s: any) => s && typeof s.name === 'string' && Array.isArray(s.rows))
  );
}
