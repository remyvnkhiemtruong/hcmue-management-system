import React, { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Users,
  Nfc,
  Camera,
  Keyboard,
  CheckCircle2,
  AlertTriangle,
  HeartHandshake,
} from 'lucide-react';
import QrCameraScanner from '../components/QrCameraScanner';
import { api } from '../services/api';
import { formatDateVN, normalizeWebNfcUid, playBeep } from '../utils/format';
import { toast } from 'sonner';

export default function ShiftRegisterPage() {
  const { id } = useParams<{ id: string }>();
  const [activity, setActivity] = useState<any>(null);
  const [shifts, setShifts] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [selectedShifts, setSelectedShifts] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<'MSSV' | 'QR' | 'NFC'>('MSSV');
  const [inputVal, setInputVal] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [nfcOn, setNfcOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [loggedInUser, setLoggedInUser] = useState<{ code: string; fullName: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .get('/auth/student/me')
      .then((res) => {
        if (res?.student?.studentNo) {
          setLoggedInUser({ code: res.student.studentNo, fullName: res.student.fullName || res.student.studentNo });
        }
      })
      .catch(() => {
        api
          .get('/auth/me')
          .then((res) => {
            const a = res?.admin;
            const code = a?.staffCode || a?.username;
            if (code) setLoggedInUser({ code, fullName: a.fullName || code });
          })
          .catch(() => {});
      });
  }, []);

  const loadData = async () => {
    if (!id) return;
    try {
      const res = await api.get(`/activities/public/${id}/shifts`);
      setActivity(res.activity);
      setShifts(res.shifts || []);
      const grps = res.groups || [];
      setGroups(grps);
      if (grps.length > 0 && !selectedGroupId) setSelectedGroupId(grps[0].id);
    } catch {
      setActivity(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  const toggleShift = (shiftId: string) => {
    setSelectedShifts((prev) =>
      prev.includes(shiftId) ? prev.filter((x) => x !== shiftId) : [...prev, shiftId]
    );
  };

  const submitShiftReg = async (regMode: 'MSSV' | 'QR' | 'NFC', val: string) => {
    if (selectedShifts.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 ca tình nguyện ở bảng lịch phía trên');
      return;
    }
    if (groups.length > 0 && !selectedGroupId) {
      toast.error('Vui lòng chọn nhóm công việc trước khi đăng ký');
      return;
    }
    const trimmed = val.trim();
    if (!trimmed || !id) return;
    setSubmitting(true);
    try {
      const payload = {
        shiftIds: selectedShifts,
        ...(selectedGroupId ? { groupId: selectedGroupId } : {}),
        mode: regMode,
        ...(regMode === 'NFC' ? { uid: trimmed } : regMode === 'QR' ? { qr: trimmed } : { studentNo: trimmed }),
      };
      const res = await api.post(`/activities/public/${id}/shifts/register`, payload);
      setResult(res);
      playBeep('success');
      toast.success(res.message);
      setInputVal('');
      loadData();
    } catch (err: any) {
      setResult({ success: false, message: err?.message || 'Lỗi đăng ký ca' });
      playBeep('error');
      toast.error(err?.message || 'Lỗi đăng ký ca');
    } finally {
      setSubmitting(false);
      inputRef.current?.focus();
    }
  };

  const startPhoneNfc = async () => {
    if (!('NDEFReader' in window)) {
      toast.info('Trên máy tính: cắm đầu đọc thẻ ACR1252U. Trên Android: mở bằng trình duyệt Chrome để chạm thẻ NFC.');
      setMode('NFC');
      inputRef.current?.focus();
      return;
    }
    try {
      const ndef = new (window as any).NDEFReader();
      await ndef.scan();
      setNfcOn(true);
      toast.success('Đã bật NFC! Chọn ca rồi chạm thẻ sinh viên.');
      ndef.onreading = (ev: any) => {
        if (ev.serialNumber) submitShiftReg('NFC', normalizeWebNfcUid(ev.serialNumber));
      };
    } catch (err: any) {
      toast.error(err?.message || 'Không thể bật NFC');
    }
  };

  const shiftOrder = (s: any) => {
    const lbl = String(s.sessionLabel || '').toLowerCase();
    if (lbl.includes('sáng') || lbl.includes('sang')) return 0;
    if (lbl.includes('chiều') || lbl.includes('chieu')) return 1;
    if (lbl.includes('tối') || lbl.includes('toi')) return 2;
    return 3;
  };

  // Group shifts by date and always sort Ca Sáng -> Ca Chiều -> Ca Tối
  const grouped = shifts.reduce<Record<string, any[]>>((acc, s) => {
    const key = formatDateVN(s.shiftDate);
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});
  Object.values(grouped).forEach((list) => {
    list.sort((a, b) => shiftOrder(a) - shiftOrder(b) || String(a.timeRange || '').localeCompare(String(b.timeRange || '')));
  });

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-slate-500">Đang tải lịch ca tình nguyện...</div>;
  }

  if (!activity) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4 text-center space-y-2">
        <AlertTriangle className="w-10 h-10 text-amber-500" />
        <div className="font-bold">Không tìm thấy đợt tình nguyện</div>
        <Link to="/volunteer-lookup" className="text-xs text-[#1e3a5f] underline">Tra cứu ngày tình nguyện</Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-[#1e3a5f] text-white rounded-2xl p-6 shadow-md space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-[11px] font-semibold">
            <HeartHandshake className="w-3.5 h-3.5" /> Đăng ký ca tình nguyện theo lịch
          </div>
          <h1 className="text-xl font-bold">{activity.name}</h1>
          <p className="text-xs text-sky-100">
            Bước 1: Chọn các ca (Sáng / Chiều) phù hợp lịch của bạn • Bước 2: Nhập MSSV, quét QR hoặc chạm thẻ NFC để xác nhận
          </p>
        </div>

        {/* Shift Schedule Grid */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#1e3a5f]" /> Lịch các ca tình nguyện
            </h2>
            <span className="text-xs font-semibold text-[#1e3a5f]">
              Đã chọn: {selectedShifts.length} ca
            </span>
          </div>

          {groups.length > 0 && (
            <div className="p-4 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/20 space-y-2.5">
              <div className="text-xs font-bold text-[#1e3a5f] dark:text-sky-300">
                Bước 1: Chọn nhóm công việc bạn muốn tham gia
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {groups.map((g: any) => {
                  const active = selectedGroupId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        setSelectedGroupId(g.id);
                        setSelectedShifts([]);
                      }}
                      className={`text-left p-3 rounded-xl border-2 transition ${
                        active
                          ? 'border-[#1e3a5f] bg-white dark:bg-slate-900 shadow-xs'
                          : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 dark:text-white">{g.name}</span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {g.maxPerShift ? `Tối đa ${g.maxPerShift} SV/ca` : 'Không giới hạn'}
                        </span>
                      </div>
                      {g.description && <div className="text-[11px] text-slate-500 mt-1">{g.description}</div>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {shifts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Ban tổ chức chưa cấu hình lịch ca cho đợt tình nguyện này.
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(grouped).map(([dateStr, dayShifts]) => (
                <div key={dateStr} className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                    {dayShifts[0]?.dayOfWeek} — Ngày {dateStr}
                  </div>
                  <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {dayShifts.map((s) => {
                      const activeGrp = groups.find((g: any) => g.id === selectedGroupId);
                      const grpCount = activeGrp ? (s.groupCounts?.[activeGrp.id] || 0) : 0;
                      const grpFull = Boolean(activeGrp?.maxPerShift && grpCount >= activeGrp.maxPerShift);
                      const shiftFull = Boolean(s.capacity && s.registeredCount >= s.capacity);
                      const full = shiftFull || grpFull;
                      const checked = selectedShifts.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          disabled={Boolean(full)}
                          onClick={() => toggleShift(s.id)}
                          className={`text-left p-3.5 rounded-xl border-2 transition ${
                            full
                              ? 'opacity-50 bg-slate-100 border-slate-200 cursor-not-allowed'
                              : checked
                              ? 'border-[#1e3a5f] bg-blue-50/70 dark:bg-sky-950/40'
                              : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm text-slate-900 dark:text-white">
                              Ca {s.sessionLabel}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                                full
                                  ? 'bg-rose-100 text-rose-700'
                                  : checked
                                  ? 'bg-[#1e3a5f] text-white'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {full ? 'Hết chỗ' : checked ? 'Đã chọn' : 'Chọn ca'}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-3 text-xs text-slate-500">
                            {s.timeRange && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" /> {s.timeRange}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 font-medium">
                              <Users className="w-3.5 h-3.5" /> {s.registeredCount}
                              {s.capacity ? ` / ${s.capacity}` : ' SV'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Identification & Submit */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          {loggedInUser ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                Đăng ký với tài khoản: <strong className="text-slate-900 dark:text-white">{loggedInUser.fullName}</strong>{' '}
                <span className="font-mono text-slate-500">({loggedInUser.code})</span>
              </div>
              <button
                type="button"
                disabled={submitting || selectedShifts.length === 0}
                onClick={() => submitShiftReg('MSSV', loggedInUser.code)}
                className="px-6 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-bold disabled:opacity-50 transition"
              >
                {submitting ? 'Đang xác nhận...' : `Xác nhận đăng ký (${selectedShifts.length} ca)`}
              </button>
            </div>
          ) : (
            <>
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
                  onClick={() => setMode(t.id)}
                  className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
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
              submitShiftReg(mode, inputVal);
            }}
            className="flex gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              placeholder={mode === 'MSSV' ? 'Nhập MSSV...' : mode === 'QR' ? 'Quét QR...' : 'Đặt thẻ ACR1252U hoặc chạm NFC...'}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm outline-none focus:border-[#1e3a5f]"
            />
            <button
              type="submit"
              disabled={submitting || selectedShifts.length === 0 || !inputVal.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#1e3a5f] text-white text-xs font-bold disabled:opacity-50"
            >
              {submitting ? 'Đang gửi...' : 'Đăng ký Ca'}
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setCameraOn((c) => !c)}
              className="py-2.5 px-3 rounded-xl border border-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
            >
              <Camera className="w-4 h-4 text-[#1e3a5f]" /> {cameraOn ? 'Tắt Camera QR' : 'Mở Camera QR'}
            </button>
            <button
              type="button"
              onClick={startPhoneNfc}
              className="py-2.5 px-3 rounded-xl border border-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-50"
            >
              <Nfc className="w-4 h-4 text-[#1e3a5f]" /> {nfcOn ? 'Đang chờ NFC...' : 'Chạm thẻ NFC'}
            </button>
          </div>

          {cameraOn && (
            <QrCameraScanner
              onScan={(decoded) => submitShiftReg('QR', decoded)}
              onClose={() => setCameraOn(false)}
              continuous={false}
            />
          )}
            </>
          )}

          {result && (
            <div
              className={`p-4 rounded-xl border text-xs ${
                result.success ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                {result.success ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                {result.message}
              </div>
              {result.student && (
                <div className="mt-1.5">
                  <strong>{result.student.fullName}</strong> ({result.student.studentNo})
                </div>
              )}
              {result.registeredShifts?.length > 0 && (
                <div className="mt-1 text-emerald-800">
                  Đã ghi nhận: {result.registeredShifts.join(', ')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
