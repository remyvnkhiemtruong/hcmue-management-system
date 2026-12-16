export function formatDateTimeVN(date: string | Date | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${g('day')}/${g('month')}/${g('year')} ${g('hour')}:${g('minute')}:${g('second')}`;
}

export function formatDateVN(date: string | Date | null | undefined): string {
  if (!date) return '—';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${g('day')}/${g('month')}/${g('year')}`;
}

export function dobToDateInput(dob: string | null | undefined): string {
  if (!dob) return '';
  const s = dob.trim();
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const vn = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (vn) return `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  return '';
}

export function dateInputToDob(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso.trim();
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function playBeep(type: 'success' | 'warning' | 'error' = 'success') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.value = type === 'success' ? 880 : type === 'warning' ? 520 : 280;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
  } catch {
    // Ignore audio errors
  }
}

export function normalizeWebNfcUid(serialNumber: string): string {
  return serialNumber.replace(/[:\s-]/g, '').toUpperCase();
}

const VN_LABELS: Record<string, string> = {
  // Audit Actions & Targets (100% Vietnamese, zero technical codes)
  ATTENDANCE_RECORD_DELETE: 'Xóa lượt điểm danh',
  ATTENDANCE_RECORD: 'Lượt điểm danh',
  ATTENDANCE_SESSION: 'Buổi điểm danh',
  SESSION_CREATE: 'Tạo buổi điểm danh',
  SESSION_UPDATE: 'Cập nhật buổi điểm danh',
  SESSION_CLOSE: 'Kết thúc buổi điểm danh',
  SESSION_OPEN: 'Mở buổi điểm danh',
  SESSION_ARCHIVE: 'Lưu trữ buổi điểm danh',
  STUDENT_PERMISSIONS_UPDATE: 'Cập nhật phân quyền sinh viên',
  STUDENT_CREATE: 'Thêm hồ sơ sinh viên',
  STUDENT_UPDATE: 'Cập nhật hồ sơ sinh viên',
  HEALTH_CHECKUP: 'Khám sức khỏe',
  HEALTH_CHECKUP_CREATED: 'Tạo hồ sơ khám sức khỏe',
  HEALTH_CHECKUP_UPDATED: 'Cập nhật hồ sơ khám sức khỏe',
  HEALTH_CHECKUP_SUPPLEMENTED: 'Bổ sung hồ sơ khám sức khỏe',
  QR_CCCD: 'Mã QR CCCD',
  ACTIVITY_CREATE: 'Tạo hoạt động tình nguyện',
  ACTIVITY_UPDATE: 'Cập nhật hoạt động tình nguyện',
  ACTIVITY_DELETE: 'Xóa hoạt động tình nguyện',
  ACTIVITY_APPROVE: 'Duyệt ngày tình nguyện',
  DEVICE_PAIR: 'Ghép nối thiết bị quét',
  DEVICE_DELETE: 'Xóa thiết bị quét',
  SETTINGS_UPDATE: 'Cập nhật cài đặt hệ thống',
  // RFID Update Types
  AUTO_REGISTER: 'Tự động bổ sung',
  AUTO_REPLACE: 'Tự động thay thế',
  ADMIN_UPDATE: 'Quản trị cập nhật',
  ADMIN_REPLACE: 'Quản trị thay thế',
  ADMIN_REMOVE: 'Quản trị gỡ thẻ',
  ADMIN_RESTORE: 'Khôi phục thẻ',
  GOOGLE_SHEETS_IMPORT: 'Đồng bộ Google Sheets',
  EXCEL_IMPORT: 'Nhập từ Excel',
  // Activity & Session Status
  DRAFT: 'Nháp',
  REGISTRATION_OPEN: 'Đang mở đăng ký',
  REGISTRATION_CLOSED: 'Đã đóng đăng ký',
  IN_PROGRESS: 'Đang diễn ra',
  PENDING_APPROVAL: 'Chờ xét duyệt',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
  ARCHIVED: 'Đã lưu trữ',
  OPEN: 'Đang mở',
  PAUSED: 'Tạm dừng',
  CLOSED: 'Đã kết thúc',
  SINGLE_ROUND: 'Điểm danh 1 lượt',
  FREE: 'Điểm danh 1 lượt',
  CHECK_IN_OUT: 'Đầu ca & Cuối ca',
  // Approval & Scan Status
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Từ chối',
  REVOKED: 'Đã thu hồi',
  SUCCESS: 'Thành công',
  CONFLICT: 'Xung đột',
  RFID_REGISTERED: 'Đã bổ sung thẻ',
  RFID_REPLACED: 'Đã thay thế thẻ',
  RFID_CONFLICT: 'Xung đột thẻ',
  NOT_FOUND: 'Không tìm thấy',
  RECORDED: 'Đã điểm danh',
  DUPLICATE: 'Đã điểm danh trước đó',
  MANUAL: 'Nhập thủ công',
  REGISTERED: 'Đã đăng ký',
  WAITLISTED: 'Danh sách chờ',
  // Scan Types
  NFC: 'Thẻ NFC',
  QR: 'Mã QR',
  STUDENT_NO: 'Nhập MSSV',
  // Device Types & Platforms
  WEB_KIOSK: 'Trạm quét Web',
  MOBILE_HANDHELD: 'Điện thoại',
  DESKTOP_APP: 'Ứng dụng máy tính',
  LOCAL_BRIDGE: 'Đầu đọc máy tính',
  WEB: 'Trình duyệt',
  MOBILE_WEB: 'Trình duyệt di động',
  ANDROID: 'Android',
  IOS: 'iOS',
  WINDOWS: 'Windows',
  MACOS: 'macOS',
  LINUX: 'Linux',
  // Audit Actions & Target Types
  ADMIN_LOGIN: 'Đăng nhập',
  RFID_UPDATE: 'Cập nhật RFID',
  RFID_REMOVE: 'Gỡ thẻ RFID',
  STUDENT: 'Sinh viên',
  ACTIVITY: 'Hoạt động tình nguyện',
  SESSION: 'Buổi điểm danh',
  DEVICE: 'Thiết bị',
  ADMIN: 'Tài khoản quản trị',
  // Sources
  DATABASE: 'Cơ sở dữ liệu',
  VINAID_API: 'Hệ thống VinaID',
  ADMIN_PANEL: 'Trang quản trị',
  EXCEL_DATA: 'Dữ liệu Excel',
  EXCEL_SHEET2: 'Dữ liệu Excel',
  ACTIVITY_APPROVAL: 'Xét duyệt hoạt động',
  ADMIN_MANUAL: 'Quản trị thêm',
  QR_DIRECT: 'Mã QR',
  QR_BASE64: 'Mã QR',
  QR_FIXED: 'Mã QR cố định',
};

export function vnLabel(code: string | null | undefined): string {
  if (!code) return '—';
  return VN_LABELS[code] || code;
}
