import React, { useState } from 'react';
import { KeyRound, ShieldAlert, LogOut, Eye, EyeOff } from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

interface FirstLoginPasswordModalProps {
  open: boolean;
  endpoint: '/auth/change-password' | '/auth/student/change-password';
  accountLabel?: string;
  onSuccess: () => void;
  onLogout: () => void;
}

export default function FirstLoginPasswordModal({
  open,
  endpoint,
  accountLabel,
  onSuccess,
  onLogout,
}: FirstLoginPasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const isStudentEndpoint = endpoint === '/auth/student/change-password';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword.trim()) {
      toast.error(isStudentEndpoint ? 'Vui lòng nhập mật khẩu hiện tại (mặc định là MSSV)' : 'Vui lòng nhập mật khẩu hiện tại');
      return;
    }
    if (newPassword.trim().length < 8) {
      toast.error('Mật khẩu mới phải có ít nhất 8 ký tự');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Mật khẩu xác nhận không khớp');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(endpoint, {
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });
      toast.success('Kích hoạt tài khoản và đổi mật khẩu thành công!');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onSuccess();
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đổi mật khẩu');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="bg-[#1e3a5f] text-white px-5 py-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-base leading-tight">Kích hoạt tài khoản lần đầu</h2>
            <p className="text-xs text-sky-100/90 mt-0.5">
              {accountLabel ? `Tài khoản: ${accountLabel}` : 'Bắt buộc đổi mật khẩu mặc định để tiếp tục'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            Đây là lần đăng nhập đầu tiên của bạn. Vui lòng đổi mật khẩu mặc định{isStudentEndpoint ? ' (MSSV)' : ''} sang mật khẩu mới tối thiểu <strong>8 ký tự</strong> để kích hoạt và sử dụng hệ thống.
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isStudentEndpoint ? 'Mật khẩu hiện tại (mặc định là MSSV)' : 'Mật khẩu hiện tại'}
            </label>
            <input
              type={showPw ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Nhập mật khẩu hiện tại..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              autoFocus
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {isStudentEndpoint ? 'Mật khẩu mới (tối thiểu 8 ký tự, khác MSSV)' : 'Mật khẩu mới (tối thiểu 8 ký tự)'}
            </label>
            <div className="relative">
              <input
                type={showPw ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nhập mật khẩu mới..."
                className="w-full px-3 py-2 pr-10 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
                required
                minLength={8}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                tabIndex={-1}
              >
                {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Xác nhận mật khẩu mới
            </label>
            <input
              type={showPw ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Nhập lại mật khẩu mới..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
              required
              minLength={8}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              Đăng xuất
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#1e3a5f] hover:bg-[#162d4b] text-white disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {submitting ? 'Đang kích hoạt...' : 'Kích hoạt & Đổi mật khẩu'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
