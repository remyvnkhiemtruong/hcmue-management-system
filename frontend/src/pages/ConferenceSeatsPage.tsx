import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Armchair,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Grid2x2,
  LayoutGrid,
  List,
  Printer,
  Radio,
  Save,
  Search,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import ConferenceHallBuilderModal from '../components/ConferenceHallBuilderModal';
import {
  compareSeatRows,
  DELEGATE_ROLE_META,
  expandRowSlots,
  indexToRowLetter,
  isStaffType,
  isValidSeatMapConfig,
  listPhysicalSeatCodes,
  normalizeDelegateRole,
  rowLetterToIndex,
  SeatMapConfig,
} from '../utils/conferenceHall';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

const isStaffRecord = (p: any) => isStaffType(p?.student?.personType);

export default function ConferenceSeatsPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isManager = Boolean(!outlet?.isDelegatedStudent);
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [conference, setConference] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'MAP' | 'LIST'>('MAP');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [filterMode, setFilterMode] = useState<'ALL' | 'ASSIGNED' | 'UNASSIGNED' | 'CHECKED_IN'>('ALL');
  const [listPage, setListPage] = useState(1);
  const LIST_PAGE_SIZE = 60;

  // Local draft values (keyed by participantId)
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  // Hall Layout Builder Modal
  const [builderOpen, setBuilderOpen] = useState(false);

  // Quick Swap / Move Mode (1-click Seat A -> Seat B)
  const [quickSwapMode, setQuickSwapMode] = useState(false);
  const [quickSwapSource, setQuickSwapSource] = useState<any | null>(null);

  // Assign to Empty Physical Seat Modal
  const [assignEmptySeatCode, setAssignEmptySeatCode] = useState<string | null>(null);
  const [emptySeatSearch, setEmptySeatSearch] = useState('');

  // Interactive Seat Detail / Action Modal
  const [activeSeatP, setActiveSeatP] = useState<any>(null);
  const [modalSeatCode, setModalSeatCode] = useState('');
  const [swapSearch, setSwapSearch] = useState('');
  const [swapTargetId, setSwapTargetId] = useState('');
  const [modalBusy, setModalBusy] = useState(false);

  // Auto-assign modal
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoMode, setAutoMode] = useState<'HALL_MAP' | 'ROWS' | 'PREFIX'>('ROWS');
  const [startRowLetter, setStartRowLetter] = useState('A');
  const [autoPrefix, setAutoPrefix] = useState('VIP-');
  const [seatsPerRow, setSeatsPerRow] = useState(12);
  const [startNum, setStartNum] = useState(1);
  const [autoTargetType, setAutoTargetType] = useState<'ALL' | 'CAN_BO' | 'SINH_VIEN'>('ALL');
  const [onlyUnassigned, setOnlyUnassigned] = useState(true);
  const [sortOrder, setSortOrder] = useState<'VIP_STAFF_FIRST' | 'DEPT_NAME' | 'NAME' | 'CODE'>('VIP_STAFF_FIRST');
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
    void load();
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
      timer = window.setTimeout(() => void load(true), 450);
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
      if (id) socket.emit('leave:conference', id);
      if (timer) window.clearTimeout(timer);
      socket.off('connect', joinRoom);
      evs.forEach((ev) => socket.off(ev, refresh));
      socket.off('conference:deleted', onDeleted);
    };
  }, [id, navigate]);

  useEffect(() => {
    setListPage(1);
  }, [search, typeFilter, filterMode]);

  const hallConfig: SeatMapConfig | null = useMemo(() => {
    return isValidSeatMapConfig(conference?.seatMapConfig) ? (conference.seatMapConfig as SeatMapConfig) : null;
  }, [conference?.seatMapConfig]);

  useEffect(() => {
    if (autoOpen && hallConfig) {
      setAutoMode('HALL_MAP');
    } else if (autoOpen && !hallConfig && autoMode === 'HALL_MAP') {
      setAutoMode('ROWS');
    }
  }, [autoOpen, hallConfig]);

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

  const seatOwnerMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const p of participants) {
      const code = (drafts[p.id] ?? p.seatCode ?? '').trim().toUpperCase();
      if (code && !map.has(code)) map.set(code, p);
    }
    return map;
  }, [participants, drafts]);

  const openSeatModal = (p: any) => {
    setActiveSeatP(p);
    setModalSeatCode(p.seatCode || '');
    setSwapSearch('');
    setSwapTargetId('');
  };

  const handleSeatClick = async (p: any) => {
    if (!quickSwapMode) {
      openSeatModal(p);
      return;
    }
    if (!quickSwapSource) {
      setQuickSwapSource(p);
      return;
    }
    if (quickSwapSource.id === p.id) {
      setQuickSwapSource(null);
      return;
    }
    try {
      await api.post(`/conferences/${id}/seats/swap`, {
        participantIdA: quickSwapSource.id,
        participantIdB: p.id,
      });
      toast.success(
        `Đã hoán đổi ghế ${quickSwapSource.seatCode || '—'} ↔ ${p.seatCode || '—'} (${quickSwapSource.fullNameSnapshot} ↔ ${p.fullNameSnapshot})`
      );
      setQuickSwapSource(null);
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể hoán đổi ghế');
    }
  };

  const handleEmptySeatClick = async (seatCode: string) => {
    if (quickSwapMode && quickSwapSource) {
      try {
        await api.patch(`/conferences/${id}/participants/${quickSwapSource.id}/seat`, { seatCode });
        toast.success(`Đã chuyển ${quickSwapSource.fullNameSnapshot} sang ghế ${seatCode}`);
        setQuickSwapSource(null);
        await load(true);
      } catch (e: any) {
        toast.error(e.message || 'Không thể chuyển ghế');
      }
      return;
    }
    setAssignEmptySeatCode(seatCode);
    setEmptySeatSearch('');
  };

  const assignParticipantToEmptySeat = async (participantId: string) => {
    if (!assignEmptySeatCode) return;
    try {
      await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode: assignEmptySeatCode });
      toast.success(`Đã xếp vào ghế ${assignEmptySeatCode}`);
      setAssignEmptySeatCode(null);
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể gán ghế');
    }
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
      const conflict = e?.data?.conflictParticipant;
      if (conflict && window.confirm(`${e.message}\n\nBạn có muốn HOÁN ĐỔI ghế với ${conflict.fullName} (${conflict.personCode}) không?`)) {
        try {
          await api.patch(`/conferences/${id}/participants/${participantId}/seat`, { seatCode: cur, forceSwap: true });
          toast.success(`Đã hoán đổi ghế ${cur} thành công`);
          await load(true);
        } catch (swapErr: any) {
          toast.error(swapErr.message || 'Không thể hoán đổi ghế');
        }
      } else {
        toast.error(e.message || 'Không thể lưu vị trí ghế');
      }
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

  const saveHallConfig = async (cfg: SeatMapConfig | null) => {
    try {
      await api.put(`/conferences/${id}/seat-map`, { seatMapConfig: cfg });
      toast.success(cfg ? 'Đã lưu cấu hình sơ đồ hội trường' : 'Đã chuyển về chế độ sơ đồ tự động 2 cánh');
      await load(true);
    } catch (e: any) {
      toast.error(e.message || 'Không thể lưu sơ đồ hội trường');
      throw e;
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
        const roleA = DELEGATE_ROLE_META[normalizeDelegateRole(a.delegateRole)].priority;
        const roleB = DELEGATE_ROLE_META[normalizeDelegateRole(b.delegateRole)].priority;
        const staffA = isStaffRecord(a) ? 0 : 1;
        const staffB = isStaffRecord(b) ? 0 : 1;
        const nameA = a.fullNameSnapshot || a.student?.fullName || '';
        const nameB = b.fullNameSnapshot || b.student?.fullName || '';
        const deptA = a.departmentSnapshot || a.student?.department || '';
        const deptB = b.departmentSnapshot || b.student?.department || '';
        const codeA = a.employeeCodeSnapshot || a.student?.studentNo || '';
        const codeB = b.employeeCodeSnapshot || b.student?.studentNo || '';
        if (sortOrder === 'VIP_STAFF_FIRST') {
          return roleA - roleB || staffA - staffB || deptA.localeCompare(deptB, 'vi') || nameA.localeCompare(nameB, 'vi');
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

    if (autoMode === 'HALL_MAP' && hallConfig) {
      const physical = listPhysicalSeatCodes(hallConfig).filter((s) => !usedSeats.has(s.seatCode));
      let idx = 0;
      for (const p of targets) {
        if (idx >= physical.length) break;
        const code = physical[idx++].seatCode;
        usedSeats.add(code);
        out.push({
          participantId: p.id,
          seatCode: code,
          fullName: p.fullNameSnapshot || p.student?.fullName || '',
          isStaff: isStaffRecord(p),
        });
      }
      return out;
    }

    const safePerRow = Math.max(1, Math.min(200, Number(seatsPerRow) || 12));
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

  const filteredIdSet = useMemo(() => new Set(filtered.map((p) => p.id)), [filtered]);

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
    const sortedGroups = Array.from(groups.entries())
      .sort(([a], [b]) => compareSeatRows(a, b))
      .map(
        ([rowKey, list]) =>
          [rowKey, list.sort((x, y) => x.effectiveSeat.localeCompare(y.effectiveSeat, 'vi', { numeric: true }))] as [
            string,
            any[],
          ]
      );
    return { sortedGroups, unassigned };
  }, [filtered, drafts]);

  const unassignedForPicker = useMemo(() => {
    const q = emptySeatSearch.trim().toLowerCase();
    return participants
      .filter((p) => !(p.seatCode && p.seatCode.trim()))
      .filter((p) => {
        if (!q) return true;
        const hay = `${p.fullNameSnapshot || p.student?.fullName || ''} ${p.employeeCodeSnapshot || p.student?.studentNo || ''} ${p.departmentSnapshot || p.student?.department || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 40);
  }, [participants, emptySeatSearch]);

  const swapCandidates = useMemo(() => {
    if (!activeSeatP) return [];
    const q = swapSearch.trim().toLowerCase();
    return participants
      .filter((x) => x.id !== activeSeatP.id)
      .filter((x) => {
        if (!q) return true;
        const hay = `${x.seatCode || ''} ${x.fullNameSnapshot || x.student?.fullName || ''} ${x.employeeCodeSnapshot || x.student?.studentNo || ''} ${x.departmentSnapshot || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => (a.seatCode || 'ZZZ').localeCompare(b.seatCode || 'ZZZ', 'vi', { numeric: true }))
      .slice(0, 30);
  }, [participants, activeSeatP, swapSearch]);

  const listTotalPages = Math.max(1, Math.ceil(filtered.length / LIST_PAGE_SIZE));
  const safeListPage = Math.min(listPage, listTotalPages);
  const pagedList = useMemo(() => {
    const start = (safeListPage - 1) * LIST_PAGE_SIZE;
    return filtered.slice(start, start + LIST_PAGE_SIZE);
  }, [filtered, safeListPage]);

  const assignedCount = participants.filter((p) => Boolean((drafts[p.id] ?? p.seatCode ?? '').trim())).length;
  const checkedInCount = participants.filter((p) => Boolean(p.checkedInAt)).length;
  const staffCount = participants.filter((p) => isStaffRecord(p)).length;
  const svCount = participants.length - staffCount;
  const autoPlan = autoOpen ? computeAutoAssignments() : [];
  const physicalSeatCount = hallConfig ? listPhysicalSeatCodes(hallConfig).length : 0;

  const renderOccupiedCard = (p: any, seatLabel: string, dimmed = false) => {
    const isDup = duplicateSeats.has(seatLabel);
    const staff = isStaffRecord(p);
    const role = normalizeDelegateRole(p.delegateRole);
    const isVip = role === 'VIP';
    const isSwapPicked = quickSwapSource?.id === p.id;
    return (
      <button
        type="button"
        key={p.id}
        onClick={() => void handleSeatClick(p)}
        className={`text-left rounded-xl border p-2 text-xs transition hover:shadow-md hover:-translate-y-0.5 ${
          dimmed ? 'opacity-30' : ''
        } ${
          isSwapPicked
            ? 'border-amber-500 bg-amber-100 dark:bg-amber-950/60 ring-2 ring-amber-400 animate-pulse'
            : isDup
            ? 'border-rose-400 bg-rose-50 dark:border-rose-700 dark:bg-rose-950/40'
            : p.checkedInAt
            ? 'border-emerald-300 bg-emerald-50/80 dark:border-emerald-800 dark:bg-emerald-950/40'
            : isVip
            ? 'border-amber-300 bg-amber-50/70 dark:border-amber-700 dark:bg-amber-950/30'
            : staff
            ? 'border-indigo-200 bg-indigo-50/40 dark:border-indigo-900/60 dark:bg-indigo-950/20'
            : 'border-sky-200 bg-sky-50/50 dark:border-sky-900/60 dark:bg-sky-950/20'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="font-mono font-bold text-xs text-[#1e3a5f] dark:text-sky-300">{seatLabel}</span>
          <div className="flex items-center gap-1">
            {isVip ? (
              <Crown className="h-3 w-3 text-amber-500 shrink-0" />
            ) : (
              <span
                className={`px-1 rounded text-[9px] font-bold ${
                  staff
                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-200'
                    : 'bg-sky-100 text-sky-700 dark:bg-sky-900/60 dark:text-sky-200'
                }`}
              >
                {staff ? 'CB' : 'SV'}
              </span>
            )}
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
            {hallConfig
              ? `Đang dùng sơ đồ hội trường vật lý (${hallConfig.presetName || 'Tùy chỉnh'} · ${physicalSeatCount.toLocaleString('vi-VN')} ghế). Bấm vào ghế trống để xếp người hoặc bật "Đổi chỗ nhanh".`
              : 'Đang dùng chế độ tự động chia 2 cánh cân đối. Bấm "Thiết kế sơ đồ hội trường" để tùy chỉnh 2 cánh / 3 khối / 2 tầng hoặc nhập JSON sơ đồ chính thức.'}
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
          {isManager && (
            <>
              <button
                type="button"
                onClick={() => setBuilderOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold"
              >
                <LayoutGrid className="h-3.5 w-3.5" /> Thiết kế sơ đồ hội trường
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickSwapMode((v) => !v);
                  setQuickSwapSource(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  quickSwapMode
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" /> {quickSwapMode ? 'Đang bật Đổi chỗ nhanh' : 'Đổi chỗ nhanh'}
              </button>
              <button
                type="button"
                onClick={() => setAutoOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Sparkles className="h-3.5 w-3.5" /> Đánh số ghế tự động
              </button>
            </>
          )}
          <Link
            to={`/admin/conferences/${id}/live`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-2 text-xs font-semibold text-white"
          >
            <Radio className="h-3.5 w-3.5" /> Màn hình Live
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <Printer className="h-3.5 w-3.5" /> In
          </button>
          {isManager && (
            <button
              type="button"
              disabled={savingAll || assignedCount === 0}
              onClick={clearAllSeats}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-100 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa hết ghế
            </button>
          )}
        </div>
      </div>

      {/* Quick Swap Banner */}
      {quickSwapMode && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 font-semibold">
            <ArrowLeftRight className="h-4 w-4 shrink-0" />
            {quickSwapSource ? (
              <span>
                Đang chọn <strong>{quickSwapSource.fullNameSnapshot}</strong> (ghế{' '}
                <span className="font-mono font-bold">{quickSwapSource.seatCode || 'chưa ghế'}</span>) — bấm vào ghế thứ 2 (hoặc ghế trống) để đổi chỗ ngay!
              </span>
            ) : (
              <span>Chế độ Đổi chỗ nhanh đang bật: bấm chọn ghế thứ 1, sau đó bấm chọn ghế thứ 2 để hoán đổi lập tức.</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setQuickSwapMode(false);
              setQuickSwapSource(null);
            }}
            className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold shrink-0"
          >
            Tắt
          </button>
        </div>
      )}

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
            <option value="CAN_BO">Cán bộ / GV ({staffCount.toLocaleString('vi-VN')})</option>
            <option value="SINH_VIEN">Sinh viên ({svCount.toLocaleString('vi-VN')})</option>
          </select>
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as any)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">Tất cả ({participants.length.toLocaleString('vi-VN')})</option>
            <option value="ASSIGNED">Đã gán ghế ({assignedCount.toLocaleString('vi-VN')})</option>
            <option value="UNASSIGNED">Chưa gán ghế ({(participants.length - assignedCount).toLocaleString('vi-VN')})</option>
            <option value="CHECKED_IN">Đã điểm danh ({checkedInCount.toLocaleString('vi-VN')})</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Có mặt ({checkedInCount.toLocaleString('vi-VN')})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> VIP
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Cán bộ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Sinh viên
          </span>
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-sm text-slate-400">Đang tải sơ đồ ghế…</div>
      ) : participants.length === 0 && !hallConfig ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
          Hội nghị chưa có đại biểu nào. Hãy quay lại trang Chi tiết để thêm hoặc import danh sách.
        </div>
      ) : viewMode === 'MAP' ? (
        <div className="space-y-5">
          {/* Stage Indicator */}
          <div className="rounded-xl bg-gradient-to-r from-[#1e3a5f] via-slate-800 to-[#1e3a5f] py-2.5 text-center text-xs font-bold uppercase tracking-[0.2em] text-white shadow-sm">
            {hallConfig?.stageLabel || conference?.settings?.stageLabel || 'Sân khấu / Đoàn chủ tọa'}
          </div>

          {/* MODE A: CONFIGURED PHYSICAL HALL LAYOUT (2 wings / 3 blocks / 2 floors / empty clickable slots!) */}
          {hallConfig ? (
            <div className="space-y-5">
              {hallConfig.sections.map((section) => {
                const maxPerBlock = section.rows.reduce<number[]>((acc, r) => {
                  r.blocks.forEach((cnt, bi) => {
                    acc[bi] = Math.max(acc[bi] || 1, cnt);
                  });
                  return acc;
                }, []);

                return (
                  <div key={section.id} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 overflow-x-auto">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">{section.name}</span>
                      <span className="text-xs text-slate-400">{section.rows.length} hàng ghế</span>
                    </div>

                    {/* Wing headers */}
                    <div className="min-w-max space-y-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 shrink-0" />
                        {maxPerBlock.map((_, bi) => (
                          <React.Fragment key={bi}>
                            {bi > 0 && (
                              <div className="w-10 shrink-0 text-center text-[9px] font-bold uppercase text-amber-600/80">
                                {section.aisleLabels?.[bi - 1] || 'Lối đi'}
                              </div>
                            )}
                            <div className="flex-1 text-center text-[10px] font-bold uppercase tracking-wider py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {section.wingLabels?.[bi] || `Khu ${bi + 1}`}
                            </div>
                          </React.Fragment>
                        ))}
                        <div className="w-8 shrink-0" />
                      </div>

                      {section.rows.map((rowCfg) => {
                        const blocks = expandRowSlots(rowCfg);
                        const isVipRow = rowCfg.zone === 'VIP';
                        return (
                          <div key={rowCfg.row} className="flex items-center gap-2.5 break-inside-avoid">
                            <div
                              className={`w-8 h-14 rounded-xl flex flex-col items-center justify-center font-mono text-xs font-black shrink-0 border ${
                                isVipRow
                                  ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-sky-300'
                              }`}
                            >
                              <span>{rowCfg.row}</span>
                              {isVipRow && <Crown className="h-2.5 w-2.5" />}
                            </div>

                            {blocks.map((slots, bi) => (
                              <React.Fragment key={bi}>
                                {bi > 0 && (
                                  <div className="w-10 shrink-0 self-stretch flex justify-center">
                                    <div className="h-full w-px border-l border-dashed border-slate-300 dark:border-slate-700" />
                                  </div>
                                )}
                                <div
                                  className="flex-1 grid gap-1.5"
                                  style={{
                                    gridTemplateColumns: `repeat(${Math.max(1, maxPerBlock[bi] || slots.length)}, minmax(96px, 1fr))`,
                                  }}
                                >
                                  {slots.map((slot) => {
                                    if (slot.disabled) {
                                      return <div key={slot.seatCode} className="h-14 rounded-xl bg-transparent" />;
                                    }
                                    const occupant = seatOwnerMap.get(slot.seatCode);
                                    if (occupant) {
                                      const dimmed = Boolean((search || typeFilter !== 'ALL' || filterMode !== 'ALL') && !filteredIdSet.has(occupant.id));
                                      return renderOccupiedCard(occupant, slot.seatCode, dimmed);
                                    }
                                    return (
                                      <button
                                        key={slot.seatCode}
                                        type="button"
                                        onClick={() => void handleEmptySeatClick(slot.seatCode)}
                                        className={`h-14 rounded-xl border border-dashed flex flex-col items-center justify-center text-[11px] transition hover:border-[#1e3a5f] hover:bg-sky-50/40 dark:hover:bg-slate-800 ${
                                          isVipRow
                                            ? 'border-amber-300/80 bg-amber-50/20 text-amber-700/70'
                                            : 'border-slate-300 dark:border-slate-700 text-slate-400'
                                        }`}
                                        title={`Ghế trống ${slot.seatCode} — bấm để xếp đại biểu`}
                                      >
                                        <span className="font-mono font-bold">{slot.seatCode}</span>
                                        <span className="text-[9px] opacity-70">{quickSwapSource ? 'Chuyển tới đây' : '+ Trống'}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </React.Fragment>
                            ))}

                            <div
                              className={`w-8 h-14 rounded-xl flex items-center justify-center font-mono text-xs font-black shrink-0 border ${
                                isVipRow
                                  ? 'bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-sky-300'
                              }`}
                            >
                              {rowCfg.row}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* MODE B: DEFAULT AUTO SYMMETRIC 2-WING LAYOUT FROM ASSIGNED SEATS */
            groupedByRow.sortedGroups.map(([rowKey, list]) => {
              const splitIdx = Math.ceil(list.length / 2);
              const leftWing = list.slice(0, splitIdx);
              const rightWing = list.slice(splitIdx);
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
                      {leftWing.map((p) => renderOccupiedCard(p, p.effectiveSeat))}
                    </div>
                    <div className="hidden lg:flex w-8 shrink-0 flex-col items-center justify-center">
                      <div className="h-full w-px border-l border-dashed border-slate-300 dark:border-slate-700" />
                    </div>
                    <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                      {rightWing.map((p) => renderOccupiedCard(p, p.effectiveSeat))}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {groupedByRow.unassigned.length > 0 && (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3 print:hidden">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  Đại biểu chưa được gán ghế ({groupedByRow.unassigned.length.toLocaleString('vi-VN')}) — bấm để gán ghế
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
                      onClick={() => void handleSeatClick(p)}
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
                  … và {(groupedByRow.unassigned.length - 30).toLocaleString('vi-VN')} đại biểu khác. Bấm &quot;Đánh số ghế tự động&quot; để gán nhanh toàn bộ.
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Fast Edit Grid (Paginated 60/page for 2,000+ speed!) */
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pagedList.map((p) => {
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
                          void saveSingle(p.id);
                        }
                      }}
                      onBlur={() => {
                        if (isDirty) void saveSingle(p.id);
                      }}
                      placeholder="Mã ghế, VD: A01"
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
                    />
                    <button
                      type="button"
                      disabled={!isDirty || savingId === p.id}
                      onClick={() => void saveSingle(p.id)}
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
          {listTotalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
              <span>
                Hiển thị {((safeListPage - 1) * LIST_PAGE_SIZE + 1).toLocaleString('vi-VN')}–
                {Math.min(safeListPage * LIST_PAGE_SIZE, filtered.length).toLocaleString('vi-VN')} / {filtered.length.toLocaleString('vi-VN')}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeListPage <= 1}
                  onClick={() => setListPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Trước
                </button>
                <span className="px-2 font-semibold">
                  Trang {safeListPage} / {listTotalPages}
                </span>
                <button
                  type="button"
                  disabled={safeListPage >= listTotalPages}
                  onClick={() => setListPage((p) => Math.min(listTotalPages, p + 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-semibold disabled:opacity-40"
                >
                  Sau <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Assign Empty Seat Picker Modal */}
      {assignEmptySeatCode && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:hidden"
          onClick={() => setAssignEmptySeatCode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
                Xếp đại biểu vào ghế <span className="font-mono text-emerald-600">{assignEmptySeatCode}</span>
              </h3>
              <button type="button" onClick={() => setAssignEmptySeatCode(null)} className="p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={emptySeatSearch}
                onChange={(e) => setEmptySeatSearch(e.target.value)}
                placeholder="Tìm đại biểu chưa có ghế (tên, mã, đơn vị)..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {unassignedForPicker.length === 0 ? (
                <div className="p-6 text-center text-slate-400">Không có đại biểu chưa xếp ghế phù hợp</div>
              ) : (
                unassignedForPicker.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void assignParticipantToEmptySeat(p.id)}
                    className="w-full text-left px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">{p.fullNameSnapshot || p.student?.fullName}</div>
                      <div className="text-[11px] text-slate-500 truncate">{p.departmentSnapshot || p.student?.department || '—'}</div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">{p.employeeCodeSnapshot || p.student?.studentNo}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Seat Action Modal (Edit / Searchable Swap / Check-in) */}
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
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeSeatP.fullNameSnapshot || activeSeatP.student?.fullName}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isStaffRecord(activeSeatP) ? 'bg-indigo-100 text-indigo-700' : 'bg-sky-100 text-sky-700'}`}>
                    {isStaffRecord(activeSeatP) ? 'Cán bộ / GV' : 'Sinh viên'}
                  </span>
                  {normalizeDelegateRole(activeSeatP.delegateRole) !== 'DELEGATE' && (
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${DELEGATE_ROLE_META[normalizeDelegateRole(activeSeatP.delegateRole)].badgeClass}`}>
                      {DELEGATE_ROLE_META[normalizeDelegateRole(activeSeatP.delegateRole)].short}
                    </span>
                  )}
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
                  onKeyDown={(e) => e.key === 'Enter' && void handleModalSaveSeat()}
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

            {/* Searchable Swap seat with another delegate */}
            {isManager && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <ArrowLeftRight className="h-3.5 w-3.5" /> Hoán đổi ghế với đại biểu khác
                </label>
                <input
                  value={swapSearch}
                  onChange={(e) => setSwapSearch(e.target.value)}
                  placeholder="Tìm tên, mã CB/MSSV hoặc mã ghế để hoán đổi..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={swapTargetId}
                    onChange={(e) => setSwapTargetId(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs"
                  >
                    <option value="">— Chọn từ {swapCandidates.length} kết quả —</option>
                    {swapCandidates.map((x) => (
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
            )}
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

              <div className={`grid gap-1.5 ${hallConfig ? 'grid-cols-3' : 'grid-cols-2'}`}>
                {hallConfig && (
                  <button
                    type="button"
                    onClick={() => setAutoMode('HALL_MAP')}
                    className={`py-2 px-2 rounded-xl border font-semibold ${autoMode === 'HALL_MAP' ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                  >
                    Theo sơ đồ ({physicalSeatCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAutoMode('ROWS')}
                  className={`py-2 px-2 rounded-xl border font-semibold ${autoMode === 'ROWS' ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  Theo dãy (A01…)
                </button>
                <button
                  type="button"
                  onClick={() => setAutoMode('PREFIX')}
                  className={`py-2 px-2 rounded-xl border font-semibold ${autoMode === 'PREFIX' ? 'border-[#1e3a5f] bg-[#1e3a5f] text-white' : 'border-slate-200 dark:border-slate-700'}`}
                >
                  1 tiền tố
                </button>
              </div>

              {autoMode === 'ROWS' && (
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
              )}

              {autoMode === 'PREFIX' && (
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
                  <option value="VIP_STAFF_FIRST">VIP hàng đầu → Cán bộ → Sinh viên (theo Đơn vị)</option>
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
                    Sẽ gán {autoPlan.length.toLocaleString('vi-VN')} ghế (xem trước 5 ghế đầu):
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
                {autoAssigning ? 'Đang áp dụng...' : `Áp dụng (${autoPlan.length.toLocaleString('vi-VN')} ghế)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hall Layout Builder Modal */}
      {builderOpen && (
        <ConferenceHallBuilderModal
          initialConfig={hallConfig}
          onSave={saveHallConfig}
          onClose={() => setBuilderOpen(false)}
        />
      )}
    </div>
  );
}
