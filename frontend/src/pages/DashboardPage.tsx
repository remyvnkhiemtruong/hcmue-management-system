import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  CreditCard,
  RefreshCw,
  ScanLine,
  CalendarCheck,
  HeartHandshake,
  Award,
  Cpu,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend } from 'recharts';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';

export default function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const fetchStats = async () => {
    try {
      const res = await api.get('/dashboard/stats');
      setData(res);
    } catch (err: any) {
      if (err?.status === 403 || String(err?.message || '').includes('không có quyền')) {
        navigate('/admin/portal', { replace: true });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  if (loading || !data) {
    return <div className="py-12 text-center text-sm text-slate-500">Đang tải dữ liệu Dashboard...</div>;
  }

  const s = data.stats;
  const rfidPercent = s.totalStudents > 0 ? ((s.studentsWithRfid / s.totalStudents) * 100).toFixed(1) : '0';

  const cards = [
    { label: 'Tổng sinh viên', value: s.totalStudents.toLocaleString('vi-VN'), sub: `Chưa có RFID: ${s.studentsWithoutRfid.toLocaleString('vi-VN')}`, icon: Users, color: 'text-[#1e3a5f] bg-blue-50' },
    { label: 'Đã có RFID', value: s.studentsWithRfid.toLocaleString('vi-VN'), sub: `Tỷ lệ ${rfidPercent}%`, icon: CreditCard, color: 'text-emerald-700 bg-emerald-50' },
    { label: 'RFID cập nhật hôm nay', value: `${s.rfidRegisteredToday} mới / ${s.rfidReplacedToday} thay thế`, sub: 'Tự động qua VinaID', icon: RefreshCw, color: 'text-indigo-700 bg-indigo-50' },
    { label: 'Tổng lượt quét', value: s.totalScans.toLocaleString('vi-VN'), sub: `NFC: ${s.nfcScans} | QR: ${s.qrScans}`, icon: ScanLine, color: 'text-sky-700 bg-sky-50' },
    { label: 'Buổi điểm danh', value: `${s.activeSessions} đang mở`, sub: `Tổng ${s.totalSessions} buổi`, icon: CalendarCheck, color: 'text-amber-700 bg-amber-50' },
    { label: 'Hoạt động tình nguyện', value: s.totalActivities.toLocaleString('vi-VN'), sub: `Chờ duyệt: ${s.pendingApprovals}`, icon: HeartHandshake, color: 'text-rose-700 bg-rose-50' },
    { label: 'Tổng ngày tình nguyện', value: Number(s.totalVolunteerDays).toLocaleString('vi-VN'), sub: 'Đã được công nhận', icon: Award, color: 'text-teal-700 bg-teal-50' },
    { label: 'Thiết bị đang online', value: s.onlineDevices, sub: 'Hoạt động trong 5 phút qua', icon: Cpu, color: 'text-violet-700 bg-violet-50' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Tổng quan hệ thống</h1>
          <p className="text-xs text-slate-500">Số liệu thực tế từ cơ sở dữ liệu HCMUE MS</p>
        </div>
        <button
          onClick={fetchStats}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-50"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <div
              key={c.label}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs"
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-500">{c.label}</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-white mt-1.5">{c.value}</div>
                  <div className="text-[11px] text-slate-400 mt-1">{c.sub}</div>
                </div>
                <div className={`p-2.5 rounded-xl ${c.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Cập nhật RFID gần đây</h2>
            <Link to="/admin/rfid-history" className="text-xs font-semibold text-[#1e3a5f] hover:underline">
              Xem tất cả
            </Link>
          </div>
          <div className="space-y-2.5">
            {data.recentRfidUpdates.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">Chưa có lịch sử cập nhật RFID</div>
            ) : (
              data.recentRfidUpdates.map((item: any) => (
                <div key={item.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {item.student?.fullName} ({item.studentNo})
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {item.oldRfid ? `${item.oldRfid} → ${item.newRfid}` : `Mới: ${item.newRfid}`}
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-[#1e3a5f] font-semibold text-[11px]">
                    {vnLabel(item.updateType)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Buổi điểm danh gần đây</h2>
          <div className="space-y-2.5">
            {data.recentSessions.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">Chưa có buổi điểm danh nào</div>
            ) : (
              data.recentSessions.map((sess: any) => (
                <Link
                  key={sess.id}
                  to={`/admin/attendance/${sess.id}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs transition"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-white">{sess.name}</div>
                    <div className="text-slate-500 mt-0.5">{formatDateTimeVN(sess.createdAt)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold text-[#1e3a5f] dark:text-sky-400">{sess._count.attendanceRecords} SV</div>
                    <div className="text-[11px] text-slate-400">{vnLabel(sess.status)}</div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
