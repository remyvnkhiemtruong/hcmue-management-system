import React, { useEffect, useState, useRef } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Download, Search, Upload, Plus, Trash2 } from 'lucide-react';
import type { AdminOutletContext } from '../layouts/AdminLayout';
import { api } from '../services/api';
import { formatDateVN } from '../utils/format';
import { toast } from 'sonner';

export default function VolunteerPage() {
  const outlet = useOutletContext<AdminOutletContext | null>();
  const isSuperAdmin = Boolean(outlet?.isSuperAdmin);
  const isDelegatedStudent = Boolean(outlet?.isDelegatedStudent);
  const canMutate = !isDelegatedStudent;
  const [records, setRecords] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [showAdd, setShowAdd] = useState(false);
  const [mssv, setMssv] = useState('');
  const [activityName, setActivityName] = useState('');
  const [activityDate, setActivityDate] = useState('');
  const [volunteerDays, setVolunteerDays] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (targetPage = page, targetSearch = appliedSearch) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        ...(targetSearch.trim() ? { search: targetSearch.trim() } : {}),
      });
      const [recRes, statRes] = await Promise.all([
        api.get(`/volunteer/records?${qs}`),
        api.get('/volunteer/statistics').catch(() => null),
      ]);
      setRecords(recRes.data || []);
      setTotalPages(Math.max(1, recRes.pagination?.totalPages || 1));
      if (statRes) setStats(statRes);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải danh sách kết quả tình nguyện');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(page, appliedSearch);
  }, [page, appliedSearch]);

  const handleSearchSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = search.trim();
    if (page === 1 && appliedSearch === trimmed) {
      load(1, trimmed);
    } else {
      setPage(1);
      setAppliedSearch(trimmed);
    }
  };

  const downloadBlob = async (path: string, fileName: string, key: string) => {
    if (downloading) return;
    setDownloading(key);
    try {
      const blob = await api.get<Blob>(path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải tệp Excel');
    } finally {
      setDownloading(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await api.post('/volunteer/records', {
        studentNo: mssv.trim(),
        activityName: activityName.trim(),
        activityDate: activityDate || null,
        volunteerDays: Number(volunteerDays),
      });
      toast.success('Đã thêm kết quả tình nguyện');
      setShowAdd(false);
      setMssv('');
      setActivityName('');
      await load(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi thêm kết quả');
    } finally {
      setSubmitting(false);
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
      await load(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi nhập tệp Excel');
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    if (!window.confirm('Xác nhận xóa bản ghi kết quả tình nguyện này?')) return;
    setDeletingId(id);
    try {
      await api.delete(`/volunteer/records/${id}`);
      toast.success('Đã xóa bản ghi');
      await load(page, appliedSearch);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xóa bản ghi');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Kết quả &amp; Ngày tình nguyện</h1>
          {stats && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tổng cộng: <strong className="tabular-nums">{stats?.totalVolunteerDays?.toLocaleString('vi-VN') || 0}</strong> ngày ({stats?.totalRecords?.toLocaleString('vi-VN') || 0} bản ghi)
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && (
            <>
              <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportFile} />
              <button
                type="button"
                disabled={downloading === 'template'}
                onClick={() => downloadBlob('/import/template?type=VOLUNTEER', 'mau-ngay-tinh-nguyen.xlsx', 'template')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> {downloading === 'template' ? 'Đang tải...' : 'Tải tệp mẫu'}
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" /> {importing ? 'Đang nhập...' : 'Nhập Excel'}
              </button>
            </>
          )}
          {canMutate && (
            <>
              <button
                type="button"
                disabled={downloading === 'export'}
                onClick={() => downloadBlob('/volunteer/export', 'ket-qua-ngay-tinh-nguyen.xlsx', 'export')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> {downloading === 'export' ? 'Đang xuất...' : 'Xuất Excel'}
              </button>
              <button
                type="button"
                onClick={() => setShowAdd((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm thủ công
              </button>
            </>
          )}
        </div>
      </div>

      {canMutate && showAdd && (
        <form onSubmit={handleAdd} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs">
          <input required value={mssv} onChange={(e) => setMssv(e.target.value)} placeholder="MSSV" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          <input required value={activityName} onChange={(e) => setActivityName(e.target.value)} placeholder="Tên hoạt động tham gia" className="md:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          <input type="number" step="0.5" min="0.5" required value={volunteerDays} onChange={(e) => setVolunteerDays(e.target.value)} placeholder="Số ngày" className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
          <div className="flex gap-2">
            <input type="date" value={activityDate} onChange={(e) => setActivityDate(e.target.value)} className="flex-1 min-w-0 px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100" />
            <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-medium disabled:opacity-50 shrink-0">
              {submitting ? 'Đang lưu...' : 'Lưu'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <form onSubmit={handleSearchSubmit} className="p-3.5 border-b border-slate-200 dark:border-slate-800 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm MSSV, Họ tên, Tên hoạt động..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
          </div>
          <button type="submit" disabled={loading} className="px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium disabled:opacity-50">
            Tìm
          </button>
        </form>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <th className="py-3 px-4">Họ và tên</th>
                <th className="py-3 px-4">MSSV</th>
                <th className="py-3 px-4">Đơn vị</th>
                <th className="py-3 px-4">Số ngày</th>
                <th className="py-3 px-4">Hoạt động tham gia</th>
                <th className="py-3 px-4">Ngày</th>
                {canMutate && <th className="py-3 px-4 text-right">Xóa</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={canMutate ? 7 : 6} className="py-12 text-center text-slate-400">
                    Đang tải dữ liệu ngày tình nguyện...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={canMutate ? 7 : 6} className="py-12 text-center text-slate-400">
                    Chưa có bản ghi ngày tình nguyện phù hợp
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{r.student?.fullName || '—'}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">{r.student?.studentNo || '—'}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{r.student?.department || '—'}</td>
                    <td className="py-3 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 tabular-nums">{r.volunteerDays}</td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{r.activityName}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateVN(r.activityDate)}</td>
                    {canMutate && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={deletingId === r.id}
                          onClick={() => handleDelete(r.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40"
                          title="Xóa bản ghi"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300">
          <span>Trang {page} / {totalPages}</span>
          <div className="space-x-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Trước
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              Sau
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
