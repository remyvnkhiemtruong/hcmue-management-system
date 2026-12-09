import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';

export default function LogsPage() {
  const [tab, setTab] = useState<'SCAN' | 'AUDIT'>('SCAN');
  const [scanLogs, setScanLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    api.get('/scan-logs?limit=200').then((r) => setScanLogs(r.data || []));
    api.get('/audit-logs?limit=200').then((r) => setAuditLogs(r.data || []));
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Nhật ký hệ thống</h1>
      </div>

      <div className="flex gap-6 border-b border-slate-200 dark:border-slate-800">
        <button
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
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500">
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
              {scanLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatDateTimeVN(l.createdAt)}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      l.scanType === 'QR'
                        ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300'
                        : l.scanType === 'NFC'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}>
                      {vnLabel(l.scanType)}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] max-w-[260px] break-all select-all">{l.maskedIdentifier}</td>
                  <td className="py-2.5 px-4">{l.student ? `${l.student.fullName} (${l.student.studentNo})` : '—'}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap">{vnLabel(l.source)}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      l.status === 'SUCCESS' || l.status === 'RFID_REGISTERED' || l.status === 'RFID_REPLACED'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                    }`}>
                      {vnLabel(l.status)}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{l.responseTime ? `${l.responseTime}ms` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Người thực hiện</th>
                <th className="py-2.5 px-4">Hành động</th>
                <th className="py-2.5 px-4">Đối tượng</th>
                <th className="py-2.5 px-4">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((a) => {
                const actionMap: Record<string, string> = {
                  ADMIN_LOGOUT: 'Đăng xuất',
                  SHIFT_UPDATE: 'Sửa giờ / chỉ tiêu ca tình nguyện',
                  SHIFT_DELETE: 'Xóa ca tình nguyện',
                  HEALTH_CHECKUP_CREATED: 'Nhập mới hồ sơ khám sức khỏe',
                  HEALTH_CHECKUP_SUPPLEMENTED: 'Bổ sung hồ sơ khám sức khỏe',
                  HEALTH_CHECKUP_UPDATED: 'Cập nhật hồ sơ khám sức khỏe',
                };
                const details = a.newValue && typeof a.newValue === 'object'
                  ? Object.entries(a.newValue)
                      .filter(([, v]) => v !== null && v !== undefined && v !== '')
                      .slice(0, 4)
                      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
                      .join(' • ')
                  : '—';
                return (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{formatDateTimeVN(a.createdAt)}</td>
                  <td className="py-2.5 px-4 font-medium whitespace-nowrap">{a.admin?.fullName || 'Hệ thống'}</td>
                  <td className="py-2.5 px-4 font-semibold text-[#1e3a5f] dark:text-sky-400 whitespace-nowrap">{actionMap[a.action] || vnLabel(a.action)}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap">{vnLabel(a.targetType)}</td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-[360px] truncate" title={details}>{details}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
