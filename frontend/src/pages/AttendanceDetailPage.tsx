import React, { useEffect, useState, useRef } from 'react';
import { useParams, useOutletContext } from 'react-router-dom';
import {
  RefreshCw,
  Nfc,
  QrCode,
  Keyboard,
  Volume2,
  VolumeX,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  StopCircle,
  PlayCircle,
  Search,
  LogIn,
  LogOut,
  Lock,
  Unlock,
  Clock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import NfcHardwareBar from '../components/NfcHardwareBar';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { looksLikeQrPayload } from '../services/nfcHardware';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateTimeVN, playBeep, vnLabel } from '../utils/format';
import { toast } from 'sonner';

interface SummaryRow {
  studentId: string;
  studentNo: string;
  fullName: string;
  department: string | null;
  cohort: string | null;
  checkInRecordId: string | null;
  checkInTime: string | null;
  checkInMethod: string | null;
  checkOutRecordId: string | null;
  checkOutTime: string | null;
  checkOutMethod: string | null;
  durationMinutes: number | null;
  status: 'COMPLETED' | 'MISSING_CHECK_OUT' | 'MISSING_CHECK_IN';
  approvedVolunteer: boolean;
}

interface SummaryStats {
  totalStudents: number;
  checkedInCount: number;
  checkedOutCount: number;
  completedCount: number;
  missingCheckOutCount: number;
}

