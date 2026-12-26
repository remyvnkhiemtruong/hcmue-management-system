import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  Upload,
  Search,
  Check,
  X,
  ScanLine,
  Trash2,
  Armchair,
  UserPlus,
  Pencil,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Users,
  Building2,
  History,
  CheckSquare,
  Radio,
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateTimeVN, formatDateVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

const STATUS_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  OPEN: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  CLOSED: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  ARCHIVED: 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400',
};

const isStaffRecord = (p: any) => p?.student?.personType === 'CAN_BO' || p?.student?.personType === 'GIANG_VIEN_CBNV';

export default function ConferenceDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [conference, setConference] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'PARTICIPANTS' | 'IMPORT' | 'EVENTS'>('PARTICIPANTS');

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CHECKED_IN' | 'NOT_CHECKED_IN'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [deptFilter, setDeptFilter] = useState('');

  // Row selection for bulk actions
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Inline seat edit state
  const [editingSeatId, setEditingSeatId] = useState<string | null>(null);
  const [editingSeatVal, setEditingSeatVal] = useState('');

  // Import state
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{ dryRun: boolean; summary: any } | null>(null);

  // Actions state
  const [deleting, setDeleting] = useState(false);
  const [busyParticipantId, setBusyParticipantId] = useState<string | null>(null);

  // Edit conference modal
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ code: '', name: '', eventDate: '', location: '', description: '', status: 'DRAFT' });
  const [savingEdit, setSavingEdit] = useState(false);

  // Add participants modal (supports BOTH Staff & Students!)
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'PICK' | 'DEPT' | 'MANUAL'>('PICK');
  const [candType, setCandType] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [candSearch, setCandSearch] = useState('');
  const [candidates, setCandidates] = useState<any[]>([]);
  const [loadingCands, setLoadingCands] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deptOptions, setDeptOptions] = useState<string[]>([]);
  const [cohortOptions, setCohortOptions] = useState<string[]>([]);
  const [bulkGroupType, setBulkGroupType] = useState<'CAN_BO' | 'SINH_VIEN'>('CAN_BO');
  const [selectedDept, setSelectedDept] = useState('');
  const [selectedCohort, setSelectedCohort] = useState('');
  const [manualForm, setManualForm] = useState({
    code: '',
    fullName: '',
    department: '',
    position: '',
    cohort: '',
    seatCode: '',
    email: '',
    phone: '',
    personType: 'CAN_BO' as 'CAN_BO' | 'SINH_VIEN',
    autoCheckIn: false,
  });
  const [addingParticipants, setAddingParticipants] = useState(false);

  const loadAll = async (silent = false) => {
    if (!id) return;
    if (!silent) setLoading(true);
    try {
      const [c, p, ev] = await Promise.all([
        api.get(`/conferences/${id}`),
        api.get(`/conferences/${id}/participants`),
        api.get(`/conferences/${id}/events?limit=150`),
      ]);
      setConference(c.data);
      setParticipants(p.data || []);
      setEvents(ev.data || []);
    } catch (e: any) {
      if (!silent) toast.error(e.message || 'Không thể tải thông tin Hội nghị');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    const socket = getSocket();
    const refresh = (payload: any) => {
      if (!payload?.conferenceId || payload.conferenceId === id) loadAll(true);
    };
    const onDeleted = (payload: any) => {
      if (payload?.conferenceId === id) {
        toast.warning('Hội nghị này đã bị xóa');
        navigate('/admin/conferences');
      }
    };
    const evs = [
      'conference:updated',
      'conference:opened',
      'conference:closed',
      'conference:participants_updated',
      'conference:participant_checked_in',
      'conference:participant_checkin_cancelled',
      'conference:seats_updated',
    ];
    evs.forEach((ev) => socket.on(ev, refresh));
    socket.on('conference:deleted', onDeleted);
    return () => {
      evs.forEach((ev) => socket.off(ev, refresh));
      socket.off('conference:deleted', onDeleted);
    };
  }, [id, navigate]);

  useEffect(() => {
    if (!addOpen || addMode !== 'PICK') return;
    let active = true;
    setLoadingCands(true);
    const qs = new URLSearchParams({
      personType: candType,
      limit: '60',
      ...(candSearch.trim() ? { search: candSearch.trim() } : {}),
    });
    api
      .get(`/conferences/${id}/candidates?${qs}`)
      .then((res) => {
        if (active) setCandidates(res.data || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingCands(false);
      });
    return () => {
      active = false;
    };
  }, [addOpen, addMode, candType, candSearch, id]);

  useEffect(() => {
    if (!addOpen || addMode !== 'DEPT') return;
    api
      .get(`/students/filters?personType=${bulkGroupType}`)
      .then((res) => {
        setDeptOptions(res.departments || []);
        setCohortOptions(res.cohorts || []);
      })
      .catch(() => {});
  }, [addOpen, addMode, bulkGroupType]);

  const departmentsInConf = useMemo(() => {
    const s = new Set<string>();
    for (const p of participants) {
      const d = p.departmentSnapshot || p.student?.department;
      if (d) s.add(d);
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [participants]);

  const filteredParticipants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      if (statusFilter === 'CHECKED_IN' && !p.checkedInAt) return false;
      if (statusFilter === 'NOT_CHECKED_IN' && p.checkedInAt) return false;
      const staff = isStaffRecord(p);
      if (typeFilter === 'CAN_BO' && !staff) return false;
      if (typeFilter === 'SINH_VIEN' && staff) return false;
      const dept = p.departmentSnapshot || p.student?.department || '';
      if (deptFilter && dept !== deptFilter) return false;
      if (!q) return true;
      const code = (p.employeeCodeSnapshot || p.student?.studentNo || '').toLowerCase();
      const name = (p.fullNameSnapshot || p.student?.fullName || '').toLowerCase();
      const pos = (p.positionSnapshot || p.student?.position || p.student?.cohort || '').toLowerCase();
      const seat = (p.seatCode || '').toLowerCase();
      return code.includes(q) || name.includes(q) || dept.toLowerCase().includes(q) || pos.includes(q) || seat.includes(q);
    });
  }, [participants, search, statusFilter, typeFilter, deptFilter]);

  const stats = useMemo(() => {
    let checked = 0;
    let seats = 0;
    let staffTotal = 0;
    let staffChecked = 0;
    let svTotal = 0;
    let svChecked = 0;
    for (const p of participants) {
      const c = Boolean(p.checkedInAt);
      if (c) checked++;
      if (p.seatCode && p.seatCode.trim()) seats++;
      if (isStaffRecord(p)) {
        staffTotal++;
        if (c) staffChecked++;
      } else {
        svTotal++;
        if (c) svChecked++;
      }
    }
    return {
      total: participants.length,
      checked,
      seats,
      staffTotal,
      staffChecked,
      svTotal,
      svChecked,
      pct: participants.length ? Math.round((checked / participants.length) * 100) : 0,
    };
  }, [participants]);

  const setStatus = async (status: string) => {
    try {
      await api.patch(`/conferences/${id}/status`, { status });
      toast.success(`Đã chuyển trạng thái sang "${vnLabel(status)}"`);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể đổi trạng thái');
    }
  };

  const openEdit = () => {
    if (!conference) return;
    setEditForm({
      code: conference.code || '',
      name: conference.name || '',
      eventDate: conference.eventDate ? new Date(conference.eventDate).toISOString().slice(0, 10) : '',
      location: conference.location || '',
      description: conference.description || '',
      status: conference.status || 'DRAFT',
    });
    setEditOpen(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEdit) return;
    setSavingEdit(true);
    try {
      await api.patch(`/conferences/${id}`, editForm);
      toast.success('Đã cập nhật thông tin Hội nghị');
      setEditOpen(false);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể cập nhật Hội nghị');
    } finally {
      setSavingEdit(false);
    }
  };

  const removeConference = async () => {
    if (!conference || deleting) return;
    const ok = window.confirm(
      `Xác nhận xóa vĩnh viễn Hội nghị "${conference.name}" (${conference.code})?\n` +
        `• Toàn bộ ${participants.length} đại biểu và lịch sử điểm danh của Hội nghị này sẽ bị xóa.\n` +
        `• Hồ sơ cán bộ/sinh viên và thẻ RFID trong hệ thống vẫn được giữ nguyên.`
    );
    if (!ok) return;
    setDeleting(true);
    try {
      await api.delete(`/conferences/${id}`);
      toast.success(`Đã xóa Hội nghị "${conference.name}"`);
      navigate('/admin/conferences');
    } catch (e: any) {
      toast.error(e.message || 'Không thể xóa Hội nghị');
      setDeleting(false);
    }
  };

  const runImport = async (isDryRun: boolean) => {
    const file = selectedFile || fileRef.current?.files?.[0];
    if (!file) {
      toast.error('Vui lòng chọn file Excel (.xlsx)');
      return;
    }
    setImporting(true);
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('dryRun', String(isDryRun));
      const result = await api.post(`/conferences/${id}/import`, data);
      setImportReport({ dryRun: isDryRun, summary: result.summary });
      if (isDryRun) {
        toast.info(
          `Phân tích xong: ${result.summary.totalRows} dòng (${result.summary.matchedStaff} CB, ${result.summary.matchedStudents} SV)`
        );
      } else {
        toast.success(`Import thành công: thêm ${result.summary.newParticipants} đại biểu mới vào Hội nghị`);
        await loadAll(true);
      }
    } catch (e: any) {
      toast.error(e.message || 'Lỗi khi đọc file Excel');
    } finally {
      setImporting(false);
    }
  };

  const toggleCheckIn = async (p: any) => {
    if (busyParticipantId) return;
    setBusyParticipantId(p.id);
    try {
      if (p.checkedInAt) {
        await api.delete(`/conferences/${id}/participants/${p.id}/check-in`);
        toast.info(`Đã hủy điểm danh ${p.fullNameSnapshot || p.student?.fullName}`);
      } else {
        const res = await api.post(`/conferences/${id}/participants/${p.id}/check-in`);
        if (res.status === 'DUPLICATE') toast.info('Đại biểu này đã điểm danh trước đó');
        else toast.success(`Đã điểm danh ${p.fullNameSnapshot || p.student?.fullName}`);
      }
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể cập nhật điểm danh');
    } finally {
      setBusyParticipantId(null);
    }
  };

  const saveInlineSeat = async (participantId: string) => {
    const clean = editingSeatVal.trim().toUpperCase();
    setEditingSeatId(null);
    try {
      await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode: clean || null });
      setParticipants((prev) => prev.map((x) => (x.id === participantId ? { ...x, seatCode: clean || null } : x)));
      toast.success(clean ? `Đã gán ghế ${clean}` : 'Đã bỏ gán ghế');
    } catch (e: any) {
      toast.error(e.message || 'Không thể cập nhật ghế');
    }
  };

  const removeParticipant = async (p: any) => {
    if (busyParticipantId) return;
    const name = p.fullNameSnapshot || p.student?.fullName || '';
    if (!window.confirm(`Xóa đại biểu "${name}" khỏi danh sách Hội nghị này?`)) return;
    setBusyParticipantId(p.id);
    try {
      await api.delete(`/conferences/${id}/participants/${p.id}`);
      toast.success(`Đã xóa ${name} khỏi Hội nghị`);
      setParticipants((prev) => prev.filter((x) => x.id !== p.id));
      setSelectedRowIds((prev) => prev.filter((x) => x !== p.id));
    } catch (e: any) {
      toast.error(e.message || 'Không thể xóa đại biểu');
    } finally {
      setBusyParticipantId(null);
    }
  };

  const handleBulkCheckIn = async () => {
    if (!selectedRowIds.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await api.post(`/conferences/${id}/participants/bulk-check-in`, { participantIds: selectedRowIds });
      toast.success(res.message || 'Đã điểm danh hàng loạt');
      setSelectedRowIds([]);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể điểm danh hàng loạt');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkRemove = async () => {
    if (!selectedRowIds.length || bulkBusy) return;
    if (!window.confirm(`Xác nhận xóa ${selectedRowIds.length} đại biểu đã chọn khỏi Hội nghị?`)) return;
    setBulkBusy(true);
    try {
      const res = await api.post(`/conferences/${id}/participants/bulk-remove`, { participantIds: selectedRowIds });
      toast.success(res.message || 'Đã xóa đại biểu');
      setSelectedRowIds([]);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể xóa hàng loạt');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleAddParticipants = async (overridePayload?: any) => {
    if (addingParticipants) return;
    setAddingParticipants(true);
    try {
      let body: any = overridePayload;
      if (!body) {
        if (addMode === 'PICK') {
          if (selectedIds.length === 0) {
            toast.error('Hãy chọn ít nhất 1 người để thêm');
            setAddingParticipants(false);
            return;
          }
          body = { studentIds: selectedIds };
        } else if (addMode === 'DEPT') {
          if (!selectedDept && !selectedCohort) {
            toast.error('Hãy chọn đơn vị / khoa hoặc khóa cần thêm');
            setAddingParticipants(false);
            return;
          }
          body = {
            department: selectedDept || undefined,
            cohort: bulkGroupType === 'SINH_VIEN' ? selectedCohort || undefined : undefined,
            personType: bulkGroupType,
          };
        } else {
          if (!manualForm.code.trim() || !manualForm.fullName.trim()) {
            toast.error('Vui lòng nhập Mã định danh và Họ và tên');
            setAddingParticipants(false);
            return;
          }
          const { autoCheckIn, ...manual } = manualForm;
          body = { manual, autoCheckIn };
        }
      }
      const res = await api.post(`/conferences/${id}/participants`, body);
      toast.success(res.message || 'Đã thêm đại biểu');
      setSelectedIds([]);
      setManualForm({
        code: '',
        fullName: '',
        department: '',
        position: '',
        cohort: '',
        seatCode: '',
        email: '',
        phone: '',
        personType: 'CAN_BO',
        autoCheckIn: false,
      });
      setAddOpen(false);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể thêm đại biểu');
    } finally {
      setAddingParticipants(false);
    }
  };

  const exportFile = async (format: 'xlsx' | 'csv') => {
    try {
      const endpoint = format === 'xlsx' ? `/conferences/${id}/export.xlsx` : `/conferences/${id}/export.csv`;
      const blob = await api.get<Blob>(endpoint);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hoi-nghi-${conference?.code || id}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      toast.error(e.message || 'Không thể xuất file');
    }
  };

  const allFilteredSelected =
    filteredParticipants.length > 0 && filteredParticipants.every((p) => selectedRowIds.includes(p.id));

  if (loading && !conference) {
    return <div className="py-16 text-center text-sm text-slate-400">Đang tải thông tin Hội nghị…</div>;
  }

  if (!conference) {
    return (
      <div className="space-y-4">
        <Link to="/admin/conferences" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1e3a5f]">
          <ArrowLeft className="h-4 w-4" /> Quay lại danh sách Hội nghị
        </Link>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
          Không tìm thấy Hội nghị này.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/admin/conferences" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
            <ArrowLeft className="h-3.5 w-3.5" /> Danh sách Hội nghị
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              {conference.code}
            </span>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">{conference.name}</h1>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[conference.status] || STATUS_BADGE.DRAFT}`}>
              {vnLabel(conference.status)}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Ngày tổ chức: <strong>{conference.eventDate ? formatDateVN(conference.eventDate) : 'Chưa đặt'}</strong> · Địa điểm:{' '}
            <strong>{conference.location || 'Chưa có địa điểm'}</strong>
          </p>
          {conference.description && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{conference.description}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={conference.status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <option value="DRAFT">Nháp</option>
            <option value="OPEN">Đang mở điểm danh</option>
            <option value="CLOSED">Đã kết thúc</option>
            <option value="ARCHIVED">Đã lưu trữ</option>
          </select>
          <button
            type="button"
            onClick={openEdit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Pencil className="h-3.5 w-3.5" /> Sửa
          </button>
          <Link
            to={`/admin/conferences/${id}/seats`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Armchair className="h-3.5 w-3.5" /> Sơ đồ ghế
          </Link>
          <Link
            to={`/admin/conferences/${id}/live`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Radio className="h-3.5 w-3.5" /> Màn hình Live
          </Link>
          <Link
            to={`/admin/conferences/${id}/scan`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <ScanLine className="h-3.5 w-3.5" /> Màn hình quét
          </Link>
          <button
            type="button"
            disabled={deleting}
            onClick={removeConference}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" /> {deleting ? 'Đang xóa…' : 'Xóa Hội nghị'}
          </button>
        </div>
      </div>

      {/* KPI Strip with Staff / Student Breakdown */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng đại biểu</span>
            <Users className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">{stats.total}</div>
          <div className="mt-1 text-[11px] text-slate-500 flex gap-2">
            <span>CB: <strong>{stats.staffTotal}</strong></span>
            <span>•</span>
            <span>SV: <strong>{stats.svTotal}</strong></span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đã điểm danh</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">
            {stats.checked} <span className="text-xs font-semibold text-slate-400">({stats.pct}%)</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 flex gap-2">
            <span>CB: <strong className="text-emerald-600">{stats.staffChecked}</strong></span>
            <span>•</span>
            <span>SV: <strong className="text-emerald-600">{stats.svChecked}</strong></span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Chưa điểm danh</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-600 tabular-nums">{stats.total - stats.checked}</div>
          <div className="mt-1 text-[11px] text-slate-400">Cần quét thẻ / QR hoặc nhập mã</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đã gán vị trí ngồi</span>
            <Armchair className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400 tabular-nums">
            {stats.seats} <span className="text-xs font-medium text-slate-400">/ {stats.total}</span>
          </div>
          <Link to={`/admin/conferences/${id}/seats`} className="mt-1 inline-block text-[11px] font-semibold text-[#1e3a5f] dark:text-sky-400 hover:underline">
            Mở sơ đồ ghế →
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {(
          [
            ['PARTICIPANTS', `Danh sách đại biểu (${participants.length})`],
            ['IMPORT', 'Import Excel (Cán bộ & Sinh viên)'],
            ['EVENTS', `Lịch sử điểm danh (${events.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
              activeTab === key
                ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Participants */}
      {activeTab === 'PARTICIPANTS' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm mã, họ tên, đơn vị, ghế..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-1.5 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as any)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Tất cả đối tượng</option>
                <option value="CAN_BO">Cán bộ / GV ({stats.staffTotal})</option>
                <option value="SINH_VIEN">Sinh viên ({stats.svTotal})</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="CHECKED_IN">Đã điểm danh</option>
                <option value="NOT_CHECKED_IN">Chưa điểm danh</option>
              </select>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 max-w-[200px]"
              >
                <option value="">Tất cả đơn vị ({departmentsInConf.length})</option>
                {departmentsInConf.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAddOpen(true);
                  setSelectedIds([]);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <UserPlus className="h-3.5 w-3.5" /> Thêm đại biểu
              </button>
              <button
                type="button"
                onClick={() => exportFile('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Xuất Excel
              </button>
              <button
                type="button"
                onClick={() => exportFile('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedRowIds.length > 0 && (
            <div className="px-4 py-2.5 bg-sky-50/90 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-900 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                <CheckSquare className="h-4 w-4" /> Đã chọn {selectedRowIds.length} đại biểu
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkCheckIn}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  <Check className="h-3.5 w-3.5" /> Điểm danh đã chọn
                </button>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={handleBulkRemove}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white dark:bg-slate-900 px-3 py-1.5 font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Xóa đã chọn
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRowIds([])}
                  className="px-2.5 py-1.5 text-slate-500 hover:text-slate-800"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedRowIds(filteredParticipants.map((p) => p.id));
                        else setSelectedRowIds([]);
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-2 w-10 text-center">STT</th>
                  <th className="py-2.5 px-3">Mã định danh</th>
                  <th className="py-2.5 px-3">Họ và tên / Đối tượng</th>
                  <th className="py-2.5 px-3">Đơn vị / Khoa / Phòng ban</th>
                  <th className="py-2.5 px-3">Chức danh / Khóa</th>
                  <th className="py-2.5 px-3 text-center">Ghế (bấm sửa)</th>
                  <th className="py-2.5 px-3">RFID</th>
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-slate-400">
                      {participants.length === 0
                        ? 'Chưa có đại biểu nào. Bấm "Thêm đại biểu" hoặc chuyển sang tab "Import Excel".'
                        : 'Không tìm thấy đại biểu phù hợp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  filteredParticipants.map((p, idx) => {
                    const code = p.employeeCodeSnapshot || p.student?.studentNo || '';
                    const isStaff = isStaffRecord(p);
                    const profileUrl = isStaff
                      ? `/admin/staff/${encodeURIComponent(code)}`
                      : `/admin/students/${encodeURIComponent(code)}`;
                    const isSelected = selectedRowIds.includes(p.id);
                    const isEditingSeat = editingSeatId === p.id;
                    return (
                      <tr key={p.id} className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${isSelected ? 'bg-sky-50/50 dark:bg-sky-950/20' : ''}`}>
                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              if (e.target.checked) setSelectedRowIds((prev) => [...prev, p.id]);
                              else setSelectedRowIds((prev) => prev.filter((x) => x !== p.id));
                            }}
                          />
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold whitespace-nowrap">
                          <Link to={profileUrl} className="text-[#1e3a5f] dark:text-sky-400 hover:underline">
                            {code}
                          </Link>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{p.fullNameSnapshot || p.student?.fullName}</div>
                          <span
                            className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                              isStaff
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {isStaff ? 'Cán bộ / GV' : 'Sinh viên'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {p.departmentSnapshot || p.student?.department || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                          {p.positionSnapshot || (isStaff ? p.student?.position : p.student?.cohort) || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {isEditingSeat ? (
                            <input
                              autoFocus
                              value={editingSeatVal}
                              onChange={(e) => setEditingSeatVal(e.target.value.toUpperCase())}
                              onBlur={() => saveInlineSeat(p.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveInlineSeat(p.id);
                                if (e.key === 'Escape') setEditingSeatId(null);
                              }}
                              placeholder="A01"
                              className="w-16 px-1.5 py-0.5 rounded border border-[#1e3a5f] bg-white dark:bg-slate-800 text-center font-mono font-bold text-xs outline-none"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSeatId(p.id);
                                setEditingSeatVal(p.seatCode || '');
                              }}
                              title="Bấm để gán hoặc sửa mã ghế"
                              className={`font-mono font-bold px-2 py-0.5 rounded transition ${
                                p.seatCode
                                  ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100'
                                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {p.seatCode || '+ Ghế'}
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                          {p.student?.rfid ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-[11px]">
                              {p.student.rfid.slice(0, 4)}••{p.student.rfid.slice(-2)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {p.checkedInAt ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                                <CheckCircle2 className="h-3 w-3" /> Đã điểm danh
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">{formatDateTimeVN(p.checkedInAt)}</div>
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px]">
                              Chưa điểm danh
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyParticipantId === p.id}
                              onClick={() => toggleCheckIn(p)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                                p.checkedInAt
                                  ? 'border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              {p.checkedInAt ? (
                                <>
                                  <X className="h-3.5 w-3.5" /> Hủy
                                </>
                              ) : (
                                <>
                                  <Check className="h-3.5 w-3.5" /> Check-in
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyParticipantId === p.id}
                              onClick={() => removeParticipant(p)}
                              title="Xóa khỏi Hội nghị"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Tab 2: Import Excel (Mixed Staff + Students) */}
      {activeTab === 'IMPORT' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Import danh sách đại biểu từ Excel (.xlsx) — Cả Cán bộ &amp; Sinh viên</h2>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Hỗ trợ import chung <strong>Cán bộ / Giảng viên</strong> và <strong>Sinh viên</strong> trong cùng 1 file Excel. Tự nhận diện cột <strong>Mã CBNV / MSSV</strong>, <strong>Họ tên</strong>, <strong>Đơn vị</strong>, <strong>Vị trí ngồi</strong> và tự động khớp với hồ sơ &amp; thẻ RFID/QR đã có.
              </p>
            </div>
            <a
              href={`/api/conferences/${id}/import-template`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="h-4 w-4" /> Tải file mẫu (.xlsx)
            </a>
          </div>

          <div className="rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-[#1e3a5f]/10 dark:bg-sky-500/15 flex items-center justify-center text-[#1e3a5f] dark:text-sky-400 shrink-0">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-white truncate">
                  {selectedFile ? selectedFile.name : 'Chưa chọn tệp Excel'}
                </div>
                <div className="text-slate-500">
                  {selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB — sẵn sàng phân tích hoặc import` : 'Định dạng hỗ trợ: .xlsx (tối đa 30MB)'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3.5 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedFile(f);
                    setImportReport(null);
                  }}
                />
                <Upload className="h-3.5 w-3.5" /> Chọn file Excel
              </label>
              <button
                type="button"
                disabled={importing || !selectedFile}
                onClick={() => runImport(true)}
                className="rounded-xl border border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400 px-3.5 py-2 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
              >
                {importing ? 'Đang xử lý...' : 'Phân tích thử (Dry-run)'}
              </button>
              <button
                type="button"
                disabled={importing || !selectedFile}
                onClick={() => runImport(false)}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-semibold disabled:opacity-40"
              >
                {importing ? 'Đang ghi...' : 'Import chính thức'}
              </button>
            </div>
          </div>

          {importReport && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  {importReport.dryRun ? (
                    <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">KẾT QUẢ PHÂN TÍCH THỬ</span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">ĐÃ IMPORT THÀNH CÔNG</span>
                  )}
                  {importReport.summary.sheetName && <span className="text-slate-500 font-normal">Sheet: {importReport.summary.sheetName}</span>}
                </div>
                {importReport.dryRun && (
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => runImport(false)}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-white font-semibold"
                  >
                    Xác nhận Import chính thức
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  { label: 'Tổng dòng', value: importReport.summary.totalRows, cls: 'text-slate-900 dark:text-white' },
                  { label: 'Đại biểu mới', value: importReport.summary.newParticipants, cls: 'text-emerald-600' },
                  { label: 'Cán bộ / GV', value: importReport.summary.matchedStaff ?? 0, cls: 'text-indigo-600' },
                  { label: 'Sinh viên', value: importReport.summary.matchedStudents ?? 0, cls: 'text-sky-600' },
                  { label: 'Tạo hồ sơ mới', value: importReport.summary.newProfiles, cls: 'text-slate-700 dark:text-slate-200' },
                  { label: 'Xung đột / Lỗi', value: (importReport.summary.conflictRows || 0) + (importReport.summary.failedRows || 0), cls: 'text-rose-600' },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5">
                    <div className="text-[11px] text-slate-500">{m.label}</div>
                    <div className={`text-lg font-bold tabular-nums ${m.cls}`}>{m.value}</div>
                  </div>
                ))}
              </div>

              {importReport.summary.conflicts?.length > 0 && (
                <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3 space-y-1.5">
                  <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Xung đột dữ liệu ({importReport.summary.conflicts.length})
                  </div>
                  <div className="max-h-44 overflow-y-auto space-y-1">
                    {importReport.summary.conflicts.map((c: any, idx: number) => (
                      <div key={idx} className="text-rose-700 dark:text-rose-300">
                        Dòng <strong>{c.row}</strong> (<span className="font-mono">{c.personCode}</span>): {c.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importReport.summary.warnings?.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-1.5">
                  <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Cảnh báo ({importReport.summary.warnings.length})
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {importReport.summary.warnings.map((w: any, idx: number) => (
                      <div key={idx} className="text-amber-800 dark:text-amber-300">
                        Dòng <strong>{w.row}</strong>: {w.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: Events */}
      {activeTab === 'EVENTS' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden text-xs">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <History className="h-4 w-4" /> Nhật ký điểm danh Hội nghị (150 sự kiện gần nhất)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3">Thời gian</th>
                  <th className="py-2.5 px-3">Mã định danh</th>
                  <th className="py-2.5 px-3">Đại biểu</th>
                  <th className="py-2.5 px-3">Ghế</th>
                  <th className="py-2.5 px-3">Hành động</th>
                  <th className="py-2.5 px-3">Phương thức</th>
                  <th className="py-2.5 px-3">Thiết bị / Người thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      Chưa có sự kiện điểm danh nào.
                    </td>
                  </tr>
                ) : (
                  events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-500">{formatDateTimeVN(ev.createdAt)}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold">{ev.participant?.employeeCodeSnapshot || '—'}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">{ev.participant?.fullNameSnapshot || '—'}</td>
                      <td className="py-2.5 px-3 font-mono">{ev.participant?.seatCode || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            ev.action === 'CHECK_IN'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300'
                          }`}
                        >
                          {vnLabel(ev.action)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">{vnLabel(ev.source)}</td>
                      <td className="py-2.5 px-3 text-slate-500">{ev.device?.name || ev.actor?.fullName || 'Hệ thống'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add Participants Modal (Mixed Staff + Students) */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !addingParticipants && setAddOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Thêm đại biểu vào Hội nghị (Cán bộ &amp; Sinh viên)</h2>
              <button type="button" onClick={() => !addingParticipants && setAddOpen(false)} className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-5 pt-3 flex flex-wrap gap-3 border-b border-slate-200 dark:border-slate-800">
              {(
                [
                  ['PICK', 'Chọn từ danh sách', Users],
                  ['DEPT', 'Thêm theo Đơn vị / Khóa', Building2],
                  ['MANUAL', 'Nhập nhanh đại biểu mới', UserPlus],
                ] as const
              ).map(([m, label, Icon]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setAddMode(m)}
                  className={`inline-flex items-center gap-1.5 pb-2.5 px-1 text-xs font-semibold border-b-2 -mb-px transition ${
                    addMode === m
                      ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-3">
              {addMode === 'PICK' && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
                      {(
                        [
                          ['ALL', 'Tất cả'],
                          ['CAN_BO', 'Cán bộ / GV'],
                          ['SINH_VIEN', 'Sinh viên'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setCandType(k)}
                          className={`px-2.5 py-1 rounded-md font-semibold ${candType === k ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 dark:text-slate-300'}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={candSearch}
                        onChange={(e) => setCandSearch(e.target.value)}
                        placeholder="Tìm theo mã CB, MSSV, họ tên, đơn vị..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const avail = candidates.filter((c) => !c.alreadyAdded).map((c) => c.id);
                        setSelectedIds((prev) => Array.from(new Set([...prev, ...avail])));
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 font-semibold"
                    >
                      Chọn tất cả hiển thị
                    </button>
                  </div>
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {loadingCands ? (
                      <div className="p-6 text-center text-slate-400">Đang tìm...</div>
                    ) : candidates.length === 0 ? (
                      <div className="p-6 text-center text-slate-400">Không tìm thấy hồ sơ phù hợp</div>
                    ) : (
                      candidates.map((c) => {
                        const checked = selectedIds.includes(c.id);
                        const staff = c.personType === 'CAN_BO' || c.personType === 'GIANG_VIEN_CBNV';
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                              c.alreadyAdded ? 'opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-800/30' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                disabled={c.alreadyAdded}
                                checked={c.alreadyAdded || checked}
                                onChange={(e) => {
                                  if (e.target.checked) setSelectedIds((prev) => [...prev, c.id]);
                                  else setSelectedIds((prev) => prev.filter((x) => x !== c.id));
                                }}
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                                  <span>{c.fullName}</span>
                                  <span className="font-mono text-slate-500 font-normal">({c.studentNo})</span>
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                      staff ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300' : 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                                    }`}
                                  >
                                    {staff ? 'Cán bộ' : 'Sinh viên'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {[c.department, staff ? c.position : c.cohort].filter(Boolean).join(' · ') || '—'}
                                </div>
                              </div>
                            </div>
                            {c.alreadyAdded && <span className="text-[10px] font-semibold text-emerald-600 shrink-0">Đã có</span>}
                          </label>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {addMode === 'DEPT' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Nhóm đối tượng:</span>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkGroupType('CAN_BO');
                          setSelectedDept('');
                          setSelectedCohort('');
                        }}
                        className={`px-3 py-1 rounded-lg font-semibold ${bulkGroupType === 'CAN_BO' ? 'bg-[#1e3a5f] text-white' : 'border border-slate-200 dark:border-slate-700'}`}
                      >
                        Cán bộ / GV
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkGroupType('SINH_VIEN');
                          setSelectedDept('');
                          setSelectedCohort('');
                        }}
                        className={`px-3 py-1 rounded-lg font-semibold ${bulkGroupType === 'SINH_VIEN' ? 'bg-[#1e3a5f] text-white' : 'border border-slate-200 dark:border-slate-700'}`}
                      >
                        Sinh viên
                      </button>
                    </div>
                    {bulkGroupType === 'CAN_BO' && (
                      <button
                        type="button"
                        disabled={addingParticipants}
                        onClick={() => {
                          if (window.confirm('Thêm toàn bộ Cán bộ / Giảng viên toàn trường vào Hội nghị này?')) {
                            handleAddParticipants({ allStaff: true });
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100"
                      >
                        + Thêm toàn bộ Cán bộ toàn trường
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Khoa / Phòng ban</label>
                      <select
                        value={selectedDept}
                        onChange={(e) => setSelectedDept(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">— Chọn đơn vị —</option>
                        {deptOptions.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    {bulkGroupType === 'SINH_VIEN' && (
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Khóa (tùy chọn)</label>
                        <select
                          value={selectedCohort}
                          onChange={(e) => setSelectedCohort(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-slate-900 dark:text-slate-100"
                        >
                          <option value="">— Tất cả các khóa —</option>
                          {cohortOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <p className="text-slate-500">
                    Hệ thống sẽ tự động thêm tất cả {bulkGroupType === 'CAN_BO' ? 'cán bộ / giảng viên' : 'sinh viên'} khớp điều kiện vào Hội nghị (tự bỏ qua người đã có).
                  </p>
                </div>
              )}

              {addMode === 'MANUAL' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Đối tượng</label>
                    <select
                      value={manualForm.personType}
                      onChange={(e) => setManualForm({ ...manualForm, personType: e.target.value as any })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    >
                      <option value="CAN_BO">Cán bộ / Giảng viên</option>
                      <option value="SINH_VIEN">Sinh viên</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {manualForm.personType === 'SINH_VIEN' ? 'MSSV *' : 'Mã CBNV *'}
                    </label>
                    <input
                      value={manualForm.code}
                      onChange={(e) => setManualForm({ ...manualForm, code: e.target.value })}
                      placeholder={manualForm.personType === 'SINH_VIEN' ? 'VD: 52.01.104.040' : 'VD: K189'}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Họ và tên *</label>
                    <input
                      value={manualForm.fullName}
                      onChange={(e) => setManualForm({ ...manualForm, fullName: e.target.value })}
                      placeholder="Nhập họ và tên"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Đơn vị / Khoa / Phòng ban</label>
                    <input
                      value={manualForm.department}
                      onChange={(e) => setManualForm({ ...manualForm, department: e.target.value })}
                      placeholder="VD: Công nghệ Thông tin"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                  {manualForm.personType === 'CAN_BO' ? (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Chức danh</label>
                      <input
                        value={manualForm.position}
                        onChange={(e) => setManualForm({ ...manualForm, position: e.target.value })}
                        placeholder="VD: Giảng viên"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Khóa</label>
                      <input
                        value={manualForm.cohort}
                        onChange={(e) => setManualForm({ ...manualForm, cohort: e.target.value })}
                        placeholder="VD: K52"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                      />
                    </div>
                  )}
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Vị trí ghế (tùy chọn)</label>
                    <input
                      value={manualForm.seatCode}
                      onChange={(e) => setManualForm({ ...manualForm, seatCode: e.target.value.toUpperCase() })}
                      placeholder="VD: A01"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                    <input
                      value={manualForm.email}
                      onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Số điện thoại</label>
                    <input
                      value={manualForm.phone}
                      onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono"
                    />
                  </div>
                  {conference.status === 'OPEN' && (
                    <label className="sm:col-span-2 flex items-center gap-2 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={manualForm.autoCheckIn}
                        onChange={(e) => setManualForm({ ...manualForm, autoCheckIn: e.target.checked })}
                      />
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">Điểm danh ngay sau khi thêm</span>
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-slate-500">{addMode === 'PICK' ? `Đã chọn ${selectedIds.length} người` : ''}</span>
              <div className="flex items-center gap-2">
                <button type="button" disabled={addingParticipants} onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-medium">
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={addingParticipants}
                  onClick={() => handleAddParticipants()}
                  className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
                >
                  {addingParticipants ? 'Đang thêm...' : 'Thêm vào Hội nghị'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Conference Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditOpen(false)}
        >
          <form
            onSubmit={saveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Chỉnh sửa Hội nghị</h2>
              <button type="button" onClick={() => !savingEdit && setEditOpen(false)} className="p-1 rounded-lg text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Mã Hội nghị *</label>
                <input
                  required
                  value={editForm.code}
                  onChange={(e) => setEditForm({ ...editForm, code: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Trạng thái</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                >
                  <option value="DRAFT">Nháp</option>
                  <option value="OPEN">Đang mở</option>
                  <option value="CLOSED">Đã kết thúc</option>
                  <option value="ARCHIVED">Đã lưu trữ</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Tên Hội nghị *</label>
                <input
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Ngày tổ chức</label>
                <input
                  type="date"
                  value={editForm.eventDate}
                  onChange={(e) => setEditForm({ ...editForm, eventDate: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Địa điểm</label>
                <input
                  value={editForm.location}
                  onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Mô tả</label>
                <textarea
                  rows={3}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" disabled={savingEdit} onClick={() => setEditOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={savingEdit} className="px-5 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold disabled:opacity-50">
                {savingEdit ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
