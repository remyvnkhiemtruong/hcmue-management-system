import React from 'react';
import { useVolunteerLookupEnabled } from '../hooks/useVolunteerLookupEnabled';
import { Link, useLocation } from 'react-router-dom';

interface Props {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export default function PublicLayout({ title, subtitle, children }: Props) {
  const { pathname } = useLocation();
  const lookupEnabled = useVolunteerLookupEnabled();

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
    { label: 'Hoạt động tình nguyện', path: '/admin/portal' },
    ...(lookupEnabled ? [{ label: 'Tra cứu ngày tình nguyện', path: '/admin/volunteer-lookup' }] : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-30 print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link to="/portal" className="flex items-center gap-2.5">
            <img src="/logo_hcmue.png" alt="HCMUE" className="w-8 h-8 object-contain" />
            <span className="font-bold text-sm tracking-tight text-[#1e3a5f] dark:text-white">ĐH Sư phạm TP.HCM</span>
          </Link>
          <nav className="flex items-center gap-4 text-xs font-medium">
            {nav.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className={
                  pathname === item.path
                    ? 'text-[#1e3a5f] dark:text-sky-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#1e3a5f] dark:hover:text-sky-400'
                }
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="space-y-1 border-b border-slate-200 dark:border-slate-800 pb-4">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
        {children}
      </main>
      <footer className="py-5 text-center text-[11px] text-slate-400 print:hidden">
        © Copyright 2026 by Truong Minh Khiem
      </footer>
    </div>
  );
}
