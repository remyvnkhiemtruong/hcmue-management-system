import React, { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function RfidHistoryPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [updateType, setUpdateType] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = async (targetPage = page, targetSearch = appliedSearch) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(targetPage),
        limit: '25',
        ...(targetSearch.trim() ? { search: targetSearch.trim() } : {}),
        ...(updateType ? { updateType } : {}),
        ...(status ? { status } : {}),
      });
      const res = await api.get(`/rfid/history?${qs}`);
      setLogs(res.data || []);
      setTotal(res.pagination?.total || 0);
      setTotalPages(Math.max(1, res.pagination?.totalPages || 1));
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải lịch sử cập nhật thẻ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(page, appliedSearch);
  }, [page, updateType, status, appliedSearch]);

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = search.trim();
    if (page === 1 && appliedSearch === trimmed) {
      load(1, trimmed);
    } else {
      setPage(1);
      setAppliedSearch(trimmed);
    }
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await api.get<Blob>('/rfid/history/export');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lich-su-cap-nhat-the.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể xuất tệp Excel');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Lịch sử cập nhật thẻ</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Theo dõi toàn bộ quá trình đăng ký mới, tự động thay thế và xung đột thẻ ({total.toLocaleString('vi-VN')} bản ghi)
          </p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
        >
          <Download className="w-4 h-4" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
        </button>
      </div>

      <form
        onSubmit={handleFilterSubmit}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-3"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm MSSV, Họ tên, mã thẻ cũ/mới..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
          />
        </div>
        <select
          value={updateType}
          onChange={(e) => {
            setUpdateType(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
        >
          <option value="">Tất cả loại cập nhật</option>
          <option value="AUTO_REGISTER">Tự động bổ sung</option>
          <option value="AUTO_REPLACE">Tự động thay thế</option>
          <option value="ADMIN_UPDATE">Quản trị cập nhật</option>
          <option value="ADMIN_REPLACE">Quản trị thay thế</option>
          <option value="ADMIN_REMOVE">Quản trị gỡ thẻ</option>
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
        >
          <option value="">Tất cả trạng thái</option>
          <option value="SUCCESS">Thành công</option>
          <option value="CONFLICT">Xung đột</option>
        </select>
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50"
        >
          Lọc
        </button>
      </form>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
                <th className="py-3 px-4">Thời gian</th>
                <th className="py-3 px-4">MSSV</th>
                <th className="py-3 px-4">Họ tên</th>
                <th className="py-3 px-4">Mã thẻ cũ</th>
                <th className="py-3 px-4">Mã thẻ mới</th>
                <th className="py-3 px-4">Loại</th>
                <th className="py-3 px-4">Nguồn</th>
                <th className="py-3 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Đang tải lịch sử cập nhật thẻ...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Chưa có bản ghi lịch sử cập nhật thẻ
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(l.createdAt)}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{l.studentNo}</td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{l.student?.fullName || '—'}</td>
                    <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">{l.oldRfid || '—'}</td>
                    <td className="py-3 px-4 font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">{l.newRfid || '—'}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-sky-950/60 text-[#1e3a5f] dark:text-sky-300 font-semibold text-[11px]">
                        {vnLabel(l.updateType)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">{vnLabel(l.source)}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          l.status === 'CONFLICT'
                            ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {vnLabel(l.status)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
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
