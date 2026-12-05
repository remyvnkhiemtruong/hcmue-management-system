import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Save,
  Sliders,
  Volume2,
  CalendarCheck,
  Database,
  CheckCircle2,
  Sun,
  Moon,
  Download,
  Monitor,
  Smartphone,
} from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

export default function SettingsPage() {
  const [tab, setTab] = useState<'SECURITY' | 'DISPLAY' | 'ATTENDANCE' | 'DOWNLOADS' | 'INTEGRATION'>('SECURITY');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Health check
  const [health, setHealth] = useState<any>(null);

  useEffect(() => {
    api.get('/settings').then((r) => setSettings(r.data || {})).catch(() => {});
    api.get('/health').then((r) => setHealth(r)).catch(() => {});
  }, []);

  const updateKey = (k: string, v: string) => setSettings((prev) => ({ ...prev, [k]: v }));

  const saveSettings = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    try {
      await api.put('/settings', settings);
      toast.success('Đã lưu cài đặt hệ thống');
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi lưu cài đặt');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success('Đã đổi mật khẩu quản trị thành công');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đổi mật khẩu');
    }
  };

  const toggleBool = (key: string) => {
    const cur = (settings[key] || 'true').toLowerCase() === 'true';
    updateKey(key, cur ? 'false' : 'true');
  };

  const isTrue = (key: string, def = true) =>
    settings[key] !== undefined ? settings[key].toLowerCase() === 'true' : def;

  const tabs = [
    { id: 'SECURITY', label: 'Bảo mật & Mật khẩu', icon: KeyRound },
    { id: 'DISPLAY', label: 'Giao diện & Âm thanh', icon: Volume2 },
    { id: 'ATTENDANCE', label: 'Điểm danh & Tình nguyện', icon: CalendarCheck },
    { id: 'DOWNLOADS', label: 'Tải công cụ (EXE / APK)', icon: Download },
    { id: 'INTEGRATION', label: 'Trạng thái hệ thống', icon: Database },
  ] as const;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Sliders className="w-5 h-5 text-[#1e3a5f]" /> Cài đặt hệ thống
        </h1>
        <p className="text-xs text-slate-500">Quản lý bảo mật, giao diện, quy tắc điểm danh, ngày tình nguyện và tích hợp dữ liệu</p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-[#1e3a5f] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'SECURITY' && (
        <form onSubmit={handleChangePassword} className="max-w-lg bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Đổi mật khẩu tài khoản quản trị</h2>
          <div>
            <label className="block text-xs font-semibold mb-1">Mật khẩu hiện tại</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Mật khẩu mới (tối thiểu 8 ký tự)</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none focus:border-[#1e3a5f]"
            />
          </div>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] text-white text-xs font-semibold">
            <KeyRound className="w-4 h-4" /> Cập nhật mật khẩu
          </button>
        </form>
      )}

      {tab === 'DISPLAY' && (
        <form onSubmit={saveSettings} className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">Âm thanh phản hồi khi quét</div>
              <div className="text-slate-500">Phát tiếng beep khi quét NFC / QR thành công hoặc trùng lặp</div>
            </div>
            <button
              type="button"
              onClick={() => toggleBool('SCAN_SOUND_ENABLED')}
              className={`w-11 h-6 rounded-full transition relative ${isTrue('SCAN_SOUND_ENABLED') ? 'bg-[#1e3a5f]' : 'bg-slate-300'}`}
            >
              <span className={`block w-4 h-4 rounded-full bg-white absolute top-1 transition ${isTrue('SCAN_SOUND_ENABLED') ? 'left-6' : 'left-1'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">Giao diện mặc định</div>
              <div className="text-slate-500">Chọn chế độ Sáng hoặc Tối cho trình duyệt</div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  document.documentElement.classList.remove('dark');
                  localStorage.setItem('hcmue_theme', 'light');
                  updateKey('THEME_DEFAULT', 'light');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border font-semibold hover:bg-slate-50"
              >
                <Sun className="w-3.5 h-3.5" /> Sáng
              </button>
              <button
                type="button"
                onClick={() => {
                  document.documentElement.classList.add('dark');
                  localStorage.setItem('hcmue_theme', 'dark');
                  updateKey('THEME_DEFAULT', 'dark');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border font-semibold hover:bg-slate-50"
              >
                <Moon className="w-3.5 h-3.5" /> Tối
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="block font-bold mb-1">Thời gian tự ẩn thông tin sinh viên trên màn hình quét (ms)</label>
            <input
              type="number"
              min="1000"
              step="500"
              value={settings.RESULT_DISPLAY_MS || '5000'}
              onChange={(e) => updateKey('RESULT_DISPLAY_MS', e.target.value)}
              className="w-48 px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] text-white font-semibold">
            <Save className="w-4 h-4" /> Lưu cài đặt
          </button>
        </form>
      )}

      {tab === 'ATTENDANCE' && (
        <form onSubmit={saveSettings} className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold mb-1">Chế độ điểm danh mặc định</label>
              <select
                value={settings.DEFAULT_ATTENDANCE_MODE || 'CHECK_IN_OUT'}
                onChange={(e) => updateKey('DEFAULT_ATTENDANCE_MODE', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800"
              >
                <option value="CHECK_IN_OUT">Đầu ca & Cuối ca (2 lượt)</option>
                <option value="SINGLE_ROUND">Điểm danh 1 lượt</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">Thời gian chống quét trùng (ms)</label>
              <input
                type="number"
                min="500"
                step="500"
                value={settings.SCAN_DEBOUNCE_MS || '3000'}
                onChange={(e) => updateKey('SCAN_DEBOUNCE_MS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Ngưỡng mục tiêu ngày tình nguyện</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={settings.VOLUNTEER_TARGET_DAYS || '0'}
                onChange={(e) => updateKey('VOLUNTEER_TARGET_DAYS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Thời gian lưu giữ nhật ký (ngày)</label>
              <input
                type="number"
                min="7"
                value={settings.LOG_RETENTION_DAYS || '90'}
                onChange={(e) => updateKey('LOG_RETENTION_DAYS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border bg-slate-50 dark:bg-slate-800"
              />
            </div>
          </div>

          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] text-white font-semibold">
            <Save className="w-4 h-4" /> Lưu cài đặt
          </button>
        </form>
      )}

      {tab === 'DOWNLOADS' && (
        <div className="max-w-3xl space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Windows NFC EXE */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-[#1e3a5f]/10 text-[#1e3a5f] dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Monitor className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Công cụ quét NFC Windows</h3>
                    <div className="text-[11px] font-mono text-slate-500">HCMUE-NFC-Portable.exe</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Chạy trực tiếp trên máy tính Windows, không cần cài đặt. Hỗ trợ đầu đọc <strong>ACR1252U (PC/SC)</strong>, chọn buổi &amp; lượt điểm danh <strong>Vào / Ra</strong>, và tự động làm cầu nối quét ACR1252 trực tiếp trên trình duyệt Web PC (<code className="font-mono">ws://127.0.0.1:8765</code>).
                </p>
              </div>
              <a
                href="/downloads/HCMUE-NFC-Portable.exe"
                download="HCMUE-NFC-Portable.exe"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold transition"
              >
                <Download className="w-4 h-4" /> Tải file .EXE (Windows)
              </a>
            </div>

            {/* Android APK */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ứng dụng điểm danh Android</h3>
                    <div className="text-[11px] font-mono text-slate-500">HCMUE-DiemDanh-Android.apk</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Ứng dụng Android gốc dành cho điện thoại có NFC. Hỗ trợ chạm thẻ sinh viên trực tiếp vào mặt sau điện thoại hoặc nhập MSSV để điểm danh nhanh theo từng lượt <strong>Vào / Ra</strong>.
                </p>
              </div>
              <a
                href="/downloads/HCMUE-DiemDanh-Android.apk"
                download="HCMUE-DiemDanh-Android.apk"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
              >
                <Download className="w-4 h-4" /> Tải file .APK (Android)
              </a>
            </div>

            {/* Windows Health Checkup Desktop EXE */}
            <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-teal-200 dark:border-teal-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-400 flex items-center justify-center shrink-0">
                    <Monitor className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Client Khám sức khỏe Desktop (Windows)</h3>
                    <div className="text-[11px] font-mono text-slate-500">HCMUE-KhamSucKhoe-Desktop.exe</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Ấn <strong>Kích hoạt (F9)</strong> để tự mở buổi điểm danh khám sức khỏe trong ngày, đọc đồng thời <strong>NFC ACR1252 &amp; QR KAW</strong>, tự động điền <strong>STT-Họ và tên + Enter</strong> qua bàn phím ảo Unicode (không hiện mã thô), giữ nguyên tự động thêm/thay thế RFID.
                </p>
              </div>
              <a
                href="/downloads/HCMUE-KhamSucKhoe-Desktop.exe"
                download="HCMUE-KhamSucKhoe-Desktop.exe"
                className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition"
              >
                <Download className="w-4 h-4" /> Tải Client KSK (.EXE)
              </a>
            </div>

            {/* Windows Fullscreen Health Data Entry Client EXE */}
            <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-sky-200 dark:border-sky-900 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Monitor className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Client Nhập liệu Khám sức khỏe Toàn màn hình (Windows)</h3>
                    <div className="text-[11px] font-mono text-slate-500">HCMUE-NhapLieu-KSK.exe</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Giao diện toàn màn hình dành riêng cho sinh viên tình nguyện được phân công nhập hồ sơ khám sức khỏe. Chọn <strong>Hoạt động tình nguyện</strong>, lọc bệnh <strong>ICD-10 theo từng chuyên khoa</strong>, tự tính BMI, ghi log chi tiết (Mới / Bổ sung / Chỉnh sửa) theo từng sinh viên nhập liệu.
                </p>
              </div>
              <a
                href="/downloads/HCMUE-NhapLieu-KSK.exe"
                download="HCMUE-NhapLieu-KSK.exe"
                className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition"
              >
                <Download className="w-4 h-4" /> Tải Client Nhập liệu (.EXE)
              </a>
            </div>

            {/* iOS IPA */}
            <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Ứng dụng điểm danh NFC cho iPhone (iOS)</h3>
                    <div className="text-[11px] font-mono text-slate-500">HCMUE-DiemDanh-iOS.ipa (CoreNFC)</div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Hỗ trợ đọc UID thẻ sinh viên bằng CoreNFC trên iPhone (cài qua AltStore / Sideloadly / Xcode) và trả kết quả trực tiếp về trình duyệt Safari qua liên kết <code className="font-mono">hcmue-nfc://</code>.
                </p>
              </div>
              <a
                href="/downloads/HCMUE-DiemDanh-iOS.ipa"
                download="HCMUE-DiemDanh-iOS.ipa"
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#1e3a5f] text-[#1e3a5f] dark:text-sky-400 hover:bg-blue-50 dark:hover:bg-slate-800 text-xs font-semibold shrink-0 transition"
              >
                <Download className="w-4 h-4" /> Tải file .IPA (iOS)
              </a>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
            Lưu ý: Cán bộ / sinh viên được cấp quyền điểm danh có thể đăng nhập trực tiếp trong ứng dụng bằng tài khoản hệ thống hoặc ghép nối bằng mã 6 ký tự tại mục <strong>Quản lý thiết bị</strong>.
          </div>
        </div>
      )}

      {tab === 'INTEGRATION' && (
        <div className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs">
          {health ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <div>
                <div className="font-bold">Hệ thống đang hoạt động bình thường</div>
                <div className="mt-0.5 text-emerald-700">
                  Cơ sở dữ liệu nội bộ PostgreSQL • Múi giờ: <strong>{health.timezone}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-slate-400">Đang kiểm tra trạng thái máy chủ...</div>
          )}
        </div>
      )}
    </div>
  );
}
