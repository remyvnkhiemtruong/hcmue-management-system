import React, { useEffect, useMemo, useState } from 'react';
import { MonitorPlay, RefreshCw, Save, CheckCircle2, Clock, Sparkles, Search } from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

const SPECIALTIES = [
  { key: 'mat', label: 'Mắt (bệnh lý / ICD-10)' },
  { key: 'rangHamMat', label: 'Răng Hàm Mặt' },
  { key: 'taiMuiHong', label: 'Tai Mũi Họng' },
  { key: 'tuanHoan', label: 'Tuần hoàn' },
  { key: 'hoHap', label: 'Hô hấp' },
  { key: 'tieuHoa', label: 'Tiêu hóa' },
  { key: 'thanTietNieu', label: 'Thận - Tiết niệu' },
  { key: 'noiTiet', label: 'Nội tiết' },
  { key: 'coXuongKhop', label: 'Cơ xương khớp' },
  { key: 'thanKinh', label: 'Thần kinh' },
  { key: 'tamThan', label: 'Tâm thần' },
  { key: 'ngoaiKhoa', label: 'Ngoại khoa' },
  { key: 'daLieu', label: 'Da liễu' },
] as const;

type FormState = {
  heightCm: string;
  weightKg: string;
  pulse: string;
  bpSystolic: string;
  bpDiastolic: string;
  visionLeftUn: string;
  visionRightUn: string;
  visionLeftCor: string;
  visionRightCor: string;
  healthRank: string;
  conclusion: string;
  specialties: Record<string, string>;
};

const EMPTY_FORM = (): FormState => ({
  heightCm: '',
  weightKg: '',
  pulse: '',
  bpSystolic: '',
  bpDiastolic: '',
  visionLeftUn: '10/10',
  visionRightUn: '10/10',
  visionLeftCor: '',
  visionRightCor: '',
  healthRank: 'Loại I',
  conclusion: 'Đủ sức khỏe học tập',
  specialties: Object.fromEntries(SPECIALTIES.map((s) => [s.key, 'Bình thường'])),
});

