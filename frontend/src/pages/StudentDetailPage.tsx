import React, { useEffect, useState } from 'react';
import { useParams, Link, useOutletContext } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Award, Save } from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { formatDateTimeVN, formatDateVN, vnLabel, dobToDateInput, dateInputToDob } from '../utils/format';
import { VN_ETHNICITIES } from '../constants/ethnicities';
import { toast } from 'sonner';

export default function StudentDetailPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const canEditStudents = Boolean(
    outlet?.isSuperAdmin || outlet?.admin?.permissions?.canManageAttendance
  );
  const { studentNo } = useParams<{ studentNo: string }>();
  const [student, setStudent] = useState<any>(null);
  const [tab, setTab] = useState<'INFO' | 'RFID' | 'ATTENDANCE' | 'VOLUNTEER'>('INFO');
  const [rfidHistory, setRfidHistory] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [volunteer, setVolunteer] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [photoOk, setPhotoOk] = useState(true);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [dobTouched, setDobTouched] = useState(false);
  const [editForm, setEditForm] = useState({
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
    if (!studentNo) return;
    let active = true;
    setLoading(true);
    setError(null);
    setStudent(null);
    setPhotoOk(true);
    setShowPhotoModal(false);
    setDobTouched(false);
    setRfidHistory([]);
    setAttendance([]);
    setVolunteer([]);
    const enc = encodeURIComponent(studentNo);
    Promise.allSettled([
      api.get(`/students/${enc}`),
      api.get(`/students/${enc}/rfid-history`),
      api.get(`/students/${enc}/attendance`),
      api.get(`/students/${enc}/volunteer`),
    ]).then(([stRes, rfidRes, attRes, volRes]) => {
      if (!active) return;
      if (stRes.status === 'fulfilled' && stRes.value?.data) {
        const d = stRes.value.data;
        setStudent(d);
        setEditForm({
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
        setError('Không tìm thấy hồ sơ sinh viên này.');
      }
      if (rfidRes.status === 'fulfilled') setRfidHistory(rfidRes.value?.data || []);
      if (attRes.status === 'fulfilled') setAttendance(attRes.value?.data || []);
      if (volRes.status === 'fulfilled') setVolunteer(volRes.value?.data || []);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [studentNo]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentNo || !canEditStudents) return;
    setSaving(true);
    try {
      const { cardNumber: _cn, cardIssuedDate: _cid, qrBarcode: _qr, dob, ...rest } = editForm;
      const allowedPayload: Record<string, any> = { ...rest };
      const parsedDob = dobToDateInput(dob);
      if (dobTouched) {
        allowedPayload.dob = dob;
      } else if (parsedDob) {
        allowedPayload.dob = dob;
      }
      const res = await api.patch(`/students/${encodeURIComponent(studentNo)}`, allowedPayload);
      setStudent((prev: any) => ({ ...prev, ...res.data }));
      setDobTouched(false);
      toast.success('Đã cập nhật thông tin sinh viên');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật thông tin');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-400">Đang tải hồ sơ sinh viên...</div>;
  }

  if (error || !student) {
    return (
      <div className="space-y-4">
        <Link to="/admin/students" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách sinh viên
        </Link>
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          {error || 'Không tìm thấy hồ sơ sinh viên.'}
        </div>
      </div>
    );
  }

  const isStaff = student?.personType === 'CAN_BO' || student?.personType === 'GIANG_VIEN_CBNV';
  const backPath = isStaff ? '/admin/staff' : '/admin/students';
  const backLabel = isStaff ? 'Quay lại danh sách cán bộ' : 'Quay lại danh sách sinh viên';
  const codeLabel = isStaff ? 'Mã cán bộ' : 'MSSV';

  return (
    <div className="space-y-5">
      <Link to={backPath} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
        <ArrowLeft className="w-4 h-4" /> {backLabel}
      </Link>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {!isStaff && photoOk && (
            <button
              type="button"
              onClick={() => setShowPhotoModal(true)}
              className="w-16 h-20 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 shrink-0 hover:ring-2 hover:ring-[#1e3a5f] transition"
              title="Bấm để xem ảnh thẻ"
            >
              <img
                src={`/api/students/photo/${encodeURIComponent(student.studentNo)}`}
                alt={student.fullName}
                onError={() => setPhotoOk(false)}
                className="w-full h-full object-cover"
              />
            </button>
          )}
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">{student.fullName}</h1>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 space-x-3">
              <span>{codeLabel}: <strong className="font-mono text-slate-800 dark:text-slate-200">{student.studentNo}</strong></span>
              <span>Đơn vị: <strong>{student.department || '—'}</strong></span>
              {isStaff ? (
                <span>Chức danh: <strong>{student.position || '—'}</strong></span>
              ) : (
                <span>Khóa: <strong>{student.cohort || '—'}</strong></span>
              )}
            </div>
            {!isStaff && photoOk && (
              <button
                type="button"
                onClick={() => setShowPhotoModal(true)}
                className="mt-1.5 text-[11px] font-semibold text-[#1e3a5f] dark:text-sky-400 hover:underline"
              >
                Xem ảnh thẻ sinh viên
              </button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="px-3.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold tabular-nums">
            <Award className="w-4 h-4 inline mr-1" />
            {student.totalVolunteerDays} ngày tình nguyện
          </div>
          <div className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold tabular-nums">
            <CalendarCheck className="w-4 h-4 inline mr-1" />
            {student._count?.attendanceRecords || 0} lượt điểm danh
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['INFO', 'Thông tin cá nhân'],
            ['RFID', `Lịch sử RFID (${rfidHistory.length})`],
            ['ATTENDANCE', `Lịch sử điểm danh (${attendance.length})`],
            ['VOLUNTEER', `Ngày tình nguyện (${volunteer.length})`],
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
              <div><span className="text-slate-500">Họ và tên:</span> <strong className="ml-2">{student.fullName}</strong></div>
              <div><span className="text-slate-500">{codeLabel}:</span> <strong className="ml-2 font-mono">{student.studentNo}</strong></div>
              <div><span className="text-slate-500">Đơn vị:</span> <strong className="ml-2">{student.department || '—'}</strong></div>
              {isStaff ? (
                <div><span className="text-slate-500">Chức danh:</span> <strong className="ml-2">{student.position || '—'}</strong></div>
              ) : (
                <div><span className="text-slate-500">Khóa:</span> <strong className="ml-2">{student.cohort || '—'}</strong></div>
              )}
              <div><span className="text-slate-500">RFID hiện tại:</span> <strong className="ml-2 font-mono">{student.rfid || 'Chưa có'}</strong></div>
              <div><span className="text-slate-500">Cập nhật RFID gần nhất:</span> <strong className="ml-2">{formatDateTimeVN(student.rfidUpdatedAt)}</strong></div>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {!isStaff && (
                <>
                  <div>
                    <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Số CCCD</label>
                    <input
                      value={editForm.cccd}
                      disabled={!canEditStudents}
                      onChange={(e) => setEditForm({ ...editForm, cccd: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-mono ${
                        canEditStudents
                          ? 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Số điện thoại</label>
                    <input
                      value={editForm.phone}
                      disabled={!canEditStudents}
                      onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-mono ${
                        canEditStudents
                          ? 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Ngày sinh</label>
                    <input
                      type="date"
                      disabled={!canEditStudents}
                      value={dobToDateInput(editForm.dob)}
                      onChange={(e) => {
                        setDobTouched(true);
                        setEditForm({ ...editForm, dob: dateInputToDob(e.target.value) });
                      }}
                      className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 ${
                        canEditStudents
                          ? 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                          : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                      }`}
                    />
                    {!dobTouched && editForm.dob && !dobToDateInput(editForm.dob) && (
                      <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                        Giá trị hiện tại không đúng định dạng ngày: {editForm.dob} (giữ nguyên nếu không chọn lại)
                      </p>
                    )}
                  </div>
                </>
              )}
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Giới tính</label>
                <select
                  value={editForm.gender}
                  disabled={!canEditStudents}
                  onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 ${
                    canEditStudents
                      ? 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <option value="">— Chọn giới tính —</option>
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1 font-semibold">Dân tộc</label>
                <select
                  value={editForm.ethnicity}
                  disabled={!canEditStudents}
                  onChange={(e) => setEditForm({ ...editForm, ethnicity: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 ${
                    canEditStudents
                      ? 'bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                      : 'bg-slate-100 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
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
            {canEditStudents && (
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50">
                  <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu thông tin cá nhân'}
                </button>
              </div>
            )}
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

        {tab === 'VOLUNTEER' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2">Ngày</th>
                  <th className="py-2">Hoạt động</th>
                  <th className="py-2">Số ngày</th>
                  <th className="py-2">Nguồn</th>
                  <th className="py-2">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {volunteer.length === 0 ? (
                  <tr><td colSpan={5} className="py-8 text-center text-slate-400">Chưa có bản ghi ngày tình nguyện</td></tr>
                ) : (
                  volunteer.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5">{formatDateVN(v.activityDate)}</td>
                      <td className="py-2.5 font-medium">{v.activityName}</td>
                      <td className="py-2.5 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">{Number(v.volunteerDays)}</td>
                      <td className="py-2.5 text-slate-500 dark:text-slate-400">{vnLabel(v.source)}</td>
                      <td className="py-2.5">{vnLabel(v.status)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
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
              src={`/api/students/photo/${encodeURIComponent(student.studentNo)}`}
              alt={student.fullName}
              className="w-56 h-72 object-cover rounded-xl mx-auto border border-slate-200 dark:border-slate-700 shadow-sm"
            />
            <div className="text-xs text-slate-600 dark:text-slate-300">
              <strong>{student.fullName}</strong> • <span className="font-mono">{student.studentNo}</span>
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
