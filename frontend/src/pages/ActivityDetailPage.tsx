import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  MapPin,
  Award,
  Trash2,
  Save,
  Copy,
  Users,
  CheckCircle2,
  Plus,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDateVN, formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function ActivityDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [activity, setActivity] = useState<any>(null);
  const [tab, setTab] = useState<'OVERVIEW' | 'SHIFTS' | 'REGISTRATIONS' | 'APPROVALS'>('OVERVIEW');

  // Overview edit state
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [activityDate, setActivityDate] = useState('');
  const [volunteerDays, setVolunteerDays] = useState('1');
  const [capacity, setCapacity] = useState('');
  const [status, setStatus] = useState('REGISTRATION_OPEN');

  // Shifts
  const [shifts, setShifts] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupMaxPerShift, setGroupMaxPerShift] = useState('5');
  const [shiftDate, setShiftDate] = useState('');
  const [sessionLabel, setSessionLabel] = useState('Sáng');
  const [timeRange, setTimeRange] = useState('07:30 - 11:30');
  const [shiftCapacity, setShiftCapacity] = useState('20');

  // Registrations & Approvals
  const [registrations, setRegistrations] = useState<any[]>([]);
  const [addMssv, setAddMssv] = useState('');
  const [approvals, setApprovals] = useState<any[]>([]);

  const loadAll = async () => {
    if (!id) return;
    try {
      const [actRes, shRes, grpRes, regRes, appRes] = await Promise.all([
        api.get(`/activities/${id}`),
        api.get(`/activities/${id}/shifts`),
        api.get(`/activities/${id}/groups`).catch(() => ({ data: [] })),
        api.get(`/activities/${id}/registrations`),
        api.get(`/activities/${id}/approvals`),
      ]);
      const a = actRes.data;
      setActivity(a);
      setName(a.name || '');
      setDescription(a.description || '');
      setLocation(a.location || '');
      setOrganizer(a.organizer || '');
      setActivityDate(a.activityDate ? String(a.activityDate).slice(0, 10) : '');
      setVolunteerDays(String(Number(a.volunteerDays || 1)));
      setCapacity(a.capacity ? String(a.capacity) : '');
      setStatus(a.status || 'REGISTRATION_OPEN');
      const shiftRank = (s: any) => {
        const lbl = String(s.sessionLabel || '').toLowerCase();
        if (lbl.includes('sáng') || lbl.includes('sang')) return 0;
        if (lbl.includes('chiều') || lbl.includes('chieu')) return 1;
        if (lbl.includes('tối') || lbl.includes('toi')) return 2;
        return 3;
      };
      const sortedShifts = [...(shRes.data || [])].sort(
        (a, b) =>
          String(a.shiftDate || '').localeCompare(String(b.shiftDate || '')) ||
          shiftRank(a) - shiftRank(b) ||
          String(a.timeRange || '').localeCompare(String(b.timeRange || ''))
      );
      setShifts(sortedShifts);
      setGroups(grpRes.data || []);
      setRegistrations(regRes.data || []);
      setApprovals(appRes.data || []);
    } catch {
      toast.error('Không tìm thấy hoạt động');
      navigate('/admin/activities');
    }
  };

  useEffect(() => {
    loadAll();
  }, [id]);

  const handleSaveOverview = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.patch(`/activities/${id}`, {
      name,
      description: description || null,
      location: location || null,
      organizer: organizer || null,
      activityDate: activityDate || null,
      volunteerDays: Number(volunteerDays),
      capacity: capacity ? Number(capacity) : null,
      status,
    });
    toast.success('Đã lưu chi tiết hoạt động');
    loadAll();
  };

  const handleDeleteActivity = async () => {
    const ok = window.confirm(
      `Xác nhận XÓA VĨNH VIỄN hoạt động "${activity?.name}" kèm lịch ca và danh sách đăng ký?`
    );
    if (!ok) return;
    await api.delete(`/activities/${id}?force=true`);
    toast.success('Đã xóa hoạt động tình nguyện');
    navigate('/admin/activities');
  };

  const handleAddShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftDate) return;
    await api.post(`/activities/${id}/shifts`, {
      shiftDate,
      sessionLabel,
      timeRange,
      capacity: shiftCapacity ? Number(shiftCapacity) : null,
    });
    toast.success(`Đã thêm Ca ${sessionLabel} ngày ${shiftDate}`);
    loadAll();
  };

  const handleAddRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addMssv.trim()) return;
    const res = await api.post(`/activities/${id}/registrations`, { studentNo: addMssv.trim() });
    if (res.added > 0) {
      toast.success('Đã thêm sinh viên vào danh sách đăng ký');
      setAddMssv('');
      loadAll();
    } else {
      toast.error('Không tìm thấy MSSV hoặc sinh viên đã đăng ký rồi');
    }
  };

  const copyLink = (path: string, label: string) => {
    const url = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(url);
    toast.success(`Đã sao chép ${label}`);
  };

  if (!activity) {
    return <div className="py-12 text-center text-sm text-slate-400">Đang tải chi tiết hoạt động...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/admin/activities" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách hoạt động
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() =>
              copyLink(
                shifts.length > 0 ? `/shift-register/${activity.id}` : `/register/${activity.id}`,
                'liên kết đăng ký'
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
          >
            <Copy className="w-3.5 h-3.5" /> Sao chép liên kết đăng ký
          </button>
          <button
            onClick={handleDeleteActivity}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white text-xs font-medium transition"
          >
            <Trash2 className="w-3.5 h-3.5" /> Xóa hoạt động
          </button>
        </div>
      </div>

      {/* Header Card */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{activity.name}</h1>
        <div className="flex flex-wrap gap-4 mt-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {formatDateVN(activity.activityDate)}</span>
          <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {activity.location || 'Chưa cập nhật địa điểm'}</span>
          <span className="inline-flex items-center gap-1 font-semibold text-[#1e3a5f] dark:text-sky-400"><Award className="w-3.5 h-3.5" /> {Number(activity.volunteerDays)} ngày tình nguyện / buổi</span>
          <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5" /> {registrations.length} đăng ký • {shifts.length} ca</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['OVERVIEW', 'Thông tin chi tiết'],
            ['SHIFTS', `Lịch ca Sáng/Chiều (${shifts.length})`],
            ['REGISTRATIONS', `Danh sách đăng ký (${registrations.length})`],
            ['APPROVALS', `Xét duyệt (${approvals.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
              tab === key
                ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6">
        {tab === 'OVERVIEW' && (
          <form onSubmit={handleSaveOverview} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Tên hoạt động</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Ngày tổ chức</label>
              <input type="date" value={activityDate} onChange={(e) => setActivityDate(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Số ngày TN / buổi</label>
              <input type="number" step="0.5" min="0" value={volunteerDays} onChange={(e) => setVolunteerDays(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Địa điểm</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Nhập địa điểm" className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Đơn vị tổ chức</label>
              <input value={organizer} onChange={(e) => setOrganizer(e.target.value)} placeholder="Nhập đơn vị tổ chức" className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Số lượng tối đa (để trống = không giới hạn)</label>
              <input type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div>
              <label className="block font-semibold mb-1">Trạng thái</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800">
                <option value="DRAFT">Nháp</option>
                <option value="REGISTRATION_OPEN">Đang mở đăng ký</option>
                <option value="REGISTRATION_CLOSED">Đã đóng đăng ký</option>
                <option value="IN_PROGRESS">Đang diễn ra</option>
                <option value="PENDING_APPROVAL">Chờ xét duyệt</option>
                <option value="COMPLETED">Hoàn thành</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block font-semibold mb-1">Mô tả chi tiết / Yêu cầu</label>
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3.5 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
            </div>
            <div className="md:col-span-2 flex justify-end">
              <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1e3a5f] text-white font-semibold">
                <Save className="w-4 h-4" /> Lưu thay đổi
              </button>
            </div>
          </form>
        )}

        {tab === 'SHIFTS' && (
          <div className="space-y-5">
            {/* Phân nhóm công việc (tùy chọn) */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 space-y-3 text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Phân nhóm công việc ({groups.length} nhóm) — Giới hạn SV mỗi nhóm trong từng ca
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!groupName.trim()) return;
                  try {
                    await api.post(`/activities/${id}/groups`, {
                      name: groupName.trim(),
                      description: groupDesc.trim() || null,
                      maxPerShift: groupMaxPerShift ? Number(groupMaxPerShift) : null,
                    });
                    setGroupName('');
                    setGroupDesc('');
                    toast.success('Đã thêm nhóm công việc');
                    loadAll();
                  } catch (err: any) {
                    toast.error(err?.message || 'Không thể thêm nhóm');
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Tên nhóm (VD: Nhóm Tiếp nhận, Nhóm Nhập liệu...)"
                  className="sm:col-span-4 px-3 py-2 rounded-lg border bg-white dark:bg-slate-900"
                />
                <input
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Mô tả công việc (tùy chọn)"
                  className="sm:col-span-4 px-3 py-2 rounded-lg border bg-white dark:bg-slate-900"
                />
                <input
                  type="number"
                  min="1"
                  value={groupMaxPerShift}
                  onChange={(e) => setGroupMaxPerShift(e.target.value)}
                  placeholder="Giới hạn SV/nhóm/ca"
                  className="sm:col-span-2 px-3 py-2 rounded-lg border bg-white dark:bg-slate-900"
                />
                <button type="submit" className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#1e3a5f] text-white font-semibold flex items-center justify-center gap-1">
                  <Plus className="w-3.5 h-3.5" /> Thêm nhóm
                </button>
              </form>
              {groups.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {groups.map((g: any) => (
                    <div key={g.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                      <span className="font-semibold text-[#1e3a5f] dark:text-sky-400">{g.name}</span>
                      <span className="text-slate-500">({g.maxPerShift ? `Tối đa ${g.maxPerShift} SV/ca` : 'Không giới hạn'})</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const nextMax = window.prompt(`Sửa giới hạn SV/ca cho "${g.name}" (để trống = không giới hạn):`, g.maxPerShift ? String(g.maxPerShift) : '');
                          if (nextMax === null) return;
                          await api.patch(`/activities/groups/${g.id}`, { maxPerShift: nextMax.trim() ? Number(nextMax.trim()) : null });
                          toast.success('Đã cập nhật giới hạn nhóm');
                          loadAll();
                        }}
                        className="text-sky-600 hover:underline font-medium"
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Xóa nhóm "${g.name}"?`)) return;
                          await api.delete(`/activities/groups/${g.id}`);
                          toast.success('Đã xóa nhóm');
                          loadAll();
                        }}
                        className="text-rose-600 hover:underline"
                      >
                        Xóa
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleAddShift} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs">
              <input type="date" required value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} className="px-3 py-2 rounded-xl border" />
              <select
                value={sessionLabel}
                onChange={(e) => {
                  setSessionLabel(e.target.value);
                  setTimeRange(e.target.value === 'Sáng' ? '07:30 - 11:30' : e.target.value === 'Chiều' ? '13:30 - 17:00' : '18:00 - 21:00');
                }}
                className="px-3 py-2 rounded-xl border"
              >
                <option value="Sáng">Ca Sáng</option>
                <option value="Chiều">Ca Chiều</option>
                <option value="Tối">Ca Tối</option>
              </select>
              <input value={timeRange} onChange={(e) => setTimeRange(e.target.value)} placeholder="Khung giờ" className="px-3 py-2 rounded-xl border" />
              <input type="number" min="1" value={shiftCapacity} onChange={(e) => setShiftCapacity(e.target.value)} placeholder="Chỉ tiêu" className="px-3 py-2 rounded-xl border" />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold flex items-center justify-center gap-1">
                <Plus className="w-4 h-4" /> Thêm Ca
              </button>
            </form>

            <div className="space-y-3">
              {shifts.map((s) => (
                <div key={s.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="font-bold">
                      {s.dayOfWeek} ({formatDateVN(s.shiftDate)}) — Ca {s.sessionLabel} ({s.timeRange || '—'}) • {s._count.registrations}/{s.capacity || '∞'} SV
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={async () => {
                          const nextTime = window.prompt(`Nhập khung giờ mới cho Ca ${s.sessionLabel} (${formatDateVN(s.shiftDate)}):`, s.timeRange || '');
                          if (nextTime === null) return;
                          const nextCap = window.prompt('Nhập chỉ tiêu sinh viên (để trống = không giới hạn):', s.capacity ? String(s.capacity) : '');
                          if (nextCap === null) return;
                          try {
                            await api.patch(`/activities/shifts/${s.id}`, {
                              timeRange: nextTime.trim(),
                              capacity: nextCap.trim() ? Number(nextCap.trim()) : null,
                            });
                            toast.success('Đã cập nhật giờ ca trực');
                            loadAll();
                          } catch (err: any) {
                            toast.error(err?.message || 'Không thể cập nhật ca trực');
                          }
                        }}
                        className="text-[#1e3a5f] dark:text-sky-400 font-semibold hover:underline"
                      >
                        Sửa giờ ca
                      </button>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`Xóa Ca ${s.sessionLabel} (${formatDateVN(s.shiftDate)})?`)) return;
                          await api.delete(`/activities/shifts/${s.id}`);
                          toast.success('Đã xóa ca');
                          loadAll();
                        }}
                        className="text-rose-600 hover:underline"
                      >
                        Xóa ca
                      </button>
                    </div>
                  </div>
                  {s.registrations?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {s.registrations.map((r: any) => (
                        <span key={r.id} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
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

        {tab === 'REGISTRATIONS' && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleAddRegistration} className="flex gap-2 max-w-md">
              <input value={addMssv} onChange={(e) => setAddMssv(e.target.value)} placeholder="Thêm nhanh sinh viên bằng MSSV..." className="flex-1 px-3 py-2 rounded-xl border" />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold">Thêm</button>
            </form>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2">MSSV</th>
                  <th className="py-2">Họ tên</th>
                  <th className="py-2">Đơn vị</th>
                  <th className="py-2">Thời gian đăng ký</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {registrations.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 font-mono font-semibold">{r.student.studentNo}</td>
                    <td className="py-2.5">{r.student.fullName}</td>
                    <td className="py-2.5 text-slate-500">{r.student.department || '—'}</td>
                    <td className="py-2.5 text-slate-500">{formatDateTimeVN(r.registrationTime)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'APPROVALS' && (
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <p className="text-slate-500 dark:text-slate-400">
                Chỉ sinh viên đã điểm danh đủ <strong>Đầu ca (Vào)</strong> và <strong>Cuối ca (Ra)</strong> trong cùng buổi mới được cộng ngày tình nguyện.
              </p>
              <button
                onClick={async () => {
                  const ids = approvals.filter((a) => a.eligible && a.approvalStatus !== 'APPROVED').map((a) => a.studentId);
                  if (ids.length === 0) {
                    toast.info('Không có sinh viên đủ điều kiện chờ duyệt');
                    return;
                  }
                  try {
                    const res = await api.post(`/activities/${id}/approve-bulk`, { studentIds: ids });
                    toast.success(`Đã duyệt hàng loạt ${res.approvedCount ?? ids.length} sinh viên`);
                    loadAll();
                  } catch (err: any) {
                    toast.error(err?.message || 'Lỗi duyệt hàng loạt');
                  }
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium"
              >
                Duyệt tất cả đủ điều kiện
              </button>
            </div>
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2">MSSV</th>
                  <th className="py-2">Họ tên</th>
                  <th className="py-2">Điểm danh (Vào / Ra)</th>
                  <th className="py-2">Ngày tình nguyện</th>
                  <th className="py-2">Trạng thái</th>
                  <th className="py-2 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {approvals.map((a) => (
                  <tr key={a.studentId}>
                    <td className="py-2.5 font-mono">{a.studentNo}</td>
                    <td className="py-2.5 font-medium">{a.fullName}</td>
                    <td className="py-2.5 space-x-1.5">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${a.hasCheckIn ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                        Vào {a.hasCheckIn ? '✓' : '✗'}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${a.hasCheckOut ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                        Ra {a.hasCheckOut ? '✓' : '✗'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">({a.completedSessions || 0} buổi đủ)</span>
                    </td>
                    <td className="py-2.5 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                      {a.approvalStatus === 'APPROVED' ? a.approvedDays : a.suggestedDays || 0} ngày
                    </td>
                    <td className="py-2.5 font-medium">{vnLabel(a.approvalStatus)}</td>
                    <td className="py-2.5 text-right">
                      {a.eligible ? (
                        <button
                          onClick={async () => {
                            try {
                              await api.post(`/activities/${id}/approve`, { studentId: a.studentId });
                              toast.success('Đã duyệt và cộng ngày tình nguyện');
                              loadAll();
                            } catch (err: any) {
                              toast.error(err?.message || 'Không thể duyệt khi chưa đủ Vào & Ra');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> {a.approvalStatus === 'APPROVED' ? 'Cập nhật duyệt' : 'Duyệt'}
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
    </div>
  );
}
