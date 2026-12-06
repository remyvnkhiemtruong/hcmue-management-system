import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, CheckCircle2, AlertTriangle, Link2 } from 'lucide-react';
import NfcHardwareBar from '../components/NfcHardwareBar';
import { looksLikeQrPayload } from '../services/nfcHardware';
import { api } from '../services/api';
import { playBeep } from '../utils/format';
import { toast } from 'sonner';

export default function ScanKioskPage() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [rounds, setRounds] = useState<any[]>([]);
  const [roundId, setRoundId] = useState('');
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'NFC' | 'QR' | 'MANUAL'>('NFC');
  const [result, setResult] = useState<any>(null);
  const [pairCode, setPairCode] = useState('');
  const [needsAuth, setNeedsAuth] = useState(false);

  const loadSessions = async () => {
    try {
      const res = await api.get('/attendance/sessions?status=OPEN');
      const list = res.data || [];
      setSessions(list);
      const urlParams = new URLSearchParams(window.location.search);
      const qsSession = urlParams.get('sessionId');
      const qsRound = urlParams.get('roundId');
      const targetSession = (qsSession && list.find((s: any) => s.id === qsSession)) || (!sessionId && list[0]) || list.find((s: any) => s.id === sessionId);
      if (targetSession) {
        setSessionId(targetSession.id);
        const rList = targetSession.rounds || [];
        setRounds(rList);
        if (qsRound && rList.some((r: any) => r.id === qsRound)) {
          setRoundId(qsRound);
        } else if (rList.length > 0 && !roundId) {
          setRoundId(rList[0].id);
        }
      }
      setNeedsAuth(false);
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
        name: `Web Kiosk (${navigator.platform})`,
        deviceType: 'WEB_KIOSK',
        platform: navigator.platform,
      });
      localStorage.setItem('hcmue_device_token', res.token);
      toast.success(`Đã ghép nối thiết bị: ${res.name}`);
      loadSessions();
    } catch (err: any) {
      toast.error(err?.message || 'Mã ghép nối không hợp lệ');
    }
  };

  const handleScan = async (scanMode: 'NFC' | 'QR' | 'MANUAL', val: string) => {
    if (!val.trim()) return;
    try {
      const endpoint = scanMode === 'NFC' ? '/scan/nfc' : scanMode === 'QR' ? '/scan/qr' : '/scan/student-no';
      const key = scanMode === 'NFC' ? 'uid' : scanMode === 'QR' ? 'qr' : 'studentNo';
      const res = await api.post(endpoint, {
        [key]: val.trim(),
        sessionId: sessionId || undefined,
        roundId: roundId || undefined,
      });
      setResult(res);
      playBeep(res.attendance?.status === 'DUPLICATE' ? 'warning' : 'success');
      setInput('');
      setTimeout(() => setResult(null), 5000);
    } catch (err: any) {
      setResult({ success: false, message: err?.message || 'Không tìm thấy sinh viên' });
      playBeep('error');
      setInput('');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-4 flex flex-col items-center justify-center">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-lg p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#1e3a5f] text-white flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-slate-900 dark:text-white text-base">Trạm quét điểm danh — HCMUE</h1>
              <p className="text-xs text-slate-500">Điểm danh bằng NFC / QR / MSSV</p>
            </div>
          </div>
          <Link to="/admin" className="text-xs font-semibold text-[#1e3a5f] hover:underline">
            Quản trị
          </Link>
        </div>

        {needsAuth ? (
          <form onSubmit={handlePair} className="space-y-3 p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200">
            <div className="text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <Link2 className="w-4 h-4" /> Thiết bị chưa được cấp quyền quét
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Nhập mã ghép nối từ mục Quản lý thiết bị hoặc đăng nhập tài khoản quản trị.
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                placeholder="Nhập mã ghép nối (6 ký tự)"
                className="flex-1 px-3 py-2 rounded-xl border bg-white text-xs uppercase font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold">
                Ghép nối
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600">Buổi điểm danh đang mở</label>
              <select
                value={sessionId}
                onChange={(e) => handleSessionChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
              >
                <option value="">Chỉ nhận diện (không gắn buổi điểm danh)</option>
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
                      Lượt {r.roundNumber}: {r.roundName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(['NFC', 'QR', 'MANUAL'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`py-2 rounded-lg text-xs font-semibold ${
                    mode === m ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] shadow-xs' : 'text-slate-500'
                  }`}
                >
                  {m === 'NFC' ? 'NFC/RFID' : m === 'QR' ? 'QR Code' : 'MSSV'}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const effectiveMode = mode !== 'QR' && looksLikeQrPayload(input) ? 'QR' : mode;
                handleScan(effectiveMode, input);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Quét thẻ / QR hoặc nhập MSSV..."
                autoFocus
                className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm outline-none focus:border-[#1e3a5f]"
              />
              <button type="submit" className="px-5 py-2.5 rounded-xl bg-[#1e3a5f] text-white text-sm font-semibold">
                Gửi
              </button>
            </form>

            <NfcHardwareBar
              sessionId={sessionId}
              roundId={roundId}
              onUid={(uid) => handleScan('NFC', uid)}
              onQr={(qr) => handleScan('QR', qr)}
            />

            {result && (
              <div
                className={`p-4 rounded-xl border text-xs ${
                  result.success
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {result.success ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                  {result.message}
                </div>
                {result.student && (
                  <div className="mt-2 space-y-1">
                    <div>Họ tên: <strong>{result.student.fullName}</strong></div>
                    <div>MSSV: <strong className="font-mono">{result.student.studentNo}</strong> | {result.student.department}</div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
