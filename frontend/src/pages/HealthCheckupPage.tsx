import React, { useEffect, useState, useCallback } from 'react';
import {
  Stethoscope,
  Search,
  Download,
  CheckCircle2,
  Clock,
  Users,
  Eye,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
} from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

interface HealthRecord {
  id: string;
  stt: number | null;
  isExamined: boolean;
  studentNo: string;
  className: string | null;
  examDate: string | null;
  cccd: string | null;
  fullName: string;
  dob: string | null;
  gender: string | null;
  ethnicity: string | null;
  phone: string | null;
  address: string | null;
  province: string | null;
  ward: string | null;
  heightCm: number | null;
  weightKg: number | null;
  respiratoryRate: number | null;
  pulse: number | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  visionUncorrectedRight: string | null;
  visionUncorrectedLeft: string | null;
  visionCorrectedRight: string | null;
  visionCorrectedLeft: string | null;
  diagnoses: Record<string, string> | null;
}

const DIAGNOSIS_LABELS: Record<string, string> = {
  tuanHoan: 'Tuần hoàn',
  hoHap: 'Hô hấp',
  tieuHoa: 'Tiêu hóa',
  thanTietNieu: 'Thận - Tiết niệu',
  noiTiet: 'Nội tiết',
  coXuongKhop: 'Cơ xương khớp',
  thanKinh: 'Thần kinh',
  tamThan: 'Tâm thần',
  ngoaiKhoa: 'Ngoại khoa',
  daLieu: 'Da liễu',
  sanKhoa: 'Sản khoa',
  phuKhoa: 'Phụ khoa',
  mat: 'Mắt',
  taiMuiHong: 'Tai Mũi Họng',
  rangHamMat: 'Răng Hàm Mặt',
};

function calcBmi(heightCm: number | null, weightKg: number | null): string | null {
  if (!heightCm || !weightKg || heightCm <= 50) return null;
  const h = heightCm / 100;
  return (weightKg / (h * h)).toFixed(1);
}

