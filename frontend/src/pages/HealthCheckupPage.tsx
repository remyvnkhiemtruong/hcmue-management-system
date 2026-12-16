import React, { useEffect, useState, useCallback } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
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
import { formatDateTimeVN, dobToDateInput, dateInputToDob } from '../utils/format';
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

const FIELD_LABELS: Record<string, string> = {
  isExamined: 'Trạng thái khám',
  examDate: 'Ngày khám',
  className: 'Lớp',
  dob: 'Ngày sinh',
  gender: 'Giới tính',
  ethnicity: 'Dân tộc',
  cccd: 'Số CCCD',
  phone: 'Số điện thoại',
  heightCm: 'Chiều cao',
  weightKg: 'Cân nặng',
  respiratoryRate: 'Nhịp thở',
  pulse: 'Mạch',
  bpSystolic: 'Huyết áp tâm thu',
  bpDiastolic: 'Huyết áp tâm trương',
  visionUncorrectedRight: 'Thị lực KK (MP)',
  visionUncorrectedLeft: 'Thị lực KK (MT)',
  visionCorrectedRight: 'Thị lực CK (MP)',
  visionCorrectedLeft: 'Thị lực CK (MT)',
};

function formatFieldLabel(field: string): string {
  if (field.startsWith('diagnoses.')) {
    const k = field.slice('diagnoses.'.length);
    return `Chẩn đoán ${DIAGNOSIS_LABELS[k] || k}`;
  }
  return FIELD_LABELS[field] || field;
}

