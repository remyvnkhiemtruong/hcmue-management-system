import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle2, ClipboardCheck, Clock, RefreshCw } from 'lucide-react';
import { api } from '../services/api';

export default function HealthLiveBoardPage() {
  const [data, setData] = useState<any>(null);
  const [clock, setClock] = useState(() => new Date().toLocaleTimeString('vi-VN'));

  const load = async () => {
    try {
      const res = await api.get('/health-checkups/live-board');
      setData(res);
    } catch {
      // ignore transient poll errors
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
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
