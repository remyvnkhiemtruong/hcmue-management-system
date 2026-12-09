import React, { useEffect, useRef, useState } from 'react';
import { Activity, CheckCircle2, ClipboardCheck, Clock, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../services/api';

function playBoomSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.25, 0.55].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(170, ctx.currentTime + delay);
      osc.frequency.exponentialRampToValueAtTime(36, ctx.currentTime + delay + 0.22);
      gain.gain.setValueAtTime(0.35, ctx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.25);
    });
  } catch {
    // ignore autoplay restrictions
  }
}

function fireBigFireworks() {
  playBoomSound();
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;';
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  const colors = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#ec4899', '#facc15', '#a855f7'];
  const particles: Array<{ x: number; y: number; vx: number; vy: number; color: string; size: number; life: number }> = [];
  const spawn = (rx: number, ry: number, count: number) => {
    const cx = canvas.width * rx;
    const cy = canvas.height * ry;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 11;
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2,
        color: colors[i % colors.length],
        size: 4 + Math.random() * 5,
        life: 1,
      });
    }
  };
  spawn(0.2, 0.55, 70);
  spawn(0.8, 0.55, 70);
  spawn(0.5, 0.4, 100);
  window.setTimeout(() => { spawn(0.3, 0.3, 80); spawn(0.7, 0.3, 80); }, 350);
  window.setTimeout(() => { spawn(0.5, 0.25, 110); }, 750);

  let raf = 0;
  const step = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let alive = false;
    for (const p of particles) {
      if (p.life <= 0) continue;
      alive = true;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.life -= 0.015;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    if (alive) raf = requestAnimationFrame(step);
    else canvas.remove();
  };
  raf = requestAnimationFrame(step);
  window.setTimeout(() => { cancelAnimationFrame(raf); canvas.remove(); }, 4600);
}

