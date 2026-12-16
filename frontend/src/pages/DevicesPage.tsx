import { useEffect, useState } from 'react';
import { Plus, Trash2, Shield, Cpu, Copy, Power } from 'lucide-react';
import { api } from '../services/api';
import { formatDateTimeVN, vnLabel } from '../utils/format';
import { toast } from 'sonner';

export default function DevicesPage() {
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<{ code: string; expiresAt: string } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/devices');
      setDevices(res.data || []);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tải danh sách thiết bị');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const generateCode = async () => {
    if (generating) return;
    setGenerating(true);
    try {
      const res = await api.post('/devices/pairing-code', {});
      setPairingCode({ code: res.code, expiresAt: res.expiresAt });
      toast.success(`Đã tạo mã ghép nối: ${res.code}`);
    } catch (err: any) {
      toast.error(err?.message || 'Không thể tạo mã ghép nối');
    } finally {
      setGenerating(false);
    }
  };

  const copyPairingCode = async () => {
    if (!pairingCode?.code) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(pairingCode.code);
      toast.success('Đã sao chép mã ghép nối');
    } catch {
      toast.error(`Không thể tự sao chép. Mã ghép nối: ${pairingCode.code}`);
    }
  };

  const toggleRfidPerm = async (dev: any) => {
    if (busyDeviceId) return;
    setBusyDeviceId(dev.id);
    try {
      await api.patch(`/devices/${dev.id}`, { canUpdateRfid: !dev.canUpdateRfid });
      toast.success('Đã cập nhật quyền cập nhật thẻ của thiết bị');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật quyền thiết bị');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const toggleActive = async (dev: any) => {
    if (busyDeviceId) return;
    setBusyDeviceId(dev.id);
    try {
      await api.patch(`/devices/${dev.id}`, { isActive: !dev.isActive });
      toast.success(dev.isActive ? 'Đã tạm khóa thiết bị' : 'Đã kích hoạt lại thiết bị');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể cập nhật trạng thái thiết bị');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const removeDevice = async (dev: any) => {
    if (busyDeviceId) return;
    if (!window.confirm(`Xác nhận thu hồi và xóa thiết bị "${dev.name}"?`)) return;
    setBusyDeviceId(dev.id);
    try {
      await api.delete(`/devices/${dev.id}`);
      toast.success('Đã thu hồi thiết bị');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể thu hồi thiết bị');
    } finally {
      setBusyDeviceId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">Quản lý thiết bị quét</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Ghép nối máy tính, điện thoại và đầu đọc thẻ NFC/QR</p>
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={generateCode}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-medium disabled:opacity-50 transition"
        >
          <Plus className="w-3.5 h-3.5" /> {generating ? 'Đang tạo mã...' : 'Tạo mã ghép nối'}
        </button>
      </div>

      {pairingCode && (
        <div className="bg-blue-50 dark:bg-sky-950/40 border border-blue-200 dark:border-sky-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Mã ghép nối một lần (hết hạn lúc {formatDateTimeVN(pairingCode.expiresAt)}):
            </div>
            <div className="flex items-center gap-3 mt-1">
              <span className="text-3xl font-mono font-bold tracking-widest text-[#1e3a5f] dark:text-sky-300">
                {pairingCode.code}
              </span>
              <button
                type="button"
                onClick={copyPairingCode}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-sky-700 bg-white dark:bg-slate-900 text-[#1e3a5f] dark:text-sky-300 hover:bg-blue-100/60 dark:hover:bg-slate-800 text-xs font-semibold transition"
              >
                <Copy className="w-3.5 h-3.5" /> Sao chép
              </button>
            </div>
          </div>
          <Cpu className="w-10 h-10 text-[#1e3a5f]/40 dark:text-sky-400/40 shrink-0" />
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase text-[11px]">
              <th className="py-3 px-4">Tên thiết bị</th>
              <th className="py-3 px-4">Loại / Nền tảng</th>
              <th className="py-3 px-4">Hoạt động gần nhất</th>
              <th className="py-3 px-4">Tổng lượt quét</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4">Quyền cập nhật thẻ</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  Đang tải danh sách thiết bị...
                </td>
              </tr>
            ) : devices.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  Chưa có thiết bị nào được ghép nối
                </td>
              </tr>
            ) : (
              devices.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{d.name}</td>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {vnLabel(d.deviceType)} / {vnLabel(d.platform)}
                  </td>
                  <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTimeVN(d.lastSeen)}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">{d._count?.scanLogs || 0}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busyDeviceId === d.id}
                      onClick={() => toggleActive(d)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition disabled:opacity-40 ${
                        d.isActive
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-950'
                          : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-200 dark:hover:bg-rose-950'
                      }`}
                      title={d.isActive ? 'Bấm để tạm khóa thiết bị' : 'Bấm để kích hoạt thiết bị'}
                    >
                      <Power className="w-3 h-3" /> {d.isActive ? 'Đang hoạt động' : 'Đã khóa'}
                    </button>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={busyDeviceId === d.id}
                      onClick={() => toggleRfidPerm(d)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold transition disabled:opacity-40 ${
                        d.canUpdateRfid
                          ? 'bg-sky-100 dark:bg-sky-950/60 text-[#1e3a5f] dark:text-sky-300 hover:bg-sky-200 dark:hover:bg-sky-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Shield className="w-3 h-3" /> {d.canUpdateRfid ? 'Được phép' : 'Bị tắt'}
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      disabled={busyDeviceId === d.id}
                      onClick={() => removeDevice(d)}
                      className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg disabled:opacity-40"
                      title="Thu hồi và xóa thiết bị"
                    >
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
