import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, KeyRound, ShieldCheck, Ban, CheckCircle2, Search } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

const HCMUE_ROLES: Array<{ value: string; label: string; units: string[] }> = [
  { value: 'ADMIN', label: 'Quản trị viên cao nhất', units: ['Quản trị hệ thống HCMUE'] },
  {
    value: 'BAN_GIAM_HIEU',
    label: 'Hội đồng Trường / Ban Giám hiệu',
    units: ['Hội đồng Trường', 'Hiệu trưởng', 'Các Phó Hiệu trưởng', 'Hội đồng Khoa học và Đào tạo', 'Hội đồng Thi đua khen thưởng'],
  },
  {
    value: 'DOAN_THE',
    label: 'Đảng ủy / Đoàn thể',
    units: ['Đảng ủy', 'Công đoàn', 'Đoàn TNCS Hồ Chí Minh', 'Hội Sinh viên Việt Nam', 'Hội Cựu Chiến binh', 'Hội Cựu Giáo chức', 'Hội Cựu Người học'],
  },
  {
    value: 'PHONG_CHUC_NANG',
    label: 'Phòng chức năng',
    units: [
      'Phòng Tổ chức - Hành chính',
      'Phòng Đào tạo',
      'Phòng Sau đại học',
      'Phòng Khảo thí và Đảm bảo chất lượng',
      'Phòng Khoa học Công nghệ và Môi trường - Tạp chí khoa học',
      'Phòng Hợp tác Quốc tế',
      'Phòng Công tác chính trị và Học sinh, sinh viên',
      'Phòng Quản trị - Thiết bị',
      'Phòng Kế hoạch - Tài chính',
      'Phòng Công nghệ Thông tin',
      'Phòng Thanh tra Đào tạo',
      'Trạm Y tế',
      'Thư viện',
      'Ký túc xá',
    ],
  },
  {
    value: 'KHOA_TO',
    label: 'Khoa, Tổ trực thuộc',
    units: [
      'Khoa Toán - Tin học',
      'Khoa Công nghệ Thông tin',
      'Khoa Vật lý',
      'Khoa Hóa học',
      'Khoa Sinh học',
      'Khoa Ngữ văn',
      'Khoa Lịch sử',
      'Khoa Địa lý',
      'Khoa Tiếng Anh',
      'Khoa Tiếng Pháp',
      'Khoa Tiếng Nga',
      'Khoa Tiếng Trung',
      'Khoa Tiếng Nhật',
      'Khoa Tiếng Hàn Quốc',
      'Khoa Giáo dục Chính trị',
      'Khoa Tâm lý học',
      'Khoa Khoa học Giáo dục',
      'Khoa Giáo dục Tiểu học',
      'Khoa Giáo dục Mầm non',
      'Khoa Giáo dục Quốc phòng',
      'Khoa Giáo dục Đặc biệt',
      'Khoa Giáo dục Thể chất',
      'Tổ Giáo dục Nữ công',
    ],
  },
  {
    value: 'TRUONG_TRUNG_TAM_VIEN',
    label: 'Trường, Trung tâm, Viện',
    units: [
      'Trường Trung học Thực hành',
      'Viện Nghiên cứu Giáo dục',
      'Trung tâm Giáo dục trẻ khuyết tật Thuận An',
      'Trung tâm Tiếng Pháp Châu Á - Thái Bình Dương',
      'Trung tâm Ngoại ngữ',
      'Trung tâm Tin học',
      'Trung tâm Bồi dưỡng văn hóa và Luyện thi đại học',
      'Trung tâm Hàn Quốc học',
      'Trung tâm Hợp tác và trao đổi văn hóa Việt - Nhật',
      'Trung tâm Phát triển Kỹ năng sư phạm',
      'Trung tâm Ứng dụng - Bồi dưỡng Tâm lý giáo dục',
      'Trung tâm Khảo thí',
      'Trung tâm Nghiên cứu và Ứng dụng Giáo dục STEM',
      'Trung tâm Nghiên cứu và Phát triển học liệu giáo dục',
      'Trung tâm Hỗ trợ Sinh viên và Phát triển khởi nghiệp',
      'Nhà xuất bản Đại học Sư phạm TP. Hồ Chí Minh',
      'Trung tâm Thể thao và giải trí',
    ],
  },
  { value: 'PHAN_HIEU', label: 'Phân hiệu', units: ['Phân hiệu Long An', 'Phân hiệu Gia Lai'] },
  { value: 'NGHIEN_CUU_SINH', label: 'Nghiên cứu sinh', units: ['Nghiên cứu sinh (Phòng Sau đại học)'] },
  { value: 'HOC_VIEN_CAO_HOC', label: 'Học viên cao học', units: ['Học viên cao học (Phòng Sau đại học)'] },
  { value: 'SINH_VIEN', label: 'Sinh viên', units: ['Sinh viên HCMUE'] },
];

