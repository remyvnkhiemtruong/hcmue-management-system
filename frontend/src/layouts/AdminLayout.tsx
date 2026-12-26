import { useVolunteerLookupEnabled } from '../hooks/useVolunteerLookupEnabled';
import React, { useState, useEffect, useMemo } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  History,
  CalendarCheck,
  HeartHandshake,
  CheckSquare,
  Award,
  Cpu,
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
  Download,
  Loader2,
  Presentation,
  Briefcase,
} from 'lucide-react';
import { api } from '../services/api';
import { disconnectSocket } from '../services/socket';
import { toast } from 'sonner';
import AttendanceSessionModal from '../components/AttendanceSessionModal';
import AdminProfileModal, { AdminProfile } from '../components/AdminProfileModal';
import FirstLoginPasswordModal from '../components/FirstLoginPasswordModal';

export interface AdminOutletContext {
  admin: (AdminProfile & { role?: string; permissions?: Record<string, boolean> | null }) | null;
  isSuperAdmin: boolean;
  isDelegatedStudent: boolean;
}

interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  action?: 'OPEN_SESSION_MODAL';
  requiredPerms?: string[];
  superAdminOnly?: boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'TỔNG QUAN',
    items: [{ label: 'Tổng quan', path: '/admin', icon: LayoutDashboard, superAdminOnly: true }],
  },
  {
    label: 'SINH VIÊN',
    items: [
      { label: 'Danh sách sinh viên', path: '/admin/students', icon: Users, requiredPerms: ['canManageAttendance', 'canManageVolunteer'] },
      { label: 'Lịch sử cập nhật thẻ', path: '/admin/rfid-history', icon: History, requiredPerms: ['canManageAttendance'] },
    ],
  },
  {
    label: 'CÁN BỘ',
    items: [
      { label: 'Danh sách cán bộ', path: '/admin/staff', icon: Briefcase, superAdminOnly: true },
    ],
  },
  {
    label: 'ĐIỂM DANH',
    items: [
      { label: 'Buổi điểm danh', path: '#sessions', icon: CalendarCheck, action: 'OPEN_SESSION_MODAL', requiredPerms: ['canManageAttendance'] },
      { label: 'Hội nghị', path: '/admin/conferences', icon: Presentation, requiredPerms: ['canManageAttendance'] },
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
      { label: 'Tải công cụ', path: '/admin/tools', icon: Download },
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

const SUPER_ONLY_PATHS = ['/admin/staff', '/admin/devices', '/admin/logs', '/admin/accounts', '/admin/settings', '/admin/import'];

const PERM_GUARDS: Array<{ prefix: string; perms: string[] }> = [
  { prefix: '/admin/students', perms: ['canManageAttendance', 'canManageVolunteer'] },
  { prefix: '/admin/rfid-history', perms: ['canManageAttendance'] },
  { prefix: '/admin/attendance', perms: ['canManageAttendance'] },
  { prefix: '/admin/conferences', perms: ['canManageAttendance'] },
  { prefix: '/admin/activities', perms: ['canCreateActivity', 'canManageVolunteer'] },
  { prefix: '/admin/volunteer', perms: ['canManageVolunteer'] },
  { prefix: '/admin/rooms', perms: ['canBookRoom', 'canManageRooms'] },
];

const MOBILE_BOTTOM_CANDIDATES: NavItem[] = [
  { label: 'Tổng quan', path: '/admin', icon: LayoutDashboard, superAdminOnly: true },
  { label: 'Tình nguyện', path: '/admin/portal', icon: CheckSquare },
  { label: 'Hoạt động', path: '/admin/activities', icon: HeartHandshake, requiredPerms: ['canCreateActivity', 'canManageVolunteer'] },
  { label: 'Sinh viên', path: '/admin/students', icon: Users, requiredPerms: ['canManageAttendance', 'canManageVolunteer'] },
  { label: 'Tra cứu', path: '/admin/volunteer-lookup', icon: Search },
  { label: 'Mượn phòng', path: '/admin/rooms', icon: CalendarCheck, requiredPerms: ['canBookRoom', 'canManageRooms'] },
  { label: 'Công cụ', path: '/admin/tools', icon: Download },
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
    const onThemeChange = (e: Event) => {
      const custom = e as CustomEvent<boolean>;
      if (typeof custom.detail === 'boolean') {
        setDarkMode(custom.detail);
      } else {
        setDarkMode(localStorage.getItem('hcmue_theme') === 'dark');
      }
    };
    window.addEventListener('hcmue-theme-change', onThemeChange);
    return () => window.removeEventListener('hcmue-theme-change', onThemeChange);
  }, []);

  useEffect(() => {
    let active = true;
    api
      .get<{ admin: AdminProfile & { role?: string; permissions?: Record<string, boolean> | null } }>('/auth/me')
      .then((res) => {
        if (active) setAdmin(res.admin);
      })
      .catch(() => {
        if (active) navigate('/login', { replace: true });
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const isStudentAccount = Boolean(admin && (admin.isDelegatedStudent || admin.role === 'SINH_VIEN'));
  const isSuperAdmin = Boolean(
    admin &&
      !isStudentAccount &&
      (admin.username === 'admin' || admin.role === 'ADMIN' || admin.role === 'SUPER_ADMIN' || admin.role === 'QUAN_TRI')
  );
  const isNonSuperStaff = Boolean(admin && !isSuperAdmin && !isStudentAccount);
  const adminPerms = admin?.permissions || {};
  const canViewStudentDirectory = Boolean(
    admin && !isStudentAccount && (isSuperAdmin || adminPerms.canManageAttendance || adminPerms.canManageVolunteer)
  );
  const canViewRfidHistory = Boolean(
    admin && !isStudentAccount && (isSuperAdmin || adminPerms.canManageAttendance)
  );
  const isStudentDirectory = location.pathname === '/admin/students' || location.pathname.startsWith('/admin/students/');
  const hasAnyPerm = Object.values(adminPerms).some(Boolean);
  const isRegularStudent = Boolean(isStudentAccount && !hasAnyPerm);
  const homePath = useMemo(() => {
    if (!admin) return '/admin/portal';
    if (isSuperAdmin) return '/admin';
    if (isStudentAccount) return '/admin/portal';
    if (adminPerms.canCreateActivity || adminPerms.canManageVolunteer) return '/admin/activities';
    if (adminPerms.canManageAttendance || adminPerms.canManageVolunteer) return '/admin/students';
    if (adminPerms.canBookRoom || adminPerms.canManageRooms) return '/admin/rooms';
    if (adminPerms.canManageVolunteer) return '/admin/volunteer';
    return '/admin/tools';
  }, [admin, isSuperAdmin, isStudentAccount, adminPerms]);
  const showFirstLoginModal = Boolean(admin?.mustChangePassword);

  const routeDenial = useMemo<'student-dir' | 'home-redirect' | 'forbidden' | null>(() => {
    if (!admin) return null;
    if (isStudentDirectory && !canViewStudentDirectory) return 'student-dir';
    if (isSuperAdmin) return null;
    const p = location.pathname;
    if (p === '/admin' || p === '/admin/') return 'home-redirect';
    if (SUPER_ONLY_PATHS.some((sp) => p === sp || p.startsWith(sp + '/'))) return 'forbidden';
    if ((p === '/admin/rfid-history' || p.startsWith('/admin/rfid-history/')) && !canViewRfidHistory) {
      return 'forbidden';
    }
    if (
      (p === '/admin/volunteer-lookup' || p.startsWith('/admin/volunteer-lookup/')) &&
      isNonSuperStaff &&
      !adminPerms.canManageVolunteer
    ) {
      return 'forbidden';
    }
    for (const g of PERM_GUARDS) {
      if (p === g.prefix || (p.startsWith(g.prefix + '/') && g.prefix !== '/admin/volunteer')) {
        if (!g.perms.some((k) => Boolean(adminPerms[k]))) {
          return 'forbidden';
        }
      }
    }
    return null;
  }, [
    admin,
    isSuperAdmin,
    isNonSuperStaff,
    isStudentDirectory,
    canViewStudentDirectory,
    canViewRfidHistory,
    location.pathname,
    adminPerms,
  ]);

  useEffect(() => {
    if (!admin || !routeDenial) return;
    if (routeDenial === 'student-dir') {
      toast.error('Bạn không có quyền xem danh sách sinh viên');
    } else if (routeDenial === 'forbidden') {
      toast.error('Bạn không có quyền truy cập trang này');
    }
    navigate(homePath, { replace: true });
  }, [admin, routeDenial, homePath, navigate]);

  const canSeeItem = (item: NavItem) => {
    if (!admin) return false;
    if (item.path === '/admin/students') return canViewStudentDirectory;
    if (item.path === '/admin/rfid-history') return canViewRfidHistory;
    if (item.path === '/admin/portal') return isStudentAccount;
    if (item.path === '/admin/volunteer-lookup') {
      if (!volunteerLookupEnabled || isSuperAdmin) return false;
      if (isStudentAccount) return true;
      return Boolean(adminPerms.canManageVolunteer);
    }
    if (isSuperAdmin) return true;
    if (item.superAdminOnly) return false;
    if (item.path === '/admin' && !isSuperAdmin) return false;
    if (!item.requiredPerms || item.requiredPerms.length === 0) return true;
    return item.requiredPerms.some((k) => Boolean(adminPerms[k]));
  };

  const mobileBottomItems = useMemo(() => {
    const seen = new Set<string>();
    const items: NavItem[] = [];
    for (const item of MOBILE_BOTTOM_CANDIDATES) {
      if (seen.has(item.path)) continue;
      if (!canSeeItem(item)) continue;
      seen.add(item.path);
      items.push(item);
      if (items.length >= 3) break;
    }
    return items;
  }, [
    admin,
    isSuperAdmin,
    isStudentAccount,
    isRegularStudent,
    canViewStudentDirectory,
    canViewRfidHistory,
    volunteerLookupEnabled,
    adminPerms,
  ]);

  useEffect(() => {
    localStorage.setItem('hcmue_sidebar_collapsed', collapsed ? 'true' : 'false');
  }, [collapsed]);

  const handleLogout = async () => {
    disconnectSocket();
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
    <nav className={`flex-1 overflow-y-auto ${isCollapsed ? 'px-2' : 'px-2.5'} py-3.5 space-y-4`}>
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
                      className={`w-full flex items-center ${
                        isCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                      } py-2 rounded-lg text-sm font-medium transition-colors ${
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
                    className={`flex items-center ${
                      isCollapsed ? 'justify-center px-2' : 'gap-3 px-3'
                    } py-2 rounded-lg text-sm font-medium transition-colors ${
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
        className={`hidden lg:flex flex-col shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        <div
          className={`h-14 shrink-0 flex items-center border-b border-slate-200 dark:border-slate-800 ${
            collapsed ? 'px-2 justify-center gap-1' : 'px-4 justify-between gap-2'
          }`}
        >
          <Link
            to={homePath}
            title="HCMUE"
            className="flex items-center gap-2.5 min-w-0 overflow-hidden"
          >
            <img
              src="/logo_hcmue.png"
              alt="HCMUE"
              className={`${collapsed ? 'w-7 h-7' : 'w-8 h-8'} object-contain shrink-0`}
            />
            {!collapsed && (
              <div className="leading-tight min-w-0">
                <div className="font-bold text-slate-900 dark:text-white text-sm truncate">HCMUE</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Quản lý Hoạt động Sinh viên</div>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={`${collapsed ? 'p-1' : 'p-1.5'} shrink-0 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800`}
            title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
            aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>
        {renderNav(collapsed)}
        <div className={`shrink-0 border-t border-slate-200 dark:border-slate-800 ${collapsed ? 'p-2' : 'p-3'}`}>
          <button
            type="button"
            onClick={handleLogout}
            title="Đăng xuất"
            aria-label="Đăng xuất"
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-3 px-3'
            } py-2.5 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors`}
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
            <div className="h-14 shrink-0 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <Link
                to={homePath}
                onClick={() => setMobileOpen(false)}
                className="font-bold text-[#1e3a5f] dark:text-white text-sm truncate"
              >
                HCMUE • Quản lý Hoạt động Sinh viên
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Đóng danh mục"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNav(false)}
            <div className="p-3 shrink-0 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-hidden">
        <header className="h-14 shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                  className="w-full pl-9 pr-8 py-1.5 text-sm bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg border border-transparent focus:border-[#1e3a5f] dark:focus:border-sky-400 focus:bg-white dark:focus:bg-slate-900 outline-none transition"
                />
                {globalSearch && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(isSuperAdmin || adminPerms.canManageAttendance) && (
              <button
                type="button"
                onClick={() => setSessionModalOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
              >
                <CalendarCheck className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-sky-400" />
                Buổi điểm danh
              </button>
            )}
            <button
              type="button"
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
                  {admin?.fullName || 'Đang tải...'}
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                  {admin?.position ? `${admin.position}` : admin?.username ? `@${admin.username}` : ''}
                </div>
              </div>
            </button>
          </div>
        </header>

        {admin?.mustChangePassword && !showFirstLoginModal && (
          <div className="shrink-0 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 px-6 py-2 flex items-center justify-between text-xs text-amber-800 dark:text-amber-200">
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

        <main className="flex-1 overflow-y-auto w-full px-3.5 sm:px-5 lg:px-6 py-4 pb-20 lg:pb-6">
          {!admin || routeDenial ? (
            <div className="min-h-[45vh] flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400 text-xs">
              <Loader2 className="w-5 h-5 animate-spin text-[#1e3a5f] dark:text-sky-400" />
              <span>Đang tải phiên làm việc...</span>
            </div>
          ) : (
            <Outlet context={{ admin, isSuperAdmin, isDelegatedStudent: isStudentAccount } satisfies AdminOutletContext} />
          )}
          <footer className="mt-6 pt-3 border-t border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-400 print:hidden">
            © Copyright 2026 by Truong Minh Khiem
          </footer>
        </main>

        {/* Mobile Bottom Navigation Bar */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 pb-safe print:hidden">
          <div className="flex items-center justify-around gap-1 px-2 pt-1.5">
            {mobileBottomItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.path === '/admin'
                  ? location.pathname === '/admin' || location.pathname === '/admin/'
                  : location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`flex-1 flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold transition-colors ${
                    active ? 'text-[#1e3a5f] dark:text-sky-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span className="truncate max-w-full">{item.label}</span>
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex-1 flex flex-col items-center justify-center py-1 rounded-lg text-[10px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <Menu className="w-5 h-5 mb-0.5" />
              <span>Danh mục</span>
            </button>
          </div>
        </nav>
      </div>

      <AttendanceSessionModal
        open={sessionModalOpen}
        onClose={() => setSessionModalOpen(false)}
        canDelete={!isStudentAccount}
      />
      <AdminProfileModal
        open={profileModalOpen}
        admin={admin}
        onClose={() => setProfileModalOpen(false)}
        onUpdated={(updated) => setAdmin(updated)}
      />
      <FirstLoginPasswordModal
        open={showFirstLoginModal}
        endpoint="/auth/change-password"
        accountLabel={admin ? `${admin.fullName} (${admin.username})` : undefined}
        onSuccess={() => setAdmin((prev) => (prev ? { ...prev, mustChangePassword: false } : prev))}
        onLogout={handleLogout}
      />
    </div>
  );
}
