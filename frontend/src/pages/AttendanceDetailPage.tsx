import React, { useEffect, useState, useRef } from 'react';
import { useParams } from 'react-router-dom';
import {
  RefreshCw,
  Nfc,
  QrCode,
  Keyboard,
  Camera,
  Volume2,
  VolumeX,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  StopCircle,
  PlayCircle,
  Search,
} from 'lucide-react';
import QrCameraScanner from '../components/QrCameraScanner';
import { api } from '../services/api';
import { getSocket } from '../services/socket';
import { formatDateTimeVN, normalizeWebNfcUid, playBeep } from '../utils/format';
import { toast } from 'sonner';

export default function AttendanceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [session, setSession] = useState<any>(null);
  const [selectedRoundId, setSelectedRoundId] = useState<string>('');
  const [records, setRecords] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [search, setSearch] = useState('');

  const [tab, setTab] = useState<'NFC' | 'QR' | 'MANUAL'>('NFC');
  const [inputVal, setInputVal] = useState('');
  const [scanning, setScanning] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [nfcActive, setNfcActive] = useState(false);

  const [lastResult, setLastResult] = useState<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastScanRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });

  const loadSession = async () => {
    if (!id) return;
    const res = await api.get(`/attendance/sessions/${id}`);
    setSession(res.data);
    if (!selectedRoundId && res.data?.rounds?.length > 0) {
      const openRound = res.data.rounds.find((r: any) => r.status === 'OPEN') || res.data.rounds[0];
      setSelectedRoundId(openRound.id);
    }
  };

  const loadRecords = async () => {
    if (!id) return;
    const qs = new URLSearchParams({ limit: '100', ...(search ? { search } : {}) });
    const res = await api.get(`/attendance/sessions/${id}/records?${qs}`);
    setRecords(res.data || []);
    setTotalRecords(res.pagination?.total || 0);
  };

  useEffect(() => {
    loadSession();
    loadRecords();
  }, [id]);

  useEffect(() => {
    loadRecords();
  }, [search]);

  useEffect(() => {
    if (!id) return;
    const socket = getSocket();
    socket.emit('join:session', id);
    const onCreated = (payload: any) => {
      if (payload?.sessionId === id) {
        loadRecords();
      }
    };
    socket.on('attendance:created', onCreated);
    return () => {
      socket.emit('leave:session', id);
      socket.off('attendance:created', onCreated);
    };
  }, [id]);

  const submitScan = async (mode: 'NFC' | 'QR' | 'MANUAL', value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;

    // Debounce duplicate scans within 2.5s
    const now = Date.now();
    if (lastScanRef.current.val === trimmed && now - lastScanRef.current.ts < 2500) {
      return;
    }
    lastScanRef.current = { val: trimmed, ts: now };

    setScanning(true);
    try {
      const endpoint = mode === 'NFC' ? '/scan/nfc' : mode === 'QR' ? '/scan/qr' : '/scan/student-no';
      const bodyKey = mode === 'NFC' ? 'uid' : mode === 'QR' ? 'qr' : 'studentNo';
      const res = await api.post(endpoint, {
        [bodyKey]: trimmed,
        sessionId: id,
        roundId: selectedRoundId || undefined,
        platform: 'WEB',
      });
      setLastResult(res);
      if (soundEnabled) playBeep(res.attendance?.status === 'DUPLICATE' ? 'warning' : 'success');
      if (res.status === 'RFID_REPLACED') {
        toast.success('Đã tự động thay thế RFID cũ bằng RFID mới!');
      } else if (res.status === 'RFID_REGISTERED') {
        toast.success('Đã tự động bổ sung RFID mới cho sinh viên!');
      } else if (res.attendance?.status === 'DUPLICATE') {
        toast.warning('Sinh viên đã điểm danh lượt này');
      } else {
        toast.success(res.message || 'Điểm danh thành công');
      }
      loadRecords();
    } catch (err: any) {
      setLastResult({ success: false, message: err?.message || 'Không tìm thấy sinh viên' });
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
    submitScan(tab, inputVal);
  };

  const toggleWebNfc = async () => {
    if (!('NDEFReader' in window)) {
      toast.error('Trình duyệt này không hỗ trợ Web NFC (hỗ trợ Chrome trên Android HTTPS hoặc dùng NFC Bridge/App)');
      return;
    }
    if (nfcActive) {
      setNfcActive(false);
      return;
    }
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      setNfcActive(true);
      toast.success('Đã bật đọc NFC trên điện thoại. Hãy đưa thẻ vào mặt sau thiết bị.');
      ndef.onreading = (event: any) => {
        if (event.serialNumber) {
          const uid = normalizeWebNfcUid(event.serialNumber);
          submitScan('NFC', uid);
        }
      };
      ndef.onreadingerror = () => {
        toast.error('Không đọc được thẻ NFC, vui lòng thử lại');
      };
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bật Web NFC (cần quyền NFC & HTTPS)');
    }
  };

  const toggleCameraQr = () => {
    if (cameraActive) {
      setCameraActive(false);
      return;
    }
    setTab('QR');
    setCameraActive(true);
  };

  const toggleSessionStatus = async () => {
    if (!session) return;
    const action = session.status === 'OPEN' ? 'close' : 'reopen';
    await api.post(`/attendance/sessions/${session.id}/${action}`);
    toast.success(action === 'close' ? 'Đã kết thúc buổi điểm danh' : 'Đã mở lại buổi điểm danh');
    loadSession();
  };

  const handleExport = () => {
    window.open(`/api/attendance/sessions/${id}/export`, '_blank');
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!window.confirm('Xác nhận xóa bản ghi điểm danh này?')) return;
    await api.delete(`/attendance/records/${recordId}`);
    toast.success('Đã xóa bản ghi');
    loadRecords();
  };

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs text-slate-400">Điểm danh / Chi tiết buổi điểm danh</div>
          <div className="flex items-center gap-3 mt-1">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">{session?.name || 'Đang tải...'}</h1>
            {session && (
              <span
                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                  session.status === 'OPEN'
                    ? 'bg-emerald-100 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {session.status === 'OPEN' ? 'Đang mở' : 'Đã kết thúc'}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          {session?.rounds?.length > 0 && (
            <select
              value={selectedRoundId}
              onChange={(e) => setSelectedRoundId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
            >
              {session.rounds.map((r: any) => (
                <option key={r.id} value={r.id}>
                  {r.roundName} ({r.status})
                </option>
              ))}
            </select>
          )}
          <div className="px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-sky-950/40 text-[#1e3a5f] dark:text-sky-300 text-xs font-bold">
            Đã điểm danh: {totalRecords}
          </div>
          <button
            onClick={toggleSessionStatus}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold"
          >
            {session?.status === 'OPEN' ? <StopCircle className="w-4 h-4" /> : <PlayCircle className="w-4 h-4" />}
            {session?.status === 'OPEN' ? 'Kết thúc buổi' : 'Mở lại buổi'}
          </button>
        </div>
      </div>

      {/* 2-Column FMedu Layout (32% / 68%) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column (4/12 ~ 33%) */}
        <div className="lg:col-span-4 space-y-5">
          {/* Card Quét QR / NFC */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Quét QR / NFC</h2>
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
                    inputRef.current?.focus();
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Làm mới"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 mb-4">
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
                        : 'text-slate-500 hover:text-slate-700'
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
                {scanning ? 'Đang tra cứu...' : 'Xác nhận'}
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2 mt-3">
              <button
                type="button"
                onClick={toggleWebNfc}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                  nfcActive
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                }`}
              >
                <Nfc className="w-4 h-4" />
                {nfcActive ? 'Đang đọc NFC' : 'Bật NFC'}
              </button>
              <button
                type="button"
                onClick={toggleCameraQr}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                  cameraActive
                    ? 'border-rose-500 bg-rose-50 text-rose-700'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                }`}
              >
                <Camera className="w-4 h-4" />
                {cameraActive ? 'Tắt Camera' : 'Bật Camera'}
              </button>
            </div>

            {cameraActive && (
              <div className="mt-3">
                <QrCameraScanner onScan={(text) => submitScan('QR', text)} continuous />
              </div>
            )}
          </div>

          {/* Card Thông tin người dùng */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Thông tin người dùng</h2>
            {!lastResult ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Sẵn sàng quét thẻ NFC, mã QR hoặc nhập MSSV
              </div>
            ) : !lastResult.success ? (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Không thể nhận diện</div>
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
                        RFID cũ: <code className="font-mono">{lastResult.rfidChange.oldRfid || lastResult.rfidChange.oldRfidMasked || 'Trống'}</code> → Mới:{' '}
                        <code className="font-mono font-bold">{lastResult.rfidChange.newRfid || lastResult.rfidChange.newRfidMasked}</code>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 divide-y divide-slate-100 dark:divide-slate-800">
                  <div className="flex justify-between pt-1">
                    <span className="text-slate-500">Họ và tên</span>
                    <span className="font-bold text-slate-900 dark:text-white">{lastResult.student?.fullName}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-500">MSSV</span>
                    <span className="font-mono font-semibold">{lastResult.student?.studentNo}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-500">Đơn vị</span>
                    <span>{lastResult.student?.department || '—'}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-500">Khóa</span>
                    <span>{lastResult.student?.cohort || '—'}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-500">RFID</span>
                    <span className="font-mono">{lastResult.student?.rfid || lastResult.student?.maskedRfid || 'Chưa có'}</span>
                  </div>
                  <div className="flex justify-between pt-2">
                    <span className="text-slate-500">Nguồn tra cứu</span>
                    <span className="font-semibold text-[#1e3a5f] dark:text-sky-400">{lastResult.source}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column (8/12 ~ 67%) - Danh sách điểm danh */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Danh sách điểm danh ({totalRecords})
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm MSSV / Họ tên..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
                />
              </div>
              <button
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất file thông tin
              </button>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 px-3">STT</th>
                  <th className="py-2.5 px-3">Mã định danh</th>
                  <th className="py-2.5 px-3">Họ tên</th>
                  <th className="py-2.5 px-3">Đơn vị</th>
                  <th className="py-2.5 px-3">Phương thức</th>
                  <th className="py-2.5 px-3">Lượt</th>
                  <th className="py-2.5 px-3">Thời gian</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      Chưa có sinh viên nào điểm danh trong buổi này
                    </td>
                  </tr>
                ) : (
                  records.map((r, idx) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {r.student.studentNo}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white">
                        {r.student.fullName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {r.student.department || '—'}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold text-[10px]">
                          {r.scanType}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{r.round?.roundName}</td>
                      <td className="py-2.5 px-3 text-slate-500">{formatDateTimeVN(r.attendanceTime)}</td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={() => handleDeleteRecord(r.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Xóa bản ghi"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