export default function HealthCheckupPage() {
  const [rows, setRows] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ totalAll: 0, examinedCount: 0, notExaminedCount: 0 });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState<'ALL' | 'EXAMINED' | 'NOT_EXAMINED'>('ALL');
  const [examDate, setExamDate] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [examDates, setExamDates] = useState<Array<{ value: string; count: number }>>([]);

  const [selected, setSelected] = useState<HealthRecord | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    api
      .get<{ examDates: Array<{ value: string; count: number }> }>('/health-checkups/filters')
      .then((res) => setExamDates(res.examDates || []))
      .catch(() => {});
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        status,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(examDate ? { examDate } : {}),
        ...(classFilter.trim() ? { className: classFilter.trim() } : {}),
      });
      const res = await api.get<{
        data: HealthRecord[];
        stats: { totalAll: number; examinedCount: number; notExaminedCount: number };
        pagination: { total: number; totalPages: number };
      }>(`/health-checkups?${qs}`);
      setRows(res.data || []);
      if (res.stats) setStats(res.stats);
      setTotal(res.pagination?.total || 0);
      setTotalPages(Math.max(1, res.pagination?.totalPages || 1));
    } catch {
      toast.error('Không thể tải dữ liệu khám sức khỏe');
    } finally {
      setLoading(false);
    }
  }, [page, limit, status, debouncedSearch, examDate, classFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExport = () => {
    const qs = new URLSearchParams({
      status,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(examDate ? { examDate } : {}),
      ...(classFilter.trim() ? { className: classFilter.trim() } : {}),
    });
    window.open(`/api/health-checkups/export?${qs}`, '_blank');
  };

  const handleToggleExamined = async (rec: HealthRecord) => {
    setSaving(true);
    try {
      const next = !rec.isExamined;
      const res = await api.patch<{ data: HealthRecord }>(`/health-checkups/${rec.id}`, {
        isExamined: next,
      });
      toast.success(next ? `Đã đánh dấu Đã khám cho ${rec.fullName}` : `Đã chuyển về Chưa khám cho ${rec.fullName}`);
      setSelected(res.data);
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật trạng thái');
    } finally {
      setSaving(false);
    }
  };

  const getPageNumbers = (current: number, maxP: number): (number | '...')[] => {
    if (maxP <= 7) return Array.from({ length: maxP }, (_, i) => i + 1);
    const out: (number | '...')[] = [1];
    const s = Math.max(2, current - 1);
    const e = Math.min(maxP - 1, current + 1);
    if (s > 2) out.push('...');
    for (let p = s; p <= e; p++) out.push(p);
    if (e < maxP - 1) out.push('...');
    out.push(maxP);
    return out;
  };

  const pctExamined = stats.totalAll > 0 ? ((stats.examinedCount / stats.totalAll) * 100).toFixed(1) : '0.0';
  const pctNotExamined = stats.totalAll > 0 ? ((stats.notExaminedCount / stats.totalAll) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">Khám sức khỏe sinh viên</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dữ liệu tổng hợp từ sheet ThongTinHanhChinh (ICD-10 • Thông tư 06/2026/TT-BYT)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
          >
            <Download className="w-4 h-4" />
            Xuất Excel
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-slate-500">Tổng sinh viên trong danh sách</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {stats.totalAll.toLocaleString('vi-VN')}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200 dark:border-emerald-900/50 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">Đã khám sức khỏe</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">
                {stats.examinedCount.toLocaleString('vi-VN')}
              </span>
              <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full">
                {pctExamined}%
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-900/50 p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-medium text-amber-700 dark:text-amber-400">Chưa khám sức khỏe</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="text-2xl font-bold text-amber-700 dark:text-amber-400">
                {stats.notExaminedCount.toLocaleString('vi-VN')}
              </span>
              <span className="text-xs font-semibold text-amber-600 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-full">
                {pctNotExamined}%
              </span>
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filter & Table Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', `Tất cả (${stats.totalAll.toLocaleString('vi-VN')})`],
                ['EXAMINED', `Đã khám (${stats.examinedCount.toLocaleString('vi-VN')})`],
                ['NOT_EXAMINED', `Chưa khám (${stats.notExaminedCount.toLocaleString('vi-VN')})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => {
                  setStatus(k);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                  status === k
                    ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm MSSV, Họ tên, CCCD, SĐT..."
                className="w-60 pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <input
              type="text"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc theo Lớp..."
              className="w-36 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
            />
            <select
              value={examDate}
              onChange={(e) => {
                setExamDate(e.target.value);
                setPage(1);
              }}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="">Tất cả ngày khám</option>
              {examDates.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.value} ({d.count})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Spreadsheet-style Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px] bg-slate-50/70 dark:bg-slate-800/40">
                <th className="py-2.5 px-3">STT</th>
                <th className="py-2.5 px-3">Trạng thái</th>
                <th className="py-2.5 px-3">Mã số SV</th>
                <th className="py-2.5 px-3">Họ và tên</th>
                <th className="py-2.5 px-3">Lớp</th>
                <th className="py-2.5 px-3">Ngày khám</th>
                <th className="py-2.5 px-3">Thể lực (Cao/Nặng/HA/Mạch)</th>
                <th className="py-2.5 px-3">Thị lực (MP/MT)</th>
                <th className="py-2.5 px-3">Chẩn đoán ICD-10</th>
                <th className="py-2.5 px-3 text-right">Hồ sơ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    Đang tải dữ liệu khám sức khỏe...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-400">
                    Không tìm thấy hồ sơ khám sức khỏe phù hợp
                  </td>
                </tr>
              ) : (
                rows.map((r, idx) => {
                  const bmi = calcBmi(r.heightCm, r.weightKg);
                  const diagEntries = Object.entries(r.diagnoses || {}).filter(([, v]) => Boolean(v));
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelected(r)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-2.5 px-3 text-slate-500">{r.stt ?? (page - 1) * limit + idx + 1}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {r.isExamined ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 font-semibold text-[11px]">
                            <CheckCircle2 className="w-3 h-3" /> Đã khám
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-semibold text-[11px]">
                            <Clock className="w-3 h-3" /> Chưa khám
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {r.studentNo}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{r.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {[r.dob, r.gender, r.phone].filter(Boolean).join(' • ') || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {r.className || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {r.examDate || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {r.heightCm || r.weightKg ? (
                          <div>
                            <span className="font-semibold">{r.heightCm ?? '—'}cm</span> /{' '}
                            <span className="font-semibold">{r.weightKg ?? '—'}kg</span>
                            {bmi && <span className="text-slate-400"> (BMI {bmi})</span>}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                        {(r.bpSystolic || r.pulse) && (
                          <div className="text-slate-500">
                            HA: {r.bpSystolic ?? '—'}/{r.bpDiastolic ?? '—'} • Mạch: {r.pulse ?? '—'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {r.visionUncorrectedRight || r.visionUncorrectedLeft ? (
                          <div>
                            KK: <strong>{r.visionUncorrectedRight || '—'}</strong>/
                            <strong>{r.visionUncorrectedLeft || '—'}</strong>
                          </div>
                        ) : null}
                        {r.visionCorrectedRight || r.visionCorrectedLeft ? (
                          <div>
                            CK: <strong>{r.visionCorrectedRight || '—'}</strong>/
                            <strong>{r.visionCorrectedLeft || '—'}</strong>
                          </div>
                        ) : null}
                        {!r.visionUncorrectedRight &&
                          !r.visionUncorrectedLeft &&
                          !r.visionCorrectedRight &&
                          !r.visionCorrectedLeft && <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-2.5 px-3 max-w-[240px]">
                        {diagEntries.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {diagEntries.slice(0, 3).map(([k, v]) => (
                              <span
                                key={k}
                                className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800 text-[10px] font-medium"
                              >
                                {DIAGNOSIS_LABELS[k] || k}: <strong>{v}</strong>
                              </span>
                            ))}
                            {diagEntries.length > 3 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-semibold">
                                +{diagEntries.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(r);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-[#1e3a5f] hover:text-white text-slate-700 dark:text-slate-300 text-[11px] font-semibold transition"
                        >
                          <Eye className="w-3.5 h-3.5" /> Xem
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {total > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Hiển thị{' '}
                <strong className="text-slate-900 dark:text-white">
                  {((page - 1) * limit + 1).toLocaleString('vi-VN')}–
                  {Math.min(total, page * limit).toLocaleString('vi-VN')}
                </strong>{' '}
                / <strong className="text-slate-900 dark:text-white">{total.toLocaleString('vi-VN')}</strong> sinh viên
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Mỗi trang:</span>
                <select
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium outline-none"
                >
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              {getPageNumbers(page, totalPages).map((item, i) =>
                item === '...' ? (
                  <span key={`d-${i}`} className="px-2 py-1 text-slate-400">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    className={`min-w-[28px] px-2 py-1 rounded-lg font-semibold ${
                      item === page
                        ? 'bg-[#1e3a5f] text-white'
                        : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item}
                  </button>
                )
              )}
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(totalPages)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Full Health Record Detail Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">{selected.fullName}</h2>
                <div className="text-xs text-slate-500 mt-0.5 font-mono">
                  MSSV: {selected.studentNo} {selected.className ? `• Lớp ${selected.className}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleToggleExamined(selected)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                    selected.isExamined
                      ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                      : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                  }`}
                >
                  {selected.isExamined ? '✓ Đã khám (Bấm để đổi)' : '⏳ Chưa khám (Đánh dấu đã khám)'}
                </button>
                <button
                  onClick={() => setSelected(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Hành chính */}
              <div>
                <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider mb-2.5">
                  1. Thông tin hành chính
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl">
                  <div>
                    <div className="text-slate-400">Ngày khám</div>
                    <div className="font-semibold text-slate-900 dark:text-white">{selected.examDate || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Ngày sinh</div>
                    <div className="font-semibold text-slate-900 dark:text-white">{selected.dob || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Giới tính / Dân tộc</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {[selected.gender, selected.ethnicity].filter(Boolean).join(' • ') || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Số CMND / CCCD</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">{selected.cccd || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Số điện thoại</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">{selected.phone || '—'}</div>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <div className="text-slate-400">Chỗ ở hiện tại</div>
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {[selected.address, selected.ward, selected.province].filter(Boolean).join(', ') || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Thể lực & Thị lực */}
              <div>
                <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider mb-2.5">
                  2. Chỉ số thể lực &amp; Thị lực
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl">
                  <div>
                    <div className="text-slate-400">Chiều cao</div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {selected.heightCm ? `${selected.heightCm} cm` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Cân nặng</div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {selected.weightKg ? `${selected.weightKg} kg` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">BMI</div>
                    <div className="font-bold text-sm text-[#1e3a5f] dark:text-sky-400">
                      {calcBmi(selected.heightCm, selected.weightKg) || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Huyết áp</div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">
                      {selected.bpSystolic || selected.bpDiastolic
                        ? `${selected.bpSystolic ?? '—'}/${selected.bpDiastolic ?? '—'} mmHg`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Mạch</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {selected.pulse ? `${selected.pulse} lần/phút` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Nhịp thở</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {selected.respiratoryRate ? `${selected.respiratoryRate} lần/phút` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Thị lực không kính (MP / MT)</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {selected.visionUncorrectedRight || '—'} / {selected.visionUncorrectedLeft || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-400">Thị lực có kính (MP / MT)</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {selected.visionCorrectedRight || '—'} / {selected.visionCorrectedLeft || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Chẩn đoán chuyên khoa */}
              <div>
                <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider mb-2.5">
                  3. Chẩn đoán chuyên khoa (ICD-10)
                </h3>
                {Object.entries(selected.diagnoses || {}).filter(([, v]) => Boolean(v)).length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-slate-400">
                    Chưa ghi nhận chẩn đoán bất thường
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(selected.diagnoses || {})
                      .filter(([, v]) => Boolean(v))
                      .map(([k, v]) => (
                        <div
                          key={k}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 flex items-center justify-between gap-2"
                        >
                          <span className="text-slate-500 font-medium">{DIAGNOSIS_LABELS[k] || k}</span>
                          <span className="font-mono font-bold text-sky-700 dark:text-sky-300">{v}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
