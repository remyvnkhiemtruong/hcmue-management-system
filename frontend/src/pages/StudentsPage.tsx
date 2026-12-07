import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Download, CreditCard, Eye, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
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
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [department, setDepartment] = useState('');
  const [cohort, setCohort] = useState('');
  const [gender, setGender] = useState('');
  const [ethnicity, setEthnicity] = useState('');
  const [personType, setPersonType] = useState<'SINH_VIEN' | 'CAN_BO'>(defaultPersonType);
  useEffect(() => {
    setPersonType(defaultPersonType);
    setPage(1);
  }, [defaultPersonType]);
  const [hasRfid, setHasRfid] = useState('');
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState<{ departments: string[]; cohorts: string[]; genders?: string[]; ethnicities?: string[] }>({ departments: [], cohorts: [] });
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [newPersonType, setNewPersonType] = useState('Sinh viên');
  const [newStudentNo, setNewStudentNo] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newDepartment, setNewDepartment] = useState('Khoa Công nghệ Thông tin');
  const [newCohort, setNewCohort] = useState('');
  const [newGender, setNewGender] = useState('');
  const [newEthnicity, setNewEthnicity] = useState('Kinh');
  const [newCccd, setNewCccd] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRfid, setNewRfid] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [rfidModal, setRfidModal] = useState<{ studentNo: string; fullName: string; rfid: string; original: string | null } | null>(null);
  const [savingRfid, setSavingRfid] = useState(false);

  useEffect(() => {
    api.get('/students/filters').then((res) => setFilters(res)).catch(() => {});
  }, []);

  const urlSearch = searchParams.get('search') || '';
  useEffect(() => {
    if (urlSearch !== search) {
      setSearch(urlSearch);
      setPage(1);
    }
  }, [urlSearch]);

  const loadStudents = async (overrideSearch?: string) => {
    setLoading(true);
    const activeSearch = overrideSearch !== undefined ? overrideSearch : search;
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '25',
        ...(activeSearch ? { search: activeSearch } : {}),
        ...(department ? { department } : {}),
        ...(cohort ? { cohort } : {}),
        ...(gender ? { gender } : {}),
        ...(ethnicity ? { ethnicity } : {}),
        ...(hasRfid ? { hasRfid } : {}),
      personType,
      });
      const res = await api.get(`/students?${qs}`);
      setStudents(res.data || []);
      setPagination(res.pagination || { page: 1, total: 0, totalPages: 1 });
    } catch {
      toast.error('Không thể tải danh sách sinh viên');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudents();
  }, [page, department, cohort, gender, ethnicity, hasRfid, personType, urlSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadStudents();
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await api.post('/students', {
        studentNo: newStudentNo.trim(),
        fullName: newFullName.trim(),
        department: newDepartment,
        cohort: newCohort.trim() || newPersonType,
        gender: newGender || null,
        ethnicity: newEthnicity || null,
        cccd: newCccd.trim() || null,
        phone: newPhone.trim() || null,
        rfid: newRfid.trim() || null,
      });
      toast.success(`Đã thêm ${newPersonType}: ${newFullName}`);
      setShowAdd(false);
      setNewStudentNo('');
      setNewFullName('');
      setNewCohort('');
      setNewGender('');
      setNewEthnicity('Kinh');
      setNewCccd('');
      setNewPhone('');
      setNewRfid('');
      loadStudents();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể thêm hồ sơ');
    } finally {
      setSubmitting(false);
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
      loadStudents();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật RFID');
    } finally {
      setSavingRfid(false);
    }
  };

  const hasFilters = Boolean(search || department || cohort || gender || ethnicity || hasRfid);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
              {personType === 'CAN_BO' ? 'Danh sách cán bộ' : 'Danh sách sinh viên'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">Tổng số: {pagination.total.toLocaleString('vi-VN')} hồ sơ</p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-xs font-medium">
            <button
              type="button"
              onClick={() => { setPersonType('SINH_VIEN'); setPage(1); }}
              className={`px-3 py-1.5 rounded-md transition ${personType !== 'CAN_BO' ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              Sinh viên
            </button>
            <button
              type="button"
              onClick={() => { setPersonType('CAN_BO'); setPage(1); }}
              className={`px-3 py-1.5 rounded-md transition ${personType === 'CAN_BO' ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
            >
              Cán bộ
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => window.open('/api/students/export', '_blank')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          <button
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm hồ sơ
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleAddPerson} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Đối tượng</label>
            <select value={newPersonType} onChange={(e) => setNewPersonType(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="Sinh viên">Sinh viên</option>
              <option value="Cán bộ">Cán bộ</option>
              <option value="Giảng viên">Giảng viên</option>
              <option value="Nghiên cứu sinh">Nghiên cứu sinh</option>
              <option value="Học viên cao học">Học viên cao học</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">MSSV / Mã cán bộ *</label>
            <input required value={newStudentNo} onChange={(e) => setNewStudentNo(e.target.value)} placeholder="Nhập MSSV / Mã cán bộ" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-medium mb-1">Họ và tên *</label>
            <input required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} placeholder="Họ và tên" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-medium mb-1">Khoa / Đơn vị</label>
            <select value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              {HCMUE_ALL_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Khóa / Chức danh</label>
            <input value={newCohort} onChange={(e) => setNewCohort(e.target.value)} placeholder="VD: K50" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-medium mb-1">Giới tính</label>
            <select value={newGender} onChange={(e) => setNewGender(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="">— Chọn —</option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Dân tộc</label>
            <select value={newEthnicity} onChange={(e) => setNewEthnicity(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="">— Chọn dân tộc —</option>
              {VN_ETHNICITIES.map((eth) => (
                <option key={eth} value={eth}>{eth}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Số CCCD</label>
            <input value={newCccd} onChange={(e) => setNewCccd(e.target.value)} placeholder="CCCD 12 số" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
          </div>
          <div>
            <label className="block font-medium mb-1">Số điện thoại</label>
            <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="09xxxxxxxx" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
          </div>
          <div>
            <label className="block font-medium mb-1">RFID (tùy chọn)</label>
            <input value={newRfid} onChange={(e) => setNewRfid(e.target.value)} placeholder="Mã thẻ NFC (nếu có)" className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono" />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">Hủy</button>
            <button type="submit" disabled={submitting} className="px-4 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium disabled:opacity-50">
              {submitting ? 'Đang lưu...' : 'Lưu hồ sơ'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <form onSubmit={handleSearchSubmit} className="p-3.5 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2">
          <div className="md:col-span-3 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm MSSV, Họ tên, CCCD, Lớp, SĐT..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setPage(1);
                  loadStudents('');
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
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
            className="md:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Tất cả đơn vị</option>
            {filters.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={cohort}
            onChange={(e) => {
              setCohort(e.target.value);
              setPage(1);
            }}
            className="md:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Khóa</option>
            {filters.cohorts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={gender}
            onChange={(e) => {
              setGender(e.target.value);
              setPage(1);
            }}
            className="md:col-span-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Giới tính</option>
            <option value="Nam">Nam</option>
            <option value="Nữ">Nữ</option>
          </select>
          <select
            value={ethnicity}
            onChange={(e) => {
              setEthnicity(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Tất cả dân tộc</option>
            {VN_ETHNICITIES.map((eth) => (
              <option key={eth} value={eth}>
                {eth}
              </option>
            ))}
          </select>
          <select
            value={hasRfid}
            onChange={(e) => {
              setHasRfid(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Trạng thái RFID</option>
            <option value="true">Đã có RFID</option>
            <option value="false">Chưa có RFID</option>
          </select>
          <div className="md:col-span-1 flex items-center gap-1">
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
                  setDepartment('');
                  setCohort('');
                  setGender('');
                  setEthnicity('');
                  setHasRfid('');
                  setPage(1);
                }}
                title="Xóa toàn bộ bộ lọc"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </form>
        <div className="overflow-auto max-h-[calc(100vh-290px)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px] font-semibold">
                <th className="py-2.5 px-3 w-12 text-center">STT</th>
                <th className="py-2.5 px-3 w-32">{personType === 'CAN_BO' ? 'Mã cán bộ' : 'MSSV'}</th>
                <th className="py-2.5 px-3">Họ và tên</th>
                <th className="py-2.5 px-3">Khoa / Đơn vị</th>
                <th className="py-2.5 px-3 w-20 text-center">Giới tính</th>
                <th className="py-2.5 px-3 w-24">Dân tộc</th>
                <th className="py-2.5 px-3 w-32">CCCD / SĐT</th>
                <th className="py-2.5 px-3 w-36">RFID</th>
                <th className="py-2.5 px-3 w-40">Mã QR</th>
                <th className="py-2.5 px-3 w-40">Số thẻ</th>
                <th className="py-2.5 px-3 w-28">Ngày cấp thẻ</th>
                <th className="py-2.5 px-3 w-20 text-center">Ngày TN</th>
                <th className="py-2.5 px-3 w-20 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-slate-400">
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 text-center text-slate-400">
                    Không tìm thấy sinh viên phù hợp
                  </td>
                </tr>
              ) : (
                students.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-400 tabular-nums">{s.stt ?? (page - 1) * 25 + idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">{s.studentNo}</td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                      <div>{s.fullName}</div>
                      {s.dob && <div className="text-[11px] text-slate-400">{s.dob}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      <div className="flex items-center gap-1.5">
                        {s.cohort && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold text-[10px] shrink-0">
                            {s.cohort}
                          </span>
                        )}
                        <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate max-w-[190px]" title={s.department || ''}>
                          {s.department || ''}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-center text-slate-700 dark:text-slate-300">{s.gender || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">{s.ethnicity || '—'}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      <div className="text-slate-800 dark:text-slate-200">{s.cccd || '—'}</div>
                      <div className="text-slate-500">{s.phone || '—'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      {s.rfid ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-[11px] font-medium">
                          {s.rfid}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-400 dark:bg-slate-800 text-[11px]">
                          Chưa có
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] max-w-[180px] truncate" title={s.qrBarcode || ''}>
                      {s.qrBarcode ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 text-[11px] font-medium max-w-[165px] truncate">
                          {s.qrBarcode}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {s.cardNumber || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {s.cardIssuedDate || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-bold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                      {s.totalVolunteerDays}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => setRfidModal({ studentNo: s.studentNo, fullName: s.fullName, rfid: s.rfid || '', original: s.rfid || null })}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                          title="Cập nhật thẻ RFID"
                          aria-label="Cập nhật thẻ RFID"
                        >
                          <CreditCard className="w-4 h-4" />
                        </button>
                        <Link
                          to={`/admin/students/${encodeURIComponent(s.studentNo)}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#1e3a5f] hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                          title="Xem hồ sơ sinh viên"
                        >
                          <Eye className="w-4 h-4" />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
          <span className="text-slate-500">
            Trang {pagination.page} / {Math.max(1, pagination.totalPages)}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
              aria-label="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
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
              <div className="font-mono text-slate-500">{rfidModal.studentNo}</div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Mã thẻ RFID</label>
              <input
                autoFocus
                value={rfidModal.rfid}
                onChange={(e) => setRfidModal({ ...rfidModal, rfid: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveRfid(false)}
                placeholder="Chạm thẻ hoặc nhập mã RFID..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {rfidModal.original ? (
                <button
                  type="button"
                  disabled={savingRfid}
                  onClick={() => handleSaveRfid(true)}
                  className="px-3 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
                >
                  Gỡ thẻ RFID
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button type="button" disabled={savingRfid} onClick={() => setRfidModal(null)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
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
