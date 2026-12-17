import React, { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Lock, User, Eye, EyeOff, Info } from 'lucide-react';
import { api } from '../services/api';
import { toast } from 'sonner';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await api.post<{ redirectTo?: string; accountType?: string }>('/auth/login', {
        username: username.trim(),
        password,
      });
      toast.success('Đăng nhập thành công');
      const returnTo = (location.state as { returnTo?: string } | null)?.returnTo;
      const internal =
        typeof returnTo === 'string' &&
        /^\/(?:admin(?:\/[^?#]*)?|scan|mobile-scan|student|portal|(?:shift-)?register\/[\w-]+|volunteer-lookup|rooms)(?:\?[^#]*)?$/.test(
          returnTo
        );
      navigate(internal ? returnTo : res.redirectTo || '/admin', { replace: true });
    } catch (err: any) {
      toast.error(err?.message || 'Tên đăng nhập hoặc mật khẩu không đúng');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 p-8">
        <div className="flex flex-col items-center text-center mb-7">
          <img src="/logo_hcmue.png" alt="Trường ĐH Sư phạm TP.HCM" className="w-12 h-12 object-contain mb-3" />
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            Hệ thống Quản lý Hoạt động Sinh viên
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Trường Đại học Sư phạm TP.HCM
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Tên đăng nhập
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="Nhập MSSV hoặc tên đăng nhập..."
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:border-[#1e3a5f] dark:focus:border-sky-400 outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Mật khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Nhập mật khẩu..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:border-[#1e3a5f] dark:focus:border-sky-400 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                tabIndex={-1}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-[#1e3a5f] hover:bg-[#162d4a] text-white font-semibold text-sm transition disabled:opacity-50"
          >
            {loading ? 'Đang đăng nhập...' : 'Đăng nhập'}
          </button>
        </form>

        <div className="mt-5 rounded-lg border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 px-3.5 py-3 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-center gap-1.5 font-semibold text-[#1e3a5f] dark:text-sky-300 mb-1.5">
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>Đối với sinh viên đăng nhập lần đầu</span>
          </div>
          <div className="space-y-0.5 pl-5 text-slate-600 dark:text-slate-300">
            <p>
              <span className="font-medium text-slate-800 dark:text-slate-100">Tên đăng nhập:</span> Mã số sinh viên
            </p>
            <p>
              <span className="font-medium text-slate-800 dark:text-slate-100">Mật khẩu:</span> Mã số sinh viên
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
