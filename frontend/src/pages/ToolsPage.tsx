import React, { useEffect, useState } from 'react';
import {
  Download,
  Monitor,
  Smartphone,
  ShieldAlert,
  CheckCircle2,
  Lock,
  Terminal,
} from 'lucide-react';
import { api } from '../services/api';

interface CurrentUser {
  id: string;
  username: string;
  fullName?: string;
  role?: string;
  isDelegatedStudent?: boolean;
  permissions?: Record<string, boolean> | null;
}

interface DownloadVariant {
  label: string;
  osTag: 'WIN' | 'MAC' | 'LINUX' | 'ANDROID';
  fileName: string;
  url: string;
}

interface ToolItem {
  id: string;
  name: string;
  platform: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  highlights: string[];
  downloads: DownloadVariant[];
}

const ATTENDANCE_TOOLS: ToolItem[] = [
  {
    id: 'nfc-portable',
    name: 'Ứng dụng HCMUE — Máy tính (Đầy đủ tính năng)',
    platform: 'Windows • macOS • Ubuntu (Native • v2.1.0)',
    icon: Monitor,
    description:
      'Ứng dụng máy tính native (PyQt6) với giao diện đồng bộ bản web và đầy đủ toàn bộ tính năng: Tổng quan, Sinh viên (ảnh 3×4 & gán thẻ ACR1252), Điểm danh NFC/QR KAW, Hoạt động & Ca/Nhóm/Xét duyệt/Nhật ký, Cổng đăng ký & Tra cứu ngày TN, Mượn phòng và Quản trị.',
    highlights: [
      'Giao diện native thật (Sáng / Tối), không dùng WebView, tốc độ mở và thao tác mượt mà',
      'Kết nối trực tiếp đầu đọc thẻ NFC ACR1252 và máy quét mã QR 2D KAW (USB & cổng COM)',
      'Đầy đủ phân quyền cho cả Quản trị viên và Sinh viên đồng bộ 100% với bản web',
    ],
    downloads: [
      { label: 'Windows v2.1.0 (.exe)', osTag: 'WIN', fileName: 'HCMUE-NFC-Portable.exe', url: '/downloads/HCMUE-NFC-Portable.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-NFC-Portable-macOS.zip', url: '/downloads/HCMUE-NFC-Portable-macOS.zip' },
      { label: 'Ubuntu (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-NFC-Portable-Ubuntu.tar.gz', url: '/downloads/HCMUE-NFC-Portable-Ubuntu.tar.gz' },
    ],
  },
  {
    id: 'android-apk',
    name: 'Ứng dụng HCMUE — Android (Đầy đủ tính năng)',
    platform: 'Android Native (.apk • v2.1.0)',
    icon: Smartphone,
    description:
      'Ứng dụng Android native (Kotlin + Material 3) có giao diện & menu nhóm đồng bộ bản web, hỗ trợ Sáng/Tối và đầy đủ mọi tính năng: Điểm danh NFC & Camera QR, Sinh viên (ảnh 3×4 & gán thẻ NFC), Hoạt động/Ca/Nhóm/Nhật ký, Cổng đăng ký, Tra cứu ngày TN, Mượn phòng và Quản trị.',
    highlights: [
      'Đăng nhập thống nhất Quản trị viên & Sinh viên, giao diện native có chế độ Sáng / Tối',
      'Đọc thẻ NFC trực tiếp trên điện thoại, quét CameraX QR và xuất Excel buổi điểm danh',
      'Đầy đủ quản lý ca/nhóm (có ngày TN riêng từng nhóm), xét duyệt và nhật ký hoạt động',
    ],
    downloads: [
      { label: 'Tải bản Android v2.1.0 (.apk)', osTag: 'ANDROID', fileName: 'HCMUE-DiemDanh-Android.apk', url: '/downloads/HCMUE-DiemDanh-Android.apk' },
    ],
  },
];

function detectPreferredOs(): DownloadVariant['osTag'] {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('mac')) return 'MAC';
  if (ua.includes('linux') && !ua.includes('android')) return 'LINUX';
  return 'WIN';
}

export default function ToolsPage() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const preferredOs = detectPreferredOs();

  useEffect(() => {
    api
      .get<{ admin: CurrentUser }>('/auth/me')
      .then((res) => setUser(res.admin))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="max-w-6xl space-y-6">
        <div className="h-7 w-44 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const isAdminOrStaff = Boolean(
    user &&
      (user.username === 'admin' ||
        user.role === 'ADMIN' ||
        user.role === 'SUPER_ADMIN' ||
        (user.role !== 'SINH_VIEN' && !user.isDelegatedStudent))
  );
  const perms = user?.permissions || {};
  const canAttendance = isAdminOrStaff || Boolean(perms.canManageAttendance);
  const hasAnyTool = canAttendance;

  const renderToolCard = (tool: ToolItem) => {
    const Icon = tool.icon;
    return (
      <div
        key={tool.id}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Icon className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {tool.platform}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
            {tool.name}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-3.5 leading-relaxed">
            {tool.description}
          </p>
          <ul className="space-y-1.5 mb-4">
            {tool.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
          {tool.downloads.map((dl, idx) => {
            const isPrimary =
              tool.downloads.length === 1 ||
              dl.osTag === preferredOs ||
              (idx === 0 && !tool.downloads.some((x) => x.osTag === preferredOs));
            return (
              <a
                key={dl.fileName}
                href={dl.url}
                download={dl.fileName}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  isPrimary
                    ? 'bg-[#1e3a5f] hover:bg-[#162d4a] text-white'
                    : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
                title={dl.fileName}
              >
                {dl.osTag === 'LINUX' ? <Terminal className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {dl.label}
              </a>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
          Tải công cụ
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Các ứng dụng hỗ trợ điểm danh theo quyền tài khoản
        </p>
      </div>

      {!hasAnyTool ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
            Chưa có công cụ nào được cấp quyền
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Tài khoản hiện chưa được phân công quyền Điểm danh.
            Vui lòng liên hệ quản trị viên để được cấp quyền phù hợp.
          </p>
        </div>
      ) : (
        <div className="space-y-7">
          {canAttendance && (
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Công cụ điểm danh (NFC / QR)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ATTENDANCE_TOOLS.map(renderToolCard)}
              </div>
            </section>
          )}

          <div className="bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-800 dark:text-slate-200">Windows:</strong> Nếu SmartScreen hiện cảnh báo, chọn <b>More info</b> → <b>Run anyway</b>.
              </div>
            </div>
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">macOS:</strong> Giải nén <code>.zip</code>, kéo <code>.app</code> vào Applications; lần đầu mở bấm chuột phải → <b>Open</b>.
            </div>
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">Ubuntu / Linux:</strong> Giải nén <code>.tar.gz</code>, chạy <code>./install-ubuntu-deps.sh</code> một lần để cài <code>pcscd</code>, sau đó mở tệp chạy.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
