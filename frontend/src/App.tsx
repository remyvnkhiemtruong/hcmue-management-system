import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { Toaster } from 'sonner';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Đã xảy ra lỗi hiển thị' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4 shadow-sm">
            <div className="text-base font-bold text-slate-900 dark:text-white">Trang gặp sự cố tạm thời</div>
            <p className="text-xs text-slate-500 dark:text-slate-400 break-words">{this.state.message}</p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-lg bg-[#1e3a5f] text-white text-xs font-semibold hover:bg-[#162d4a]"
              >
                Tải lại trang
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.href = '/admin/activities';
                }}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Về trang chính
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
import AdminLayout from './layouts/AdminLayout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import StudentsPage from './pages/StudentsPage';
import StudentDetailPage from './pages/StudentDetailPage';
import StaffDetailPage from './pages/StaffDetailPage';
import RfidHistoryPage from './pages/RfidHistoryPage';
import AttendanceDetailPage from './pages/AttendanceDetailPage';
import ActivitiesPage from './pages/ActivitiesPage';
import ActivityDetailPage from './pages/ActivityDetailPage';
import VolunteerPage from './pages/VolunteerPage';
import DevicesPage from './pages/DevicesPage';
import ImportPage from './pages/ImportPage';
import LogsPage from './pages/LogsPage';
import SettingsPage from './pages/SettingsPage';
import AccountsPage from './pages/AccountsPage';
import ScanKioskPage from './pages/ScanKioskPage';
import MobileScanPage from './pages/MobileScanPage';
import VolunteerLookupPage from './pages/VolunteerLookupPage';
import ActivityRegisterPage from './pages/ActivityRegisterPage';
import ShiftRegisterPage from './pages/ShiftRegisterPage';
import VolunteerPortalPage from './pages/VolunteerPortalPage';
import StudentPortalAuthPage from './pages/StudentPortalAuthPage';
import RoomBookingPage from './pages/RoomBookingPage';
import HealthCheckupPage from './pages/HealthCheckupPage';
import HealthEntryPage from './pages/HealthEntryPage';
import HealthLiveBoardPage from './pages/HealthLiveBoardPage';
import HealthRankingBoardPage from './pages/HealthRankingBoardPage';
import ToolsPage from './pages/ToolsPage';

import { api } from './services/api';
import { useVolunteerLookupEnabled } from './hooks/useVolunteerLookupEnabled';

function SessionGate({ studentOnly = false }: { studentOnly?: boolean }) {
  const location = useLocation();
  const [state, setState] = useState<'checking' | 'signed-in' | 'staff' | 'anonymous'>('checking');
  useEffect(() => {
    let active = true;
    function finish(value: typeof state) { if (active) setState(value); }
    const student = () => api.get('/auth/student/me').then(() => finish('signed-in')).catch(() => finish('anonymous'));
    if (studentOnly) {
      api.get('/auth/student/me').then(() => finish('signed-in')).catch(() =>
        api.get('/auth/me').then(() => finish('staff')).catch(() => finish('anonymous'))
      );
    } else {
      api.get('/auth/me').then(() => finish('signed-in')).catch(student);
    }
    return () => { active = false; };
  }, [studentOnly]);
  if (state === 'checking') return <div className="p-8 text-center text-sm">Đang kiểm tra đăng nhập…</div>;
  if (state === 'staff') return <Navigate to="/admin/activities" replace />;
  if (state === 'anonymous') return <Navigate to="/login" state={{ returnTo: location.pathname }} replace />;
  return <Outlet />;
}

function VolunteerLookupGate() {
  const enabled = useVolunteerLookupEnabled();
  if (enabled === null) return null;
  return enabled ? <VolunteerLookupPage /> : <Navigate to="/admin/portal" replace />;
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <Toaster position="top-right" richColors />
        <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route element={<SessionGate />}>
          <Route path="/scan" element={<ScanKioskPage />} />
          <Route path="/mobile-scan" element={<MobileScanPage />} />
          <Route path="/volunteer-lookup" element={<Navigate to="/admin/volunteer-lookup" replace />} />
          <Route path="/rooms" element={<Navigate to="/admin/rooms" replace />} />
          <Route path="/health-board" element={<HealthLiveBoardPage />} />
          <Route path="/health-ranking" element={<HealthRankingBoardPage />} />
        </Route>
        <Route element={<SessionGate studentOnly />}>
          <Route path="/portal" element={<Navigate to="/admin/portal" replace />} />
          <Route path="/student" element={<StudentPortalAuthPage />} />
          <Route path="/register/:id" element={<ActivityRegisterPage />} />
          <Route path="/shift-register/:id" element={<ShiftRegisterPage />} />
        </Route>

        <Route element={<SessionGate />}>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="students" element={<StudentsPage defaultPersonType="SINH_VIEN" />} />
            <Route path="staff" element={<StudentsPage defaultPersonType="CAN_BO" />} />
            <Route path="staff/:staffCode" element={<StaffDetailPage />} />
            <Route path="students/:studentNo" element={<StudentDetailPage />} />
            <Route path="health-checkups" element={<HealthCheckupPage />} />
            <Route path="health-entry" element={<HealthEntryPage />} />
            <Route path="tools" element={<ToolsPage />} />
            <Route path="rfid-history" element={<RfidHistoryPage />} />
            <Route path="attendance/:id" element={<AttendanceDetailPage />} />
            <Route path="activities" element={<ActivitiesPage />} />
            <Route path="activities/:id" element={<ActivityDetailPage />} />
            <Route path="volunteer" element={<VolunteerPage />} />
            <Route path="portal" element={<VolunteerPortalPage />} />
            <Route path="volunteer-lookup" element={<VolunteerLookupGate />} />
            <Route path="rooms" element={<RoomBookingPage />} />
            <Route path="devices" element={<DevicesPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="logs" element={<LogsPage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      </BrowserRouter>
    </AppErrorBoundary>
  );
}
