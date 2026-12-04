import React from 'react';
import { Link, useLocation } from 'react-router-dom';

interface Props {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export default function PublicLayout({ title, subtitle, children }: Props) {
  const { pathname } = useLocation();

  if (pathname.startsWith('/admin')) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {children}
      </div>
    );
  }

  const nav = [
    { label: 'Hoạt động tình nguyện', path: '/portal' },
    { label: 'Tra cứu ngày TN', path: '/volunteer-lookup' },
    { label: 'Sinh viên', path: '/student' },
    { label: 'Đăng nhập', path: '/login' },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-30 print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link to="/portal" className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded bg-[#1e3a5f] text-white flex items-center justify-center font-bold text-xs">
              HM
            </div>
            <span className="font-semibold text-sm tracking-tight">HCMUE MS</span>
          </Link>
          <nav className="flex items-center gap-4 text-xs font-medium">
            {nav.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={
                  pathname === item.path
                    ? 'text-[#1e3a5f] dark:text-sky-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1e3a5f]'
                }
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}
