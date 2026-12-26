import React, { useEffect, useState } from 'react';
import { Link, useSearchParams, useOutletContext } from 'react-router-dom';
import { Search, Download, CreditCard, Eye, ChevronLeft, ChevronRight, Plus, X, Trash2 } from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { VN_ETHNICITIES } from '../constants/ethnicities';
import { toast } from 'sonner';

const HCMUE_ALL_UNITS = [
  'Hội đồng Trường',
  'Ban Giám hiệu',
  'Đảng ủy',
  'Công đoàn',
  'Đoàn TNCS Hồ Chí Minh',
  'Hội Sinh viên Việt Nam',
  'Phòng Tổ chức - Hành chính',
  'Phòng Đào tạo',
  'Phòng Sau đại học',
  'Phòng Khảo thí và Đảm bảo chất lượng',
  'Phòng Khoa học Công nghệ và Môi trường',
  'Phòng Hợp tác Quốc tế',
  'Phòng Công tác chính trị và Học sinh, sinh viên',
  'Phòng Quản trị - Thiết bị',
  'Phòng Kế hoạch - Tài chính',
  'Phòng Công nghệ Thông tin',
  'Phòng Thanh tra Đào tạo',
  'Trạm Y tế',
  'Thư viện',
  'Ký túc xá',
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
  'Trường Trung học Thực hành',
  'Viện Nghiên cứu Giáo dục',
  'Phân hiệu Long An',
  'Phân hiệu Gia Lai',
];

