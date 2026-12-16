import React, { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertTriangle,
  Volume2,
  VolumeX,
  Link2,
  RefreshCw,
  Smartphone,
  ShieldAlert,
} from 'lucide-react';
import NfcHardwareBar from '../components/NfcHardwareBar';
import { looksLikeQrPayload } from '../services/nfcHardware';
import { api, ApiError } from '../services/api';
import { playBeep, formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

export default function MobileScanPage() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [rounds, setRounds] = useState<any[]>([]);
  const [roundId, setRoundId] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
  const [forbiddenMessage, setForbiddenMessage] = useState<string | null>(null);
  const [pairCode, setPairCode] = useState('');

  const [mode, setMode] = useState<'NFC' | 'QR' | 'MANUAL'>('MANUAL');
  const [manualInput, setManualInput] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [scanning, setScanning] = useState(false);

  const [lastResult, setLastResult] = useState<any>(null);
  const [recentScans, setRecentScans] = useState<any[]>([]);
  const lastScanRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });

  const loadSessions = async () => {
    try {
      const res = await api.get('/attendance/sessions?status=OPEN');
      const list = res.data || [];
      setSessions(list);
      setNeedsAuth(false);
      setForbiddenMessage(null);
      if (list.length > 0 && !sessionId) {
        const qs = new URLSearchParams(window.location.search);
        const qsSess = qs.get('sessionId');
        const qsRound = qs.get('roundId');
        const picked = (qsSess && list.find((s: any) => s.id === qsSess)) || list[0];
        setSessionId(picked.id);
        setRounds(picked.rounds || []);
        if (qsRound && picked.rounds?.some((r: any) => r.id === qsRound)) {
          setRoundId(qsRound);
        } else if (picked.rounds?.length > 0) {
          setRoundId(picked.rounds[0].id);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setForbiddenMessage(err.message || 'Tài khoản hiện tại không có quyền điểm danh.');
        setNeedsAuth(false);
      } else {
        setForbiddenMessage(null);
        setNeedsAuth(true);
      }
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleSessionChange = (newId: string) => {
    setSessionId(newId);
    const found = sessions.find((s) => s.id === newId);
    const rList = found?.rounds || [];
    setRounds(rList);
    setRoundId(rList[0]?.id || '');
  };

  const handlePair = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.post('/devices/pair', {
        code: pairCode,
        name: `Điện thoại điểm danh (${navigator.platform || 'Mobile'})`,
        deviceType: 'MOBILE_HANDHELD',
        platform: /Android/i.test(navigator.userAgent) ? 'ANDROID' : 'MOBILE_WEB',
      });
      localStorage.setItem('hcmue_device_token', res.token);
      toast.success(`Đã ghép nối: ${res.name}`);
      loadSessions();
    } catch (err: any) {
      toast.error(err?.message || 'Mã ghép nối không hợp lệ');
    }
  };

  const submitScan = async (scanMode: 'NFC' | 'QR' | 'MANUAL', val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    const now = Date.now();
    if (lastScanRef.current.val === trimmed && now - lastScanRef.current.ts < 2500) return;
    lastScanRef.current = { val: trimmed, ts: now };

    setScanning(true);
    try {
      const endpoint = scanMode === 'NFC' ? '/scan/nfc' : scanMode === 'QR' ? '/scan/qr' : '/scan/student-no';
      const key = scanMode === 'NFC' ? 'uid' : scanMode === 'QR' ? 'qr' : 'studentNo';
      const res = await api.post(endpoint, {
        [key]: trimmed,
        sessionId: sessionId || undefined,
        roundId: roundId || undefined,
        platform: 'MOBILE_WEB',
      });
      setLastResult(res);
      if (soundOn) playBeep(res.attendance?.status === 'DUPLICATE' ? 'warning' : 'success');
      if (navigator.vibrate) navigator.vibrate(res.attendance?.status === 'DUPLICATE' ? [80, 60, 80] : 100);
      if (res.student) {
        setRecentScans((prev) => [{ ...res, scannedAt: new Date().toISOString() }, ...prev].slice(0, 15));
      }
      setManualInput('');
    } catch (err: any) {
      setLastResult({ success: false, message: err?.message || 'Không tìm thấy sinh viên' });
      if (soundOn) playBeep('error');
      if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex flex-col max-w-md mx-auto shadow-xl">
      {/* Mobile Header */}
      <header className="bg-[#1e3a5f] text-white px-4 py-3.5 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-5 h-5" />
          <div>
            <div className="font-bold text-sm leading-tight">Điểm danh lưu động</div>
            <div className="text-[11px] text-sky-200">Trường ĐH Sư phạm TP.HCM</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setSoundOn((s) => !s)} className="p-2 rounded-xl bg-white/10 hover:bg-white/20">
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button type="button" onClick={loadSessions} className="p-2 rounded-xl bg-white/10 hover:bg-white/20">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="p-4 space-y-4 flex-1">
        {forbiddenMessage ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-rose-200 dark:border-rose-800 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-700 dark:text-rose-300">
              <ShieldAlert className="w-4 h-4 shrink-0" /> Không có quyền điểm danh
            </div>
            <p className="text-slate-600 dark:text-slate-300">{forbiddenMessage}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to="/admin/portal"
                className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold"
              >
                Về trang chính
              </Link>
              <Link
                to="/login"
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
              >
                Đăng nhập khác
              </Link>
            </div>
          </div>
        ) : needsAuth ? (
          <form onSubmit={handlePair} className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#1e3a5f] dark:text-sky-400">
              <Link2 className="w-4 h-4" /> Ghép nối điện thoại điểm danh
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Nhập mã ghép nối 6 ký tự từ mục Quản lý thiết bị, hoặc{' '}
              <Link to="/login" className="underline text-[#1e3a5f] dark:text-sky-400 font-semibold">
                đăng nhập tài khoản có quyền điểm danh
              </Link>
              .
            </p>
            <input
              type="text"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
              placeholder="Nhập mã ghép nối"
              className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-center font-mono text-lg uppercase tracking-widest outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-bold text-sm">
              Kết nối thiết bị
            </button>
          </form>
        ) : (
          <>
            {/* Session & Round Selector */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-xs border border-slate-200 dark:border-slate-800 space-y-2.5">
              <label className="block text-[11px] font-bold uppercase text-slate-400">Buổi điểm danh đang mở</label>
              <select
                value={sessionId}
                onChange={(e) => handleSessionChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-semibold"
              >
                <option value="">Chỉ tra cứu &amp; cập nhật thẻ</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {rounds.length > 1 && (
                <select
                  value={roundId}
                  onChange={(e) => setRoundId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold"
                >
                  {rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.roundName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Unified NFC & KAW QR Hardware Bar (Android Web NFC / PC ACR1252 + KAW QR) */}
            <NfcHardwareBar
              sessionId={sessionId}
              roundId={roundId}
              onUid={(uid) => submitScan('NFC', uid)}
              onQr={(qr) => submitScan('QR', qr)}
            />

            {/* Quick Manual Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const effectiveMode = mode !== 'QR' && looksLikeQrPayload(manualInput) ? 'QR' : mode;
                submitScan(effectiveMode, manualInput);
              }}
              className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 shadow-xs border border-slate-200 dark:border-slate-800 flex gap-2"
            >
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as any)}
                className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-bold"
              >
                <option value="MANUAL">MSSV</option>
                <option value="NFC">UID</option>
                <option value="QR">QR</option>
              </select>
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Nhập MSSV / UID..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={scanning || !manualInput.trim()}
                className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-bold disabled:opacity-50"
              >
                Gửi
              </button>
            </form>

            {/* Instant Result Card */}
            {lastResult && (
              <div
                className={`p-4 rounded-2xl border-2 shadow-sm ${
                  lastResult.success
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-400 dark:border-rose-700 text-rose-950 dark:text-rose-100'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  {lastResult.success ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  {lastResult.message}
                </div>
                {lastResult.student && (
                  <div className="mt-2.5 pt-2.5 border-t border-emerald-200 dark:border-emerald-800 space-y-1 text-xs">
                    <div className="text-base font-bold">{lastResult.student.fullName}</div>
                    <div>MSSV: <span className="font-mono font-bold">{lastResult.student.studentNo}</span></div>
                    <div>{lastResult.student.department || '—'} {lastResult.student.cohort ? `• Khóa ${lastResult.student.cohort}` : ''}</div>
                    {lastResult.rfidChange && (
                      <div className="mt-1 px-2.5 py-1 rounded-lg bg-emerald-200/70 dark:bg-emerald-900/60 font-semibold">
                        RFID đã cập nhật: {lastResult.rfidChange.newRfidMasked}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Recent Scans on This Device */}
            {recentScans.length > 0 && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400">Vừa quét trên máy này ({recentScans.length})</div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {recentScans.map((r, i) => (
                    <div key={i} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{r.student?.fullName}</div>
                        <div className="text-slate-500 dark:text-slate-400 font-mono text-[11px]">{r.student?.studentNo}</div>
                      </div>
                      <span className="text-[11px] text-slate-400">{formatDateTimeVN(r.scannedAt).split(' ')[1]}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <footer className="p-3 text-center text-[11px] text-slate-400 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap justify-center gap-x-4 gap-y-1">
        <span className="w-full">© Copyright 2026 by Truong Minh Khiem</span>
        <span>•</span>
        <Link to="/admin" className="hover:text-[#1e3a5f] dark:hover:text-sky-400">Trang Quản trị</Link>
      </footer>
    </div>
  );
}
