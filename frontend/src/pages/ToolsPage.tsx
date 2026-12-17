import React, { useEffect, useState } from 'react';
import {
  Download,
  Monitor,
  Smartphone,
  ShieldAlert,
  CheckCircle2,
  Lock,
  Terminal,
  Sparkles,
} from 'lucide-react';
import { api } from '../services/api';

interface CurrentUser {
  id: string;
  username?: string;
  studentNo?: string;
  fullName?: string;
  role?: string;
  isDelegatedStudent?: boolean;
  permissions?: Record<string, boolean> | null;
}

interface AppVersionPayload {
  latestVersion?: string;
  releaseDate?: string;
  releaseNotes?: string;
  downloads?: {
    windows?: { nfc?: string };
    macos?: { nfc?: string };
    linux?: { nfc?: string };
    android?: string;
  };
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

function toSameOriginDownloadUrl(rawUrl: string | undefined, fallbackPath: string, version: string): string {
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const search = parsed.search || `?v=${encodeURIComponent(version)}`;
      return `${parsed.pathname}${search}`;
    } catch {
      // fall through
    }
  }
  return `${fallbackPath}?v=${encodeURIComponent(version)}`;
}

function detectPreferredOs(): DownloadVariant['osTag'] {
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'ANDROID';
  if (ua.includes('mac')) return 'MAC';
  if (ua.includes('linux')) return 'LINUX';
  return 'WIN';
}

export default function ToolsPage() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [versionInfo, setVersionInfo] = useState<AppVersionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const preferredOs = detectPreferredOs();

  useEffect(() => {
    let active = true;
    const fetchSession = () =>
      api
        .get<{ admin: CurrentUser }>('/auth/me')
        .then((res) => res.admin || null)
        .catch(() =>
          api
            .get<{ student: CurrentUser }>('/auth/student/me')
            .then((res) => res.student || null)
            .catch(() => null)
        );

    const fetchVersion = () =>
      api
        .get<AppVersionPayload>('/app-version')
        .catch(() => null);

    Promise.all([fetchSession(), fetchVersion()]).then(([u, v]) => {
      if (!active) return;
      setUser(u);
      setVersionInfo(v);
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="max-w-6xl space-y-6">
        <div className="h-7 w-44 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, i) => (
            <div
              key={i}
              className="h-64 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const version = versionInfo?.latestVersion || '2.3.0';
  const releaseDate = versionInfo?.releaseDate || '';
  const releaseNotes = versionInfo?.releaseNotes || '';

  const tools: ToolItem[] = [
    {
      id: 'nfc-portable',
      name: 'Ứng dụng Điểm danh HCMUE — Máy tính',
      platform: `Windows • macOS • Ubuntu (Native • v${version})`,
      icon: Monitor,
      description:
        'Ứng dụng máy tính native (PyQt6) tinh gọn chuyên dụng cho công tác Điểm danh: quản lý buổi điểm danh 1 lượt & 2 lượt (Đầu ca / Cuối ca), quét thẻ NFC ACR1252U, máy quét QR 2D KAW (COM / USB HID), nhập MSSV thủ công và xuất báo cáo Excel.',
      highlights: [
        'Giao diện sáng (Light-Mode) native tốc độ cao, không dùng WebView, tập trung tối đa cho màn hình điểm danh',
        'Kết nối trực tiếp đầu đọc thẻ NFC ACR1252U, máy quét mã QR 2D KAW (cổng COM & USB HID) và gắn thẻ nhanh',
        'Đầy đủ khóa/mở lượt điểm danh, tra cứu danh sách tổng hợp/nhật ký quét, xuất Excel và tự động cập nhật',
      ],
      downloads: [
        {
          label: `Windows v${version} (.exe)`,
          osTag: 'WIN',
          fileName: 'HCMUE-NFC-Portable.exe',
          url: toSameOriginDownloadUrl(versionInfo?.downloads?.windows?.nfc, '/downloads/HCMUE-NFC-Portable.exe', version),
        },
        {
          label: `macOS v${version} (.zip)`,
          osTag: 'MAC',
          fileName: 'HCMUE-NFC-Portable-macOS.zip',
          url: toSameOriginDownloadUrl(versionInfo?.downloads?.macos?.nfc, '/downloads/HCMUE-NFC-Portable-macOS.zip', version),
        },
        {
          label: `Ubuntu v${version} (.tar.gz)`,
          osTag: 'LINUX',
          fileName: 'HCMUE-NFC-Portable-Ubuntu.tar.gz',
          url: toSameOriginDownloadUrl(versionInfo?.downloads?.linux?.nfc, '/downloads/HCMUE-NFC-Portable-Ubuntu.tar.gz', version),
        },
      ],
    },
    {
      id: 'android-apk',
      name: 'Ứng dụng Điểm danh HCMUE — Android',
      platform: `Android Native (.apk • v${version})`,
      icon: Smartphone,
      description:
        'Ứng dụng Android native (Kotlin + Material 3) tinh gọn chuyên dụng cho công tác Điểm danh tại hiện trường: quét thẻ NFC trực tiếp trên điện thoại, quét mã QR liên tục bằng CameraX + MLKit, nhập MSSV và xuất chia sẻ Excel.',
      highlights: [
        'Tập trung hoàn toàn vào màn hình Điểm danh (1 lượt & 2 lượt Vào/Ra), khởi động nhanh, hỗ trợ Sáng / Tối',
        'Đọc thẻ NFC trực tiếp (hỗ trợ chuẩn thẻ SV NfcV/NfcA) và quét QR liên tục bằng CameraX siêu tốc',
        'Giữ màn hình/kết nối ổn định khi điểm danh dài giờ, khóa/mở lượt, gắn thẻ nhanh và tự cập nhật OTA',
      ],
      downloads: [
        {
          label: `Tải bản Android v${version} (.apk)`,
          osTag: 'ANDROID',
          fileName: 'HCMUE-DiemDanh-Android.apk',
          url: toSameOriginDownloadUrl(versionInfo?.downloads?.android, '/downloads/HCMUE-DiemDanh-Android.apk', version),
        },
      ],
    },
  ];

  const renderToolCard = (tool: ToolItem) => {
    const Icon = tool.icon;
    return (
      <div
        key={tool.id}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between"
      >
        <div>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
              <Icon className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-right">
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
              dl.osTag === preferredOs ||
              (tool.downloads.length === 1 && preferredOs === 'ANDROID') ||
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            Tải công cụ
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Ứng dụng Điểm danh chuyên dụng cho máy tính và điện thoại Android (dành cho tài khoản được cấp quyền Điểm danh)
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 text-xs font-semibold text-[#1e3a5f] dark:text-sky-300">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Phiên bản v{version}</span>
          {releaseDate && <span className="font-normal text-slate-500 dark:text-slate-400">• {releaseDate}</span>}
        </div>
      </div>

      {!user ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-1.5">
            Vui lòng đăng nhập để tải công cụ
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Hãy đăng nhập lại để tải bộ cài đặt chính thức.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {releaseNotes && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <span className="font-semibold text-slate-900 dark:text-white">Ghi chú phát hành v{version}: </span>
              {releaseNotes}
            </div>
          )}

          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Bộ cài đặt chính thức (Desktop &amp; Android)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tools.map(renderToolCard)}
            </div>
          </section>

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
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">Android:</strong> Tải tệp <code>.apk</code> và cấp quyền cài đặt từ trình duyệt khi thiết bị yêu cầu.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
