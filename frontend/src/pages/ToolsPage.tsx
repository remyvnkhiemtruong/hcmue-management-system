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
  ScanLine,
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
  badgeColor: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
  highlights: string[];
  downloads: DownloadVariant[];
}

const ATTENDANCE_TOOLS: ToolItem[] = [
  {
    id: 'nfc-portable',
    name: 'HCMUE NFC & QR Desktop',
    platform: 'Windows • macOS • Ubuntu Linux',
    badgeColor: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    icon: Monitor,
    description:
      'Ứng dụng điểm danh máy tính hỗ trợ đầu đọc thẻ NFC ACR1252 và máy quét mã QR 2D KAW (USB HID & USB COM), không cần cài đặt.',
    highlights: [
      'Điểm danh 1 lượt & Vào/Ra đồng bộ thời gian thực',
      'Hỗ trợ gán mới & đổi thẻ RFID trực tiếp cho sinh viên',
      'Bản chính thức đa nền tảng: Windows (.exe), macOS (.zip), Ubuntu Linux (.tar.gz)',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-NFC-Portable.exe', url: '/downloads/HCMUE-NFC-Portable.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-NFC-Portable-macOS.zip', url: '/downloads/HCMUE-NFC-Portable-macOS.zip' },
      { label: 'Ubuntu / Linux (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-NFC-Portable-Ubuntu.tar.gz', url: '/downloads/HCMUE-NFC-Portable-Ubuntu.tar.gz' },
    ],
  },
  {
    id: 'android-apk',
    name: 'HCMUE Điểm Danh — Android',
    platform: 'Android (.apk)',
    badgeColor: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    icon: Smartphone,
    description:
      'Ứng dụng điểm danh di động cho điện thoại Android có hỗ trợ đọc thẻ NFC và quét mã QR bằng camera.',
    highlights: [
      'Quét thẻ sinh viên NFC trực tiếp qua lưng điện thoại',
      'Quét mã QR nhanh, hỗ trợ chọn buổi điểm danh có tìm kiếm',
      'Đồng bộ tức thì với hệ thống quản lý HCMUE MS',
    ],
    downloads: [
      { label: 'Tải Android (.apk)', osTag: 'ANDROID', fileName: 'HCMUE-DiemDanh-Android.apk', url: '/downloads/HCMUE-DiemDanh-Android.apk' },
    ],
  },
  {
    id: 'ios-ipa',
    name: 'HCMUE Điểm Danh — iOS',
    platform: 'iOS (.ipa)',
    badgeColor: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    icon: Apple,
    description:
      'Gói cài đặt ứng dụng điểm danh cho iPhone / iPad (cài đặt thông qua Sideloadly, AltStore hoặc TrollStore).',
    highlights: [
      'Giao diện tối ưu cho iPhone, hỗ trợ camera QR & NFC',
      'Đồng bộ cùng chuẩn buổi điểm danh 1 lượt / Vào-Ra với Web & Android',
    ],
    downloads: [
      { label: 'Tải iOS (.ipa)', osTag: 'IOS', fileName: 'HCMUE-DiemDanh-iOS.ipa', url: '/downloads/HCMUE-DiemDanh-iOS.ipa' },
    ],
  },
];

const HEALTH_TOOLS: ToolItem[] = [
  {
    id: 'ksk-desktop',
    name: 'HCMUE Khám Sức Khỏe — Tiếp nhận & Gõ phím tự động',
    platform: 'Windows • macOS • Ubuntu Linux',
    badgeColor: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-300',
    icon: Stethoscope,
    description:
      'Công cụ tiếp nhận khám sức khỏe: ấn Kích hoạt để mở buổi điểm danh khám ngày hôm đó, quét NFC/QR tự động điền "STT-Họ và tên" + Enter.',
    highlights: [
      'Tự động tạo / mở lại buổi điểm danh khám sức khỏe theo ngày hiện tại',
      'Tự động điền "STT-Họ và tên" + Enter (Unicode tiếng Việt đầy đủ)',
      'Giữ đầy đủ tính năng gán thẻ RFID mới hoặc thay thế thẻ RFID cũ',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-KhamSucKhoe-Desktop.exe', url: '/downloads/HCMUE-KhamSucKhoe-Desktop.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-KhamSucKhoe-Desktop-macOS.zip', url: '/downloads/HCMUE-KhamSucKhoe-Desktop-macOS.zip' },
      { label: 'Ubuntu / Linux (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-KhamSucKhoe-Desktop-Ubuntu.tar.gz', url: '/downloads/HCMUE-KhamSucKhoe-Desktop-Ubuntu.tar.gz' },
    ],
  },
  {
    id: 'ksk-entry',
    name: 'HCMUE Nhập Liệu Khám Sức Khỏe (Toàn màn hình)',
    platform: 'Windows • macOS • Ubuntu Linux',
    badgeColor: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
    icon: ClipboardEdit,
    description:
      'Ứng dụng nhập liệu toàn màn hình chuyên dụng cho sinh viên tình nguyện nhập kết quả khám sức khỏe & mã bệnh ICD-10 theo từng chuyên khoa.',
    highlights: [
      'Tra cứu hồ sơ theo đúng MSSV hoặc số CCCD (bảo mật thông tin sinh viên)',
      'Danh mục ICD-10 TT06/2026 lọc chính xác theo từng chuyên khoa (15 chuyên khoa)',
      'Gắn hoạt động tình nguyện, tự động ghi nhật ký Mới / Bổ sung / Sửa & phím tắt Ctrl+S / Ctrl+Enter',
    ],
    downloads: [
      { label: 'Windows (.exe)', osTag: 'WIN', fileName: 'HCMUE-NhapLieu-KSK.exe', url: '/downloads/HCMUE-NhapLieu-KSK.exe' },
      { label: 'macOS (.zip)', osTag: 'MAC', fileName: 'HCMUE-NhapLieu-KSK-macOS.zip', url: '/downloads/HCMUE-NhapLieu-KSK-macOS.zip' },
      { label: 'Ubuntu / Linux (.tar.gz)', osTag: 'LINUX', fileName: 'HCMUE-NhapLieu-KSK-Ubuntu.tar.gz', url: '/downloads/HCMUE-NhapLieu-KSK-Ubuntu.tar.gz' },
    ],
  },
];

