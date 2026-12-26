import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Armchair,
  CheckCircle2,
  Clock,
  Maximize2,
  Minimize2,
  Play,
  Radio,
  ScanLine,
  Search,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import NfcHardwareBar from '../components/NfcHardwareBar';
import { api } from '../services/api';
import { formatDateTimeVN, playBeep, vnLabel } from '../utils/format';
import { getSocket } from '../services/socket';
import { toast } from 'sonner';

const isStaffType = (pt?: string | null) => pt === 'CAN_BO' || pt === 'GIANG_VIEN_CBNV';

export default function ConferenceScanPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();

  const [conference, setConference] = useState<any>(null);
  const [participants, setParticipants] = useState<any[]>([]);
  const [result, setResult] = useState<any>(null);
  const [resultPhotoOk, setResultPhotoOk] = useState(true);
  const [history, setHistory] = useState<any[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [opening, setOpening] = useState(false);
  const [addingWalkIn, setAddingWalkIn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);

  const loadData = async () => {
    try {
      const [c, p] = await Promise.all([
        api.get(`/conferences/${id}`),
        api.get(`/conferences/${id}/participants`),
      ]);
      setConference(c.data);
      setParticipants(p.data || []);
    } catch (e: any) {
      toast.error(e.message || 'Không thể tải dữ liệu Hội nghị');
    }
  };

  useEffect(() => {
    loadData();
    const socket = getSocket();
    const refresh = (payload: any) => {
      if (!payload?.conferenceId || payload.conferenceId === id) loadData();
    };
    const onDeleted = (payload: any) => {
      if (payload?.conferenceId === id) {
        toast.warning('Hội nghị này đã bị xóa');
        navigate('/admin/conferences');
      }
    };
    const evs = [
      'conference:opened',
      'conference:closed',
      'conference:updated',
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
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // ignore
    }
  };

  const recordOutcome = (data: any, method: string) => {
    const stamped = { ...data, method, at: new Date().toISOString() };
    setResultPhotoOk(true);
    setResult(stamped);
    setHistory((old) => [stamped, ...old].slice(0, 15));
    if (data.success) {
      if (soundEnabled) playBeep(data.status === 'DUPLICATE' ? 'warning' : 'success');
      if (navigator.vibrate) navigator.vibrate(data.status === 'DUPLICATE' ? [80, 60, 80] : 100);
      loadData();
    } else {
      if (soundEnabled) playBeep('error');
      if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
    }
  };

  const scanNfc = async (uid: string) => {
    if (busy.current || !uid.trim()) return;
    busy.current = true;
    try {
      const data = await api.post(`/conferences/${id}/scan/nfc`, {
        uid,
        requestId: crypto.randomUUID(),
        platform: 'WEB',
      });
      recordOutcome(data, 'NFC');
    } catch (e: any) {
      recordOutcome(e.data || { success: false, status: 'ERROR', message: e.message || 'Lỗi quét thẻ NFC' }, 'NFC');
    } finally {
      window.setTimeout(() => {
        busy.current = false;
      }, 300);
    }
  };

  const scanAutoInput = async (raw: string) => {
    if (busy.current || !raw.trim()) return;
    busy.current = true;
    try {
      const data = await api.post(`/conferences/${id}/scan/auto`, {
        input: raw,
        requestId: crypto.randomUUID(),
        platform: 'WEB',
      });
      recordOutcome(data, data.source || 'QR');
    } catch (e: any) {
      recordOutcome(e.data || { success: false, status: 'ERROR', message: e.message || 'Lỗi quét mã' }, 'QR');
    } finally {
      window.setTimeout(() => {
        busy.current = false;
      }, 300);
    }
  };

  const submitUnified = async (e?: React.FormEvent, explicitInput?: string) => {
    e?.preventDefault();
    const val = (explicitInput ?? manualInput).trim();
    if (!val || submittingCode) return;
    setSubmittingCode(true);
    try {
      const data = await api.post(`/conferences/${id}/scan/auto`, {
        input: val,
        requestId: crypto.randomUUID(),
        platform: 'WEB',
      });
      recordOutcome(data, data.source || 'CODE');
      setManualInput('');
    } catch (e: any) {
      recordOutcome(e.data || { success: false, status: 'ERROR', message: e.message || 'Không tìm thấy đại biểu' }, 'CODE');
      setManualInput('');
    } finally {
      setSubmittingCode(false);
      inputRef.current?.focus();
    }
  };

  const handleWalkInAddAndCheckIn = async () => {
    if (!result?.participant?.personId || addingWalkIn) return;
    setAddingWalkIn(true);
    try {
      await api.post(`/conferences/${id}/participants`, {
        studentIds: [result.participant.personId],
        autoCheckIn: true,
      });
      const updatedOutcome = {
        success: true,
        status: 'RECORDED',
        message: 'Đã thêm vào Hội nghị và điểm danh thành công',
        personType: result.personType || result.participant.personType,
        participant: result.participant,
        checkedInAt: new Date().toISOString(),
      };
      recordOutcome(updatedOutcome, 'MANUAL');
      toast.success(`Đã thêm & điểm danh ${result.participant.fullName}`);
    } catch (e: any) {
      toast.error(e.message || 'Không thể thêm đại biểu');
    } finally {
      setAddingWalkIn(false);
      inputRef.current?.focus();
    }
  };

  const openConferenceNow = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await api.patch(`/conferences/${id}/status`, { status: 'OPEN' });
      toast.success('Đã mở điểm danh Hội nghị');
      await loadData();
    } catch (e: any) {
      toast.error(e.message || 'Không thể mở Hội nghị');
    } finally {
      setOpening(false);
    }
  };

  const liveStats = useMemo(() => {
    let checked = 0;
    let staffTotal = 0;
    let staffChecked = 0;
    let svTotal = 0;
    let svChecked = 0;
    for (const p of participants) {
      const c = Boolean(p.checkedInAt);
      if (c) checked++;
      if (isStaffType(p.student?.personType)) {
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
      staffTotal,
      staffChecked,
      svTotal,
      svChecked,
      pct: participants.length > 0 ? Math.round((checked / participants.length) * 100) : 0,
    };
  }, [participants]);

  const quickSuggestions = useMemo(() => {
    const q = manualInput.trim().toLowerCase();
    if (q.length < 2) return [];
    return participants
      .filter((p) => {
        const code = (p.employeeCodeSnapshot || p.student?.studentNo || '').toLowerCase();
        const name = (p.fullNameSnapshot || p.student?.fullName || '').toLowerCase();
        const dept = (p.departmentSnapshot || p.student?.department || '').toLowerCase();
        const seat = (p.seatCode || '').toLowerCase();
        return code.includes(q) || name.includes(q) || dept.includes(q) || seat.includes(q);
      })
      .slice(0, 6);
  }, [participants, manualInput]);

  const isStaffResult = isStaffType(result?.personType || result?.participant?.personType);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={`/admin/conferences/${id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#1e3a5f] dark:hover:text-sky-400">
            <ArrowLeft className="h-3.5 w-3.5" /> Quay lại chi tiết Hội nghị
          </Link>
          <h1 className="mt-1 flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
            <ScanLine className="h-5 w-5 text-[#1e3a5f] dark:text-sky-400" />
            {conference?.name || 'Điểm danh Hội nghị'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {conference?.code || '—'} · {conference?.location || 'Chưa có địa điểm'} · Áp dụng cho cả Cán bộ/GV &amp; Sinh viên
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={`/admin/conferences/${id}/live`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-2 text-xs font-semibold text-white transition"
            title="Mở Màn hình Live trình chiếu (tab mới)"
          >
            <Radio className="h-3.5 w-3.5" /> Màn hình Live
          </Link>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50"
            title={soundEnabled ? 'Tắt âm thanh' : 'Bật âm thanh'}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50"
            title={isFullscreen ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
          {conference && conference.status !== 'OPEN' && (
            <button
              type="button"
              disabled={opening}
              onClick={openConferenceNow}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" /> {opening ? 'Đang mở...' : 'Mở điểm danh ngay'}
            </button>
          )}
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${
              conference?.status === 'OPEN'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
            }`}
          >
            {conference ? vnLabel(conference.status) : '…'}
          </span>
        </div>
      </div>

      {/* Live Attendance Progress Bar + Staff / Student Breakdown */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3.5 text-xs">
          <div className="flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-emerald-600" />
            <span>Đã điểm danh:</span>
            <strong className="text-base text-emerald-600 tabular-nums">{liveStats.checked}</strong>
            <span className="text-slate-400">/ {liveStats.total}</span>
          </div>
          {liveStats.staffTotal > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-semibold tabular-nums">
              Cán bộ: {liveStats.staffChecked}/{liveStats.staffTotal}
            </span>
          )}
          {liveStats.svTotal > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold tabular-nums">
              Sinh viên: {liveStats.svChecked}/{liveStats.svTotal}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 flex-1 min-w-[180px] max-w-sm">
          <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-500 transition-all duration-300" style={{ width: `${liveStats.pct}%` }} />
          </div>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums w-10 text-right">{liveStats.pct}%</span>
        </div>
      </div>

      {/* Hero Scan Result Card */}
      {result && (
        <div
          className={`rounded-2xl border-2 p-5 shadow-sm transition-all ${
            !result.success
              ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100'
              : result.status === 'DUPLICATE'
              ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100'
              : 'border-emerald-400 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/10 dark:border-white/10">
            <div className="flex items-center gap-2 text-base font-bold">
              {result.success ? <CheckCircle2 className="h-6 w-6 shrink-0" /> : <AlertTriangle className="h-6 w-6 shrink-0" />}
              <span>{result.message}</span>
            </div>
            <span className="text-xs font-semibold opacity-80">{formatDateTimeVN(result.checkedInAt || result.at)}</span>
          </div>

          {result.participant && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                {/* Only render student ID card photo for SINH_VIEN (never for staff!) */}
                {!isStaffResult && resultPhotoOk && result.participant.personCode && (
                  <img
                    src={`/api/students/photo/${encodeURIComponent(result.participant.personCode)}`}
                    alt={result.participant.fullName}
                    onError={() => setResultPhotoOk(false)}
                    className="w-16 h-20 rounded-xl object-cover border border-black/10 shrink-0 bg-white"
                  />
                )}
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xl font-bold leading-tight">{result.participant.fullName}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        isStaffResult
                          ? 'bg-indigo-600 text-white'
                          : 'bg-sky-600 text-white'
                      }`}
                    >
                      {isStaffResult ? 'Cán bộ / Giảng viên' : `Sinh viên${result.participant.cohort ? ` (${result.participant.cohort})` : ''}`}
                    </span>
                  </div>
                  <div className="text-xs opacity-90">
                    Mã định danh: <strong className="font-mono">{result.participant.personCode}</strong>
                  </div>
                  <div className="text-xs opacity-90">
                    {result.participant.department || 'Chưa rõ đơn vị'}
                    {isStaffResult && result.participant.position ? ` · ${result.participant.position}` : ''}
                  </div>
                  {result.rfidUpdated && (
                    <div className="inline-block mt-1 px-2 py-0.5 rounded bg-sky-600 text-white text-[11px] font-bold">
                      {result.rfidUpdateType === 'AUTO_REGISTER'
                        ? 'Đã tự động liên kết thẻ NFC mới'
                        : 'Đã tự động cập nhật thẻ NFC thay thế'}
                    </div>
                  )}
                </div>
              </div>

              {result.success ? (
                <div className="rounded-2xl bg-[#1e3a5f] text-white px-6 py-3.5 text-center shadow-md min-w-[145px]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-200 flex items-center justify-center gap-1">
                    <Armchair className="h-3.5 w-3.5" /> Vị trí ghế ngồi
                  </div>
                  <div className="mt-0.5 text-3xl font-black font-mono tracking-wide">
                    {result.participant.seatCode || 'Tự do'}
                  </div>
                </div>
              ) : result.status === 'PERSON_NOT_REGISTERED_FOR_CONFERENCE' && result.participant.personId && conference?.status === 'OPEN' ? (
                <button
                  type="button"
                  disabled={addingWalkIn}
                  onClick={handleWalkInAddAndCheckIn}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-4 py-3 text-xs font-bold text-white shadow-md disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {addingWalkIn ? 'Đang thêm...' : 'Thêm vào Hội nghị & Điểm danh ngay'}
                </button>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* Unified Single Scan Stream (NFC + QR + Mã CB / MSSV + Name Lookup; Mobile NFC button only on phones) */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
          <ScanLine className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" /> Quét điểm danh (NFC / QR / MSSV / Mã CB)
        </div>
        <form onSubmit={(e) => submitUnified(e)} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              autoFocus
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="Quét thẻ NFC, mã QR, nhập MSSV / Mã CB hoặc tìm tên đại biểu..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f]"
            />
          </div>
          <button
            type="submit"
            disabled={submittingCode || !manualInput.trim()}
            className="rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {submittingCode ? 'Đang xử lý...' : 'Điểm danh'}
          </button>
        </form>

        <div className="empty:hidden">
          <NfcHardwareBar onUid={scanNfc} onQr={scanAutoInput} compact />
        </div>

        {quickSuggestions.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-52 overflow-y-auto text-xs">
            {quickSuggestions.map((p) => {
              const code = p.employeeCodeSnapshot || p.student?.studentNo || '';
              const staff = isStaffType(p.student?.personType);
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span>{p.fullNameSnapshot || p.student?.fullName}</span>
                      <span className="font-mono text-slate-500 font-normal">({code})</span>
                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${staff ? 'bg-indigo-50 text-indigo-700' : 'bg-sky-50 text-sky-700'}`}>
                        {staff ? 'Cán bộ' : 'Sinh viên'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {p.departmentSnapshot || p.student?.department || '—'}
                      {p.seatCode ? ` · Ghế ${p.seatCode}` : ''}
                    </div>
                  </div>
                  {p.checkedInAt ? (
                    <span className="text-[11px] font-semibold text-emerald-600 shrink-0">Đã điểm danh</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => submitUnified(undefined, code)}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                    >
                      Check-in
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Scans History */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-400" /> Lượt quét gần nhất ({history.length})
          </h2>
          {history.length > 0 && (
            <button type="button" onClick={() => setHistory([])} className="text-xs text-slate-400 hover:text-slate-600">
              Xóa danh sách hiển thị
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">Chưa có lượt quét nào trong phiên làm việc này.</p>
        ) : (
          <div className="space-y-1.5">
            {history.map((item, index) => (
              <div
                key={`${item.participant?.id || item.status}-${index}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">{formatDateTimeVN(item.at).split(' ')[1]}</span>
                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                    {item.participant?.fullName || item.message}
                  </span>
                  {item.participant?.personCode && <span className="font-mono text-slate-500">({item.participant.personCode})</span>}
                  {item.participant?.seatCode && (
                    <span className="font-mono font-bold px-2 py-0.5 rounded bg-[#1e3a5f] text-white text-[10px]">
                      Ghế {item.participant.seatCode}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                    {vnLabel(item.method)}
                  </span>
                  <span
                    className={`font-semibold px-2 py-0.5 rounded-full text-[11px] ${
                      !item.success
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : item.status === 'DUPLICATE'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {vnLabel(item.status)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
