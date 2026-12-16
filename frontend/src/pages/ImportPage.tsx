import React, { useEffect, useState } from 'react';
import { Upload, FileSpreadsheet, Download } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN } from '../utils/format';
import { toast } from 'sonner';

export default function ImportPage() {
  const [type, setType] = useState<'RFID' | 'VOLUNTEER'>('RFID');
  const [dryRun, setDryRun] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const res = await api.get('/import/history');
      setHistory(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải lịch sử nhập dữ liệu');
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('type', type);
      fd.append('dryRun', String(dryRun));
      const res = await api.post('/import/excel', fd);
      setResult(res);
      toast.success(dryRun ? 'Đã chạy thử kiểm tra dữ liệu thành công' : 'Đã nhập dữ liệu thành công');
      if (!dryRun) void loadHistory();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi nhập tệp Excel');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Nhập dữ liệu từ Excel</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Hỗ trợ danh sách sinh viên, thẻ RFID và kết quả tình nguyện</p>
      </div>

      <form onSubmit={handleUpload} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">Loại dữ liệu</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as any)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            >
              <option value="RFID">Danh sách Sinh viên &amp; RFID</option>
              <option value="VOLUNTEER">Kết quả hoạt động tình nguyện</option>
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Chọn tệp Excel (.xlsx)</label>
            <input
              type="file"
              accept=".xlsx,.xls"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs file:mr-3 file:py-1 file:px-3 file:rounded-lg file:border-0 file:bg-[#1e3a5f] file:text-white file:text-xs file:font-semibold"
            />
          </div>
          <div className="md:col-span-4 flex flex-wrap items-center justify-end gap-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mr-1 cursor-pointer">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
              Chạy thử
            </label>
            <button
              type="button"
              onClick={() => window.open(`/api/import/template?type=${type}`, '_blank')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold transition"
            >
              <Download className="w-4 h-4" /> Tệp mẫu
            </button>
            <button
              type="submit"
              disabled={!file || uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50 transition"
            >
              <Upload className="w-4 h-4" /> {uploading ? 'Đang xử lý...' : dryRun ? 'Kiểm tra' : 'Nhập dữ liệu'}
            </button>
          </div>
        </div>

        {result?.summary && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div>Tổng dòng: <strong>{result.summary.totalRows}</strong></div>
            <div className="text-emerald-700 dark:text-emerald-400">Thêm mới: <strong>{result.summary.insertedRows}</strong></div>
            <div>Cập nhật: <strong>{result.summary.updatedRows}</strong></div>
            <div className="text-amber-700 dark:text-amber-400">Xung đột: <strong>{result.summary.conflictRows}</strong></div>
            <div className="text-rose-700 dark:text-rose-400">Lỗi: <strong>{result.summary.failedRows}</strong></div>
            <div>Bỏ qua: <strong>{result.summary.skippedRows}</strong></div>
          </div>
        )}
      </form>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
          <FileSpreadsheet className="w-4 h-4 text-[#1e3a5f] dark:text-sky-400" /> Lịch sử nhập dữ liệu
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-2.5 px-4">Thời gian</th>
              <th className="py-2.5 px-4">Tên tệp</th>
              <th className="py-2.5 px-4">Tổng</th>
              <th className="py-2.5 px-4">Thêm mới</th>
              <th className="py-2.5 px-4">Xung đột</th>
              <th className="py-2.5 px-4">Bỏ qua</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loadingHistory ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  Đang tải lịch sử nhập dữ liệu...
                </td>
              </tr>
            ) : history.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  Chưa có lịch sử nhập dữ liệu nào
                </td>
              </tr>
            ) : (
              history.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(h.createdAt)}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">{h.fileName}</td>
                  <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 tabular-nums">{h.totalRows}</td>
                  <td className="py-2.5 px-4 text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">{h.insertedRows}</td>
                  <td className="py-2.5 px-4 text-amber-700 dark:text-amber-400 tabular-nums">{h.conflictRows}</td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 tabular-nums">{h.skippedRows}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