const VARIANT_BTN_CLASS: Record<DownloadVariant['osTag'], string> = {
  WIN: 'bg-[#1e3a5f] hover:bg-[#162d4a] text-white',
  MAC: 'bg-slate-800 hover:bg-slate-900 text-white dark:bg-slate-700 dark:hover:bg-slate-600',
  LINUX: 'bg-orange-600 hover:bg-orange-700 text-white',
  ANDROID: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  IOS: 'bg-slate-800 hover:bg-slate-900 text-white',
};

export default function ToolsPage() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<{ admin: CurrentUser }>('/auth/me')
      .then((res) => setUser(res.admin))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center text-slate-500">
        Đang kiểm tra quyền truy cập công cụ...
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
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow"
      >
        <div>
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#1e3a5f] dark:text-sky-400">
              <Icon className="w-6 h-6" />
            </div>
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${tool.badgeColor}`}>
              {tool.platform}
            </span>
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1.5">
            {tool.name}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 leading-relaxed">
            {tool.description}
          </p>
          <ul className="space-y-1.5 mb-5">
            {tool.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
          {tool.downloads.map((dl) => (
            <a
              key={dl.fileName}
              href={dl.url}
              download={dl.fileName}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${VARIANT_BTN_CLASS[dl.osTag]}`}
              title={dl.fileName}
            >
              {dl.osTag === 'LINUX' ? <Terminal className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              {dl.label}
            </a>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <Download className="w-6 h-6 text-[#1e3a5f] dark:text-sky-400" />
            Trung tâm Tải công cụ HCMUE MS
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {isAdminOrStaff
              ? 'Quản trị viên có quyền tải toàn bộ các ứng dụng Windows, macOS, Ubuntu Linux và di động của hệ thống.'
              : 'Hệ thống chỉ hiển thị liên kết tải xuống cho những chức năng bạn đã được phân quyền.'}
          </p>
        </div>
      </div>

      {!hasAnyTool ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center max-w-xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">
            Chưa có công cụ nào được cấp quyền
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Tài khoản của bạn hiện chưa được phân công quyền Điểm danh hoặc Nhập liệu khám sức khỏe.
            Vui lòng liên hệ Quản trị viên để được cấp quyền phù hợp.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {canAttendance && (
            <section className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300">
                  <ScanLine className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Bộ công cụ Điểm danh (NFC / QR)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Dành cho cán bộ và sinh viên được cấp quyền Quản lý điểm danh
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {ATTENDANCE_TOOLS.map(renderToolCard)}
              </div>
            </section>
          )}

          {canHealthCheckup && (
            <section className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-teal-100 dark:bg-teal-900/30 text-teal-700 dark:text-teal-300">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Bộ công cụ Khám sức khỏe (Tiếp nhận & Nhập liệu)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Dành cho cán bộ và sinh viên được phân công Nhập liệu khám sức khỏe
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {HEALTH_TOOLS.map(renderToolCard)}
              </div>
            </section>
          )}

          <div className="bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-800 dark:text-slate-200">Windows:</strong> Nếu SmartScreen hiện cảnh báo, bấm <b>More info</b> → <b>Run anyway</b>.
              </div>
            </div>
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">macOS:</strong> Giải nén <code>.zip</code>, kéo <code>.app</code> vào Applications; lần đầu chạy bấm chuột phải → <b>Open</b> (hoặc chạy <code>xattr -cr /Applications/HCMUE-*.app</code>). Với bản Khám sức khỏe gõ phím tự động, cấp quyền <i>Privacy &amp; Security → Accessibility</i>.
            </div>
            <div className="pl-6">
              <strong className="text-slate-800 dark:text-slate-200">Ubuntu / Linux:</strong> Giải nén <code>.tar.gz</code>, chạy <code>./install-ubuntu-deps.sh</code> một lần để cài <code>pcscd</code>, <code>xdotool</code>, <code>xclip</code>, sau đó chạy trực tiếp file thực thi.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
