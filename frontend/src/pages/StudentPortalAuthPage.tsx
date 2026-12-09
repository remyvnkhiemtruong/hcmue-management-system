import { useVolunteerLookupEnabled } from '../hooks/useVolunteerLookupEnabled';
import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  LogOut,
  Award,
  Calendar,
  Clock,
  KeyRound,
  HeartHandshake,
  CreditCard,
  Search,
  CheckCircle2,
  ClipboardList,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';
import FirstLoginPasswordModal from '../components/FirstLoginPasswordModal';

export default function StudentPortalAuthPage() {
  const navigate = useNavigate();
  const [me, setMe] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showPwModal, setShowPwModal] = useState(false);
  const [photoOk, setPhotoOk] = useState(true);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [ongoing, setOngoing] = useState<any[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [cancellingShift, setCancellingShift] = useState<string | null>(null);
  const volunteerLookupEnabled = useVolunteerLookupEnabled();

  const cancelShift = async (registrationId: string) => {
    if (cancellingShift || !window.confirm('Hủy đăng ký ca này?')) return;
    setCancellingShift(registrationId);
    try {
      await api.post('/activities/public/shifts/cancel', { registrationId });
      setMe((previous: any) => previous && ({
        ...previous, shiftRegistrations: previous.shiftRegistrations.filter((shift: any) => shift.id !== registrationId),
      }));
      toast.success('Đã hủy ca tình nguyện');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thể hủy ca');
    } finally {
      setCancellingShift(null);
    }
  };

  const loadMe = async () => {
    try {
      const [meRes, actRes] = await Promise.all([
        api.get('/auth/student/me'),
        api.get('/activities/public/list'),
      ]);
      setMe(meRes);
      setOngoing(actRes.data || []);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMe();
  }, []);

  const filteredRecords = useMemo(() => {
    const list: any[] = me?.volunteerRecords || [];
    const q = historyQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => String(r.activityName || '').toLowerCase().includes(q));
  }, [me?.volunteerRecords, historyQuery]);

  const handleLogout = async () => {
    try {
      await api.post('/auth/student/logout');
    } catch {
      // ignore
    }
    setMe(null);
    toast.success('Đã đăng xuất');
    navigate('/login', { replace: true });
  };

  const handleChangePw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('Mật khẩu xác nhận không khớp');
      return;
    }
    setChangingPw(true);
    try {
      await api.post('/auth/student/change-password', { currentPassword, newPassword });
      toast.success('Đã đổi mật khẩu thành công');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPwModal(false);
      loadMe();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi đổi mật khẩu');
    } finally {
      setChangingPw(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-400">
        Đang tải dữ liệu sinh viên...
      </div>
    );
  }

  // Unified login: redirect unauthenticated visitors directly to /login
  if (!me) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <FirstLoginPasswordModal
        open={Boolean(me?.student && !me.student.hasCustomPassword)}
        endpoint="/auth/student/change-password"
        accountLabel={me?.student ? `${me.student.fullName} (${me.student.studentNo})` : undefined}
        onSuccess={() => loadMe()}
        onLogout={handleLogout}
      />
      {/* Top Navigation */}
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <Link to="/student" className="flex items-center gap-2 font-bold text-sm text-[#1e3a5f] dark:text-white">
            <GraduationCap className="w-5 h-5" />
            <span>Cổng Sinh Viên HCMUE</span>
          </Link>
          <div className="flex items-center gap-3 text-xs">
            <Link to="/portal" className="text-slate-600 dark:text-slate-300 hover:text-[#1e3a5f] font-medium">
              Hoạt động mở
            </Link>
            {volunteerLookupEnabled && (            <Link to="/admin/volunteer-lookup" className="text-slate-600 dark:text-slate-300 hover:text-[#1e3a5f] font-medium">
              Tra cứu
            </Link>)}
            <button
              onClick={() => setShowPwModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium transition"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Đổi mật khẩu</span>
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 text-slate-700 dark:text-slate-200 font-medium transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto py-6 px-4 space-y-5">
        {/* Student Profile Hero */}
        <div className="bg-[#1e3a5f] text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 shadow-md">
          <div className="flex items-center gap-4">
            {photoOk && (
              <button
                type="button"
                onClick={() => setShowPhotoModal(true)}
                className="w-16 h-20 rounded-xl overflow-hidden border-2 border-white/30 bg-white/10 shrink-0 hover:ring-2 hover:ring-sky-300 transition"
                title="Bấm để xem ảnh thẻ"
              >
                <img
                  src={`/api/students/photo/${encodeURIComponent(me.student.studentNo)}`}
                  alt={me.student.fullName}
                  onError={() => setPhotoOk(false)}
                  className="w-full h-full object-cover"
                />
              </button>
            )}
            <div>
              <div className="text-xs text-sky-200">Xin chào sinh viên</div>
              <h1 className="text-2xl font-bold mt-0.5">{me.student.fullName}</h1>
              <div className="text-xs text-sky-100 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  MSSV: <span className="font-mono font-bold">{me.student.studentNo}</span>
                </span>
                <span>•</span>
                <span>{me.student.department || 'Chưa cập nhật đơn vị'}</span>
                {me.student.cohort && (
                  <>
                    <span>•</span>
                    <span>Khóa {me.student.cohort}</span>
                  </>
                )}
                {photoOk && (
                  <>
                    <span>•</span>
                    <button
                      type="button"
                      onClick={() => setShowPhotoModal(true)}
                      className="underline font-semibold text-sky-200 hover:text-white"
                    >
                      Xem ảnh thẻ
                    </button>
                  </>
                )}
              </div>
              <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-medium">
                <CreditCard className="w-3.5 h-3.5" />
                {me.student.hasRfid ? 'Đã liên kết thẻ sinh viên NFC/RFID' : 'Chưa liên kết thẻ NFC/RFID'}
              </div>
            </div>
          </div>
          {volunteerLookupEnabled && (
          <div className="flex items-center gap-3">
            <div className="bg-white/15 rounded-2xl px-5 py-3 text-center">
              <div className="text-[11px] text-sky-200">Tổng ngày tình nguyện</div>
              <div className="text-3xl font-bold leading-tight">{me.totalVolunteerDays}</div>
              <div className="text-[10px] text-sky-200 mt-0.5">{me.volunteerRecords.length} lượt ghi nhận</div>
            </div>
          </div>
          )}
        </div>

        {/* Ongoing Activities */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Hoạt động tình nguyện đang mở đăng ký ({ongoing.length})
          </h2>
          {ongoing.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">Hiện chưa có hoạt động nào đang mở đăng ký.</div>
          ) : (
            <div className="space-y-2.5">
              {ongoing.map((a) => (
                <div
                  key={a.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{a.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {formatDateVN(a.activityDate)} • {a.volunteerDays} ngày tình nguyện / buổi
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Link
                      to={a.shiftCount > 0 ? `/shift-register/${a.id}` : `/register/${a.id}`}
                      className="px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold"
                    >
                      {a.shiftCount > 0 ? 'Đăng ký & chọn lịch' : 'Đăng ký'}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Registered Activities */}
        {me.registrations?.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Hoạt động bạn đã đăng ký ({me.registrations.length})
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {me.registrations.map((r: any) => (
                <div key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{r.activity?.name}</div>
                    <div className="text-slate-400">{formatDateVN(r.activity?.activityDate)}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                    {vnLabel(r.status)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Registered Shifts */}
        {me.shiftRegistrations?.length > 0 && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Ca tình nguyện bạn đã đăng ký ({me.shiftRegistrations.length})
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {me.shiftRegistrations.map((s: any) => (
                <div key={s.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-white">{s.activityName}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel}
                    {s.timeRange ? ` (${s.timeRange})` : ''}
                  </span>
                  {s.canCancel && <button type="button" disabled={cancellingShift !== null}
                    onClick={() => cancelShift(s.id)} className="font-medium text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-400">
                    {cancellingShift === s.id ? 'Đang hủy…' : 'Hủy ca'}
                  </button>}
                </div>
              ))}
            </div>
          </div>
        )}

        {volunteerLookupEnabled && (

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-600" /> Lịch sử ngày tình nguyện đã công nhận ({me.volunteerRecords.length})
            </h2>
            {me.volunteerRecords.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="Tìm tên hoạt động..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-[#1e3a5f]"
                />
              </div>
            )}
          </div>

          {filteredRecords.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">
              {me.volunteerRecords.length === 0
                ? 'Bạn chưa có bản ghi ngày tình nguyện nào được công nhận.'
                : 'Không tìm thấy hoạt động phù hợp với từ khóa.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-96 overflow-y-auto pr-1">
              {filteredRecords.map((r: any) => (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white">{r.activityName}</div>
                    <div className="text-slate-400 flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3 shrink-0" /> {formatDateVN(r.activityDate) || 'Chưa cập nhật ngày'}
                    </div>
                  </div>
                  {Number(r.volunteerDays) > 0 ? (
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold">
                      +{r.volunteerDays} ngày
                    </span>
                  ) : (
                    <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold">
                      <CheckCircle2 className="w-3 h-3" /> Công nhận tham gia
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        )}
      </div>

      {/* Change Password Modal */}
      {showPwModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Đổi mật khẩu
              </h3>
              <button
                type="button"
                onClick={() => setShowPwModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangePw} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mật khẩu hiện tại</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mật khẩu mới</label>
                <input
                  type="password"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Xác nhận mật khẩu mới</label>
                <input
                  type="password"
                  minLength={6}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPwModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={changingPw}
                  className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold transition disabled:opacity-50"
                >
                  {changingPw ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {showPhotoModal && photoOk && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPhotoModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 max-w-sm w-full text-center space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-bold text-slate-900 dark:text-white">Ảnh thẻ sinh viên</div>
            <img
              src={`/api/students/photo/${encodeURIComponent(me.student.studentNo)}`}
              alt={me.student.fullName}
              className="w-56 h-72 object-cover rounded-xl mx-auto border border-slate-200 dark:border-slate-700 shadow-sm"
            />
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <strong>{me.student.fullName}</strong> • <span className="font-mono">{me.student.studentNo}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowPhotoModal(false)}
              className="px-4 py-1.5 rounded-lg bg-[#1e3a5f] text-white text-xs font-semibold"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
