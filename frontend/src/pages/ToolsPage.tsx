import React, { useEffect, useState } from 'react';
import {
  Download,
  Monitor,
  Smartphone,
  Apple,
  Stethoscope,
  ClipboardEdit,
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
  osTag: 'WIN' | 'MAC' | 'LINUX' | 'ANDROID' | 'IOS';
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
    name: 'Ứng dụng điểm danh NFC & QR (Máy tính)',
    platform: 'Windows • macOS • Ubuntu',
    icon: Monitor,
    description:
      'Hỗ trợ đầu đọc thẻ NFC ACR1252 và máy quét mã QR 2D KAW (cổng USB và cổng COM).',
    highlights: [
      'Điểm danh 1 lượt và Đầu ca / Cuối ca',
      'Gán mới và thay thế thẻ RFID trực tiếp cho sinh viên',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-NFC-Portable.exe', url: '/downloads/HCMUE-NFC-Portable.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-NFC-Portable-macOS.zip', url: '/downloads/HCMUE-NFC-Portable-macOS.zip' },
      { label: 'Ubuntu (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-NFC-Portable-Ubuntu.tar.gz', url: '/downloads/HCMUE-NFC-Portable-Ubuntu.tar.gz' },
    ],
  },
  {
    id: 'rust-windows-suite',
    name: 'Bộ cài đặt Windows (Bản Python & Bản Rust riêng biệt)',
    platform: 'Windows x64 (Logo HCMUE)',
    icon: Monitor,
    description:
      'Chọn tải bộ cài đặt bản Python hoặc bản Rust (giao diện & chức năng giống nhau 100%). Trình cài đặt cho phép tùy chọn từng tính năng: Điểm danh NFC, Khám sức khỏe Desktop, Nhập liệu KSK.',
    highlights: [
      'Bản Python: 1 bộ cài riêng, hỏi chọn tính năng muốn cài đặt',
      'Bản Rust: 1 bộ cài riêng, gọn nhẹ, khởi động tức thì, đồng bộ 100% giao diện & tính năng',
      'Tích hợp biểu tượng logo Trường ĐH Sư phạm TP.HCM cho toàn bộ bộ cài & ứng dụng',
    ],
    downloads: [
      { label: 'Bộ cài Windows — Bản Python (.exe)', osTag: 'WIN', fileName: 'HCMUE-Desktop-Python-Setup.exe', url: '/downloads/HCMUE-Desktop-Python-Setup.exe' },
      { label: 'Bộ cài Windows — Bản Rust (.exe)', osTag: 'WIN', fileName: 'HCMUE-Desktop-Rust-Setup.exe', url: '/downloads/HCMUE-Desktop-Rust-Setup.exe' },
    ],
  },
  {
    id: 'android-apk',
    name: 'Ứng dụng điểm danh — Android',
    platform: 'Android (.apk)',
    icon: Smartphone,
    description:
      'Đọc thẻ sinh viên NFC trực tiếp trên điện thoại Android và quét mã QR bằng camera.',
    highlights: [
      'Chọn buổi điểm danh có hỗ trợ tìm kiếm',
      'Ghi nhận trực tiếp dữ liệu điểm danh lên hệ thống',
    ],
    downloads: [
      { label: 'Tải bản Android (.apk)', osTag: 'ANDROID', fileName: 'HCMUE-DiemDanh-Android.apk', url: '/downloads/HCMUE-DiemDanh-Android.apk' },
    ],
  },
  {
    id: 'ios-ipa',
    name: 'Ứng dụng điểm danh — iOS',
    platform: 'iOS (.ipa)',
    icon: Apple,
    description:
      'Gói cài đặt cho iPhone / iPad (cài đặt qua Sideloadly, AltStore hoặc TrollStore).',
    highlights: [
      'Hỗ trợ đọc thẻ NFC và quét mã QR bằng camera',
      'Hỗ trợ điểm danh 1 lượt và Đầu ca / Cuối ca',
    ],
    downloads: [
      { label: 'Tải bản iOS (.ipa)', osTag: 'IOS', fileName: 'HCMUE-DiemDanh-iOS.ipa', url: '/downloads/HCMUE-DiemDanh-iOS.ipa' },
    ],
  },
];

