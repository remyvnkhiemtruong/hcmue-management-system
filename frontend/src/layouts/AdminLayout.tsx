import { useVolunteerLookupEnabled } from '../hooks/useVolunteerLookupEnabled';
import React, { useState, useEffect } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  CreditCard,
  History,
  QrCode,
  CalendarCheck,
  ScanLine,
  HeartHandshake,
  CheckSquare,
  Award,
  Cpu,
  Upload,
  FileText,
  Settings,
  LogOut,
  Menu,
  X,
  Search,
  Moon,
  Sun,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Stethoscope,
  Download,
} from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';
import AttendanceSessionModal from '../components/AttendanceSessionModal';
import AdminProfileModal, { AdminProfile } from '../components/AdminProfileModal';
import FirstLoginPasswordModal from '../components/FirstLoginPasswordModal';

interface NavGroup {
  label: string;
  items: Array<{
    label: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
    action?: 'OPEN_SESSION_MODAL';
    requiredPerms?: string[];
    superAdminOnly?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'TỔNG QUAN',
    items: [{ label: 'Tổng quan', path: '/admin', icon: LayoutDashboard, superAdminOnly: true }],
  },
  {
    label: 'SINH VIÊN',
    items: [
      { label: 'Danh sách sinh viên', path: '/admin/students', icon: Users, requiredPerms: ['canManageAttendance', 'canManageVolunteer', 'canInputHealthCheckup'] },
      { label: 'Khám sức khỏe', path: '/admin/health-checkups', icon: Stethoscope, requiredPerms: ['canInputHealthCheckup'] },
      { label: 'Nhập liệu khám sức khỏe', path: '/admin/health-entry', icon: FileText, requiredPerms: ['canInputHealthCheckup'] },
      { label: 'Lịch sử cập nhật thẻ', path: '/admin/rfid-history', icon: History, requiredPerms: ['canManageAttendance'] },
    ],
  },
  {
    label: 'ĐIỂM DANH',
    items: [
      { label: 'Buổi điểm danh', path: '#sessions', icon: CalendarCheck, action: 'OPEN_SESSION_MODAL', requiredPerms: ['canManageAttendance'] },
    ],
  },
  {
    label: 'TÌNH NGUYỆN',
    items: [
      { label: 'Hoạt động tình nguyện', path: '/admin/activities', icon: HeartHandshake, requiredPerms: ['canCreateActivity', 'canManageVolunteer'] },
      { label: 'Kết quả & Ngày tình nguyện', path: '/admin/volunteer', icon: Award, requiredPerms: ['canManageVolunteer'] },
      { label: 'Cổng đăng ký tình nguyện', path: '/admin/portal', icon: CheckSquare },
      { label: 'Tra cứu ngày tình nguyện', path: '/admin/volunteer-lookup', icon: Search },
    ],
  },
  {
    label: 'TIỆN ÍCH',
    items: [
      { label: 'Đăng ký mượn phòng', path: '/admin/rooms', icon: CalendarCheck, requiredPerms: ['canBookRoom', 'canManageRooms'] },
      { label: 'Tải công cụ', path: '/admin/tools', icon: Download, requiredPerms: ['canManageAttendance', 'canInputHealthCheckup'] },
    ],
  },
  {
    label: 'QUẢN TRỊ',
    items: [
      { label: 'Quản lý thiết bị', path: '/admin/devices', icon: Cpu, superAdminOnly: true },
      { label: 'Nhật ký hệ thống', path: '/admin/logs', icon: FileText, superAdminOnly: true },
      { label: 'Quản lý tài khoản', path: '/admin/accounts', icon: ShieldCheck, superAdminOnly: true },
      { label: 'Cài đặt', path: '/admin/settings', icon: Settings, superAdminOnly: true },
    ],
  },
];

