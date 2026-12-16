import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Users,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
} from 'lucide-react';
import { api, ApiError } from '../services/api';
import { formatDateVN, playBeep } from '../utils/format';
import { toast } from 'sonner';

export default function ShiftRegisterPage() {
  const { id } = useParams<{ id: string }>();
  const [activity, setActivity] = useState<any>(null);
  const [shifts, setShifts] = useState<any[]>([]);
  const [shiftGroups, setShiftGroups] = useState<Record<string, string>>({});
  const [selectedShifts, setSelectedShifts] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);

  const loadData = async (isActive?: () => boolean) => {
    if (!id) return;
    try {
      const res = await api.get(`/activities/public/${id}/shifts`);
      if (isActive && !isActive()) return;
      setActivity(res.activity);
      setShifts(res.shifts || []);
    } catch {
      if (isActive && !isActive()) return;
      setActivity(null);
      setShifts([]);
    } finally {
      if (!isActive || isActive()) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setActivity(null);
    setShifts([]);
    setSelectedShifts([]);
    setShiftGroups({});
    setResult(null);
    void loadData(() => active);
    return () => {
      active = false;
    };
  }, [id]);

  const toggleShift = (shiftId: string) => {
    setSelectedShifts((prev) =>
      prev.includes(shiftId) ? prev.filter((x) => x !== shiftId) : [...prev, shiftId]
    );
  };

  const submitShiftReg = async () => {
    if (!id || submitting || selectedShifts.length === 0) return;
    if (
      shifts.some(
        (shift) =>
          selectedShifts.includes(shift.id) &&
          shift.groups?.length &&
          !shift.groups.some((group: { id: string }) => group.id === shiftGroups[shift.id])
      )
    ) {
      toast.error('Vui lòng chọn nhóm công việc cho từng ca đã chọn');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.post(`/activities/public/${id}/shifts/register`, {
        shiftIds: selectedShifts,
        shiftGroups: Object.fromEntries(
          selectedShifts.filter((key) => shiftGroups[key]).map((key) => [key, shiftGroups[key]])
        ),
      });
      setResult(response);
      if (response.registeredShifts?.length) {
        playBeep('success');
        toast.success(response.message);
        setSelectedShifts([]);
      } else {
        toast.info(response.skippedShifts?.[0] || response.message);
      }
      void loadData();
    } catch (error) {
      playBeep('error');
      if (error instanceof ApiError && error.data && typeof error.data === 'object') {
        const payload = error.data as any;
        setResult(payload);
        void loadData();
        toast.error(payload?.skippedShifts?.[0] || payload?.message || error.message);
      } else {
        toast.error(error instanceof Error ? error.message : 'Lỗi đăng ký ca');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const shiftOrder = (s: any) => {
    const lbl = String(s.sessionLabel || '').toLowerCase();
    if (lbl.includes('sáng') || lbl.includes('sang')) return 0;
    if (lbl.includes('chiều') || lbl.includes('chieu')) return 1;
    if (lbl.includes('tối') || lbl.includes('toi')) return 2;
    return 3;
  };

  // Group shifts by date and always sort Ca Sáng -> Ca Chiều -> Ca Tối
  const grouped = shifts.reduce<Record<string, any[]>>((acc, s) => {
    const key = formatDateVN(s.shiftDate);
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});
  Object.values(grouped).forEach((list) => {
    list.sort(
      (a, b) =>
        shiftOrder(a) - shiftOrder(b) || String(a.timeRange || '').localeCompare(String(b.timeRange || ''))
    );
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400">
        Đang tải lịch ca tình nguyện...
      </div>
    );
  }

  if (!activity) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-4 text-center space-y-2">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <div className="font-bold text-slate-900 dark:text-white">Không tìm thấy đợt tình nguyện</div>
        <Link to="/admin/portal" className="text-xs text-[#1e3a5f] dark:text-sky-400 underline">
          Về lịch hoạt động
        </Link>
      </div>
    );
  }

  const isClosed = activity.status !== 'REGISTRATION_OPEN';
  const resultHasRegistered = Boolean(result?.registeredShifts?.length);
  const resultToneClass = !result
    ? ''
    : !result.success
    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
    : !resultHasRegistered
    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-[#1e3a5f] text-white rounded-2xl p-6 shadow-md space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-[11px] font-semibold">
            <HeartHandshake className="w-3.5 h-3.5" /> Đăng ký ca tình nguyện theo lịch
          </div>
          <h1 className="text-xl font-bold">{activity.name}</h1>
          <p className="text-xs text-sky-100">
            Bước 1: Chọn ca và nhóm công việc của từng ca • Bước 2: Xác nhận bằng tài khoản đang đăng nhập
          </p>
        </div>

        {/* Shift Schedule Grid */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Lịch các ca tình nguyện
            </h2>
            <span className="text-xs font-semibold text-[#1e3a5f] dark:text-sky-400">
              Đã chọn: {selectedShifts.length} ca
            </span>
          </div>

          {isClosed && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              Đợt tình nguyện này hiện đã đóng đăng ký. Bạn vẫn có thể xem các ca mình đã đăng ký bên dưới.
            </div>
          )}

          {shifts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Ban tổ chức chưa cấu hình lịch ca cho đợt tình nguyện này.
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(grouped).map(([dateStr, dayShifts]) => (
                <div key={dateStr} className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                    {dayShifts[0]?.dayOfWeek} — Ngày {dateStr}
                  </div>
                  <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {dayShifts.map((s) => {
                      const myReg = s.myRegistration || null;
                      const allGroupsFull =
                        Array.isArray(s.groups) &&
                        s.groups.length > 0 &&
                        s.groups.every(
                          (g: { id: string; maxPerShift: number | null }) =>
                            g.maxPerShift !== null && (s.groupCounts?.[g.id] || 0) >= g.maxPerShift
                        );
                      const full = Boolean((s.capacity && s.registeredCount >= s.capacity) || allGroupsFull);
                      const disabled = Boolean(myReg || full || isClosed);
                      const checked = !myReg && selectedShifts.includes(s.id);
                      return (
                        <div key={s.id} className="space-y-2">
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => toggleShift(s.id)}
                            className={`w-full text-left p-3.5 rounded-xl border-2 transition ${
                              myReg
                                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 cursor-default'
                                : full || isClosed
                                ? 'opacity-60 bg-slate-100 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 cursor-not-allowed'
                                : checked
                                ? 'border-[#1e3a5f] dark:border-sky-400 bg-blue-50/70 dark:bg-sky-950/40'
                                : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                Ca {s.sessionLabel}
                              </span>
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                                  myReg
                                    ? 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300'
                                    : full
                                    ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                                    : isClosed
                                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                    : checked
                                    ? 'bg-[#1e3a5f] text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {myReg ? 'Đã đăng ký' : full ? 'Hết chỗ' : isClosed ? 'Đã đóng' : checked ? 'Đã chọn' : 'Chọn ca'}
                              </span>
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                              {s.timeRange && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 shrink-0" /> {s.timeRange}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 font-medium">
                                <Users className="w-3.5 h-3.5 shrink-0" /> {s.registeredCount}
                                {s.capacity ? ` / ${s.capacity}` : ' SV'}
                              </span>
                            </div>
                            {myReg?.groupName && (
                              <div className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Nhóm đã đăng ký: {myReg.groupName}
                              </div>
                            )}
                          </button>
                          {checked && s.groups?.length > 0 && (
                            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                              Nhóm công việc
                              <select
                                value={shiftGroups[s.id] || ''}
                                onChange={(e) => setShiftGroups({ ...shiftGroups, [s.id]: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2 py-2"
                              >
                                <option value="">Chọn nhóm cho ca này</option>
                                {s.groups.map(
                                  (group: {
                                    id: string;
                                    name: string;
                                    maxPerShift: number | null;
                                    volunteerDays?: number | null;
                                  }) => {
                                    const count = s.groupCounts?.[group.id] || 0;
                                    const groupFull = group.maxPerShift !== null && count >= group.maxPerShift;
                                    const effectiveDays =
                                      group.volunteerDays !== null && group.volunteerDays !== undefined
                                        ? Number(group.volunteerDays)
                                        : activity.volunteerDays !== null && activity.volunteerDays !== undefined
                                        ? Number(activity.volunteerDays)
                                        : null;
                                    const daysLabel = effectiveDays !== null ? ` • ${effectiveDays} ngày TN` : '';
                                    return (
                                      <option key={group.id} value={group.id} disabled={groupFull}>
                                        {group.name} ({count}/{group.maxPerShift ?? '∞'}
                                        {daysLabel})
                                        {groupFull ? ' — Hết chỗ' : ''}
                                      </option>
                                    );
                                  }
                                )}
                              </select>
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Identification & Submit */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link to="/admin/portal" className="text-xs font-semibold text-sky-700 underline dark:text-sky-400">
              Về lịch hoạt động
            </Link>
            <button
              type="button"
              onClick={submitShiftReg}
              disabled={submitting || !selectedShifts.length || isClosed}
              className="rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50 transition"
            >
              {isClosed ? 'Đã đóng đăng ký' : submitting ? 'Đang xác nhận…' : `Xác nhận đăng ký (${selectedShifts.length} ca)`}
            </button>
          </div>

          {result && (
            <div className={`p-4 rounded-xl border text-xs space-y-1.5 ${resultToneClass}`}>
              <div className="flex items-center gap-2 font-bold">
                {result.success && resultHasRegistered ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      !result.success
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                )}
                <span>{result.message}</span>
              </div>
              {result.student && (
                <div>
                  <strong>{result.student.fullName}</strong> ({result.student.studentNo})
                </div>
              )}
              {result.registeredShifts?.length > 0 && (
                <div>
                  Đã ghi nhận: <strong>{result.registeredShifts.join(', ')}</strong>
                </div>
              )}
              {result.skippedShifts?.length > 0 && (
                <div className="pt-1">
                  <div className="font-semibold">Các ca không thể ghi nhận:</div>
                  <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                    {result.skippedShifts.map((item: string, idx: number) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
