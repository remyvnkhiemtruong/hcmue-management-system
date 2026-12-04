import React, { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  HeartHandshake,
  Calendar,
  MapPin,
  Award,
  Users,
  Nfc,
  Camera,
  Keyboard,
  CheckCircle2,
  AlertTriangle,
  Cpu,
} from 'lucide-react';
import QrCameraScanner from '../components/QrCameraScanner';
import { api } from '../services/api';
import { formatDateVN, normalizeWebNfcUid, playBeep } from '../utils/format';
import { toast } from 'sonner';

export default function ActivityRegisterPage() {
  const { id } = useParams<{ id: string }>();
  const [activity, setActivity] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'MSSV' | 'QR' | 'NFC'>('MSSV');
  const [inputVal, setInputVal] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [nfcOn, setNfcOn] = useState(false);
  const [result, setResult] = useState<any>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadActivity = async () => {
    if (!id) return;
    try {
      const res = await api.get(`/activities/public/${id}`);
      setActivity(res.data);
    } catch {
      setActivity(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadActivity();
  }, [id]);

  const submitRegistration = async (regMode: 'MSSV' | 'QR' | 'NFC', val: string) => {
    const trimmed = val.trim();
    if (!trimmed || !id) return;
    setSubmitting(true);
    try {
      const payload =
        regMode === 'NFC'
          ? { mode: 'NFC', uid: trimmed, platform: /Android/i.test(navigator.userAgent) ? 'ANDROID_NFC' : 'PC_ACR1252' }
          : regMode === 'QR'
          ? { mode: 'QR', qr: trimmed, platform: 'WEB_CAMERA_QR' }
          : { mode: 'MSSV', studentNo: trimmed, platform: 'WEB_MANUAL' };

      const res = await api.post(`/activities/public/${id}/register`, payload);
      setResult(res);
      playBeep(res.alreadyRegistered ? 'warning' : 'success');
      if (navigator.vibrate) navigator.vibrate(100);
      toast.success(res.message);
      setInputVal('');
      loadActivity();
    } catch (err: any) {
      setResult({ success: false, message: err?.message || 'Đăng ký không thành công' });
      playBeep('error');
      toast.error(err?.message || 'Lỗi đăng ký');
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  const toggleCamera = () => {
    if (cameraOn) {
      setCameraOn(false);
      return;
    }
    setMode('QR');
    setCameraOn(true);
  };

  const startPhoneNfc = async () => {
    if (!('NDEFReader' in window)) {
      toast.info('Trên PC, hãy cắm đầu đọc ACR1252U (chạy NFC Bridge hoặc đặt thẻ vào ô nhập UID). Trên điện thoại Android, dùng Chrome HTTPS để chạm thẻ NFC.');
      setMode('NFC');
      inputRef.current?.focus();
      return;
    }
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      setNfcOn(true);
      toast.success('NFC điện thoại đã bật! Chạm thẻ sinh viên vào mặt sau máy.');
      ndef.onreading = (ev: any) => {
        if (ev.serialNumber) submitRegistration('NFC', normalizeWebNfcUid(ev.serialNumber));
      };
      ndef.onreadingerror = () => toast.error('Không đọc được thẻ NFC, vui lòng thử lại');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bật Web NFC');
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Đang tải thông tin hoạt động...</div>;
  }

  if (!activity) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 text-center space-y-3">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <h1 className="text-lg font-bold">Không tìm thấy hoạt động tình nguyện</h1>
        <Link to="/volunteer-lookup" className="text-xs text-[#1e3a5f] underline font-semibold">
          Tra cứu ngày tình nguyện
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4">
      <div className="max-w-xl mx-auto space-y-5">
        {/* Activity Info Header */}
        <div className="bg-[#1e3a5f] text-white rounded-2xl p-6 shadow-md space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-[11px] font-semibold">
            <HeartHandshake className="w-3.5 h-3.5" /> Đăng ký Hoạt động Tình nguyện HCMUE
          </div>
          <h1 className="text-xl font-bold leading-snug">{activity.name}</h1>
          {activity.description && <p className="text-xs text-sky-100">{activity.description}</p>}
          <div className="flex flex-wrap gap-3 pt-2 text-xs text-sky-100">
            <span className="inline-flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" /> {formatDateVN(activity.activityDate)}
            </span>
            {activity.location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" /> {activity.location}
              </span>
            )}
            <span className="inline-flex items-center gap-1 font-bold text-emerald-300">
              <Award className="w-3.5 h-3.5" /> +{activity.volunteerDays} ngày TN
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5" /> Đã đăng ký: {activity.registeredCount}
              {activity.capacity ? ` / ${activity.capacity}` : ''}
            </span>
          </div>
        </div>

        {/* Registration Box */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-4">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(
              [
                { id: 'MSSV', label: 'Nhập MSSV', icon: Keyboard },
                { id: 'QR', label: 'Quét QR', icon: Camera },
                { id: 'NFC', label: 'Quét NFC', icon: Nfc },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMode(t.id);
                    inputRef.current?.focus();
                  }}
                  className={`py-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                    mode === t.id ? 'bg-white dark:bg-slate-900 text-[#1e3a5f] shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitRegistration(mode, inputVal);
            }}
            className="space-y-3"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder={
                mode === 'MSSV'
                  ? 'Nhập MSSV...'
                  : mode === 'QR'
                  ? 'Quét QR bằng máy quét hoặc bấm Bật Camera bên dưới...'
                  : 'Đặt thẻ lên đầu đọc ACR1252U (PC) hoặc bấm Bật NFC...'
              }
              autoFocus
              className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm outline-none focus:border-[#1e3a5f]"
            />
            <button
              type="submit"
              disabled={submitting || !inputVal.trim()}
              className="w-full py-3 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-bold text-sm disabled:opacity-50"
            >
              {submitting ? 'Đang xử lý...' : 'Xác nhận đăng ký'}
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={toggleCamera}
              className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                cameraOn ? 'border-rose-500 bg-rose-50 text-rose-700' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Camera className="w-4 h-4" /> {cameraOn ? 'Tắt Camera QR' : 'Mở Camera quét QR'}
            </button>
            <button
              type="button"
              onClick={startPhoneNfc}
              className={`py-2.5 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                nfcOn ? 'border-emerald-500 bg-emerald-50 text-emerald-700' : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Nfc className="w-4 h-4" /> {nfcOn ? 'Đang chờ thẻ NFC...' : 'Chạm thẻ NFC'}
            </button>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-500 flex items-start gap-2">
            <Cpu className="w-4 h-4 shrink-0 mt-0.5 text-[#1e3a5f]" />
            <span>
              <strong>PC (ACR1252U)</strong> & <strong>Điện thoại NFC</strong>: Mọi lần quét NFC sẽ tự động kiểm tra và cập nhật UID RFID mới nhất của sinh viên vào hệ thống.
            </span>
          </div>

          {cameraOn && (
            <QrCameraScanner
              onScan={(decoded) => submitRegistration('QR', decoded)}
              onClose={() => setCameraOn(false)}
              continuous={false}
            />
          )}

          {result && (
            <div
              className={`p-4 rounded-xl border text-xs ${
                result.success
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {result.success ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-rose-600" />}
                {result.message}
              </div>
              {result.student && (
                <div className="mt-2 space-y-0.5">
                  <div>Họ tên: <strong>{result.student.fullName}</strong></div>
                  <div>MSSV: <strong className="font-mono">{result.student.studentNo}</strong> • {result.student.department || '—'}</div>
                  {result.rfidUpdated && (
                    <div className="mt-1 font-semibold text-emerald-700">
                      ✓ Đã tự động cập nhật RFID mới vào hệ thống!
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
