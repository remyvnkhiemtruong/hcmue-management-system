import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Armchair,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Grid2x2,
  List,
  Printer,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

const isStaffRecord = (p: any) => p?.student?.personType === 'CAN_BO' || p?.student?.personType === 'GIANG_VIEN_CBNV';

function rowLetterToIndex(letter: string): number {
  const clean = letter.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    idx = idx * 26 + (clean.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function indexToRowLetter(idx: number): string {
  let n = Math.max(0, idx);
  let res = '';
  do {
    res = String.fromCharCode(65 + (n % 26)) + res;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return res;
}

export default function ConferenceSeatsPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [conference, setConference] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'MAP' | 'LIST'>('MAP');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [filterMode, setFilterMode] = useState<'ALL' | 'ASSIGNED' | 'UNASSIGNED' | 'CHECKED_IN'>('ALL');

  // Local draft values (keyed by participantId)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  // Interactive Seat Detail / Action Modal
  const [activeSeatP, setActiveSeatP] = useState<any>(null);
  const [modalSeatCode, setModalSeatCode] = useState('');
  const [swapTargetId, setSwapTargetId] = useState('');
  const [modalBusy, setModalBusy] = useState(false);

  // Auto-assign modal (supports mixed Staff / Student zones!)
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoMode, setAutoMode] = useState<'ROWS' | 'PREFIX'>('ROWS');
  const [startRowLetter, setStartRowLetter] = useState('A');
  const [autoPrefix, setAutoPrefix] = useState('VIP-');
  const [seatsPerRow, setSeatsPerRow] = useState(12);
  const [startNum, setStartNum] = useState(1);
  const [autoTargetType, setAutoTargetType] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [sortOrder, setSortOrder] = useState<'STAFF_FIRST' | 'DEPT_NAME' | 'NAME' | 'CODE'>('STAFF_FIRST');
  const [autoAssigning, setAutoAssigning] = useState(false);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [c, p] = await Promise.all([
        api.get(`/conferences/${id}`),
        api.get(`/conferences/${id}/participants`),
      ]);
      setConference(c.data);
      const list = p.data || [];
      setParticipants(list);
      setDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const item of list) {
          next[item.id] = silent && prev[item.id] !== undefined ? prev[item.id] : item.seatCode || '';
        }
        return next;
      });
      setActiveSeatP((prev: any) => (prev ? list.find((x: any) => x.id === prev.id) || null : null));
    } catch (e: any) {
      if (!silent) toast.error(e.message || 'Không thể tải sơ đồ ghế');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const socket = getSocket();
    const refresh = (payload: any) => {
      if (!payload?.conferenceId || payload.conferenceId === id) load(true);
    };
    const onDeleted = (payload: any) => {
      if (payload?.conferenceId === id) {
        toast.warning('Hội nghị này đã bị xóa');
        navigate('/admin/conferences');
      }
    };
    const evs = [
      'conference:seats_updated',
      'conference:participants_updated',
      'conference:participant_checked_in',
      'conference:participant_checkin_cancelled',
    ];
    evs.forEach((ev) => socket.on(ev, refresh));
    socket.on('conference:deleted', onDeleted);
    return () => {
      evs.forEach((ev) => socket.off(ev, refresh));
      socket.off('conference:deleted', onDeleted);
    };
  }, [id, navigate]);

  const dirtyList = useMemo(() => {
    return participants
      .filter((p) => {
        const orig = (p.seatCode || '').trim().toUpperCase();
        const cur = (drafts[p.id] ?? orig).trim().toUpperCase();
        return orig !== cur;
      })
      .map((p) => ({
        participantId: p.id,
        seatCode: (drafts[p.id] ?? '').trim().toUpperCase() || null,
      }));
  }, [participants, drafts]);

  const duplicateSeats = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of participants) {
      const code = (drafts[p.id] ?? p.seatCode ?? '').trim().toUpperCase();
      if (!code) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([k]) => k));
  }, [participants, drafts]);

  const openSeatModal = (p: any) => {
    setActiveSeatP(p);
    setModalSeatCode(p.seatCode || '');
    setSwapTargetId('');
  };

  const saveSingle = async (participantId: string, explicitSeat?: string) => {
    const p = participants.find((x) => x.id === participantId);
    if (!p) return;
    const orig = (p.seatCode || '').trim().toUpperCase();
    const cur = (explicitSeat !== undefined ? explicitSeat : drafts[participantId] ?? orig).trim().toUpperCase();
    if (orig === cur) return;
    setSavingId(participantId);
    try {
      await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode: cur || null });
      setParticipants((prev) => prev.map((x) => (x.id === participantId ? { ...x, seatCode: cur || null } : x)));
      setDrafts((prev) => ({ ...prev, [participantId]: cur }));
      toast.success(cur ? `Đã gán ghế ${cur}` : 'Đã bỏ gán ghế');
    } catch (e: any) {
      toast.error(e.message || 'Không thể lưu vị trí ghế');
    } finally {
      setSavingId(null);
    }
  };

  const handleModalSaveSeat = async () => {
    if (!activeSeatP || modalBusy) return;
    setModalBusy(true);
    try {
      await saveSingle(activeSeatP.id, modalSeatCode);
      setActiveSeatP(null);
    } finally {
      setModalBusy(false);
    }
  };

  const handleModalSwap = async () => {
    if (!activeSeatP || !swapTargetId || modalBusy) return;
    setModalBusy(true);
    try {
      await api.post(`/conferences/${id}/seats/swap`, {
        participantIdA: activeSeatP.id,
        participantIdB: swapTargetId,
      });
      toast.success('Đã hoán đổi vị trí ghế thành công');
      setActiveSeatP(null);
      await load();
    } catch (e: any) {
      toast.error(e.message || 'Không thể hoán đổi ghế');
    } finally {
      setModalBusy(false);
    }
  };

  const handleModalToggleCheckIn = async () => {
    if (!activeSeatP || modalBusy) return;
    setModalBusy(true);
    try {
      if (activeSeatP.checkedInAt) {
        await api.delete(`/conferences/${id}/participants/${activeSeatP.id}/check-in`);
        toast.info('Đã hủy điểm danh');
      } else {
        await api.post(`/conferences/${id}/participants/${activeSeatP.id}/check-in`);
        toast.success('Đã điểm danh đại biểu');
      }
      await load();
    } catch (e: any) {
      toast.error(e.message || 'Không thể cập nhật điểm danh');
    } finally {
      setModalBusy(false);
    }
  };

  const saveAllDirty = async () => {
    if (dirtyList.length === 0 || savingAll) return;
    setSavingAll(true);
    try {
      await api.post(`/conferences/${id}/seats/bulk`, { assignments: dirtyList });
      toast.success(`Đã lưu ${dirtyList.length} vị trí ghế`);
      await load();
    } catch (e: any) {
      toast.error(e.message || 'Không thể lưu hàng loạt');
    } finally {
      setSavingAll(false);
    }
  };

  const clearAllSeats = async () => {
    const assigned = participants.filter((p) => Boolean(p.seatCode));
    if (assigned.length === 0) return;
    if (!window.confirm(`Xác nhận xóa toàn bộ ${assigned.length} mã ghế đã gán trong Hội nghị này?`)) return;
    setSavingAll(true);
    try {
      await api.post(`/conferences/${id}/seats/bulk`, {
        assignments: assigned.map((p) => ({ participantId: p.id, seatCode: null })),
      });
      toast.success('Đã xóa toàn bộ phân bổ ghế');
      await load();
    } catch (e: any) {
      toast.error(e.message || 'Không thể xóa phân bổ ghế');
    } finally {
      setSavingAll(false);
    }
  };

  const computeAutoAssignments = () => {
    const targets = participants
      .filter((p) => {
        if (autoTargetType === 'CAN_BO' && !isStaffRecord(p)) return false;
        if (autoTargetType === 'SINH_VIEN' && isStaffRecord(p)) return false;
        if (onlyUnassigned && p.seatCode && p.seatCode.trim()) return false;
        return true;
      })
      .slice()
      .sort((a, b) => {
        const staffA = isStaffRecord(a) ? 0 : 1;
        const staffB = isStaffRecord(b) ? 0 : 1;
        const nameA = a.fullNameSnapshot || a.student?.fullName || '';
        const nameB = b.fullNameSnapshot || b.student?.fullName || '';
        const deptA = a.departmentSnapshot || a.student?.department || '';
        const deptB = b.departmentSnapshot || b.student?.department || '';
        const codeA = a.employeeCodeSnapshot || a.student?.studentNo || '';
        const codeB = b.employeeCodeSnapshot || b.student?.studentNo || '';
        if (sortOrder === 'STAFF_FIRST') {
          return staffA - staffB || deptA.localeCompare(deptB, 'vi') || nameA.localeCompare(nameB, 'vi');
        }
        if (sortOrder === 'DEPT_NAME') {
          return deptA.localeCompare(deptB, 'vi') || nameA.localeCompare(nameB, 'vi');
        }
        if (sortOrder === 'NAME') return nameA.localeCompare(nameB, 'vi');
        return codeA.localeCompare(codeB, 'vi');
      });

    const targetIds = new Set(targets.map((t) => t.id));
    const usedSeats = new Set<string>(
      participants
        .filter((p) => !targetIds.has(p.id) && Boolean(p.seatCode))
        .map((p) => String(p.seatCode).trim().toUpperCase())
    );

    const out: Array<{ participantId: string; seatCode: string; fullName: string; isStaff: boolean }> = [];
    const safePerRow = Math.max(1, Math.min(200, Number(seatsPerRow) || 10));
    let seq = Math.max(1, Number(startNum) || 1);
    let rowIdx = rowLetterToIndex(startRowLetter);
    let colIdx = 1;

    const nextCandidate = () => {
      if (autoMode === 'ROWS') {
        const label = `${indexToRowLetter(rowIdx)}${String(colIdx).padStart(2, '0')}`;
        colIdx++;
        if (colIdx > safePerRow) {
          colIdx = 1;
          rowIdx++;
        }
        return label;
      }
      const label = `${(autoPrefix.trim() || 'G').toUpperCase()}${String(seq).padStart(2, '0')}`;
      seq++;
      return label;
    };

    for (const p of targets) {
      let code = nextCandidate();
      while (usedSeats.has(code)) code = nextCandidate();
      usedSeats.add(code);
      out.push({
        participantId: p.id,
        seatCode: code,
        fullName: p.fullNameSnapshot || p.student?.fullName || '',
        isStaff: isStaffRecord(p),
      });
    }
    return out;
  };

  const applyAutoAssign = async () => {
    const plan = computeAutoAssignments();
    if (plan.length === 0) {
      toast.info('Không có đại biểu nào cần gán ghế');
      return;
    }
    setAutoAssigning(true);
    try {
      await api.post(`/conferences/${id}/seats/bulk`, {
        assignments: plan.map((x) => ({ participantId: x.participantId, seatCode: x.seatCode })),
      });
      toast.success(`Đã đánh số ghế tự động cho ${plan.length} đại biểu`);
      setAutoOpen(false);
      await load();
    } catch (e: any) {
      toast.error(e.message || 'Lỗi khi đánh số ghế tự động');
    } finally {
      setAutoAssigning(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      const seat = (drafts[p.id] ?? p.seatCode ?? '').trim();
      const staff = isStaffRecord(p);
      if (typeFilter === 'CAN_BO' && !staff) return false;
      if (typeFilter === 'SINH_VIEN' && staff) return false;
      if (filterMode === 'ASSIGNED' && !seat) return false;
      if (filterMode === 'UNASSIGNED' && seat) return false;
      if (filterMode === 'CHECKED_IN' && !p.checkedInAt) return false;
      if (!q) return true;
      const code = (p.employeeCodeSnapshot || p.student?.studentNo || '').toLowerCase();
      const name = (p.fullNameSnapshot || p.student?.fullName || '').toLowerCase();
      const dept = (p.departmentSnapshot || p.student?.department || '').toLowerCase();
      return code.includes(q) || name.includes(q) || dept.includes(q) || seat.toLowerCase().includes(q);
    });
  }, [participants, drafts, search, typeFilter, filterMode]);

  const groupedByRow = useMemo(() => {
    const groups = new Map<string, any[]>();
    const unassigned: any[] = [];
    for (const p of filtered) {
      const seat = (drafts[p.id] ?? p.seatCode ?? '').trim().toUpperCase();
      if (!seat) {
        unassigned.push(p);
        continue;
      }
      const prefixMatch = seat.match(/^([A-Z]+-?)/);
      const rowKey = prefixMatch ? prefixMatch[1].replace(/-$/, '') : 'Khác';
      const arr = groups.get(rowKey) || [];
      arr.push({ ...p, effectiveSeat: seat });
      groups.set(rowKey, arr);
    }
    const compareRows = (a: string, b: string) => {
      const aAlpha = /^[A-Z]+$/.test(a);
      const bAlpha = /^[A-Z]+$/.test(b);
      if (aAlpha && bAlpha) {
        if (a.length !== b.length) return a.length - b.length;
        return a.localeCompare(b, 'en');
      }
      return a.localeCompare(b, 'vi', { numeric: true });
    };
    const sortedGroups = Array.from(groups.entries())
      .sort(([a], [b]) => compareRows(a, b))
      .map(([rowKey, list]) => [
        rowKey,
        list.sort((x, y) => x.effectiveSeat.localeCompare(y.effectiveSeat, 'vi', { numeric: true })),
      ] as [string, any[]]);
    return { sortedGroups, unassigned };
  }, [filtered, drafts]);

  const assignedCount = participants.filter((p) => Boolean((drafts[p.id] ?? p.seatCode ?? '').trim())).length;
  const checkedInCount = participants.filter((p) => Boolean(p.checkedInAt)).length;
  const staffCount = participants.filter((p) => isStaffRecord(p)).length;
  const svCount = participants.length - staffCount;
  const autoPlan = autoOpen ? computeAutoAssignments() : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/admin/conferences/${id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400 print:hidden">
            <ArrowLeft className="h-3.5 w-3.5" /> Chi tiết Hội nghị
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
            <Armchair className="h-5 w-5 text-[#1e3a5f] dark:text-sky-400" />
            Sơ đồ vị trí ngồi {conference?.name ? `— ${conference.name}` : ''}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Bấm trực tiếp vào bất kỳ ghế nào để đổi chỗ, hoán đổi ghế hoặc điểm danh. Hỗ trợ chia khu riêng cho Cán bộ/GV (hàng đầu) và Sinh viên.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {dirtyList.length > 0 && (
            <button
              type="button"
              disabled={savingAll}
              onClick={saveAllDirty}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {savingAll ? 'Đang lưu...' : `Lưu ${dirtyList.length} thay đổi`}
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-3.5 py-2 text-xs font-semibold text-white"
          >
            <Sparkles className="h-3.5 w-3.5" /> Đánh số ghế tự động
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" /> In sơ đồ
          </button>
          <button
            type="button"
            disabled={savingAll || assignedCount === 0}
            onClick={clearAllSeats}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Xóa hết ghế
          </button>
        </div>
      </div>

      {/* Duplicate Seat Alert */}
      {duplicateSeats.size > 0 && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 print:hidden">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Cảnh báo: Phát hiện mã ghế bị trùng lặp: <strong className="font-mono">{Array.from(duplicateSeats).join(', ')}</strong>.
          </span>
        </div>
      )}

      {/* Toolbar & Legend */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('MAP')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold ${viewMode === 'MAP' ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <Grid2x2 className="h-3.5 w-3.5" /> Sơ đồ trực quan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('LIST')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold ${viewMode === 'LIST' ? 'bg-[#1e3a5f] text-white' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <List className="h-3.5 w-3.5" /> Gán ghế nhanh
            </button>
          </div>
          <div className="relative flex-1 min-w-[160px] max-w-xs">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, mã, đơn vị, ghế..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as any)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">Tất cả đối tượng</option>
            <option value="CAN_BO">Cán bộ / GV ({staffCount})</option>
            <option value="SINH_VIEN">Sinh viên ({svCount})</option>
          </select>
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as any)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">Tất cả ({participants.length})</option>
            <option value="ASSIGNED">Đã gán ghế ({assignedCount})</option>
            <option value="UNASSIGNED">Chưa gán ghế ({participants.length - assignedCount})</option>
            <option value="CHECKED_IN">Đã điểm danh ({checkedInCount})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Có mặt ({checkedInCount})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Cán bộ ({staffCount})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Sinh viên ({svCount})
          </span>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">Đang tải sơ đồ ghế…</div>
      ) : participants.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
          Hội nghị chưa có đại biểu nào. Hãy quay lại trang Chi tiết để thêm hoặc import danh sách.
        </div>
      ) : viewMode === 'MAP' ? (
        <div className="space-y-5">
          {/* Stage Indicator */}
          <div className="rounded-xl bg-gradient-to-r from-[#1e3a5f] via-slate-800 to-[#1e3a5f] py-2.5 text-center text-xs font-bold uppercase tracking-[0.2em] text-white shadow-sm">
            Sân khấu / Đoàn chủ tịch
          </div>

          {groupedByRow.sortedGroups.map(([rowKey, list]) => {
            const splitIdx = Math.ceil(list.length / 2);
            const leftWing = list.slice(0, splitIdx);
            const rightWing = list.slice(splitIdx);
            const renderCard = (p: any) => {
              const isDup = duplicateSeats.has(p.effectiveSeat);
              const staff = isStaffRecord(p);
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => openSeatModal(p)}
                  className={`text-left rounded-xl border p-2 text-xs transition hover:shadow-md hover:-translate-y-0.5 ${
                    isDup
                      ? 'border-rose-400 bg-rose-50 dark:border-rose-700 dark:bg-rose-950/40'
                      : p.checkedInAt
                      ? 'border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/40'
                      : staff
                      ? 'border-indigo-200 bg-indigo-50/40 dark:border-indigo-900/60 dark:bg-indigo-950/20'
                      : 'border-sky-200 bg-sky-50/50 dark:border-sky-900/60 dark:bg-sky-950/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-xs text-[#1e3a5f] dark:text-sky-300">{p.effectiveSeat}</span>
                    <div className="flex items-center gap-1">
                      <span className={`px-1 rounded text-[9px] font-bold ${staff ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200' : 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-200'}`}>
                        {staff ? 'CB' : 'SV'}
                      </span>
                      {p.checkedInAt && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                    </div>
                  </div>
                  <div className="mt-1 font-semibold text-slate-900 dark:text-white truncate" title={p.fullNameSnapshot || p.student?.fullName}>
                    {p.fullNameSnapshot || p.student?.fullName}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate" title={p.departmentSnapshot || p.student?.department || ''}>
                    {p.departmentSnapshot || p.student?.department || '—'}
                  </div>
                </button>
              );
            };
            return (
              <div key={rowKey} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 break-inside-avoid">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">Dãy {rowKey}</span>
                  <span className="text-slate-400">
                    {list.filter((x) => Boolean(x.checkedInAt)).length}/{list.length} có mặt
                  </span>
                </div>
                <div className="flex flex-col lg:flex-row items-stretch gap-3">
                  <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                    {leftWing.map(renderCard)}
                  </div>
                  <div className="hidden lg:flex w-8 shrink-0 flex-col items-center justify-center">
                    <div className="h-full w-px border-l border-dashed border-slate-300 dark:border-slate-700" />
                  </div>
                  <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                    {rightWing.map(renderCard)}
                  </div>
                </div>
              </div>
            );
          })}

          {groupedByRow.unassigned.length > 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3 print:hidden">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  Đại biểu chưa được gán ghế ({groupedByRow.unassigned.length}) — bấm để gán ghế
                </span>
                <button type="button" onClick={() => setViewMode('LIST')} className="text-[#1e3a5f] dark:text-sky-400 font-semibold hover:underline">
                  Chuyển sang Gán ghế nhanh →
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                {groupedByRow.unassigned.slice(0, 30).map((p) => {
                  const staff = isStaffRecord(p);
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => openSeatModal(p)}
                      className="text-left rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2 hover:border-[#1e3a5f] hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{p.fullNameSnapshot || p.student?.fullName}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {staff ? 'Cán bộ' : 'Sinh viên'} · {p.departmentSnapshot || p.student?.department || '—'}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">{p.employeeCodeSnapshot || p.student?.studentNo}</span>
                    </button>
                  );
                })}
              </div>
              {groupedByRow.unassigned.length > 30 && (
                <div className="text-[11px] text-slate-400 text-center">
                  … và {groupedByRow.unassigned.length - 30} đại biểu khác. Bấm "Đánh số ghế tự động" để gán nhanh toàn bộ.
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Fast Edit Grid */
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((p) => {
            const orig = (p.seatCode || '').trim().toUpperCase();
            const val = drafts[p.id] ?? orig;
            const isDirty = val.trim().toUpperCase() !== orig;
            const isDup = Boolean(val.trim()) && duplicateSeats.has(val.trim().toUpperCase());
            const staff = isStaffRecord(p);
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-4 bg-white dark:bg-slate-900 space-y-2.5 ${
                  isDup
                    ? 'border-rose-400 dark:border-rose-700'
                    : isDirty
                    ? 'border-amber-400 dark:border-amber-600'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span className="truncate">{p.fullNameSnapshot || p.student?.fullName}</span>
                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${staff ? 'bg-indigo-50 text-indigo-700' : 'bg-sky-50 text-sky-700'}`}>
                        {staff ? 'CB' : 'SV'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      <span className="font-mono">{p.employeeCodeSnapshot || p.student?.studentNo}</span> ·{' '}
                      {p.departmentSnapshot || p.student?.department || '—'}
                    </div>
                  </div>
                  {p.checkedInAt && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                      Có mặt
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={val}
                    onChange={(e) => setDrafts((prev) => ({ ...prev, [p.id]: e.target.value.toUpperCase() }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveSingle(p.id);
                      }
                    }}
                    onBlur={() => {
                      if (isDirty) saveSingle(p.id);
                    }}
                    placeholder="Mã ghế, VD: A01"
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                  />
                  <button
                    type="button"
                    disabled={!isDirty || savingId === p.id}
                    onClick={() => saveSingle(p.id)}
                    className="rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-3 py-2 text-xs font-semibold text-white disabled:opacity-35"
                  >
                    {savingId === p.id ? '...' : 'Lưu'}
                  </button>
                </div>
                {isDup && <div className="text-[11px] text-rose-600 font-medium">Mã ghế này đang trùng với đại biểu khác!</div>}
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive Seat Action Modal (Edit / Swap / Check-in) */}
      {activeSeatP && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !modalBusy && setActiveSeatP(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeSeatP.fullNameSnapshot || activeSeatP.student?.fullName}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isStaffRecord(activeSeatP) ? 'bg-indigo-100 text-indigo-700' : 'bg-sky-100 text-sky-700'}`}>
                    {isStaffRecord(activeSeatP) ? 'Cán bộ / GV' : 'Sinh viên'}
                  </span>
                </div>
                <div className="mt-0.5 text-slate-500">
                  <span className="font-mono">{activeSeatP.employeeCodeSnapshot || activeSeatP.student?.studentNo}</span> ·{' '}
                  {activeSeatP.departmentSnapshot || activeSeatP.student?.department || '—'}
                </div>
              </div>
              <button type="button" disabled={modalBusy} onClick={() => setActiveSeatP(null)} className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Check-in status */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
              <div>
                <div className="font-semibold text-slate-700 dark:text-slate-200">
                  {activeSeatP.checkedInAt ? 'Đã điểm danh có mặt' : 'Chưa điểm danh'}
                </div>
                {activeSeatP.checkedInAt && <div className="text-[11px] text-slate-400">{formatDateTimeVN(activeSeatP.checkedInAt)}</div>}
              </div>
              <button
                type="button"
                disabled={modalBusy}
                onClick={handleModalToggleCheckIn}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50 ${
                  activeSeatP.checkedInAt
                    ? 'border border-rose-200 text-rose-600 hover:bg-rose-50'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {activeSeatP.checkedInAt ? (
                  <>
                    <X className="h-3.5 w-3.5" /> Hủy điểm danh
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" /> Điểm danh ngay
                  </>
                )}
              </button>
            </div>

            {/* Change / Clear seat */}
            <div className="space-y-2">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">Mã ghế (để trống để bỏ ghế)</label>
              <div className="flex gap-2">
                <input
                  value={modalSeatCode}
                  onChange={(e) => setModalSeatCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && handleModalSaveSeat()}
                  placeholder="VD: A01"
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono font-bold text-sm"
                />
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={handleModalSaveSeat}
                  className="rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  Lưu ghế
                </button>
              </div>
            </div>

            {/* Swap seat with another delegate */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <ArrowLeftRight className="h-3.5 w-3.5" /> Hoán đổi ghế với đại biểu khác
              </label>
              <div className="flex gap-2">
                <select
                  value={swapTargetId}
                  onChange={(e) => setSwapTargetId(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs"
                >
                  <option value="">— Chọn đại biểu muốn hoán đổi —</option>
                  {participants
                    .filter((x) => x.id !== activeSeatP.id)
                    .sort((a, b) => (a.seatCode || 'ZZZ').localeCompare(b.seatCode || 'ZZZ', 'vi', { numeric: true }))
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.seatCode ? `[${x.seatCode}] ` : '[Chưa ghế] '}
                        {x.fullNameSnapshot || x.student?.fullName} ({x.employeeCodeSnapshot || x.student?.studentNo})
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={!swapTargetId || modalBusy}
                  onClick={handleModalSwap}
                  className="rounded-xl border border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400 px-3 py-2 font-semibold hover:bg-slate-50 disabled:opacity-40"
                >
                  Đổi chỗ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auto Assign Modal */}
      {autoOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => !autoAssigning && setAutoOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" /> Đánh số ghế tự động
              </h2>
              <button type="button" onClick={() => !autoAssigning && setAutoOpen(false)} className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-semibold mb-1">Đối tượng áp dụng</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['ALL', 'Tất cả'],
                      ['CAN_BO', 'Chỉ Cán bộ'],
                      ['SINH_VIEN', 'Chỉ Sinh viên'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setAutoTargetType(k)}
                      className={`py-1.5 rounded-lg border font-semibold ${autoTargetType === k ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAutoMode('ROWS')}
                  className={`flex-1 py-2 rounded-xl border font-semibold ${autoMode === 'ROWS' ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  Theo dãy (A01, A02… B01…)
                </button>
                <button
                  type="button"
                  onClick={() => setAutoMode('PREFIX')}
                  className={`flex-1 py-2 rounded-xl border font-semibold ${autoMode === 'PREFIX' ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  1 tiền tố liên tiếp
                </button>
              </div>

              {autoMode === 'ROWS' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold mb-1">Bắt đầu từ dãy</label>
                    <input
                      value={startRowLetter}
                      onChange={(e) => setStartRowLetter(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'A')}
                      placeholder="VD: A hoặc D"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Số ghế mỗi dãy</label>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      value={seatsPerRow}
                      onChange={(e) => setSeatsPerRow(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold mb-1">Tiền tố</label>
                    <input
                      value={autoPrefix}
                      onChange={(e) => setAutoPrefix(e.target.value)}
                      placeholder="VD: VIP-"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Bắt đầu từ số</label>
                    <input
                      type="number"
                      min={1}
                      value={startNum}
                      onChange={(e) => setStartNum(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">Thứ tự sắp xếp trước khi gán</label>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2"
                >
                  <option value="STAFF_FIRST">Cán bộ ngồi hàng đầu → Sinh viên (theo Đơn vị)</option>
                  <option value="DEPT_NAME">Gom theo Đơn vị / Phòng ban → Họ tên</option>
                  <option value="NAME">Theo Họ tên (A → Z)</option>
                  <option value="CODE">Theo Mã định danh</option>
                </select>
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={onlyUnassigned} onChange={(e) => setOnlyUnassigned(e.target.checked)} />
                <span>Chỉ gán cho đại biểu chưa có ghế (giữ nguyên ghế đã xếp)</span>
              </label>

              {autoPlan.length > 0 && (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-1">
                  <div className="font-semibold text-slate-600 dark:text-slate-300">
                    Sẽ gán {autoPlan.length} ghế (xem trước 5 ghế đầu):
                  </div>
                  {autoPlan.slice(0, 5).map((x) => (
                    <div key={x.participantId} className="flex justify-between gap-2">
                      <span className="truncate">
                        {x.fullName} <span className="text-[10px] text-slate-400">({x.isStaff ? 'CB' : 'SV'})</span>
                      </span>
                      <strong className="font-mono text-[#1e3a5f] dark:text-sky-400 shrink-0">{x.seatCode}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button type="button" disabled={autoAssigning} onClick={() => setAutoOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                Hủy
              </button>
              <button
                type="button"
                disabled={autoAssigning || autoPlan.length === 0}
                onClick={applyAutoAssign}
                className="px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
              >
                {autoAssigning ? 'Đang áp dụng...' : `Áp dụng (${autoPlan.length} ghế)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
