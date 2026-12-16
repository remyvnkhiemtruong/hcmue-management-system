"""Thread-safe API client, session state, Vietnamese formatters, and zero-crash QThreadPool async runner."""

from __future__ import annotations

import json
import os
import platform
import re
import sys
import tempfile
import threading
import unicodedata
import weakref
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import requests
from PyQt6 import sip
from PyQt6.QtCore import QObject, QRunnable, QThreadPool, pyqtSignal

from . import APP_VERSION, DEFAULT_SERVER

VN_TZ = timezone(timedelta(hours=7))
SESSION_FILE = os.path.expanduser("~/.hcmue_desktop_session.json")

_AUTH_PROBE_PREFIXES = (
    "/auth/login",
    "/auth/student/login",
    "/auth/me",
    "/auth/student/me",
    "/auth/logout",
    "/auth/student/logout",
)


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(base, rel_path)


def desktop_platform_code() -> str:
    sys_name = platform.system().lower()
    if sys_name.startswith("win"):
        return "WINDOWS"
    if sys_name == "darwin":
        return "MACOS"
    return "LINUX"


def strip_vn_accents(text: str) -> str:
    if not text:
        return ""
    s = unicodedata.normalize("NFD", str(text))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return s.replace("đ", "d").replace("Đ", "D").lower()