const FIREWORK_PARTICLES = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * Math.PI * 2;
  const dist = 120 + (i % 4) * 45;
  const colors = ['#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#eab308', '#ec4899'];
  return {
    id: i,
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist)}px`,
    color: colors[i % colors.length],
    delay: `${(i % 5) * 0.08}s`,
  };
});

export default function HealthLiveBoardPage() {
  const [data, setData] = useState<any>(null);
  const [loadError, setLoadError] = useState('');
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString('vi-VN'));
  const [celebration, setCelebration] = useState<{ fullName: string; studentNo: string; department?: string | null } | null>(null);
  const seenCheckedOutRef = useRef<Set<string> | null>(null);
  const timerRef = useRef<number | null>(null);

  const triggerCelebration = (stu: { fullName: string; studentNo: string; department?: string | null }) => {
    setCelebration(stu);
    fireBigFireworks();
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCelebration(null), 4800);
  };

  const load = async () => {
    try {
      const res = await api.get('/health-checkups/live-board');
      setData(res);
      setLoadError('');
      const list: any[] = [...(res?.waitingEntry || []), ...(res?.completed || [])];
      if (seenCheckedOutRef.current === null) {
        seenCheckedOutRef.current = new Set(list.map((x) => x.studentNo));
      } else {
        const newlyDone = list.find((x) => !seenCheckedOutRef.current!.has(x.studentNo));
        seenCheckedOutRef.current = new Set(list.map((x) => x.studentNo));
        if (newlyDone) {
          triggerCelebration({ fullName: newlyDone.fullName, studentNo: newlyDone.studentNo, department: newlyDone.department });
        }
      }
    } catch (error) {
      setData(null);
      setCelebration(null);
      seenCheckedOutRef.current = null;
      setLoadError(error instanceof Error ? error.message : 'Không thể tải bảng theo dõi');
    }
  };

  useEffect(() => {
    load();
    const poll = setInterval(load, 3000);
    const tick = setInterval(() => setClock(new Date().toLocaleTimeString('vi-VN')), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  const counts = data?.counts || { inProgress: 0, waitingEntry: 0, completed: 0 };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col relative overflow-hidden">
      <style>{`
        @keyframes hcmue-fw {
          0% { transform: translate(0, 0) scale(0.3); opacity: 1; }
          70% { opacity: 1; }
          100% { transform: translate(var(--tx), var(--ty)) scale(1.1); opacity: 0; }
        }
        @keyframes hcmue-pop {
          0% { transform: scale(0.75); opacity: 0; }
          15% { transform: scale(1.03); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>

      {loadError && <p role="alert" className="order-last px-4 py-3 text-center text-sm text-rose-800">{loadError}</p>}
      {data?.hasHealthSession === false && <p className="order-last px-4 py-3 text-center text-sm text-amber-900">Chưa có buổi điểm danh khám sức khỏe hôm nay.</p>}

      {celebration && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
          <div className="relative bg-white rounded-3xl border-2 border-emerald-400 shadow-2xl px-10 py-8 max-w-2xl w-full text-center overflow-visible" style={{ animation: 'hcmue-pop 0.35s ease-out forwards' }}>
            {/* Fireworks burst */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              {FIREWORK_PARTICLES.map((p) => (
                <span
                  key={p.id}
                  style={{
                    position: 'absolute',
                    width: '12px',
                    height: '12px',
                    borderRadius: '9999px',
                    backgroundColor: p.color,
                    ['--tx' as any]: p.tx,
                    ['--ty' as any]: p.ty,
                    animation: `hcmue-fw 1.4s ease-out ${p.delay} infinite`,
                  }}
                />
              ))}
            </div>

            {/* Christmas Tree SVG */}
            <div className="relative flex justify-center items-end gap-4 mb-3">
              <span className="text-4xl animate-bounce">🎆</span>
              <svg className="animate-bounce" width="108" height="122" viewBox="0 0 96 110" fill="none" xmlns="http://www.w3.org/2000/svg">
                <polygon points="48,6 52,16 63,16 54,23 57,33 48,27 39,33 42,23 33,16 44,16" fill="#f59e0b" />
                <polygon points="48,20 26,50 70,50" fill="#15803d" />
                <polygon points="48,38 20,72 76,72" fill="#16a34a" />
                <polygon points="48,56 14,94 82,94" fill="#15803d" />
                <rect x="41" y="94" width="14" height="14" rx="2" fill="#92400e" />
                <circle cx="40" cy="44" r="3.5" fill="#ef4444" />
                <circle cx="56" cy="46" r="3.5" fill="#facc15" />
                <circle cx="34" cy="64" r="4" fill="#38bdf8" />
                <circle cx="50" cy="62" r="4" fill="#ef4444" />
                <circle cx="62" cy="66" r="4" fill="#facc15" />
                <circle cx="28" cy="84" r="4" fill="#facc15" />
                <circle cx="44" cy="82" r="4" fill="#ec4899" />
                <circle cx="60" cy="84" r="4" fill="#38bdf8" />
                <circle cx="70" cy="86" r="4" fill="#ef4444" />
              </svg>
              <span className="text-4xl animate-bounce">🧨</span>
            </div>

            <div className="relative inline-flex items-center gap-2 px-5 py-2 rounded-full bg-amber-100 text-amber-900 border-2 border-amber-300 text-base font-black mb-3 shadow-xs">
              <Sparkles className="w-5 h-5 text-amber-500" />
              ĐÙNG ĐÙNG! CHÚC MỪNG HOÀN THÀNH KHÁM SỨC KHỎE! 🎄🎆
              <Sparkles className="w-5 h-5 text-amber-500" />
            </div>

            <div className="relative text-3xl sm:text-4xl font-extrabold text-[#1e3a5f] tracking-tight">
              {celebration.fullName}
            </div>
            <div className="relative text-lg font-mono font-semibold text-slate-600 mt-1.5">
              MSSV: {celebration.studentNo}
            </div>
            {celebration.department && (
              <div className="relative text-base font-semibold text-emerald-700 mt-1">
                {celebration.department}
              </div>
            )}
          </div>
        </div>
      )}
      <header className="bg-[#1e3a5f] text-white border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <div className="text-xs uppercase tracking-widest text-sky-200 font-semibold">
            Trường Đại học Sư phạm TP. Hồ Chí Minh
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            BẢNG THEO DÕI KHÁM SỨC KHỎE TRỰC TIẾP
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-xs text-sky-200">
              Ngày {data?.todayDate || new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}
            </div>
            <div className="text-2xl font-mono font-bold tabular-nums">{clock}</div>
          </div>
          <button
            type="button"
            onClick={() => triggerCelebration({ fullName: 'Trương Minh Khiêm', studentNo: '52.01.104.040', department: 'Khoa Công nghệ Thông tin' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-bold shadow-xs transition cursor-pointer"
          >
            🎄 Thử nổ pháo bông
          </button>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-400/20 text-emerald-100 text-xs font-semibold border border-emerald-300/30">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> LIVE
          </span>
        </div>
      </header>

      <main className="flex-1 p-5 grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Column 1: Đang khám (Check-in) */}
        <section className="bg-white rounded-2xl border border-amber-200 shadow-xs flex flex-col overflow-hidden">
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Clock className="w-6 h-6 text-amber-600" />
              <div>
                <h2 className="text-lg font-bold text-amber-800">ĐANG KHÁM</h2>
                <p className="text-xs text-amber-700/80">Đã Check-in tiếp nhận</p>
              </div>
            </div>
            <span className="text-3xl font-extrabold font-mono text-amber-700 tabular-nums">
              {counts.inProgress}
            </span>
          </div>
          <div className="p-4 space-y-2.5 overflow-y-auto max-h-[calc(100vh-210px)]">
            {(data?.inProgress || []).length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">Chưa có sinh viên đang khám</div>
            ) : (
              data.inProgress.map((s: any) => (
                <div key={s.studentNo} className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200/70 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-base text-slate-900">{s.fullName}</div>
                    <div className="text-xs font-mono text-amber-700 mt-0.5">{s.studentNo}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-semibold shrink-0">
                    Đang khám
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 2: Đã khám xong (Check-out, chờ nhập liệu) */}
        <section className="bg-white rounded-2xl border border-sky-200 shadow-xs flex flex-col overflow-hidden">
          <div className="bg-sky-50 border-b border-sky-200 px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Activity className="w-6 h-6 text-sky-600" />
              <div>
                <h2 className="text-lg font-bold text-sky-800">ĐÃ KHÁM XONG</h2>
                <p className="text-xs text-sky-700/80">Đã Check-out — Chờ nhập liệu</p>
              </div>
            </div>
            <span className="text-3xl font-extrabold font-mono text-sky-700 tabular-nums">
              {counts.waitingEntry}
            </span>
          </div>
          <div className="p-4 space-y-2.5 overflow-y-auto max-h-[calc(100vh-210px)]">
            {(data?.waitingEntry || []).length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">Không có hồ sơ chờ nhập liệu</div>
            ) : (
              data.waitingEntry.map((s: any) => (
                <div key={s.id} className="p-3.5 rounded-xl bg-sky-50/50 border border-sky-200/70 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-base text-slate-900">
                      {s.stt ? <span className="text-sky-700 mr-2">#{s.stt}</span> : null}
                      {s.fullName}
                    </div>
                    <div className="text-xs font-mono text-slate-500 mt-0.5">{s.studentNo}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-sky-100 text-sky-800 text-xs font-semibold shrink-0">
                    Đã khám xong
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Column 3: Đã nhập liệu */}
        <section className="bg-white rounded-2xl border border-emerald-200 shadow-xs flex flex-col overflow-hidden">
          <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ClipboardCheck className="w-6 h-6 text-emerald-600" />
              <div>
                <h2 className="text-lg font-bold text-emerald-800">ĐÃ NHẬP LIỆU</h2>
                <p className="text-xs text-emerald-700/80">Hoàn tất hồ sơ khám hôm nay</p>
              </div>
            </div>
            <span className="text-3xl font-extrabold font-mono text-emerald-700 tabular-nums">
              {counts.completed}
            </span>
          </div>
          <div className="p-4 space-y-2.5 overflow-y-auto max-h-[calc(100vh-210px)]">
            {(data?.completed || []).length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">Chưa có hồ sơ nhập xong hôm nay</div>
            ) : (
              data.completed.map((s: any) => (
                <div key={s.id} className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200/70 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-base text-slate-900">
                      {s.stt ? <span className="text-emerald-700 mr-2">#{s.stt}</span> : null}
                      {s.fullName}
                    </div>
                    <div className="text-xs font-mono text-slate-500 mt-0.5">{s.studentNo}</div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-semibold shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Đã nhập liệu
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
