import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Armchair,
  CalendarDays,
  CheckCircle2,
  Clock,
  Crown,
  MapPin,
  Search,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/api';
import {
  DELEGATE_ROLE_META,
  describeSeatLocation,
  expandRowSlots,
  isStaffType,
  isValidSeatMapConfig,
  normalizeDelegateRole,
  SeatMapConfig,
} from '../utils/conferenceHall';
import { formatDateVN } from '../utils/format';

interface LookupResult {
  id: string;
  personCode: string;
  fullName: string;
  department: string | null;
  position: string | null;
  personType: string;
  delegateRole: string;
  seatCode: string | null;
  checkedIn: boolean;
}

export default function ConferenceSeatLookupPage() {
  const { code = '' } = useParams();
  const [conference, setConference] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<LookupResult[]>([]);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState<LookupResult | null>(null);

  useEffect(() => {
    if (!code) return;
    setLoading(true);
    setError(null);
    api
      .get(`/conferences/public/lookup/${encodeURIComponent(code)}`)
      .then((res) => setConference(res.data))
      .catch((e: any) => setError(e?.message || 'Không tìm thấy Hội nghị'))
      .finally(() => setLoading(false));
  }, [code]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2 || searching) return;
    setSearching(true);
    setSearched(true);
    try {
      const res = await api.get(
        `/conferences/public/lookup/${encodeURIComponent(code)}/search?q=${encodeURIComponent(q)}`
      );
      const list: LookupResult[] = res.data?.results || [];
      setResults(list);
      setSelected(list.length === 1 ? list[0] : null);
    } catch (err: any) {
      setResults([]);
      setSelected(null);
      setError(err?.message || 'Không thể tra cứu lúc này');
    } finally {
      setSearching(false);
    }
  };

  const hallConfig: SeatMapConfig | null = useMemo(() => {
    return isValidSeatMapConfig(conference?.seatMapConfig)
      ? (conference.seatMapConfig as SeatMapConfig)
      : null;
  }, [conference?.seatMapConfig]);

  const activeSeatCode = selected?.seatCode?.trim().toUpperCase() || '';
  const seatLocation = useMemo(
    () => describeSeatLocation(activeSeatCode, hallConfig),
    [activeSeatCode, hallConfig]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-sm text-slate-500">
        Đang tải thông tin Hội nghị…
      </div>
    );
  }

  if (error || !conference) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2 shadow-sm">
          <div className="text-base font-bold text-slate-900">Không thể truy cập trang tra cứu</div>
          <p className="text-xs text-slate-500">{error || 'Hội nghị không tồn tại hoặc đã đóng tra cứu công khai.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0b1f3f] via-[#132f5c] to-slate-100 pb-12">
      {/* Top HCMUE Banner */}
      <header className="px-4 pt-6 pb-8 text-center text-white max-w-2xl mx-auto space-y-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold tracking-wider uppercase text-sky-200">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          Trường Đại học Sư phạm TP.HCM
        </div>
        <h1 className="text-xl sm:text-2xl font-black tracking-tight leading-snug">{conference.name}</h1>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-sky-200">
          {conference.eventDate && (
            <span className="inline-flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5" /> {formatDateVN(conference.eventDate)}
            </span>
          )}
          {conference.startTime && (
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> {conference.startTime}
              {conference.endTime ? ` – ${conference.endTime}` : ''}
            </span>
          )}
          {conference.location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> {conference.location}
            </span>
          )}
        </div>
      </header>

      {/* Main Lookup Card */}
      <main className="max-w-xl mx-auto px-4 space-y-4">
        <form onSubmit={handleSearch} className="rounded-2xl bg-white shadow-xl border border-slate-200 p-4 space-y-3">
          <label className="block text-xs font-bold text-slate-700">
            Tra cứu vị trí chỗ ngồi của đại biểu (nhập MSSV, Mã CB hoặc Họ và tên)
          </label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="VD: 52.01.104.040 hoặc Nguyễn Văn..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 bg-slate-50 text-sm text-slate-900 outline-none focus:border-[#1e3a5f]"
              />
            </div>
            <button
              type="submit"
              disabled={searching || query.trim().length < 2}
              className="rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50 shrink-0"
            >
              {searching ? 'Đang tìm...' : 'Tra cứu'}
            </button>
          </div>
        </form>

        {/* Search Results List */}
        {searched && !searching && results.length === 0 && (
          <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500 shadow-sm">
            Không tìm thấy đại biểu khớp với &quot;<strong>{query}</strong>&quot;. Vui lòng kiểm tra lại MSSV / Mã CB hoặc liên hệ bàn tiếp đón.
          </div>
        )}

        {results.length > 1 && (
          <div className="rounded-2xl bg-white border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
              Tìm thấy {results.length} đại biểu — chọn tên của bạn để xem vị trí ghế:
            </div>
            <div className="divide-y divide-slate-100">
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelected(r)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 transition ${
                    selected?.id === r.id ? 'bg-sky-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 truncate">{r.fullName}</div>
                    <div className="text-xs text-slate-500 truncate">
                      <span className="font-mono">{r.personCode}</span> · {r.department || '—'}
                    </div>
                  </div>
                  <span className="font-mono font-black text-sm px-2.5 py-1 rounded-lg bg-[#1e3a5f] text-white shrink-0">
                    {r.seatCode || 'Tự do'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Selected Delegate Seat Ticket + Mini Map */}
        {selected && (() => {
          const role = normalizeDelegateRole(selected.delegateRole);
          const isVip = role === 'VIP';
          const staff = isStaffType(selected.personType);
          return (
            <div className="rounded-2xl bg-white border-2 border-[#1e3a5f] shadow-xl overflow-hidden">
              <div
                className={`px-5 py-4 text-white flex items-center justify-between gap-3 ${
                  isVip ? 'bg-gradient-to-r from-amber-700 via-amber-600 to-amber-500' : 'bg-[#1e3a5f]'
                }`}
              >
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-widest opacity-85 flex items-center gap-1">
                    {isVip && <Crown className="w-3.5 h-3.5" />}
                    {DELEGATE_ROLE_META[role].label}
                  </div>
                  <div className="text-xl font-black mt-0.5">{selected.fullName}</div>
                  <div className="text-xs opacity-90 mt-0.5">
                    {selected.department || 'Trường ĐH Sư phạm TP.HCM'}
                    {selected.position ? ` · ${selected.position}` : ''}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="inline-block px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">
                    {staff ? 'Cán bộ / GV' : 'Sinh viên'}
                  </span>
                  <div className="font-mono text-xs mt-1 opacity-90">{selected.personCode}</div>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                      <Armchair className="w-4 h-4" /> Vị trí chỗ ngồi của bạn
                    </div>
                    {seatLocation ? (
                      <div className="text-xs font-semibold text-slate-700">
                        {seatLocation.sectionName} · {seatLocation.wingLabel} · {seatLocation.rowLabel}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-600">Chỗ ngồi tự do theo hướng dẫn ban tổ chức</div>
                    )}
                    <div className="text-[11px] pt-0.5">
                      {selected.checkedIn ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Đã điểm danh check-in
                        </span>
                      ) : (
                        <span className="text-amber-700 font-semibold">Vui lòng quét thẻ tại bàn tiếp đón để check-in</span>
                      )}
                    </div>
                  </div>
                  <div className="font-mono text-3xl sm:text-4xl font-black px-4 py-2 rounded-xl bg-[#1e3a5f] text-amber-300 shadow-md shrink-0">
                    {selected.seatCode || 'TỰ DO'}
                  </div>
                </div>

                {/* Mini Hall Locator Map when hallConfig is set */}
                {hallConfig && activeSeatCode && (
                  <div className="rounded-xl bg-slate-950 text-white p-3.5 space-y-2.5 overflow-x-auto">
                    <div className="text-center text-[10px] font-bold uppercase tracking-[0.2em] py-1.5 rounded-lg bg-sky-500/20 border border-sky-400/40 text-sky-200">
                      {hallConfig.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA'}
                    </div>
                    <div className="space-y-1.5 min-w-max mx-auto">
                      {hallConfig.sections.map((sec) => (
                        <div key={sec.id} className="space-y-1">
                          {hallConfig.sections.length > 1 && (
                            <div className="text-[9px] text-center uppercase tracking-wider text-slate-400 pt-1">
                              {sec.name}
                            </div>
                          )}
                          {sec.rows.map((r) => {
                            const blocks = expandRowSlots(r);
                            return (
                              <div key={r.row} className="flex items-center justify-center gap-1.5">
                                <span className="w-5 font-mono text-[9px] text-sky-300 text-right">{r.row}</span>
                                <div className="flex items-center gap-2.5">
                                  {blocks.map((slots, bi) => (
                                    <div key={bi} className="flex gap-1">
                                      {slots.map((slot) => {
                                        if (slot.disabled) return <span key={slot.seatCode} className="w-3.5 h-3.5" />;
                                        const isMe = slot.seatCode === activeSeatCode;
                                        return (
                                          <span
                                            key={slot.seatCode}
                                            title={slot.seatCode}
                                            className={`w-3.5 h-3.5 rounded-sm transition ${
                                              isMe
                                                ? 'bg-emerald-400 ring-2 ring-amber-300 scale-125 shadow-[0_0_12px_rgba(52,211,153,0.95)] animate-pulse'
                                                : r.zone === 'VIP'
                                                ? 'bg-amber-500/35'
                                                : 'bg-slate-700/80'
                                            }`}
                                          />
                                        );
                                      })}
                                    </div>
                                  ))}
                                </div>
                                <span className="w-5 font-mono text-[9px] text-sky-300">{r.row}</span>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                    <div className="text-center text-[10px] text-emerald-300 font-semibold pt-1">
                      ● Ô sáng nhấp nháy là vị trí ghế {activeSeatCode} của bạn
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </main>
    </div>
  );
}