export default function StudentsPage({ defaultPersonType = 'SINH_VIEN' }: { defaultPersonType?: 'SINH_VIEN' | 'CAN_BO' }) {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isSuperAdmin = Boolean(outlet?.isSuperAdmin);
  const canEditStudents = Boolean(
    isSuperAdmin || outlet?.admin?.permissions?.canManageAttendance
  );
  const [searchParams] = useSearchParams();
  const [personType, setPersonType] = useState<'SINH_VIEN' | 'CAN_BO'>(defaultPersonType);
  const isStaff = personType === 'CAN_BO';
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [appliedSearch, setAppliedSearch] = useState(searchParams.get('search') || '');
  const [department, setDepartment] = useState('');
  const [cohort, setCohort] = useState('');
  const [position, setPosition] = useState('');
  const [gender, setGender] = useState('');
  const [ethnicity, setEthnicity] = useState('');
  const [hasRfid, setHasRfid] = useState('');
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState<{ departments: string[]; cohorts: string[]; positions?: string[]; genders?: string[]; ethnicities?: string[] }>({ departments: [], cohorts: [], positions: [] });
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [newPersonType, setNewPersonType] = useState('Sinh viên');
  const [newStudentNo, setNewStudentNo] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newDepartment, setNewDepartment] = useState('Khoa Công nghệ Thông tin');
  const [newPosition, setNewPosition] = useState('');
  const [newCohort, setNewCohort] = useState('');
  const [newDob, setNewDob] = useState('');
  const [newGender, setNewGender] = useState('');
  const [newEthnicity, setNewEthnicity] = useState('Kinh');
  const [newCccd, setNewCccd] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRfid, setNewRfid] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rfidModal, setRfidModal] = useState<{ studentNo: string; fullName: string; rfid: string; original: string | null } | null>(null);
  const [savingRfid, setSavingRfid] = useState(false);

  useEffect(() => {
    setPersonType(defaultPersonType);
    setDepartment('');
    setCohort('');
    setPosition('');
    setGender('');
    setEthnicity('');
    setHasRfid('');
    setShowAdd(false);
    setPage(1);
  }, [defaultPersonType]);

  useEffect(() => {
    api.get(`/students/filters?personType=${personType}`).then((res) => setFilters(res)).catch(() => {});
  }, [personType]);

  const urlSearch = searchParams.get('search') || '';
  useEffect(() => {
    setSearch(urlSearch);
    setAppliedSearch(urlSearch);
    setPage(1);
  }, [urlSearch]);

  const loadStudents = async (targetPage = page, overrideSearch = appliedSearch) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        personType,
        ...(overrideSearch.trim() ? { search: overrideSearch.trim() } : {}),
        ...(department ? { department } : {}),
        ...(!isStaff && cohort ? { cohort } : {}),
        ...(isStaff && position ? { position } : {}),
        ...(gender ? { gender } : {}),
        ...(!isStaff && ethnicity ? { ethnicity } : {}),
        ...(hasRfid ? { hasRfid } : {}),
      });
      const res = await api.get(`/students?${qs}`);
      setStudents(res.data || []);
      setPagination(res.pagination || { page: 1, total: 0, totalPages: 1 });
    } catch (err: any) {
      toast.error(err?.message || (isStaff ? 'Không thể tải danh sách cán bộ' : 'Không thể tải danh sách sinh viên'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudents(page, appliedSearch);
  }, [page, personType, department, cohort, position, gender, ethnicity, hasRfid, appliedSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = search.trim();
    if (page === 1 && appliedSearch === trimmed) {
      loadStudents(1, trimmed);
    } else {
      setPage(1);
      setAppliedSearch(trimmed);
    }
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await api.post('/students', {
        personType: isStaff ? 'CAN_BO' : 'SINH_VIEN',
        studentNo: newStudentNo.trim(),
        fullName: newFullName.trim(),
        department: newDepartment,
        position: isStaff ? newPosition.trim() || null : null,
        cohort: isStaff ? null : newCohort.trim() || newPersonType,
        dob: isStaff ? null : newDob.trim() || null,
        gender: newGender || null,
        ethnicity: isStaff ? null : newEthnicity || null,
        cccd: isStaff ? null : newCccd.trim() || null,
        email: isStaff ? null : newEmail.trim() || null,
        phone: isStaff ? null : newPhone.trim() || null,
        rfid: newRfid.trim() || null,
      });
      toast.success(`Đã thêm ${isStaff ? 'cán bộ' : newPersonType}: ${newFullName}`);
      setShowAdd(false);
      setNewStudentNo('');
      setNewFullName('');
      setNewPosition('');
      setNewCohort('');
      setNewDob('');
      setNewGender('');
      setNewEthnicity('Kinh');
      setNewCccd('');
      setNewEmail('');
      setNewPhone('');
      setNewRfid('');
      loadStudents(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể thêm hồ sơ');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePerson = async (s: any) => {
    if (!window.confirm(`Xác nhận xóa vĩnh viễn hồ sơ ${isStaff ? 'cán bộ' : 'sinh viên'} "${s.fullName}" (${s.studentNo})?`)) return;
    try {
      await api.delete(`/students/${encodeURIComponent(s.studentNo)}`);
      toast.success(`Đã xóa hồ sơ ${s.fullName}`);
      loadStudents(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa hồ sơ');
    }
  };

  const handleSaveRfid = async (unlink = false) => {
    if (!rfidModal || savingRfid) return;
    setSavingRfid(true);
    try {
      const val = unlink ? '' : rfidModal.rfid.trim();
      if (!val) {
        await api.delete(`/students/${encodeURIComponent(rfidModal.studentNo)}/rfid`);
        toast.success('Đã gỡ liên kết thẻ RFID');
      } else {
        await api.patch(`/students/${encodeURIComponent(rfidModal.studentNo)}/rfid`, { rfid: val });
        toast.success('Đã cập nhật thẻ RFID');
      }
      setRfidModal(null);
      loadStudents(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật RFID');
    } finally {
      setSavingRfid(false);
    }
  };

  const hasFilters = Boolean(search || appliedSearch || department || cohort || position || gender || ethnicity || hasRfid);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            {isStaff ? 'Danh sách cán bộ' : 'Danh sách sinh viên'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Tổng số: {pagination.total.toLocaleString('vi-VN')} hồ sơ</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.open(`/api/students/export?personType=${personType}`, '_blank')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          {canEditStudents && (
            <button
              type="button"
              onClick={() => setShowAdd((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> {isStaff ? 'Thêm cán bộ' : 'Thêm hồ sơ'}
            </button>
          )}
        </div>
      </div>

      {canEditStudents && showAdd && (
        <form onSubmit={handleAddPerson} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {!isStaff && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Đối tượng</label>
              <select value={newPersonType} onChange={(e) => setNewPersonType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                <option value="Sinh viên">Sinh viên</option>
                <option value="Nghiên cứu sinh">Nghiên cứu sinh</option>
                <option value="Học viên cao học">Học viên cao học</option>
              </select>
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{isStaff ? 'Mã cán bộ *' : 'MSSV *'}</label>
            <input required value={newStudentNo} onChange={(e) => setNewStudentNo(e.target.value)} placeholder={isStaff ? 'VD: K189 hoặc 0407' : 'Nhập mã số sinh viên'} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Họ và tên *</label>
            <input required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} placeholder="Họ và tên" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          </div>
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{isStaff ? 'Đơn vị / Phòng ban' : 'Khoa / Đơn vị'}</label>
            <select value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">
              {Array.from(new Set([...HCMUE_ALL_UNITS, ...filters.departments])).map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          {isStaff ? (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Chức danh / Chức vụ</label>
              <input value={newPosition} onChange={(e) => setNewPosition(e.target.value)} placeholder="VD: Giảng viên, Chuyên viên..." className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
            </div>
          ) : (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Khóa</label>
              <input value={newCohort} onChange={(e) => setNewCohort(e.target.value)} placeholder="VD: K50" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
            </div>
          )}
          {!isStaff && (
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Ngày sinh</label>
              <input type="date" value={newDob} onChange={(e) => setNewDob(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
            </div>
          )}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Giới tính</label>
            <select value={newGender} onChange={(e) => setNewGender(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">
              <option value="">— Chọn —</option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
            </select>
          </div>
          {!isStaff && (
            <>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Dân tộc</label>
                <select value={newEthnicity} onChange={(e) => setNewEthnicity(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100">
                  <option value="">— Chọn dân tộc —</option>
                  {VN_ETHNICITIES.map((eth) => (
                    <option key={eth} value={eth}>{eth}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Số CCCD</label>
                <input value={newCccd} onChange={(e) => setNewCccd(e.target.value)} placeholder="CCCD 12 số" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Số điện thoại</label>
                <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="09xxxxxxxx" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono" />
              </div>
            </>
          )}
          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">RFID (tùy chọn)</label>
            <input value={newRfid} onChange={(e) => setNewRfid(e.target.value)} placeholder="Mã thẻ NFC (nếu có)" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono" />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">Hủy</button>
            <button type="submit" disabled={submitting} className="px-4 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium disabled:opacity-50">
              {submitting ? 'Đang lưu...' : 'Lưu hồ sơ'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <form onSubmit={handleSearchSubmit} className="p-3.5 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 xl:grid-cols-12 gap-2">
          <div className="sm:col-span-2 lg:col-span-3 xl:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isStaff ? 'Tìm Mã CB, Họ tên, Đơn vị, Chức danh...' : 'Tìm MSSV, Họ tên, CCCD, SĐT...'}
              className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setAppliedSearch('');
                  setPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                aria-label="Xóa từ khóa"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
            className="lg:col-span-3 xl:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
          >
            <option value="">Tất cả đơn vị</option>
            {filters.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          {isStaff ? (
            <select
              value={position}
              onChange={(e) => {
                setPosition(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 xl:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
            >
              <option value="">Tất cả chức danh</option>
              {(filters.positions || []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={cohort}
              onChange={(e) => {
                setCohort(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-1 xl:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
            >
              <option value="">Khóa</option>
              {filters.cohorts.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select
            value={gender}
            onChange={(e) => {
              setGender(e.target.value);
              setPage(1);
            }}
            className="lg:col-span-1 xl:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
          >
            <option value="">Giới tính</option>
            <option value="Nam">Nam</option>
            <option value="Nữ">Nữ</option>
          </select>
          {!isStaff && (
            <select
              value={ethnicity}
              onChange={(e) => {
                setEthnicity(e.target.value);
                setPage(1);
              }}
              className="lg:col-span-2 xl:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
            >
              <option value="">Tất cả dân tộc</option>
              {VN_ETHNICITIES.map((eth) => (
                <option key={eth} value={eth}>
                  {eth}
                </option>
              ))}
            </select>
          )}
          <select
            value={hasRfid}
            onChange={(e) => {
              setHasRfid(e.target.value);
              setPage(1);
            }}
            className="lg:col-span-1 xl:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
          >
            <option value="">Trạng thái RFID</option>
            <option value="true">Đã có RFID</option>
            <option value="false">Chưa có RFID</option>
          </select>
          <div className="sm:col-span-2 lg:col-span-1 xl:col-span-1 flex items-center gap-1">
            <button
              type="submit"
              className="flex-1 px-3 py-1.5 rounded-lg bg-[#1e3a5f] text-white text-xs font-medium hover:bg-[#162d4a]"
            >
              Tìm
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setAppliedSearch('');
                  setDepartment('');
                  setCohort('');
                  setPosition('');
                  setGender('');
                  setEthnicity('');
                  setHasRfid('');
                  setPage(1);
                }}
                title="Xóa toàn bộ bộ lọc"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 uppercase text-[11px] font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">STT</th>
                <th className="py-2.5 px-3">{isStaff ? 'Mã CB / Chức danh' : 'MSSV'}</th>
                <th className="py-2.5 px-3">Họ và tên</th>
                <th className="py-2.5 px-3">{isStaff ? 'Đơn vị / Phòng ban' : 'Khoa / Đơn vị'}</th>
                <th className="py-2.5 px-3 w-16 text-center">Giới tính</th>
                {!isStaff && <th className="py-2.5 px-3 w-20">Dân tộc</th>}
                {!isStaff && <th className="py-2.5 px-3">CCCD / SĐT</th>}
                <th className="py-2.5 px-3">RFID</th>
                <th className="py-2.5 px-3 hidden 2xl:table-cell">Mã QR</th>
                <th className="py-2.5 px-3 hidden 2xl:table-cell">Số thẻ</th>
                <th className="py-2.5 px-3 hidden 2xl:table-cell">Ngày cấp thẻ</th>
                {!isStaff && <th className="py-2.5 px-3 w-16 text-center">Ngày TN</th>}
                <th className="py-2.5 px-3 w-24 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={isStaff ? 10 : 13} className="py-12 text-center text-slate-400">
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={isStaff ? 10 : 13} className="py-12 text-center text-slate-400">
                    {isStaff ? 'Không tìm thấy cán bộ phù hợp' : 'Không tìm thấy sinh viên phù hợp'}
                  </td>
                </tr>
              ) : (
                students.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-400 tabular-nums">{(page - 1) * 25 + idx + 1}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">{s.studentNo}</div>
                      {isStaff && s.position && (
                        <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-medium truncate max-w-[160px]" title={s.position}>
                          {s.position}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                      <div>{s.fullName}</div>
                      {!isStaff && s.dob && <div className="text-[11px] text-slate-400">{s.dob}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-1.5">
                        {!isStaff && s.cohort && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold text-[10px] shrink-0">
                            {s.cohort}
                          </span>
                        )}
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate max-w-[210px]" title={s.department || ''}>
                          {s.department || '—'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-700 dark:text-slate-300">{s.gender || '—'}</td>
                    {!isStaff && <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">{s.ethnicity || '—'}</td>}
                    {!isStaff && (
                      <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                        <div className="text-slate-800 dark:text-slate-200">{s.cccd || '—'}</div>
                        <div className="text-slate-500 dark:text-slate-400">{s.phone || '—'}</div>
                      </td>
                    )}
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {s.rfid ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-medium">
                          {s.rfid}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-400 text-[11px]">
                          Chưa có
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] max-w-[180px] truncate hidden 2xl:table-cell" title={s.qrBarcode || ''}>
                      {s.qrBarcode ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 text-[11px] font-medium max-w-[165px] truncate">
                          {s.qrBarcode}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap text-slate-700 dark:text-slate-300 hidden 2xl:table-cell">
                      {s.cardNumber || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-400 hidden 2xl:table-cell">
                      {s.cardIssuedDate || '—'}
                    </td>
                    {!isStaff && (
                      <td className="py-2.5 px-3 text-center font-bold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                        {s.totalVolunteerDays}
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        {canEditStudents && (
                          <button
                            type="button"
                            onClick={() => setRfidModal({ studentNo: s.studentNo, fullName: s.fullName, rfid: s.rfid || '', original: s.rfid || null })}
                            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            title="Cập nhật thẻ RFID"
                            aria-label="Cập nhật thẻ RFID"
                          >
                            <CreditCard className="w-4 h-4" />
                          </button>
                        )}
                        <Link
                          to={isStaff ? `/admin/staff/${encodeURIComponent(s.studentNo)}` : `/admin/students/${encodeURIComponent(s.studentNo)}`}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                          title={isStaff ? 'Xem hồ sơ cán bộ' : 'Xem hồ sơ sinh viên'}
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                        {isStaff && isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeletePerson(s)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                            title="Xóa hồ sơ cán bộ"
                            aria-label="Xóa hồ sơ cán bộ"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Trang {pagination.page} / {Math.max(1, pagination.totalPages)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
              aria-label="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
              aria-label="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {rfidModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !savingRfid && setRfidModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Cập nhật thẻ RFID</h2>
              <button type="button" onClick={() => !savingRfid && setRfidModal(null)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-slate-600 dark:text-slate-300">
              <div className="font-semibold text-slate-900 dark:text-white">{rfidModal.fullName}</div>
              <div className="font-mono text-slate-500 dark:text-slate-400">{rfidModal.studentNo}</div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Mã thẻ RFID</label>
              <input
                autoFocus
                value={rfidModal.rfid}
                onChange={(e) => setRfidModal({ ...rfidModal, rfid: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveRfid(false)}
                placeholder="Chạm thẻ hoặc nhập mã RFID..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {rfidModal.original ? (
                <button
                  type="button"
                  disabled={savingRfid}
                  onClick={() => handleSaveRfid(true)}
                  className="px-3 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
                >
                  Gỡ thẻ RFID
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button type="button" disabled={savingRfid} onClick={() => setRfidModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                  Hủy
                </button>
                <button type="button" disabled={savingRfid} onClick={() => handleSaveRfid(false)} className="px-4 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium disabled:opacity-50">
                  {savingRfid ? 'Đang lưu...' : 'Lưu'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
