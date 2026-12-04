import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Download, CreditCard, Eye, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { api } from '../services/api';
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

export default function StudentsPage() {
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [department, setDepartment] = useState('');
  const [cohort, setCohort] = useState('');
  const [hasRfid, setHasRfid] = useState('');
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, total: 0, totalPages: 1 });
  const [filters, setFilters] = useState<{ departments: string[]; cohorts: string[] }>({ departments: [], cohorts: [] });
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [newPersonType, setNewPersonType] = useState('Sinh viên');
  const [newStudentNo, setNewStudentNo] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newDepartment, setNewDepartment] = useState('Khoa Công nghệ Thông tin');
  const [newCohort, setNewCohort] = useState('');
  const [newRfid, setNewRfid] = useState('');

  useEffect(() => {
    api.get('/students/filters').then((res) => setFilters(res)).catch(() => {});
  }, []);

  const loadStudents = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '25',
        ...(search ? { search } : {}),
        ...(department ? { department } : {}),
        ...(cohort ? { cohort } : {}),
        ...(hasRfid ? { hasRfid } : {}),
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
  }, [page, department, cohort, hasRfid]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadStudents();
  };

  const handleAddPerson = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/students', {
        studentNo: newStudentNo.trim(),
        fullName: newFullName.trim(),
        department: newDepartment,
        cohort: newCohort.trim() || newPersonType,
        rfid: newRfid.trim() || null,
      });
      toast.success(`Đã thêm ${newPersonType}: ${newFullName}`);
      setShowAdd(false);
      setNewStudentNo('');
      setNewFullName('');
      setNewCohort('');
      setNewRfid('');
      loadStudents();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể thêm hồ sơ');
    }
  };

  const handleQuickRfid = async (studentNo: string, currentRfid: string | null) => {
    const newRfid = window.prompt(`Nhập RFID mới cho sinh viên ${studentNo}:`, currentRfid || '');
    if (newRfid === null) return;
    try {
      if (newRfid.trim() === '') {
        await api.delete(`/students/${encodeURIComponent(studentNo)}/rfid`);
        toast.success('Đã gỡ liên kết RFID');
      } else {
        await api.patch(`/students/${encodeURIComponent(studentNo)}/rfid`, { rfid: newRfid.trim() });
        toast.success('Đã cập nhật RFID');
      }
      loadStudents();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi cập nhật RFID');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Danh sách sinh viên</h1>
          <p className="text-xs text-slate-500">Tổng số: {pagination.total.toLocaleString('vi-VN')} sinh viên</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" /> Thêm SV / Cán bộ / GV
          </button>
          <button
            onClick={() => window.open('/api/students/export', '_blank')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" /> Xuất Excel
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleAddPerson} className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Đối tượng</label>
            <select value={newPersonType} onChange={(e) => setNewPersonType(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800">
              <option value="Sinh viên">Sinh viên</option>
              <option value="Cán bộ">Cán bộ</option>
              <option value="Giảng viên">Giảng viên</option>
              <option value="Nghiên cứu sinh">Nghiên cứu sinh</option>
              <option value="Học viên cao học">Học viên cao học</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">MSSV / Mã cán bộ / Mã GV *</label>
            <input required value={newStudentNo} onChange={(e) => setNewStudentNo(e.target.value)} placeholder="Nhập MSSV / Mã cán bộ" className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Họ và tên *</label>
            <input required value={newFullName} onChange={(e) => setNewFullName(e.target.value)} placeholder="Họ và tên" className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Đơn vị / Khoa / Phòng (HCMUE)</label>
            <select value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800">
              {HCMUE_ALL_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Khóa / Chức danh</label>
            <input value={newCohort} onChange={(e) => setNewCohort(e.target.value)} placeholder="Nhập khóa / chức danh" className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800" />
          </div>
          <div>
            <label className="block font-semibold mb-1">RFID (tùy chọn)</label>
            <input value={newRfid} onChange={(e) => setNewRfid(e.target.value)} placeholder="UID thẻ NFC (nếu có)" className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800 font-mono" />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-xl border">Hủy</button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold">Lưu hồ sơ</button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm MSSV, Họ tên (có/không dấu), RFID..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
            />
          </div>
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
            className="md:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Tất cả đơn vị / Khoa</option>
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
            className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Tất cả khóa</option>
            {filters.cohorts.map((c) => (
              <option key={c} value={c}>
                Khóa {c}
              </option>
            ))}
          </select>
          <select
            value={hasRfid}
            onChange={(e) => {
              setHasRfid(e.target.value);
              setPage(1);
            }}
            className="md:col-span-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="">Trạng thái RFID</option>
            <option value="true">Đã có RFID</option>
            <option value="false">Chưa có RFID</option>
          </select>
          <button
            type="submit"
            className="md:col-span-1 px-3 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold hover:bg-[#162d4a]"
          >
            Tìm
          </button>
        </form>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <div className="overflow-auto max-h-[calc(100vh-290px)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px] font-semibold">
                <th className="py-2.5 px-3 w-14 text-center">STT</th>
                <th className="py-2.5 px-3 w-36">MSSV</th>
                <th className="py-2.5 px-3">Họ và tên</th>
                <th className="py-2.5 px-3">Đơn vị</th>
                <th className="py-2.5 px-3 w-40">RFID</th>
                <th className="py-2.5 px-3 w-20 text-center">Khóa</th>
                <th className="py-2.5 px-3 w-24 text-center">Ngày TN</th>
                <th className="py-2.5 px-3 w-24 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Đang tải dữ liệu...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Không tìm thấy sinh viên phù hợp
                  </td>
                </tr>
              ) : (
                students.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-3 text-center text-slate-400 tabular-nums">{s.stt ?? (page - 1) * 25 + idx + 1}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">{s.studentNo}</td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{s.fullName}</td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{s.department || '—'}</td>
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
                    <td className="py-2.5 px-3 text-center text-slate-700 dark:text-slate-300">{s.cohort || '—'}</td>
                    <td className="py-2.5 px-3 text-center font-bold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                      {s.totalVolunteerDays}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => handleQuickRfid(s.studentNo, s.rfid)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#1e3a5f] hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                          title="Cập nhật RFID thủ công"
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
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
