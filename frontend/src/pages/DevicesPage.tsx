import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Shield, Cpu } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function DevicesPage() {
  const [devices, setDevices] = useState<any[]>([]);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);

  const load = async () => {
    const res = await api.get('/devices');
    setDevices(res.data || []);
  };

  useEffect(() => {
    load();
  }, []);

  const generateCode = async () => {
    const res = await api.post('/devices/pairing-code', {});
    setPairingCode({ code: res.code, expiresAt: res.expiresAt });
    toast.success(`Đã tạo mã ghép nối: ${res.code}`);
  };

  const toggleRfidPerm = async (dev: any) => {
    await api.patch(`/devices/${dev.id}`, { canUpdateRfid: !dev.canUpdateRfid });
    toast.success('Đã cập nhật quyền thiết bị');
    load();
  };

  const removeDevice = async (id: string) => {
    if (!window.confirm('Xác nhận thu hồi và xóa thiết bị này?')) return;
    await api.delete(`/devices/${id}`);
    toast.success('Đã thu hồi thiết bị');
    load();
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Quản lý thiết bị quét</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Ghép nối máy tính, điện thoại và đầu đọc thẻ NFC/QR</p>
        </div>
        <button
          onClick={generateCode}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Tạo mã ghép nối
        </button>
      </div>

      {pairingCode && (
        <div className="bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-800 rounded-2xl p-5 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-600 dark:text-slate-300">Mã ghép nối một lần (hết hạn lúc {formatDateTimeVN(pairingCode.expiresAt)}):</div>
            <div className="text-3xl font-mono font-bold tracking-widest text-[#1e3a5f] dark:text-sky-300 mt-1">
              {pairingCode.code}
            </div>
          </div>
          <Cpu className="w-10 h-10 text-[#1e3a5f]/40" />
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[11px]">
              <th className="py-3 px-4">Tên thiết bị</th>
              <th className="py-3 px-4">Loại / Nền tảng</th>
              <th className="py-3 px-4">Hoạt động gần nhất</th>
              <th className="py-3 px-4">Tổng lượt quét</th>
              <th className="py-3 px-4">Quyền cập nhật RFID</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {devices.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-400">
                  Chưa có thiết bị nào được ghép nối
                </td>
              </tr>
            ) : (
              devices.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-4 font-semibold">{d.name}</td>
                  <td className="py-3 px-4">{vnLabel(d.deviceType)} / {vnLabel(d.platform)}</td>
                  <td className="py-3 px-4 text-slate-500">{formatDateTimeVN(d.lastSeen)}</td>
                  <td className="py-3 px-4 font-semibold">{d._count?.scanLogs || 0}</td>
                  <td className="py-3 px-4">
                    <button
                      onClick={() => toggleRfidPerm(d)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                        d.canUpdateRfid ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      <Shield className="w-3 h-3" /> {d.canUpdateRfid ? 'Được phép' : 'Bị tắt'}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button onClick={() => removeDevice(d.id)} className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg">
                      <Trash2 className="w-4 h-4" />
                    </button>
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
