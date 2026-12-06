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
} from 'lucide-react';
import NfcHardwareBar from '../components/NfcHardwareBar';
import { looksLikeQrPayload } from '../services/nfcHardware';
import { api } from '../services/api';
import { playBeep, formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

export default function MobileScanPage() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [rounds, setRounds] = useState<any[]>([]);
  const [roundId, setRoundId] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);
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
    } catch {
      setNeedsAuth(true);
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
        platform: /Android/i.test(navigator.userAgent) ? 'ANDROID' : /iPhone|iPad/i.test(navigator.userAgent) ? 'IOS' : 'MOBILE_WEB',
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
          <button onClick={() => setSoundOn((s) => !s)} className="p-2 rounded-xl bg-white/10">
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button onClick={loadSessions} className="p-2 rounded-xl bg-white/10">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="p-4 space-y-4 flex-1">
        {needsAuth ? (
          <form onSubmit={handlePair} className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-sm border space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm text-[#1e3a5f]">
              <Link2 className="w-4 h-4" /> Ghép nối điện thoại điểm danh
            </div>
            <p className="text-xs text-slate-500">
              Nhập mã ghép nối 6 ký tự từ mục Quản lý thiết bị, hoặc{' '}
              <Link to="/login" className="underline text-[#1e3a5f] dark:text-sky-400 font-semibold">
                đăng nhập quản trị
              </Link>
              .
            </p>
            <input
              type="text"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
              placeholder="Nhập mã ghép nối"
              className="w-full px-4 py-3 rounded-xl border text-center font-mono text-lg uppercase tracking-widest"
            />
            <button type="submit" className="w-full py-3 rounded-xl bg-[#1e3a5f] text-white font-bold text-sm">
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
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold"
              >
                <option value="">Chỉ tra cứu & cập nhật RFID</option>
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
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                >
                  {rounds.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.roundName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Unified NFC & KAW QR Hardware Bar (Android Web NFC / iOS CoreNFC / PC ACR1252 + KAW QR) */}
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
                className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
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
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm outline-none"
              />
              <button
                type="submit"
                disabled={scanning || !manualInput.trim()}
                className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-bold disabled:opacity-50"
              >
                Gửi
              </button>
            </form>

            {/* Instant Result Card */}
            {lastResult && (
              <div
                className={`p-4 rounded-2xl border-2 shadow-sm ${
                  lastResult.success
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                    : 'bg-rose-50 border-rose-400 text-rose-950'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  {lastResult.success ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-rose-600" />}
                  {lastResult.message}
                </div>
                {lastResult.student && (
                  <div className="mt-2.5 pt-2.5 border-t border-emerald-200 space-y-1 text-xs">
                    <div className="text-base font-bold">{lastResult.student.fullName}</div>
                    <div>MSSV: <span className="font-mono font-bold">{lastResult.student.studentNo}</span></div>
                    <div>{lastResult.student.department || '—'} {lastResult.student.cohort ? `• Khóa ${lastResult.student.cohort}` : ''}</div>
                    {lastResult.rfidChange && (
                      <div className="mt-1 px-2.5 py-1 rounded-lg bg-emerald-200/70 font-semibold">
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
                <div className="text-xs font-bold text-slate-500">Vừa quét trên máy này ({recentScans.length})</div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {recentScans.map((r, i) => (
                    <div key={i} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{r.student?.fullName}</div>
                        <div className="text-slate-500 font-mono text-[11px]">{r.student?.studentNo}</div>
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

      <footer className="p-3 text-center text-[11px] text-slate-400 border-t bg-white dark:bg-slate-900 flex flex-wrap justify-center gap-x-4 gap-y-1">
        <span className="w-full">© Copyright 2026 by Truong Minh Khiem</span>
        <Link to="/volunteer-lookup" className="hover:text-[#1e3a5f]">Tra cứu ngày tình nguyện</Link>
        <span>•</span>
        <Link to="/admin" className="hover:text-[#1e3a5f]">Trang Quản trị</Link>
      </footer>
    </div>
  );
}