const HEALTH_TOOLS: ToolItem[] = [
  {
    id: 'ksk-desktop',
    name: 'Tiếp nhận khám sức khỏe (Máy tính)',
    platform: 'Windows • macOS • Ubuntu',
    icon: Stethoscope,
    description:
      'Mở buổi điểm danh khám sức khỏe theo ngày; quét thẻ NFC hoặc mã QR sẽ tự động điền "STT-Họ và tên" và nhấn Enter.',
    highlights: [
      'Tự động tạo hoặc mở lại buổi điểm danh khám sức khỏe trong ngày',
      'Hỗ trợ gán thẻ RFID mới hoặc thay thế thẻ cũ',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-KhamSucKhoe-Desktop.exe', url: '/downloads/HCMUE-KhamSucKhoe-Desktop.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-KhamSucKhoe-Desktop-macOS.zip', url: '/downloads/HCMUE-KhamSucKhoe-Desktop-macOS.zip' },
      { label: 'Ubuntu (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-KhamSucKhoe-Desktop-Ubuntu.tar.gz', url: '/downloads/HCMUE-KhamSucKhoe-Desktop-Ubuntu.tar.gz' },
    ],
  },
  {
    id: 'ksk-entry',
    name: 'Nhập liệu khám sức khỏe (Máy tính)',
    platform: 'Windows • macOS • Ubuntu',
    icon: ClipboardEdit,
    description:
      'Ứng dụng toàn màn hình giúp tình nguyện viên nhập kết quả khám sức khỏe và mã bệnh ICD-10 theo chuyên khoa.',
    highlights: [
      'Tra cứu hồ sơ theo đúng MSSV hoặc số CCCD',
      'Danh mục mã bệnh ICD-10 tách riêng theo 15 chuyên khoa',
      'Gắn hoạt động tình nguyện, lưu nhanh bằng Ctrl+S / Ctrl+Enter',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-NhapLieu-KSK.exe', url: '/downloads/HCMUE-NhapLieu-KSK.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-NhapLieu-KSK-macOS.zip', url: '/downloads/HCMUE-NhapLieu-KSK-macOS.zip' },
      { label: 'Ubuntu (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-NhapLieu-KSK-Ubuntu.tar.gz', url: '/downloads/HCMUE-NhapLieu-KSK-Ubuntu.tar.gz' },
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
  const canHealthCheckup = isAdminOrStaff || Boolean(perms.canInputHealthCheckup);
  const hasAnyTool = canAttendance || canHealthCheckup;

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
          Các ứng dụng hỗ trợ điểm danh và khám sức khỏe theo quyền tài khoản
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
            Tài khoản hiện chưa được phân công quyền Điểm danh hoặc Nhập liệu khám sức khỏe.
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
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {ATTENDANCE_TOOLS.map(renderToolCard)}
              </div>
            </section>
          )}

          {canHealthCheckup && (
            <section className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Công cụ khám sức khỏe
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {HEALTH_TOOLS.map(renderToolCard)}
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
              <strong className="text-slate-800 dark:text-slate-200">macOS:</strong> Giải nén <code>.zip</code>, kéo <code>.app</code> vào Applications; lần đầu mở bấm chuột phải → <b>Open</b>. Với ứng dụng tiếp nhận khám sức khỏe, cấp quyền <i>Trợ năng (Accessibility)</i> trong Cài đặt hệ thống.
            </div>
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">Ubuntu / Linux:</strong> Giải nén <code>.tar.gz</code>, chạy <code>./install-ubuntu-deps.sh</code> một lần để cài <code>pcscd</code>, <code>xdotool</code>, <code>xclip</code>, sau đó mở tệp chạy.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