const ROLE_LABEL_MAP = Object.fromEntries(HCMUE_ROLES.map((r) => [r.value, r.label]));

export default function AccountsPage() {
  const [accountTab, setAccountTab] = useState<'STAFF' | 'CAN_BO' | 'STUDENTS'>('STAFF');
  const [admins, setAdmins] = useState<any[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [studentAccounts, setStudentAccounts] = useState<any[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);
  const [studentPage, setStudentPage] = useState(1);
  const [canBoTotal, setCanBoTotal] = useState(0);
  const [studentTotal, setStudentTotal] = useState(0);
  const [studentTotalPages, setStudentTotalPages] = useState(1);
  const [studentSearch, setStudentSearch] = useState('');
  const [appliedStudentSearch, setAppliedStudentSearch] = useState('');
  const [editingStudent, setEditingStudent] = useState<any>(null);
  const [studentPerms, setStudentPerms] = useState<Record<string, boolean>>({});
  const [savingPerms, setSavingPerms] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('PHONG_CHUC_NANG');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('');
  const [department, setDepartment] = useState(HCMUE_ROLES[3].units[6]);
  const [email, setEmail] = useState('');
  const [permissions, setPermissions] = useState<Record<string, boolean>>({
    canBookRoom: true,
    canManageRooms: false,
    canManageVolunteer: true,
    canCreateActivity: true,
    canManageAttendance: true,
  });

  const load = async () => {
    setLoadingAdmins(true);
    try {
      const res = await api.get('/auth/admins');
      setAdmins(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải danh sách tài khoản quản trị');
    } finally {
      setLoadingAdmins(false);
    }
  };

  const loadStudentAccounts = async (
    targetPage = studentPage,
    targetSearch = appliedStudentSearch,
    targetTab: 'CAN_BO' | 'STUDENTS' = accountTab === 'CAN_BO' ? 'CAN_BO' : 'STUDENTS'
  ) => {
    setLoadingStudents(true);
    try {
      const targetType = targetTab === 'CAN_BO' ? 'CAN_BO' : 'SINH_VIEN';
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        personType: targetType,
        ...(targetSearch.trim() ? { search: targetSearch.trim() } : {}),
      });
      const res = await api.get(`/auth/student-accounts?${qs}`);
      setStudentAccounts(res.data || []);
      if (targetTab === 'CAN_BO') {
        setCanBoTotal(res.pagination?.total || 0);
      } else {
        setStudentTotal(res.pagination?.total || 0);
      }
      setStudentTotalPages(res.pagination?.totalPages || 1);
    } catch (err: any) {
      toast.error(err?.message || (targetTab === 'CAN_BO' ? 'Không thể tải danh sách tài khoản cán bộ' : 'Không thể tải danh sách tài khoản sinh viên'));
    } finally {
      setLoadingStudents(false);
    }
  };

  useEffect(() => {
    load();
    api
      .get('/auth/student-accounts?page=1&limit=1&personType=CAN_BO')
      .then((r) => setCanBoTotal(r.pagination?.total || 0))
      .catch(() => {});
    api
      .get('/auth/student-accounts?page=1&limit=1&personType=SINH_VIEN')
      .then((r) => setStudentTotal(r.pagination?.total || 0))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (accountTab === 'STUDENTS' || accountTab === 'CAN_BO') {
      loadStudentAccounts(studentPage, appliedStudentSearch, accountTab);
    }
  }, [studentPage, appliedStudentSearch, accountTab]);

  const currentRoleObj = HCMUE_ROLES.find((r) => r.value === role) || HCMUE_ROLES[3];

  const handleRoleChange = (nextRole: string) => {
    setRole(nextRole);
    const obj = HCMUE_ROLES.find((r) => r.value === nextRole);
    if (obj && obj.units.length > 0) setDepartment(obj.units[0]);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.trim().length < 6) {
      toast.error('Mật khẩu phải có ít nhất 6 ký tự');
      return;
    }
    setCreating(true);
    try {
      await api.post('/auth/admins', { username, password, role, permissions, fullName, position, department, email });
      toast.success(`Đã tạo tài khoản "${username}"`);
      setShowCreate(false);
      setUsername('');
      setPassword('');
      setFullName('');
      setPosition('');
      setEmail('');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi tạo tài khoản');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (a: any) => {
    setBusyId(a.id);
    try {
      await api.patch(`/auth/admins/${a.id}`, { isActive: !a.isActive });
      toast.success(a.isActive ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật trạng thái tài khoản');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (a: any) => {
    const pw = window.prompt(`Nhập mật khẩu mới cho tài khoản "${a.username}" (tối thiểu 8 ký tự):`);
    if (pw === null) return;
    if (pw.trim().length < 8) {
      toast.error('Mật khẩu mới phải có ít nhất 8 ký tự');
      return;
    }
    setBusyId(a.id);
    try {
      await api.patch(`/auth/admins/${a.id}`, { newPassword: pw.trim() });
      toast.success(`Đã đặt lại mật khẩu cho "${a.username}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đặt lại mật khẩu');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (a: any) => {
    if (!window.confirm(`Xác nhận xóa tài khoản "${a.username}"?`)) return;
    setBusyId(a.id);
    try {
      await api.delete(`/auth/admins/${a.id}`);
      toast.success('Đã xóa tài khoản');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa tài khoản');
    } finally {
      setBusyId(null);
    }
  };

  const handleStudentSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = studentSearch.trim();
    if (studentPage === 1 && appliedStudentSearch === trimmed) {
      loadStudentAccounts(1, trimmed);
    } else {
      setStudentPage(1);
      setAppliedStudentSearch(trimmed);
    }
  };

  const handleSaveStudentPerms = async () => {
    if (!editingStudent) return;
    setSavingPerms(true);
    try {
      await api.patch(`/auth/student-accounts/${editingStudent.id}/permissions`, {
        permissions: {
          canBookRoom: studentPerms.canBookRoom === true,
          canManageAttendance: studentPerms.canManageAttendance === true,
          canCreateActivity: studentPerms.canCreateActivity === true,
          canManageVolunteer: studentPerms.canManageVolunteer === true,
        },
      });
      toast.success(`Đã lưu phân quyền cho ${editingStudent.fullName}`);
      setEditingStudent(null);
      await loadStudentAccounts(studentPage, appliedStudentSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể lưu phân quyền sinh viên');
    } finally {
      setSavingPerms(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Quản lý tài khoản</h1>
        <button
          type="button"
          onClick={() => setShowCreate((s) => !s)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition"
        >
          <Plus className="w-4 h-4" /> Tạo tài khoản
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Nhóm quyền *</label>
            <select value={role} onChange={(e) => handleRoleChange(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
              {HCMUE_ROLES.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Đơn vị / Khoa / Phòng (theo sơ đồ HCMUE)</label>
            <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100">
              {currentRoleObj.units.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Tên đăng nhập *</label>
            <input required value={username} onChange={(e) => setUsername(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mật khẩu (tối thiểu 6 ký tự) *</label>
            <input required type="password" minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mật khẩu" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Họ và tên *</label>
            <input required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Họ và tên" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Chức vụ</label>
            <input value={position} onChange={(e) => setPosition(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          </div>
          <div className="md:col-span-3 pt-1">
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Phân quyền chức năng</label>
            <div className="flex flex-wrap gap-3 text-slate-700 dark:text-slate-200">
              {[
                { key: 'canBookRoom', label: 'Đăng ký mượn phòng' },
                ...(role !== 'SINH_VIEN' ? [{ key: 'canManageRooms', label: 'Quản lý phòng & cơ sở' }] : []),
                { key: 'canManageVolunteer', label: 'Nhập/sửa ngày tình nguyện' },
                { key: 'canCreateActivity', label: 'Tạo hoạt động tình nguyện' },
                { key: 'canManageAttendance', label: 'Quản lý điểm danh' },
              ].map((p) => (
                <label key={p.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(permissions[p.key])}
                    onChange={(e) => setPermissions((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              Hủy
            </button>
            <button type="submit" disabled={creating} className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50">
              {creating ? 'Đang tạo...' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      )}

      <div className="flex gap-6 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setAccountTab('STAFF')}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            accountTab === 'STAFF'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Tài khoản Quản trị &amp; Đơn vị ({admins.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setAccountTab('CAN_BO');
            setStudentPage(1);
            setStudentSearch('');
            setAppliedStudentSearch('');
          }}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            accountTab === 'CAN_BO'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Tài khoản Cán bộ ({canBoTotal.toLocaleString('vi-VN')})
        </button>
        <button
          type="button"
          onClick={() => {
            setAccountTab('STUDENTS');
            setStudentPage(1);
            setStudentSearch('');
            setAppliedStudentSearch('');
          }}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            accountTab === 'STUDENTS'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Tài khoản Sinh viên ({studentTotal.toLocaleString('vi-VN')})
        </button>
      </div>

      {accountTab === 'STAFF' ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <th className="py-3 px-4">Tài khoản</th>
                <th className="py-3 px-4">Nhóm quyền</th>
                <th className="py-3 px-4">Họ và tên</th>
                <th className="py-3 px-4">Đơn vị / Chức vụ</th>
                <th className="py-3 px-4">Đăng nhập cuối</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loadingAdmins ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Đang tải danh sách tài khoản...
                  </td>
                </tr>
              ) : admins.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Chưa có tài khoản quản trị hoặc đơn vị nào
                  </td>
                </tr>
              ) : (
                admins.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-[#1e3a5f] dark:text-sky-400 whitespace-nowrap">
                      <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />@{a.username}
                      {(a.username === 'admin' || a.role === 'QUAN_TRI' || a.role === 'ADMIN' || a.role === 'SUPER_ADMIN') && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-sans font-semibold">
                          Cao nhất
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                        {a.username === 'admin' || a.role === 'QUAN_TRI' || a.role === 'ADMIN' || a.role === 'SUPER_ADMIN'
                          ? 'Quản trị viên'
                          : ROLE_LABEL_MAP[a.role] || a.role || 'Quản trị viên'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{a.fullName}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{[a.department, a.position].filter(Boolean).join(' • ') || '—'}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(a.lastLoginAt)}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${a.isActive ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300' : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'}`}>
                        {a.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => handleResetPassword(a)}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          title="Đặt lại mật khẩu"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        {a.username !== 'admin' && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => handleToggleActive(a)}
                              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40"
                              title={a.isActive ? 'Khóa tài khoản' : 'Mở khóa'}
                            >
                              {a.isActive ? <Ban className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === a.id}
                              onClick={() => handleDelete(a)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                              title="Xóa tài khoản"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          <form onSubmit={handleStudentSearchSubmit} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder={accountTab === 'CAN_BO' ? 'Tìm tài khoản cán bộ theo tên đăng nhập, Mã CB, Họ tên, Đơn vị...' : 'Tìm tài khoản sinh viên theo MSSV, Họ tên, Đơn vị...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <button type="submit" disabled={loadingStudents} className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50">
              Tìm
            </button>
          </form>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                    <th className="py-2.5 px-4">{accountTab === 'CAN_BO' ? 'Tài khoản / Mã CB' : 'Tài khoản (MSSV)'}</th>
                    <th className="py-2.5 px-4">Họ và tên</th>
                    <th className="py-2.5 px-4">Đơn vị</th>
                    <th className="py-2.5 px-4">{accountTab === 'CAN_BO' ? 'Chức danh' : 'Khóa'}</th>
                    <th className="py-2.5 px-4">Trạng thái</th>
                    <th className="py-2.5 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {loadingStudents ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        Đang tải danh sách tài khoản...
                      </td>
                    </tr>
                  ) : studentAccounts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        Không tìm thấy tài khoản phù hợp
                      </td>
                    </tr>
                  ) : (
                    studentAccounts.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                          <div>{s.username}</div>
                          {accountTab === 'CAN_BO' && s.staffCode && s.staffCode !== s.username && (
                            <div className="text-[10px] font-normal text-slate-400">Mã CB: {s.staffCode}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">{s.fullName}</td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">{s.department || '—'}</td>
                        <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300">{accountTab === 'CAN_BO' ? (s.position || '—') : (s.cohort || '—')}</td>
                        <td className="py-2.5 px-4">
                          {s.isLocked ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                              Đã khóa
                            </span>
                          ) : (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                s.isActivated
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {s.isActivated ? 'Đã kích hoạt' : 'Chưa kích hoạt'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right space-x-3 whitespace-nowrap">
                          <Link
                            to={accountTab === 'CAN_BO' ? `/admin/staff/${encodeURIComponent(s.staffCode || s.username)}` : `/admin/students/${encodeURIComponent(s.username)}`}
                            className="text-xs text-slate-600 dark:text-slate-300 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:underline font-medium"
                          >
                            Xem hồ sơ
                          </Link>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => {
                              setEditingStudent(s);
                              setStudentPerms(s.permissions || {});
                            }}
                            className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-semibold disabled:opacity-40"
                          >
                            Cấp quyền
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={async () => {
                              const nextLocked = !s.isLocked;
                              const label = accountTab === 'CAN_BO' ? 'cán bộ' : 'sinh viên';
                              if (!window.confirm(nextLocked ? `Khóa tài khoản ${label} ${s.username}?` : `Mở khóa tài khoản ${label} ${s.username}?`)) return;
                              setBusyId(s.id);
                              try {
                                await api.patch(`/auth/student-accounts/${s.id}/lock`, { isLocked: nextLocked });
                                toast.success(nextLocked ? `Đã khóa tài khoản ${s.username}` : `Đã mở khóa tài khoản ${s.username}`);
                                await loadStudentAccounts(studentPage, appliedStudentSearch, accountTab === 'CAN_BO' ? 'CAN_BO' : 'STUDENTS');
                              } catch (err: any) {
                                toast.error(err?.message || 'Không thể cập nhật trạng thái tài khoản');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className={`text-xs hover:underline font-semibold disabled:opacity-40 ${
                              s.isLocked ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {s.isLocked ? 'Mở khóa' : 'Khóa tài khoản'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={async () => {
                              const defaultHint = accountTab === 'CAN_BO' ? 'tên đăng nhập / Mã CB mặc định' : 'MSSV mặc định';
                              if (!window.confirm(`Đặt lại mật khẩu tài khoản ${s.username} về ${defaultHint}?`)) return;
                              setBusyId(s.id);
                              try {
                                await api.post(`/auth/student-accounts/${s.id}/reset-password`);
                                toast.success(`Đã đặt lại mật khẩu ${s.username} về mặc định`);
                                await loadStudentAccounts(studentPage, appliedStudentSearch, accountTab === 'CAN_BO' ? 'CAN_BO' : 'STUDENTS');
                              } catch (err: any) {
                                toast.error(err?.message || 'Không thể đặt lại mật khẩu');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="text-xs text-[#1e3a5f] dark:text-sky-400 hover:underline font-medium disabled:opacity-40"
                          >
                            Đặt lại mật khẩu
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>Trang {studentPage} / {studentTotalPages}</span>
              <div className="space-x-2">
                <button
                  type="button"
                  disabled={studentPage <= 1 || loadingStudents}
                  onClick={() => setStudentPage((p) => p - 1)}
                  className="px-3 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={studentPage >= studentTotalPages || loadingStudents}
                  onClick={() => setStudentPage((p) => p + 1)}
                  className="px-3 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  Sau
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl text-xs">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Cấp quyền tài khoản {accountTab === 'CAN_BO' ? 'cán bộ' : 'sinh viên'}
              </h3>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                {editingStudent.fullName} ({editingStudent.username}) — {editingStudent.isActivated ? 'Đã kích hoạt' : 'Chưa kích hoạt'}
              </p>
            </div>
            <div className="space-y-2.5">
              {[
                { key: 'canManageAttendance', label: 'Điểm danh' },
                { key: 'canCreateActivity', label: 'Tạo hoạt động tình nguyện' },
                { key: 'canManageVolunteer', label: 'Quản lý hoạt động tình nguyện' },
                { key: 'canBookRoom', label: 'Đăng ký mượn phòng' },
              ].map((p) => (
                <label key={p.key} className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(studentPerms[p.key])}
                    onChange={(e) => setStudentPerms((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                  />
                  <span className="font-medium">{p.label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={savingPerms}
                onClick={() => setEditingStudent(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={savingPerms}
                onClick={handleSaveStudentPerms}
                className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
              >
                {savingPerms ? 'Đang lưu...' : 'Lưu quyền'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
