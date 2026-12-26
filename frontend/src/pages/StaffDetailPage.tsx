import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useOutletContext } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Save, Briefcase, Presentation, CreditCard, Trash2, X } from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { formatDateTimeVN, formatDateVN, vnLabel } from '../utils/format';
import { VN_ETHNICITIES } from '../constants/ethnicities';
import { toast } from 'sonner';

const STAFF_POSITIONS = [
  'Chủ tịch Hội đồng Trường',
  'Hiệu trưởng',
  'Phó Hiệu trưởng',
  'Trưởng phòng',
  'Phó Trưởng phòng',
  'Trưởng khoa',
  'Phó Trưởng khoa',
  'Giám đốc Trung tâm',
  'Phó Giám đốc Trung tâm',
  'Viện trưởng',
  'Phó Viện trưởng',
  'Trưởng bộ môn',
  'Phó Trưởng bộ môn',
  'Phụ trách bộ môn',
  'Chuyên viên chính',
  'Chuyên viên',
  'Giảng viên cao cấp',
  'Giảng viên chính',
  'Giảng viên',
  'Giáo viên',
  'Giáo viên mầm non',
  'Giáo viên trung học',
  'Nghiên cứu viên',
  'Thư viện viên',
  'Kỹ thuật viên',
  'Kế toán viên',
  'Bác sĩ',
  'Y sĩ',
  'Nhân viên',
];

