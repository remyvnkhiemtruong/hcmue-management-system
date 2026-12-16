import React, { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  Users,
  Clock,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Award,
} from 'lucide-react';
import PublicLayout from '../layouts/PublicLayout';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { formatDateVN, formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerPortalPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isStaffViewingPortal = Boolean(outlet?.admin && !outlet.isDelegatedStudent);
  const [tab, setTab] = useState<'ONGOING' | 'MY_REG'>('ONGOING');
  const [activities, setActivities] = useState<any[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  const [myData, setMyData] = useState<any>(null);
  const [searching, setSearching] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const lookupMyRegs = async () => {
    setSearching(true);
    try {
      setMyData(await api.post('/activities/public/my-registrations'));
    } catch (error) {
      setMyData(null);
      toast.error(error instanceof Error ? error.message : 'Không thể tải lịch sử đăng ký');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    api.get('/activities/public/list')
      .then((response) => setActivities(response.data || []))
      .catch((error) => toast.error(error.message || 'Không thể tải hoạt động'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (tab === 'MY_REG' && !isStaffViewingPortal) void lookupMyRegs();
  }, [tab, isStaffViewingPortal]);

  useEffect(() => {
    if (isStaffViewingPortal && tab === 'MY_REG') {
      setTab('ONGOING');
    }
  }, [isStaffViewingPortal, tab]);

  return (
    <PublicLayout
      title="Hoạt động & Lịch ca tình nguyện"
      subtitle="Trường Đại học Sư phạm Thành phố Hồ Chí Minh"
    >
      <div className="space-y-6">
        {/* Underline Tabs */}
        <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 text-sm">
          <button
            type="button"
            onClick={() => setTab('ONGOING')}
            className={`pb-2.5 font-semibold border-b-2 transition -mb-px focus:outline-none ${
              tab === 'ONGOING'
                ? 'border-[#1e3a5f] text-[#1e3a5f] dark:text-sky-400 dark:border-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Đang mở đăng ký ({activities.length})
          </button>
          {!isStaffViewingPortal && (
            <button
              type="button"
              onClick={() => setTab('MY_REG')}
              className={`pb-2.5 font-semibold border-b-2 transition -mb-px focus:outline-none ${
                tab === 'MY_REG'
                  ? 'border-[#1e3a5f] text-[#1e3a5f] dark:text-sky-400 dark:border-sky-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Lịch tôi đã đăng ký
            </button>
          )}
        </div>

        {tab === 'ONGOING' ? (
          loading ? (
            <div className="py-12 text-sm text-slate-400">Đang tải danh sách...</div>
          ) : activities.length === 0 ? (
            <div className="py-16 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-center space-y-2">
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Hiện chưa có đợt tình nguyện nào đang mở đăng ký
              </div>
              <p className="text-xs text-slate-500">
                Các hoạt động mới sẽ hiển thị tại đây ngay khi Ban tổ chức mở đăng ký.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
              {activities.map((a) => {
                const desc = String(a.description || '').trim();
                const isLong = desc.length > 180 || desc.split('\n').length > 3;
                const expanded = Boolean(expandedIds[a.id]);
                return (
                <div
                  key={a.id}
                  className="h-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs hover:border-[#1e3a5f]/40 dark:hover:border-sky-700/60 transition flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3 min-w-0">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">{a.name}</h2>
                      <span className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900">
                        {vnLabel(a.status)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
                        <Calendar className="w-3.5 h-3.5 shrink-0 text-[#1e3a5f] dark:text-sky-400" /> {formatDateVN(a.activityDate)}
                      </span>
                      {a.location && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium">
                          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1e3a5f] dark:text-sky-400" /> {a.location}
                        </span>
                      )}
                      {Number(a.volunteerDays) > 0 && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-[#1e3a5f] dark:text-sky-300 font-semibold">
                          <Award className="w-3.5 h-3.5 shrink-0" /> {a.volunteerDays} ngày TN / buổi
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                        <Users className="w-3.5 h-3.5 shrink-0" /> {a.registeredCount}
                        {a.capacity ? `/${a.capacity}` : ''} SV • {a.shiftCount} ca
                      </span>
                    </div>

                    {desc && (
                      <div className="space-y-1.5">
                        <div
                          className={`text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed ${
                            !expanded && isLong ? 'line-clamp-3' : ''
                          }`}
                        >
                          {desc
                            .split(/(https?:\/\/[^\s]+)/g)
                            .map((part, idx) =>
                              /^https?:\/\//.test(part) ? (
                                <a
                                  key={idx}
                                  href={part}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#1e3a5f] dark:text-sky-400 underline hover:opacity-80 break-all font-medium"
                                >
                                  {part}
                                </a>
                              ) : (
                                <React.Fragment key={idx}>{part}</React.Fragment>
                              )
                            )}
                        </div>
                        {isLong && (
                          <button
                            type="button"
                            onClick={() => setExpandedIds((prev) => ({ ...prev, [a.id]: !prev[a.id] }))}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1e3a5f] dark:text-sky-400 hover:underline"
                          >
                            {expanded ? (
                              <>
                                Thu gọn nội dung <ChevronUp className="w-3.5 h-3.5" />
                              </>
                            ) : (
                              <>
                                Xem chi tiết thông báo <ChevronDown className="w-3.5 h-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isStaffViewingPortal
                        ? 'Chỉ tài khoản sinh viên mới có thể đăng ký trực tiếp'
                        : a.shiftCount > 0
                        ? `Có ${a.shiftCount} ca để chọn lịch`
                        : 'Đăng ký tham gia trực tiếp'}
                    </span>
                    {!isStaffViewingPortal && (
                      <Link
                        to={a.shiftCount > 0 ? `/shift-register/${a.id}` : `/register/${a.id}`}
                        className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition shadow-xs"
                      >
                        {a.shiftCount > 0 ? 'Đăng ký & chọn lịch' : 'Đăng ký ngay'} <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </Link>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="space-y-6">
            {searching && !myData && (
              <div className="py-10 text-center text-sm text-slate-400">Đang tải lịch ca đã đăng ký...</div>
            )}

            {myData && (
              <div className="space-y-4">
                {/* Student Summary Bar */}
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">{myData.student.fullName}</span>
                    <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-xs font-semibold text-[#1e3a5f] dark:text-sky-400">
                      {myData.student.studentNo}
                    </span>
                    {myData.student.department && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">• {myData.student.department}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-[#1e3a5f] dark:text-sky-300 font-semibold">
                      {myData.shiftRegistrations?.length || 0} ca đã đăng ký
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">
                      {myData.registrations?.length || 0} hoạt động
                    </span>
                  </div>
                </div>

                {/* 2-Column Responsive Layout */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                  {/* Left: Registered Shifts */}
                  <div className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-sky-400" /> Ca tình nguyện đã đăng ký ({myData.shiftRegistrations?.length || 0})
                    </h3>
                    {!myData.shiftRegistrations?.length ? (
                      <div className="text-xs text-slate-400 py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                        Bạn chưa đăng ký ca tình nguyện nào.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2 gap-3 text-xs">
                        {[...myData.shiftRegistrations]
                          .sort((a: any, b: any) => {
                            const da = new Date(a.shiftDate).getTime();
                            const db = new Date(b.shiftDate).getTime();
                            if (da !== db) return da - db;
                            const oa = /sáng/i.test(a.sessionLabel || '') ? 0 : /chiều/i.test(a.sessionLabel || '') ? 1 : 2;
                            const ob = /sáng/i.test(b.sessionLabel || '') ? 0 : /chiều/i.test(b.sessionLabel || '') ? 1 : 2;
                            return oa - ob;
                          })
                          .map((s: any) => {
                            const cleanGroupName = s.groupName
                              ? /^nhóm\b/i.test(String(s.groupName).trim())
                                ? String(s.groupName).trim()
                                : `Nhóm: ${s.groupName}`
                              : null;
                            return (
                              <div
                                key={s.id}
                                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-3.5 flex flex-col justify-between gap-2.5 hover:border-[#1e3a5f]/40 transition"
                              >
                                <div className="space-y-1.5">
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="font-bold text-slate-900 dark:text-white leading-snug">{s.activityName}</div>
                                    {s.attendanceStatus === 'PRESENT' ? (
                                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 text-[11px] font-bold">
                                        Có mặt
                                      </span>
                                    ) : s.attendanceStatus === 'ABSENT' ? (
                                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[11px] font-bold">
                                        Vắng
                                      </span>
                                    ) : (
                                      <span className="shrink-0 px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-600 dark:bg-slate-700 dark:text-slate-300 text-[11px] font-semibold">
                                        Chưa diễn ra
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200">
                                      <Calendar className="w-3 h-3 text-[#1e3a5f] dark:text-sky-400" />
                                      {s.dayOfWeek} ({formatDateVN(s.shiftDate)})
                                    </span>
                                    <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-[#1e3a5f] dark:text-sky-300 font-semibold">
                                      Ca {s.sessionLabel} • {s.timeRange || '—'}
                                    </span>
                                  </div>
                                  {cleanGroupName && (
                                    <div>
                                      <span className="inline-flex px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 text-[11px] font-semibold">
                                        {cleanGroupName}
                                      </span>
                                    </div>
                                  )}
                                  {!s.groupId && s.availableGroups?.length > 0 && (
                                    <div className="pt-1 flex flex-col gap-1.5 min-w-0">
                                      <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                                        Chưa chọn nhóm — Vui lòng chọn:
                                      </span>
                                      <select
                                        defaultValue=""
                                        onChange={async (e) => {
                                          const gid = e.target.value;
                                          if (!gid) return;
                                          try {
                                            const r: any = await api.patch('/activities/public/shifts/select-group', {
                                              registrationId: s.id,
                                              groupId: gid,
                                            });
                                            toast.success(r.message || 'Đã lưu nhóm công việc');
                                            void lookupMyRegs();
                                          } catch (err: any) {
                                            toast.error(err?.message || 'Không thể chọn nhóm này');
                                            e.target.value = '';
                                          }
                                        }}
                                        className="min-w-0 w-full max-w-full px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-[11px] font-medium"
                                      >
                                        <option value="">-- Chọn nhóm công việc --</option>
                                        {s.availableGroups.map((g: any) => (
                                          <option key={g.id} value={g.id}>
                                            {g.name}
                                            {g.volunteerDays !== null && g.volunteerDays !== undefined ? ` • ${g.volunteerDays} ngày TN` : ''}
                                            {g.maxPerShift ? ` (Tối đa ${g.maxPerShift} SV/ca)` : ''}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}
                                </div>

                                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#1e3a5f] dark:text-sky-400 text-[11px]">
                                    <Award className="w-3.5 h-3.5" /> {s.volunteerDaysPerShift} ngày TN / buổi
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {s.activityId && s.canCancel && (
                                      <Link
                                        to={`/shift-register/${s.activityId}`}
                                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-[#1e3a5f] dark:text-sky-400"
                                      >
                                        Đổi ca
                                      </Link>
                                    )}
                                    {s.canCancel && (
                                      <button
                                        type="button"
                                        disabled={cancelling !== null}
                                        onClick={async () => {
                                          if (!window.confirm(`Bạn có chắc muốn hủy Ca ${s.sessionLabel} (${formatDateVN(s.shiftDate)})?`)) return;
                                          setCancelling(s.id);
                                          try {
                                            await api.post('/activities/public/shifts/cancel', {
                                              registrationId: s.id,
                                            });
                                            toast.success('Đã hủy ca tình nguyện');
                                            setMyData((previous: any) => previous && ({
                                              ...previous,
                                              shiftRegistrations: previous.shiftRegistrations.filter((row: any) => row.id !== s.id),
                                            }));
                                          } catch (err: any) {
                                            toast.error(err?.message || 'Không thể hủy ca');
                                          } finally {
                                            setCancelling(null);
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white text-[11px] font-semibold transition"
                                      >
                                        Hủy ca
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {/* Right: Registered Activities */}
                  <div className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Hoạt động đã đăng ký ({myData.registrations.length})
                    </h3>
                    {myData.registrations.length === 0 ? (
                      <div className="text-xs text-slate-400 py-8 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                        Chưa có hoạt động nào được đăng ký.
                      </div>
                    ) : (
                      <div className="space-y-2.5 text-xs">
                        {myData.registrations.map((r: any) => (
                          <div
                            key={r.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white leading-snug">{r.activity.name}</div>
                              <div className="text-[11px] text-slate-500 mt-1">Đăng ký lúc {formatDateTimeVN(r.registrationTime)}</div>
                            </div>
                            <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 text-[11px] font-semibold">
                              {vnLabel(r.status)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
