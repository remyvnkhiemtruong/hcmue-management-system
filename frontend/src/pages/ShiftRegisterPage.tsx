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
import { api } from '../services/api';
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

  const loadData = async () => {
    if (!id) return;
    try {
      const res = await api.get(`/activities/public/${id}/shifts`);
      setActivity(res.activity);
      setShifts(res.shifts || []);
    } catch {
      setActivity(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  const toggleShift = (shiftId: string) => {
    setSelectedShifts((prev) =>
      prev.includes(shiftId) ? prev.filter((x) => x !== shiftId) : [...prev, shiftId]
    );
  };

  const submitShiftReg = async () => {
    if (!id || submitting || selectedShifts.length === 0) return;
    if (shifts.some((shift) => selectedShifts.includes(shift.id) && shift.groups?.length &&
      !shift.groups.some((group: { id: string }) => group.id === shiftGroups[shift.id]))) {
      toast.error('Vui lòng chọn nhóm công việc cho từng ca đã chọn');
      return;
    }
    setSubmitting(true);
    try {
      const response = await api.post(`/activities/public/${id}/shifts/register`, {
        shiftIds: selectedShifts,
        shiftGroups: Object.fromEntries(selectedShifts.filter((key) => shiftGroups[key]).map((key) => [key, shiftGroups[key]])),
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
      toast.error(error instanceof Error ? error.message : 'Lỗi đăng ký ca');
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
    list.sort((a, b) => shiftOrder(a) - shiftOrder(b) || String(a.timeRange || '').localeCompare(String(b.timeRange || '')));
  });

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Đang tải lịch ca tình nguyện...</div>;
  }

  if (!activity) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 text-center space-y-2">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <div className="font-bold">Không tìm thấy đợt tình nguyện</div>
        <Link to="/admin/portal" className="text-xs text-[#1e3a5f] underline">Về lịch hoạt động</Link>
      </div>
    );
  }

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
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1e3a5f]" /> Lịch các ca tình nguyện
            </h2>
            <span className="text-xs font-semibold text-[#1e3a5f]">
              Đã chọn: {selectedShifts.length} ca
            </span>
          </div>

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
                      const full = Boolean(s.capacity && s.registeredCount >= s.capacity);
                      const checked = selectedShifts.includes(s.id);
                      return (
                        <div key={s.id} className="space-y-2">
                        <button
                          type="button"
                          disabled={Boolean(full)}
                          onClick={() => toggleShift(s.id)}
                          className={`w-full text-left p-3.5 rounded-xl border-2 transition ${
                            full
                              ? 'opacity-50 bg-slate-100 border-slate-200 cursor-not-allowed'
                              : checked
                              ? 'border-[#1e3a5f] bg-blue-50/70 dark:bg-sky-950/40'
                              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm text-slate-900 dark:text-white">
                              Ca {s.sessionLabel}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                full
                                  ? 'bg-rose-100 text-rose-700'
                                  : checked
                                  ? 'bg-[#1e3a5f] text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {full ? 'Hết chỗ' : checked ? 'Đã chọn' : 'Chọn ca'}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-3 text-xs text-slate-500">
                            {s.timeRange && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" /> {s.timeRange}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-medium">
                              <Users className="w-3.5 h-3.5" /> {s.registeredCount}
                              {s.capacity ? ` / ${s.capacity}` : ' SV'}
                            </span>
                          </div>
                        </button>
                          {checked && s.groups?.length > 0 && (
                            <label className="block text-xs font-medium">
                              Nhóm công việc
                              <select value={shiftGroups[s.id] || ''} onChange={(e) => setShiftGroups({ ...shiftGroups, [s.id]: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-2 py-2 dark:bg-slate-900">
                                <option value="">Chọn nhóm cho ca này</option>
                                {s.groups.map((group: { id: string; name: string; maxPerShift: number | null; volunteerDays?: number | null }) => {
                                  const count = s.groupCounts?.[group.id] || 0;
                                  const groupFull = group.maxPerShift !== null && count >= group.maxPerShift;
                                  const daysLabel =
                                    group.volunteerDays !== null && group.volunteerDays !== undefined
                                      ? ` • ${group.volunteerDays} ngày TN`
                                      : '';
                                  return <option key={group.id} value={group.id} disabled={groupFull}>{group.name} ({count}/{group.maxPerShift ?? '∞'}{daysLabel}){groupFull ? ' — Hết chỗ' : ''}</option>;
                                })}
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
            <Link to="/admin/portal" className="text-xs font-semibold text-sky-700 underline dark:text-sky-400">Về lịch hoạt động</Link>
            <button type="button" onClick={submitShiftReg}
              disabled={submitting || !selectedShifts.length || activity.status !== 'REGISTRATION_OPEN'}
              className="rounded-xl bg-[#1e3a5f] px-6 py-2.5 text-xs font-bold text-white disabled:opacity-50">
              {activity.status !== 'REGISTRATION_OPEN' ? 'Đã đóng đăng ký' : submitting ? 'Đang xác nhận…' : `Xác nhận đăng ký (${selectedShifts.length} ca)`}
            </button>
          </div>

          {result && (
            <div
              className={`p-4 rounded-xl border text-xs ${
                result.success ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {result.success ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                {result.message}
              </div>
              {result.student && (
                <div className="mt-1.5">
                  <strong>{result.student.fullName}</strong> ({result.student.studentNo})
                </div>
              )}
              {result.registeredShifts?.length > 0 && (
                <div className="mt-1 text-emerald-800">
                  Đã ghi nhận: {result.registeredShifts.join(', ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
