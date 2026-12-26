import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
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
  BarChart3,
  Crown,
  Printer,
  Share2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldOff,
  Sparkles,
  PackageCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  QrCode,
} from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import ConferenceBadgePrintModal from '../components/ConferenceBadgePrintModal';
import {
  DELEGATE_ROLE_META,
  DelegateRole,
  isStaffType,
  normalizeDelegateRole,
} from '../utils/conferenceHall';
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

const isStaffRecord = (p: any) => isStaffType(p?.student?.personType);

export default function ConferenceDetailPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isManager = Boolean(!outlet?.isDelegatedStudent);
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [conference, setConference] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'PARTICIPANTS' | 'ANALYTICS' | 'IMPORT' | 'EVENTS'>('PARTICIPANTS');

  // Filters & Pagination (smooth even with 3,000+ delegates!)
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CHECKED_IN' | 'NOT_CHECKED_IN' | 'EXCUSED'>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | DelegateRole>('ALL');
  const [deptFilter, setDeptFilter] = useState('');
  const [materialsFilter, setMaterialsFilter] = useState<'ALL' | 'RECEIVED' | 'NOT_RECEIVED'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  // Row selection for bulk actions
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Inline seat edit + conflict swap state
  const [editingSeatId, setEditingSeatId] = useState<string | null>(null);
  const [editingSeatVal, setEditingSeatVal] = useState('');

  // Edit single participant modal
  const [editParticipant, setEditParticipant] = useState<any | null>(null);
  const [pEditForm, setPEditForm] = useState({
    fullNameSnapshot: '',
    departmentSnapshot: '',
    positionSnapshot: '',
    delegateRole: 'DELEGATE' as DelegateRole,
    status: 'REGISTERED',
    seatCode: '',
    materialsReceived: false,
    notes: '',
  });
  const [savingParticipant, setSavingParticipant] = useState(false);

  // Print Badges Modal
  const [printOpen, setPrintOpen] = useState(false);

  // Import state
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{ dryRun: boolean; summary: any } | null>(null);

  // Actions state
  const [deleting, setDeleting] = useState(false);
  const [busyParticipantId, setBusyParticipantId] = useState<string | null>(null);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [lookupQrUrl, setLookupQrUrl] = useState('');

  // Edit conference modal
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    code: '',
    name: '',
    eventDate: '',
    startTime: '',
    endTime: '',
    location: '',
    description: '',
    status: 'DRAFT',
    welcomeTitle: '',
    stageLabel: 'SÂN KHẤU / ĐOÀN CHỦ TỌA',
    enablePublicSeatLookup: true,
    trackMaterials: false,
    showLookupQrOnLive: false,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Add participants modal
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'PICK' | 'DEPT' | 'MANUAL'>('PICK');
  const [candType, setCandType] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [candSearch, setCandSearch] = useState('');
  const [candidates, setCandidates] = useState<any[]>([]);
  const [loadingCands, setLoadingCands] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [addRole, setAddRole] = useState<DelegateRole>('DELEGATE');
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
    delegateRole: 'DELEGATE' as DelegateRole,
    notes: '',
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
        api.get(`/conferences/${id}/events?limit=150`).catch(() => ({ data: [] })),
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

  const loadAnalytics = async () => {
    if (!id) return;
    try {
      const res = await api.get(`/conferences/${id}/analytics`);
      setAnalytics(res.data || null);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAll();
    const socket = getSocket();
    const joinRoom = () => {
      if (id) socket.emit('join:conference', id);
    };
    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);

    let timer: number | null = null;
    const refresh = (payload: any) => {
      if (payload?.conferenceId && payload.conferenceId !== id) return;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void loadAll(true);
        if (activeTab === 'ANALYTICS') void loadAnalytics();
      }, 450);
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
      if (id) socket.emit('leave:conference', id);
      if (timer) window.clearTimeout(timer);
      socket.off('connect', joinRoom);
      evs.forEach((ev) => socket.off(ev, refresh));
      socket.off('conference:deleted', onDeleted);
    };
  }, [id, navigate]);

  useEffect(() => {
    if (activeTab === 'ANALYTICS') void loadAnalytics();
  }, [activeTab, id]);

  useEffect(() => {
    if (!conference?.code) return;
    const url = `${window.location.origin}/conference-seat/${encodeURIComponent(conference.code)}`;
    QRCode.toDataURL(url, { width: 240, margin: 2 })
      .then(setLookupQrUrl)
      .catch(() => setLookupQrUrl(''));
  }, [conference?.code]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, typeFilter, roleFilter, deptFilter, materialsFilter, pageSize]);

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

  const confSettings = useMemo(() => {
    const raw = conference?.settings;
    return (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  }, [conference?.settings]);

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
      if (statusFilter === 'EXCUSED' && (p.checkedInAt || p.status !== 'EXCUSED')) return false;
      const staff = isStaffRecord(p);
      if (typeFilter === 'CAN_BO' && !staff) return false;
      if (typeFilter === 'SINH_VIEN' && staff) return false;
      if (roleFilter !== 'ALL' && normalizeDelegateRole(p.delegateRole) !== roleFilter) return false;
      if (materialsFilter === 'RECEIVED' && !p.materialsReceived) return false;
      if (materialsFilter === 'NOT_RECEIVED' && p.materialsReceived) return false;
      const dept = p.departmentSnapshot || p.student?.department || '';
      if (deptFilter && dept !== deptFilter) return false;
      if (!q) return true;
      const code = (p.employeeCodeSnapshot || p.student?.studentNo || '').toLowerCase();
      const name = (p.fullNameSnapshot || p.student?.fullName || '').toLowerCase();
      const pos = (p.positionSnapshot || p.student?.position || p.student?.cohort || '').toLowerCase();
      const seat = (p.seatCode || '').toLowerCase();
      const note = (p.notes || '').toLowerCase();
      return code.includes(q) || name.includes(q) || dept.toLowerCase().includes(q) || pos.includes(q) || seat.includes(q) || note.includes(q);
    });
  }, [participants, search, statusFilter, typeFilter, roleFilter, deptFilter, materialsFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredParticipants.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedParticipants = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredParticipants.slice(start, start + pageSize);
  }, [filteredParticipants, safePage, pageSize]);

  const stats = useMemo(() => {
    let checked = 0;
    let excused = 0;
    let seats = 0;
    let staffTotal = 0;
    let staffChecked = 0;
    let svTotal = 0;
    let svChecked = 0;
    let vipTotal = 0;
    let vipChecked = 0;
    let materials = 0;
    for (const p of participants) {
      const c = Boolean(p.checkedInAt);
      if (c) checked++;
      else if (p.status === 'EXCUSED') excused++;
      if (p.seatCode && p.seatCode.trim()) seats++;
      if (p.materialsReceived) materials++;
      if (normalizeDelegateRole(p.delegateRole) === 'VIP') {
        vipTotal++;
        if (c) vipChecked++;
      }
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
      excused,
      seats,
      staffTotal,
      staffChecked,
      svTotal,
      svChecked,
      vipTotal,
      vipChecked,
      materials,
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
    const s = confSettings;
    setEditForm({
      code: conference.code || '',
      name: conference.name || '',
      eventDate: conference.eventDate ? new Date(conference.eventDate).toISOString().slice(0, 10) : '',
      startTime: conference.startTime || '',
      endTime: conference.endTime || '',
      location: conference.location || '',
      description: conference.description || '',
      status: conference.status || 'DRAFT',
      welcomeTitle: s.welcomeTitle || '',
      stageLabel: s.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA',
      enablePublicSeatLookup: s.enablePublicSeatLookup !== false,
      trackMaterials: Boolean(s.trackMaterials),
      showLookupQrOnLive: Boolean(s.showLookupQrOnLive),
    });
    setEditOpen(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEdit) return;
    setSavingEdit(true);
    try {
      await api.patch(`/conferences/${id}`, {
        code: editForm.code,
        name: editForm.name,
        eventDate: editForm.eventDate || null,
        startTime: editForm.startTime || null,
        endTime: editForm.endTime || null,
        location: editForm.location,
        description: editForm.description,
        status: editForm.status,
        settings: {
          welcomeTitle: editForm.welcomeTitle,
          stageLabel: editForm.stageLabel,
          enablePublicSeatLookup: editForm.enablePublicSeatLookup,
          trackMaterials: editForm.trackMaterials,
          showLookupQrOnLive: editForm.showLookupQrOnLive,
        },
      });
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
        `• Toàn bộ ${participants.length.toLocaleString('vi-VN')} đại biểu và lịch sử điểm danh của Hội nghị này sẽ bị xóa.\n` +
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

  const toggleMaterials = async (p: any) => {
    try {
      const nextVal = !p.materialsReceived;
      await api.patch(`/conferences/${id}/participants/${p.id}`, { materialsReceived: nextVal });
      setParticipants((prev) => prev.map((x) => (x.id === p.id ? { ...x, materialsReceived: nextVal } : x)));
      toast.success(nextVal ? 'Đã đánh dấu nhận tài liệu' : 'Đã bỏ đánh dấu nhận tài liệu');
    } catch (e: any) {
      toast.error(e.message || 'Không thể cập nhật');
    }
  };

  const replaySpotlight = async (p: any) => {
    try {
      await api.post(`/conferences/${id}/participants/${p.id}/spotlight`);
      toast.success(`Đã chiếu chào mừng ${p.fullNameSnapshot || p.student?.fullName} lên Màn hình Live`);
    } catch (e: any) {
      toast.error(e.message || 'Không thể gửi tín hiệu lên Màn hình Live');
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
      const conflict = e?.data?.conflictParticipant;
      if (conflict && window.confirm(`${e.message}\n\nBạn có muốn HOÁN ĐỔI ghế với ${conflict.fullName} (${conflict.personCode}) không?`)) {
        try {
          await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode: clean, forceSwap: true });
          toast.success(`Đã hoán đổi ghế ${clean} thành công`);
          await loadAll(true);
        } catch (swapErr: any) {
          toast.error(swapErr.message || 'Không thể hoán đổi ghế');
        }
      } else {
        toast.error(e.message || 'Không thể cập nhật ghế');
      }
    }
  };

  const openEditParticipant = (p: any) => {
    setEditParticipant(p);
    setPEditForm({
      fullNameSnapshot: p.fullNameSnapshot || p.student?.fullName || '',
      departmentSnapshot: p.departmentSnapshot || p.student?.department || '',
      positionSnapshot: p.positionSnapshot || (isStaffRecord(p) ? p.student?.position : p.student?.cohort) || '',
      delegateRole: normalizeDelegateRole(p.delegateRole),
      status: p.checkedInAt ? 'CHECKED_IN' : p.status || 'REGISTERED',
      seatCode: p.seatCode || '',
      materialsReceived: Boolean(p.materialsReceived),
      notes: p.notes || '',
    });
  };

  const saveEditParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editParticipant || savingParticipant) return;
    setSavingParticipant(true);
    try {
      await api.patch(`/conferences/${id}/participants/${editParticipant.id}`, {
        fullNameSnapshot: pEditForm.fullNameSnapshot,
        departmentSnapshot: pEditForm.departmentSnapshot,
        positionSnapshot: pEditForm.positionSnapshot,
        delegateRole: pEditForm.delegateRole,
        status: pEditForm.status,
        seatCode: pEditForm.seatCode.trim().toUpperCase() || null,
        materialsReceived: pEditForm.materialsReceived,
        notes: pEditForm.notes,
      });
      toast.success('Đã cập nhật thông tin đại biểu');
      setEditParticipant(null);
      await loadAll(true);
    } catch (e: any) {
      const conflict = e?.data?.conflictParticipant;
      if (conflict && window.confirm(`${e.message}\n\nHoán đổi ghế với ${conflict.fullName} và lưu thông tin?`)) {
        try {
          await api.patch(`/conferences/${id}/participants/${editParticipant.id}`, {
            ...pEditForm,
            seatCode: pEditForm.seatCode.trim().toUpperCase() || null,
            forceSwap: true,
          });
          toast.success('Đã hoán đổi ghế và lưu thông tin đại biểu');
          setEditParticipant(null);
          await loadAll(true);
        } catch (err2: any) {
          toast.error(err2.message || 'Không thể lưu');
        }
      } else {
        toast.error(e.message || 'Không thể cập nhật đại biểu');
      }
    } finally {
      setSavingParticipant(false);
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

  const handleBulkUpdate = async (updates: Record<string, any>, label: string) => {
    if (!selectedRowIds.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await api.post(`/conferences/${id}/participants/bulk-update`, {
        participantIds: selectedRowIds,
        ...updates,
      });
      toast.success(res.message || `Đã ${label}`);
      setSelectedRowIds([]);
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || `Không thể ${label}`);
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
          body = { studentIds: selectedIds, delegateRole: addRole };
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
            delegateRole: addRole,
          };
        } else {
          if (!manualForm.code.trim() || !manualForm.fullName.trim()) {
            toast.error('Vui lòng nhập Mã định danh và Họ và tên');
            setAddingParticipants(false);
            return;
          }
          const { autoCheckIn, ...manual } = manualForm;
          // Never send email/phone for staff
          const sanitizedManual =
            manual.personType === 'CAN_BO' ? { ...manual, email: undefined, phone: undefined } : manual;
          body = { manual: sanitizedManual, autoCheckIn };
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
        delegateRole: 'DELEGATE',
        notes: '',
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

  const generateLiveToken = async () => {
    if (tokenBusy) return;
    setTokenBusy(true);
    try {
      await api.post(`/conferences/${id}/live-token`);
      toast.success('Đã tạo liên kết trình chiếu Màn hình Live độc lập');
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể tạo liên kết trình chiếu');
    } finally {
      setTokenBusy(false);
    }
  };

  const revokeLiveToken = async () => {
    if (tokenBusy || !window.confirm('Thu hồi liên kết trình chiếu Live hiện tại? Các màn hình đang dùng link cũ sẽ ngừng cập nhật.')) return;
    setTokenBusy(true);
    try {
      await api.delete(`/conferences/${id}/live-token`);
      toast.info('Đã thu hồi liên kết trình chiếu Live');
      await loadAll(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể thu hồi liên kết');
    } finally {
      setTokenBusy(false);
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

  const pageIds = pagedParticipants.map((p) => p.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((pid) => selectedRowIds.includes(pid));
  const livePublicUrl = conference?.liveDisplayToken
    ? `${window.location.origin}/conference-live/${encodeURIComponent(conference.liveDisplayToken)}`
    : '';
  const seatLookupUrl = conference?.code
    ? `${window.location.origin}/conference-seat/${encodeURIComponent(conference.code)}`
    : '';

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

  const timeRangeStr = conference.startTime
    ? `${conference.startTime}${conference.endTime ? ` – ${conference.endTime}` : ''}`
    : null;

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
            Ngày tổ chức: <strong>{conference.eventDate ? formatDateVN(conference.eventDate) : 'Chưa đặt'}</strong>
            {timeRangeStr && (
              <>
                {' '}· Giờ: <strong>{timeRangeStr}</strong>
              </>
            )}
            {' '}· Địa điểm: <strong>{conference.location || 'Chưa có địa điểm'}</strong>
          </p>
          {conference.description && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{conference.description}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManager && (
            <>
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
            </>
          )}
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" /> In thẻ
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
          {isManager && (
            <button
              type="button"
              disabled={deleting}
              onClick={removeConference}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" /> {deleting ? 'Đang xóa…' : 'Xóa'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Tổng đại biểu</span>
            <Users className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {stats.total.toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 flex gap-2">
            <span>CB: <strong>{stats.staffTotal.toLocaleString('vi-VN')}</strong></span>
            <span>•</span>
            <span>SV: <strong>{stats.svTotal.toLocaleString('vi-VN')}</strong></span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đã điểm danh</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">
            {stats.checked.toLocaleString('vi-VN')} <span className="text-xs font-semibold text-slate-400">({stats.pct}%)</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 flex gap-2">
            <span>CB: <strong className="text-emerald-600">{stats.staffChecked.toLocaleString('vi-VN')}</strong></span>
            <span>•</span>
            <span>SV: <strong className="text-emerald-600">{stats.svChecked.toLocaleString('vi-VN')}</strong></span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Chưa điểm danh</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-600 tabular-nums">
            {(stats.total - stats.checked).toLocaleString('vi-VN')}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {stats.excused > 0 ? `Trong đó ${stats.excused} vắng có phép` : 'Đang chờ tiếp đón'}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>VIP / Chủ tọa</span>
            <Crown className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {stats.vipChecked} <span className="text-xs font-medium text-slate-400">/ {stats.vipTotal}</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Hiệu ứng chào mừng VIP vàng kim</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Đã gán vị trí ngồi</span>
            <Armchair className="h-4 w-4 text-sky-600" />
          </div>
          <div className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400 tabular-nums">
            {stats.seats.toLocaleString('vi-VN')} <span className="text-xs font-medium text-slate-400">/ {stats.total.toLocaleString('vi-VN')}</span>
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
            ['PARTICIPANTS', `Danh sách đại biểu (${participants.length.toLocaleString('vi-VN')})`, Users],
            ['ANALYTICS', 'Thống kê & Báo cáo', BarChart3],
            ...(isManager ? [['IMPORT', 'Import Excel (CB & SV)', FileSpreadsheet] as const] : []),
            ['EVENTS', `Lịch sử & Chia sẻ (${events.length})`, Share2],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key as any)}
            className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition inline-flex items-center gap-1.5 ${
              activeTab === key
                ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: PARTICIPANTS (Paginated + Roles + Notes + Materials + Bulk)  */}
      {/* =================================================================== */}
      {activeTab === 'PARTICIPANTS' && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm mã, họ tên, đơn vị, ghế, ghi chú..."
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
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as any)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Tất cả vai trò</option>
                {(Object.keys(DELEGATE_ROLE_META) as DelegateRole[]).map((rk) => (
                  <option key={rk} value={rk}>
                    {DELEGATE_ROLE_META[rk].label}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Tất cả trạng thái</option>
                <option value="CHECKED_IN">Đã điểm danh</option>
                <option value="NOT_CHECKED_IN">Chưa điểm danh</option>
                <option value="EXCUSED">Vắng có phép ({stats.excused})</option>
              </select>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 max-w-[190px]"
              >
                <option value="">Tất cả đơn vị ({departmentsInConf.length})</option>
                {departmentsInConf.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              {confSettings.trackMaterials && (
                <select
                  value={materialsFilter}
                  onChange={(e) => setMaterialsFilter(e.target.value as any)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">Tài liệu: Tất cả</option>
                  <option value="RECEIVED">Đã nhận tài liệu</option>
                  <option value="NOT_RECEIVED">Chưa nhận tài liệu</option>
                </select>
              )}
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
                <FileSpreadsheet className="h-3.5 w-3.5" /> Xuất Excel (4 sheet)
              </button>
              {isManager && (
                <button
                  type="button"
                  onClick={() => exportFile('csv')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </button>
              )}
            </div>
          </div>

          {/* Bulk Action Bar */}
          {selectedRowIds.length > 0 && (
            <div className="px-4 py-2.5 bg-sky-50/90 dark:bg-sky-950/40 border-b border-sky-200 dark:border-sky-900 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                <CheckSquare className="h-4 w-4" /> Đã chọn {selectedRowIds.length.toLocaleString('vi-VN')} đại biểu
                {selectedRowIds.length < filteredParticipants.length && (
                  <button
                    type="button"
                    onClick={() => setSelectedRowIds(filteredParticipants.map((p) => p.id))}
                    className="ml-2 underline text-[#1e3a5f] dark:text-sky-300"
                  >
                    Chọn toàn bộ {filteredParticipants.length.toLocaleString('vi-VN')} kết quả lọc
                  </button>
                )}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {isManager && (
                  <>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={handleBulkCheckIn}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 font-semibold text-white disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" /> Điểm danh
                    </button>
                    <select
                      defaultValue=""
                      disabled={bulkBusy}
                      onChange={(e) => {
                        if (e.target.value) {
                          void handleBulkUpdate({ delegateRole: e.target.value }, `đổi vai trò sang ${e.target.value}`);
                          e.target.value = '';
                        }
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-semibold"
                    >
                      <option value="">Đổi vai trò…</option>
                      {(Object.keys(DELEGATE_ROLE_META) as DelegateRole[]).map((rk) => (
                        <option key={rk} value={rk}>
                          {DELEGATE_ROLE_META[rk].label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkUpdate({ status: 'EXCUSED' }, 'đánh dấu vắng có phép')}
                      className="rounded-lg border border-amber-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-semibold text-amber-700 hover:bg-amber-50 disabled:opacity-50"
                    >
                      Vắng có phép
                    </button>
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() => handleBulkUpdate({ materialsReceived: true }, 'đánh dấu nhận tài liệu')}
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
                    >
                      <PackageCheck className="h-3.5 w-3.5" /> Nhận tài liệu
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPrintOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> In thẻ
                </button>
                {isManager && (
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkRemove}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Xóa
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedRowIds([])}
                  className="px-2 py-1.5 text-slate-500 hover:text-slate-800"
                >
                  Bỏ chọn
                </button>
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-2.5 px-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedRowIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                        } else {
                          const pageSet = new Set(pageIds);
                          setSelectedRowIds((prev) => prev.filter((x) => !pageSet.has(x)));
                        }
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-2 w-10 text-center">STT</th>
                  <th className="py-2.5 px-3">Mã định danh</th>
                  <th className="py-2.5 px-3">Họ và tên / Vai trò</th>
                  <th className="py-2.5 px-3">Đơn vị / Khoa / Phòng ban</th>
                  <th className="py-2.5 px-3">Chức danh / Khóa</th>
                  <th className="py-2.5 px-3 text-center">Ghế</th>
                  {confSettings.trackMaterials && <th className="py-2.5 px-2 text-center">Tài liệu</th>}
                  <th className="py-2.5 px-3">Trạng thái</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedParticipants.length === 0 ? (
                  <tr>
                    <td colSpan={confSettings.trackMaterials ? 10 : 9} className="py-12 text-center text-slate-400">
                      {participants.length === 0
                        ? 'Chưa có đại biểu nào. Bấm "Thêm đại biểu" hoặc chuyển sang tab "Import Excel".'
                        : 'Không tìm thấy đại biểu phù hợp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  pagedParticipants.map((p, idx) => {
                    const stt = (safePage - 1) * pageSize + idx + 1;
                    const code = p.employeeCodeSnapshot || p.student?.studentNo || '';
                    const isStaff = isStaffRecord(p);
                    const role = normalizeDelegateRole(p.delegateRole);
                    const roleMeta = DELEGATE_ROLE_META[role];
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
                        <td className="py-2.5 px-2 text-center text-slate-400 tabular-nums">{stt}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold whitespace-nowrap">
                          {isManager || !isStaff ? (
                            <Link to={profileUrl} className="text-[#1e3a5f] dark:text-sky-400 hover:underline">
                              {code}
                            </Link>
                          ) : (
                            <span>{code}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                            <span>{p.fullNameSnapshot || p.student?.fullName}</span>
                            {role !== 'DELEGATE' && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${roleMeta.badgeClass}`}>
                                {role === 'VIP' && '★ '}
                                {roleMeta.short}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span
                              className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                isStaff
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                  : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {isStaff ? 'Cán bộ / GV' : 'Sinh viên'}
                            </span>
                            {p.notes && (
                              <span className="text-[10px] text-amber-700 dark:text-amber-300 italic truncate max-w-[200px]" title={p.notes}>
                                • {p.notes}
                              </span>
                            )}
                          </div>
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
                        {confSettings.trackMaterials && (
                          <td className="py-2.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleMaterials(p)}
                              title={p.materialsReceived ? 'Đã nhận tài liệu (bấm để bỏ)' : 'Đánh dấu đã nhận tài liệu'}
                              className={`p-1.5 rounded-lg transition ${
                                p.materialsReceived
                                  ? 'bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                                  : 'text-slate-300 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              <PackageCheck className="h-4 w-4" />
                            </button>
                          </td>
                        )}
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {p.checkedInAt ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                                <CheckCircle2 className="h-3 w-3" /> Đã điểm danh
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">{formatDateTimeVN(p.checkedInAt)}</div>
                            </div>
                          ) : p.status === 'EXCUSED' ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 font-semibold text-[11px]">
                              Vắng có phép
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 text-[11px]">
                              Chưa điểm danh
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => replaySpotlight(p)}
                              title="Chiếu hiệu ứng chào mừng lên Màn hình Live"
                              className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditParticipant(p)}
                              title="Sửa vai trò / ghi chú / ghế"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#1e3a5f] hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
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
                            {isManager && (
                              <button
                                type="button"
                                disabled={busyParticipantId === p.id}
                                onClick={() => removeParticipant(p)}
                                title="Xóa khỏi Hội nghị"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {filteredParticipants.length > 0 && (
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-2">
                <span>
                  Hiển thị{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {((safePage - 1) * pageSize + 1).toLocaleString('vi-VN')}–
                    {Math.min(safePage * pageSize, filteredParticipants.length).toLocaleString('vi-VN')}
                  </strong>{' '}
                  / {filteredParticipants.length.toLocaleString('vi-VN')} đại biểu
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs"
                >
                  <option value={50}>50 / trang</option>
                  <option value={100}>100 / trang</option>
                  <option value={200}>200 / trang</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Trước
                </button>
                <span className="px-2 font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                  Trang {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  Sau <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 2: EXECUTIVE ANALYTICS & DEPARTMENT BREAKDOWN                   */}
      {/* =================================================================== */}
      {activeTab === 'ANALYTICS' && (
        <section className="space-y-4 text-xs">
          {!analytics ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center text-slate-400">
              Đang tổng hợp báo cáo thống kê…
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Breakdown by Delegate Role */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <Crown className="h-4 w-4 text-amber-500" /> Phân bổ theo Vai trò
                  </div>
                  <div className="space-y-2.5">
                    {(analytics.roles || []).map((r: any) => {
                      const meta = DELEGATE_ROLE_META[normalizeDelegateRole(r.role)];
                      const pct = r.total > 0 ? Math.round((r.checkedIn / r.total) * 100) : 0;
                      return (
                        <div key={r.role} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">{meta.label}</span>
                            <span className="font-mono font-bold tabular-nums">
                              <span className="text-emerald-600">{r.checkedIn}</span>/{r.total} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div className="h-full bg-[#1e3a5f] dark:bg-sky-500 rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Breakdown by Check-in Method */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <ScanLine className="h-4 w-4 text-emerald-600" /> Phương thức Điểm danh
                  </div>
                  {(analytics.sources || []).length === 0 ? (
                    <div className="py-8 text-center text-slate-400">Chưa có lượt điểm danh nào</div>
                  ) : (
                    <div className="space-y-2.5">
                      {(analytics.sources || []).map((s: any) => {
                        const totalEv = (analytics.sources || []).reduce((acc: number, x: any) => acc + x.count, 0) || 1;
                        const pct = Math.round((s.count / totalEv) * 100);
                        return (
                          <div key={s.source} className="space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{vnLabel(s.source)}</span>
                              <span className="font-mono font-bold tabular-nums">
                                {s.count.toLocaleString('vi-VN')} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Velocity Timeline */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between space-y-3">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-sky-600" /> Nhịp độ Check-in (khung 5 phút)
                  </div>
                  {(analytics.timeline || []).length === 0 ? (
                    <div className="py-8 text-center text-slate-400">Chưa có dữ liệu check-in</div>
                  ) : (
                    <div className="h-36 flex items-end gap-1.5 pt-4">
                      {(() => {
                        const tl = analytics.timeline || [];
                        const maxC = Math.max(1, ...tl.map((x: any) => x.count));
                        return tl.slice(-12).map((b: any) => (
                          <div key={b.label} className="flex-1 flex flex-col items-center gap-1 h-full justify-end min-w-0">
                            <span className="text-[10px] font-bold text-emerald-600 tabular-nums">{b.count}</span>
                            <div className="w-full flex-1 flex items-end">
                              <div
                                className="w-full rounded-t-md bg-gradient-to-t from-[#1e3a5f] to-emerald-500"
                                style={{ height: `${Math.max(12, Math.round((b.count / maxC) * 100))}%` }}
                              />
                            </div>
                            <span className="text-[9px] font-mono text-slate-400 truncate max-w-full">{b.label}</span>
                          </div>
                        ));
                      })()}
                    </div>
                  )}
                </div>
              </div>

              {/* Department Progress Table with 1-click drill-down */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
                    Tiến độ tham dự theo Đơn vị ({(analytics.departments || []).length} đơn vị)
                  </div>
                  <button
                    type="button"
                    onClick={() => exportFile('xlsx')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> Xuất báo cáo Excel
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 uppercase text-[11px]">
                      <tr>
                        <th className="py-2.5 px-3 w-12 text-center">#</th>
                        <th className="py-2.5 px-3">Đơn vị / Khoa / Phòng ban</th>
                        <th className="py-2.5 px-3 text-center">Cán bộ</th>
                        <th className="py-2.5 px-3 text-center">Sinh viên</th>
                        <th className="py-2.5 px-3 text-center">Có mặt / Tổng</th>
                        <th className="py-2.5 px-3 text-center">Vắng có phép</th>
                        <th className="py-2.5 px-3 w-48">Tỷ lệ hoàn thành</th>
                        <th className="py-2.5 px-3 text-right">Xem nhanh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(analytics.departments || []).map((d: any, idx: number) => (
                        <tr key={d.department} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3 text-center font-mono text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">{d.department}</td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                            {d.staffCheckedIn}/{d.staffTotal}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                            {d.studentCheckedIn}/{d.studentTotal}
                          </td>
                          <td className="py-2.5 px-3 text-center font-bold tabular-nums">
                            <span className="text-emerald-600">{d.checkedIn}</span> / {d.total}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums text-amber-600">{d.excused || 0}</td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${d.percent >= 100 ? 'bg-emerald-500' : 'bg-sky-500'}`}
                                  style={{ width: `${Math.min(100, d.percent)}%` }}
                                />
                              </div>
                              <span className="font-bold tabular-nums w-9 text-right">{d.percent}%</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {d.checkedIn < d.total ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setDeptFilter(d.department === 'Chưa phân đơn vị' ? '' : d.department);
                                  setStatusFilter('NOT_CHECKED_IN');
                                  setActiveTab('PARTICIPANTS');
                                }}
                                className="text-[#1e3a5f] dark:text-sky-400 font-semibold hover:underline"
                              >
                                Xem {d.total - d.checkedIn} chưa đến →
                              </button>
                            ) : (
                              <span className="text-emerald-600 font-semibold">Đủ 100%</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 3: IMPORT EXCEL                                                 */}
      {/* =================================================================== */}
      {activeTab === 'IMPORT' && isManager && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Import danh sách đại biểu từ Excel (.xlsx) — Cả Cán bộ &amp; Sinh viên</h2>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Hỗ trợ import chung <strong>Cán bộ / Giảng viên</strong> và <strong>Sinh viên</strong> trong cùng 1 file Excel. Hỗ trợ các cột: <strong>Đối tượng</strong>, <strong>Vai trò (VIP / Khách mời / Đại biểu / BTC)</strong>, <strong>Mã CBNV / MSSV</strong>, <strong>Họ và tên</strong>, <strong>Đơn vị</strong>, <strong>Vị trí ngồi</strong>, <strong>Ghi chú</strong> — tự kiểm tra trùng ghế trước khi ghi.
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
                  { label: 'Trùng mã ghế', value: importReport.summary.seatConflicts?.length ?? 0, cls: 'text-amber-600' },
                  { label: 'Lỗi dòng', value: (importReport.summary.conflictRows || 0) + (importReport.summary.failedRows || 0), cls: 'text-rose-600' },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5">
                    <div className="text-[11px] text-slate-500">{m.label}</div>
                    <div className={`text-lg font-bold tabular-nums ${m.cls}`}>{m.value}</div>
                  </div>
                ))}
              </div>

              {importReport.summary.seatConflicts?.length > 0 && (
                <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 space-y-1.5">
                  <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4" /> Phát hiện trùng vị trí ghế ({importReport.summary.seatConflicts.length})
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {importReport.summary.seatConflicts.map((c: any, idx: number) => (
                      <div key={idx} className="text-amber-800 dark:text-amber-300">
                        Dòng <strong>{c.row}</strong> (<span className="font-mono">{c.personCode}</span> → ghế <strong>{c.seatCode}</strong>): {c.reason}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {importReport.summary.warnings?.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-1.5">
                  <div className="font-bold text-slate-700 dark:text-slate-300">Cảnh báo ({importReport.summary.warnings.length})</div>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {importReport.summary.warnings.map((w: any, idx: number) => (
                      <div key={idx} className="text-slate-600 dark:text-slate-400">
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

      {/* =================================================================== */}
      {/* TAB 4: SHARE LINKS (LED DISPLAY + PUBLIC SEAT LOOKUP) & EVENTS LOG  */}
      {/* =================================================================== */}
      {activeTab === 'EVENTS' && (
        <div className="space-y-4 text-xs">
          {/* Share Links & QR Panel */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Standalone LED / TV Live Display Link */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Radio className="h-4 w-4 text-indigo-600" /> Liên kết Màn hình Live độc lập (TV / LED Hội trường)
                  </h3>
                  <p className="text-slate-500 mt-0.5">
                    Mở thẳng màn hình trình chiếu Live trên máy kỹ thuật sân khấu <strong>không cần đăng nhập tài khoản Admin</strong> (chỉ xem, có thể thu hồi ngay bất cứ lúc nào).
                  </p>
                </div>
              </div>

              {livePublicUrl ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={livePublicUrl}
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(livePublicUrl);
                        toast.success('Đã sao chép liên kết trình chiếu Live');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1e3a5f] text-white px-3 py-2 font-semibold"
                    >
                      <Copy className="h-3.5 w-3.5" /> Chép
                    </button>
                    <a
                      href={livePublicUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Mở
                    </a>
                  </div>
                  {isManager && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={tokenBusy}
                        onClick={generateLiveToken}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Tạo lại mã mới
                      </button>
                      <button
                        type="button"
                        disabled={tokenBusy}
                        onClick={revokeLiveToken}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 text-rose-600 px-2.5 py-1.5 font-semibold hover:bg-rose-50"
                      >
                        <ShieldOff className="h-3.5 w-3.5" /> Thu hồi link
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3.5 flex items-center justify-between gap-3">
                  <span className="text-slate-500">Chưa kích hoạt liên kết trình chiếu không cần đăng nhập.</span>
                  {isManager && (
                    <button
                      type="button"
                      disabled={tokenBusy}
                      onClick={generateLiveToken}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 font-semibold text-white shrink-0"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Tạo link trình chiếu
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 2. Public Delegate Seat Lookup QR */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-4">
              <div className="space-y-2.5 min-w-0 flex-1">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <QrCode className="h-4 w-4 text-emerald-600" /> Cổng Đại biểu Tự Tra cứu Chỗ ngồi
                  </h3>
                  <p className="text-slate-500 mt-0.5">
                    Đặt mã QR này tại sảnh hội trường — đại biểu quét bằng điện thoại, nhập MSSV / Mã CB hoặc họ tên để biết ngay số ghế và vị trí trên sơ đồ.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(seatLookupUrl);
                      toast.success('Đã sao chép liên kết tra cứu ghế');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold"
                  >
                    <Copy className="h-3.5 w-3.5" /> Chép link tra cứu
                  </button>
                  <a
                    href={seatLookupUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Xem trang tra cứu
                  </a>
                  {lookupQrUrl && (
                    <a
                      href={lookupQrUrl}
                      download={`qr-tra-cuu-ghe-${conference.code}.png`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" /> Tải ảnh QR
                    </a>
                  )}
                </div>
              </div>
              {lookupQrUrl && (
                <img
                  src={lookupQrUrl}
                  alt="QR tra cứu ghế"
                  className="w-24 h-24 rounded-xl border border-slate-200 bg-white p-1 shrink-0"
                />
              )}
            </div>
          </div>

          {/* Attendance Events Table */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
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
        </div>
      )}

      {/* Edit Single Participant Modal */}
      {editParticipant && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => !savingParticipant && setEditParticipant(null)}
        >
          <form
            onSubmit={saveEditParticipant}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Chỉnh sửa đại biểu ({editParticipant.employeeCodeSnapshot || editParticipant.student?.studentNo})
              </h2>
              <button type="button" onClick={() => !savingParticipant && setEditParticipant(null)} className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Họ và tên hiển thị trong Hội nghị</label>
                <input
                  required
                  value={pEditForm.fullNameSnapshot}
                  onChange={(e) => setPEditForm({ ...pEditForm, fullNameSnapshot: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Đơn vị / Khoa / Phòng ban</label>
                <input
                  value={pEditForm.departmentSnapshot}
                  onChange={(e) => setPEditForm({ ...pEditForm, departmentSnapshot: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Chức danh / Khóa</label>
                <input
                  value={pEditForm.positionSnapshot}
                  onChange={(e) => setPEditForm({ ...pEditForm, positionSnapshot: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Vai trò đại biểu</label>
                <select
                  value={pEditForm.delegateRole}
                  onChange={(e) => setPEditForm({ ...pEditForm, delegateRole: e.target.value as DelegateRole })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  {(Object.keys(DELEGATE_ROLE_META) as DelegateRole[]).map((rk) => (
                    <option key={rk} value={rk}>
                      {DELEGATE_ROLE_META[rk].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Vị trí ghế</label>
                <input
                  value={pEditForm.seatCode}
                  onChange={(e) => setPEditForm({ ...pEditForm, seatCode: e.target.value.toUpperCase() })}
                  placeholder="VD: A01"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Trạng thái tham dự</label>
                <select
                  value={pEditForm.status}
                  onChange={(e) => setPEditForm({ ...pEditForm, status: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  <option value="REGISTERED">Chưa điểm danh</option>
                  {editParticipant.checkedInAt && <option value="CHECKED_IN">Đã điểm danh</option>}
                  <option value="EXCUSED">Vắng có phép</option>
                  <option value="ABSENT">Vắng không phép</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={pEditForm.materialsReceived}
                    onChange={(e) => setPEditForm({ ...pEditForm, materialsReceived: e.target.checked })}
                  />
                  <span>Đã nhận tài liệu / quà</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Ghi chú đại biểu</label>
                <input
                  value={pEditForm.notes}
                  onChange={(e) => setPEditForm({ ...pEditForm, notes: e.target.value })}
                  placeholder="VD: Đoàn Chủ tọa, vắng có phép (công tác), nhận tài liệu..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" onClick={() => setEditParticipant(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                Hủy
              </button>
              <button type="submit" disabled={savingParticipant} className="px-5 py-2 rounded-xl bg-[#1e3a5f] text-white font-semibold disabled:opacity-50">
                {savingParticipant ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Participants Modal (Mixed Staff + Students; NO Staff PII fields!) */}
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

            <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap gap-3">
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
              {addMode !== 'MANUAL' && (
                <select
                  value={addRole}
                  onChange={(e) => setAddRole(e.target.value as DelegateRole)}
                  className="mb-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold"
                >
                  {(Object.keys(DELEGATE_ROLE_META) as DelegateRole[]).map((rk) => (
                    <option key={rk} value={rk}>
                      Vai trò: {DELEGATE_ROLE_META[rk].short}
                    </option>
                  ))}
                </select>
              )}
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
                        const staff = isStaffType(c.personType);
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
                            handleAddParticipants({ allStaff: true, delegateRole: addRole });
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
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Vai trò đại biểu</label>
                    <select
                      value={manualForm.delegateRole}
                      onChange={(e) => setManualForm({ ...manualForm, delegateRole: e.target.value as DelegateRole })}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    >
                      {(Object.keys(DELEGATE_ROLE_META) as DelegateRole[]).map((rk) => (
                        <option key={rk} value={rk}>
                          {DELEGATE_ROLE_META[rk].label}
                        </option>
                      ))}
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
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Ghi chú</label>
                    <input
                      value={manualForm.notes}
                      onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                      placeholder="Tùy chọn..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                  {manualForm.personType === 'SINH_VIEN' && (
                    <>
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Email (SV)</label>
                        <input
                          value={manualForm.email}
                          onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Số điện thoại (SV)</label>
                        <input
                          value={manualForm.phone}
                          onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono"
                        />
                      </div>
                    </>
                  )}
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
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Giờ bắt đầu</label>
                  <input
                    type="time"
                    value={editForm.startTime}
                    onChange={(e) => setEditForm({ ...editForm, startTime: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Giờ kết thúc</label>
                  <input
                    type="time"
                    value={editForm.endTime}
                    onChange={(e) => setEditForm({ ...editForm, endTime: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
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
                  rows={2}
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5"
                />
              </div>
              <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
                <div className="font-bold">Cài đặt trình chiếu &amp; vận hành</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Lời chào Màn hình Live</label>
                    <input
                      value={editForm.welcomeTitle}
                      onChange={(e) => setEditForm({ ...editForm, welcomeTitle: e.target.value })}
                      placeholder="Chào mừng đại biểu tham dự Hội nghị"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Nhãn khu vực Sân khấu</label>
                    <input
                      value={editForm.stageLabel}
                      onChange={(e) => setEditForm({ ...editForm, stageLabel: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.enablePublicSeatLookup}
                      onChange={(e) => setEditForm({ ...editForm, enablePublicSeatLookup: e.target.checked })}
                    />
                    <span>Bật tra cứu vị trí ngồi công khai</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.trackMaterials}
                      onChange={(e) => setEditForm({ ...editForm, trackMaterials: e.target.checked })}
                    />
                    <span>Theo dõi nhận tài liệu / quà</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.showLookupQrOnLive}
                      onChange={(e) => setEditForm({ ...editForm, showLookupQrOnLive: e.target.checked })}
                    />
                    <span>Hiện mã QR tra cứu trên Màn hình Live</span>
                  </label>
                </div>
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

      {/* Printable Delegate Badges / Seat Cards Modal */}
      {printOpen && (
        <ConferenceBadgePrintModal
          conference={conference}
          participants={filteredParticipants}
          preselectedIds={selectedRowIds}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
