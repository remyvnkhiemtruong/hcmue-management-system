import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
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

export default function App() {
  return (
    <BrowserRouter>
      <Toaster position="top-right" richColors />
      <Routes>
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/admin/login" element={<LoginPage />} />
        <Route path="/scan" element={<ScanKioskPage />} />
        <Route path="/mobile-scan" element={<MobileScanPage />} />
        <Route path="/volunteer-lookup" element={<VolunteerLookupPage />} />
        <Route path="/portal" element={<VolunteerPortalPage />} />
        <Route path="/student" element={<StudentPortalAuthPage />} />
        <Route path="/rooms" element={<RoomBookingPage />} />
        <Route path="/register/:id" element={<ActivityRegisterPage />} />
        <Route path="/shift-register/:id" element={<ShiftRegisterPage />} />
        <Route path="/health-board" element={<HealthLiveBoardPage />} />
        <Route path="/health-ranking" element={<HealthRankingBoardPage />} />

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
          <Route path="volunteer-lookup" element={<VolunteerLookupPage />} />
          <Route path="rooms" element={<RoomBookingPage />} />
          <Route path="devices" element={<DevicesPage />} />
          <Route path="import" element={<ImportPage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="accounts" element={<AccountsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
