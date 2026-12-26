import React, { useMemo, useState } from 'react';
import {
  Armchair,
  Code2,
  Download,
  LayoutGrid,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildHallPreset,
  HallSectionConfig,
  indexToRowLetter,
  isValidSeatMapConfig,
  listPhysicalSeatCodes,
  SeatMapConfig,
} from '../utils/conferenceHall';
import { toast } from 'sonner';

interface ConferenceHallBuilderModalProps {
  initialConfig: SeatMapConfig | null;
  onSave: (config: SeatMapConfig | null) => Promise<void>;
  onClose: () => void;
}

export default function ConferenceHallBuilderModal({
  initialConfig,
  onSave,
  onClose,
}: ConferenceHallBuilderModalProps) {
  const [config, setConfig] = useState<SeatMapConfig>(() =>
    isValidSeatMapConfig(initialConfig)
      ? JSON.parse(JSON.stringify(initialConfig))
      : buildHallPreset('TWO_WING', { rows: 16, leftSeats: 6, rightSeats: 6, vipRows: 2 })
  );
  const [mode, setMode] = useState<'PRESET' | 'CUSTOM' | 'JSON'>('PRESET');
  const [presetType, setPresetType] = useState<'TWO_WING' | 'THREE_BLOCK' | 'TWO_FLOOR'>('TWO_WING');
  const [presetRows, setPresetRows] = useState(18);
  const [presetLeft, setPresetLeft] = useState(6);
  const [presetMid, setPresetMid] = useState(8);
  const [presetRight, setPresetRight] = useState(6);
  const [presetVipRows, setPresetVipRows] = useState(2);
  const [jsonText, setJsonText] = useState('');
  const [saving, setSaving] = useState(false);

  const totalSeats = useMemo(() => listPhysicalSeatCodes(config).length, [config]);

  const applyPreset = () => {
    const next = buildHallPreset(presetType, {
      rows: presetRows,
      leftSeats: presetLeft,
      midSeats: presetMid,
      rightSeats: presetRight,
      vipRows: presetVipRows,
      stageLabel: config.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA',
    });
    setConfig(next);
    toast.success(`Đã áp dụng mẫu ${next.presetName} (${listPhysicalSeatCodes(next).length} ghế)`);
  };

  const updateSection = (secIdx: number, patch: Partial<HallSectionConfig>) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s, i) => (i === secIdx ? { ...s, ...patch } : s)),
    }));
  };

  const addSection = () => {
    setConfig((prev) => ({
      ...prev,
      sections: [
        ...prev.sections,
        {
          id: `section-${Date.now()}`,
          name: `Khu vực ${prev.sections.length + 1}`,
          wingLabels: ['Khu vực bên trái', 'Khu vực bên phải'],
          aisleLabels: ['Lối đi giữa'],
          rows: [
            {
              row: indexToRowLetter(prev.sections.reduce((acc, s) => acc + s.rows.length, 0)),
              zone: 'STUDENT',
              blocks: [6, 6],
              startNum: 1,
            },
          ],
        },
      ],
    }));
  };

  const removeSection = (secIdx: number) => {
    if (config.sections.length <= 1) {
      toast.error('Sơ đồ cần ít nhất 1 khu vực');
      return;
    }
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.filter((_, i) => i !== secIdx),
    }));
  };

  const addRowToSection = (secIdx: number) => {
    setConfig((prev) => {
      const allRowCount = prev.sections.reduce((acc, s) => acc + s.rows.length, 0);
      const sec = prev.sections[secIdx];
      const templateBlocks = sec.rows[sec.rows.length - 1]?.blocks || [6, 6];
      const nextRow = {
        row: indexToRowLetter(allRowCount),
        zone: 'STUDENT',
        blocks: [...templateBlocks],
        startNum: 1,
      };
      return {
        ...prev,
        sections: prev.sections.map((s, i) => (i === secIdx ? { ...s, rows: [...s.rows, nextRow] } : s)),
      };
    });
  };

  const updateRow = (secIdx: number, rowIdx: number, patch: Record<string, any>) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s, si) =>
        si === secIdx
          ? {
              ...s,
              rows: s.rows.map((r, ri) => (ri === rowIdx ? { ...r, ...patch } : r)),
            }
          : s
      ),
    }));
  };

  const removeRow = (secIdx: number, rowIdx: number) => {
    setConfig((prev) => ({
      ...prev,
      sections: prev.sections.map((s, si) =>
        si === secIdx ? { ...s, rows: s.rows.filter((_, ri) => ri !== rowIdx) } : s
      ),
    }));
  };

  const openJsonTab = () => {
    setJsonText(JSON.stringify(config, null, 2));
    setMode('JSON');
  };

  const applyJsonText = () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!isValidSeatMapConfig(parsed)) {
        toast.error('JSON sơ đồ không hợp lệ (phải có mảng sections và rows)');
        return;
      }
      setConfig(parsed);
      toast.success(`Đã nạp cấu hình JSON (${listPhysicalSeatCodes(parsed).length} ghế)`);
      setMode('CUSTOM');
    } catch (e: any) {
      toast.error(`Lỗi cú pháp JSON: ${e?.message || 'không hợp lệ'}`);
    }
  };

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'so-do-hoi-truong-hcmue.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(config);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleResetAuto = async () => {
    if (!window.confirm('Xóa cấu hình sơ đồ vật lý để quay về chế độ tự động chia 2 cánh theo ghế đã gán?')) return;
    setSaving(true);
    try {
      await onSave(null);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4 print:hidden"
      onClick={() => !saving && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-[#1e3a5f] dark:text-sky-400" />
              Thiết kế Sơ đồ Hội trường (Đồng bộ Sơ đồ ghế • Màn hình Live • Tra cứu)
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Tổng số ghế vật lý hiện tại: <strong className="text-[#1e3a5f] dark:text-sky-400">{totalSeats.toLocaleString('vi-VN')} ghế</strong> · {config.sections.length} khu vực
            </p>
          </div>
          <button type="button" onClick={() => !saving && onClose()} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-2.5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex gap-4">
            <button
              type="button"
              onClick={() => setMode('PRESET')}
              className={`pb-2.5 font-semibold border-b-2 -mb-px ${mode === 'PRESET' ? 'border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400' : 'border-transparent text-slate-500'}`}
            >
              1. Chọn mẫu hội trường nhanh
            </button>
            <button
              type="button"
              onClick={() => setMode('CUSTOM')}
              className={`pb-2.5 font-semibold border-b-2 -mb-px ${mode === 'CUSTOM' ? 'border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400' : 'border-transparent text-slate-500'}`}
            >
              2. Tùy chỉnh từng khu vực &amp; hàng ghế
            </button>
            <button
              type="button"
              onClick={openJsonTab}
              className={`pb-2.5 font-semibold border-b-2 -mb-px inline-flex items-center gap-1 ${mode === 'JSON' ? 'border-[#1e3a5f] text-[#1e3a5f] dark:border-sky-400 dark:text-sky-400' : 'border-transparent text-slate-500'}`}
            >
              <Code2 className="h-3.5 w-3.5" /> 3. Nhập / Xuất JSON sơ đồ
            </button>
          </div>
          <button
            type="button"
            onClick={downloadJson}
            className="mb-2 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" /> Tải JSON
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {mode === 'PRESET' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    ['TWO_WING', 'Hội trường 2 cánh cân đối', 'Khu vực bên trái | Lối đi giữa | Khu vực bên phải'],
                    ['THREE_BLOCK', 'Hội trường lớn 3 khối', 'Cánh trái | Khu trung tâm | Cánh phải'],
                    ['TWO_FLOOR', 'Hội trường 2 tầng', 'Tầng trệt (2 cánh) + Tầng lầu / Ban công'],
                  ] as const
                ).map(([key, title, desc]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPresetType(key)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      presetType === key
                        ? 'border-[#1e3a5f] bg-sky-50/70 dark:bg-sky-950/40 ring-1 ring-[#1e3a5f]'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-white">{title}</div>
                    <div className="text-[11px] text-slate-500 mt-1">{desc}</div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4">
                <div>
                  <label className="block font-semibold mb-1">Số hàng ghế</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={presetRows}
                    onChange={(e) => setPresetRows(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Ghế cánh trái / hàng</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={presetLeft}
                    onChange={(e) => setPresetLeft(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
                {presetType === 'THREE_BLOCK' && (
                  <div>
                    <label className="block font-semibold mb-1">Ghế khu giữa / hàng</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={presetMid}
                      onChange={(e) => setPresetMid(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono font-bold"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold mb-1">Ghế cánh phải / hàng</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={presetRight}
                    onChange={(e) => setPresetRight(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Số hàng VIP đầu</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={presetVipRows}
                    onChange={(e) => setPresetVipRows(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[220px]">
                  <label className="block font-semibold mb-1">Nhãn khu vực Sân khấu</label>
                  <input
                    value={config.stageLabel || ''}
                    onChange={(e) => setConfig({ ...config, stageLabel: e.target.value })}
                    placeholder="SÂN KHẤU / ĐOÀN CHỦ TỌA"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyPreset}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 font-semibold text-white"
                >
                  <Armchair className="h-4 w-4" /> Tạo sơ đồ từ mẫu này
                </button>
              </div>

              {/* Mini Visual Preview of Current Config */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-white p-4 space-y-3">
                <div className="mx-auto max-w-md rounded-lg bg-sky-500/20 border border-sky-400/40 py-1.5 text-center text-[10px] font-bold tracking-[0.2em] uppercase text-sky-200">
                  {config.stageLabel || 'SÂN KHẤU / ĐOÀN CHỦ TỌA'}
                </div>
                <div className="space-y-3 max-h-56 overflow-y-auto pr-1">
                  {config.sections.map((sec) => (
                    <div key={sec.id} className="space-y-1.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 text-center">
                        {sec.name} ({sec.rows.length} hàng)
                      </div>
                      {sec.rows.slice(0, 8).map((r) => (
                        <div key={r.row} className="flex items-center justify-center gap-2">
                          <span className="w-6 font-mono text-[10px] text-sky-300 text-right">{r.row}</span>
                          <div className="flex items-center gap-3">
                            {r.blocks.map((cnt, bi) => (
                              <div key={bi} className="flex gap-1">
                                {Array.from({ length: Math.min(cnt, 14) }).map((_, si) => (
                                  <span
                                    key={si}
                                    className={`w-3.5 h-3.5 rounded-sm ${
                                      r.zone === 'VIP'
                                        ? 'bg-amber-400/80'
                                        : r.zone === 'STAFF'
                                        ? 'bg-indigo-400/70'
                                        : 'bg-slate-600'
                                    }`}
                                  />
                                ))}
                              </div>
                            ))}
                          </div>
                          <span className="w-6 font-mono text-[10px] text-sky-300">{r.row}</span>
                        </div>
                      ))}
                      {sec.rows.length > 8 && (
                        <div className="text-center text-[10px] text-slate-500">… và {sec.rows.length - 8} hàng tiếp theo</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === 'CUSTOM' && (
            <div className="space-y-4">
              {config.sections.map((sec, si) => (
                <div key={sec.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 flex-1">
                      <input
                        value={sec.name}
                        onChange={(e) => updateSection(si, { name: e.target.value })}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 font-bold"
                        placeholder="Tên khu vực / tầng"
                      />
                      <input
                        value={(sec.wingLabels || []).join(', ')}
                        onChange={(e) =>
                          updateSection(si, {
                            wingLabels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean),
                          })
                        }
                        className="flex-1 min-w-[200px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5"
                        placeholder="Tên các cánh cách nhau dấu phẩy, VD: Khu vực bên trái, Khu vực bên phải"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => addRowToSection(si)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1e3a5f] text-white px-2.5 py-1.5 font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5" /> Thêm hàng
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSection(si)}
                        className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                        title="Xóa khu vực"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase text-slate-500">
                        <tr>
                          <th className="py-1.5 px-2 w-20">Hàng</th>
                          <th className="py-1.5 px-2 w-32">Phân khu</th>
                          <th className="py-1.5 px-2">Số ghế mỗi cánh/khối (VD: 6, 6 hoặc 5, 8, 5)</th>
                          <th className="py-1.5 px-2 w-24">Số đầu</th>
                          <th className="py-1.5 px-2">Ghế bỏ trống / cột (VD: A06, A07)</th>
                          <th className="py-1.5 px-2 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {sec.rows.map((r, ri) => (
                          <tr key={`${sec.id}-${ri}`}>
                            <td className="py-1.5 px-2">
                              <input
                                value={r.row}
                                onChange={(e) =>
                                  updateRow(si, ri, { row: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) })
                                }
                                className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-mono font-bold text-center"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <select
                                value={r.zone || 'STUDENT'}
                                onChange={(e) => updateRow(si, ri, { zone: e.target.value })}
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1"
                              >
                                <option value="VIP">VIP / Chủ tọa</option>
                                <option value="STAFF">Cán bộ / GV</option>
                                <option value="STUDENT">Sinh viên</option>
                                <option value="GUEST">Khách mời</option>
                              </select>
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                value={r.blocks.join(', ')}
                                onChange={(e) => {
                                  const nums = e.target.value
                                    .split(/[,\s]+/)
                                    .map((x) => parseInt(x, 10))
                                    .filter((n) => !Number.isNaN(n) && n > 0 && n <= 40);
                                  if (nums.length > 0) updateRow(si, ri, { blocks: nums });
                                }}
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-mono"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                type="number"
                                min={1}
                                value={r.startNum || 1}
                                onChange={(e) => updateRow(si, ri, { startNum: Math.max(1, Number(e.target.value)) })}
                                className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-mono"
                              />
                            </td>
                            <td className="py-1.5 px-2">
                              <input
                                value={(r.disabledSeats || []).join(', ')}
                                onChange={(e) =>
                                  updateRow(si, ri, {
                                    disabledSeats: e.target.value
                                      .split(/[,\s]+/)
                                      .map((x) => x.trim().toUpperCase())
                                      .filter(Boolean),
                                  })
                                }
                                placeholder="Trống"
                                className="w-full rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-mono"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => removeRow(si, ri)}
                                className="p-1 text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={addSection}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" /> Thêm Khu vực / Tầng mới (VD: Ban công / Lầu 2)
              </button>
            </div>
          )}

          {mode === 'JSON' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-slate-500">
                  Dán cấu hình JSON sơ đồ hội trường chính thức hoặc tải tệp JSON từ máy tính để nạp ngay.
                </p>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800">
                  <Upload className="h-3.5 w-3.5" /> Nạp từ file .json
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      f.text().then((txt) => setJsonText(txt));
                    }}
                  />
                </label>
              </div>
              <textarea
                rows={16}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-300 p-3 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={applyJsonText}
                className="rounded-xl bg-sky-600 hover:bg-sky-700 text-white px-4 py-2 font-semibold"
              >
                Kiểm tra &amp; Áp dụng JSON
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={handleResetAuto}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Về chế độ tự động chia 2 cánh
          </button>
          <div className="flex items-center gap-2">
            <button type="button" disabled={saving} onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
              Đóng
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? 'Đang lưu...' : `Lưu sơ đồ (${totalSeats} ghế)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
