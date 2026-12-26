import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  CreditCard,
  RefreshCw,
  ScanLine,
  CalendarCheck,
  HeartHandshake,
  Cpu,
  Briefcase,
  Presentation,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';

export default function DashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setError(null);
    try {
      const res = await api.get('/dashboard/stats');
      setData(res);
    } catch (err: any) {
      if (err?.status === 403 || String(err?.message || '').includes('không có quyền')) {
        navigate('/admin/portal', { replace: true });
        return;
      }
      setError(err?.message || 'Không thể tải dữ liệu tổng quan');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchStats(false);
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-7 w-48 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
        <p className="text-sm text-slate-600 dark:text-slate-300">{error || 'Không có dữ liệu tổng quan.'}</p>
        <button
          type="button"
          onClick={() => fetchStats(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Thử lại
        </button>
      </div>
    );
  }

  const s = data.stats;
  const rfidPercent = s.totalStudents > 0 ? ((s.studentsWithRfid / s.totalStudents) * 100).toFixed(1) : '0';
  const rfidUpdatedTodayTotal = (s.rfidRegisteredToday || 0) + (s.rfidReplacedToday || 0);

  const cards = [
    {
      label: 'Tổng sinh viên',
      value: s.totalStudents.toLocaleString('vi-VN'),
      sub: `Chưa có thẻ: ${s.studentsWithoutRfid.toLocaleString('vi-VN')}`,
      icon: Users,
      to: '/admin/students',
    },
    {
      label: 'Cán bộ / Giảng viên',
      value: (s.totalStaff ?? 0).toLocaleString('vi-VN'),
      sub: `Đã có RFID: ${(s.staffWithRfid ?? 0).toLocaleString('vi-VN')}`,
      icon: Briefcase,
      to: '/admin/staff',
    },
    {
      label: 'Đã có thẻ RFID',
      value: s.studentsWithRfid.toLocaleString('vi-VN'),
      sub: `Tỷ lệ ${rfidPercent}% sinh viên`,
      icon: CreditCard,
      to: '/admin/students',
    },
    {
      label: 'Hội nghị',
      value: `${s.openConferences ?? 0} đang mở`,
      sub: `Tổng ${(s.totalConferences ?? 0).toLocaleString('vi-VN')} hội nghị`,
      icon: Presentation,
      to: '/admin/conferences',
    },
    {
      label: 'Thẻ cập nhật hôm nay',
      value: rfidUpdatedTodayTotal.toLocaleString('vi-VN'),
      sub: `${s.rfidRegisteredToday} mới • ${s.rfidReplacedToday} thay thế`,
      icon: RefreshCw,
      to: '/admin/rfid-history',
    },
    {
      label: 'Tổng lượt quét',
      value: s.totalScans.toLocaleString('vi-VN'),
      sub: `NFC: ${s.nfcScans} • Mã QR: ${s.qrScans}`,
      icon: ScanLine,
      to: '/admin/logs',
    },
    {
      label: 'Buổi điểm danh',
      value: `${s.activeSessions} đang mở`,
      sub: `Tổng ${s.totalSessions} buổi`,
      icon: CalendarCheck,
      to: '/admin/logs',
    },
    {
      label: 'Hoạt động tình nguyện',
      value: s.totalActivities.toLocaleString('vi-VN'),
      sub: `Chờ duyệt: ${s.pendingApprovals}`,
      icon: HeartHandshake,
      to: '/admin/activities',
    },
    {
      label: 'Thiết bị đang kết nối',
      value: s.onlineDevices.toLocaleString('vi-VN'),
      sub: 'Hoạt động trong 5 phút qua',
      icon: Cpu,
      to: '/admin/devices',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          Tổng quan hệ thống
        </h1>
        <button
          type="button"
          onClick={() => fetchStats(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {cards.map((c) => {
          const Icon = c.icon;
          return (
            <Link
              key={c.label}
              to={c.to}
              className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-400">{c.label}</div>
                  <div className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white mt-1.5 tabular-nums">
                    {c.value}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{c.sub}</div>
                </div>
                <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Cập nhật thẻ gần đây</h2>
            <Link to="/admin/rfid-history" className="text-xs font-medium text-[#1e3a5f] dark:text-sky-400 hover:underline">
              Xem tất cả
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentRfidUpdates.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">Chưa có lịch sử cập nhật thẻ</div>
            ) : (
              data.recentRfidUpdates.map((item: any) => (
                <div key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">
                      {item.student?.fullName} <span className="font-mono text-slate-600 dark:text-slate-400">({item.studentNo})</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 font-mono text-[11px] mt-0.5">
                      {item.oldRfid ? `${item.oldRfid} → ${item.newRfid}` : `Mới: ${item.newRfid}`}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px] shrink-0">
                    {vnLabel(item.updateType)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Buổi điểm danh gần đây</h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentSessions.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">Chưa có buổi điểm danh nào</div>
            ) : (
              data.recentSessions.map((sess: any) => (
                <Link
                  key={sess.id}
                  to={`/admin/attendance/${sess.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 px-1.5 -mx-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs transition"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">{sess.name}</div>
                    <div className="text-slate-600 dark:text-slate-400 text-[11px] mt-0.5">{formatDateTimeVN(sess.createdAt)}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                      {sess._count?.attendanceRecords ?? 0} lượt
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">{vnLabel(sess.status)}</div>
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
