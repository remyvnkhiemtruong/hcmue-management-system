import React, { useEffect, useState } from 'react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';

export default function LogsPage() {
  const [tab, setTab] = useState<'SCAN' | 'AUDIT'>('SCAN');
  const [scanLogs, setScanLogs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    api.get('/scan-logs?limit=100').then((r) => setScanLogs(r.data || []));
    api.get('/audit-logs?limit=100').then((r) => setAuditLogs(r.data || []));
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Nhật ký hệ thống</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setTab('SCAN')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${tab === 'SCAN' ? 'bg-[#1e3a5f] text-white' : 'bg-white border'}`}
          >
            Lịch sử quét ({scanLogs.length})
          </button>
          <button
            onClick={() => setTab('AUDIT')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold ${tab === 'AUDIT' ? 'bg-[#1e3a5f] text-white' : 'bg-white border'}`}
          >
            Nhật ký quản trị ({auditLogs.length})
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {tab === 'SCAN' ? (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Loại</th>
                <th className="py-2.5 px-4">Mã (đã che)</th>
                <th className="py-2.5 px-4">Sinh viên</th>
                <th className="py-2.5 px-4">Nguồn</th>
                <th className="py-2.5 px-4">Trạng thái</th>
                <th className="py-2.5 px-4">Thời gian xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scanLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-4 text-slate-500">{formatDateTimeVN(l.createdAt)}</td>
                  <td className="py-2.5 px-4 font-semibold">{l.scanType}</td>
                  <td className="py-2.5 px-4 font-mono">{l.maskedIdentifier}</td>
                  <td className="py-2.5 px-4">{l.student ? `${l.student.fullName} (${l.student.studentNo})` : '—'}</td>
                  <td className="py-2.5 px-4">{vnLabel(l.source)}</td>
                  <td className="py-2.5 px-4 font-semibold">{vnLabel(l.status)}</td>
                  <td className="py-2.5 px-4 text-slate-500">{l.responseTime ? `${l.responseTime}ms` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b text-slate-500">
                <th className="py-2.5 px-4">Thời gian</th>
                <th className="py-2.5 px-4">Admin</th>
                <th className="py-2.5 px-4">Hành động</th>
                <th className="py-2.5 px-4">Đối tượng</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 text-slate-500">{formatDateTimeVN(a.createdAt)}</td>
                  <td className="py-2.5 px-4 font-medium">{a.admin?.username || 'System'}</td>
                  <td className="py-2.5 px-4 font-semibold text-[#1e3a5f]">{a.action}</td>
                  <td className="py-2.5 px-4">{a.targetType} ({a.targetId || '—'})</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
