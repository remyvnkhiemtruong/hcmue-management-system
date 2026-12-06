import React, { useEffect, useState, useRef } from 'react';
import { Download, Search, Upload, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { formatDateVN } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerPage() {
  const [records, setRecords] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [showAdd, setShowAdd] = useState(false);
  const [mssv, setMssv] = useState('');
  const [activityName, setActivityName] = useState('');
  const [activityDate, setActivityDate] = useState('');
  const [volunteerDays, setVolunteerDays] = useState('1');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async () => {
    const qs = new URLSearchParams({ page: String(page), limit: '25', ...(search ? { search } : {}) });
    const [recRes, statRes] = await Promise.all([
      api.get(`/volunteer/records?${qs}`),
      api.get('/volunteer/statistics'),
    ]);
    setRecords(recRes.data || []);
    setTotalPages(recRes.pagination?.totalPages || 1);
    setStats(statRes);
  };

  useEffect(() => {
    load();
  }, [page]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/volunteer/records', {
        studentNo: mssv,
        activityName,
        activityDate: activityDate || null,
        volunteerDays: Number(volunteerDays),
      });
      toast.success('Đã thêm kết quả tình nguyện');
      setShowAdd(false);
      setMssv('');
      setActivityName('');
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi thêm kết quả');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('type', 'VOLUNTEER');
      fd.append('dryRun', 'false');
      const res = await api.post('/import/excel', fd);
      toast.success(`Đã nhập ${res.summary?.insertedRows || 0} bản ghi mới (bỏ qua ${res.summary?.skippedRows || 0} dòng trùng)`);
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi nhập tệp Excel');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Xác nhận xóa bản ghi kết quả tình nguyện này?')) return;
    await api.delete(`/volunteer/records/${id}`);
    toast.success('Đã xóa bản ghi');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Kết quả &amp; Ngày tình nguyện</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tổng cộng: <strong className="tabular-nums">{stats?.totalVolunteerDays?.toLocaleString('vi-VN') || 0}</strong> ngày ({stats?.totalRecords?.toLocaleString('vi-VN') || 0} bản ghi)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportFile} />
          <button
            onClick={() => window.open('/api/import/template?type=VOLUNTEER', '_blank')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Tải tệp mẫu
          </button>
          <button
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" /> {importing ? 'Đang nhập...' : 'Nhập Excel'}
          </button>
          <button
            onClick={() => window.open('/api/volunteer/export', '_blank')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Xuất Excel
          </button>
          <button
            onClick={() => setShowAdd((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> Thêm thủ công
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
          <input required value={mssv} onChange={(e) => setMssv(e.target.value)} placeholder="MSSV" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input required value={activityName} onChange={(e) => setActivityName(e.target.value)} placeholder="Tên hoạt động tham gia" className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <input type="number" step="0.5" min="0.5" required value={volunteerDays} onChange={(e) => setVolunteerDays(e.target.value)} placeholder="Số ngày" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <div className="flex gap-2">
            <input type="date" value={activityDate} onChange={(e) => setActivityDate(e.target.value)} className="flex-1 px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800" />
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium">Lưu</button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (setPage(1), load())}
              placeholder="Tìm MSSV, Họ tên, Tên hoạt động..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none"
            />
          </div>
          <button onClick={() => (setPage(1), load())} className="px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium">
            Tìm
          </button>
        </div>
        <div className="overflow-auto max-h-[calc(100vh-280px)]">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500 uppercase text-[11px]">
              <th className="py-3 px-4">Họ và tên</th>
              <th className="py-3 px-4">MSSV</th>
              <th className="py-3 px-4">Đơn vị</th>
              <th className="py-3 px-4">Số ngày</th>
              <th className="py-3 px-4">Hoạt động tham gia</th>
              <th className="py-3 px-4">Ngày</th>
              <th className="py-3 px-4 text-right">Xóa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {records.map((r) => (
              <tr key={r.id}>
                <td className="py-3 px-4 font-medium">{r.student?.fullName}</td>
                <td className="py-3 px-4 font-mono">{r.student?.studentNo}</td>
                <td className="py-3 px-4 text-slate-500">{r.student?.department || '—'}</td>
                <td className="py-3 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">{r.volunteerDays}</td>
                <td className="py-3 px-4">{r.activityName}</td>
                <td className="py-3 px-4 text-slate-500">{formatDateVN(r.activityDate)}</td>
                <td className="py-3 px-4 text-right">
                  <button onClick={() => handleDelete(r.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Xóa bản ghi">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <div className="px-4 py-2.5 border-t flex items-center justify-between text-xs bg-white dark:bg-slate-900">
          <span>Trang {page} / {totalPages}</span>
          <div className="space-x-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded border disabled:opacity-40">Trước</button>
            <button disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded border disabled:opacity-40">Sau</button>
          </div>
        </div>
      </div>
    </div>
  );
}
