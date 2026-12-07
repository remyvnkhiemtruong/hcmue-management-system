import React, { useEffect, useRef, useState } from 'react';
import { Crown, Flame, RefreshCw, Sparkles, Trophy, Zap } from 'lucide-react';
import { api } from '../services/api';

const FUNNY_TITLES = [
  '👑 CHIẾN THẦN GÕ PHÍM — TỐC ĐỘ ÁNH SÁNG',
  '⚡ THÁNH NHẬP LIỆU — BÁM SÁT KHÔNG THA',
  '🔥 CỖ MÁY CÀY HỒ SƠ — CHƯA CHỊU DỪNG TAY',
  '🚀 TAY TO CÓ SỐ MÁ',
  '⌨️ GÕ CHÁY BÀN PHÍM',
  '💪 CHIẾN BINH THẦM LẶNG',
];

const BURST_EMOJIS = ['👑', '🔥', '⚡', '🚀', '💥', '🎉', '⌨️', '🏆', '💯', '😎', '🌟', '🎊'];

const PARTICLES = Array.from({ length: 24 }, (_, i) => {
  const angle = (i / 24) * Math.PI * 2;
  const dist = 140 + (i % 4) * 55;
  return {
    id: i,
    emoji: BURST_EMOJIS[i % BURST_EMOJIS.length],
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist)}px`,
    delay: `${(i % 4) * 0.07}s`,
  };
});

function getCurrentShift(): 'MORNING' | 'AFTERNOON' {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins < 12 * 60 + 30 ? 'MORNING' : 'AFTERNOON';
}

export default function HealthRankingBoardPage() {
  const [shift, setShift] = useState<'ALL' | 'MORNING' | 'AFTERNOON'>(() => getCurrentShift());
  const [data, setData] = useState<any>(null);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString('vi-VN'));
  const [hype, setHype] = useState<{ title: string; name: string; sub: string } | null>(null);
  const prevRankRef = useRef<Map<string, { rank: number; count: number }> | null>(null);
  const timerRef = useRef<number | null>(null);

  const triggerHype = (title: string, name: string, sub: string) => {
    setHype({ title, name, sub });
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setHype(null), 4000);
  };

  const load = async (targetShift = shift) => {
    try {
      const res = await api.get(`/health-checkups/entry-ranking?shift=${targetShift}`);
      setData(res);
      const list: any[] = res?.ranking || [];
      const nextMap = new Map<string, { rank: number; count: number }>();
      list.forEach((item, idx) => nextMap.set(item.name, { rank: idx + 1, count: item.count }));

      if (prevRankRef.current !== null) {
        const prev = prevRankRef.current;
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const old = prev.get(item.name);
          const newRank = i + 1;
          if (!old && newRank === 1) {
            triggerHype('🚨 KHAI HỎA TOP 1! 🚨', item.name, `Vừa mở bát dẫn đầu với ${item.count} hồ sơ!`);
            break;
          }
          if (old && newRank === 1 && old.rank > 1) {
            triggerHype('👑 BIẾN CĂNG! SOÁN NGÔI TOP 1! 👑', item.name, `Vừa lật đổ ngôi vương với ${item.count} hồ sơ — GÕ CHÁY MÁY!`);
            break;
          }
          if (old && newRank < old.rank) {
            triggerHype(`🚀 VƯỢT HẠNG LÊN TOP ${newRank}! 🔥`, item.name, `Tăng tốc chóng mặt — hiện đạt ${item.count} hồ sơ!`);
            break;
          }
          if (old && item.count > old.count && item.count % 10 === 0) {
            triggerHype(`💥 PHÁ MỐC ${item.count} HỒ SƠ! 💥`, item.name, `Đang giữ vững TOP ${newRank} — Không gì cản nổi!`);
            break;
          }
        }
      }
      prevRankRef.current = nextMap;
    } catch {
      // ignore poll error
    }
  };

  useEffect(() => {
    prevRankRef.current = null;
    load(shift);
    const poll = setInterval(() => load(shift), 3000);
    const tick = setInterval(() => setClock(new Date().toLocaleTimeString('vi-VN')), 1000);
    const minuteLines = [
      '👑 ĐƯƠNG KIM CHIẾN THẦN GÕ PHÍM! 👑',
      '🔥 CẬP NHẬT BẢNG VÀNG PHÚT NÀY! 🔥',
      '⚡ AI SẼ LẬT ĐỔ NGÔI VƯƠNG TOP 1? ⚡',
      '🚀 TỐC ĐỘ BÀN THỜ — GÕ CHÁY BÀN PHÍM! 🚀',
    ];
    let hypeIdx = 0;
    const autoBurst = setInterval(() => {
      const top = prevRankRef.current
        ? Array.from(prevRankRef.current.entries()).find(([, v]) => v.rank === 1)
        : null;
      const leaderName = top ? top[0] : 'Chưa có ai khai hỏa';
      const leaderCount = top ? top[1].count : 0;
      const headline = minuteLines[hypeIdx++ % minuteLines.length];
      triggerHype(
        headline,
        leaderName,
        leaderCount > 0
          ? `Đang thống trị TOP 1 với ${leaderCount} hồ sơ — Anh em phía sau rượt lẹ lên!`
          : 'Ai sẽ là người đầu tiên phá băng mở bát TOP 1 hôm nay?! 🔥'
      );
    }, 60000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      clearInterval(autoBurst);
    };
  }, [shift]);

  const ranking: any[] = data?.ranking || [];
  const top3 = [ranking[1], ranking[0], ranking[2]]; // 2nd, 1st, 3rd for podium
  const todayDisplay = data?.todayDate || new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col relative overflow-hidden">
      <style>{`
        @keyframes hcmue-emoji-burst {
          0% { transform: translate(0, 0) scale(0.4) rotate(0deg); opacity: 1; }
          75% { opacity: 1; }
          100% { transform: translate(var(--tx), var(--ty)) scale(1.4) rotate(360deg); opacity: 0; }
        }
        @keyframes hcmue-bounce-in {
          0% { transform: scale(0.6) rotate(-3deg); opacity: 0; }
          20% { transform: scale(1.06) rotate(2deg); opacity: 1; }
          40% { transform: scale(0.98) rotate(-1deg); }
          100% { transform: scale(1) rotate(0deg); opacity: 1; }
        }
      `}</style>

      {/* Hype Explosion Overlay */}
      {hype && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
          <div
            className="relative bg-gradient-to-br from-amber-50 via-white to-rose-50 rounded-3xl border-4 border-amber-400 shadow-2xl px-10 py-8 max-w-2xl w-full text-center"
            style={{ animation: 'hcmue-bounce-in 0.45s ease-out forwards' }}
          >
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              {PARTICLES.map((p) => (
                <span
                  key={p.id}
                  style={{
                    position: 'absolute',
                    fontSize: '28px',
                    ['--tx' as any]: p.tx,
                    ['--ty' as any]: p.ty,
                    animation: `hcmue-emoji-burst 1.3s ease-out ${p.delay} infinite`,
                  }}
                >
                  {p.emoji}
                </span>
              ))}
            </div>
            <div className="relative text-xl sm:text-2xl font-black text-rose-600 tracking-wide">
              {hype.title}
            </div>
            <div className="relative text-4xl sm:text-5xl font-black text-[#1e3a5f] mt-3 tracking-tight">
              {hype.name}
            </div>
            <div className="relative text-lg font-bold text-amber-700 mt-2">
              {hype.sub}
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-[#1e3a5f] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-xs uppercase tracking-widest text-sky-200 font-semibold">
            Trường Đại học Sư phạm TP. Hồ Chí Minh • Khám sức khỏe sinh viên
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
            <Trophy className="w-7 h-7 text-amber-400" />
            BẢNG XẾP HẠNG CHIẾN THẦN NHẬP LIỆU LIVE
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() =>
              triggerHype(
                '👑 BIẾN CĂNG! SOÁN NGÔI TOP 1! 👑',
                ranking[0]?.name || 'Chiến thần nhập liệu',
                `Gõ cháy bàn phím với ${ranking[0]?.count || 99} hồ sơ — Không ai cản nổi!`
              )
            }
            className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
          >
            <Sparkles className="w-3.5 h-3.5" /> Nổ hiệu ứng
          </button>
          <div className="text-right">
            <div className="text-xs text-sky-200">Ngày {todayDisplay}</div>
            <div className="text-2xl font-mono font-bold tabular-nums">{clock}</div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-400/20 text-emerald-100 text-xs font-semibold border border-emerald-300/30">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> LIVE
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-5 space-y-5">
        {/* KPI + Shift Switcher */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-xs text-slate-500 font-semibold">Tổng hồ sơ đã nhập hôm nay</div>
            <div className="text-3xl font-black text-[#1e3a5f] font-mono mt-1 tabular-nums">
              {data?.totalEnteredToday ?? 0}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
            <div className="text-xs text-amber-700 font-semibold">Buổi Sáng (trước 12:30)</div>
            <div className="text-3xl font-black text-amber-600 font-mono mt-1 tabular-nums">
              {data?.totalMorning ?? 0}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-sky-200 p-4 shadow-xs">
            <div className="text-xs text-sky-700 font-semibold">Buổi Chiều (từ 12:30)</div>
            <div className="text-3xl font-black text-sky-600 font-mono mt-1 tabular-nums">
              {data?.totalAfternoon ?? 0}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-2 flex gap-1 shadow-xs">
            {(
              [
                ['ALL', 'Cả ngày'],
                ['MORNING', 'Sáng'],
                ['AFTERNOON', 'Chiều'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setShift(k)}
                className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition ${
                  shift === k ? 'bg-[#1e3a5f] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Top 3 Podium */}
        {ranking.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end pt-2">
            {top3.map((p, idx) => {
              const rank = idx === 1 ? 1 : idx === 0 ? 2 : 3;
              if (!p) return <div key={rank} className="hidden md:block" />;
              const styles =
                rank === 1
                  ? 'bg-gradient-to-b from-amber-50 to-white border-2 border-amber-400 shadow-lg md:-translate-y-2'
                  : rank === 2
                  ? 'bg-white border-2 border-slate-300 shadow-sm'
                  : 'bg-white border-2 border-orange-200 shadow-sm';
              const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : '🥉';
              return (
                <div key={p.name} className={`rounded-2xl p-5 text-center ${styles}`}>
                  <div className="text-4xl">{medal}</div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-amber-700 mt-1">
                    TOP {rank}
                  </div>
                  <div className="text-xl font-black text-slate-900 mt-1">{p.name}</div>
                  <div className="text-[11px] font-bold text-rose-600 mt-1">
                    {FUNNY_TITLES[rank - 1]}
                  </div>
                  <div className="mt-3 inline-flex items-baseline gap-1 px-4 py-1.5 rounded-full bg-[#1e3a5f] text-white font-mono font-extrabold text-xl">
                    {p.count} <span className="text-xs font-sans font-semibold text-sky-200">hồ sơ</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Full Leaderboard Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <Flame className="w-4 h-4 text-rose-500" /> Bảng xếp hạng chi tiết ({ranking.length} người nhập liệu)
            </h2>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-amber-500" /> Tự động cập nhật mỗi 3 giây
            </span>
          </div>
          {ranking.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-400">
              Chưa có hồ sơ nào được nhập trong buổi này — ai sẽ là người khai hỏa Top 1? 🔥
            </div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 bg-slate-50/50">
                  <th className="py-3 px-5 w-20">Hạng</th>
                  <th className="py-3 px-4">Người nhập liệu</th>
                  <th className="py-3 px-4">Danh hiệu</th>
                  <th className="py-3 px-4 text-center">Sáng</th>
                  <th className="py-3 px-4 text-center">Chiều</th>
                  <th className="py-3 px-5 text-right">Tổng buổi chọn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ranking.map((r, i) => (
                  <tr key={r.name} className={i === 0 ? 'bg-amber-50/40' : ''}>
                    <td className="py-3 px-5 font-black font-mono text-base">
                      {i === 0 ? <Crown className="w-5 h-5 text-amber-500 inline" /> : `#${i + 1}`}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">{r.name}</td>
                    <td className="py-3 px-4 text-xs font-semibold text-slate-600">
                      {FUNNY_TITLES[Math.min(i, FUNNY_TITLES.length - 1)]}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-amber-700 font-semibold">{r.morning}</td>
                    <td className="py-3 px-4 text-center font-mono text-sky-700 font-semibold">{r.afternoon}</td>
                    <td className="py-3 px-5 text-right font-mono font-black text-lg text-[#1e3a5f]">{r.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </main>
    </div>
  );
}
