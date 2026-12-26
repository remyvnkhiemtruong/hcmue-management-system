import React, { useEffect, useState } from 'react';
import { Search, Calendar, CheckCircle2, Printer } from 'lucide-react';
import PublicLayout from '../layouts/PublicLayout';
import NfcHardwareBar from '../components/NfcHardwareBar';
import { api } from '../services/api';
import { formatDateVN } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerLookupPage() {
  const [studentNo, setStudentNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any>(null);
  const [isAutoLoadedStudent, setIsAutoLoadedStudent] = useState(false);

  // Auto-load volunteer days immediately if the student is already logged in
  useEffect(() => {
    api
      .get('/auth/student/me')
      .then((res) => {
        if (res?.student) {
          setStudentNo(res.student.studentNo || '');
          setFullName(res.student.fullName || '');
          setIsAutoLoadedStudent(true);
          setData({
            student: res.student,
            totalVolunteerDays: res.totalVolunteerDays ?? 0,
            records: res.volunteerRecords || [],
          });
        }
      })
      .catch(() => {
        // Not logged in as student — keep public lookup form
      });
  }, []);

  const doLookup = async (payload: Record<string, string>) => {
    setLoading(true);
    try {
      const res = await api.post('/volunteer/lookup', {
        ...payload,
        ...(fromDate ? { fromDate } : {}),
        ...(toDate ? { toDate } : {}),
      });
      setData(res);
      toast.success('Tra cứu thành công');
    } catch (err: any) {
      setData(null);
      toast.error(err?.message || 'Không tìm thấy thông tin phù hợp');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doLookup({ studentNo: studentNo.trim(), fullName: fullName.trim() });
  };

  return (
    <PublicLayout
      title="Tra cứu ngày tình nguyện"
      subtitle={
        isAutoLoadedStudent
          ? 'Hiển thị trực tiếp kết quả ngày tình nguyện của tài khoản đang đăng nhập'
          : 'Trường Đại học Sư phạm Thành phố Hồ Chí Minh — Nhập MSSV kèm Họ tên hoặc chạm thẻ NFC'
      }
    >
      <div className="space-y-6">
        {isAutoLoadedStudent ? (
          <form
            onSubmit={handleSubmit}
            className="bg-slate-50/60 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-end gap-3 print:hidden"
          >
            <div className="flex-1 min-w-[160px]">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Từ ngày</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <div className="flex-1 min-w-[160px]">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Đến ngày</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" /> {loading ? 'Đang lọc...' : 'Lọc theo ngày'}
            </button>
          </form>
        ) : (
        <div className="bg-slate-50/60 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 print:hidden">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">MSSV</label>
                <input
                  type="text"
                  required
                  value={studentNo}
                  onChange={(e) => setStudentNo(e.target.value)}
                  placeholder="Nhập MSSV"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Họ và tên (xác minh)</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nhập họ và tên"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Từ ngày (tùy chọn)</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Đến ngày (tùy chọn)</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Search className="w-4 h-4" /> {loading ? 'Đang tra cứu...' : 'Tra cứu ngày tình nguyện'}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 empty:hidden">
            <NfcHardwareBar onUid={(uid) => doLookup({ uid })} compact />
          </div>
        </div>
        )}

        {data && (
          <div className="space-y-4">
            <div className="bg-[#1e3a5f] text-white rounded-2xl p-6 shadow-md flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-sky-200">Hồ sơ sinh viên</div>
                <div className="text-xl font-bold mt-0.5">{data.student.fullName}</div>
                <div className="text-xs text-sky-100 mt-1">
                  MSSV: <span className="font-mono font-bold">{data.student.studentNo}</span> • {data.student.department || '—'}
                </div>
              </div>
              <div className="bg-white/15 rounded-2xl px-5 py-3 text-center">
                <div className="text-[11px] text-sky-100">Tổng số ngày tình nguyện</div>
                <div className="text-3xl font-bold">{data.totalVolunteerDays}</div>
                <div className="text-[11px] text-sky-200">{data.totalActivities ?? data.records?.length ?? 0} hoạt động</div>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 font-bold text-sm text-slate-900 dark:text-white flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> Lịch sử hoạt động đã được công nhận
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold print:hidden"
                >
                  <Printer className="w-3.5 h-3.5" /> In / Lưu PDF
                </button>
              </div>
              {data.records.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">Chưa có hoạt động tình nguyện nào được ghi nhận</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.records.map((r: any) => (
                    <div key={r.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{r.activityName}</div>
                        <div className="text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" /> {formatDateVN(r.activityDate)}
                        </div>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold shrink-0">
                        +{r.volunteerDays} ngày
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </PublicLayout>
  );
}
