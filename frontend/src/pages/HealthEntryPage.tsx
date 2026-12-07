import React, { useEffect, useState } from 'react';
import { MonitorPlay, RefreshCw, Save, CheckCircle2, Clock } from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

export default function HealthEntryPage() {
  const [board, setBoard] = useState<any>(null);
  const [selected, setSelected] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    heightCm: '',
    weightKg: '',
    bloodPressure: '',
    heartRate: '',
    visionLeft: '',
    visionRight: '',
    healthClassification: 'Loại I',
    notes: '',
  });

  const loadBoard = async () => {
    try {
      const res = await api.get('/health-checkups/live-board');
      setBoard(res);
    } catch {
      // ignore poll error
    }
  };

  useEffect(() => {
    loadBoard();
    const t = setInterval(loadBoard, 5000);
    return () => clearInterval(t);
  }, []);

  const selectStudent = (s: any) => {
    setSelected(s);
    setForm({
      heightCm: s.heightCm != null ? String(s.heightCm) : '',
      weightKg: s.weightKg != null ? String(s.weightKg) : '',
      bloodPressure: s.bloodPressure || '',
      heartRate: s.heartRate != null ? String(s.heartRate) : '',
      visionLeft: s.visionLeft || '10/10',
      visionRight: s.visionRight || '10/10',
      healthClassification: s.healthClassification || 'Loại I',
      notes: s.notes || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    try {
      await api.patch(`/health-checkups/${selected.id}`, {
        isExamined: true,
        heightCm: form.heightCm ? Number(form.heightCm) : null,
        weightKg: form.weightKg ? Number(form.weightKg) : null,
        bloodPressure: form.bloodPressure.trim() || null,
        heartRate: form.heartRate ? Number(form.heartRate) : null,
        visionLeft: form.visionLeft.trim() || null,
        visionRight: form.visionRight.trim() || null,
        healthClassification: form.healthClassification || null,
        notes: form.notes.trim() || null,
      });
      toast.success(`Đã nhập liệu xong cho ${selected.fullName}`);
      setSelected(null);
      loadBoard();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể lưu dữ liệu khám sức khỏe');
    } finally {
      setSaving(false);
    }
  };

  const waiting = board?.waitingEntry || [];
  const completed = board?.completed || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Nhập liệu khám sức khỏe trong ngày
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Tự động cập nhật mỗi 5 giây • Chỉ hiển thị sinh viên đã Check-out ngày {board?.todayDate || 'hôm nay'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={loadBoard}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Làm mới
          </button>
          <a
            href="/health-board"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold"
          >
            <MonitorPlay className="w-4 h-4" /> Mở màn hình chiếu Live
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Waiting Queue */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-sky-600" /> Chờ nhập liệu ({waiting.length})
            </span>
            <span className="text-[11px] font-semibold text-emerald-600">
              Đã nhập: {completed.length}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[65vh] overflow-y-auto">
            {waiting.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Hiện chưa có sinh viên nào chờ nhập liệu hôm nay.
              </div>
            ) : (
              waiting.map((s: any) => (
                <button
                  key={s.id}
                  onClick={() => selectStudent(s)}
                  className={`w-full text-left px-4 py-3 transition flex items-center justify-between gap-2 ${
                    selected?.id === s.id
                      ? 'bg-sky-50 dark:bg-sky-950/50 border-l-4 border-[#1e3a5f]'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {s.stt ? <span className="text-[#1e3a5f] dark:text-sky-400 mr-1.5">#{s.stt}</span> : null}
                      {s.fullName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">{s.studentNo}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[10px] font-semibold">
                    Đã khám xong
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right: Data Entry Form */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          {!selected ? (
            <div className="h-full min-h-[280px] flex flex-col items-center justify-center text-center text-xs text-slate-400">
              <CheckCircle2 className="w-10 h-10 text-slate-300 mb-2" />
              Chọn một sinh viên ở danh sách bên trái để bắt đầu nhập kết quả khám sức khỏe.
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-base font-bold text-slate-900 dark:text-white">
                  {selected.stt ? `#${selected.stt} — ` : ''}
                  {selected.fullName}
                </div>
                <div className="font-mono text-slate-500 mt-0.5">MSSV: {selected.studentNo}</div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Chiều cao (cm)</label>
                  <input type="number" step="0.1" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value })} placeholder="VD: 168" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Cân nặng (kg)</label>
                  <input type="number" step="0.1" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} placeholder="VD: 58.5" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" required />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Huyết áp (mmHg)</label>
                  <input value={form.bloodPressure} onChange={(e) => setForm({ ...form, bloodPressure: e.target.value })} placeholder="VD: 110/70" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Mạch (lần/phút)</label>
                  <input type="number" value={form.heartRate} onChange={(e) => setForm({ ...form, heartRate: e.target.value })} placeholder="VD: 75" className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Thị lực mắt trái</label>
                  <input value={form.visionLeft} onChange={(e) => setForm({ ...form, visionLeft: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Thị lực mắt phải</label>
                  <input value={form.visionRight} onChange={(e) => setForm({ ...form, visionRight: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Phân loại sức khỏe</label>
                  <select value={form.healthClassification} onChange={(e) => setForm({ ...form, healthClassification: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    <option value="Loại I">Loại I</option>
                    <option value="Loại II">Loại II</option>
                    <option value="Loại III">Loại III</option>
                    <option value="Loại IV">Loại IV</option>
                    <option value="Loại V">Loại V</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Ghi chú / Chẩn đoán</label>
                  <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-semibold">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50">
                  <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu & Hoàn tất nhập liệu'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