def sanitize_filename(raw: str, fallback: str = "export") -> str:
    cleaned = re.sub(r"[\\/]+", "-", str(raw or ""))
    cleaned = re.sub(r'[:*?"<>|\r\n\t]+', " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip().rstrip(". ")
    return cleaned[:120] if cleaned else fallback


def save_bytes_file(path: str, data: bytes) -> None:
    with open(path, "wb") as f:
        f.write(data)


def fmt_date(iso: Optional[str]) -> str:
    if not iso:
        return "—"
    s = str(iso).strip()
    if len(s) == 10 and s[2:3] == "/" and s[5:6] == "/":
        return s
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(VN_TZ)
        return dt.strftime("%d/%m/%Y")
    except Exception:
        return s[:10]


def fmt_datetime(iso: Optional[str]) -> str:
    if not iso:
        return "—"
    s = str(iso).strip()
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(VN_TZ)
        return dt.strftime("%d/%m/%Y %H:%M:%S")
    except Exception:
        return s[:19]


def fmt_time(iso: Optional[str]) -> str:
    if not iso:
        return "—"
    s = str(iso).strip()
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(VN_TZ)
        return dt.strftime("%H:%M:%S")
    except Exception:
        return s[11:19] if len(s) >= 19 else s


STATUS_LABELS: dict[str, str] = {
    # Audit Actions & Targets
    "ATTENDANCE_RECORD_DELETE": "Xóa lượt điểm danh",
    "ATTENDANCE_RECORD": "Lượt điểm danh",
    "ATTENDANCE_SESSION": "Buổi điểm danh",
    "SESSION_CREATE": "Tạo buổi điểm danh",
    "SESSION_UPDATE": "Cập nhật buổi điểm danh",
    "SESSION_CLOSE": "Kết thúc buổi điểm danh",
    "SESSION_OPEN": "Mở buổi điểm danh",
    "SESSION_ARCHIVE": "Lưu trữ buổi điểm danh",
    "SESSION_DELETE": "Xóa buổi điểm danh",
    "SESSION_APPROVE_COMPLETED_VOLUNTEER": "Duyệt ngày TN từ buổi điểm danh",
    "STUDENT_PERMISSIONS_UPDATE": "Cập nhật phân quyền sinh viên",
    "STUDENT_PROFILE_UPDATE": "Cập nhật hồ sơ cá nhân sinh viên",
    "STUDENT_PASSWORD_RESET": "Đặt lại mật khẩu sinh viên",
    "STUDENT_ACCOUNT_LOCK": "Khóa tài khoản sinh viên",
    "STUDENT_ACCOUNT_UNLOCK": "Mở khóa tài khoản sinh viên",
    "STUDENT_CREATE": "Thêm hồ sơ sinh viên",
    "STUDENT_UPDATE": "Cập nhật hồ sơ sinh viên",
    "QR_CCCD": "Mã QR CCCD",
    "ACTIVITY_CREATE": "Tạo hoạt động tình nguyện",
    "ACTIVITY_UPDATE": "Cập nhật hoạt động tình nguyện",
    "ACTIVITY_DELETE": "Xóa hoạt động tình nguyện",
    "ACTIVITY_ARCHIVE": "Lưu trữ hoạt động tình nguyện",
    "ACTIVITY_APPROVE": "Duyệt ngày tình nguyện",
    "ACTIVITY_APPROVE_BULK": "Duyệt hàng loạt ngày tình nguyện",
    "ACTIVITY_REJECT": "Từ chối xét duyệt ngày tình nguyện",
    "APPROVAL_REVOKE": "Thu hồi duyệt ngày tình nguyện",
    "ACTIVITY_REGISTRATION": "Đăng ký hoạt động tình nguyện",
    "ACTIVITY_REGISTRATION_DELETE": "Xóa đăng ký hoạt động tình nguyện",
    "ACTIVITY_SHIFT": "Ca tình nguyện",
    "ACTIVITY_GROUP": "Nhóm công việc",
    "ACTIVITY_SHIFT_REGISTRATION": "Đăng ký ca tình nguyện",
    "SHIFT_UPDATE": "Cập nhật ca tình nguyện",
    "SHIFT_DELETE": "Xóa ca tình nguyện",
    "GROUP_CREATE": "Tạo nhóm công việc",
    "GROUP_UPDATE": "Cập nhật nhóm công việc",
    "GROUP_DELETE": "Xóa nhóm công việc",
    "SHIFT_REGISTRATION_CREATE": "Bổ sung SV vào ca",
    "SHIFT_REGISTRATION_DELETE": "Xóa SV khỏi ca",
    "VOLUNTEER_RECORD": "Kết quả ngày tình nguyện",
    "VOLUNTEER_RECORD_CREATE": "Cộng ngày tình nguyện thủ công",
    "VOLUNTEER_RECORD_DELETE": "Xóa kết quả ngày tình nguyện",
    "DEVICE_PAIR": "Ghép nối thiết bị quét",
    "DEVICE_UPDATE": "Cập nhật thiết bị quét",
    "DEVICE_DELETE": "Xóa thiết bị quét",
    "SETTINGS_UPDATE": "Cập nhật cài đặt hệ thống",
    "SYSTEM_SETTINGS": "Cài đặt hệ thống",
    # RFID Update Types
    "AUTO_REGISTER": "Tự động bổ sung",
    "AUTO_REPLACE": "Tự động thay thế",
    "ADMIN_UPDATE": "Quản trị cập nhật",
    "ADMIN_REPLACE": "Quản trị thay thế",
    "ADMIN_REMOVE": "Quản trị gỡ thẻ",
    "ADMIN_RESTORE": "Khôi phục thẻ",
    "ADMIN_RFID_UPDATE": "Quản trị cập nhật RFID",
    "GOOGLE_SHEETS_IMPORT": "Đồng bộ Google Sheets",
    "EXCEL_IMPORT": "Nhập từ Excel",
    # Activity & Session Status
    "DRAFT": "Nháp",
    "REGISTRATION_OPEN": "Đang mở đăng ký",
    "REGISTRATION_CLOSED": "Đã đóng đăng ký",
    "IN_PROGRESS": "Đang diễn ra",
    "PENDING_APPROVAL": "Chờ xét duyệt",
    "COMPLETED": "Hoàn thành",
    "CANCELLED": "Đã hủy",
    "ARCHIVED": "Đã lưu trữ",
    "OPEN": "Đang mở",
    "PAUSED": "Tạm dừng",
    "CLOSED": "Đã kết thúc",
    "SINGLE_ROUND": "Điểm danh 1 lượt",
    "FREE": "Điểm danh 1 lượt",
    "CHECK_IN_OUT": "Đầu ca & Cuối ca",
    "MISSING_CHECK_OUT": "Thiếu cuối ca (Ra)",
    "MISSING_CHECK_IN": "Thiếu đầu ca (Vào)",
    # Approval & Scan Status
    "PENDING": "Chờ duyệt",
    "APPROVED": "Đã duyệt",
    "REJECTED": "Từ chối",
    "REVOKED": "Đã thu hồi",
    "SUCCESS": "Thành công",
    "CONFLICT": "Xung đột",
    "RFID_REGISTERED": "Đã bổ sung thẻ",
    "RFID_REPLACED": "Đã thay thế thẻ",
    "RFID_CONFLICT": "Xung đột thẻ",
    "NOT_FOUND": "Không tìm thấy",
    "STUDENT_NOT_IN_DB": "Sinh viên chưa có trong hệ thống",
    "SESSION_NOT_FOUND": "Không tìm thấy buổi điểm danh",
    "ROUND_NOT_FOUND": "Không tìm thấy lượt điểm danh",
    "RECORDED": "Đã điểm danh",
    "DUPLICATE": "Đã điểm danh trước đó",
    "MANUAL": "Nhập thủ công",
    "REGISTERED": "Đã đăng ký",
    "WAITLISTED": "Danh sách chờ",
    "PRESENT": "Có mặt",
    "ABSENT": "Vắng",
    "UPCOMING": "Chưa diễn ra",
    # Scan Types
    "NFC": "Thẻ NFC",
    "QR": "Mã QR",
    "STUDENT_NO": "Nhập MSSV",
    # Device Types & Platforms
    "WEB_KIOSK": "Trạm quét Web",
    "MOBILE_HANDHELD": "Điện thoại",
    "DESKTOP_APP": "Ứng dụng máy tính",
    "LOCAL_BRIDGE": "Đầu đọc máy tính",
    "PC_BRIDGE": "Đầu đọc máy tính",
    "LOCAL": "Thiết bị nội bộ",
    "WEB": "Trình duyệt",
    "MOBILE_WEB": "Trình duyệt di động",
    "ANDROID": "Android",
    "WINDOWS": "Windows",
    "MACOS": "macOS",
    "LINUX": "Linux",
    # Audit Actions & Target Types
    "ADMIN_LOGIN": "Đăng nhập",
    "ADMIN_LOGOUT": "Đăng xuất",
    "ADMIN_CREATE": "Tạo tài khoản quản trị",
    "ADMIN_DELETE": "Xóa tài khoản quản trị",
    "ADMIN_UPDATE_ACCOUNT": "Cập nhật tài khoản quản trị",
    "ADMIN_PROFILE_UPDATE": "Cập nhật hồ sơ cá nhân",
    "ADMIN_CHANGE_PASSWORD": "Đổi mật khẩu",
    "RFID_UPDATE": "Cập nhật RFID",
    "RFID_REMOVE": "Gỡ thẻ RFID",
    "STUDENT": "Sinh viên",
    "ACTIVITY": "Hoạt động tình nguyện",
    "SESSION": "Buổi điểm danh",
    "DEVICE": "Thiết bị",
    "ADMIN": "Tài khoản quản trị",
    # Sources
    "DATABASE": "Cơ sở dữ liệu",
    "VINAID_API": "Hệ thống VinaID",
    "ADMIN_PANEL": "Trang quản trị",
    "EXCEL_DATA": "Dữ liệu Excel",
    "EXCEL_SHEET2": "Dữ liệu Excel",
    "ACTIVITY_APPROVAL": "Xét duyệt hoạt động",
    "ADMIN_MANUAL": "Quản trị thêm",
    "QR_DIRECT": "Mã QR",
    "QR_BASE64": "Mã QR",
    "QR_FIXED": "Mã QR cố định",
}


def vn_label(code: Optional[str]) -> str:
    if not code:
        return "—"
    raw = str(code).strip()
    return STATUS_LABELS.get(raw.upper(), STATUS_LABELS.get(raw, raw))


VN_ETHNICITIES: list[str] = [
    "Kinh", "Tày", "Thái", "Hoa", "Khơ-me", "Mường", "Nùng", "Hmông", "Dao", "Gia-rai",
    "Ngái", "Ê-đê", "Ba-na", "Xơ-đăng", "Sán Chay", "Cơ-ho", "Chăm", "Sán Dìu", "Hrê", "Mnông",
    "Ra-glai", "Xtiêng", "Bru-Vân Kiều", "Thổ", "Giáy", "Cơ-tu", "Gié-Triêng", "Mạ", "Khơ-mú", "Co",
    "Tà-ôi", "Chơ-ro", "Kháng", "Xinh-mun", "Hà Nhì", "Chu-ru", "Lào", "La Chí", "La Ha", "Phù Lá",
    "La Hủ", "Lự", "Lô Lô", "Chứt", "Mảng", "Pà Thẻn", "Cơ Lao", "Cống", "Bố Y", "Si La",
    "Pu Péo", "Brâu", "Ơ Đu", "Rơ-măm", "Người nước ngoài", "Khác",
]

HCMUE_ROLES: list[tuple[str, str, list[str]]] = [
    ("ADMIN", "Quản trị viên cao nhất", ["Quản trị hệ thống HCMUE"]),
    (
        "BAN_GIAM_HIEU",
        "Hội đồng Trường / Ban Giám hiệu",
        ["Hội đồng Trường", "Hiệu trưởng", "Các Phó Hiệu trưởng", "Hội đồng Khoa học và Đào tạo", "Hội đồng Thi đua khen thưởng"],
    ),
    (
        "DOAN_THE",
        "Đảng ủy / Đoàn thể",
        ["Đảng ủy", "Công đoàn", "Đoàn TNCS Hồ Chí Minh", "Hội Sinh viên Việt Nam", "Hội Cựu Chiến binh", "Hội Cựu Giáo chức", "Hội Cựu Người học"],
    ),
    (
        "PHONG_CHUC_NANG",
        "Phòng chức năng",
        [
            "Phòng Tổ chức - Hành chính",
            "Phòng Đào tạo",
            "Phòng Sau đại học",
            "Phòng Khảo thí và Đảm bảo chất lượng",
            "Phòng Khoa học Công nghệ và Môi trường - Tạp chí khoa học",
            "Phòng Hợp tác Quốc tế",
            "Phòng Công tác chính trị và Học sinh, sinh viên",
            "Phòng Quản trị - Thiết bị",
            "Phòng Kế hoạch - Tài chính",
            "Phòng Công nghệ Thông tin",
            "Phòng Thanh tra Đào tạo",
            "Trạm Y tế",
            "Thư viện",
            "Ký túc xá",
        ],
    ),
    (
        "KHOA_TO",
        "Khoa, Tổ trực thuộc",
        [
            "Khoa Toán - Tin học", "Khoa Công nghệ Thông tin", "Khoa Vật lý", "Khoa Hóa học",
            "Khoa Sinh học", "Khoa Ngữ văn", "Khoa Lịch sử", "Khoa Địa lý",
            "Khoa Tiếng Anh", "Khoa Tiếng Pháp", "Khoa Tiếng Nga", "Khoa Tiếng Trung",
            "Khoa Tiếng Nhật", "Khoa Tiếng Hàn Quốc", "Khoa Giáo dục Chính trị", "Khoa Tâm lý học",
            "Khoa Khoa học Giáo dục", "Khoa Giáo dục Tiểu học", "Khoa Giáo dục Mầm non",
            "Khoa Giáo dục Quốc phòng", "Khoa Giáo dục Đặc biệt", "Khoa Giáo dục Thể chất",
            "Tổ Giáo dục Nữ công",
        ],
    ),
    (
        "TRUONG_TRUNG_TAM_VIEN",
        "Trường, Trung tâm, Viện",
        [
            "Trường Trung học Thực hành",
            "Viện Nghiên cứu Giáo dục",
            "Trung tâm Giáo dục trẻ khuyết tật Thuận An",
            "Trung tâm Tiếng Pháp Châu Á - Thái Bình Dương",
            "Trung tâm Ngoại ngữ",
            "Trung tâm Tin học",
            "Trung tâm Bồi dưỡng văn hóa và Luyện thi đại học",
            "Trung tâm Hàn Quốc học",
            "Trung tâm Hợp tác và trao đổi văn hóa Việt - Nhật",
            "Trung tâm Phát triển Kỹ năng sư phạm",
            "Trung tâm Ứng dụng - Bồi dưỡng Tâm lý giáo dục",
            "Trung tâm Khảo thí",
            "Trung tâm Nghiên cứu và Ứng dụng Giáo dục STEM",
            "Trung tâm Nghiên cứu và Phát triển học liệu giáo dục",
            "Trung tâm Hỗ trợ Sinh viên và Phát triển khởi nghiệp",
            "Nhà xuất bản Đại học Sư phạm TP. Hồ Chí Minh",
            "Trung tâm Thể thao và giải trí",
        ],
    ),
    ("PHAN_HIEU", "Phân hiệu", ["Phân hiệu Long An", "Phân hiệu Gia Lai"]),
    ("NGHIEN_CUU_SINH", "Nghiên cứu sinh", ["Nghiên cứu sinh (Phòng Sau đại học)"]),
    ("HOC_VIEN_CAO_HOC", "Học viên cao học", ["Học viên cao học (Phòng Sau đại học)"]),
    ("SINH_VIEN", "Sinh viên", ["Sinh viên HCMUE"]),
]

ROLE_LABEL_MAP: dict[str, str] = {code: label for code, label, _ in HCMUE_ROLES}

ROOM_TIME_SLOTS: list[str] = [
    "06g30 - 09g00",
    "09g00 - 11g30",
    "06g30 - 11g00",
    "12g30 - 15g00",
    "15g00 - 17g00",
    "12g30 - 17g00",
    "17g40 - 21g00",
    "06g30 - 17g00",
]

_FACULTIES = HCMUE_ROLES[4][2][:-1]
ROOM_UNIT_OPTIONS: list[str] = (
    [
        "Đoàn TNCS Hồ Chí Minh Trường",
        "Hội Sinh viên Việt Nam Trường",
        "Đảng ủy",
        "Công đoàn",
        "Ban Giám hiệu",
    ]
    + HCMUE_ROLES[3][2]
    + HCMUE_ROLES[4][2]
    + [f"Đoàn TNCS Hồ Chí Minh {f}" for f in _FACULTIES]
    + HCMUE_ROLES[5][2]
    + ["Phân hiệu Long An", "Đoàn TNCS Hồ Chí Minh Phân hiệu Long An", "Phân hiệu Gia Lai", "Đoàn TNCS Hồ Chí Minh Phân hiệu Gia Lai"]
)


class ApiResult:
    def __init__(self, ok: bool, code: int, data: dict, message: str):
        self.ok = ok
        self.code = code
        self.data = data
        self.message = message


class ApiEvents(QObject):
    session_expired = pyqtSignal(str)


class UserSession:
    def __init__(self, raw: dict, is_student_only: bool = False):
        self.id = str(raw.get("id") or "")
        self.username = str(raw.get("username") or raw.get("studentNo") or "")
        self.full_name = str(raw.get("fullName") or self.username)
        self.role = str(raw.get("role") or ("SINH_VIEN" if is_student_only else "ADMIN"))
        self.department = str(raw.get("department") or "")
        self.cohort = str(raw.get("cohort") or "")
        self.staff_code = str(raw.get("staffCode") or "")
        self.position = str(raw.get("position") or "")
        self.email = str(raw.get("email") or "")
        self.phone = str(raw.get("phone") or "")
        if "mustChangePassword" in raw:
            self.must_change_password = bool(raw.get("mustChangePassword"))
        elif "hasCustomPassword" in raw:
            self.must_change_password = not bool(raw.get("hasCustomPassword"))
        else:
            self.must_change_password = False

        self.is_delegated = bool(raw.get("isDelegatedStudent")) or (
            not is_student_only and self.role.upper() == "SINH_VIEN"
        )
        self.is_student = is_student_only or self.is_delegated or self.role.upper() == "SINH_VIEN"
        perms = raw.get("permissions")
        self.permissions: dict[str, bool] = (
            {str(k): bool(v) for k, v in perms.items()} if isinstance(perms, dict) else {}
        )

    @property
    def is_super_admin(self) -> bool:
        return (not self.is_student) and (
            self.username.lower() == "admin"
            or self.role.upper() in ("ADMIN", "SUPER_ADMIN", "QUAN_TRI")
        )

    @property
    def is_real_admin(self) -> bool:
        return (not self.is_student) and (not self.is_delegated) and self.role.upper() != "SINH_VIEN"

    def has_perm(self, key: str) -> bool:
        if self.is_super_admin:
            return True
        return self.permissions.get(key, False)

    @property
    def can_view_students(self) -> bool:
        return self.is_real_admin and (
            self.is_super_admin or self.has_perm("canManageAttendance") or self.has_perm("canManageVolunteer")
        )

    @property
    def can_attendance(self) -> bool:
        return self.has_perm("canManageAttendance")

    @property
    def can_manage_attendance(self) -> bool:
        return self.can_attendance

    @property
    def can_volunteer(self) -> bool:
        return self.has_perm("canManageVolunteer")

    @property
    def can_create_activity(self) -> bool:
        return self.has_perm("canCreateActivity") or self.can_volunteer

    @property
    def can_rooms(self) -> bool:
        return self.is_super_admin or self.has_perm("canBookRoom") or self.has_perm("canManageRooms")

    @property
    def can_manage_rooms(self) -> bool:
        return (not self.is_student) and (self.is_super_admin or self.has_perm("canManageRooms"))


class ApiClient:
    """Thread-safe HTTP client using per-thread requests.Session + locked cookie snapshot."""

    def __init__(self):
        self.server_url = DEFAULT_SERVER
        self.events = ApiEvents()
        self._lock = threading.RLock()
        self._local = threading.local()
        self._cookies: dict[tuple[str, str, str], str] = {}
        self._last_saved_snapshot: str = ""
        self.session: Optional[UserSession] = None
        self.volunteer_lookup_enabled: bool = True
        self.saved_username: str = ""
        self.auth_generation: int = 0
        self._expired_notified_gen: int = -1
        self._load_state()

    def _get_thread_session(self) -> requests.Session:
        sess: Optional[requests.Session] = getattr(self._local, "http", None)
        if sess is None:
            sess = requests.Session()
            sess.headers.update({"Accept": "application/json", "User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
            self._local.http = sess
        # Sync canonical cookies into this thread's session
        with self._lock:
            sess.cookies.clear()
            for (name, domain, path), value in self._cookies.items():
                sess.cookies.set(name, value, domain=domain, path=path)
        return sess

    def _absorb_response_cookies(self, resp: requests.Response) -> None:
        if not resp.cookies and not resp.raw:
            return
        changed = False
        with self._lock:
            for c in resp.cookies:
                key = (c.name, c.domain or "", c.path or "/")
                if c.value is None or c.value == "" or (c.expires is not None and c.expires == 0):
                    if key in self._cookies:
                        del self._cookies[key]
                        changed = True
                else:
                    if self._cookies.get(key) != c.value:
                        self._cookies[key] = c.value
                        changed = True
            # Also handle Set-Cookie deletions that clear an existing cookie under another domain key
            for c in resp.cookies:
                if c.value == "" or (c.expires is not None and c.expires == 0):
                    to_del = [k for k in self._cookies if k[0] == c.name]
                    for k in to_del:
                        del self._cookies[k]
                        changed = True
        if changed:
            self.save_state()

    def _load_state(self) -> None:
        try:
            if not os.path.exists(SESSION_FILE):
                return
            with open(SESSION_FILE, "r", encoding="utf-8") as f:
                st = json.load(f)
            with self._lock:
                self.server_url = str(st.get("server_url") or DEFAULT_SERVER).rstrip("/")
                self.saved_username = str(st.get("username") or "")
                self._cookies.clear()
                for ck in st.get("cookies") or []:
                    name = ck.get("name")
                    val = ck.get("value")
                    if name and val:
                        self._cookies[(str(name), str(ck.get("domain") or ""), str(ck.get("path") or "/"))] = str(val)
                self._last_saved_snapshot = self._serialize_state_unlocked()
        except Exception:
            pass

    def _serialize_state_unlocked(self) -> str:
        cks = [
            {"name": name, "value": val, "domain": dom, "path": pth}
            for (name, dom, pth), val in sorted(self._cookies.items())
        ]
        return json.dumps(
            {
                "server_url": self.server_url,
                "username": self.saved_username,
                "cookies": cks,
            },
            ensure_ascii=False,
        )

    def save_state(self, force: bool = False) -> None:
        try:
            with self._lock:
                payload = self._serialize_state_unlocked()
                if not force and payload == self._last_saved_snapshot:
                    return
                self._last_saved_snapshot = payload
            parent_dir = os.path.dirname(SESSION_FILE) or os.path.expanduser("~")
            fd, tmp_path = tempfile.mkstemp(prefix=".hcmue_sess_", suffix=".tmp", dir=parent_dir)
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    f.write(payload)
                os.replace(tmp_path, SESSION_FILE)
            except Exception:
                try:
                    os.unlink(tmp_path)
                except Exception:
                    pass
        except Exception:
            pass

    def clear_cookies(self) -> None:
        with self._lock:
            self._cookies.clear()
            self.session = None
            self.auth_generation += 1
        self.save_state(force=True)

    def _is_auth_probe(self, path: str) -> bool:
        p = path.split("?", 1)[0]
        return any(p.startswith(prefix) for prefix in _AUTH_PROBE_PREFIXES)

    def _maybe_notify_401(self, path: str, status_code: int) -> None:
        if status_code != 401 or self._is_auth_probe(path):
            return
        clean_path = path.split("?", 1)[0]
        if clean_path.startswith("/students/photo/"):
            return
        should_emit = False
        with self._lock:
            if clean_path.startswith("/activities/public/") and self.session is not None and not self.session.is_student:
                return
            if self.session is not None and self._expired_notified_gen != self.auth_generation:
                self._expired_notified_gen = self.auth_generation
                should_emit = True
        if should_emit:
            self.events.session_expired.emit("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")

    def request(
        self,
        method: str,
        path: str,
        json_body: Optional[dict] = None,
        params: Optional[dict] = None,
        files: Optional[dict] = None,
        data: Optional[dict] = None,
        timeout: Optional[tuple[float, float] | float] = None,
    ) -> ApiResult:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        req_timeout = timeout if timeout is not None else ((8, 90) if files else (8, 25))
        try:
            http = self._get_thread_session()
            resp = http.request(
                method.upper(),
                url,
                json=json_body,
                params=params,
                files=files,
                data=data,
                timeout=req_timeout,
            )
            self._absorb_response_cookies(resp)
            self._maybe_notify_401(path, resp.status_code)
            try:
                body = resp.json()
                if not isinstance(body, dict):
                    body = {"data": body}
            except Exception:
                body = {"raw": resp.text}
            ok = resp.ok and body.get("success", True) is not False
            msg = str(body.get("message") or ("Thành công" if ok else f"Lỗi máy chủ ({resp.status_code})"))
            return ApiResult(ok, resp.status_code, body, msg)
        except requests.Timeout:
            return ApiResult(False, 0, {}, "Kết nối máy chủ quá thời gian chờ. Vui lòng thử lại.")
        except Exception as exc:
            return ApiResult(False, 0, {}, f"Không thể kết nối máy chủ: {exc}")

    def get(self, path: str, params: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("GET", path, params=params, timeout=timeout)

    def post(
        self,
        path: str,
        body: Optional[dict] = None,
        files: Optional[dict] = None,
        data: Optional[dict] = None,
        timeout=None,
    ) -> ApiResult:
        return self.request("POST", path, json_body=body, files=files, data=data, timeout=timeout)

    def patch(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("PATCH", path, json_body=body, timeout=timeout)

    def put(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("PUT", path, json_body=body, timeout=timeout)

    def delete(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("DELETE", path, json_body=body, timeout=timeout)

    def get_bytes(
        self,
        path: str,
        params: Optional[dict] = None,
        timeout: tuple[float, float] = (8, 45),
    ) -> Optional[bytes]:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        try:
            http = self._get_thread_session()
            resp = http.get(url, params=params, timeout=timeout)
            self._absorb_response_cookies(resp)
            self._maybe_notify_401(path, resp.status_code)
            return resp.content if resp.ok else None
        except Exception:
            return None

    def restore_session(self) -> Optional[UserSession]:
        start_gen = self.auth_generation
        r = self.get("/auth/me")
        if r.ok and isinstance(r.data.get("admin"), dict):
            with self._lock:
                if self.auth_generation != start_gen:
                    return self.session
                self.session = UserSession(r.data["admin"], is_student_only=False)
                self.auth_generation += 1
            self._refresh_lookup_flag()
            return self.session
        rs = self.get("/auth/student/me")
        if rs.ok and isinstance(rs.data.get("student"), dict):
            with self._lock:
                if self.auth_generation != start_gen:
                    return self.session
                self.session = UserSession(rs.data["student"], is_student_only=True)
                self.auth_generation += 1
            self._refresh_lookup_flag()
            return self.session
        with self._lock:
            if self.auth_generation == start_gen and self.session is None:
                self.session = None
        return None

    def login_unified(self, username: str, password: str) -> tuple[Optional[UserSession], str]:
        u = username.strip()
        r = self.post("/auth/login", {"username": u, "password": password})
        if r.ok and (isinstance(r.data.get("admin"), dict) or isinstance(r.data.get("student"), dict)):
            me = self.get("/auth/me")
            if me.ok and isinstance(me.data.get("admin"), dict):
                sess = UserSession(me.data["admin"], is_student_only=False)
            elif isinstance(r.data.get("admin"), dict):
                sess = UserSession(r.data["admin"], is_student_only=False)
            else:
                sess = UserSession(r.data["student"], is_student_only=True)
            with self._lock:
                self.session = sess
                self.saved_username = u
                self.auth_generation += 1
            self.save_state(force=True)
            self._refresh_lookup_flag()
            return self.session, "Đăng nhập thành công"

        if r.code in (403, 429):
            return None, r.message or "Tài khoản bị khóa hoặc thử quá nhiều lần"

        rs = self.post("/auth/student/login", {"studentNo": u, "password": password})
        if rs.ok and isinstance(rs.data.get("student"), dict):
            me_s = self.get("/auth/student/me")
            raw_stu = me_s.data["student"] if (me_s.ok and isinstance(me_s.data.get("student"), dict)) else rs.data["student"]
            with self._lock:
                self.session = UserSession(raw_stu, is_student_only=True)
                self.saved_username = u
                self.auth_generation += 1
            self.save_state(force=True)
            self._refresh_lookup_flag()
            return self.session, "Đăng nhập thành công"

        msg = rs.message if rs.code in (400, 401, 403, 429) else r.message
        return None, msg or "Tên đăng nhập hoặc mật khẩu không đúng"

    def logout(self) -> None:
        try:
            self.post("/auth/logout")
            self.post("/auth/student/logout")
        except Exception:
            pass
        self.clear_cookies()

    def _refresh_lookup_flag(self) -> None:
        try:
            r = self.get("/settings/volunteer-lookup")
            if r.ok and "enabled" in r.data:
                self.volunteer_lookup_enabled = bool(r.data.get("enabled", True))
        except Exception:
            pass


class _TaskSignals(QObject):
    """Parentless signal bridge so worker completion never crashes if the initiating widget was destroyed."""

    done = pyqtSignal(object)


_inflight_signals: set[_TaskSignals] = set()


class _ApiRunnable(QRunnable):
    def __init__(self, fn: Callable[[], Any], signals: _TaskSignals):
        super().__init__()
        self.setAutoDelete(True)
        self._fn = fn
        self._signals = signals

    def run(self) -> None:
        try:
            res = self._fn()
        except Exception as exc:
            res = ApiResult(False, 0, {}, str(exc))
        try:
            self._signals.done.emit(res)
        except RuntimeError:
            pass


def run_async(
    fn: Callable[[], Any],
    on_done: Callable[[Any], None],
    parent: Optional[QObject] = None,
    *,
    api: Optional[ApiClient] = None,
    guard_auth: bool = True,
) -> _TaskSignals:
    """Execute fn on QThreadPool.globalInstance() with weakref + sip.isdeleted + auth_generation safety."""
    sig = _TaskSignals()
    _inflight_signals.add(sig)

    parent_ref = weakref.ref(parent) if parent is not None else None
    tracked_api = api if api is not None else (getattr(parent, "api", None) if parent is not None else None)
    expected_gen = tracked_api.auth_generation if (guard_auth and isinstance(tracked_api, ApiClient)) else None

    def _deliver(result: Any) -> None:
        _inflight_signals.discard(sig)
        if parent_ref is not None:
            p = parent_ref()
            if p is None or sip.isdeleted(p):
                return
        if expected_gen is not None and isinstance(tracked_api, ApiClient):
            if tracked_api.auth_generation != expected_gen:
                return
        on_done(result)

    sig.done.connect(_deliver)
    QThreadPool.globalInstance().start(_ApiRunnable(fn, sig))
    return sig
