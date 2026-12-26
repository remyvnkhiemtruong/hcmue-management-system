import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  Armchair,
  ArrowLeft,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  GraduationCap,
  LayoutGrid,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateVN, playBeep, vnLabel } from '../utils/format';
import { toast } from 'sonner';

interface LiveDelegate {
  id: string;
  personId?: string;
  personCode: string;
  fullName: string;
  department: string | null;
  position: string | null;
  cohort: string | null;
  personType: string;
  seatCode: string | null;
  checkedInAt: string | null;
  source?: string;
}

interface DeptProgress {
  department: string;
  total: number;
  checkedIn: number;
  staffTotal: number;
  staffCheckedIn: number;
  studentTotal: number;
  studentCheckedIn: number;
  percent: number;
}

interface SeatCell {
  id: string;
  seatCode: string;
  fullName: string;
  personCode: string;
  department: string;
  personType: string;
  checkedInAt: string | null;
}

interface LiveBoardPayload {
  conference: {
    id: string;
    code: string;
    name: string;
    description: string | null;
    eventDate: string | null;
    location: string | null;
    status: string;
  };
  serverTime: string;
  stats: {
    total: number;
    checkedIn: number;
    pending: number;
    percent: number;
    staffTotal: number;
    staffCheckedIn: number;
    studentTotal: number;
    studentCheckedIn: number;
    assignedSeats: number;
    seatedCheckedIn: number;
  };
  recentCheckIns: LiveDelegate[];
  departments: DeptProgress[];
  timeline: Array<{ label: string; count: number }>;
  seats: SeatCell[];
}

const isStaffType = (pt?: string | null) => pt === 'CAN_BO' || pt === 'GIANG_VIEN_CBNV';