export default function AttendanceDetailPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isDelegatedStudent = Boolean(outlet?.isDelegatedStudent);
  const canDeleteRecords = !isDelegatedStudent;
  const { id } = useParams<{ id: string }>();
  const activeSessionIdRef = useRef<string | undefined>(id);
  activeSessionIdRef.current = id;
  const [session, setSession] = useState<any>(null);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');
  const [records, setRecords] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsLimit, setRecordsLimit] = useState(10);
  const [recordsTotalPages, setRecordsTotalPages] = useState(1);
  const [summaryRows, setSummaryRows] = useState<SummaryRow[]>([]);
  const [summaryPage, setSummaryPage] = useState(1);
  const [summaryLimit, setSummaryLimit] = useState(10);
  const [stats, setStats] = useState<SummaryStats>({
    totalStudents: 0,
    checkedInCount: 0,
    checkedOutCount: 0,
    completedCount: 0,
    missingCheckOutCount: 0,
  });

  const [viewMode, setViewMode] = useState<'SUMMARY' | 'LOGS'>('SUMMARY');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'MISSING_CHECK_OUT'>('ALL');
  const [search, setSearch] = useState('');

  const [tab, setTab] = useState<'NFC' | 'QR' | 'MANUAL'>('NFC');
  const [inputVal, setInputVal] = useState('');
  const [scanning, setScanning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [lastResult, setLastResult] = useState<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ val: string; roundId: string; ts: number }>({ val: '', roundId: '', ts: 0 });

  const loadSession = async (resetRound = false) => {
    const targetId = id;
    if (!targetId) return;
    try {
      const res = await api.get(`/attendance/sessions/${targetId}`);
      if (activeSessionIdRef.current !== targetId) return;
      setSession(res.data);
      const rounds = res.data?.rounds || [];
      if (rounds.length > 0) {
        const openRound = rounds.find((r: any) => r.status === 'OPEN') || rounds[0];
        setSelectedRoundId((prev) => {
          if (resetRound || !prev || !rounds.some((r: any) => r.id === prev)) {
            return openRound.id;
          }
          return prev;
        });
      } else {
        setSelectedRoundId('');
      }
    } catch (err: any) {
      if (activeSessionIdRef.current !== targetId) return;
      toast.error(err?.message || 'Không thể tải thông tin buổi điểm danh');
    }
  };

  const loadRecordsRef = useRef<() => void>(() => {});

  const loadRecords = async (pageOverride?: number, limitOverride?: number) => {
    const targetId = id;
    if (!targetId) return;
    const p = pageOverride ?? recordsPage;
    const lim = limitOverride ?? recordsLimit;
    const recQs = new URLSearchParams({
      page: String(p),
      limit: String(lim),
      ...(search ? { search } : {}),
    });
    const sumQs = new URLSearchParams({
      ...(search ? { search } : {}),
    });
    try {
      const [recRes, sumRes] = await Promise.all([
        api.get(`/attendance/sessions/${targetId}/records?${recQs}`),
        api.get(`/attendance/sessions/${targetId}/summary?${sumQs}`),
      ]);
      if (activeSessionIdRef.current !== targetId) return;
      setRecords(recRes.data || []);
      setTotalRecords(recRes.pagination?.total || 0);
      setRecordsTotalPages(Math.max(1, recRes.pagination?.totalPages || 1));
      setSummaryRows(sumRes.data || []);
      if (sumRes.stats) setStats(sumRes.stats);
    } catch (err: any) {
      if (activeSessionIdRef.current !== targetId) return;
      toast.error(err?.message || 'Không thể tải dữ liệu điểm danh');
    }
  };

  loadRecordsRef.current = () => {
    loadRecords();
  };

  useEffect(() => {
    setSession(null);
    setSelectedRoundId('');
    setRecordsPage(1);
    setSummaryPage(1);
    void loadSession(true);
  }, [id]);

  useEffect(() => {
    setRecordsPage(1);
    setSummaryPage(1);
  }, [search]);

  useEffect(() => {
    setSummaryPage(1);
  }, [statusFilter, summaryLimit]);

  useEffect(() => {
    loadRecords();
  }, [id, search, recordsPage, recordsLimit]);

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    socket.emit('join:session', id);
    const onCreated = (payload: any) => {
      if (payload?.sessionId === id) {
        loadRecordsRef.current();
      }
    };
    socket.on('attendance:created', onCreated);
    return () => {
      socket.emit('leave:session', id);
      socket.off('attendance:created', onCreated);
    };
  }, [id]);

  const isSingleRound =
    session?.sessionType === 'SINGLE_ROUND' ||
    session?.sessionType === 'FREE' ||
    (session?.rounds?.length ?? 0) <= 1;

  const activeRound = session?.rounds?.find((r: any) => r.id === selectedRoundId) || session?.rounds?.[0] || null;
  const isRoundCheckOut = (r: any) => {
    if (!r) return false;
    const rt = (r.roundType || '').toUpperCase();
    return rt === 'CHECK_OUT' || r.roundNumber === 2 || String(r.roundName || '').toLowerCase().includes('cuối ca');
  };

  const submitScan = async (mode: 'NFC' | 'QR' | 'MANUAL', value: string, overrideRoundId?: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const targetRound = overrideRoundId || selectedRoundId;

    const now = Date.now();
    if (lastScanRef.current.val === trimmed && lastScanRef.current.roundId === targetRound && now - lastScanRef.current.ts < 2500) {
      return;
    }
    lastScanRef.current = { val: trimmed, roundId: targetRound, ts: now };

    setScanning(true);
    try {
      const endpoint = mode === 'NFC' ? '/scan/nfc' : mode === 'QR' ? '/scan/qr' : '/scan/student-no';
      const bodyKey = mode === 'NFC' ? 'uid' : mode === 'QR' ? 'qr' : 'studentNo';
      const res = await api.post(endpoint, {
        [bodyKey]: trimmed,
        sessionId: id,
        roundId: targetRound || undefined,
        platform: 'WEB',
      });
      setLastResult(res);
      if (soundEnabled) playBeep(res.attendance?.status === 'DUPLICATE' ? 'warning' : 'success');
      if (res.status === 'RFID_REPLACED') {
        toast.success('Đã tự động thay thế RFID cũ bằng RFID mới!');
      } else if (res.status === 'RFID_REGISTERED') {
        toast.success('Đã tự động bổ sung RFID mới cho sinh viên!');
      } else if (res.attendance?.status === 'DUPLICATE') {
        toast.warning(res.message || 'Sinh viên đã điểm danh lượt này');
      } else {
        toast.success(res.message || 'Điểm danh thành công');
      }
      loadRecords();
    } catch (err: any) {
      setLastResult({ success: false, message: err?.message || 'Không thể ghi nhận điểm danh' });
      if (soundEnabled) playBeep('error');
      toast.error(err?.message || 'Lỗi khi quét');
    } finally {
      setScanning(false);
      setInputVal('');
      inputRef.current?.focus();
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveMode = tab !== 'QR' && looksLikeQrPayload(inputVal) ? 'QR' : tab;
    submitScan(effectiveMode, inputVal);
  };

  const toggleSessionStatus = async () => {
    if (!session) return;
    const action = session.status === 'OPEN' ? 'close' : 'reopen';
    try {
      await api.post(`/attendance/sessions/${session.id}/${action}`);
      toast.success(action === 'close' ? 'Đã kết thúc buổi điểm danh' : 'Đã mở lại buổi điểm danh');
      await loadSession();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật trạng thái buổi điểm danh');
    }
  };

  const toggleRoundStatus = async (round: any, e: React.MouseEvent) => {
    e.stopPropagation();
    const action = round.status === 'OPEN' ? 'close' : 'open';
    try {
      await api.post(`/attendance/rounds/${round.id}/${action}`);
      toast.success(action === 'close' ? `Đã đóng lượt "${round.roundName}"` : `Đã mở lượt "${round.roundName}"`);
      await loadSession();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật trạng thái lượt điểm danh');
    }
  };

  const handleExport = () => {
    window.open(`/api/attendance/sessions/${id}/export`, '_blank');
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!window.confirm('Xác nhận xóa bản ghi điểm danh này?')) return;
    try {
      await api.delete(`/attendance/records/${recordId}`);
      toast.success('Đã xóa bản ghi');
      await loadRecords();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa bản ghi điểm danh');
    }
  };

  const handleDeleteStudentInSession = async (row: any) => {
    const label = `${row.fullName || ''} (${row.studentNo || ''})`.trim();
    if (!window.confirm(`Xác nhận xóa toàn bộ lượt điểm danh của sinh viên ${label} khỏi buổi này?`)) return;
    const studentRecs = records.filter(
      (r: any) => r.studentId === row.studentId || r.student?.studentNo === row.studentNo
    );
    const idsToDelete: string[] = [];
    if (row.checkInRecordId) idsToDelete.push(row.checkInRecordId);
    if (row.checkOutRecordId) idsToDelete.push(row.checkOutRecordId);
    for (const r of studentRecs) {
      if (r.id && !idsToDelete.includes(r.id)) idsToDelete.push(r.id);
    }
    if (idsToDelete.length === 0) {
      toast.error('Không tìm thấy bản ghi điểm danh để xóa');
      return;
    }
    try {
      await Promise.all(idsToDelete.map((rid) => api.delete(`/attendance/records/${rid}`)));
      toast.success(`Đã xóa sinh viên ${label} khỏi buổi điểm danh`);
      loadRecords();
    } catch {
      toast.error('Không thể xóa bản ghi điểm danh');
    }
  };

  const checkInRound = session?.rounds?.find((r: any) => !isRoundCheckOut(r));
  const checkOutRound = session?.rounds?.find((r: any) => isRoundCheckOut(r));

  const filteredSummary = summaryRows.filter((r) => {
    if (statusFilter === 'COMPLETED') return r.status === 'COMPLETED';
    if (statusFilter === 'MISSING_CHECK_OUT') return r.status === 'MISSING_CHECK_OUT';
    return true;
  });

  const summaryTotalPages = Math.max(1, Math.ceil(filteredSummary.length / summaryLimit));
  const safeSummaryPage = Math.min(summaryPage, summaryTotalPages);
  const paginatedSummary = filteredSummary.slice(
    (safeSummaryPage - 1) * summaryLimit,
    safeSummaryPage * summaryLimit
  );

  const getPageNumbers = (current: number, total: number): (number | '...')[] => {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages: (number | '...')[] = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) pages.push('...');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < total - 1) pages.push('...');
    pages.push(total);
    return pages;
  };

  const renderPagination = (
    currentPage: number,
    totalPages: number,
    totalItems: number,
    limit: number,
    onPageChange: (p: number) => void,
    onLimitChange: (l: number) => void,
    unitLabel: string
  ) => {
    if (totalItems === 0) return null;
    const from = (currentPage - 1) * limit + 1;
    const to = Math.min(totalItems, currentPage * limit);
    return (
      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Hiển thị <strong className="text-slate-900 dark:text-white">{from}–{to}</strong> /{' '}
            <strong className="text-slate-900 dark:text-white">{totalItems}</strong> {unitLabel}
          </span>
          <label className="inline-flex items-center gap-1.5">
            <span>Mỗi trang:</span>
            <select
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value={10}>10</option>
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
            disabled={currentPage <= 1}
            onClick={() => onPageChange(1)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Trang đầu"
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Trang trước"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          {getPageNumbers(currentPage, totalPages).map((item, i) =>
            item === '...' ? (
              <span key={`dots-${i}`} className="px-2 py-1 text-slate-400">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                className={`min-w-[28px] px-2 py-1 rounded-lg font-semibold transition ${
                  item === currentPage
                    ? 'bg-[#1e3a5f] text-white'
                    : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {item}
              </button>
            )
          )}

          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Trang sau"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(totalPages)}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
            title="Trang cuối"
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const formatTimeOnly = (iso: string | null) => {
    if (!iso) return '—';
    const full = formatDateTimeVN(iso);
    return full.split(' ')[1] || full;
  };

  return (
    <div className="space-y-3">
      {/* Top Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs text-slate-400">
            Điểm danh / {isSingleRound ? 'Chế độ 1 lượt' : 'Chế độ Đầu ca & Cuối ca'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 mt-1">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">{session?.name || 'Đang tải...'}</h1>
            {session && (
              <>
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                    isSingleRound
                      ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                      : 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                  }`}
                >
                  {isSingleRound ? 'Điểm danh 1 lượt' : 'Đầu ca & Cuối ca'}
                </span>
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                    session.status === 'OPEN'
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {session.status === 'OPEN' ? 'Đang mở' : 'Đã kết thúc'}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={toggleSessionStatus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold"
          >
            {session?.status === 'OPEN' ? <StopCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
            {session?.status === 'OPEN' ? 'Kết thúc buổi' : 'Mở lại buổi'}
          </button>
        </div>
      </div>

      {/* Live KPI Strip — adapts cleanly to Single-round vs Check-in/Check-out */}
      {isSingleRound ? (
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-emerald-200 dark:border-emerald-900 px-4 py-3">
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Đã điểm danh (1 lượt)</div>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">{stats.completedCount || totalRecords}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500">Chế độ buổi</div>
            <div className="text-base font-bold text-[#1e3a5f] dark:text-sky-400 mt-1">Điểm danh 1 lượt duy nhất</div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500">Đầu ca (Vào)</div>
            <div className="text-2xl font-semibold text-[#1e3a5f] dark:text-sky-400 mt-0.5 tabular-nums">{stats.checkedInCount}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500">Cuối ca (Ra)</div>
            <div className="text-2xl font-semibold text-slate-800 dark:text-slate-200 mt-0.5 tabular-nums">{stats.checkedOutCount}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Đủ Đầu &amp; Cuối ca</div>
            <div className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">{stats.completedCount}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3">
            <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">Chưa điểm danh ra</div>
            <div className="text-2xl font-semibold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">{stats.missingCheckOutCount}</div>
          </div>
        </div>
      )}

      {/* 2-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Round Mode Switcher (only for CHECK_IN_OUT) + Scanner */}
        <div className="lg:col-span-4 space-y-3.5 lg:sticky lg:top-0">
          {!isSingleRound && session?.rounds?.length > 1 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">Chọn lượt đang quét</div>
              <div className="grid grid-cols-1 gap-2">
                {session.rounds.map((r: any) => {
                  const active = r.id === selectedRoundId;
                  const out = isRoundCheckOut(r);
                  const closed = r.status !== 'OPEN';
                  return (
                    <div
                      key={r.id}
                      onClick={() => {
                        setSelectedRoundId(r.id);
                        inputRef.current?.focus();
                      }}
                      className={`cursor-pointer rounded-xl border-2 px-3.5 py-2.5 flex items-center justify-between gap-2 transition ${
                        active
                          ? out
                            ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/40'
                            : 'border-[#1e3a5f] bg-blue-50/70 dark:bg-sky-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                            out ? 'bg-indigo-600 text-white' : 'bg-[#1e3a5f] text-white'
                          }`}
                        >
                          {out ? <LogOut className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{r.roundName}</div>
                          <div className="text-[11px] text-slate-500">
                            {closed ? 'Đã đóng lượt' : active ? 'Đang chọn để quét' : 'Đang mở'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => toggleRoundStatus(r, e)}
                        className={`p-1.5 rounded-lg border text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 transition ${
                          closed
                            ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                            : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                        }`}
                        title={closed ? 'Mở lại lượt này' : 'Đóng lượt này'}
                      >
                        {closed ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Card Quét QR / NFC / MSSV */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quét điểm danh</h2>
                {activeRound && (
                  <div className={`text-[11px] font-semibold mt-0.5 ${isRoundCheckOut(activeRound) ? 'text-indigo-600 dark:text-indigo-400' : 'text-[#1e3a5f] dark:text-sky-400'}`}>
                    Đang ghi nhận: {activeRound.roundName}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setSoundEnabled((s) => !s)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Bật/tắt âm thanh"
                >
                  {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                </button>
                <button
                  onClick={() => {
                    setInputVal('');
                    setLastResult(null);
                    loadRecords();
                    inputRef.current?.focus();
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Làm mới"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-3">
              {(
                [
                  { id: 'NFC', label: 'NFC/RFID', icon: Nfc },
                  { id: 'QR', label: 'QR Code', icon: QrCode },
                  { id: 'MANUAL', label: 'MSSV', icon: Keyboard },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTab(t.id);
                      inputRef.current?.focus();
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition ${
                      tab === t.id
                        ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] dark:text-sky-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-3">
              <input
                ref={inputRef}
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder={
                  tab === 'NFC'
                    ? 'Đưa thẻ NFC hoặc nhập UID...'
                    : tab === 'QR'
                    ? 'Quét QR USB hoặc dán nội dung QR...'
                    : 'Nhập MSSV...'
                }
                autoFocus
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:border-[#1e3a5f] outline-none"
              />
              <button
                type="submit"
                disabled={scanning || !inputVal.trim()}
                className="w-full py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-sm font-semibold disabled:opacity-50 transition"
              >
                {scanning ? 'Đang xử lý...' : 'Xác nhận điểm danh'}
              </button>
            </form>

            <div className="mt-3">
              <NfcHardwareBar
                sessionId={id}
                roundId={selectedRoundId}
                onUid={(uid) => submitScan('NFC', uid)}
                onQr={(qr) => submitScan('QR', qr)}
                compact
              />
            </div>
          </div>

          {/* Card Kết quả vừa quét */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Kết quả vừa quét</h2>
            {!lastResult ? (
              <div className="py-6 text-center text-xs text-slate-400">
                Sẵn sàng quét thẻ NFC, đầu đọc ACR1252 hoặc nhập MSSV
              </div>
            ) : !lastResult.success ? (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Không thể ghi nhận</div>
                  <div className="mt-0.5">{lastResult.message}</div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">{lastResult.message}</div>
                    {lastResult.rfidChange && (
                      <div className="mt-1 text-[11px]">
                        RFID mới: <code className="font-mono font-bold">{lastResult.rfidChange.newRfid || lastResult.rfidChange.newRfidMasked}</code>
                      </div>
                    )}
                  </div>
                </div>
                <div className="space-y-1.5 divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500">Họ và tên</span>
                    <span className="font-bold text-slate-900 dark:text-white">{lastResult.student?.fullName}</span>
                  </div>
                  <div className="flex justify-between pt-1.5">
                    <span className="text-slate-500">MSSV</span>
                    <span className="font-mono font-semibold">{lastResult.student?.studentNo}</span>
                  </div>
                  <div className="flex justify-between pt-1.5">
                    <span className="text-slate-500">Đơn vị</span>
                    <span>{lastResult.student?.department || '—'}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Paired Summary Table + Raw Logs Tab */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            {isSingleRound ? (
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Danh sách đã điểm danh ({totalRecords})
              </h2>
            ) : (
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  onClick={() => setViewMode('SUMMARY')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    viewMode === 'SUMMARY' ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] dark:text-sky-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Tổng hợp Đầu / Cuối ca ({summaryRows.length})
                </button>
                <button
                  onClick={() => setViewMode('LOGS')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    viewMode === 'LOGS' ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] dark:text-sky-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Nhật ký lượt quét ({totalRecords})
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm MSSV / Họ tên..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <button
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Xuất Excel
              </button>
            </div>
          </div>

          {!isSingleRound && viewMode === 'SUMMARY' && (
            <>
              <div className="flex flex-wrap gap-1.5 mb-3 text-xs">
                {(
                  [
                    ['ALL', `Tất cả (${summaryRows.length})`],
                    ['COMPLETED', `Đủ Đầu & Cuối ca (${stats.completedCount})`],
                    ['MISSING_CHECK_OUT', `Thiếu Cuối ca (${stats.missingCheckOutCount})`],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setStatusFilter(k)}
                    className={`px-3 py-1 rounded-full border font-semibold transition ${
                      statusFilter === k
                        ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                      <th className="py-2 px-2.5">STT</th>
                      <th className="py-2 px-2.5">Sinh viên</th>
                      <th className="py-2 px-2.5">Đầu ca (Vào)</th>
                      <th className="py-2 px-2.5">Cuối ca (Ra)</th>
                      <th className="py-2 px-2.5">Trạng thái</th>
                      <th className="py-2 px-2.5 text-right">Thao tác nhanh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginatedSummary.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-400">
                          Chưa có dữ liệu điểm danh phù hợp
                        </td>
                      </tr>
                    ) : (
                      paginatedSummary.map((row, idx) => (
                        <tr key={row.studentId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-2.5 text-slate-500 dark:text-slate-400 tabular-nums">
                            {(safeSummaryPage - 1) * summaryLimit + idx + 1}
                          </td>
                          <td className="py-2 px-2.5">
                            <div className="font-semibold text-slate-900 dark:text-white leading-tight">{row.fullName}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono leading-tight">
                              {row.studentNo} {row.department ? `• ${row.department}` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-2.5 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {row.checkInTime ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <Clock className="w-3 h-3" /> {formatTimeOnly(row.checkInTime)}
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 font-medium">Chưa vào</span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {row.checkOutTime ? (
                              <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-400 font-semibold">
                                <Clock className="w-3 h-3" /> {formatTimeOnly(row.checkOutTime)}
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 font-medium">Chưa ra</span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {row.status === 'COMPLETED' ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                                Đủ Vào &amp; Ra {row.durationMinutes !== null ? `(${row.durationMinutes}p)` : ''}
                              </span>
                            ) : row.status === 'MISSING_CHECK_IN' ? (
                              <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-300 font-semibold text-[11px]">
                                Thiếu Đầu ca
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[11px]">
                                Thiếu Cuối ca
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {row.status === 'MISSING_CHECK_OUT' && checkOutRound && session?.status === 'OPEN' && (
                                <button
                                  type="button"
                                  onClick={() => submitScan('MANUAL', row.studentNo, checkOutRound.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#1e3a5f] hover:text-white font-medium transition"
                                >
                                  <LogOut className="w-3 h-3" /> Điểm danh ra
                                </button>
                              )}
                              {row.status === 'MISSING_CHECK_IN' && checkInRound && session?.status === 'OPEN' && (
                                <button
                                  type="button"
                                  onClick={() => submitScan('MANUAL', row.studentNo, checkInRound.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#1e3a5f] dark:text-sky-400 hover:bg-[#1e3a5f] hover:text-white font-medium transition"
                                >
                                  <LogIn className="w-3 h-3" /> Điểm danh vào
                                </button>
                              )}
                              {canDeleteRecords && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStudentInSession(row)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium transition"
                                  title="Xóa sinh viên khỏi buổi điểm danh"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Xóa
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
              {renderPagination(
                safeSummaryPage,
                summaryTotalPages,
                filteredSummary.length,
                summaryLimit,
                (p) => setSummaryPage(p),
                (l) => {
                  setSummaryLimit(l);
                  setSummaryPage(1);
                },
                'sinh viên'
              )}
            </>
          )}

          {(isSingleRound || viewMode === 'LOGS') && (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                      <th className="py-2 px-2.5">STT</th>
                      <th className="py-2 px-2.5">MSSV</th>
                      <th className="py-2 px-2.5">Họ tên</th>
                      <th className="py-2 px-2.5">Đơn vị</th>
                      <th className="py-2 px-2.5">Phương thức</th>
                      <th className="py-2 px-2.5">Lượt</th>
                      <th className="py-2 px-2.5">Thời gian</th>
                      {canDeleteRecords && <th className="py-2 px-2.5 text-right">Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {records.length === 0 ? (
                      <tr>
                        <td colSpan={canDeleteRecords ? 8 : 7} className="py-10 text-center text-slate-400">
                          Chưa có sinh viên nào điểm danh trong buổi này
                        </td>
                      </tr>
                    ) : (
                      records.map((r, idx) => (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-2.5 text-slate-500 dark:text-slate-400 tabular-nums">
                            {(recordsPage - 1) * recordsLimit + idx + 1}
                          </td>
                          <td className="py-2 px-2.5 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {r.student?.studentNo}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-slate-900 dark:text-white">
                            {r.student?.fullName}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300">
                            {r.student?.department || '—'}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                              {vnLabel(r.scanType)}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{r.round?.roundName}</td>
                          <td className="py-2 px-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(r.attendanceTime)}</td>
                          {canDeleteRecords && (
                            <td className="py-2 px-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteRecord(r.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                title="Xóa bản ghi"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {renderPagination(
                recordsPage,
                recordsTotalPages,
                totalRecords,
                recordsLimit,
                (p) => setRecordsPage(p),
                (l) => {
                  setRecordsLimit(l);
                  setRecordsPage(1);
                },
                'lượt quét'
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
