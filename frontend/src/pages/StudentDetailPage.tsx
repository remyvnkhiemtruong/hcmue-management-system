import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, CreditCard, CalendarCheck, Award } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, formatDateVN, vnLabel } from '../utils/format';

export default function StudentDetailPage() {
  const { studentNo } = useParams<{ studentNo: string }>();
  const [student, setStudent] = useState<any>(null);
  const [tab, setTab] = useState<'INFO' | 'RFID' | 'ATTENDANCE' | 'VOLUNTEER'>('INFO');
  const [rfidHistory, setRfidHistory] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [volunteer, setVolunteer] = useState<any[]>([]);

  useEffect(() => {
    if (!studentNo) return;
    const enc = encodeURIComponent(studentNo);
    api.get(`/students/${enc}`).then((r) => setStudent(r.data));
    api.get(`/students/${enc}/rfid-history`).then((r) => setRfidHistory(r.data || []));
    api.get(`/students/${enc}/attendance`).then((r) => setAttendance(r.data || []));
    api.get(`/students/${enc}/volunteer`).then((r) => setVolunteer(r.data || []));
  }, [studentNo]);

  if (!student) {
    return <div className="py-12 text-center text-sm text-slate-400">Đang tải hồ sơ sinh viên...</div>;
  }

  return (
    <div className="space-y-5">
      <Link to="/admin/students" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-[#1e3a5f]">
        <ArrowLeft className="w-4 h-4" /> Quay lại danh sách sinh viên
      </Link>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{student.fullName}</h1>
          <div className="text-xs text-slate-500 mt-1 space-x-3">
            <span>MSSV: <strong className="font-mono text-slate-800 dark:text-slate-200">{student.studentNo}</strong></span>
            <span>Đơn vị: <strong>{student.department || '—'}</strong></span>
            <span>Khóa: <strong>{student.cohort || '—'}</strong></span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
            <Award className="w-4 h-4 inline mr-1" />
            {student.totalVolunteerDays} ngày tình nguyện
          </div>
          <div className="px-4 py-2 rounded-xl bg-blue-50 dark:bg-sky-950/40 text-[#1e3a5f] dark:text-sky-300 text-xs font-bold">
            <CalendarCheck className="w-4 h-4 inline mr-1" />
            {student._count?.attendanceRecords || 0} lượt điểm danh
          </div>
        </div>
      </div>

      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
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
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
              tab === id ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 text-xs">
        {tab === 'INFO' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><span className="text-slate-500">Họ và tên:</span> <strong className="ml-2">{student.fullName}</strong></div>
            <div><span className="text-slate-500">MSSV:</span> <strong className="ml-2 font-mono">{student.studentNo}</strong></div>
            <div><span className="text-slate-500">Đơn vị:</span> <strong className="ml-2">{student.department || '—'}</strong></div>
            <div><span className="text-slate-500">Khóa:</span> <strong className="ml-2">{student.cohort || '—'}</strong></div>
            <div><span className="text-slate-500">RFID hiện tại:</span> <strong className="ml-2 font-mono">{student.rfid || 'Chưa có'}</strong></div>
            <div><span className="text-slate-500">Cập nhật RFID gần nhất:</span> <strong className="ml-2">{formatDateTimeVN(student.rfidUpdatedAt)}</strong></div>
          </div>
        )}

        {tab === 'RFID' && (
          <table className="w-full text-left">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="py-2">Thời gian</th>
                <th className="py-2">RFID cũ</th>
                <th className="py-2">RFID mới</th>
                <th className="py-2">Loại</th>
                <th className="py-2">Lý do</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rfidHistory.map((h) => (
                <tr key={h.id}>
                  <td className="py-2.5">{formatDateTimeVN(h.createdAt)}</td>
                  <td className="py-2.5 font-mono">{h.oldRfid || '—'}</td>
                  <td className="py-2.5 font-mono font-bold text-emerald-700">{h.newRfid || '—'}</td>
                  <td className="py-2.5">{vnLabel(h.updateType)}</td>
                  <td className="py-2.5 text-slate-500">{h.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'ATTENDANCE' && (
          <table className="w-full text-left">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="py-2">Buổi điểm danh</th>
                <th className="py-2">Lượt</th>
                <th className="py-2">Phương thức</th>
                <th className="py-2">Thời gian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {attendance.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 font-medium">{a.session?.name}</td>
                  <td className="py-2.5">{a.round?.roundName}</td>
                  <td className="py-2.5">{a.scanType}</td>
                  <td className="py-2.5">{formatDateTimeVN(a.attendanceTime)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'VOLUNTEER' && (
          <table className="w-full text-left">
            <thead>
              <tr className="border-b text-slate-500">
                <th className="py-2">Ngày</th>
                <th className="py-2">Hoạt động</th>
                <th className="py-2">Số ngày</th>
                <th className="py-2">Nguồn</th>
                <th className="py-2">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {volunteer.map((v) => (
                <tr key={v.id}>
                  <td className="py-2.5">{formatDateVN(v.activityDate)}</td>
                  <td className="py-2.5 font-medium">{v.activityName}</td>
                  <td className="py-2.5 font-bold text-[#1e3a5f]">{Number(v.volunteerDays)}</td>
                  <td className="py-2.5 text-slate-500">{vnLabel(v.source)}</td>
                  <td className="py-2.5">{vnLabel(v.status)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
