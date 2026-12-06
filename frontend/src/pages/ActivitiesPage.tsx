import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, CheckCircle2, Users, Trash2, Eye } from 'lucide-react';
import { api } from '../services/api';
import { formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function ActivitiesPage() {
  const [activities, setActivities] = useState<any[]>([]);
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
  const [shiftActivity, setShiftActivity] = useState<any>(null);
  const [shifts, setShifts] = useState<any[]>([]);
  const [newShiftDate, setNewShiftDate] = useState('');
  const [newShiftSession, setNewShiftSession] = useState('Sáng');
  const [newShiftTime, setNewShiftTime] = useState('07:30 - 11:30');
  const [newShiftCapacity, setNewShiftCapacity] = useState('20');

  const load = async () => {
    const res = await api.get('/activities');
    setActivities(res.data || []);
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
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi tạo hoạt động');
    } finally {
      setCreating(false);
    }
  };

  const openApprovals = async (act: any) => {
    setShiftActivity(null);
    setSelectedActivity(act);
    const res = await api.get(`/activities/${act.id}/approvals`);
    setApprovals(res.data || []);
  };

  const openShifts = async (act: any) => {
    setSelectedActivity(null);
    setShiftActivity(act);
    const res = await api.get(`/activities/${act.id}/shifts`);
    setShifts(res.data || []);
  };

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftActivity || !newShiftDate) return;
    await api.post(`/activities/${shiftActivity.id}/shifts`, {
      shiftDate: newShiftDate,
      sessionLabel: newShiftSession,
      timeRange: newShiftTime,
      capacity: newShiftCapacity ? Number(newShiftCapacity) : null,
    });
    toast.success(`Đã thêm ca ${newShiftSession} ngày ${newShiftDate}`);
    openShifts(shiftActivity);
  };

  const handleDeleteShift = async (shiftId: string) => {
    await api.delete(`/activities/shifts/${shiftId}`);
    toast.success('Đã xóa ca');
    if (shiftActivity) openShifts(shiftActivity);
  };

  const handleApprove = async (studentId: string) => {
    if (!selectedActivity) return;
    try {
      await api.post(`/activities/${selectedActivity.id}/approve`, { studentId });
      toast.success('Đã duyệt và cộng ngày tình nguyện');
      openApprovals(selectedActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể duyệt sinh viên chưa điểm danh đủ Vào & Ra');
    }
  };

  const handleApproveAllEligible = async () => {
    if (!selectedActivity) return;
    const ids = approvals.filter((a) => a.eligible && a.approvalStatus !== 'APPROVED').map((a) => a.studentId);
    if (ids.length === 0) {
      toast.info('Không có sinh viên đủ điều kiện (điểm danh đủ cả Vào & Ra) chờ duyệt');
      return;
    }
    try {
      const res = await api.post(`/activities/${selectedActivity.id}/approve-bulk`, { studentIds: ids });
      toast.success(`Đã duyệt hàng loạt ${res.approvedCount ?? ids.length} sinh viên`);
      openApprovals(selectedActivity);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi duyệt hàng loạt');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Hoạt động tình nguyện</h1>
          <p className="text-xs text-slate-500">Quản lý hoạt động, đăng ký và xét duyệt ngày tình nguyện</p>
        </div>
        <button
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold"
        >
          <Plus className="w-4 h-4" /> Tạo hoạt động
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Tên hoạt động tình nguyện *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nhập tên hoạt động"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Số ngày TN / buổi</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={volunteerDays}
                onChange={(e) => setVolunteerDays(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Chỉ tiêu SV / ca</label>
              <input
                type="number"
                min="1"
                value={shiftCapacity}
                onChange={(e) => setShiftCapacity(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày bắt đầu *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (!endDate) setEndDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày kết thúc *</label>
              <input
                type="date"
                required
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Các thứ trong tuần có hoạt động</label>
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
                        : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Các buổi trong ngày (tự tạo Ca & Điểm danh Đầu/Cuối ca)</label>
              <div className="flex flex-wrap gap-2 pt-1">
                {['Sáng', 'Chiều', 'Tối'].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => toggleSessionChoice(s)}
                    className={`px-3.5 py-1.5 rounded-xl border font-semibold transition ${
                      sessionsPerDay.includes(s)
                        ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                        : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    Ca {s}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Địa điểm</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Nhập địa điểm"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Đơn vị tổ chức</label>
              <input
                type="text"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="Nhập đơn vị tổ chức"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Trạng thái</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="REGISTRATION_OPEN">Đang mở đăng ký</option>
                <option value="IN_PROGRESS">Đang diễn ra</option>
                <option value="DRAFT">Nháp</option>
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="block font-semibold mb-1">Mô tả chi tiết / Yêu cầu</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Nhập nội dung công việc, trang phục, lưu ý cho tình nguyện viên..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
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
              Yêu cầu đăng ký trước khi điểm danh (Mặc định bắt buộc điểm danh Đầu ca & Cuối ca)
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl border">
                Hủy
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold">
                Tạo hoạt động & Buổi điểm danh
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500 uppercase text-[11px]">
              <th className="py-3 px-4">Tên hoạt động</th>
              <th className="py-3 px-4">Ngày tổ chức</th>
              <th className="py-3 px-4">Số ngày TN</th>
              <th className="py-3 px-4">Đăng ký / Điểm danh</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4 text-right">Xét duyệt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {activities.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Chưa có hoạt động tình nguyện nào
                </td>
              </tr>
            ) : (
              activities.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                    <Link to={`/admin/activities/${a.id}`} className="hover:text-[#1e3a5f] hover:underline">
                      {a.name}
                    </Link>
                  </td>
                  <td className="py-3 px-4">{formatDateVN(a.activityDate)}</td>
                  <td className="py-3 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">{Number(a.volunteerDays)}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {a._count.registrations} đăng ký / {a._count.attendanceRecords} điểm danh
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                      {vnLabel(a.status)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() => {
                        const url = `${window.location.origin}/register/${a.id}`;
                        navigator.clipboard?.writeText(url);
                        toast.success('Đã sao chép liên kết đăng ký');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Sao chép liên kết đăng ký tình nguyện"
                    >
                      Liên kết ĐK
                    </button>
                    <button
                      onClick={() => openShifts(a)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Cấu hình lịch ca Sáng/Chiều"
                    >
                      Lịch ca
                    </button>
                    <button
                      onClick={() => {
                        const url = `${window.location.origin}/shift-register/${a.id}`;
                        navigator.clipboard?.writeText(url);
                        toast.success('Đã sao chép liên kết đăng ký ca');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Sao chép liên kết đăng ký theo ca"
                    >
                      Liên kết ca
                    </button>
                    <Link
                      to={`/admin/activities/${a.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#1e3a5f] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                      title="Xem chi tiết hoạt động"
                    >
                      <Eye className="w-3.5 h-3.5" /> Chi tiết
                    </Link>
                    <button
                      onClick={() => openApprovals(a)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 font-medium transition"
                    >
                      <Users className="w-3.5 h-3.5" /> Duyệt
                    </button>
                    <button
                      onClick={async () => {
                        if (!window.confirm(`Xác nhận xóa vĩnh viễn hoạt động "${a.name}"?`)) return;
                        try {
                          await api.delete(`/activities/${a.id}?force=true`);
                          toast.success('Đã xóa hoạt động');
                          load();
                        } catch (err: any) {
                          toast.error(err?.message || 'Không thể xóa hoạt động');
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center"
                      title="Xóa hoạt động"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {shiftActivity && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">Lịch Ca tình nguyện: {shiftActivity.name}</h2>
            <a
              href={`/shift-register/${shiftActivity.id}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-[#1e3a5f] dark:text-sky-400 underline"
            >
              Mở trang đăng ký ca
            </a>
          </div>
          <form onSubmit={handleAddShift} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              type="date"
              required
              value={newShiftDate}
              onChange={(e) => setNewShiftDate(e.target.value)}
              className="px-3 py-2 rounded-xl border text-xs"
            />
            <select
              value={newShiftSession}
              onChange={(e) => {
                setNewShiftSession(e.target.value);
                setNewShiftTime(e.target.value === 'Sáng' ? '07:30 - 11:30' : e.target.value === 'Chiều' ? '13:30 - 17:00' : '18:00 - 21:00');
              }}
              className="px-3 py-2 rounded-xl border text-xs"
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
              className="px-3 py-2 rounded-xl border text-xs"
            />
            <input
              type="number"
              min="1"
              value={newShiftCapacity}
              onChange={(e) => setNewShiftCapacity(e.target.value)}
              placeholder="Chỉ tiêu SV"
              className="px-3 py-2 rounded-xl border text-xs"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold">
              + Thêm Ca
            </button>
          </form>

          <div className="space-y-3">
            {shifts.map((s) => (
              <div key={s.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-bold">
                    {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel} ({s.timeRange || '—'}) • {s._count.registrations}/{s.capacity || '∞'} SV
                  </div>
                  <button onClick={() => handleDeleteShift(s.id)} className="text-rose-600 hover:underline">
                    Xóa ca
                  </button>
                </div>
                {s.registrations?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {s.registrations.map((r: any) => (
                      <span key={r.id} className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                        {r.student.fullName} ({r.student.studentNo})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedActivity && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold">Xét duyệt: {selectedActivity.name}</h2>
            <button
              onClick={handleApproveAllEligible}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
            >
              Duyệt hàng loạt SV đủ điều kiện
            </button>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="py-2">MSSV</th>
                <th className="py-2">Họ tên</th>
                <th className="py-2">Điểm danh (Vào / Ra)</th>
                <th className="py-2">Ngày TN</th>
                <th className="py-2">Trạng thái</th>
                <th className="py-2 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {approvals.map((item) => (
                <tr key={item.studentId}>
                  <td className="py-2.5 font-mono">{item.studentNo}</td>
                  <td className="py-2.5 font-medium">{item.fullName}</td>
                  <td className="py-2.5 space-x-1.5">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${item.hasCheckIn ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                      Vào {item.hasCheckIn ? '✓' : '✗'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${item.hasCheckOut ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                      Ra {item.hasCheckOut ? '✓' : '✗'}
                    </span>
                    <span className="text-slate-500">({item.completedSessions || 0} buổi đủ)</span>
                  </td>
                  <td className="py-2.5 font-semibold text-[#1e3a5f]">
                    {item.approvalStatus === 'APPROVED' ? item.approvedDays : item.suggestedDays || 0} ngày
                  </td>
                  <td className="py-2.5 font-semibold">{vnLabel(item.approvalStatus)}</td>
                  <td className="py-2.5 text-right space-x-2">
                    {item.eligible ? (
                      <button
                        onClick={() => handleApprove(item.studentId)}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> {item.approvalStatus === 'APPROVED' ? 'Cập nhật duyệt' : 'Duyệt'}
                      </button>
                    ) : (
                      <span className="text-rose-500 font-medium">Chưa đủ Vào &amp; Ra</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
