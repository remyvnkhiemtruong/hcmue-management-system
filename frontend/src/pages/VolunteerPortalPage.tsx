import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  MapPin,
  Users,
  Search,
  Clock,
  Camera,
  Nfc,
  ArrowRight,
} from 'lucide-react';
import QrCameraScanner from '../components/QrCameraScanner';
import PublicLayout from '../layouts/PublicLayout';
import { api } from '../services/api';
import { formatDateVN, formatDateTimeVN, normalizeWebNfcUid, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerPortalPage() {
  const [tab, setTab] = useState<'ONGOING' | 'MY_REG'>('ONGOING');
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [studentNo, setStudentNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [loggedInStudent, setLoggedInStudent] = useState<{ studentNo: string; fullName: string } | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [myData, setMyData] = useState<any>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    api
      .get('/activities/public/list')
      .then((res) => setActivities(res.data || []))
      .finally(() => setLoading(false));

    api
      .get('/auth/me')
      .then((res: any) => {
        if (res?.admin?.role === 'SINH_VIEN' && res?.admin?.username) {
          const stu = { studentNo: res.admin.username, fullName: res.admin.fullName || '' };
          setLoggedInStudent(stu);
          setStudentNo(stu.studentNo);
          setFullName(stu.fullName);
          lookupMyRegs(stu);
        }
      })
      .catch(() => {
        api
          .get('/auth/student/me')
          .then((res: any) => {
            if (res?.student?.studentNo) {
              const stu = { studentNo: res.student.studentNo, fullName: res.student.fullName || '' };
              setLoggedInStudent(stu);
              setStudentNo(stu.studentNo);
              setFullName(stu.fullName);
              lookupMyRegs(stu);
            }
          })
          .catch(() => {});
      });
  }, []);

  const lookupMyRegs = async (payload: Record<string, string>) => {
    setSearching(true);
    try {
      const res = await api.post('/activities/public/my-registrations', payload);
      setMyData(res);
    } catch (err: any) {
      setMyData(null);
      toast.error(err?.message || 'Không tìm thấy thông tin sinh viên');
    } finally {
      setSearching(false);
    }
  };

  const handleNfc = async () => {
    if (!('NDEFReader' in window)) {
      toast.error('Trình duyệt không hỗ trợ Web NFC. Vui lòng nhập MSSV + Họ tên hoặc quét QR.');
      return;
    }
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      toast.info('Đưa thẻ sinh viên vào mặt sau điện thoại...');
      ndef.onreading = (ev: any) => {
        if (ev.serialNumber) lookupMyRegs({ uid: normalizeWebNfcUid(ev.serialNumber) });
      };
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bật NFC');
    }
  };

  return (
    <PublicLayout
      title="Hoạt động & Lịch ca tình nguyện"
      subtitle="Trường Đại học Sư phạm Thành phố Hồ Chí Minh"
    >
      <div className="space-y-6">
        {/* Underline Tabs */}
        <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800 text-sm">
          <button
            onClick={() => setTab('ONGOING')}
            className={`pb-2.5 font-medium border-b-2 transition -mb-px ${
              tab === 'ONGOING'
                ? 'border-[#1e3a5f] text-[#1e3a5f] dark:text-sky-400 dark:border-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Đang mở đăng ký ({activities.length})
          </button>
          <button
            onClick={() => setTab('MY_REG')}
            className={`pb-2.5 font-medium border-b-2 transition -mb-px ${
              tab === 'MY_REG'
                ? 'border-[#1e3a5f] text-[#1e3a5f] dark:text-sky-400 dark:border-sky-400'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Lịch tôi đã đăng ký
          </button>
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
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {activities.map((a) => (
                <div
                  key={a.id}
                  className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">{a.name}</h2>
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                        • {vnLabel(a.status)}
                      </span>
                    </div>
                    {a.description && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed space-y-0.5">
                        {String(a.description)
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
                    )}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" /> {formatDateVN(a.activityDate)}
                      </span>
                      {a.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {a.location}
                        </span>
                      )}
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {a.volunteerDays} ngày TN / buổi
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> {a.registeredCount}
                        {a.capacity ? `/${a.capacity}` : ''} SV • {a.shiftCount} ca
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={a.shiftCount > 0 ? `/shift-register/${a.id}` : `/register/${a.id}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition"
                    >
                      {a.shiftCount > 0 ? 'Đăng ký & chọn lịch' : 'Đăng ký'} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-6">
            {!loggedInStudent && (
            <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  lookupMyRegs({ studentNo: studentNo.trim(), fullName: fullName.trim() });
                }}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
              >
                <input
                  required
                  value={studentNo}
                  onChange={(e) => setStudentNo(e.target.value)}
                  placeholder="Nhập MSSV"
                  className="sm:col-span-4 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                />
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Họ và tên (xác minh)"
                  className="sm:col-span-5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="sm:col-span-3 px-4 py-2 rounded-lg bg-[#1e3a5f] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" /> {searching ? 'Đang tìm...' : 'Kiểm tra'}
                </button>
              </form>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleNfc}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Nfc className="w-3.5 h-3.5" /> Chạm thẻ NFC
                </button>
              </div>
            </div>
            )}

            {searching && !myData && (
              <div className="py-10 text-center text-sm text-slate-400">Đang tải lịch ca đã đăng ký...</div>
            )}

            {myData && (
              <div className="space-y-5">
                <div className="text-sm">
                  <span className="font-semibold">{myData.student.fullName}</span>
                  <span className="text-slate-500 ml-2 font-mono text-xs">{myData.student.studentNo}</span>
                  {myData.student.department && (
                    <span className="text-slate-500 ml-2 text-xs">• {myData.student.department}</span>
                  )}
                </div>

                {myData.shiftRegistrations?.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Ca tình nguyện đã đăng ký ({myData.shiftRegistrations.length})
                    </h3>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b text-xs">
                      {[...myData.shiftRegistrations]
                        .sort((a: any, b: any) => {
                          const da = new Date(a.shiftDate).getTime();
                          const db = new Date(b.shiftDate).getTime();
                          if (da !== db) return da - db;
                          const oa = /sáng/i.test(a.sessionLabel || '') ? 0 : /chiều/i.test(a.sessionLabel || '') ? 1 : 2;
                          const ob = /sáng/i.test(b.sessionLabel || '') ? 0 : /chiều/i.test(b.sessionLabel || '') ? 1 : 2;
                          return oa - ob;
                        })
                        .map((s: any) => (
                        <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                              <span>{s.activityName}</span>
                              {s.groupName && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                                  Nhóm: {s.groupName}
                                </span>
                              )}
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel} ({s.timeRange || '—'})
                            </div>
                            {!s.groupId && s.availableGroups?.length > 0 && (
                              <div className="mt-2 flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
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
                                        studentNo: myData.student.studentNo,
                                        groupId: gid,
                                      });
                                      toast.success(r.message || 'Đã lưu nhóm công việc');
                                      lookupMyRegs({ studentNo: myData.student.studentNo, fullName: myData.student.fullName });
                                    } catch (err: any) {
                                      toast.error(err?.message || 'Không thể chọn nhóm này');
                                      e.target.value = '';
                                    }
                                  }}
                                  className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white dark:bg-slate-800 text-[11px] font-medium"
                                >
                                  <option value="">-- Chọn nhóm công việc --</option>
                                  {s.availableGroups.map((g: any) => (
                                    <option key={g.id} value={g.id}>
                                      {g.name} {g.maxPerShift ? `(Tối đa ${g.maxPerShift} SV/ca)` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {s.volunteerDaysPerShift} ngày TN / buổi
                            </span>
                            {s.activityId && (
                              <Link
                                to={`/shift-register/${s.activityId}`}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-[#1e3a5f] dark:text-sky-400"
                              >
                                Đổi ca
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Bạn có chắc muốn hủy Ca ${s.sessionLabel} (${formatDateVN(s.shiftDate)})?`)) return;
                                try {
                                  await api.post('/activities/public/shifts/cancel', {
                                    registrationId: s.id,
                                    studentNo: myData.student.studentNo,
                                  });
                                  toast.success('Đã hủy ca tình nguyện');
                                  lookupMyRegs({ studentNo: myData.student.studentNo });
                                } catch (err: any) {
                                  toast.error(err?.message || 'Không thể hủy ca');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white text-[11px] font-semibold transition"
                            >
                              Hủy ca
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Hoạt động đã đăng ký ({myData.registrations.length})
                  </h3>
                  {myData.registrations.length === 0 ? (
                    <div className="text-xs text-slate-400 py-4">Chưa có hoạt động nào được đăng ký.</div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b text-xs">
                      {myData.registrations.map((r: any) => (
                        <div key={r.id} className="py-3 flex items-center justify-between">
                          <div>
                            <div className="font-semibold">{r.activity.name}</div>
                            <div className="text-slate-500">Đăng ký lúc {formatDateTimeVN(r.registrationTime)}</div>
                          </div>
                          <span className="text-emerald-700 font-medium">{vnLabel(r.status)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