function formatTimeOnlyVN(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

function splitSeatRow(seatCode: string): { row: string; num: number; raw: string } {
  const clean = seatCode.trim().toUpperCase();
  const m = clean.match(/^([A-Z]+)[-\s]?(\d+)$/);
  if (m) return { row: m[1], num: Number(m[2]), raw: clean };
  return { row: clean.slice(0, 1) || '#', num: 9999, raw: clean };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ĐB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ConferenceLiveBoardPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [board, setBoard] = useState<LiveBoardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [spotlight, setSpotlight] = useState<LiveDelegate | null>(null);
  const [spotlightPulse, setSpotlightPulse] = useState(false);
  const [spotlightPhotoOk, setSpotlightPhotoOk] = useState(true);
  const [recentGlowIds, setRecentGlowIds] = useState<Record<string, number>>({});

  const [viewTab, setViewTab] = useState<'OVERVIEW' | 'DEPARTMENTS' | 'SEATS'>('OVERVIEW');
  const [deptSearch, setDeptSearch] = useState('');
  const [stageDark, setStageDark] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [socketOnline, setSocketOnline] = useState(false);
  const [clockText, setClockText] = useState('');
  const [dateText, setDateText] = useState('');
  const [hoveredSeat, setHoveredSeat] = useState<SeatCell | null>(null);

  const pulseTimerRef = useRef<number | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  // Live VN digital clock
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
      setDateText(
        now.toLocaleDateString('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
          weekday: 'short',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        })
      );
    };
    tick();
    const iv = window.setInterval(tick, 1000);
    return () => window.clearInterval(iv);
  }, []);

  const loadBoard = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (!silent) setLoading(true);
      try {
        const res = await api.get(`/conferences/${id}/live`);
        const data: LiveBoardPayload = res.data;
        setBoard(data);
        setSpotlight((prev) => prev || data.recentCheckIns[0] || null);
      } catch (e: any) {
        if (!silent) toast.error(e?.message || 'Không thể tải màn hình Live Hội nghị');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id]
  );

  const scheduleBoardRefresh = useCallback(() => {
    if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      void loadBoard(true);
    }, 350);
  }, [loadBoard]);

  // Initial load + Socket.IO real-time subscription + 10s resilience polling
  useEffect(() => {
    void loadBoard(false);
    const socket = getSocket();

    const joinRoom = () => {
      setSocketOnline(true);
      if (id) socket.emit('join:conference', id);
    };
    const onDisconnect = () => setSocketOnline(false);

    if (socket.connected) joinRoom();
    socket.on('connect', joinRoom);
    socket.on('disconnect', onDisconnect);

    const onCheckedIn = (payload: any) => {
      if (payload?.conferenceId && payload.conferenceId !== id) return;
      if (payload?.participant) {
        const incoming: LiveDelegate = {
          id: payload.participant.id || payload.participantId,
          personId: payload.participant.personId,
          personCode: payload.participant.personCode || '',
          fullName: payload.participant.fullName || '',
          department: payload.participant.department || null,
          position: payload.participant.position || null,
          cohort: payload.participant.cohort || null,
          personType: payload.participant.personType || 'SINH_VIEN',
          seatCode: payload.participant.seatCode || null,
          checkedInAt: payload.checkedInAt || new Date().toISOString(),
          source: payload.source || 'NFC',
        };
        setSpotlightPhotoOk(true);
        setSpotlight(incoming);
        setSpotlightPulse(true);
        if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
        pulseTimerRef.current = window.setTimeout(() => setSpotlightPulse(false), 3200);
        setRecentGlowIds((prev) => ({ ...prev, [incoming.id]: Date.now() }));
        if (soundRef.current) playBeep('success');
      }
      scheduleBoardRefresh();
    };

    const onAnyUpdate = (payload: any) => {
      if (payload?.conferenceId && payload.conferenceId !== id) return;
      scheduleBoardRefresh();
    };

    const onDeleted = (payload: any) => {
      if (payload?.conferenceId === id) {
        toast.warning('Hội nghị này đã bị xóa');
        navigate('/admin/conferences');
      }
    };

    socket.on('conference:participant_checked_in', onCheckedIn);
    socket.on('conference:participant_checkin_cancelled', onAnyUpdate);
    socket.on('conference:participants_updated', onAnyUpdate);
    socket.on('conference:seats_updated', onAnyUpdate);
    socket.on('conference:opened', onAnyUpdate);
    socket.on('conference:closed', onAnyUpdate);
    socket.on('conference:updated', onAnyUpdate);
    socket.on('conference:deleted', onDeleted);

    const pollIv = window.setInterval(() => void loadBoard(true), 10000);

    return () => {
      if (id) socket.emit('leave:conference', id);
      socket.off('connect', joinRoom);
      socket.off('disconnect', onDisconnect);
      socket.off('conference:participant_checked_in', onCheckedIn);
      socket.off('conference:participant_checkin_cancelled', onAnyUpdate);
      socket.off('conference:participants_updated', onAnyUpdate);
      socket.off('conference:seats_updated', onAnyUpdate);
      socket.off('conference:opened', onAnyUpdate);
      socket.off('conference:closed', onAnyUpdate);
      socket.off('conference:updated', onAnyUpdate);
      socket.off('conference:deleted', onDeleted);
      window.clearInterval(pollIv);
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
    };
  }, [id, loadBoard, navigate, scheduleBoardRefresh]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // ignore
    }
  };

  // Group seats by row letter for the Live Hall Map
  const seatRows = useMemo(() => {
    if (!board?.seats?.length) return [];
    const grouped = new Map<string, Array<SeatCell & { num: number }>>();
    for (const s of board.seats) {
      const parsed = splitSeatRow(s.seatCode);
      const list = grouped.get(parsed.row) || [];
      list.push({ ...s, num: parsed.num });
      grouped.set(parsed.row, list);
    }
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
      .map(([row, cells]) => ({
        row,
        cells: cells.sort((x, y) => x.num - y.num || x.seatCode.localeCompare(y.seatCode)),
      }));
  }, [board?.seats]);

  const filteredDepartments = useMemo(() => {
    const list = board?.departments || [];
    const q = deptSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((d) => d.department.toLowerCase().includes(q));
  }, [board?.departments, deptSearch]);

  const maxTimelineCount = useMemo(() => {
    const tl = board?.timeline || [];
    return Math.max(1, ...tl.map((t) => t.count));
  }, [board?.timeline]);

  const dark = stageDark;
  const pageBg = dark
    ? 'bg-[#060d1f] text-slate-100'
    : 'bg-slate-50 text-slate-900';
  const cardBg = dark
    ? 'bg-slate-900/80 border-slate-800/90 backdrop-blur-md'
    : 'bg-white border-slate-200 shadow-xs';
  const mutedText = dark ? 'text-slate-400' : 'text-slate-500';

  if (loading && !board) {
    return (
      <div className={`min-h-screen flex items-center justify-center ${pageBg}`}>
        <div className="text-center space-y-3">
          <Radio className="w-10 h-10 text-emerald-400 mx-auto animate-pulse" />
          <div className="text-sm font-semibold">Đang kết nối Màn hình Live Hội nghị...</div>
        </div>
      </div>
    );
  }

  if (!board) {
    return (
      <div className={`min-h-screen flex flex-col items-center justify-center gap-4 p-6 ${pageBg}`}>
        <div className="text-base font-bold">Không tìm thấy Hội nghị</div>
        <Link
          to="/admin/conferences"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-4 h-4" /> Quay lại danh sách Hội nghị
        </Link>
      </div>
    );
  }

  const { conference, stats, recentCheckIns, timeline } = board;
  const activeSpotlight = spotlight || recentCheckIns[0] || null;
  const spotlightIsStaff = isStaffType(activeSpotlight?.personType);
  const staffPct = stats.staffTotal > 0 ? Math.round((stats.staffCheckedIn / stats.staffTotal) * 100) : 0;
  const studentPct = stats.studentTotal > 0 ? Math.round((stats.studentCheckedIn / stats.studentTotal) * 100) : 0;
  const isOpen = conference.status === 'OPEN';

  return (
    <div className={`min-h-screen lg:h-screen lg:overflow-hidden flex flex-col ${pageBg} transition-colors duration-200`}>
      {/* Top Broadcast Header */}
      <header
        className={`shrink-0 border-b px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 ${
          dark ? 'bg-[#0a142d]/95 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Link
            to={`/admin/conferences/${id}`}
            className={`p-2 rounded-xl border transition shrink-0 ${
              dark
                ? 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white hover:bg-slate-700'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
            title="Quay lại chi tiết Hội nghị"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${
                  isOpen
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${isOpen ? 'bg-emerald-400 animate-ping' : 'bg-amber-400'}`} />
                {isOpen ? 'TRỰC TIẾP' : vnLabel(conference.status).toUpperCase()}
              </span>
              <span
                className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                  dark ? 'bg-sky-500/15 text-sky-300' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {conference.code}
              </span>
              <span className={`hidden sm:inline-flex items-center gap-1 text-[11px] ${mutedText}`}>
                {socketOnline ? (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-400" /> Realtime
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-400" /> Đồng bộ định kỳ
                  </>
                )}
              </span>
            </div>
            <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight truncate mt-0.5">
              {conference.name}
            </h1>
            <div className={`text-[11px] sm:text-xs flex flex-wrap items-center gap-x-3 gap-y-0.5 ${mutedText}`}>
              {conference.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" /> {conference.location}
                </span>
              )}
              {conference.eventDate && <span>Ngày: {formatDateVN(conference.eventDate)}</span>}
              <span>Trường Đại học Sư phạm TP.HCM</span>
            </div>
          </div>
        </div>

        {/* Right: Digital Clock + Broadcast Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div
            className={`hidden md:flex flex-col items-end px-3.5 py-1.5 rounded-xl border ${
              dark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="font-mono text-lg font-extrabold tracking-wider tabular-nums leading-none text-sky-400">
              {clockText}
            </div>
            <div className={`text-[10px] mt-0.5 ${mutedText}`}>{dateText}</div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadBoard(true)}
              className={`p-2 rounded-xl border transition ${
                dark
                  ? 'border-slate-700 bg-slate-800/80 text-slate-300 hover:text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
              title="Làm mới ngay"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              className={`p-2 rounded-xl border transition ${
                soundEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                  : dark
                  ? 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-white'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-100'
              }`}
              title={soundEnabled ? 'Tắt âm thanh chào mừng' : 'Bật âm thanh chào mừng khi có người check-in'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setStageDark((d) => !d)}
              className={`p-2 rounded-xl border transition ${
                dark
                  ? 'border-slate-700 bg-slate-800/80 text-amber-300 hover:bg-slate-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
              title={dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Sân khấu (Tối)'}
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition"
              title="Toàn màn hình (Trình chiếu TV / LED)"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span className="hidden sm:inline">{isFullscreen ? 'Thu nhỏ' : 'Trình chiếu'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Dashboard Content */}
      <main className="flex-1 min-h-0 p-4 lg:p-5 flex flex-col gap-4 overflow-y-auto lg:overflow-hidden">
        {/* Top Executive KPI Banner */}
        <section className="shrink-0 grid grid-cols-2 lg:grid-cols-12 gap-3">
          {/* Giant Main Progress Card */}
          <div
            className={`col-span-2 lg:col-span-4 rounded-2xl border p-4 flex flex-col justify-between ${
              dark
                ? 'bg-gradient-to-br from-[#0e2244] via-[#0c1a36] to-[#081328] border-sky-500/30'
                : 'bg-gradient-to-br from-[#1e3a5f] to-[#0f294a] border-[#1e3a5f] text-white'
            }`}
          >
            <div className="flex items-center justify-between text-xs font-semibold text-sky-200">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" /> TỔNG TIẾN ĐỘ CHECK-IN
              </span>
              <span className="text-2xl font-black text-emerald-400 tabular-nums">{stats.percent}%</span>
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-4xl font-black tracking-tight text-white tabular-nums">
                {stats.checkedIn.toLocaleString('vi-VN')}
              </span>
              <span className="text-lg font-semibold text-sky-200/80 tabular-nums">
                / {stats.total.toLocaleString('vi-VN')} đại biểu
              </span>
            </div>
            <div className="mt-2.5 h-3 w-full rounded-full bg-slate-950/60 overflow-hidden p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-teal-400 to-sky-400 transition-all duration-700"
                style={{ width: `${Math.min(100, stats.percent)}%` }}
              />
            </div>
          </div>

          {/* Staff KPI */}
          <div className={`lg:col-span-2 rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}>
            <div className={`flex items-center justify-between text-xs font-semibold ${mutedText}`}>
              <span>Cán bộ / GV</span>
              <Briefcase className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-3xl font-black text-indigo-400 tabular-nums">{stats.staffCheckedIn}</span>
              <span className={`text-sm font-semibold tabular-nums ${mutedText}`}>/ {stats.staffTotal}</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <div className="h-full bg-indigo-500 rounded-full transition-all duration-500" style={{ width: `${staffPct}%` }} />
              </div>
              <span className="text-[11px] font-bold text-indigo-400 tabular-nums">{staffPct}%</span>
            </div>
          </div>

          {/* Student KPI */}
          <div className={`lg:col-span-2 rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}>
            <div className={`flex items-center justify-between text-xs font-semibold ${mutedText}`}>
              <span>Sinh viên</span>
              <GraduationCap className="w-4 h-4 text-sky-400" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-3xl font-black text-sky-400 tabular-nums">{stats.studentCheckedIn}</span>
              <span className={`text-sm font-semibold tabular-nums ${mutedText}`}>/ {stats.studentTotal}</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className={`flex-1 h-1.5 rounded-full overflow-hidden ${dark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                <div className="h-full bg-sky-500 rounded-full transition-all duration-500" style={{ width: `${studentPct}%` }} />
              </div>
              <span className="text-[11px] font-bold text-sky-400 tabular-nums">{studentPct}%</span>
            </div>
          </div>

          {/* Pending KPI */}
          <div className={`lg:col-span-2 rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}>
            <div className={`flex items-center justify-between text-xs font-semibold ${mutedText}`}>
              <span>Chưa check-in</span>
              <Clock className="w-4 h-4 text-amber-400" />
            </div>
            <div className="mt-1 text-3xl font-black text-amber-400 tabular-nums">
              {stats.pending.toLocaleString('vi-VN')}
            </div>
            <div className={`mt-2 text-[11px] ${mutedText}`}>Đang chờ tiếp đón</div>
          </div>

          {/* Seated Occupancy KPI */}
          <div className={`lg:col-span-2 rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}>
            <div className={`flex items-center justify-between text-xs font-semibold ${mutedText}`}>
              <span>Ghế đã có mặt</span>
              <Armchair className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-3xl font-black text-emerald-400 tabular-nums">{stats.seatedCheckedIn}</span>
              <span className={`text-sm font-semibold tabular-nums ${mutedText}`}>/ {stats.assignedSeats}</span>
            </div>
            <div className={`mt-2 text-[11px] ${mutedText}`}>Đã sắp chỗ ngồi</div>
          </div>
        </section>

        {/* Main 12-Column Live Stage */}
        <section className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* LEFT 5 COLS: Live Welcome Spotlight + Arrival Velocity Chart */}
          <div className="lg:col-span-5 flex flex-col gap-4 min-h-0">
            {/* Live Welcome Spotlight */}
            <div
              className={`flex-1 rounded-2xl border p-5 flex flex-col justify-between transition-all duration-500 ${
                spotlightPulse
                  ? dark
                    ? 'bg-gradient-to-br from-emerald-950/90 via-[#0c1d3d] to-[#08142b] border-emerald-400 ring-2 ring-emerald-400/50 shadow-2xl shadow-emerald-500/15'
                    : 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-300 shadow-lg'
                  : cardBg
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <Sparkles className={`w-4 h-4 ${spotlightPulse ? 'animate-spin' : ''}`} />
                  Chào mừng đại biểu vừa Check-in
                </div>
                {activeSpotlight?.checkedInAt && (
                  <span
                    className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded-full ${
                      dark ? 'bg-slate-800 text-slate-200' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {formatTimeOnlyVN(activeSpotlight.checkedInAt)}
                  </span>
                )}
              </div>

              {!activeSpotlight ? (
                <div className="my-auto py-8 text-center space-y-3">
                  <div
                    className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center ${
                      dark ? 'bg-slate-800/90 text-sky-400' : 'bg-slate-100 text-[#1e3a5f]'
                    }`}
                  >
                    <Radio className="w-8 h-8 animate-pulse" />
                  </div>
                  <div className="text-lg font-bold">Đang chờ đại biểu đầu tiên check-in…</div>
                  <p className={`text-xs max-w-sm mx-auto ${mutedText}`}>
                    Hệ thống tự động cập nhật trực tiếp ngay khi đại biểu quét thẻ NFC, mã QR hoặc được điểm danh từ Web / Windows / Android / CLI.
                  </p>
                </div>
              ) : (
                <div className="my-auto py-3 space-y-4">
                  <div className="flex items-center gap-4">
                    {/* Never render staff photos; only show student portrait if available */}
                    {!spotlightIsStaff && spotlightPhotoOk && activeSpotlight.personCode ? (
                      <img
                        src={`/api/students/photo/${encodeURIComponent(activeSpotlight.personCode)}`}
                        alt={activeSpotlight.fullName}
                        onError={() => setSpotlightPhotoOk(false)}
                        className="w-20 h-24 rounded-2xl object-cover border-2 border-emerald-400/70 shrink-0 bg-slate-800 shadow-lg"
                      />
                    ) : (
                      <div
                        className={`w-20 h-20 rounded-2xl shrink-0 flex items-center justify-center text-2xl font-black tracking-tight shadow-lg ${
                          spotlightIsStaff
                            ? 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white'
                            : 'bg-gradient-to-br from-sky-500 to-cyan-600 text-white'
                        }`}
                      >
                        {getInitials(activeSpotlight.fullName)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            spotlightIsStaff
                              ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/40'
                              : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                          }`}
                        >
                          {spotlightIsStaff ? (
                            <>
                              <Briefcase className="w-3.5 h-3.5" /> Cán bộ / Giảng viên
                            </>
                          ) : (
                            <>
                              <GraduationCap className="w-3.5 h-3.5" /> Sinh viên
                            </>
                          )}
                        </span>
                        <span className={`font-mono text-xs font-bold ${mutedText}`}>
                          {activeSpotlight.personCode}
                        </span>
                        {activeSpotlight.source && (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                              dark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {vnLabel(activeSpotlight.source)}
                          </span>
                        )}
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-black tracking-tight leading-tight break-words">
                        {activeSpotlight.fullName}
                      </h2>
                      <div className={`text-sm font-medium ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {activeSpotlight.department || '—'}
                        {activeSpotlight.position
                          ? ` • ${activeSpotlight.position}`
                          : !spotlightIsStaff && activeSpotlight.cohort
                          ? ` • ${activeSpotlight.cohort}`
                          : ''}
                      </div>
                    </div>
                  </div>

                  {/* GIANT SEAT CALLOUT */}
                  <div
                    className={`rounded-2xl p-4 flex items-center justify-between gap-4 border ${
                      activeSpotlight.seatCode
                        ? dark
                          ? 'bg-emerald-500/15 border-emerald-400/50'
                          : 'bg-emerald-100/80 border-emerald-300'
                        : dark
                        ? 'bg-slate-800/60 border-slate-700'
                        : 'bg-slate-100 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                          activeSpotlight.seatCode
                            ? 'bg-emerald-500 text-white'
                            : dark
                            ? 'bg-slate-700 text-slate-300'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        <Armchair className="w-6 h-6" />
                      </div>
                      <div>
                        <div className={`text-[11px] font-bold uppercase tracking-wider ${mutedText}`}>
                          Vị trí chỗ ngồi
                        </div>
                        <div className="text-xs font-medium mt-0.5">
                          {activeSpotlight.seatCode
                            ? 'Kính mời đại biểu di chuyển đến đúng số ghế'
                            : 'Chỗ ngồi tự do / chưa gán ghế cố định'}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`font-mono text-3xl sm:text-4xl font-black tracking-wider px-4 py-1.5 rounded-xl shrink-0 ${
                        activeSpotlight.seatCode
                          ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30'
                          : dark
                          ? 'bg-slate-800 text-slate-400'
                          : 'bg-white text-slate-400'
                      }`}
                    >
                      {activeSpotlight.seatCode || '—'}
                    </div>
                  </div>
                </div>
              )}

              <div className={`pt-2 border-t text-[11px] flex items-center justify-between ${dark ? 'border-slate-800' : 'border-slate-100'} ${mutedText}`}>
                <span>Cập nhật tự động qua WebSocket từ Web • Windows • Android • CLI</span>
                <span className="font-semibold text-emerald-400">HCMUE LIVE</span>
              </div>
            </div>

            {/* Arrival Velocity Chart */}
            <div className={`shrink-0 rounded-2xl border p-4 ${cardBg}`}>
              <div className="flex items-center justify-between mb-3">
                <div className="inline-flex items-center gap-2 text-xs font-bold">
                  <Activity className="w-4 h-4 text-sky-400" />
                  Nhịp độ check-in (mỗi 5 phút)
                </div>
                <span className={`text-[11px] ${mutedText}`}>{timeline.length} khung giờ</span>
              </div>
              {timeline.length === 0 ? (
                <div className={`h-24 flex items-center justify-center text-xs ${mutedText}`}>
                  Chưa có dữ liệu nhịp độ check-in
                </div>
              ) : (
                <div className="h-24 flex items-end gap-1.5 pt-2">
                  {timeline.map((bucket) => {
                    const heightPct = Math.max(12, Math.round((bucket.count / maxTimelineCount) * 100));
                    return (
                      <div key={bucket.label} className="flex-1 flex flex-col items-center gap-1 min-w-0 group">
                        <span className="text-[10px] font-bold text-sky-400 tabular-nums leading-none">
                          {bucket.count}
                        </span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-md bg-gradient-to-t from-sky-600 to-emerald-400 transition-all duration-500 min-h-[6px]"
                            style={{ height: `${heightPct}%` }}
                            title={`${bucket.label}: ${bucket.count} đại biểu`}
                          />
                        </div>
                        <span className={`text-[9px] font-mono truncate max-w-full ${mutedText}`}>
                          {bucket.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT 7 COLS: Switchable Live Feed + Department Leaderboard + Live Hall Seat Map */}
          <div className={`lg:col-span-7 rounded-2xl border flex flex-col min-h-[420px] lg:min-h-0 overflow-hidden ${cardBg}`}>
            {/* View Switcher Bar */}
            <div
              className={`shrink-0 px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
                dark ? 'border-slate-800' : 'border-slate-200'
              }`}
            >
              <div className={`inline-flex p-1 rounded-xl gap-1 ${dark ? 'bg-slate-800/90' : 'bg-slate-100'}`}>
                {(
                  [
                    ['OVERVIEW', 'Tổng hợp trực tiếp', Users],
                    ['DEPARTMENTS', `Theo đơn vị (${board.departments.length})`, Building2],
                    ['SEATS', `Sơ đồ hội trường (${board.seats.length})`, LayoutGrid],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setViewTab(key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      viewTab === key
                        ? 'bg-sky-600 text-white shadow-sm'
                        : dark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>

              {viewTab === 'DEPARTMENTS' && (
                <div className="relative w-52">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={deptSearch}
                    onChange={(e) => setDeptSearch(e.target.value)}
                    placeholder="Lọc đơn vị..."
                    className={`w-full pl-8 pr-2.5 py-1.5 rounded-lg border text-xs outline-none ${
                      dark
                        ? 'bg-slate-800 border-slate-700 text-white placeholder:text-slate-400 focus:border-sky-500'
                        : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-[#1e3a5f]'
                    }`}
                  />
                </div>
              )}

              {viewTab === 'SEATS' && (
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-3 rounded bg-emerald-500 inline-block" /> Đã có mặt
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className={`w-3 h-3 rounded inline-block border ${dark ? 'bg-slate-800 border-slate-600' : 'bg-slate-100 border-slate-300'}`} /> Chưa đến
                  </span>
                </div>
              )}
            </div>

            {/* TAB 1: OVERVIEW (Recent Check-ins + Top Departments side-by-side) */}
            {viewTab === 'OVERVIEW' && (
              <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-800/60 overflow-hidden">
                {/* Recent Check-in Ticker */}
                <div className="md:col-span-7 flex flex-col min-h-0 overflow-hidden">
                  <div className={`shrink-0 px-4 py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-between ${mutedText}`}>
                    <span>Vừa Check-in ({recentCheckIns.length})</span>
                    <span className="text-[11px] font-normal">Mới nhất lên đầu</span>
                  </div>
                  <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
                    {recentCheckIns.length === 0 ? (
                      <div className={`py-12 text-center text-xs ${mutedText}`}>Chưa có đại biểu nào điểm danh</div>
                    ) : (
                      recentCheckIns.map((p, idx) => {
                        const staff = isStaffType(p.personType);
                        const isFresh = idx === 0 || (recentGlowIds[p.id] && Date.now() - recentGlowIds[p.id] < 60000);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setSpotlightPhotoOk(true);
                              setSpotlight(p);
                            }}
                            className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2.5 transition ${
                              isFresh
                                ? dark
                                  ? 'bg-emerald-500/10 border-emerald-500/40 hover:bg-emerald-500/15'
                                  : 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100/70'
                                : dark
                                ? 'bg-slate-800/50 border-slate-800 hover:bg-slate-800'
                                : 'bg-slate-50/70 border-slate-200/80 hover:bg-slate-100'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                    staff
                                      ? 'bg-indigo-500/20 text-indigo-300'
                                      : 'bg-sky-500/20 text-sky-400'
                                  }`}
                                >
                                  {staff ? 'CB' : 'SV'}
                                </span>
                                <span className="font-bold text-sm truncate">{p.fullName}</span>
                              </div>
                              <div className={`text-[11px] truncate mt-0.5 ${mutedText}`}>
                                <span className="font-mono">{p.personCode}</span> • {p.department || '—'}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {p.seatCode && (
                                <span className="font-mono text-xs font-black px-2 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                                  {p.seatCode}
                                </span>
                              )}
                              <span className={`font-mono text-[11px] tabular-nums ${mutedText}`}>
                                {formatTimeOnlyVN(p.checkedInAt)}
                              </span>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Top Departments Progress */}
                <div className="md:col-span-5 flex flex-col min-h-0 overflow-hidden">
                  <div className={`shrink-0 px-4 py-2.5 text-xs font-bold uppercase tracking-wider flex items-center justify-between ${mutedText}`}>
                    <span>Tiến độ Đơn vị</span>
                    <button
                      type="button"
                      onClick={() => setViewTab('DEPARTMENTS')}
                      className="text-[11px] text-sky-400 hover:underline font-semibold normal-case"
                    >
                      Xem tất cả
                    </button>
                  </div>
                  <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2.5">
                    {board.departments.length === 0 ? (
                      <div className={`py-12 text-center text-xs ${mutedText}`}>Chưa có dữ liệu đơn vị</div>
                    ) : (
                      board.departments.slice(0, 20).map((d) => (
                        <div
                          key={d.department}
                          className={`rounded-xl border p-2.5 ${
                            dark ? 'bg-slate-800/40 border-slate-800' : 'bg-slate-50 border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold truncate" title={d.department}>
                              {d.department}
                            </span>
                            <span className="font-mono font-bold shrink-0 tabular-nums">
                              <span className="text-emerald-400">{d.checkedIn}</span>
                              <span className={mutedText}>/{d.total}</span>
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2">
                            <div className={`flex-1 h-2 rounded-full overflow-hidden ${dark ? 'bg-slate-900' : 'bg-slate-200'}`}>
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${
                                  d.percent >= 100
                                    ? 'bg-emerald-400'
                                    : d.percent >= 50
                                    ? 'bg-sky-400'
                                    : 'bg-amber-400'
                                }`}
                                style={{ width: `${Math.min(100, d.percent)}%` }}
                              />
                            </div>
                            <span
                              className={`text-[10px] font-bold w-8 text-right tabular-nums ${
                                d.percent >= 100 ? 'text-emerald-400' : mutedText
                              }`}
                            >
                              {d.percent}%
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: FULL DEPARTMENT LEADERBOARD */}
            {viewTab === 'DEPARTMENTS' && (
              <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
                {filteredDepartments.length === 0 ? (
                  <div className={`col-span-full py-12 text-center text-xs ${mutedText}`}>
                    Không tìm thấy đơn vị phù hợp
                  </div>
                ) : (
                  filteredDepartments.map((d, idx) => (
                    <div
                      key={d.department}
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        d.percent >= 100
                          ? dark
                            ? 'bg-emerald-500/10 border-emerald-500/40'
                            : 'bg-emerald-50 border-emerald-200'
                          : dark
                          ? 'bg-slate-800/45 border-slate-800'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate" title={d.department}>
                            #{idx + 1} {d.department}
                          </div>
                          <div className={`text-[11px] mt-0.5 ${mutedText}`}>
                            {d.staffTotal > 0 && `CB: ${d.staffCheckedIn}/${d.staffTotal}`}
                            {d.staffTotal > 0 && d.studentTotal > 0 && ' • '}
                            {d.studentTotal > 0 && `SV: ${d.studentCheckedIn}/${d.studentTotal}`}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-sm font-black tabular-nums">
                            <span className="text-emerald-400">{d.checkedIn}</span>
                            <span className={mutedText}>/{d.total}</span>
                          </div>
                          <div className={`text-[11px] font-bold ${d.percent >= 100 ? 'text-emerald-400' : 'text-sky-400'}`}>
                            {d.percent}%
                          </div>
                        </div>
                      </div>
                      <div className={`h-2 rounded-full overflow-hidden ${dark ? 'bg-slate-900' : 'bg-slate-200'}`}>
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            d.percent >= 100 ? 'bg-emerald-400' : 'bg-gradient-to-r from-sky-500 to-emerald-400'
                          }`}
                          style={{ width: `${Math.min(100, d.percent)}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: LIVE HALL SEAT MAP */}
            {viewTab === 'SEATS' && (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-auto p-4 space-y-4">
                  <div
                    className={`mx-auto max-w-md py-2 px-4 rounded-xl text-center text-xs font-black tracking-widest uppercase border ${
                      dark
                        ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                        : 'bg-[#1e3a5f]/10 border-[#1e3a5f]/30 text-[#1e3a5f]'
                    }`}
                  >
                    SÂN KHẤU / ĐOÀN CHỦ TỌA
                  </div>

                  {seatRows.length === 0 ? (
                    <div className={`py-12 text-center text-xs ${mutedText}`}>
                      Hội nghị này chưa có đại biểu nào được gán số ghế.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {seatRows.map(({ row, cells }) => (
                        <div key={row} className="flex items-start gap-2.5">
                          <div
                            className={`w-7 h-8 rounded-lg flex items-center justify-center font-mono text-xs font-black shrink-0 ${
                              dark ? 'bg-slate-800 text-sky-300' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {row}
                          </div>
                          <div className="flex flex-wrap gap-1.5 flex-1">
                            {cells.map((cell) => {
                              const checked = Boolean(cell.checkedInAt);
                              const fresh = Boolean(recentGlowIds[cell.id] && Date.now() - recentGlowIds[cell.id] < 60000);
                              return (
                                <button
                                  key={cell.id}
                                  type="button"
                                  onMouseEnter={() => setHoveredSeat(cell)}
                                  onClick={() => {
                                    setHoveredSeat(cell);
                                    if (checked) {
                                      setSpotlightPhotoOk(true);
                                      setSpotlight({
                                        id: cell.id,
                                        personCode: cell.personCode,
                                        fullName: cell.fullName,
                                        department: cell.department,
                                        position: null,
                                        cohort: null,
                                        personType: cell.personType,
                                        seatCode: cell.seatCode,
                                        checkedInAt: cell.checkedInAt,
                                      });
                                    }
                                  }}
                                  className={`px-2 py-1.5 min-w-[46px] rounded-lg font-mono text-[11px] font-bold border transition ${
                                    fresh
                                      ? 'bg-emerald-500 text-white border-amber-300 ring-2 ring-amber-400 animate-pulse'
                                      : checked
                                      ? 'bg-emerald-500/85 text-white border-emerald-400 hover:bg-emerald-500'
                                      : dark
                                      ? 'bg-slate-800/70 text-slate-400 border-slate-700 hover:border-slate-500'
                                      : 'bg-slate-100 text-slate-500 border-slate-200 hover:border-slate-400'
                                  }`}
                                  title={`${cell.seatCode} — ${cell.fullName} (${cell.department})`}
                                >
                                  {cell.seatCode}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Selected/Hovered Seat Footer Info */}
                <div
                  className={`shrink-0 px-4 py-2.5 border-t text-xs flex flex-wrap items-center justify-between gap-2 ${
                    dark ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  {hoveredSeat ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono font-black px-2 py-0.5 rounded bg-sky-500/20 text-sky-400">
                          {hoveredSeat.seatCode}
                        </span>
                        <span className="font-bold truncate">{hoveredSeat.fullName}</span>
                        <span className={`text-[11px] truncate ${mutedText}`}>
                          ({hoveredSeat.personCode} • {hoveredSeat.department})
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-bold ${
                          hoveredSeat.checkedInAt ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {hoveredSeat.checkedInAt
                          ? `✓ Đã có mặt lúc ${formatTimeOnlyVN(hoveredSeat.checkedInAt)}`
                          : 'Chưa check-in'}
                      </span>
                    </>
                  ) : (
                    <span className={mutedText}>Di chuột hoặc bấm vào số ghế để xem thông tin đại biểu</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