export default function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('hcmue_sidebar_collapsed') === 'true');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('hcmue_theme') === 'dark');
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [admin, setAdmin] = useState<(AdminProfile & { role?: string; permissions?: Record<string, boolean> | null }) | null>(null);
  const volunteerLookupEnabled = useVolunteerLookupEnabled();
  const [globalSearch, setGlobalSearch] = useState('');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('hcmue_theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    api
      .get<{ admin: AdminProfile & { role?: string; permissions?: Record<string, boolean> | null } }>('/auth/me')
      .then((res) => setAdmin(res.admin))
      .catch(() => navigate('/login'));
  }, [navigate]);

  const isSuperAdmin = Boolean(admin && (admin.username === 'admin' || admin.role === 'ADMIN' || admin.role === 'SUPER_ADMIN' || admin.role === 'QUAN_TRI'));
  const adminPerms = admin?.permissions || {};
  const canViewStudentDirectory = Boolean(admin && admin.role !== 'SINH_VIEN' &&
    (isSuperAdmin || adminPerms.canManageAttendance || adminPerms.canManageVolunteer || adminPerms.canInputHealthCheckup));
  const isStudentDirectory = location.pathname === '/admin/students' || location.pathname.startsWith('/admin/students/');
  const hasAnyPerm = Object.values(adminPerms).some(Boolean);
  const isRegularStudent = Boolean(admin && admin.role === 'SINH_VIEN' && !hasAnyPerm);

  useEffect(() => {
    if (!admin) return;
    if (isStudentDirectory && !canViewStudentDirectory) {
      toast.error('Bạn không có quyền xem danh sách sinh viên');
      navigate('/admin/portal', { replace: true });
      return;
    }
    if (isSuperAdmin) return;
    const p = location.pathname;
    if (!isSuperAdmin && (p === '/admin' || p === '/admin/')) {
      navigate('/admin/portal', { replace: true });
      return;
    }
    const superOnlyPaths = ['/admin/staff', '/admin/devices', '/admin/logs', '/admin/accounts', '/admin/settings', '/admin/import'];
    if (superOnlyPaths.some((sp) => p === sp || p.startsWith(sp + '/'))) {
      toast.error('Bạn không có quyền truy cập trang này');
      navigate('/admin/portal', { replace: true });
      return;
    }
    const permGuards: Array<{ prefix: string; perms: string[] }> = [
      { prefix: '/admin/students', perms: ['canManageAttendance', 'canManageVolunteer', 'canInputHealthCheckup'] },
      { prefix: '/admin/rfid-history', perms: ['canManageAttendance'] },
      { prefix: '/admin/attendance', perms: ['canManageAttendance'] },
      { prefix: '/admin/health-checkups', perms: ['canInputHealthCheckup'] },
      { prefix: '/admin/health-entry', perms: ['canInputHealthCheckup'] },
      { prefix: '/admin/activities', perms: ['canCreateActivity', 'canManageVolunteer'] },
      { prefix: '/admin/volunteer', perms: ['canManageVolunteer'] },
      { prefix: '/admin/rooms', perms: ['canBookRoom', 'canManageRooms'] },
      { prefix: '/admin/tools', perms: ['canManageAttendance', 'canInputHealthCheckup'] },
    ];
    for (const g of permGuards) {
      if (p === g.prefix || (p.startsWith(g.prefix + '/') && g.prefix !== '/admin/volunteer')) {
        if (!g.perms.some((k) => Boolean(adminPerms[k]))) {
          toast.error('Bạn không có quyền truy cập trang này');
          navigate('/admin/portal', { replace: true });
          return;
        }
      }
    }
  }, [admin, isSuperAdmin, isRegularStudent, isStudentDirectory, canViewStudentDirectory, location.pathname, navigate]);

  const canSeeItem = (item: NavGroup['items'][number]) => {
    if (!admin) return false;
    if (item.path === '/admin/students') return canViewStudentDirectory;
    if (item.path === '/admin/volunteer-lookup' && !volunteerLookupEnabled) return false;
    if (isSuperAdmin) {
      if (item.path === '/admin/portal' || item.path === '/admin/volunteer-lookup') return false;
      return true;
    }
    if (item.superAdminOnly) return false;
    if (item.path === '/admin' && isRegularStudent) return false;
    if (!item.requiredPerms || item.requiredPerms.length === 0) return true;
    return item.requiredPerms.some((k) => Boolean(adminPerms[k]));
  };

  useEffect(() => {
    localStorage.setItem('hcmue_sidebar_collapsed', collapsed ? 'true' : 'false');
  }, [collapsed]);

  const handleLogout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      // ignore
    }
    toast.success('Đã đăng xuất');
    navigate('/login');
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (canViewStudentDirectory && globalSearch.trim()) {
      navigate(`/admin/students?search=${encodeURIComponent(globalSearch.trim())}`);
    }
  };

  const renderNav = (isCollapsed: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-4">
      {NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(canSeeItem);
        if (visibleItems.length === 0) return null;
        return (
        <div key={group.label}>
          {!isCollapsed && (
            <div className="px-3 mb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
              {group.label}
            </div>
          )}
          <div className="space-y-0.5">
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.path === '/admin'
                  ? location.pathname === '/admin' || location.pathname === '/admin/'
                  : item.action === 'OPEN_SESSION_MODAL'
                  ? location.pathname.startsWith('/admin/attendance')
                  : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
              if (item.action === 'OPEN_SESSION_MODAL') {
                return (
                  <button
                    key={item.label}
                    onClick={() => {
                      setSessionModalOpen(true);
                      setMobileOpen(false);
                    }}
                    title={isCollapsed ? item.label : undefined}
                    aria-label={item.label}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#1e3a5f] text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                    {!isCollapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              }
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileOpen(false)}
                  title={isCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#1e3a5f] text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500 dark:text-slate-400'}`} />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}
          </div>
        </div>
        );
      })}
    </nav>
  );

  return (
    <div className="h-screen overflow-hidden flex bg-slate-50 dark:bg-slate-950">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
          <Link to={isRegularStudent ? '/admin/portal' : '/admin'} className="flex items-center gap-2.5 overflow-hidden">
            <img src="/logo_hcmue.png" alt="HCMUE" className="w-8 h-8 object-contain shrink-0" />
            {!collapsed && (
              <div className="leading-tight">
                <div className="font-bold text-slate-900 dark:text-white text-sm">HCMUE</div>
                <div className="text-[11px] text-slate-500">Quản lý Hoạt động Sinh viên</div>
              </div>
            )}
          </Link>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
        {renderNav(collapsed)}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Đăng xuất</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col shadow-xl">
            <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold text-[#1e3a5f] dark:text-white text-sm">HCMUE • Quản lý Hoạt động Sinh viên</span>
              <button onClick={() => setMobileOpen(false)} className="p-1.5 rounded-lg" aria-label="Đóng danh mục">
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNav(false)}
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-600 hover:bg-rose-50"
              >
                <LogOut className="w-4 h-4" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 flex-1">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Mở danh mục"
            >
              <Menu className="w-5 h-5" />
            </button>
            {canViewStudentDirectory && (
              <form onSubmit={handleGlobalSearch} className="relative max-w-md w-full hidden sm:block">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Tìm sinh viên theo MSSV, Họ tên, CCCD, RFID..."
                  className="w-full pl-9 pr-8 py-1.5 text-sm bg-slate-100 dark:bg-slate-800 rounded-lg border border-transparent focus:border-[#1e3a5f] focus:bg-white dark:focus:bg-slate-900 outline-none transition"
                />
                {globalSearch && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>
            )}
          </div>

          <div className="flex items-center gap-2">
            {(isSuperAdmin || adminPerms.canManageAttendance) && (
              <button
                onClick={() => setSessionModalOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
              >
                <CalendarCheck className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-sky-400" />
                Buổi điểm danh
              </button>
            )}
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Chuyển giao diện Sáng/Tối"
              aria-label="Chuyển giao diện Sáng/Tối"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="flex items-center gap-2 pl-2.5 pr-2 py-1 rounded-lg border-l border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              title="Thông tin tài khoản"
            >
              <div className="w-7 h-7 rounded-full bg-[#1e3a5f]/10 text-[#1e3a5f] dark:bg-sky-900/40 dark:text-sky-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <div className="hidden md:block text-xs leading-tight">
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {admin?.fullName || 'Quản trị viên'}
                </div>
                <div className="text-slate-500 text-[11px]">
                  {admin?.position ? `${admin.position}` : `@${admin?.username || 'admin'}`}
                </div>
              </div>
            </button>
          </div>
        </header>

        {admin?.mustChangePassword && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-6 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
            <span>Bạn đang dùng mật khẩu mặc định. Vui lòng đổi mật khẩu để bảo vệ tài khoản.</span>
            {isSuperAdmin ? (
              <Link to="/admin/settings" className="font-semibold underline ml-4">
                Đổi mật khẩu
              </Link>
            ) : (
              <button type="button" onClick={() => setProfileModalOpen(true)} className="font-semibold underline ml-4">
                Đổi mật khẩu
              </button>
            )}
          </div>
        )}

        <main className="flex-1 overflow-y-auto p-3.5 sm:p-4 lg:p-5 pb-24 lg:pb-6 max-w-[1600px] w-full mx-auto">
          {(!isStudentDirectory || canViewStudentDirectory) && (
            <Outlet context={{ admin, isSuperAdmin, isDelegatedStudent: Boolean(admin && admin.role === 'SINH_VIEN') }} />
          )}
          <footer className="mt-6 pt-3 border-t border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-400 print:hidden">
            © Copyright 2026 by Truong Minh Khiem
          </footer>
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 pb-safe print:hidden">
          <div className="grid grid-cols-4 gap-1 px-2 pt-1.5">
            <Link
              to={isRegularStudent ? '/admin/portal' : '/admin'}
              className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold ${
                (isRegularStudent ? location.pathname === '/admin/portal' : location.pathname === '/admin')
                  ? 'text-[#1e3a5f] dark:text-sky-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <LayoutDashboard className="w-5 h-5 mb-0.5" />
              <span>{isRegularStudent ? 'Trang chủ' : 'Tổng quan'}</span>
            </Link>
            <Link
              to="/admin/portal"
              className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold ${
                location.pathname === '/admin/portal' ? 'text-[#1e3a5f] dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <CheckSquare className="w-5 h-5 mb-0.5" />
              <span>Tình nguyện</span>
            </Link>
            {volunteerLookupEnabled && (
            <Link
              to="/admin/volunteer-lookup"
              className={`flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold ${
                location.pathname === '/admin/volunteer-lookup' ? 'text-[#1e3a5f] dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Search className="w-5 h-5 mb-0.5" />
              <span>Tra cứu</span>
            </Link>
            )}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold text-slate-500 dark:text-slate-400"
            >
              <Menu className="w-5 h-5 mb-0.5" />
              <span>Danh mục</span>
            </button>
          </div>
        </nav>
      </div>

      <AttendanceSessionModal open={sessionModalOpen} onClose={() => setSessionModalOpen(false)} />
      <AdminProfileModal
        open={profileModalOpen}
        admin={admin}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(updated) => setAdmin(updated)}
      />
      <FirstLoginPasswordModal
        open={Boolean(admin?.mustChangePassword)}
        endpoint="/auth/change-password"
        accountLabel={admin ? `${admin.fullName} (${admin.username})` : undefined}
        onSuccess={() => setAdmin((prev) => (prev ? { ...prev, mustChangePassword: false } : prev))}
        onLogout={handleLogout}
      />
    </div>
  );
}