function calcBmi(heightCm: number | string | null | undefined, weightKg: number | string | null | undefined): { value: string; label: string; color: string } | null {
  const hNum = Number(heightCm);
  const wNum = Number(weightKg);
  if (!Number.isFinite(hNum) || !Number.isFinite(wNum) || hNum <= 50 || wNum <= 10) return null;
  const h = hNum / 100;
  const bmi = wNum / (h * h);
  const val = bmi.toFixed(1);
  if (bmi < 18.5) return { value: val, label: 'Thiếu cân', color: 'text-amber-600 dark:text-amber-400' };
  if (bmi < 25) return { value: val, label: 'Bình thường', color: 'text-emerald-600 dark:text-emerald-400' };
  if (bmi < 30) return { value: val, label: 'Thừa cân', color: 'text-amber-600 dark:text-amber-400' };
  return { value: val, label: 'Béo phì', color: 'text-rose-600 dark:text-rose-400' };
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
  const outletCtx = useOutletContext<{ isDelegatedStudent?: boolean } | null>();
  const isDelegatedStudent = Boolean(outletCtx?.isDelegatedStudent);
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
  const [debouncedClassFilter, setDebouncedClassFilter] = useState('');
  const [examDates, setExamDates] = useState<Array<{ value: string; label?: string; count: number }>>([]);

  // Create Detailed Volunteer Activity Modal (same full fields as ActivitiesPage)
  const [showCreateActModal, setShowCreateActModal] = useState(false);
  const [newActName, setNewActName] = useState('');
  const [newActDays, setNewActDays] = useState('1');
  const [newActShiftCapacity, setNewActShiftCapacity] = useState('30');
  const [newActStartDate, setNewActStartDate] = useState(todayIso());
  const [newActEndDate, setNewActEndDate] = useState(todayIso());
  const [newActDaysOfWeek, setNewActDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [newActSessionsPerDay, setNewActSessionsPerDay] = useState<string[]>(['Sáng', 'Chiều']);
  const [newActLocation, setNewActLocation] = useState('Trường ĐH Sư phạm TP.HCM');
  const [newActOrganizer, setNewActOrganizer] = useState('Phòng Công tác chính trị và Học sinh, sinh viên');
  const [newActStatus, setNewActStatus] = useState('REGISTRATION_OPEN');
  const [newActDescription, setNewActDescription] = useState('');
  const [newActRequireReg, setNewActRequireReg] = useState(true);
  const [creatingAct, setCreatingAct] = useState(false);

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
    const t = setTimeout(() => {
      setDebouncedClassFilter(classFilter.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [classFilter]);

  useEffect(() => {
    api
      .get<{ examDates: Array<{ value: string; label?: string; count: number }> }>('/health-checkups/filters')
      .then((res) => setExamDates(res.examDates || []))
      .catch(() => {});
    if (!isDelegatedStudent) {
      api
        .get<{ data: HealthActivity[] }>('/health-checkups/activities')
        .then((res) => setActivities(res.data || []))
        .catch(() => {});
    }
  }, [isDelegatedStudent]);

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
        ...(debouncedClassFilter ? { className: debouncedClassFilter } : {}),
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
  }, [page, limit, status, debouncedSearch, examDate, debouncedClassFilter]);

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

  const openCreateActivityModal = () => {
    const today = todayIso();
    setNewActName(`Tình nguyện viên khám sức khỏe — Ngày ${formatIsoToVN(today)}`);
    setNewActDays('1');
    setNewActShiftCapacity('30');
    setNewActStartDate(today);
    setNewActEndDate(today);
    setNewActDaysOfWeek([1, 2, 3, 4, 5, 6]);
    setNewActSessionsPerDay(['Sáng', 'Chiều']);
    setNewActLocation('Trường ĐH Sư phạm TP.HCM');
    setNewActOrganizer('Phòng Công tác chính trị và Học sinh, sinh viên');
    setNewActStatus('REGISTRATION_OPEN');
    setNewActDescription('Hỗ trợ công tác tiếp nhận và nhập liệu hồ sơ khám sức khỏe sinh viên.');
    setNewActRequireReg(true);
    setShowCreateActModal(true);
  };

  const toggleNewActDay = (d: number) => {
    setNewActDaysOfWeek((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));
  };

  const toggleNewActSession = (s: string) => {
    setNewActSessionsPerDay((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleCreateVolunteerActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActName.trim() || creatingAct) return;
    setCreatingAct(true);
    const volunteerDays = Number(newActDays || '1');
    const shiftCapacity = Number(newActShiftCapacity || '30');
    try {
      const res = await api.post<{ data: HealthActivity }>('/activities', {
        name: newActName.trim(),
        description: newActDescription.trim() || null,
        location: newActLocation.trim() || null,
        organizer: newActOrganizer.trim() || null,
        activityDate: newActStartDate || todayIso(),
        startDate: newActStartDate || todayIso(),
        endDate: newActEndDate || newActStartDate || todayIso(),
        daysOfWeek: newActDaysOfWeek,
        sessionsPerDay: newActSessionsPerDay,
        shiftCapacity: Number.isFinite(shiftCapacity) && shiftCapacity > 0 ? shiftCapacity : 30,
        volunteerDays: Number.isFinite(volunteerDays) && volunteerDays >= 0 ? volunteerDays : 1,
        mode: 'CHECK_IN_OUT',
        status: newActStatus,
        requireRegistration: newActRequireReg,
        requireApproval: true,
      });
      toast.success(`Đã tạo hoạt động "${res.data.name}" kèm đầy đủ lịch ca và buổi điểm danh`);
      setActivities((prev) => [res.data, ...prev]);
      setSelectedActivityId(res.data.id);
      localStorage.setItem('hcmue_health_activity_id', res.data.id);
      setShowCreateActModal(false);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tạo hoạt động tình nguyện');
    } finally {
      setCreatingAct(false);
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
        activityId: !isDelegatedStudent && !lookupOnly ? (selectedActivityId || null) : null,
        isExamined: form.isExamined,
        examDate: form.examDate.trim() || (form.isExamined ? todayIso() : null),
        className: form.className.trim() || null,
        dob: form.dob.trim() || null,
        gender: form.gender.trim() || null,
        ethnicity: form.ethnicity.trim() || null,
        cccd: form.cccd.trim() || null,
        phone: form.phone.trim() || null,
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
    const toastId = toast.loading(`Đang tạo tệp Excel (${total.toLocaleString('vi-VN')} dòng)...`);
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
      toast.error(err?.message || 'Không thể xuất tệp Excel', { id: toastId });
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

  // Keyboard shortcuts inside editor modal: Escape, Ctrl+S, Ctrl+Enter
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        setEditing(null);
        setForm(null);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!saving) saveForm(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (!saving) saveForm(!lookupOnly);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, form, saving, lookupOnly]);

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
  const hasActiveFilters = status !== 'ALL' || Boolean(search) || Boolean(classFilter) || Boolean(examDate);

  return (
    <div className="space-y-4">
      {/* Flat Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          Khám sức khỏe sinh viên
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {!isDelegatedStudent && !lookupOnly && (
            <>
              <select
                value={selectedActivityId}
                onChange={(e) => {
                  setSelectedActivityId(e.target.value);
                  localStorage.setItem('hcmue_health_activity_id', e.target.value);
                }}
                title="Gắn hoạt động tình nguyện cho phiên nhập liệu"
                className="max-w-[230px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
              >
                <option value="">— Không gắn hoạt động —</option>
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={openCreateActivityModal}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
                title="Tạo hoạt động tình nguyện kèm lịch ca và buổi điểm danh"
              >
                <Plus className="w-3.5 h-3.5" /> Tạo hoạt động
              </button>
              {selectedActivityId && (
                <Link
                  to={`/admin/activities/${selectedActivityId}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#1e3a5f] dark:text-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium transition"
                >
                  Quản lý ca &amp; điểm danh <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </>
          )}
          <button
            onClick={pageTab === 'LOGS' ? loadLogs : loadData}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || logLoading ? 'animate-spin' : ''}`} />
            Làm mới
          </button>
          {!lookupOnly && (
            <button
              onClick={handleExport}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-60 text-white text-xs font-medium transition"
            >
              <FileSpreadsheet className={`w-3.5 h-3.5 ${exporting ? 'animate-pulse' : ''}`} />
              {exporting ? 'Đang xuất...' : `Xuất Excel (${total.toLocaleString('vi-VN')})`}
            </button>
          )}
        </div>
      </div>

      {/* Underline Page Tabs */}
      <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setPageTab('RECORDS')}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            pageTab === 'RECORDS'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Danh sách hồ sơ
        </button>
        <button
          type="button"
          onClick={() => setPageTab('LOGS')}
          className={`inline-flex items-center gap-1.5 pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            pageTab === 'LOGS'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <History className="w-3.5 h-3.5" /> Nhật ký nhập liệu
        </button>
      </div>

      {/* Logs & Volunteer Productivity Tab */}
      {pageTab === 'LOGS' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3">
            {!isDelegatedStudent && !lookupOnly && (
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
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                Nhập mới: {logStats.createdCount}
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                Bổ sung: {logStats.supplementedCount}
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
                Chỉnh sửa: {logStats.updatedCount}
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                Tổng hồ sơ: {logStats.distinctRecords}
              </span>
            </div>
          </div>

          {/* Per-student Volunteer Contribution Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Thống kê theo người nhập liệu ({logByActor.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 px-3">Tài khoản / MSSV</th>
                    <th className="py-2 px-3">Họ và tên</th>
                    <th className="py-2 px-3">Nhập mới</th>
                    <th className="py-2 px-3">Bổ sung</th>
                    <th className="py-2 px-3">Chỉnh sửa</th>
                    <th className="py-2 px-3">Tổng lượt / Hồ sơ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logLoading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Đang tải thống kê nhập liệu...
                      </td>
                    </tr>
                  ) : logByActor.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Chưa có dữ liệu nhật ký nhập liệu
                      </td>
                    </tr>
                  ) : (
                    logByActor.map((a) => (
                      <tr key={a.actorUsername}>
                        <td className="py-2 px-3 font-mono font-semibold text-slate-800 dark:text-slate-200">{a.actorUsername}</td>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">{a.actorFullName}</td>
                        <td className="py-2 px-3 text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">{a.createdCount}</td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-300 font-semibold tabular-nums">{a.supplementedCount}</td>
                        <td className="py-2 px-3 text-amber-700 dark:text-amber-400 font-semibold tabular-nums">{a.updatedCount}</td>
                        <td className="py-2 px-3 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">
                          {a.total} lượt ({a.distinctRecords} hồ sơ)
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Detailed Log Entries */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Lịch sử chỉnh sửa hồ sơ ({logs.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 px-3">Thời gian</th>
                    <th className="py-2 px-3">Người nhập liệu</th>
                    <th className="py-2 px-3">Hồ sơ sinh viên</th>
                    <th className="py-2 px-3">Thao tác</th>
                    <th className="py-2 px-3">Hoạt động tình nguyện</th>
                    <th className="py-2 px-3">Trường đã cập nhật</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logLoading ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Đang tải lịch sử chỉnh sửa...
                      </td>
                    </tr>
                  ) : logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        Chưa có lịch sử chỉnh sửa hồ sơ
                      </td>
                    </tr>
                  ) : (
                    logs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(l.createdAt)}</td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900 dark:text-white">{l.actorFullName}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{l.actorUsername}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-slate-900 dark:text-white">{l.studentFullName}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{l.studentNo}</div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                              l.actionType === 'CREATED'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                : l.actionType === 'SUPPLEMENTED'
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {l.actionType === 'CREATED' ? 'Nhập mới' : l.actionType === 'SUPPLEMENTED' ? 'Bổ sung' : 'Chỉnh sửa'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{l.activityName || '—'}</td>
                        <td className="py-2 px-3 text-[11px] text-slate-600 dark:text-slate-300">
                          {(l.changedFields || []).map(formatFieldLabel).join(', ') || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : lookupOnly ? (
      /* Assigned Volunteer Student Exact MSSV / CCCD Lookup Card */
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="max-w-xl mx-auto text-center space-y-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Tra cứu hồ sơ khám sức khỏe
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Nhập chính xác <strong>MSSV</strong> hoặc <strong>số CCCD</strong> trên phiếu khám để mở hồ sơ.
          </p>
          <form onSubmit={handleExactStudentLookup} className="flex gap-2 pt-2">
            <input
              type="text"
              value={exactQuery}
              onChange={(e) => setExactQuery(e.target.value)}
              placeholder="Nhập chính xác MSSV hoặc số CCCD 12 số..."
              autoFocus
              className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm outline-none focus:border-[#1e3a5f]"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-sm font-medium transition"
            >
              Tìm hồ sơ
            </button>
          </form>
        </div>

        {rows.length > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-800 pt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <div
                key={r.id}
                onClick={() => openEditor(r)}
                className="flex items-center justify-between py-3 px-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
              >
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{r.fullName}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    MSSV: {r.studentNo} • Số CCCD: {r.cccd || '—'} • Lớp: {r.className || '—'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openEditor(r);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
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
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        {/* Filter Toolbar */}
        <div className="px-3 py-2.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['ALL', `Tất cả (${stats.totalAll.toLocaleString('vi-VN')})`],
                ['EXAMINED', `Đã khám (${stats.examinedCount.toLocaleString('vi-VN')} • ${pctExamined}%)`],
                ['NOT_EXAMINED', `Chưa khám (${stats.notExaminedCount.toLocaleString('vi-VN')} • ${pctNotExamined}%)`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => {
                  setStatus(k);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                  status === k
                    ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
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
                className="w-52 pl-8 pr-7 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Xóa từ khóa"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                placeholder="Lọc lớp..."
                className="w-28 pl-2.5 pr-6 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
              />
              {classFilter && (
                <button
                  type="button"
                  onClick={() => setClassFilter('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Xóa lọc lớp"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <select
              value={examDate}
              onChange={(e) => {
                setExamDate(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-[#1e3a5f]"
            >
              <option value="">Tất cả ngày khám</option>
              {examDates.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label || formatIsoToVN(d.value)} ({d.count})
                </option>
              ))}
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setStatus('ALL');
                  setSearch('');
                  setClassFilter('');
                  setExamDate('');
                  setPage(1);
                }}
                className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Xóa bộ lọc
              </button>
            )}
            <button
              type="button"
              onClick={() => setExcelCompact((v) => !v)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200"
              title="Chuyển đổi giữa chế độ bảng đầy đủ và rút gọn"
            >
              {excelCompact ? 'Hiện đầy đủ cột' : 'Thu gọn cột'}
            </button>
          </div>
        </div>

        {/* Clean Excel-style Spreadsheet Grid with Fixed Freeze Panes */}
        <div className="overflow-auto max-h-[calc(100vh-215px)] bg-white dark:bg-slate-950">
          {(() => {
            const totalCols = excelCompact ? 11 : 38;
            const cellB = 'border-r border-b border-slate-200 dark:border-slate-700/80';
            const col0 = 'sticky left-0 w-[48px] min-w-[48px] max-w-[48px]';
            const col1 = 'sticky left-[48px] w-[64px] min-w-[64px] max-w-[64px]';
            const col2 = 'sticky left-[112px] w-[116px] min-w-[116px] max-w-[116px]';
            const col3 = 'sticky left-[228px] w-[180px] min-w-[180px] max-w-[180px] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.12)]';

            return (
              <table className="border-separate border-spacing-0 text-xs select-none min-w-max w-full">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold text-[11px]">
                    <th className={`${cellB} ${col0} z-30 bg-slate-100 dark:bg-slate-800 py-2 px-1 text-center`}>STT</th>
                    <th className={`${cellB} ${col1} z-30 bg-slate-100 dark:bg-slate-800 py-2 px-1 text-center`}>Đã khám</th>
                    <th className={`${cellB} ${col2} z-30 bg-slate-100 dark:bg-slate-800 py-2 px-2 text-left`}>MSSV</th>
                    <th className={`${cellB} ${col3} z-30 bg-slate-100 dark:bg-slate-800 py-2 px-2 text-left`}>Họ và tên</th>
                    <th className={`${cellB} py-2 px-2.5 text-left`}>Lớp</th>
                    <th className={`${cellB} py-2 px-2.5 text-center`}>Ngày khám</th>
                    {!excelCompact ? (
                      <>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Số CCCD</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>Ngày sinh</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>Giới tính</th>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Dân tộc</th>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Số điện thoại</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>Cao (cm)</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>Nặng (kg)</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>BMI</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>Nhịp thở</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>Mạch</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>HA TT</th>
                        <th className={`${cellB} py-2 px-2.5 text-right`}>HA TTr</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>KK (MP)</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>KK (MT)</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>CK (MP)</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>CK (MT)</th>
                        {SPECIALTIES.map((sp) => (
                          <th key={sp.key} className={`${cellB} py-2 px-2.5 text-left whitespace-nowrap`}>
                            {sp.label}
                          </th>
                        ))}
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Cập nhật cuối</th>
                      </>
                    ) : (
                      <>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Số CCCD / SĐT</th>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Thể lực</th>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Thị lực</th>
                        <th className={`${cellB} py-2 px-2.5 text-left`}>Chẩn đoán ICD-10</th>
                        <th className={`${cellB} py-2 px-2.5 text-center`}>Thao tác</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={totalCols} className={`${cellB} py-12 text-center text-slate-400`}>
                        Đang tải danh sách hồ sơ...
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={totalCols} className={`${cellB} py-12 text-center text-slate-400`}>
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
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/35'
                        : idx % 2 === 0
                        ? 'bg-white dark:bg-slate-950'
                        : 'bg-slate-50/50 dark:bg-slate-900/40';
                      const stickyBg = isSel
                        ? 'bg-emerald-50 dark:bg-emerald-950/70'
                        : idx % 2 === 0
                        ? 'bg-white dark:bg-slate-950'
                        : 'bg-slate-50 dark:bg-slate-900';

                      return (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedRowId(r.id)}
                          onDoubleClick={() => openEditor(r)}
                          className={`${rowBg} hover:bg-slate-100/70 dark:hover:bg-slate-800/50 cursor-pointer transition-colors`}
                        >
                          <td className={`${cellB} ${col0} z-10 ${stickyBg} py-1.5 px-1 text-center font-mono text-[11px] text-slate-500 tabular-nums truncate`}>
                            {r.stt ?? (page - 1) * limit + idx + 1}
                          </td>
                          <td className={`${cellB} ${col1} z-10 ${stickyBg} py-1.5 px-1 text-center font-bold`}>
                            {r.isExamined ? (
                              <span className="text-emerald-600 dark:text-emerald-400">x</span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-700">—</span>
                            )}
                          </td>
                          <td className={`${cellB} ${col2} z-10 ${stickyBg} py-1.5 px-2 font-mono text-[11px] font-semibold text-slate-900 dark:text-white truncate`} title={r.studentNo}>
                            {r.studentNo}
                          </td>
                          <td className={`${cellB} ${col3} z-10 ${stickyBg} py-1.5 px-2 font-medium text-slate-900 dark:text-white`}>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate" title={r.fullName}>{r.fullName}</span>
                              {!excelCompact && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditor(r);
                                  }}
                                  title="Mở phiếu nhập liệu"
                                  aria-label={`Nhập liệu cho ${r.fullName}`}
                                  className="p-0.5 rounded text-slate-400 hover:text-[#1e3a5f] dark:hover:text-sky-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap`}>
                            {r.className || ''}
                          </td>
                          <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap`}>
                            {r.examDateVN || formatIsoToVN(r.examDate)}
                          </td>

                          {!excelCompact ? (
                            <>
                              <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.cccd || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap`}>{r.dob || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.gender || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.ethnicity || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap`}>{r.phone || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.heightCm ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.weightKg ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px] font-semibold tabular-nums ${bmi ? bmi.color : ''}`}>{bmi ? bmi.value : ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.respiratoryRate ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.pulse ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.bpSystolic ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-right font-mono text-[11px] tabular-nums`}>{r.bpDiastolic ?? ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px]`}>{r.visionUncorrectedRight || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px]`}>{r.visionUncorrectedLeft || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px]`}>{r.visionCorrectedRight || ''}</td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center font-mono text-[11px]`}>{r.visionCorrectedLeft || ''}</td>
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
                                    className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] whitespace-nowrap hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer ${
                                      codeVal ? 'font-semibold text-[#1e3a5f] dark:text-sky-300' : 'text-slate-300'
                                    }`}
                                  >
                                    {codeVal}
                                  </td>
                                );
                              })}
                              <td className={`${cellB} py-1.5 px-2.5 text-[11px] text-slate-500 whitespace-nowrap`}>
                                {r.lastEditedBy || ''}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] whitespace-nowrap`}>
                                {[r.cccd, r.phone].filter(Boolean).join(' • ') || ''}
                              </td>
                              <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] whitespace-nowrap`}>
                                {r.heightCm || r.weightKg ? `${r.heightCm ?? '—'}cm / ${r.weightKg ?? '—'}kg${bmi ? ` (${bmi.value})` : ''}` : ''}
                              </td>
                              <td className={`${cellB} py-1.5 px-2.5 font-mono text-[11px] whitespace-nowrap`}>
                                {r.visionUncorrectedRight || r.visionUncorrectedLeft ? `${r.visionUncorrectedRight || '—'}/${r.visionUncorrectedLeft || '—'}` : ''}
                              </td>
                              <td className={`${cellB} py-1.5 px-2.5 max-w-[240px] truncate font-mono text-[11px] text-[#1e3a5f] dark:text-sky-300`}>
                                {diagEntries.map(([k, v]) => `${DIAGNOSIS_LABELS[k] || k}: ${v}`).join('; ')}
                              </td>
                              <td className={`${cellB} py-1.5 px-2.5 text-center`}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditor(r);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-[11px] font-medium"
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

        {/* Pagination Footer */}
        {total > 0 && (
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Hiển thị{' '}
                <strong className="text-slate-900 dark:text-white tabular-nums">
                  {((page - 1) * limit + 1).toLocaleString('vi-VN')}–
                  {Math.min(total, page * limit).toLocaleString('vi-VN')}
                </strong>{' '}
                / <strong className="text-slate-900 dark:text-white tabular-nums">{total.toLocaleString('vi-VN')}</strong> hồ sơ
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span>Mỗi trang:</span>
                <select
                  value={limit}
                  onChange={(e) => {
                    setLimit(Number(e.target.value));
                    setPage(1);
                  }}
                  className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium outline-none"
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
                  Đã khám sức khỏe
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
                      type="date"
                      value={dobToDateInput(form.dob)}
                      onChange={(e) => setForm({ ...form, dob: dateInputToDob(e.target.value) })}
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
                    <label className="block text-[11px] text-slate-500 mb-1">Số CCCD</label>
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
                    <BookOpen className="w-3.5 h-3.5 text-[#1e3a5f] dark:text-sky-400" />
                    3. Chẩn đoán chuyên khoa (ICD-10)
                  </h3>
                </div>

                {/* Local ICD-10 Search Bar */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Thêm vào:</span>
                      <select
                        value={activeSpecialty}
                        onChange={(e) => selectSpecialty(e.target.value)}
                        className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-[#1e3a5f] dark:text-sky-300 outline-none"
                      >
                        {SPECIALTIES.map((sp) => (
                          <option key={sp.key} value={sp.key}>
                            {sp.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={icdQuery}
                        onChange={(e) => setIcdQuery(e.target.value)}
                        placeholder={`Tìm bệnh thuộc chuyên khoa ${DIAGNOSIS_LABELS[activeSpecialty] || activeSpecialty}...`}
                        className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                      />
                    </div>
                  </div>

                  {/* Local ICD-10 Results */}
                  <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                    {icdLoading ? (
                      <div className="py-3 text-center text-[11px] text-slate-500">Đang tìm mã ICD-10...</div>
                    ) : icdResults.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-slate-400">
                        Không tìm thấy mã ICD-10 khớp với "{icdQuery}"
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {icdResults.slice(0, 12).map((it) => (
                          <button
                            key={it.code}
                            type="button"
                            onClick={() => appendIcdCode(activeSpecialty, it.code)}
                            className="w-full text-left flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#1e3a5f] dark:hover:border-sky-400 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-[#1e3a5f] dark:text-sky-400 shrink-0">{it.code}</span>
                                <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                                  {it.nameVn}
                                </span>
                              </div>
                              {it.groupName && (
                                <div className="text-[10px] text-slate-400 truncate mt-0.5">{it.groupName}</div>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#1e3a5f] text-white text-[10px] font-semibold shrink-0">
                              <Plus className="w-3 h-3" /> Chọn
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    Chọn chuyên khoa bên dưới rồi bấm vào mã bệnh để điền nhanh.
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
              <div className="text-[11px] text-slate-400">
                Phím tắt: Ctrl+S (Lưu) • Ctrl+Enter (Lưu &amp; tiếp) • Esc (Đóng)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => (setEditing(null), setForm(null))}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveForm(false)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition disabled:opacity-50 ${
                    lookupOnly
                      ? 'bg-[#1e3a5f] hover:bg-[#162d4a] text-white'
                      : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Đang lưu...' : 'Lưu hồ sơ'}
                </button>
                {!lookupOnly && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => saveForm(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] disabled:opacity-50 text-white text-xs font-semibold transition"
                  >
                    Lưu &amp; hồ sơ tiếp
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Detailed Volunteer Activity Modal */}
      {showCreateActModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => !creatingAct && setShowCreateActModal(false)}
        >
          <form
            onSubmit={handleCreateVolunteerActivity}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Tạo hoạt động tình nguyện khám sức khỏe
              </h2>
              <button
                type="button"
                onClick={() => !creatingAct && setShowCreateActModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Tên hoạt động tình nguyện *</label>
                <input
                  required
                  value={newActName}
                  onChange={(e) => setNewActName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Số ngày tình nguyện / buổi</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={newActDays}
                  onChange={(e) => setNewActDays(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Chỉ tiêu / ca</label>
                <input
                  type="number"
                  min="1"
                  value={newActShiftCapacity}
                  onChange={(e) => setNewActShiftCapacity(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Ngày bắt đầu *</label>
                <input
                  type="date"
                  required
                  value={newActStartDate}
                  onChange={(e) => {
                    setNewActStartDate(e.target.value);
                    if (!newActEndDate || newActEndDate < e.target.value) setNewActEndDate(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Ngày kết thúc *</label>
                <input
                  type="date"
                  required
                  min={newActStartDate}
                  value={newActEndDate}
                  onChange={(e) => setNewActEndDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Các thứ trong tuần</label>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {[
                    { d: 1, label: 'T2' },
                    { d: 2, label: 'T3' },
                    { d: 3, label: 'T4' },
                    { d: 4, label: 'T5' },
                    { d: 5, label: 'T6' },
                    { d: 6, label: 'T7' },
                    { d: 0, label: 'CN' },
                  ].map((item) => (
                    <button
                      key={item.d}
                      type="button"
                      onClick={() => toggleNewActDay(item.d)}
                      className={`px-2.5 py-1.5 rounded-lg border font-medium transition ${
                        newActDaysOfWeek.includes(item.d)
                          ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Các buổi trong ngày (tự tạo lịch ca &amp; buổi điểm danh Đầu/Cuối ca)
                </label>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {['Sáng', 'Chiều', 'Tối'].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleNewActSession(s)}
                      className={`px-3 py-1.5 rounded-lg border font-medium transition ${
                        newActSessionsPerDay.includes(s)
                          ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      Ca {s}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Trạng thái</label>
                <select
                  value={newActStatus}
                  onChange={(e) => setNewActStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                >
                  <option value="REGISTRATION_OPEN">Đang mở đăng ký</option>
                  <option value="IN_PROGRESS">Đang diễn ra</option>
                  <option value="DRAFT">Nháp</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Địa điểm</label>
                <input
                  value={newActLocation}
                  onChange={(e) => setNewActLocation(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Đơn vị tổ chức</label>
                <input
                  value={newActOrganizer}
                  onChange={(e) => setNewActOrganizer(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <div className="sm:col-span-2 flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newActRequireReg}
                    onChange={(e) => setNewActRequireReg(e.target.checked)}
                  />
                  Yêu cầu sinh viên đăng ký trước
                </label>
              </div>

              <div className="sm:col-span-4">
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Mô tả chi tiết / Yêu cầu</label>
                <textarea
                  rows={2}
                  value={newActDescription}
                  onChange={(e) => setNewActDescription(e.target.value)}
                  placeholder="Nhập nội dung công việc, trang phục, lưu ý cho tình nguyện viên..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 outline-none focus:border-[#1e3a5f]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={creatingAct}
                onClick={() => setShowCreateActModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creatingAct}
                className="px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50"
              >
                {creatingAct ? 'Đang tạo...' : 'Tạo hoạt động'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
