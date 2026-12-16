import { prisma } from '../utils/prisma';

const DAYS_VN = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

function getVnNowParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const year = Number(get('year'));
  const month = Number(get('month'));
  const day = Number(get('day'));
  const hour = Number(get('hour'));
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dateText = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
  return { year, month, day, hour, dateKey, dateText };
}

function getShiftOpenHour(sessionLabel: string): number {
  const s = (sessionLabel || '').trim().toLowerCase();
  if (s.includes('sáng') || s.includes('sang')) return 5;
  if (s.includes('chiều') || s.includes('chieu')) return 12;
  if (s.includes('tối') || s.includes('toi')) return 17;
  return 5;
}

/**
 * Automatically creates AttendanceSessions for today's ActivityShifts
 * once the scheduled Vietnam time is reached:
 * - Ca Sáng: 05:00
 * - Ca Chiều: 12:00
 * - Ca Tối: 17:00
 */
export async function syncDueAttendanceSessions(): Promise<number> {
  const vn = getVnNowParts();

  // Query shifts within +/- 1 day of today UTC to safely cover Asia/Ho_Chi_Minh date boundary
  const startWindow = new Date(Date.UTC(vn.year, vn.month - 1, vn.day - 1, 0, 0, 0));
  const endWindow = new Date(Date.UTC(vn.year, vn.month - 1, vn.day + 1, 23, 59, 59));

  const shifts = await prisma.activityShift.findMany({
    where: {
      shiftDate: { gte: startWindow, lte: endWindow },
      activity: {
        status: { notIn: ['CANCELLED', 'ARCHIVED', 'DRAFT'] },
      },
    },
    include: {
      activity: {
        select: {
          id: true,
          name: true,
          location: true,
          requireRegistration: true,
          createdBy: true,
        },
      },
    },
  });

  const vnDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  let createdCount = 0;

  for (const shift of shifts) {
    const shiftDateKey = vnDateFormatter.format(shift.shiftDate);
    if (shiftDateKey !== vn.dateKey) continue;

    const openHour = getShiftOpenHour(shift.sessionLabel);
    if (vn.hour < openHour) continue;

    const dayLabel = shift.dayOfWeek || DAYS_VN[new Date(Date.UTC(vn.year, vn.month - 1, vn.day)).getUTCDay()];
    const sessionName = `${shift.activity.name} — ${dayLabel} (${vn.dateText}) - Ca ${shift.sessionLabel}`;

    const existing = await prisma.attendanceSession.findFirst({
      where: {
        activityId: shift.activity.id,
        name: sessionName,
      },
      select: { id: true },
    });

    if (existing) continue;

    await prisma.attendanceSession.create({
      data: {
        activityId: shift.activity.id,
        name: sessionName,
        location: shift.location || shift.activity.location,
        sessionType: 'CHECK_IN_OUT',
        requireRegistration: shift.activity.requireRegistration,
        status: 'OPEN',
        openedAt: new Date(),
        createdBy: shift.activity.createdBy,
        rounds: {
          create: [
            { roundNumber: 1, roundName: 'Điểm danh đầu ca (Check-in)', roundType: 'CHECK_IN', status: 'OPEN', startTime: new Date() },
            { roundNumber: 2, roundName: 'Điểm danh cuối ca (Check-out)', roundType: 'CHECK_OUT', status: 'OPEN', startTime: new Date() },
          ],
        },
      },
    });
    createdCount++;
  }

  return createdCount;
}

export function startAttendanceSessionScheduler() {
  // Run once on startup, then every 60 seconds
  syncDueAttendanceSessions().catch((err) => console.error('[SessionScheduler] Initial sync error:', err));
  setInterval(() => {
    syncDueAttendanceSessions().catch((err) => console.error('[SessionScheduler] Sync error:', err));
  }, 60_000);
}
