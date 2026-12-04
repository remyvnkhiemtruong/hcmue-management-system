import React, { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';

export default function RfidHistoryPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [updateType, setUpdateType] = useState('');

  const load = async () => {
    const qs = new URLSearchParams({
      limit: '50',
      ...(search ? { search } : {}),
      ...(updateType ? { updateType } : {}),
    });
    const res = await api.get(`/rfid/history?${qs}`);
    setLogs(res.data || []);
  };

  useEffect(() => {
    load();
  }, [updateType]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Lịch sử cập nhật RFID</h1>
          <p className="text-xs text-slate-500">Theo dõi toàn bộ quá trình đăng ký mới, tự động thay thế và xung đột RFID</p>
        </div>
        <button
          onClick={() => window.open('/api/rfid/history/export', '_blank')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
        >
          <Download className="w-4 h-4" /> Xuất Excel
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Tìm MSSV, Họ tên, RFID cũ/mới..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none"
          />
        </div>
        <select
          value={updateType}
          onChange={(e) => setUpdateType(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
        >
          <option value="">Tất cả loại cập nhật</option>
          <option value="AUTO_REGISTER">Tự động bổ sung</option>
          <option value="AUTO_REPLACE">Tự động thay thế</option>
          <option value="ADMIN_UPDATE">Quản trị cập nhật</option>
          <option value="ADMIN_REPLACE">Quản trị thay thế</option>
          <option value="ADMIN_REMOVE">Quản trị gỡ thẻ</option>
        </select>
        <button onClick={load} className="px-4 py-2 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold">
          Lọc
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500 uppercase text-[11px]">
              <th className="py-3 px-4">Thời gian</th>
              <th className="py-3 px-4">MSSV</th>
              <th className="py-3 px-4">Họ tên</th>
              <th className="py-3 px-4">RFID cũ</th>
              <th className="py-3 px-4">RFID mới</th>
              <th className="py-3 px-4">Loại</th>
              <th className="py-3 px-4">Nguồn</th>
              <th className="py-3 px-4">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  Chưa có bản ghi lịch sử RFID
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-3 px-4 text-slate-500">{formatDateTimeVN(l.createdAt)}</td>
                  <td className="py-3 px-4 font-mono font-semibold">{l.studentNo}</td>
                  <td className="py-3 px-4 font-medium">{l.student?.fullName}</td>
                  <td className="py-3 px-4 font-mono text-slate-500">{l.oldRfid || '—'}</td>
                  <td className="py-3 px-4 font-mono font-bold text-emerald-700">{l.newRfid || '—'}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-[#1e3a5f] font-semibold text-[11px]">
                      {vnLabel(l.updateType)}
                    </span>
                  </td>
                  <td className="py-3 px-4">{vnLabel(l.source)}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        l.status === 'CONFLICT' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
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
    </div>
  );
}
