import { volunteerLookupChanged } from '../hooks/useVolunteerLookupEnabled';
import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Save,
  Volume2,
  CalendarCheck,
  Database,
  CheckCircle2,
  Sun,
  Moon,
} from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

export default function SettingsPage() {
  const [tab, setTab] = useState<'SECURITY' | 'DISPLAY' | 'ATTENDANCE' | 'INTEGRATION'>('SECURITY');
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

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
      window.dispatchEvent(new Event(volunteerLookupChanged));
      toast.success('Đã lưu cài đặt hệ thống');
    } catch (err: any) {
      toast.error(err?.message || 'Lỗi khi lưu cài đặt');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('Mật khẩu mới phải có ít nhất 8 ký tự');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Mật khẩu xác nhận không khớp');
      return;
    }
    setChangingPassword(true);
    try {
      await api.post('/auth/change-password', { currentPassword, newPassword });
      toast.success('Đã đổi mật khẩu quản trị thành công');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đổi mật khẩu');
    } finally {
      setChangingPassword(false);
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
    { id: 'INTEGRATION', label: 'Trạng thái hệ thống', icon: Database },
  ] as const;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          Cài đặt hệ thống
        </h1>
      </div>

      <div className="flex flex-wrap gap-6 border-b border-slate-200 dark:border-slate-800">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 pb-2.5 text-xs font-semibold border-b-2 -mb-px transition ${
                tab === t.id
                  ? 'border-[#1e3a5f] dark:border-sky-400 text-[#1e3a5f] dark:text-sky-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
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
            <label htmlFor="settings-current-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mật khẩu hiện tại
            </label>
            <input
              id="settings-current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
          </div>
          <div>
            <label htmlFor="settings-new-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Mật khẩu mới (tối thiểu 8 ký tự)
            </label>
            <input
              id="settings-new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
          </div>
          <div>
            <label htmlFor="settings-confirm-password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Xác nhận mật khẩu mới
            </label>
            <input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
          </div>
          <button
            type="submit"
            disabled={changingPassword}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white text-xs font-semibold disabled:opacity-50 transition"
          >
            <KeyRound className="w-4 h-4" /> {changingPassword ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
          </button>
        </form>
      )}

      {tab === 'DISPLAY' && (
        <form onSubmit={saveSettings} className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-5 text-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">Âm thanh phản hồi khi quét</div>
              <div className="text-slate-500 dark:text-slate-400">Phát âm báo khi quét thẻ NFC hoặc mã QR</div>
            </div>
            <button
              type="button"
              onClick={() => toggleBool('SCAN_SOUND_ENABLED')}
              className={`w-11 h-6 rounded-full transition relative shrink-0 ${isTrue('SCAN_SOUND_ENABLED') ? 'bg-[#1e3a5f]' : 'bg-slate-300 dark:bg-slate-700'}`}
            >
              <span className={`block w-4 h-4 rounded-full bg-white absolute top-1 transition ${isTrue('SCAN_SOUND_ENABLED') ? 'left-6' : 'left-1'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">Giao diện mặc định</div>
              <div className="text-slate-500 dark:text-slate-400">Chọn chế độ Sáng hoặc Tối cho trình duyệt</div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  document.documentElement.classList.remove('dark');
                  localStorage.setItem('hcmue_theme', 'light');
                  window.dispatchEvent(new CustomEvent('hcmue-theme-change', { detail: false }));
                  updateKey('THEME_DEFAULT', 'light');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Sun className="w-3.5 h-3.5" /> Sáng
              </button>
              <button
                type="button"
                onClick={() => {
                  document.documentElement.classList.add('dark');
                  localStorage.setItem('hcmue_theme', 'dark');
                  window.dispatchEvent(new CustomEvent('hcmue-theme-change', { detail: true }));
                  updateKey('THEME_DEFAULT', 'dark');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Moon className="w-3.5 h-3.5" /> Tối
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
              Thời gian tự ẩn thông tin sinh viên trên màn hình quét (ms)
            </label>
            <input
              type="number"
              min="1000"
              step="500"
              value={settings.RESULT_DISPLAY_MS || '5000'}
              onChange={(e) => updateKey('RESULT_DISPLAY_MS', e.target.value)}
              className="w-48 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
            />
          </div>

          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50 transition">
            <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
          </button>
        </form>
      )}

      {tab === 'ATTENDANCE' && (
        <form onSubmit={saveSettings} className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs">
          <label className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-700 pb-4 font-semibold text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={isTrue('VOLUNTEER_LOOKUP_ENABLED')}
              onChange={(event) => updateKey('VOLUNTEER_LOOKUP_ENABLED', String(event.target.checked))}
            />
            Cho phép tra cứu ngày tình nguyện sau khi đăng nhập
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">Chế độ điểm danh mặc định</label>
              <select
                value={settings.DEFAULT_ATTENDANCE_MODE || 'CHECK_IN_OUT'}
                onChange={(e) => updateKey('DEFAULT_ATTENDANCE_MODE', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              >
                <option value="CHECK_IN_OUT">Đầu ca & Cuối ca (2 lượt)</option>
                <option value="SINGLE_ROUND">Điểm danh 1 lượt</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">Thời gian chống quét trùng (ms)</label>
              <input
                type="number"
                min="500"
                step="500"
                value={settings.SCAN_DEBOUNCE_MS || '3000'}
                onChange={(e) => updateKey('SCAN_DEBOUNCE_MS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">Ngưỡng mục tiêu ngày tình nguyện</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={settings.VOLUNTEER_TARGET_DAYS || '0'}
                onChange={(e) => updateKey('VOLUNTEER_TARGET_DAYS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">Thời gian lưu giữ nhật ký (ngày)</label>
              <input
                type="number"
                min="7"
                value={settings.LOG_RETENTION_DAYS || '90'}
                onChange={(e) => updateKey('LOG_RETENTION_DAYS', e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 outline-none focus:border-[#1e3a5f] dark:focus:border-sky-400"
              />
            </div>
          </div>

          <button type="submit" disabled={saving} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold disabled:opacity-50 transition">
            <Save className="w-4 h-4" /> {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
          </button>
        </form>
      )}

      {tab === 'INTEGRATION' && (
        <div className="max-w-2xl bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-xs">
          {health ? (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <div className="font-bold">Hệ thống đang hoạt động bình thường</div>
                <div className="mt-0.5 text-emerald-700 dark:text-emerald-300">
                  Kết nối cơ sở dữ liệu ổn định • Múi giờ: <strong>{health.timezone}</strong>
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
