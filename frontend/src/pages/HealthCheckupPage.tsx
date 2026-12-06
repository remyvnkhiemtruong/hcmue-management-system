import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Stethoscope,
  Search,
  Download,
  CheckCircle2,
  Clock,
  Users,
  Edit3,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
  Save,
  ArrowRight,
  Plus,
  BookOpen,
  History,
  Maximize2,
  Minimize2,
  FileSpreadsheet,
} from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN } from '../utils/format';
import { VN_ETHNICITIES } from '../constants/ethnicities';
import { toast } from 'sonner';

interface HealthRecord {
  id: string;
  stt: number | null;
  isExamined: boolean;
  studentNo: string;
  className: string | null;
  examDate: string | null;
  examDateVN?: string;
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
  lastEditedBy?: string | null;
  lastEditedAt?: string | null;
}

interface HealthActivity {
  id: string;
  name: string;
  status: string;
}

interface HealthLogItem {
  id: string;
  studentNo: string;
  studentFullName: string;
  activityId: string | null;
  activityName: string | null;
  actorUsername: string;
  actorFullName: string;
  actorRole: string;
  actionType: 'CREATED' | 'UPDATED' | 'SUPPLEMENTED';
  changedFields: string[] | null;
  createdAt: string;
}

interface ActorStat {
  actorUsername: string;
  actorFullName: string;
  actorRole: string;
  createdCount: number;
  updatedCount: number;
  supplementedCount: number;
  total: number;
  distinctRecords: number;
}

interface IcdResult {
  code: string;
  nameVn: string;
  chapterCode?: string | null;
  chapterName?: string | null;
  groupName?: string | null;
}

const SPECIALTIES: Array<{ key: string; label: string; quickCodes?: string[] }> = [
  { key: 'mat', label: 'Mắt', quickCodes: ['H52.1', 'H52.2', 'H52.0'] },
  { key: 'rangHamMat', label: 'Răng Hàm Mặt', quickCodes: ['K02.1', 'K08.3', 'K01.1'] },
  { key: 'taiMuiHong', label: 'Tai Mũi Họng', quickCodes: ['J32.8', 'J30.4', 'J35.0'] },
  { key: 'tuanHoan', label: 'Tuần hoàn', quickCodes: ['R00.0', 'I10'] },
  { key: 'hoHap', label: 'Hô hấp' },
  { key: 'tieuHoa', label: 'Tiêu hóa', quickCodes: ['K29.5', 'K21.9'] },
  { key: 'daLieu', label: 'Da liễu', quickCodes: ['L23.9', 'L70.0'] },
  { key: 'ngoaiKhoa', label: 'Ngoại khoa', quickCodes: ['Z98.8'] },
  { key: 'noiTiet', label: 'Nội tiết', quickCodes: ['E79.0'] },
  { key: 'coXuongKhop', label: 'Cơ xương khớp' },
  { key: 'thanKinh', label: 'Thần kinh' },
  { key: 'tamThan', label: 'Tâm thần' },
  { key: 'thanTietNieu', label: 'Thận - Tiết niệu' },
  { key: 'sanKhoa', label: 'Sản khoa' },
  { key: 'phuKhoa', label: 'Phụ khoa' },
];

const DIAGNOSIS_LABELS: Record<string, string> = Object.fromEntries(SPECIALTIES.map((s) => [s.key, s.label]));

function calcBmi(heightCm: number | string | null | undefined, weightKg: number | string | null | undefined): { value: string; label: string; color: string } | null {
  const hNum = Number(heightCm);
  const wNum = Number(weightKg);
  if (!Number.isFinite(hNum) || !Number.isFinite(wNum) || hNum <= 50 || wNum <= 10) return null;
  const h = hNum / 100;
  const bmi = wNum / (h * h);
  const val = bmi.toFixed(1);
  if (bmi < 18.5) return { value: val, label: 'Thiếu cân', color: 'text-amber-600' };
  if (bmi < 25) return { value: val, label: 'Bình thường', color: 'text-emerald-600' };
  if (bmi < 30) return { value: val, label: 'Thừa cân', color: 'text-orange-600' };
  return { value: val, label: 'Béo phì', color: 'text-rose-600' };
}