export default function HealthEntryPage() {
  const [board, setBoard] = useState<any>(null);
  const [selected, setSelected] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [queueFilter, setQueueFilter] = useState('');
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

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

  const bmi = useMemo(() => {
    const h = Number(form.heightCm);
    const w = Number(form.weightKg);
    if (h > 50 && w > 10) {
      const m = h / 100;
      return (w / (m * m)).toFixed(1);
    }
    return '—';
  }, [form.heightCm, form.weightKg]);

  const selectStudent = async (s: any) => {
    setSelected(s);
    const base = EMPTY_FORM();
    try {
      const detail = await api.get(`/health-checkups/${s.id}`);
      const d = detail?.data || s;
      const spec: Record<string, string> = {};
      for (const sp of SPECIALTIES) {
        spec[sp.key] = d[sp.key] || 'Bình thường';
      }
      setForm({
        heightCm: d.heightCm != null ? String(d.heightCm) : '',
        weightKg: d.weightKg != null ? String(d.weightKg) : '',
        pulse: d.pulse != null ? String(d.pulse) : '',
        bpSystolic: d.bpSystolic != null ? String(d.bpSystolic) : '',
        bpDiastolic: d.bpDiastolic != null ? String(d.bpDiastolic) : '',
        visionLeftUn: d.visionLeftUn || '10/10',
        visionRightUn: d.visionRightUn || '10/10',
        visionLeftCor: d.visionLeftCor || '',
        visionRightCor: d.visionRightCor || '',
        healthRank: d.healthRank || 'Loại I',
        conclusion: d.conclusion || 'Đủ sức khỏe học tập',
        specialties: spec,
      });
    } catch {
      setForm(base);
    }
  };

  const fillAllNormal = () => {
    setForm((prev) => ({
      ...prev,
      visionLeftUn: prev.visionLeftUn || '10/10',
      visionRightUn: prev.visionRightUn || '10/10',
      healthRank: 'Loại I',
      conclusion: 'Đủ sức khỏe học tập',
      specialties: Object.fromEntries(SPECIALTIES.map((s) => [s.key, 'Bình thường'])),
    }));
    toast.success('Đã điền nhanh tất cả chuyên khoa: Bình thường');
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
        pulse: form.pulse ? Number(form.pulse) : null,
        bpSystolic: form.bpSystolic ? Number(form.bpSystolic) : null,
        bpDiastolic: form.bpDiastolic ? Number(form.bpDiastolic) : null,
        visionLeftUn: form.visionLeftUn.trim() || null,
        visionRightUn: form.visionRightUn.trim() || null,
        visionLeftCor: form.visionLeftCor.trim() || null,
        visionRightCor: form.visionRightCor.trim() || null,
        healthRank: form.healthRank || null,
        conclusion: form.conclusion.trim() || null,
        ...form.specialties,
      });
      toast.success(`Đã hoàn tất nhập liệu cho ${selected.fullName}`);
      setSelected(null);
      loadBoard();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể lưu dữ liệu khám sức khỏe');
    } finally {
      setSaving(false);
    }
  };

  const waiting = (board?.waitingEntry || []).filter((s: any) => {
    const q = queueFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.fullName || '').toLowerCase().includes(q) ||
      String(s.studentNo || '').toLowerCase().includes(q) ||
      String(s.stt || '').includes(q)
    );
  });
  const completed = board?.completed || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Nhập liệu khám sức khỏe trong ngày
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live update mỗi 5 giây • Chỉ hiển thị sinh viên đã Check-out ngày {board?.todayDate || 'hôm nay'}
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
            <MonitorPlay className="w-4 h-4" /> Màn hình chiếu Live
          </a>
          <a
            href="/health-ranking"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
          >
            <Sparkles className="w-4 h-4" /> BXH Nhập liệu
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Live Waiting Queue */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-sky-600" /> Chờ nhập liệu ({waiting.length})
            </span>
            <span className="text-[11px] font-semibold text-emerald-600">
              Đã nhập: {completed.length}
            </span>
          </div>
          <div className="p-2.5 border-b border-slate-100 dark:border-slate-800">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={queueFilter}
                onChange={(e) => setQueueFilter(e.target.value)}
                placeholder="Lọc theo STT, MSSV, Họ tên..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none"
              />
            </div>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[70vh] overflow-y-auto">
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

        {/* Right: Full Python-Parity Clinical Form */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5">
          {!selected ? (
            <div className="h-full min-h-[360px] flex flex-col items-center justify-center text-center text-xs text-slate-400">
              <CheckCircle2 className="w-10 h-10 text-slate-300 mb-2" />
              Chọn một sinh viên ở danh sách chờ bên trái để nhập đầy đủ hồ sơ khám sức khỏe.
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-5 text-xs">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-base font-bold text-slate-900 dark:text-white">
                    {selected.stt ? `#${selected.stt} — ` : ''}
                    {selected.fullName}
                  </div>
                  <div className="font-mono text-slate-500 mt-0.5">MSSV: {selected.studentNo}</div>
                </div>
                <button
                  type="button"
                  onClick={fillAllNormal}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-semibold hover:bg-emerald-100"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Điền nhanh tất cả Bình thường
                </button>
              </div>

              {/* 1. Thể lực & Sinh hiệu */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  1. Thể lực &amp; Sinh hiệu
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Chiều cao (cm)</label>
                    <input type="number" step="0.1" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value })} placeholder="168" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" required />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Cân nặng (kg)</label>
                    <input type="number" step="0.1" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} placeholder="58" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" required />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">BMI</label>
                    <input value={bmi} readOnly disabled className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/60 font-mono text-slate-500" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Mạch (l/p)</label>
                    <input type="number" value={form.pulse} onChange={(e) => setForm({ ...form, pulse: e.target.value })} placeholder="75" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">HA tâm thu</label>
                    <input type="number" value={form.bpSystolic} onChange={(e) => setForm({ ...form, bpSystolic: e.target.value })} placeholder="110" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">HA tâm trương</label>
                    <input type="number" value={form.bpDiastolic} onChange={(e) => setForm({ ...form, bpDiastolic: e.target.value })} placeholder="70" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                </div>
              </div>

              {/* 2. Thị lực */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  2. Thị lực
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Không kính (Trái)</label>
                    <input value={form.visionLeftUn} onChange={(e) => setForm({ ...form, visionLeftUn: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Không kính (Phải)</label>
                    <input value={form.visionRightUn} onChange={(e) => setForm({ ...form, visionRightUn: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Có kính (Trái)</label>
                    <input value={form.visionLeftCor} onChange={(e) => setForm({ ...form, visionLeftCor: e.target.value })} placeholder="—" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Có kính (Phải)</label>
                    <input value={form.visionRightCor} onChange={(e) => setForm({ ...form, visionRightCor: e.target.value })} placeholder="—" className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
                  </div>
                </div>
              </div>

              {/* 3. Khám 13 chuyên khoa */}
              <div>
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                  3. Khám chuyên khoa (13 chuyên khoa — ICD-10)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {SPECIALTIES.map((sp) => (
                    <div key={sp.key}>
                      <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">{sp.label}</label>
                      <input
                        value={form.specialties[sp.key] || ''}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            specialties: { ...prev.specialties, [sp.key]: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* 4. Phân loại & Kết luận */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Phân loại sức khỏe</label>
                  <select value={form.healthRank} onChange={(e) => setForm({ ...form, healthRank: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    <option value="Loại I">Loại I</option>
                    <option value="Loại II">Loại II</option>
                    <option value="Loại III">Loại III</option>
                    <option value="Loại IV">Loại IV</option>
                    <option value="Loại V">Loại V</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Kết luận / Ghi chú</label>
                  <input value={form.conclusion} onChange={(e) => setForm({ ...form, conclusion: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800" />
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
