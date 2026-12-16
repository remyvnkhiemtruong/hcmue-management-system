import React, { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Plus, CheckCircle2, Users, Trash2, Eye, Copy } from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function ActivitiesPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isSuperAdmin = Boolean(outlet?.isSuperAdmin);
  const isDelegatedStudent = Boolean(outlet?.isDelegatedStudent);
  const canViewManage = isSuperAdmin || Boolean(outlet?.admin?.permissions?.canManageVolunteer);
  const canMutateManage = !isDelegatedStudent && canViewManage;
  const [activities, setActivities] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [status, setStatus] = useState('REGISTRATION_OPEN');
  const [volunteerDays, setVolunteerDays] = useState('1');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const [sessionsPerDay, setSessionsPerDay] = useState<string[]>(['Sáng', 'Chiều']);
  const [shiftCapacity, setShiftCapacity] = useState('30');
  const [requireRegistration, setRequireRegistration] = useState(false);

  const [selectedActivity, setSelectedActivity] = useState<any>(null);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [approvingBulk, setApprovingBulk] = useState(false);

  const [shiftActivity, setShiftActivity] = useState<any>(null);
  const [shifts, setShifts] = useState<any[]>([]);
  const [loadingShifts, setLoadingShifts] = useState(false);
  const [addingShift, setAddingShift] = useState(false);
  const [deletingShiftId, setDeletingShiftId] = useState<string | null>(null);
  const [deletingActivityId, setDeletingActivityId] = useState<string | null>(null);

  const [newShiftDate, setNewShiftDate] = useState('');
  const [newShiftSession, setNewShiftSession] = useState('Sáng');
  const [newShiftTime, setNewShiftTime] = useState('07:30 - 11:30');
  const [newShiftCapacity, setNewShiftCapacity] = useState('20');

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/activities');
      setActivities(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải danh sách hoạt động');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleSessionChoice = (label: string) => {
    setSessionsPerDay((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]));
  };

  const toggleDayOfWeek = (day: number) => {
    setDaysOfWeek((prev) => (prev.includes(day) ? prev.filter((x) => x !== day) : [...prev, day]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const res = await api.post('/activities', {
        name,
        description: description || null,
        location: location || null,
        organizer: organizer || null,
        volunteerDays: Number(volunteerDays),
        startDate: startDate || null,
        endDate: endDate || startDate || null,
        daysOfWeek,
        sessionsPerDay,
        shiftCapacity: shiftCapacity ? Number(shiftCapacity) : null,
        requireRegistration,
        requiredAttendanceRounds: 2,
        status,
      });
      toast.success(
        `Đã tạo hoạt động (${res.createdShiftsCount || 0} ca). Buổi điểm danh sẽ tự mở đúng ngày (Sáng 05:00, Chiều 12:00, Tối 17:00).`
      );
      setShowCreate(false);
      setName('');
      setDescription('');
      setLocation('');
      setOrganizer('');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi tạo hoạt động');
    } finally {
      setCreating(false);
    }
  };

  const openApprovals = async (act: any) => {
    setShiftActivity(null);
    setSelectedActivity(act);
    setApprovals([]);
    setLoadingApprovals(true);
    try {
      const res = await api.get(`/activities/${act.id}/approvals`);
      setApprovals(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải danh sách xét duyệt');
    } finally {
      setLoadingApprovals(false);
    }
  };

  const openShifts = async (act: any) => {
    setSelectedActivity(null);
    setShiftActivity(act);
    setShifts([]);
    setLoadingShifts(true);
    try {
      const res = await api.get(`/activities/${act.id}/shifts`);
      setShifts(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải lịch ca tình nguyện');
    } finally {
      setLoadingShifts(false);
    }
  };

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftActivity || !newShiftDate || addingShift) return;
    setAddingShift(true);
    try {
      await api.post(`/activities/${shiftActivity.id}/shifts`, {
        shiftDate: newShiftDate,
        sessionLabel: newShiftSession,
        timeRange: newShiftTime,
        capacity: newShiftCapacity ? Number(newShiftCapacity) : null,
      });
      toast.success(`Đã thêm ca ${newShiftSession} ngày ${newShiftDate}`);
      await openShifts(shiftActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể thêm ca mới');
    } finally {
      setAddingShift(false);
    }
  };

  const handleDeleteShift = async (shift: any) => {
    if (deletingShiftId) return;
    if (!window.confirm(`Xác nhận xóa Ca ${shift.sessionLabel} (${formatDateVN(shift.shiftDate)})?`)) return;
    setDeletingShiftId(shift.id);
    try {
      await api.delete(`/activities/shifts/${shift.id}`);
      toast.success('Đã xóa ca');
      if (shiftActivity) await openShifts(shiftActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa ca');
    } finally {
      setDeletingShiftId(null);
    }
  };

  const handleApprove = async (studentId: string) => {
    if (!selectedActivity || approvingId) return;
    setApprovingId(studentId);
    try {
      await api.post(`/activities/${selectedActivity.id}/approve`, { studentId });
      toast.success('Đã duyệt và cộng ngày tình nguyện');
      await openApprovals(selectedActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể duyệt sinh viên chưa điểm danh đủ Vào & Ra');
    } finally {
      setApprovingId(null);
    }
  };

  const handleApproveAllEligible = async () => {
    if (!selectedActivity || approvingBulk) return;
    const ids = approvals.filter((a) => a.eligible && a.approvalStatus !== 'APPROVED').map((a) => a.studentId);
    if (ids.length === 0) {
      toast.info('Không có sinh viên đủ điều kiện (điểm danh đủ cả Vào & Ra) chờ duyệt');
      return;
    }
    setApprovingBulk(true);
    try {
      const res = await api.post(`/activities/${selectedActivity.id}/approve-bulk`, { studentIds: ids });
      toast.success(`Đã duyệt hàng loạt ${res.approvedCount ?? ids.length} sinh viên`);
      await openApprovals(selectedActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi duyệt hàng loạt');
    } finally {
      setApprovingBulk(false);
    }
  };

  const handleCopyLink = async (a: any) => {
    const hasShifts = (a._count?.shifts ?? a.shiftCount ?? 0) > 0;
    const url = `${window.location.origin}${hasShifts ? '/shift-register/' : '/register/'}${a.id}`;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Trình duyệt không hỗ trợ sao chép tự động');
      }
      await navigator.clipboard.writeText(url);
      toast.success('Đã sao chép liên kết đăng ký');
    } catch {
      toast.error(`Không thể tự sao chép. Liên kết: ${url}`);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Hoạt động tình nguyện</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Quản lý hoạt động, đăng ký và xét duyệt ngày tình nguyện</p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition"
        >
          <Plus className="w-4 h-4" /> Tạo hoạt động
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Tên hoạt động tình nguyện *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nhập tên hoạt động"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Số ngày TN / buổi</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={volunteerDays}
                onChange={(e) => setVolunteerDays(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Chỉ tiêu SV / ca</label>
              <input
                type="number"
                min="1"
                value={shiftCapacity}
                onChange={(e) => setShiftCapacity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Ngày bắt đầu *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (!endDate) setEndDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Ngày kết thúc *</label>
              <input
                type="date"
                required
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Các thứ trong tuần có hoạt động</label>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { d: 1, label: 'T2' },
                  { d: 2, label: 'T3' },
                  { d: 3, label: 'T4' },
                  { d: 4, label: 'T5' },
                  { d: 5, label: 'T6' },
                  { d: 6, label: 'T7' },
                  { d: 0, label: 'CN' },
                ].map((item) => (
                  <button
                    key={item.d}
                    type="button"
                    onClick={() => toggleDayOfWeek(item.d)}
                    className={`px-2.5 py-1.5 rounded-xl border font-semibold transition ${
                      daysOfWeek.includes(item.d)
                        ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Các buổi trong ngày (tự tạo Ca &amp; Điểm danh Đầu/Cuối ca)</label>
              <div className="flex flex-wrap gap-2 pt-1">
                {['Sáng', 'Chiều', 'Tối'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSessionChoice(s)}
                    className={`px-3.5 py-1.5 rounded-xl border font-semibold transition ${
                      sessionsPerDay.includes(s)
                        ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Ca {s}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Địa điểm</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Nhập địa điểm"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Đơn vị tổ chức</label>
              <input
                type="text"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="Nhập đơn vị tổ chức"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Trạng thái</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="REGISTRATION_OPEN">Đang mở đăng ký</option>
                <option value="IN_PROGRESS">Đang diễn ra</option>
                <option value="DRAFT">Nháp</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mô tả chi tiết / Yêu cầu</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Nhập nội dung công việc, trang phục, lưu ý cho tình nguyện viên..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireRegistration}
                onChange={(e) => setRequireRegistration(e.target.checked)}
              />
              Yêu cầu đăng ký trước khi điểm danh (Mặc định bắt buộc điểm danh Đầu ca &amp; Cuối ca)
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={creating}
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
              >
                {creating ? 'Đang tạo...' : 'Tạo hoạt động & Buổi điểm danh'}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
              <th className="py-3 px-4">Tên hoạt động</th>
              <th className="py-3 px-4">Ngày tổ chức</th>
              <th className="py-3 px-4">Số ngày TN</th>
              <th className="py-3 px-4">Đăng ký / Điểm danh</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Đang tải danh sách hoạt động...
                </td>
              </tr>
            ) : activities.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Chưa có hoạt động tình nguyện nào
                </td>
              </tr>
            ) : (
              activities.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                    <Link to={`/admin/activities/${a.id}`} className="hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:underline">
                      {a.name}
                    </Link>
                  </td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">{formatDateVN(a.activityDate)}</td>
                  <td className="py-3 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">{Number(a.volunteerDays ?? 0)}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {a._count?.registrations ?? 0} đăng ký / {a._count?.attendanceRecords ?? 0} điểm danh
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                      {vnLabel(a.status)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleCopyLink(a)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Sao chép liên kết đăng ký"
                    >
                      Liên kết ĐK
                    </button>
                    {canViewManage && (
                      <button
                        type="button"
                        onClick={() => openShifts(a)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                        title="Cấu hình lịch ca Sáng/Chiều"
                      >
                        Lịch ca
                      </button>
                    )}
                    <Link
                      to={`/admin/activities/${a.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#1e3a5f] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Xem chi tiết hoạt động"
                    >
                      <Eye className="w-3.5 h-3.5" /> Chi tiết
                    </Link>
                    {canViewManage && (
                      <button
                        type="button"
                        onClick={() => openApprovals(a)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      >
                        <Users className="w-3.5 h-3.5" /> Duyệt
                      </button>
                    )}
                    {canMutateManage && (
                      <button
                        type="button"
                        disabled={deletingActivityId === a.id}
                        onClick={async () => {
                          if (!window.confirm(`Xác nhận xóa vĩnh viễn hoạt động "${a.name}"?`)) return;
                          setDeletingActivityId(a.id);
                          try {
                            await api.delete(`/activities/${a.id}?force=true`);
                            toast.success('Đã xóa hoạt động');
                            if (selectedActivity?.id === a.id) setSelectedActivity(null);
                            if (shiftActivity?.id === a.id) setShiftActivity(null);
                            await load();
                          } catch (err: any) {
                            toast.error(err?.message || 'Không thể xóa hoạt động');
                          } finally {
                            setDeletingActivityId(null);
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center disabled:opacity-40"
                        title="Xóa hoạt động"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {canViewManage && shiftActivity && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Lịch Ca tình nguyện: {shiftActivity.name}</h2>
            <button
              type="button"
              onClick={() => handleCopyLink(shiftActivity)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1e3a5f] dark:text-sky-400 hover:underline"
            >
              <Copy className="w-3.5 h-3.5" /> Sao chép liên kết đăng ký ca
            </button>
          </div>
          {canMutateManage && (
            <form onSubmit={handleAddShift} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="date"
                required
                value={newShiftDate}
                onChange={(e) => setNewShiftDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
              />
              <select
                value={newShiftSession}
                onChange={(e) => {
                  setNewShiftSession(e.target.value);
                  setNewShiftTime(e.target.value === 'Sáng' ? '07:30 - 11:30' : e.target.value === 'Chiều' ? '13:30 - 17:00' : '18:00 - 21:00');
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
              >
                <option value="Sáng">Ca Sáng</option>
                <option value="Chiều">Ca Chiều</option>
                <option value="Tối">Ca Tối</option>
              </select>
              <input
                type="text"
                value={newShiftTime}
                onChange={(e) => setNewShiftTime(e.target.value)}
                placeholder="Khung giờ"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
              />
              <input
                type="number"
                min="1"
                value={newShiftCapacity}
                onChange={(e) => setNewShiftCapacity(e.target.value)}
                placeholder="Chỉ tiêu SV"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
              />
              <button type="submit" disabled={addingShift} className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50">
                {addingShift ? 'Đang thêm...' : '+ Thêm Ca'}
              </button>
            </form>
          )}

          {loadingShifts ? (
            <div className="py-8 text-center text-xs text-slate-400">Đang tải lịch ca...</div>
          ) : shifts.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              Chưa có ca tình nguyện nào
            </div>
          ) : (
            <div className="space-y-3">
              {shifts.map((s) => (
                <div key={s.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel} ({s.timeRange || '—'}) • {s._count?.registrations ?? s.registrations?.length ?? 0}/{s.capacity || '∞'} SV
                    </div>
                    {canMutateManage && (
                      <button
                        type="button"
                        disabled={deletingShiftId === s.id}
                        onClick={() => handleDeleteShift(s)}
                        className="text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                      >
                        {deletingShiftId === s.id ? 'Đang xóa...' : 'Xóa ca'}
                      </button>
                    )}
                  </div>
                  {s.registrations?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {s.registrations.map((r: any) => (
                        <span key={r.id} className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {r.student?.fullName || '—'} ({r.student?.studentNo || '—'})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {canViewManage && selectedActivity && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Xét duyệt: {selectedActivity.name}</h2>
            {canMutateManage && (
              <button
                type="button"
                disabled={approvingBulk || loadingApprovals}
                onClick={handleApproveAllEligible}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {approvingBulk ? 'Đang duyệt...' : 'Duyệt hàng loạt SV đủ điều kiện'}
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">MSSV</th>
                  <th className="py-2 pr-3">Họ tên</th>
                  <th className="py-2 pr-3">Điểm danh (Vào / Ra)</th>
                  <th className="py-2 pr-3">Ngày TN</th>
                  <th className="py-2 pr-3">Trạng thái</th>
                  {canMutateManage && <th className="py-2 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loadingApprovals ? (
                  <tr>
                    <td colSpan={canMutateManage ? 6 : 5} className="py-8 text-center text-slate-400">
                      Đang tải danh sách xét duyệt...
                    </td>
                  </tr>
                ) : approvals.length === 0 ? (
                  <tr>
                    <td colSpan={canMutateManage ? 6 : 5} className="py-8 text-center text-slate-400">
                      Chưa có sinh viên nào trong danh sách xét duyệt
                    </td>
                  </tr>
                ) : (
                  approvals.map((item) => (
                    <tr key={item.studentId}>
                      <td className="py-2.5 pr-3 font-mono text-slate-900 dark:text-slate-100">{item.studentNo}</td>
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">{item.fullName}</td>
                      <td className="py-2.5 pr-3 space-x-1.5 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${item.hasCheckIn ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                          Vào {item.hasCheckIn ? '✓' : '✗'}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${item.hasCheckOut ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                          Ra {item.hasCheckOut ? '✓' : '✗'}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">({item.completedSessions || 0} buổi đủ)</span>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-[#1e3a5f] dark:text-sky-400 whitespace-nowrap">
                        {item.approvalStatus === 'APPROVED' ? item.approvedDays : item.suggestedDays || 0} ngày
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">{vnLabel(item.approvalStatus)}</td>
                      {canMutateManage && (
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {item.eligible ? (
                            <button
                              type="button"
                              disabled={approvingId === item.studentId}
                              onClick={() => handleApprove(item.studentId)}
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-semibold disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> {item.approvalStatus === 'APPROVED' ? 'Cập nhật duyệt' : 'Duyệt'}
                            </button>
                          ) : (
                            <span className="text-rose-500 dark:text-rose-400 font-medium">Chưa đủ Vào &amp; Ra</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
