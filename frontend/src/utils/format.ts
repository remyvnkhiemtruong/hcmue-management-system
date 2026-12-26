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
  SESSION_DELETE: 'Xóa buổi điểm danh',
  SESSION_APPROVE_COMPLETED_VOLUNTEER: 'Duyệt ngày TN từ buổi điểm danh',
  STUDENT_PERMISSIONS_UPDATE: 'Cập nhật phân quyền sinh viên',
  STUDENT_CREATE: 'Thêm hồ sơ sinh viên',
  STUDENT_UPDATE: 'Cập nhật hồ sơ sinh viên',
  STUDENT_DELETE: 'Xóa hồ sơ sinh viên',
  STAFF_CREATE: 'Thêm hồ sơ cán bộ',
  STAFF_UPDATE: 'Cập nhật hồ sơ cán bộ',
  STAFF_DELETE: 'Xóa hồ sơ cán bộ',
  STAFF: 'Cán bộ / Giảng viên',
  CONFERENCE_CREATED: 'Tạo Hội nghị',
  CONFERENCE_UPDATED: 'Cập nhật Hội nghị',
  CONFERENCE_OPEN: 'Mở điểm danh Hội nghị',
  CONFERENCE_CLOSED: 'Đóng Hội nghị',
  CONFERENCE_DRAFT: 'Chuyển Hội nghị về Nháp',
  CONFERENCE_ARCHIVED: 'Lưu trữ Hội nghị',
  CONFERENCE_DELETED: 'Xóa Hội nghị',
  CONFERENCE_IMPORT: 'Import danh sách Hội nghị',
  CONFERENCE_PARTICIPANTS_ADDED: 'Thêm đại biểu vào Hội nghị',
  CONFERENCE_PARTICIPANT_REMOVED: 'Xóa đại biểu khỏi Hội nghị',
  CONFERENCE_CHECK_IN: 'Điểm danh Hội nghị',
  CONFERENCE_CHECK_IN_CANCELLED: 'Hủy điểm danh Hội nghị',
  CONFERENCE_SEAT_UPDATED: 'Cập nhật vị trí ngồi',
  CONFERENCE_SEAT_BULK_UPDATED: 'Phân bổ vị trí ngồi hàng loạt',
  CONFERENCE_SEAT_MAP_UPDATED: 'Cập nhật sơ đồ hội trường',
  CONFERENCE_LIVE_TOKEN_UPDATED: 'Cập nhật liên kết trình chiếu Live',
  CONFERENCE_PARTICIPANT_UPDATED: 'Cập nhật đại biểu Hội nghị',
  Conference: 'Hội nghị',
  ConferenceParticipant: 'Đại biểu Hội nghị',
  CHECK_IN: 'Điểm danh vào',
  CANCEL_CHECK_IN: 'Hủy điểm danh',
  EXCUSED: 'Vắng có phép',
  ABSENT: 'Vắng mặt',
  VIP: 'VIP / Đoàn Chủ tọa',
  SPEAKER: 'Khách mời / Báo cáo viên',
  DELEGATE: 'Đại biểu chính thức',
  ORGANIZER: 'Ban tổ chức',
  OBSERVER: 'Khách tham dự',
  REPLAY: 'Chiếu lại',
  CODE: 'Nhập mã thủ công',
  STUDENT_PROFILE_UPDATE: 'Sinh viên cập nhật hồ sơ',
  STUDENT_ACCOUNT_LOCK: 'Khóa tài khoản sinh viên',
  STUDENT_ACCOUNT_UNLOCK: 'Mở khóa tài khoản sinh viên',
  STUDENT_PASSWORD_RESET: 'Đặt lại mật khẩu sinh viên',
  QR_CCCD: 'Mã QR CCCD',
  ACTIVITY_CREATE: 'Tạo hoạt động tình nguyện',
  ACTIVITY_UPDATE: 'Cập nhật hoạt động tình nguyện',
  ACTIVITY_ARCHIVE: 'Lưu trữ hoạt động tình nguyện',
  ACTIVITY_DELETE: 'Xóa hoạt động tình nguyện',
  ACTIVITY_APPROVE: 'Duyệt ngày tình nguyện',
  ACTIVITY_APPROVE_BULK: 'Duyệt hàng loạt ngày tình nguyện',
  ACTIVITY_REJECT: 'Từ chối duyệt ngày tình nguyện',
  ACTIVITY_REGISTRATION_DELETE: 'Xóa đăng ký hoạt động',
  ACTIVITY_REGISTRATION: 'Đăng ký hoạt động',
  APPROVAL_REVOKE: 'Thu hồi duyệt ngày tình nguyện',
  SHIFT_UPDATE: 'Cập nhật ca tình nguyện',
  SHIFT_DELETE: 'Xóa ca tình nguyện',
  GROUP_CREATE: 'Tạo nhóm trực',
  GROUP_UPDATE: 'Cập nhật nhóm trực',
  GROUP_DELETE: 'Xóa nhóm trực',
  SHIFT_REGISTRATION_CREATE: 'Thêm sinh viên vào ca trực',
  SHIFT_REGISTRATION_DELETE: 'Xóa sinh viên khỏi ca trực',
  ACTIVITY_SHIFT: 'Ca trực tình nguyện',
  ACTIVITY_GROUP: 'Nhóm trực tình nguyện',
  ACTIVITY_SHIFT_REGISTRATION: 'Đăng ký ca trực',
  VOLUNTEER_RECORD_CREATE: 'Thêm bản ghi ngày tình nguyện',
  VOLUNTEER_RECORD_DELETE: 'Xóa bản ghi ngày tình nguyện',
  VOLUNTEER_RECORD: 'Bản ghi ngày tình nguyện',
  DEVICE_PAIR: 'Ghép nối thiết bị quét',
  DEVICE_UPDATE: 'Cập nhật thiết bị quét',
  DEVICE_DELETE: 'Xóa thiết bị quét',
  SETTINGS_UPDATE: 'Cập nhật cài đặt hệ thống',
  SYSTEM_SETTINGS: 'Cài đặt hệ thống',
  ADMIN_LOGIN: 'Đăng nhập',
  ADMIN_LOGOUT: 'Đăng xuất',
  ADMIN_CREATE: 'Tạo tài khoản quản trị',
  ADMIN_UPDATE_ACCOUNT: 'Cập nhật tài khoản quản trị',
  ADMIN_DELETE: 'Xóa tài khoản quản trị',
  ADMIN_PROFILE_UPDATE: 'Cập nhật thông tin tài khoản',
  ADMIN_CHANGE_PASSWORD: 'Đổi mật khẩu tài khoản',
  ADMIN_RFID_UPDATE: 'Quản trị cập nhật thẻ RFID',
  RFID_UPDATE: 'Cập nhật RFID',
  RFID_REMOVE: 'Gỡ thẻ RFID',
  ROOM: 'Phòng học / Hội trường',
  ROOM_BOOKING: 'Đăng ký mượn phòng',
  REGISTER: 'Đăng ký tham gia',
  CANCEL: 'Hủy đăng ký',
  CHANGE_GROUP: 'Đổi ca / nhóm',
  ADMIN_ADD: 'Quản trị thêm vào danh sách',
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
  INVALID_UID: 'Mã thẻ không hợp lệ',
  STUDENT_NOT_IN_DB: 'Không có trong CSDL sinh viên',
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
  PC_BRIDGE: 'Cầu nối máy tính',
  LOCAL: 'Nội bộ',
  WEB: 'Trình duyệt',
  MOBILE_WEB: 'Trình duyệt di động',
  ANDROID: 'Android',
  WINDOWS: 'Windows',
  MACOS: 'macOS',
  LINUX: 'Linux',
  // Target Types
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
