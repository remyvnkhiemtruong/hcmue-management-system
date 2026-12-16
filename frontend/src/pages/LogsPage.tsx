import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

function formatDetailValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Có' : 'Không';
  if (typeof val === 'number' || typeof val === 'string') return String(val);
  if (Array.isArray(val)) {
    return val.map((item) => formatDetailValue(item)).filter(Boolean).join(', ');
  }
  if (typeof val === 'object') {
    const entries = Object.entries(val as Record<string, unknown>)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .slice(0, 4)
      .map(([k, v]) => `${k}=${formatDetailValue(v)}`);
    return entries.length > 0 ? `{${entries.join(', ')}}` : '';
  }
  return String(val);
}

function formatAuditDetails(newValue: unknown): string {
  if (!newValue || typeof newValue !== 'object') {
    return typeof newValue === 'string' && newValue.trim() ? newValue : '—';
  }
  const parts = Object.entries(newValue as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .slice(0, 5)
    .map(([k, v]) => {
      const formatted = formatDetailValue(v);
      return formatted ? `${k}: ${formatted}` : '';
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' • ') : '—';
}

export default function LogsPage() {
  const [tab, setTab] = useState<'SCAN' | 'AUDIT'>('SCAN');
  const [scanLogs, setScanLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const [scanRes, auditRes] = await Promise.all([
        api.get('/scan-logs?limit=200'),
        api.get('/audit-logs?limit=200'),
      ]);
      setScanLogs(scanRes.data || []);
      setAuditLogs(auditRes.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải nhật ký hệ thống');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Nhật ký hệ thống</h1>
        <button
          type="button"
          onClick={loadLogs}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      <div className="flex gap-6 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setTab('SCAN')}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            tab === 'SCAN'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Lịch sử quét ({scanLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('AUDIT')}
          className={`pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
            tab === 'AUDIT'
              ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
              : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Nhật ký quản trị ({auditLogs.length})
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {tab === 'SCAN' ? (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Loại</th>
                <th className="py-2.5 px-4">Mã quét (RFID / QR / MSSV)</th>
                <th className="py-2.5 px-4">Sinh viên</th>
                <th className="py-2.5 px-4">Nguồn</th>
                <th className="py-2.5 px-4">Trạng thái</th>
                <th className="py-2.5 px-4">Thời gian xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Đang tải lịch sử quét...
                  </td>
                </tr>
              ) : scanLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    Chưa có lịch sử quét nào
                  </td>
                </tr>
              ) : (
                scanLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(l.createdAt)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          l.scanType === 'QR'
                            ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                            : l.scanType === 'NFC'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {vnLabel(l.scanType)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-800 dark:text-slate-200 max-w-[260px] break-all select-all">
                      {l.maskedIdentifier}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">
                      {l.student ? `${l.student.fullName} (${l.student.studentNo})` : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">{vnLabel(l.source)}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          l.status === 'SUCCESS' || l.status === 'RFID_REGISTERED' || l.status === 'RFID_REPLACED'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {vnLabel(l.status)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {l.responseTime ? `${l.responseTime}ms` : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Người thực hiện</th>
                <th className="py-2.5 px-4">Hành động</th>
                <th className="py-2.5 px-4">Đối tượng</th>
                <th className="py-2.5 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    Đang tải nhật ký quản trị...
                  </td>
                </tr>
              ) : auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    Chưa có nhật ký quản trị nào
                  </td>
                </tr>
              ) : (
                auditLogs.map((a) => {
                  const details = formatAuditDetails(a.newValue);
                  return (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(a.createdAt)}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {a.admin?.fullName || 'Hệ thống'}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 whitespace-nowrap">
                        {vnLabel(a.action)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">{vnLabel(a.targetType)}</td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-[380px] truncate" title={details}>
                        {details}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
