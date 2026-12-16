import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Save, Briefcase } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel, dobToDateInput, dateInputToDob } from '../utils/format';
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
  'Chuyên viên chính',
  'Chuyên viên',
  'Giảng viên cao cấp',
  'Giảng viên chính',
  'Giảng viên',
  'Giáo viên',
  'Nghiên cứu viên',
  'Kỹ thuật viên',
  'Bác sĩ',
  'Y sĩ',
  'Nhân viên',
];

export default function StaffDetailPage() {
  const { staffCode } = useParams<{ staffCode: string }>();
  const [staff, setStaff] = useState<any>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [tab, setTab] = useState<'INFO' | 'RFID' | 'ATTENDANCE'>('INFO');
  const [rfidHistory, setRfidHistory] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    department: '',
    position: '',
    dob: '',
    gender: '',
    ethnicity: '',
    cccd: '',
    phone: '',
    qrBarcode: '',
    cardNumber: '',
    cardIssuedDate: '',
  });

  useEffect(() => {
    if (!staffCode) return;
    setLoading(true);
    setError(null);
    const enc = encodeURIComponent(staffCode);
    Promise.allSettled([
      api.get(`/students/${enc}`),
      api.get(`/students/${enc}/rfid-history`),
      api.get(`/students/${enc}/attendance`),
      api.get('/students/filters?personType=CAN_BO'),
    ]).then(([stRes, rfidRes, attRes, filterRes]) => {
      if (filterRes.status === 'fulfilled' && filterRes.value?.departments) {
        setDepartments(filterRes.value.departments);
      }
      if (stRes.status === 'fulfilled' && stRes.value?.data) {
        const d = stRes.value.data;
        setStaff(d);
        setEditForm({
          department: d.department || '',
          position: d.position || '',
          dob: d.dob || '',
          gender: d.gender || '',
          ethnicity: d.ethnicity || '',
          cccd: d.cccd || '',
          phone: d.phone || '',
          qrBarcode: d.qrBarcode || '',
          cardNumber: d.cardNumber || '',
          cardIssuedDate: d.cardIssuedDate || '',
        });
      } else {
        setError('Không tìm thấy hồ sơ cán bộ này.');
      }
      if (rfidRes.status === 'fulfilled') setRfidHistory(rfidRes.value?.data || []);
      if (attRes.status === 'fulfilled') setAttendance(attRes.value?.data || []);
      setLoading(false);
    });
  }, [staffCode]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffCode) return;
    setSaving(true);
    try {
      const res = await api.patch(`/students/${encodeURIComponent(staffCode)}`, editForm);
      setStaff((prev: any) => ({ ...prev, ...res.data }));
      toast.success('Đã cập nhật thông tin cán bộ');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật thông tin');
    } finally {
      setSaving(false);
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
      <Link to="/admin/staff" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
        <ArrowLeft className="w-4 h-4" /> Quay lại danh sách cán bộ
      </Link>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{staff.fullName}</h1>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-[#1e3a5f] dark:text-sky-300">
              Cán bộ / Viên chức
            </span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 space-x-3">
            <span>Mã cán bộ: <strong className="font-mono text-slate-800 dark:text-slate-200">{staff.studentNo}</strong></span>
            <span>Đơn vị: <strong>{staff.department || '—'}</strong></span>
            <span>Chức vụ: <strong>{staff.position || '—'}</strong></span>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {staff.position && (
            <div className="px-3.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
              <Briefcase className="w-4 h-4 inline mr-1" />
              {staff.position}
            </div>
          )}
          <div className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold tabular-nums">
            <CalendarCheck className="w-4 h-4 inline mr-1" />
            {staff._count?.attendanceRecords || 0} lượt điểm danh
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['INFO', 'Thông tin cán bộ'],
            ['RFID', `Lịch sử RFID (${rfidHistory.length})`],
            ['ATTENDANCE', `Lịch sử điểm danh (${attendance.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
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
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div><span className="text-slate-500">Họ và tên:</span> <strong className="ml-2">{staff.fullName}</strong></div>
              <div><span className="text-slate-500">Mã cán bộ:</span> <strong className="ml-2 font-mono">{staff.studentNo}</strong></div>
              <div><span className="text-slate-500">RFID hiện tại:</span> <strong className="ml-2 font-mono">{staff.rfid || 'Chưa có'}</strong></div>
              <div><span className="text-slate-500">Cập nhật RFID gần nhất:</span> <strong className="ml-2">{formatDateTimeVN(staff.rfidUpdatedAt)}</strong></div>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Đơn vị / Phòng ban</label>
                <select value={editForm.department} onChange={(e) => setEditForm({ ...editForm, department: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="">— Chọn đơn vị / phòng ban —</option>
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                  {editForm.department && !departments.includes(editForm.department) && (
                    <option value={editForm.department}>{editForm.department}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Chức vụ / Chức danh</label>
                <select value={editForm.position} onChange={(e) => setEditForm({ ...editForm, position: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="">— Chọn chức vụ —</option>
                  {STAFF_POSITIONS.map((pos) => (
                    <option key={pos} value={pos}>{pos}</option>
                  ))}
                  {editForm.position && !STAFF_POSITIONS.includes(editForm.position) && (
                    <option value={editForm.position}>{editForm.position}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Số CCCD</label>
                <input value={editForm.cccd} onChange={(e) => setEditForm({ ...editForm, cccd: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Số điện thoại</label>
                <input value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Ngày sinh</label>
                <input
                  type="date"
                  value={dobToDateInput(editForm.dob)}
                  onChange={(e) => setEditForm({ ...editForm, dob: dateInputToDob(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Giới tính</label>
                <select value={editForm.gender} onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <option value="">— Chọn giới tính —</option>
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Dân tộc</label>
                <select value={editForm.ethnicity} onChange={(e) => setEditForm({ ...editForm, ethnicity: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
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
                <label className="block text-slate-500 mb-1 font-semibold">Mã QR <span className="font-normal text-slate-400">(tự động cập nhật khi quét)</span></label>
                <input value={editForm.qrBarcode || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Số thẻ <span className="font-normal text-slate-400">(không thể chỉnh sửa)</span></label>
                <input value={editForm.cardNumber || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
              <div>
                <label className="block text-slate-500 mb-1 font-semibold">Ngày cấp thẻ <span className="font-normal text-slate-400">(không thể chỉnh sửa)</span></label>
                <input value={editForm.cardIssuedDate || 'Chưa có'} readOnly disabled className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-mono cursor-not-allowed" />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50">
                <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu thông tin cán bộ'}
              </button>
            </div>
          </form>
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
    </div>
  );
}