export default function StaffDetailPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isSuperAdmin = Boolean(outlet?.isSuperAdmin);
  const canEdit = Boolean(isSuperAdmin || outlet?.admin?.permissions?.canManageAttendance);
  const { staffCode } = useParams<{ staffCode: string }>();
  const navigate = useNavigate();

  const [staff, setStaff] = useState<any>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [tab, setTab] = useState<'INFO' | 'CONFERENCES' | 'RFID' | 'ATTENDANCE'>('INFO');
  const [conferences, setConferences] = useState<any[]>([]);
  const [rfidHistory, setRfidHistory] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [rfidModal, setRfidModal] = useState<{ rfid: string; original: string | null } | null>(null);
  const [savingRfid, setSavingRfid] = useState(false);

  const [editForm, setEditForm] = useState({
    fullName: '',
    department: '',
    position: '',
    gender: '',
    ethnicity: '',
    birthplace: '',
    address: '',
    serviceRegistration: '',
    qrBarcode: '',
    cardNumber: '',
    cardIssuedDate: '',
  });

  const loadAll = async (activeRef?: { current: boolean }) => {
    if (!staffCode) return;
    setLoading(true);
    setError(null);
    const enc = encodeURIComponent(staffCode);
    const [stRes, rfidRes, attRes, confRes, filterRes] = await Promise.allSettled([
      api.get(`/students/${enc}`),
      api.get(`/students/${enc}/rfid-history`),
      api.get(`/students/${enc}/attendance`),
      api.get(`/students/${enc}/conferences`),
      api.get('/students/filters?personType=CAN_BO'),
    ]);
    if (activeRef && !activeRef.current) return;
    if (filterRes.status === 'fulfilled' && filterRes.value?.departments) {
      setDepartments(filterRes.value.departments);
    }
    if (stRes.status === 'fulfilled' && stRes.value?.data) {
      const d = stRes.value.data;
      setStaff(d);
      setEditForm({
        fullName: d.fullName || '',
        department: d.department || '',
        position: d.position || '',
        gender: d.gender || '',
        ethnicity: d.ethnicity || '',
        birthplace: d.birthplace || '',
        address: d.address || '',
        serviceRegistration: d.serviceRegistration || '',
        qrBarcode: d.qrBarcode || '',
        cardNumber: d.cardNumber || '',
        cardIssuedDate: d.cardIssuedDate || '',
      });
    } else {
      setError('Không tìm thấy hồ sơ cán bộ này.');
    }
    if (rfidRes.status === 'fulfilled') setRfidHistory(rfidRes.value?.data || []);
    if (attRes.status === 'fulfilled') setAttendance(attRes.value?.data || []);
    if (confRes.status === 'fulfilled') setConferences(confRes.value?.data || []);
    setLoading(false);
  };

  useEffect(() => {
    const activeRef = { current: true };
    setStaff(null);
    loadAll(activeRef);
    return () => {
      activeRef.current = false;
    };
  }, [staffCode]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffCode || !canEdit) return;
    setSaving(true);
    try {
      const { qrBarcode: _qr, cardNumber: _cn, cardIssuedDate: _cid, ...payload } = editForm;
      const res = await api.patch(`/students/${encodeURIComponent(staffCode)}`, payload);
      setStaff((prev: any) => ({ ...prev, ...res.data }));
      toast.success('Đã cập nhật thông tin cán bộ');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật thông tin');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRfid = async (unlink = false) => {
    if (!staffCode || !rfidModal || savingRfid) return;
    setSavingRfid(true);
    try {
      const val = unlink ? '' : rfidModal.rfid.trim();
      if (!val) {
        await api.delete(`/students/${encodeURIComponent(staffCode)}/rfid`);
        toast.success('Đã gỡ liên kết thẻ RFID');
      } else {
        await api.patch(`/students/${encodeURIComponent(staffCode)}/rfid`, { rfid: val });
        toast.success('Đã cập nhật thẻ RFID');
      }
      setRfidModal(null);
      await loadAll();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật RFID');
    } finally {
      setSavingRfid(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!staff || !staffCode || deleting) return;
    if (!window.confirm(`Xác nhận xóa vĩnh viễn hồ sơ cán bộ "${staff.fullName}" (${staff.studentNo})?`)) return;
    setDeleting(true);
    try {
      await api.delete(`/students/${encodeURIComponent(staffCode)}`);
      toast.success(`Đã xóa hồ sơ cán bộ ${staff.fullName}`);
      navigate('/admin/staff');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa hồ sơ cán bộ');
      setDeleting(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-400">Đang tải hồ sơ cán bộ...</div>;
  }

  if (error || !staff) {
    return (
      <div className="space-y-4">
        <Link to="/admin/staff" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách cán bộ
        </Link>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          {error || 'Không tìm thấy hồ sơ cán bộ.'}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/admin/staff" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách cán bộ
        </Link>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => setRfidModal({ rfid: staff.rfid || '', original: staff.rfid || null })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
            >
              <CreditCard className="w-3.5 h-3.5" /> Cập nhật RFID
            </button>
          )}
          {isSuperAdmin && (
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteStaff}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-xs font-semibold disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" /> {deleting ? 'Đang xóa...' : 'Xóa hồ sơ'}
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#1e3a5f]/10 dark:bg-sky-500/15 flex items-center justify-center text-[#1e3a5f] dark:text-sky-400 shrink-0">
            <Briefcase className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{staff.fullName}</h1>
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold">
                Cán bộ / Giảng viên
              </span>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap gap-x-3 gap-y-1">
              <span>Mã cán bộ: <strong className="font-mono text-slate-800 dark:text-slate-200">{staff.studentNo}</strong></span>
              <span>Đơn vị: <strong className="text-slate-700 dark:text-slate-300">{staff.department || '—'}</strong></span>
              <span>Chức danh: <strong className="text-slate-700 dark:text-slate-300">{staff.position || '—'}</strong></span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-semibold tabular-nums">
            <Presentation className="w-4 h-4 inline mr-1" />
            {conferences.length} hội nghị
          </div>
          <div className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold tabular-nums">
            <CalendarCheck className="w-4 h-4 inline mr-1" />
            {staff._count?.attendanceRecords || 0} lượt điểm danh
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['INFO', 'Thông tin cá nhân'],
            ['CONFERENCES', `Hội nghị (${conferences.length})`],
            ['RFID', `Lịch sử RFID (${rfidHistory.length})`],
            ['ATTENDANCE', `Lịch sử điểm danh (${attendance.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
              tab === id
                ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 text-xs">
        {tab === 'INFO' && (
          <form onSubmit={handleSaveInfo} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div><span className="text-slate-500">Mã cán bộ:</span> <strong className="ml-2 font-mono">{staff.studentNo}</strong></div>
              <div>
                <span className="text-slate-500">RFID hiện tại:</span>{' '}
                <strong className="ml-2 font-mono text-emerald-700 dark:text-emerald-400">{staff.rfid || 'Chưa có'}</strong>
              </div>
              <div><span className="text-slate-500">Cập nhật RFID gần nhất:</span> <strong className="ml-2">{formatDateTimeVN(staff.rfidUpdatedAt)}</strong></div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Họ và tên</label>
                <input
                  required
                  disabled={!canEdit}
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Đơn vị / Phòng ban</label>
                <select
                  disabled={!canEdit}
                  value={editForm.department}
                  onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  <option value="">— Chọn đơn vị —</option>
                  {departments.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                  {editForm.department && !departments.includes(editForm.department) && (
                    <option value={editForm.department}>{editForm.department}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Chức danh / Chức vụ</label>
                <select
                  disabled={!canEdit}
                  value={editForm.position}
                  onChange={(e) => setEditForm({ ...editForm, position: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  <option value="">— Chọn chức danh —</option>
                  {STAFF_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                  {editForm.position && !STAFF_POSITIONS.includes(editForm.position) && (
                    <option value={editForm.position}>{editForm.position}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Giới tính</label>
                <select
                  disabled={!canEdit}
                  value={editForm.gender}
                  onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  <option value="">— Chọn —</option>
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Dân tộc</label>
                <select
                  disabled={!canEdit}
                  value={editForm.ethnicity}
                  onChange={(e) => setEditForm({ ...editForm, ethnicity: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                >
                  <option value="">— Chọn dân tộc —</option>
                  {VN_ETHNICITIES.map((eth) => (
                    <option key={eth} value={eth}>{eth}</option>
                  ))}
                  {editForm.ethnicity && !VN_ETHNICITIES.includes(editForm.ethnicity) && (
                    <option value={editForm.ethnicity}>{editForm.ethnicity}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Nơi sinh</label>
                <input
                  disabled={!canEdit}
                  value={editForm.birthplace}
                  onChange={(e) => setEditForm({ ...editForm, birthplace: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Địa chỉ</label>
                <input
                  disabled={!canEdit}
                  value={editForm.address}
                  onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Đăng ký dịch vụ</label>
                <input
                  disabled={!canEdit}
                  value={editForm.serviceRegistration}
                  onChange={(e) => setEditForm({ ...editForm, serviceRegistration: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Mã QR</label>
                <input value={editForm.qrBarcode || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Số thẻ</label>
                <input value={editForm.cardNumber || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Ngày cấp thẻ</label>
                <input value={editForm.cardIssuedDate || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
            </div>

            {canEdit && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
                >
                  <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu thông tin cán bộ'}
                </button>
              </div>
            )}
          </form>
        )}

        {tab === 'CONFERENCES' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Mã HN</th>
                  <th className="py-2 pr-3">Tên Hội nghị</th>
                  <th className="py-2 pr-3">Ngày tổ chức</th>
                  <th className="py-2 pr-3">Vị trí ghế</th>
                  <th className="py-2 pr-3">Trạng thái</th>
                  <th className="py-2">Giờ điểm danh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {conferences.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-400">Chưa tham gia Hội nghị nào</td></tr>
                ) : (
                  conferences.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold">{c.conference?.code}</td>
                      <td className="py-2.5 pr-3 font-medium">
                        <Link to={`/admin/conferences/${c.conferenceId}`} className="text-[#1e3a5f] dark:text-sky-400 hover:underline">
                          {c.conference?.name}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3">{formatDateVN(c.conference?.eventDate)}</td>
                      <td className="py-2.5 pr-3 font-mono">{c.seatCode || '—'}</td>
                      <td className="py-2.5 pr-3">
                        {c.checkedInAt ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold">Đã điểm danh</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">Chưa điểm danh</span>
                        )}
                      </td>
                      <td className="py-2.5">{formatDateTimeVN(c.checkedInAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'RFID' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2">Thời gian</th>
                  <th className="py-2">RFID cũ</th>
                  <th className="py-2">RFID mới</th>
                  <th className="py-2">Loại</th>
                  <th className="py-2">Lý do</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rfidHistory.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-400">Chưa có lịch sử cập nhật thẻ RFID</td></tr>
                ) : (
                  rfidHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2.5">{formatDateTimeVN(h.createdAt)}</td>
                      <td className="py-2.5 font-mono">{h.oldRfid || '—'}</td>
                      <td className="py-2.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400">{h.newRfid || '—'}</td>
                      <td className="py-2.5">{vnLabel(h.updateType)}</td>
                      <td className="py-2.5 text-slate-500 dark:text-slate-400">{h.reason || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'ATTENDANCE' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2">Buổi điểm danh</th>
                  <th className="py-2">Lượt</th>
                  <th className="py-2">Phương thức</th>
                  <th className="py-2">Thời gian</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {attendance.length === 0 ? (
                  <tr><td colSpan={4} className="py-8 text-center text-slate-400">Chưa có lịch sử điểm danh</td></tr>
                ) : (
                  attendance.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 font-medium">{a.session?.name}</td>
                      <td className="py-2.5">{a.round?.roundName}</td>
                      <td className="py-2.5">{vnLabel(a.scanType)}</td>
                      <td className="py-2.5">{formatDateTimeVN(a.attendanceTime)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {rfidModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !savingRfid && setRfidModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Cập nhật thẻ RFID</h2>
              <button type="button" onClick={() => !savingRfid && setRfidModal(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <div className="font-semibold text-slate-900 dark:text-white">{staff.fullName}</div>
              <div className="font-mono text-slate-500">{staff.studentNo}</div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Mã thẻ RFID</label>
              <input
                autoFocus
                value={rfidModal.rfid}
                onChange={(e) => setRfidModal({ ...rfidModal, rfid: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveRfid(false)}
                placeholder="Chạm thẻ hoặc nhập mã RFID..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {rfidModal.original ? (
                <button type="button" disabled={savingRfid} onClick={() => handleSaveRfid(true)} className="px-3 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 font-medium">
                  Gỡ thẻ RFID
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button type="button" disabled={savingRfid} onClick={() => setRfidModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                  Hủy
                </button>
                <button type="button" disabled={savingRfid} onClick={() => handleSaveRfid(false)} className="px-4 py-1.5 rounded-lg bg-[#1e3a5f] text-white font-medium disabled:opacity-50">
                  {savingRfid ? 'Đang lưu...' : 'Lưu'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
