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
import { api } from '../services/api';
import { formatDateVN, formatDateTimeVN, normalizeWebNfcUid, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerPortalPage() {
  const [tab, setTab] = useState<'ONGOING' | 'MY_REG'>('ONGOING');
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [studentNo, setStudentNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [myData, setMyData] = useState<any>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    api
      .get('/activities/public/list')
      .then((res) => setActivities(res.data || []))
      .finally(() => setLoading(false));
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
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Institutional Navbar */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-[#1e3a5f] text-white flex items-center justify-center font-bold text-xs">
              HM
            </div>
            <span className="font-semibold text-sm tracking-tight">HCMUE Tình nguyện</span>
          </div>
          <nav className="flex items-center gap-4 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Link to="/volunteer-lookup" className="hover:text-[#1e3a5f]">Tra cứu ngày TN</Link>
            <Link to="/student" className="hover:text-[#1e3a5f]">Đăng nhập SV</Link>
            <Link to="/admin" className="text-[#1e3a5f] dark:text-sky-400 font-semibold">Quản trị</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Clean Editorial Page Heading */}
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Hoạt động & Lịch ca tình nguyện
          </h1>
          <p className="text-sm text-slate-500">
            Trường Đại học Sư phạm Thành phố Hồ Chí Minh
          </p>
        </div>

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
                    {a.description && <p className="text-xs text-slate-500 line-clamp-2">{a.description}</p>}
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
                      to={`/shift-register/${a.id}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium transition"
                    >
                      Đăng ký Ca <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to={`/register/${a.id}`}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Đăng ký
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="space-y-6">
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
                  onClick={() => setCameraOn((c) => !c)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Camera className="w-3.5 h-3.5" /> {cameraOn ? 'Tắt Camera' : 'Quét QR'}
                </button>
                <button
                  type="button"
                  onClick={handleNfc}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Nfc className="w-3.5 h-3.5" /> Chạm thẻ NFC
                </button>
              </div>
              {cameraOn && (
                <div className="max-w-sm">
                  <QrCameraScanner
                    onScan={(decoded) => lookupMyRegs({ qr: decoded })}
                    onClose={() => setCameraOn(false)}
                    continuous={false}
                  />
                </div>
              )}
            </div>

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
                      {myData.shiftRegistrations.map((s: any) => (
                        <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{s.activityName}</div>
                            <div className="text-slate-500 mt-0.5">
                              {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel} ({s.timeRange || '—'})
                            </div>
                          </div>
                          <span className="font-medium text-slate-700 dark:text-slate-300 shrink-0">
                            {s.volunteerDaysPerShift} ngày TN / buổi
                          </span>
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
      </main>
    </div>
  );
}