function todayIso(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${y}-${m}-${d}`;
}

function formatIsoToVN(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(iso);
}

interface FormState {
  isExamined: boolean;
  examDate: string;
  className: string;
  dob: string;
  gender: string;
  ethnicity: string;
  cccd: string;
  phone: string;
  address: string;
  ward: string;
  province: string;
  heightCm: string;
  weightKg: string;
  respiratoryRate: string;
  pulse: string;
  bpSystolic: string;
  bpDiastolic: string;
  visionUncorrectedRight: string;
  visionUncorrectedLeft: string;
  visionCorrectedRight: string;
  visionCorrectedLeft: string;
  diagnoses: Record<string, string>;
}

function recordToForm(r: HealthRecord): FormState {
  return {
    isExamined: Boolean(r.isExamined),
    examDate: r.examDate || '',
    className: r.className || '',
    dob: r.dob || '',
    gender: r.gender || '',
    ethnicity: r.ethnicity || '',
    cccd: r.cccd || '',
    phone: r.phone || '',
    address: r.address || '',
    ward: r.ward || '',
    province: r.province || '',
    heightCm: r.heightCm !== null && r.heightCm !== undefined ? String(r.heightCm) : '',
    weightKg: r.weightKg !== null && r.weightKg !== undefined ? String(r.weightKg) : '',
    respiratoryRate: r.respiratoryRate !== null && r.respiratoryRate !== undefined ? String(r.respiratoryRate) : '',
    pulse: r.pulse !== null && r.pulse !== undefined ? String(r.pulse) : '',
    bpSystolic: r.bpSystolic !== null && r.bpSystolic !== undefined ? String(r.bpSystolic) : '',
    bpDiastolic: r.bpDiastolic !== null && r.bpDiastolic !== undefined ? String(r.bpDiastolic) : '',
    visionUncorrectedRight: r.visionUncorrectedRight || '',
    visionUncorrectedLeft: r.visionUncorrectedLeft || '',
    visionCorrectedRight: r.visionCorrectedRight || '',
    visionCorrectedLeft: r.visionCorrectedLeft || '',
    diagnoses: { ...(r.diagnoses || {}) },
  };
}

export default function HealthCheckupPage() {
  const [rows, setRows] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [lookupOnly, setLookupOnly] = useState(false);
  const [exactQuery, setExactQuery] = useState('');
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
  const [examDates, setExamDates] = useState<Array<{ value: string; label?: string; count: number }>>([]);

  // Tabs & Volunteer Activity linking
  const [pageTab, setPageTab] = useState<'RECORDS' | 'LOGS'>('RECORDS');
  const [activities, setActivities] = useState<HealthActivity[]>([]);
  const [selectedActivityId, setSelectedActivityId] = useState<string>(
    () => localStorage.getItem('hcmue_health_activity_id') || ''
  );

  // Logs tab state
  const [logs, setLogs] = useState<HealthLogItem[]>([]);
  const [logStats, setLogStats] = useState({ totalActions: 0, createdCount: 0, updatedCount: 0, supplementedCount: 0, distinctRecords: 0 });
  const [logByActor, setLogByActor] = useState<ActorStat[]>([]);
  const [logLoading, setLogLoading] = useState(false);
  const [logActivityFilter, setLogActivityFilter] = useState('');

  // Data entry modal state
  const [editing, setEditing] = useState<HealthRecord | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [fullscreenModal, setFullscreenModal] = useState(false);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [excelCompact, setExcelCompact] = useState(false);

  // Local ICD-10 search state (strictly filtered by activeSpecialty!)
  const [activeSpecialty, setActiveSpecialty] = useState<string>('mat');
  const [icdQuery, setIcdQuery] = useState('');
  const [icdResults, setIcdResults] = useState<IcdResult[]>([]);
  const [icdLoading, setIcdLoading] = useState(false);
  const [icdSource, setIcdSource] = useState<string>('');

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    api
      .get<{ examDates: Array<{ value: string; label?: string; count: number }> }>('/health-checkups/filters')
      .then((res) => setExamDates(res.examDates || []))
      .catch(() => {});
    api
      .get<{ data: HealthActivity[] }>('/health-checkups/activities')
      .then((res) => setActivities(res.data || []))
      .catch(() => {});
  }, []);

  const loadLogs = useCallback(async () => {
    setLogLoading(true);
    try {
      const qs = new URLSearchParams({
        limit: '100',
        ...(logActivityFilter ? { activityId: logActivityFilter } : {}),
      });
      const res = await api.get<{
        data: HealthLogItem[];
        stats: typeof logStats;
        byActor: ActorStat[];
      }>(`/health-checkups/logs?${qs}`);
      setLogs(res.data || []);
      if (res.stats) setLogStats(res.stats);
      setLogByActor(res.byActor || []);
    } catch {
      toast.error('Không thể tải nhật ký nhập liệu');
    } finally {
      setLogLoading(false);
    }
  }, [logActivityFilter]);

  useEffect(() => {
    if (pageTab === 'LOGS') {
      loadLogs();
    }
  }, [pageTab, loadLogs]);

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
        lookupOnly?: boolean;
        data: HealthRecord[];
        stats: { totalAll: number; examinedCount: number; notExaminedCount: number };
        pagination: { total: number; totalPages: number };
      }>(`/health-checkups?${qs}`);
      setForbidden(false);
      setLookupOnly(Boolean(res.lookupOnly));
      setRows(res.data || []);
      if (res.stats) setStats(res.stats);
      setTotal(res.pagination?.total || 0);
      setTotalPages(Math.max(1, res.pagination?.totalPages || 1));
    } catch (err: any) {
      if (err?.status === 403 || String(err?.message || '').includes('phân công')) {
        setForbidden(true);
      } else {
        toast.error('Không thể tải dữ liệu khám sức khỏe');
      }
    } finally {
      setLoading(false);
    }
  }, [page, limit, status, debouncedSearch, examDate, classFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectSpecialty = (key: string) => {
    if (key !== activeSpecialty) {
      setIcdQuery('');
      setIcdResults([]);
      setActiveSpecialty(key);
    }
  };

  // Local ICD-10 search filtered STRICTLY by activeSpecialty (0ms on specialty switch, 180ms on typing)
  useEffect(() => {
    if (!editing) return;
    let cancelled = false;
    const delay = icdQuery.trim() ? 180 : 0;
    const t = setTimeout(async () => {
      setIcdLoading(true);
      try {
        const qs = new URLSearchParams({
          q: icdQuery.trim(),
          specialty: activeSpecialty,
        });
        const res = await api.get<{ data: IcdResult[]; source?: string }>(`/health-checkups/icd-search?${qs}`);
        if (!cancelled) {
          setIcdResults(res.data || []);
          setIcdSource(res.source || '');
        }
      } catch {
        if (!cancelled) setIcdResults([]);
      } finally {
        if (!cancelled) setIcdLoading(false);
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [icdQuery, activeSpecialty, editing]);

  const handleExactStudentLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = exactQuery.trim();
    if (!q) {
      toast.warning('Vui lòng nhập đúng MSSV hoặc số CCCD');
      return;
    }
    setLoading(true);
    try {
      const res = await api.get<{ data: HealthRecord[] }>(`/health-checkups?search=${encodeURIComponent(q)}`);
      const found = res.data || [];
      setRows(found);
      if (found.length === 0) {
        toast.error(`Không tìm thấy hồ sơ nào có đúng MSSV hoặc CCCD "${q}"`);
      } else if (found.length === 1) {
        openEditor(found[0]);
      }
    } catch {
      toast.error('Lỗi khi tra cứu hồ sơ');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateVolunteerActivity = async () => {
    const defaultName = `Tình nguyện viên khám sức khỏe — Ngày ${formatIsoToVN(todayIso())}`;
    const name = window.prompt('Nhập tên Hoạt động tình nguyện (hệ thống tự tạo Ca Sáng/Chiều + Buổi điểm danh):', defaultName);
    if (!name || !name.trim()) return;
    const daysRaw = window.prompt('Số ngày tình nguyện quy đổi (VD: 1 hoặc 0.5):', '1');
    const volunteerDays = Number(daysRaw || '1');
    const modeChoice = window.confirm('Chọn chế độ điểm danh:\n- OK = Điểm danh Vào/Ra (2 lượt)\n- Cancel = Điểm danh 1 lượt');
    try {
      const res = await api.post<{ data: HealthActivity }>('/health-checkups/activities/create', {
        name: name.trim(),
        volunteerDays: Number.isFinite(volunteerDays) && volunteerDays > 0 ? volunteerDays : 1,
        mode: modeChoice ? 'CHECK_IN_OUT' : 'SINGLE_ROUND',
        createDefaultShifts: true,
      });
      toast.success(`Đã tạo HĐTN "${res.data.name}" kèm Ca Sáng/Chiều và Buổi điểm danh!`);
      setActivities((prev) => [res.data, ...prev]);
      setSelectedActivityId(res.data.id);
      localStorage.setItem('hcmue_health_activity_id', res.data.id);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tạo hoạt động tình nguyện');
    }
  };

  const openEditor = (rec: HealthRecord, initialSpecialty?: string) => {
    setSelectedRowId(rec.id);
    setEditing(rec);
    setForm(recordToForm(rec));
    setActiveSpecialty(initialSpecialty || 'mat');
    setIcdQuery('');
    setIcdResults([]);
  };

  const appendIcdCode = (specialtyKey: string, code: string) => {
    if (!form) return;
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return;
    const current = String(form.diagnoses[specialtyKey] || '').trim();
    const parts = current
      ? current
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    if (!parts.some((p) => p.toUpperCase() === cleanCode)) {
      parts.push(cleanCode);
    }
    setForm({
      ...form,
      diagnoses: {
        ...form.diagnoses,
        [specialtyKey]: parts.join(', '),
      },
    });
    toast.success(`Đã thêm mã ${cleanCode} vào mục ${DIAGNOSIS_LABELS[specialtyKey] || specialtyKey}`);
  };

  const saveForm = async (openNext: boolean) => {
    if (!editing || !form) return;
    setSaving(true);
    try {
      const payload = {
        activityId: selectedActivityId || null,
        isExamined: form.isExamined,
        examDate: form.examDate.trim() || (form.isExamined ? todayIso() : null),
        className: form.className.trim() || null,
        dob: form.dob.trim() || null,
        gender: form.gender.trim() || null,
        ethnicity: form.ethnicity.trim() || null,
        cccd: form.cccd.trim() || null,
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        ward: form.ward.trim() || null,
        province: form.province.trim() || null,
        heightCm: form.heightCm === '' ? null : Number(form.heightCm),
        weightKg: form.weightKg === '' ? null : Number(form.weightKg),
        respiratoryRate: form.respiratoryRate === '' ? null : Number(form.respiratoryRate),
        pulse: form.pulse === '' ? null : Number(form.pulse),
        bpSystolic: form.bpSystolic === '' ? null : Number(form.bpSystolic),
        bpDiastolic: form.bpDiastolic === '' ? null : Number(form.bpDiastolic),
        visionUncorrectedRight: form.visionUncorrectedRight.trim() || null,
        visionUncorrectedLeft: form.visionUncorrectedLeft.trim() || null,
        visionCorrectedRight: form.visionCorrectedRight.trim() || null,
        visionCorrectedLeft: form.visionCorrectedLeft.trim() || null,
        diagnoses: form.diagnoses,
      };
      await api.patch<{ data: HealthRecord }>(`/health-checkups/${editing.id}`, payload);
      toast.success(`Đã lưu hồ sơ khám sức khỏe cho ${editing.fullName}`);

      const currentIdx = rows.findIndex((x) => x.id === editing.id);
      const nextRec = openNext && currentIdx >= 0 && currentIdx + 1 < rows.length ? rows[currentIdx + 1] : null;
      await loadData();
      if (nextRec) {
        openEditor(nextRec);
      } else {
        setEditing(null);
        setForm(null);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Không thể lưu hồ sơ khám sức khỏe');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    const toastId = toast.loading(`Đang tạo file Excel (${total.toLocaleString('vi-VN')} dòng)...`);
    try {
      const qs = new URLSearchParams({
        status,
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
        ...(examDate ? { examDate } : {}),
        ...(classFilter.trim() ? { className: classFilter.trim() } : {}),
      });
      const res = await fetch(`/api/health-checkups/export?${qs}`, { credentials: 'include' });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.message || `Lỗi xuất Excel (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      let fileName = 'Kham-suc-khoe-HCMUE.xlsx';
      const utf8Match = cd.match(/filename\*=UTF-8''([^;]+)/i);
      const asciiMatch = cd.match(/filename="([^"]+)"/i);
      if (utf8Match?.[1]) {
        try {
          fileName = decodeURIComponent(utf8Match[1]);
        } catch {
          fileName = asciiMatch?.[1] || fileName;
        }
      } else if (asciiMatch?.[1]) {
        fileName = asciiMatch[1];
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Đã xuất Excel thành công: ${fileName}`, { id: toastId });
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xuất file Excel', { id: toastId });
    } finally {
      setExporting(false);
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

  if (forbidden) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
        <Stethoscope className="w-10 h-10 text-slate-400 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">Không có quyền truy cập</h2>
        <p className="text-xs text-slate-500">
          Chỉ quản trị viên hoặc sinh viên tình nguyện được phân công nhập liệu khám sức khỏe mới có quyền truy cập trang này.
        </p>
      </div>
    );
  }

  const pctExamined = stats.totalAll > 0 ? ((stats.examinedCount / stats.totalAll) * 100).toFixed(1) : '0.0';
  const pctNotExamined = stats.totalAll > 0 ? ((stats.notExaminedCount / stats.totalAll) * 100).toFixed(1) : '0.0';
  const liveBmi = form ? calcBmi(form.heightCm, form.weightKg) : null;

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
              Dữ liệu ThongTinHanhChinh • Nhập liệu chi tiết &amp; tra cứu danh mục ICD-10 (Thông tư 06/2026/TT-BYT) tích hợp sẵn trong hệ thống
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setPageTab('RECORDS')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                pageTab === 'RECORDS' ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] shadow-xs' : 'text-slate-500'
              }`}
            >
              Danh sách hồ sơ
            </button>
            <button
              onClick={() => setPageTab('LOGS')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                pageTab === 'LOGS' ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] shadow-xs' : 'text-slate-500'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Nhật ký &amp; Thống kê nhập liệu
            </button>
          </div>
          <select
            value={selectedActivityId}
            onChange={(e) => {
              setSelectedActivityId(e.target.value);
              localStorage.setItem('hcmue_health_activity_id', e.target.value);
            }}
            title="Chọn hoạt động tình nguyện đang nhập liệu để ghi thống kê"
            className="max-w-[240px] px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/50 dark:bg-teal-950/30 text-xs font-semibold text-teal-900 dark:text-teal-200 outline-none"
          >
            <option value="">— Không gắn hoạt động TN —</option>
            {activities.map((a) => (
              <option key={a.id} value={a.id}>
                HĐTN: {a.name}
              </option>
            ))}
          </select>
          {!lookupOnly && (
            <>
              <button
                type="button"
                onClick={handleCreateVolunteerActivity}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition"
                title="Tạo mới hoạt động tình nguyện kèm ca tình nguyện và buổi điểm danh"
              >
                <Plus className="w-3.5 h-3.5" /> Tạo HĐTN
              </button>
              {selectedActivityId && (
                <Link
                  to={`/admin/activities/${selectedActivityId}`}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200 hover:bg-teal-100 text-xs font-semibold transition"
                  title="Mở trang quản lý ca tình nguyện, đăng ký và điểm danh của hoạt động này"
                >
                  Quản lý ca &amp; điểm danh <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </>
          )}
          <button
            onClick={pageTab === 'LOGS' ? loadLogs : loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || logLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          {!lookupOnly && (
            <button
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#107c41] hover:bg-[#0d6535] disabled:opacity-60 text-white text-xs font-semibold transition shadow-xs"
            >
              <Download className={`w-4 h-4 ${exporting ? 'animate-bounce' : ''}`} />
              {exporting ? 'Đang xuất Excel...' : `Xuất Excel (${total.toLocaleString('vi-VN')})`}
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards (Admin only — hidden in student lookup-only mode) */}
      {!lookupOnly && (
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
      )}

      {/* Logs & Volunteer Productivity Tab */}
      {pageTab === 'LOGS' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">Lọc theo Hoạt động tình nguyện:</span>
              <select
                value={logActivityFilter}
                onChange={(e) => setLogActivityFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
              >
                <option value="">Tất cả buổi / hoạt động</option>
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-700">
                Mới nhập: {logStats.createdCount}
              </span>
              <span className="px-3 py-1 rounded-full bg-sky-100 text-sky-700">
                Bổ sung: {logStats.supplementedCount}
              </span>
              <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800">
                Chỉnh sửa: {logStats.updatedCount}
              </span>
              <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700">
                Tổng hồ sơ SV: {logStats.distinctRecords}
              </span>
            </div>
          </div>

          {/* Per-student Volunteer Contribution Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Thống kê số hồ sơ theo sinh viên / cán bộ nhập liệu ({logByActor.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 px-3">Tài khoản / MSSV</th>
                    <th className="py-2 px-3">Họ và tên</th>
                    <th className="py-2 px-3">Hồ sơ mới nhập</th>
                    <th className="py-2 px-3">Bổ sung</th>
                    <th className="py-2 px-3">Chỉnh sửa</th>
                    <th className="py-2 px-3">Tổng lượt / Hồ sơ SV</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logByActor.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Chưa có dữ liệu nhật ký nhập liệu
                      </td>
                    </tr>
                  ) : (
                    logByActor.map((a) => (
                      <tr key={a.actorUsername}>
                        <td className="py-2 px-3 font-mono font-semibold">{a.actorUsername}</td>
                        <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{a.actorFullName}</td>
                        <td className="py-2 px-3 text-emerald-700 font-bold">{a.createdCount}</td>
                        <td className="py-2 px-3 text-sky-700 font-bold">{a.supplementedCount}</td>
                        <td className="py-2 px-3 text-amber-700 font-bold">{a.updatedCount}</td>
                        <td className="py-2 px-3 font-bold text-[#1e3a5f]">
                          {a.total} lượt ({a.distinctRecords} SV)
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Log Entries */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Chi tiết lịch sử can thiệp hồ sơ ({logs.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 px-3">Thời gian</th>
                    <th className="py-2 px-3">Người nhập liệu</th>
                    <th className="py-2 px-3">Hồ sơ sinh viên</th>
                    <th className="py-2 px-3">Loại tác động</th>
                    <th className="py-2 px-3">Hoạt động tình nguyện</th>
                    <th className="py-2 px-3">Trường đã thay đổi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 px-3 text-slate-500 whitespace-nowrap">{formatDateTimeVN(l.createdAt)}</td>
                      <td className="py-2 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{l.actorFullName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{l.actorUsername}</div>
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-semibold">{l.studentFullName}</div>
                        <div className="text-[11px] font-mono text-slate-500">{l.studentNo}</div>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            l.actionType === 'CREATED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : l.actionType === 'SUPPLEMENTED'
                              ? 'bg-sky-100 text-sky-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {l.actionType === 'CREATED' ? 'Nhập mới' : l.actionType === 'SUPPLEMENTED' ? 'Bổ sung' : 'Chỉnh sửa'}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{l.activityName || '—'}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                        {(l.changedFields || []).join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : lookupOnly ? (
      /* Assigned Volunteer Student Exact MSSV / CCCD Lookup Card */
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="max-w-xl mx-auto text-center space-y-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Tra cứu hồ sơ khám sức khỏe để nhập liệu
          </h2>
          <p className="text-xs text-slate-500">
            Để bảo mật thông tin sinh viên, vui lòng nhập chính xác <strong>Mã số sinh viên (MSSV)</strong> hoặc{' '}
            <strong>số CCCD/CMND</strong> trên phiếu khám giấy để mở hồ sơ nhập liệu.
          </p>
          <form onSubmit={handleExactStudentLookup} className="flex gap-2 pt-2">
            <input
              type="text"
              value={exactQuery}
              onChange={(e) => setExactQuery(e.target.value)}
              placeholder="Nhập chính xác MSSV (VD: 50.01.104.001) hoặc số CCCD 12 số..."
              autoFocus
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm outline-none focus:border-[#1e3a5f]"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-sm font-semibold transition"
            >
              Tìm hồ sơ
            </button>
          </form>
        </div>

        {rows.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2">
            {rows.map((r) => (
              <div
                key={r.id}
                onClick={() => openEditor(r)}
                className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-teal-600 cursor-pointer"
              >
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">{r.fullName}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    MSSV: {r.studentNo} • CCCD: {r.cccd || '—'} • Lớp: {r.className || '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openEditor(r)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Mở phiếu nhập liệu
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      ) : (
      /* Excel-like Spreadsheet Card (Admin full list) */
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-300 dark:border-slate-700 shadow-xs overflow-hidden flex flex-col">
        {/* Excel Ribbon / Filter Toolbar */}
        <div className="px-3 py-2.5 bg-[#f3f6f4] dark:bg-slate-900 border-b border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#107c41] text-white text-[11px] font-bold mr-1">
              <FileSpreadsheet className="w-3.5 h-3.5" /> ThongTinHanhChinh.xlsx
            </span>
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
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition ${
                  status === k
                    ? 'bg-[#107c41] text-white border-[#107c41]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm MSSV, Họ tên, CCCD, SĐT..."
                className="w-52 pl-8 pr-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#107c41]"
              />
            </div>
            <input
              type="text"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Lọc Lớp..."
              className="w-28 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#107c41]"
            />
            <select
              value={examDate}
              onChange={(e) => {
                setExamDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-[#107c41]"
            >
              <option value="">Tất cả ngày khám</option>
              {examDates.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label || formatIsoToVN(d.value)} ({d.count})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setExcelCompact((v) => !v)}
              className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
              title="Chuyển đổi giữa bảng Excel đầy đủ 40 cột và chế độ rút gọn"
            >
              {excelCompact ? 'Hiện đủ 40 cột Excel' : 'Thu gọn cột'}
            </button>
          </div>
        </div>

        {/* Excel Formula Bar (fx) */}
        {(() => {
          const activeRec = rows.find((r) => r.id === selectedRowId) || rows[0] || null;
          return (
            <div className="px-3 py-1 bg-white dark:bg-slate-950 border-b border-slate-300 dark:border-slate-700 flex items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold text-slate-700 dark:text-slate-200 shrink-0">
                {activeRec ? `A${activeRec.stt ?? 1}` : 'A1'}
              </span>
              <span className="italic font-serif font-bold text-slate-400 select-none">fx</span>
              <div className="truncate flex-1">
                {activeRec ? (
                  <>
                    <strong className="text-slate-900 dark:text-white">{activeRec.studentNo}</strong> — {activeRec.fullName}
                    {activeRec.className ? ` • Lớp ${activeRec.className}` : ''}
                    {activeRec.cccd ? ` • CCCD: ${activeRec.cccd}` : ''}
                    {' • '}
                    <span className="text-[#107c41] dark:text-emerald-400 font-sans">
                      Bấm đúp dòng để mở phiếu nhập liệu, hoặc bấm vào bất kỳ ô chuyên khoa nào để tra mã ICD-10 khoa đó.
                    </span>
                  </>
                ) : (
                  <span className="text-slate-400 font-sans">Chọn một dòng trong bảng Excel bên dưới để xem hoặc nhập liệu...</span>
                )}
              </div>
            </div>
          );
        })()}

        {/* Authentic Excel Spreadsheet Grid with Freeze Panes */}
        <div className="overflow-auto max-h-[calc(100vh-330px)] bg-white dark:bg-slate-950">
          {(() => {
            const excelLetters = (n: number) => {
              let s = '';
              let k = n;
              while (k >= 0) {
                s = String.fromCharCode((k % 26) + 65) + s;
                k = Math.floor(k / 26) - 1;
              }
              return s;
            };
            const totalCols = excelCompact ? 11 : 41;
            const cellBorder = 'border border-slate-300 dark:border-slate-700';

            return (
              <table className="border-collapse text-[11px] select-none min-w-max w-full">
                <thead className="sticky top-0 z-20">
                  {/* Row 0: Excel Column Letters (A, B, C, ..., AO) */}
                  <tr className="bg-[#f3f4f6] dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-mono">
                    {Array.from({ length: totalCols }, (_, i) => (
                      <th
                        key={`col-${i}`}
                        className={`${cellBorder} py-0.5 px-1.5 text-center font-semibold ${
                          i === 0 ? 'sticky left-0 z-30 bg-[#e5e7eb] dark:bg-slate-800 w-12' :
                          i === 1 ? 'sticky left-12 z-30 bg-[#e5e7eb] dark:bg-slate-800 w-14' :
                          i === 2 ? 'sticky left-[104px] z-30 bg-[#e5e7eb] dark:bg-slate-800 w-28' :
                          i === 3 ? 'sticky left-[216px] z-30 bg-[#e5e7eb] dark:bg-slate-800 w-44' : ''
                        }`}
                      >
                        {excelLetters(i)}
                      </th>
                    ))}
                  </tr>

                  {/* Row 1: Group Banner Headers (matching Excel Export) */}
                  {!excelCompact && (
                    <tr className="text-[10px] font-bold tracking-wide">
                      <th colSpan={4} className={`${cellBorder} sticky left-0 z-30 bg-[#dce6f1] dark:bg-slate-800 text-[#1e3a5f] dark:text-sky-300 py-1 px-2 text-center`}>
                        ĐỊNH DANH (CỐ ĐỊNH)
                      </th>
                      <th colSpan={10} className={`${cellBorder} bg-[#dce6f1] dark:bg-slate-800/90 text-[#1e3a5f] dark:text-sky-300 py-1 px-2 text-center`}>
                        THÔNG TIN HÀNH CHÍNH
                      </th>
                      <th colSpan={11} className={`${cellBorder} bg-[#e2efda] dark:bg-emerald-950/60 text-[#166534] dark:text-emerald-300 py-1 px-2 text-center`}>
                        CHỈ SỐ THỂ LỰC &amp; THỊ LỰC
                      </th>
                      <th colSpan={15} className={`${cellBorder} bg-[#e0f2fe] dark:bg-teal-950/60 text-[#0f766e] dark:text-teal-300 py-1 px-2 text-center`}>
                        CHẨN ĐOÁN 15 CHUYÊN KHOA (ICD-10 TT06/2026) — CLICK Ô ĐỂ NHẬP MÃ KHOA ĐÓ
                      </th>
                      <th colSpan={1} className={`${cellBorder} bg-[#f1f5f9] dark:bg-slate-800 text-slate-700 dark:text-slate-300 py-1 px-2 text-center`}>
                        THEO DÕI
                      </th>
                    </tr>
                  )}

                  {/* Row 2: Column Names */}
                  <tr className="bg-[#f8fafc] dark:bg-slate-900 text-slate-800 dark:text-slate-200 font-bold text-[11px]">
                    <th className={`${cellBorder} sticky left-0 z-30 bg-[#eef2f6] dark:bg-slate-800 py-1.5 px-2 text-center w-12`}>STT</th>
                    <th className={`${cellBorder} sticky left-12 z-30 bg-[#eef2f6] dark:bg-slate-800 py-1.5 px-1.5 text-center w-14`}>Đã khám</th>
                    <th className={`${cellBorder} sticky left-[104px] z-30 bg-[#eef2f6] dark:bg-slate-800 py-1.5 px-2 text-left w-28`}>Mã số SV</th>
                    <th className={`${cellBorder} sticky left-[216px] z-30 bg-[#eef2f6] dark:bg-slate-800 py-1.5 px-2 text-left w-44 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]`}>Họ và tên</th>
                    <th className={`${cellBorder} py-1.5 px-2 text-left`}>Lớp</th>
                    <th className={`${cellBorder} py-1.5 px-2 text-center`}>Ngày khám</th>
                    {!excelCompact ? (
                      <>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>CCCD / CMND</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center`}>Ngày sinh</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center`}>Giới tính</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Dân tộc</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Số điện thoại</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Chỗ ở hiện tại</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Phường / Xã</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Tỉnh / TP</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>Cao (cm)</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>Nặng (kg)</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center bg-[#f2f9ee] dark:bg-emerald-950/30`}>BMI</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>Nhịp thở</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>Mạch</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>HA TT</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-right bg-[#f2f9ee] dark:bg-emerald-950/30`}>HA TTr</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center bg-[#f2f9ee] dark:bg-emerald-950/30`}>KK (MP)</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center bg-[#f2f9ee] dark:bg-emerald-950/30`}>KK (MT)</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center bg-[#f2f9ee] dark:bg-emerald-950/30`}>CK (MP)</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center bg-[#f2f9ee] dark:bg-emerald-950/30`}>CK (MT)</th>
                        {SPECIALTIES.map((sp) => (
                          <th key={sp.key} className={`${cellBorder} py-1.5 px-2 text-left bg-[#f0f9ff] dark:bg-teal-950/30 whitespace-nowrap`}>
                            {sp.label}
                          </th>
                        ))}
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Cập nhật cuối</th>
                      </>
                    ) : (
                      <>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>CCCD / SĐT</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Thể lực</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Thị lực</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-left`}>Chẩn đoán ICD-10</th>
                        <th className={`${cellBorder} py-1.5 px-2 text-center`}>Thao tác</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={totalCols} className={`${cellBorder} py-12 text-center text-slate-400`}>
                        Đang tải bảng dữ liệu Excel...
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={totalCols} className={`${cellBorder} py-12 text-center text-slate-400`}>
                        Không tìm thấy hồ sơ khám sức khỏe phù hợp
                      </td>
                    </tr>
                  ) : (
                    rows.map((r, idx) => {
                      const bmi = calcBmi(r.heightCm, r.weightKg);
                      const diag = r.diagnoses || {};
                      const diagEntries = Object.entries(diag).filter(([, v]) => Boolean(v));
                      const isSel = selectedRowId === r.id;
                      const rowBg = isSel
                        ? 'bg-[#e6f4ea] dark:bg-emerald-950/50'
                        : idx % 2 === 0
                        ? 'bg-white dark:bg-slate-950'
                        : 'bg-[#fafbfc] dark:bg-slate-900/60';
                      const stickyBg = isSel
                        ? 'bg-[#d9efe0] dark:bg-emerald-950/80'
                        : idx % 2 === 0
                        ? 'bg-white dark:bg-slate-950'
                        : 'bg-[#f8fafc] dark:bg-slate-900';

                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedRowId(r.id)}
                          onDoubleClick={() => openEditor(r)}
                          className={`${rowBg} hover:bg-[#edf7f0] dark:hover:bg-emerald-950/30 cursor-cell transition-colors`}
                        >
                          <td className={`${cellBorder} sticky left-0 z-10 ${stickyBg} py-1 px-2 text-center font-mono text-slate-500 tabular-nums`}>
                            {r.stt ?? (page - 1) * limit + idx + 1}
                          </td>
                          <td className={`${cellBorder} sticky left-12 z-10 ${stickyBg} py-1 px-1.5 text-center font-bold`}>
                            {r.isExamined ? (
                              <span className="text-[#107c41] dark:text-emerald-400">x</span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-700">—</span>
                            )}
                          </td>
                          <td className={`${cellBorder} sticky left-[104px] z-10 ${stickyBg} py-1 px-2 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap`}>
                            {r.studentNo}
                          </td>
                          <td className={`${cellBorder} sticky left-[216px] z-10 ${stickyBg} py-1 px-2 font-semibold text-slate-900 dark:text-white whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]`}>
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate max-w-[145px]" title={r.fullName}>{r.fullName}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditor(r);
                                }}
                                title="Mở phiếu nhập liệu"
                                className="p-0.5 rounded text-slate-400 hover:text-[#107c41] hover:bg-emerald-100/70 shrink-0"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                          <td className={`${cellBorder} py-1 px-2 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap`}>
                            {r.className || ''}
                          </td>
                          <td className={`${cellBorder} py-1 px-2 text-center font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap`}>
                            {r.examDateVN || formatIsoToVN(r.examDate)}
                          </td>

                          {!excelCompact ? (
                            <>
                              <td className={`${cellBorder} py-1 px-2 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.cccd || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap`}>{r.dob || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.gender || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.ethnicity || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.phone || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-slate-600 dark:text-slate-400 max-w-[200px] truncate`} title={r.address || ''}>{r.address || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-slate-600 dark:text-slate-400 whitespace-nowrap`}>{r.ward || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-slate-600 dark:text-slate-400 whitespace-nowrap`}>{r.province || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.heightCm ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.weightKg ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono font-semibold tabular-nums ${bmi ? bmi.color : ''}`}>{bmi ? bmi.value : ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.respiratoryRate ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.pulse ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.bpSystolic ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-right font-mono tabular-nums`}>{r.bpDiastolic ?? ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono`}>{r.visionUncorrectedRight || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono`}>{r.visionUncorrectedLeft || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono`}>{r.visionCorrectedRight || ''}</td>
                              <td className={`${cellBorder} py-1 px-2 text-center font-mono`}>{r.visionCorrectedLeft || ''}</td>
                              {SPECIALTIES.map((sp) => {
                                const codeVal = diag[sp.key] || '';
                                return (
                                  <td
                                    key={sp.key}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openEditor(r, sp.key);
                                    }}
                                    title={`Bấm để nhập mã ICD-10 chuyên khoa ${sp.label} cho ${r.fullName}`}
                                    className={`${cellBorder} py-1 px-2 font-mono whitespace-nowrap hover:bg-teal-100/70 dark:hover:bg-teal-900/50 cursor-pointer ${
                                      codeVal ? 'font-bold text-teal-800 dark:text-teal-300 bg-teal-50/40 dark:bg-teal-950/20' : 'text-slate-300'
                                    }`}
                                  >
                                    {codeVal}
                                  </td>
                                );
                              })}
                              <td className={`${cellBorder} py-1 px-2 text-[10px] text-slate-500 whitespace-nowrap`}>
                                {r.lastEditedBy || ''}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className={`${cellBorder} py-1 px-2 font-mono whitespace-nowrap`}>
                                {[r.cccd, r.phone].filter(Boolean).join(' • ') || ''}
                              </td>
                              <td className={`${cellBorder} py-1 px-2 font-mono whitespace-nowrap`}>
                                {r.heightCm || r.weightKg ? `${r.heightCm ?? '—'}cm / ${r.weightKg ?? '—'}kg${bmi ? ` (${bmi.value})` : ''}` : ''}
                              </td>
                              <td className={`${cellBorder} py-1 px-2 font-mono whitespace-nowrap`}>
                                {r.visionUncorrectedRight || r.visionUncorrectedLeft ? `${r.visionUncorrectedRight || '—'}/${r.visionUncorrectedLeft || '—'}` : ''}
                              </td>
                              <td className={`${cellBorder} py-1 px-2 max-w-[240px] truncate font-mono text-teal-800 dark:text-teal-300`}>
                                {diagEntries.map(([k, v]) => `${DIAGNOSIS_LABELS[k] || k}: ${v}`).join('; ')}
                              </td>
                              <td className={`${cellBorder} py-1 px-2 text-center`}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditor(r);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#107c41] text-white text-[10px] font-semibold"
                                >
                                  <Edit3 className="w-3 h-3" /> Nhập
                                </button>
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            );
          })()}
        </div>

        {/* Excel Bottom Sheet Tab Bar & Pagination */}
        {total > 0 && (
          <div className="px-3 py-2 bg-[#f3f4f6] dark:bg-slate-900 border-t border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span className="px-3 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 border-b-2 border-b-[#107c41] rounded-t text-[11px] font-bold text-[#107c41] dark:text-emerald-400">
                ThongTinHanhChinh
              </span>
              <span>
                Dòng{' '}
                <strong className="text-slate-900 dark:text-white">
                  {((page - 1) * limit + 1).toLocaleString('vi-VN')}–
                  {Math.min(total, page * limit).toLocaleString('vi-VN')}
                </strong>{' '}
                / <strong className="text-slate-900 dark:text-white">{total.toLocaleString('vi-VN')}</strong>
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Hiển thị:</span>
                <select
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium outline-none"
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
      )}

      {/* Detailed Data Entry Modal (with strict specialty ICD-10 lookup & Fullscreen mode) */}
      {editing && form && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] ${
            fullscreenModal ? 'p-0' : 'p-3 sm:p-5'
          }`}
          onClick={() => !saving && (setEditing(null), setForm(null))}
        >
          <div
            className={`bg-white dark:bg-slate-900 w-full flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden ${
              fullscreenModal ? 'h-screen max-w-none rounded-none' : 'max-w-5xl max-h-[92vh] rounded-2xl'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">{editing.fullName}</h2>
                  {editing.stt && (
                    <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      STT #{editing.stt}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5 font-mono">
                  MSSV: <strong>{editing.studentNo}</strong> {form.className ? `• Lớp ${form.className}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 cursor-pointer text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  <input
                    type="checkbox"
                    checked={form.isExamined}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        isExamined: e.target.checked,
                        examDate: e.target.checked && !form.examDate ? todayIso() : form.examDate,
                      })
                    }
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Đã khám sức khỏe (x)
                </label>

                <input
                  type="date"
                  value={form.examDate}
                  onChange={(e) => setForm({ ...form, examDate: e.target.value })}
                  title="Ngày khám sức khỏe"
                  className="w-40 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                />

                <button
                  type="button"
                  onClick={() => setFullscreenModal((v) => !v)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                  title={fullscreenModal ? 'Thu gọn cửa sổ' : 'Phóng to toàn màn hình'}
                >
                  {fullscreenModal ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => !saving && (setEditing(null), setForm(null))}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
              {/* Section 1: Thông tin hành chính */}
              <section className="space-y-2.5">
                <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider">
                  1. Thông tin hành chính
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Lớp</label>
                    <input
                      value={form.className}
                      onChange={(e) => setForm({ ...form, className: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Ngày sinh</label>
                    <input
                      value={form.dob}
                      onChange={(e) => setForm({ ...form, dob: e.target.value })}
                      placeholder="dd/MM/yyyy"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Giới tính</label>
                    <select
                      value={form.gender}
                      onChange={(e) => setForm({ ...form, gender: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="">—</option>
                      <option value="Nam">Nam</option>
                      <option value="Nữ">Nữ</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Dân tộc</label>
                    <select
                      value={form.ethnicity}
                      onChange={(e) => setForm({ ...form, ethnicity: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="">— Chọn dân tộc —</option>
                      {VN_ETHNICITIES.map((eth) => (
                        <option key={eth} value={eth}>{eth}</option>
                      ))}
                      {form.ethnicity && !VN_ETHNICITIES.includes(form.ethnicity) && (
                        <option value={form.ethnicity}>{form.ethnicity}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Số CMND / CCCD</label>
                    <input
                      value={form.cccd}
                      onChange={(e) => setForm({ ...form, cccd: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Số điện thoại</label>
                    <input
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">Chỗ ở hiện tại</label>
                    <input
                      value={form.address}
                      onChange={(e) => setForm({ ...form, address: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">Phường / Xã</label>
                    <input
                      value={form.ward}
                      onChange={(e) => setForm({ ...form, ward: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] text-slate-500 mb-1">Tỉnh / Thành phố</label>
                    <input
                      value={form.province}
                      onChange={(e) => setForm({ ...form, province: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              </section>

              {/* Section 2: Chỉ số thể lực & Thị lực */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider">
                    2. Chỉ số thể lực &amp; Thị lực
                  </h3>
                  {liveBmi && (
                    <span className={`text-xs font-bold ${liveBmi.color}`}>
                      BMI: {liveBmi.value} ({liveBmi.label})
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Chiều cao (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={form.heightCm}
                      onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                      placeholder="VD: 165"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Cân nặng (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={form.weightKg}
                      onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                      placeholder="VD: 55"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Nhịp thở (l/p)</label>
                    <input
                      type="number"
                      value={form.respiratoryRate}
                      onChange={(e) => setForm({ ...form, respiratoryRate: e.target.value })}
                      placeholder="VD: 20"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Mạch (l/p)</label>
                    <input
                      type="number"
                      value={form.pulse}
                      onChange={(e) => setForm({ ...form, pulse: e.target.value })}
                      placeholder="VD: 80"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">HA TT</label>
                      <input
                        type="number"
                        value={form.bpSystolic}
                        onChange={(e) => setForm({ ...form, bpSystolic: e.target.value })}
                        placeholder="120"
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 mb-1">HA TTr</label>
                      <input
                        type="number"
                        value={form.bpDiastolic}
                        onChange={(e) => setForm({ ...form, bpDiastolic: e.target.value })}
                        placeholder="70"
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Thị lực KK (MP)</label>
                    <input
                      value={form.visionUncorrectedRight}
                      onChange={(e) => setForm({ ...form, visionUncorrectedRight: e.target.value })}
                      placeholder="VD: 10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Thị lực KK (MT)</label>
                    <input
                      value={form.visionUncorrectedLeft}
                      onChange={(e) => setForm({ ...form, visionUncorrectedLeft: e.target.value })}
                      placeholder="VD: 10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Thị lực CK (MP)</label>
                    <input
                      value={form.visionCorrectedRight}
                      onChange={(e) => setForm({ ...form, visionCorrectedRight: e.target.value })}
                      placeholder="VD: 10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Thị lực CK (MT)</label>
                    <input
                      value={form.visionCorrectedLeft}
                      onChange={(e) => setForm({ ...form, visionCorrectedLeft: e.target.value })}
                      placeholder="VD: 10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              </section>

              {/* Section 3: Local ICD-10 TT06/2026 Lookup + 15 Specialty Fields */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                    3. Chẩn đoán chuyên khoa (Danh mục ICD-10 Thông tư 06/2026/TT-BYT tích hợp)
                  </h3>
                  <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                    Dữ liệu nội bộ • Tra cứu tức thì
                  </span>
                </div>

                {/* Local ICD-10 Search Bar */}
                <div className="p-4 rounded-xl bg-teal-50/60 dark:bg-teal-950/20 border border-teal-200/80 dark:border-teal-900 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-semibold text-teal-900 dark:text-teal-200">Thêm vào:</span>
                      <select
                        value={activeSpecialty}
                        onChange={(e) => selectSpecialty(e.target.value)}
                        className="px-2.5 py-2 rounded-xl border border-teal-300 dark:border-teal-800 bg-white dark:bg-slate-800 text-xs font-bold text-teal-800 dark:text-teal-200 outline-none"
                      >
                        {SPECIALTIES.map((sp) => (
                          <option key={sp.key} value={sp.key}>
                            {sp.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-teal-600 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={icdQuery}
                        onChange={(e) => setIcdQuery(e.target.value)}
                        placeholder={`Tìm bệnh thuộc chuyên khoa ${DIAGNOSIS_LABELS[activeSpecialty] || activeSpecialty}...`}
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-teal-300 dark:border-teal-800 bg-white dark:bg-slate-800 text-xs outline-none focus:border-teal-600"
                      />
                    </div>
                  </div>

                  {/* Local ICD-10 Results */}
                  <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                    {icdLoading ? (
                      <div className="py-3 text-center text-[11px] text-teal-700">Đang tìm mã ICD-10...</div>
                    ) : icdResults.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-slate-400">
                        Không tìm thấy mã ICD-10 khớp với "{icdQuery}"
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {icdResults.slice(0, 12).map((it) => (
                          <div
                            key={it.code}
                            onClick={() => appendIcdCode(activeSpecialty, it.code)}
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-teal-200/70 dark:border-slate-700 hover:border-teal-600 hover:bg-teal-50/70 dark:hover:bg-teal-950/40 cursor-pointer transition"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-teal-800 dark:text-teal-300 shrink-0">{it.code}</span>
                                <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                                  {it.nameVn}
                                </span>
                              </div>
                              {it.groupName && (
                                <div className="text-[10px] text-slate-400 truncate mt-0.5">{it.groupName}</div>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-semibold shrink-0">
                              <Plus className="w-3 h-3" /> Chọn
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="text-[10px] text-teal-700/80 dark:text-teal-400 flex items-center justify-between">
                    <span>
                      Bấm vào bất kỳ ô chuyên khoa bên dưới để chọn đích, rồi click kết quả ICD-10 để điền nhanh (nhiều mã tự ngăn cách bằng dấu phẩy).
                    </span>
                    {icdSource && <span className="font-mono uppercase opacity-75">ICD-10 TT06/2026</span>}
                  </div>
                </div>

                {/* 15 Specialty Inputs Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {SPECIALTIES.map((sp) => {
                    const isActive = activeSpecialty === sp.key;
                    const val = form.diagnoses[sp.key] || '';
                    return (
                      <div
                        key={sp.key}
                        onClick={() => selectSpecialty(sp.key)}
                        className={`p-2.5 rounded-xl border transition ${
                          isActive
                            ? 'border-teal-500 bg-teal-50/40 dark:bg-teal-950/20 ring-1 ring-teal-500/30'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">{sp.label}</label>
                          {sp.quickCodes && (
                            <div className="flex items-center gap-1">
                              {sp.quickCodes.map((qc) => (
                                <button
                                  key={qc}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    appendIcdCode(sp.key, qc);
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 hover:bg-teal-600 hover:text-white text-[10px] font-mono text-slate-600 dark:text-slate-300 transition"
                                >
                                  +{qc}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <input
                          value={val}
                          onFocus={() => selectSpecialty(sp.key)}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              diagnoses: { ...form.diagnoses, [sp.key]: e.target.value },
                            })
                          }
                          placeholder="Nhập mã ICD (VD: H52.1)..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono outline-none focus:border-teal-600"
                        />
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="text-[11px] text-slate-500">
                Mọi thay đổi đều được ghi nhật ký nhập liệu tự động.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => (setEditing(null), setForm(null))}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveForm(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 text-white text-xs font-semibold transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
                </button>
                {!lookupOnly && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => saveForm(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white text-xs font-semibold transition"
                  >
                    Lưu &amp; SV tiếp theo
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
