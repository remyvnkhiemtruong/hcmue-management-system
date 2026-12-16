import json
import os
import sys
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import requests
from PyQt6.QtCore import QThread, pyqtSignal

from . import APP_VERSION, DEFAULT_SERVER

VN_TZ = timezone(timedelta(hours=7))
SESSION_FILE = os.path.expanduser("~/.hcmue_desktop_session.json")


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    return os.path.join(base, rel_path)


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


STATUS_LABELS = {
    "REGISTRATION_OPEN": "Đang mở đăng ký",
    "IN_PROGRESS": "Đang diễn ra",
    "OPEN": "Đang mở",
    "CLOSED": "Đã kết thúc",
    "COMPLETED": "Hoàn thành",
    "DRAFT": "Nháp",
    "CANCELLED": "Đã hủy",
    "ARCHIVED": "Lưu trữ",
    "REGISTERED": "Đã đăng ký",
    "APPROVED": "Đã duyệt",
    "PENDING": "Chờ duyệt",
    "REJECTED": "Từ chối",
    "REVOKED": "Đã thu hồi",
    "PRESENT": "Có mặt",
    "ABSENT": "Vắng",
    "UPCOMING": "Chưa diễn ra",
    "CHECK_IN_OUT": "Đầu ca & Cuối ca",
    "SINGLE_ROUND": "Điểm danh 1 lượt",
    "AUTO_REGISTER": "Tự động gán thẻ",
    "AUTO_REPLACE": "Tự động đổi thẻ",
    "ADMIN_UPDATE": "Quản trị cập nhật",
    "ADMIN_REPLACE": "Quản trị thay thẻ",
    "ADMIN_REMOVE": "Quản trị gỡ thẻ",
}


def vn_label(code: Optional[str]) -> str:
    if not code:
        return "—"
    return STATUS_LABELS.get(str(code).upper(), str(code))


class ApiResult:
    def __init__(self, ok: bool, code: int, data: dict, message: str):
        self.ok = ok
        self.code = code
        self.data = data
        self.message = message


class UserSession:
    def __init__(self, raw: dict, is_student_only: bool = False):
        self.id = str(raw.get("id") or "")
        self.username = str(raw.get("username") or raw.get("studentNo") or "")
        self.full_name = str(raw.get("fullName") or self.username)
        self.role = str(raw.get("role") or ("SINH_VIEN" if is_student_only else "ADMIN"))
        self.department = str(raw.get("department") or "")
        self.cohort = str(raw.get("cohort") or "")
        self.is_delegated = bool(raw.get("isDelegatedStudent")) or (
            not is_student_only and self.role.upper() == "SINH_VIEN"
        )
        self.is_student = is_student_only or self.is_delegated or self.role.upper() == "SINH_VIEN"
        perms = raw.get("permissions")
        self.permissions: dict[str, bool] = {k: bool(v) for k, v in perms.items()} if isinstance(perms, dict) else {}

    @property
    def is_super_admin(self) -> bool:
        return (not self.is_student) and (
            self.username.lower() == "admin"
            or self.role.upper() in ("ADMIN", "SUPER_ADMIN", "QUAN_TRI")
        )

    @property
    def is_real_admin(self) -> bool:
        return self.is_super_admin or (not self.is_student)

    def has_perm(self, key: str) -> bool:
        if self.is_super_admin:
            return True
        return self.permissions.get(key, False)

    @property
    def can_view_students(self) -> bool:
        return (not self.is_student) and (
            self.is_super_admin or self.has_perm("canManageAttendance") or self.has_perm("canManageVolunteer")
        )

    @property
    def can_attendance(self) -> bool:
        return self.has_perm("canManageAttendance")

    @property
    def can_volunteer(self) -> bool:
        return self.has_perm("canManageVolunteer")

    @property
    def can_create_activity(self) -> bool:
        return self.has_perm("canCreateActivity") or self.can_volunteer

    @property
    def can_rooms(self) -> bool:
        return self.is_super_admin or self.has_perm("canBookRoom") or self.has_perm("canManageRooms") or self.is_student

    @property
    def can_manage_rooms(self) -> bool:
        return self.is_super_admin or self.has_perm("canManageRooms")


class ApiClient:
    def __init__(self):
        self.server_url = DEFAULT_SERVER
        self.http = requests.Session()
        self.http.headers.update({"Accept": "application/json", "User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
        self.session: Optional[UserSession] = None
        self.volunteer_lookup_enabled = True
        self.saved_username = ""
        self.dark_mode = False
        self._load_state()

    def _load_state(self):
        try:
            if os.path.exists(SESSION_FILE):
                with open(SESSION_FILE, "r", encoding="utf-8") as f:
                    st = json.load(f)
                self.server_url = str(st.get("server_url") or DEFAULT_SERVER).rstrip("/")
                self.saved_username = str(st.get("username") or "")
                self.dark_mode = bool(st.get("dark_mode", False))
                for ck in st.get("cookies") or []:
                    self.http.cookies.set(
                        ck["name"], ck["value"], domain=ck.get("domain", ""), path=ck.get("path", "/")
                    )
        except Exception:
            pass

    def save_state(self):
        try:
            cks = [
                {"name": c.name, "value": c.value, "domain": c.domain, "path": c.path}
                for c in self.http.cookies
            ]
            with open(SESSION_FILE, "w", encoding="utf-8") as f:
                json.dump(
                    {
                        "server_url": self.server_url,
                        "username": self.saved_username,
                        "dark_mode": self.dark_mode,
                        "cookies": cks,
                    },
                    f,
                )
        except Exception:
            pass

    def clear_cookies(self):
        self.http.cookies.clear()
        self.session = None
        self.save_state()

    def request(
        self,
        method: str,
        path: str,
        json_body: Optional[dict] = None,
        params: Optional[dict] = None,
        files: Optional[dict] = None,
        timeout: int = 25,
    ) -> ApiResult:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        try:
            resp = self.http.request(
                method.upper(), url, json=json_body, params=params, files=files, timeout=timeout
            )
            self.save_state()
            try:
                body = resp.json()
                if not isinstance(body, dict):
                    body = {"data": body}
            except Exception:
                body = {"raw": resp.text}
            ok = resp.ok and body.get("success", True) is not False
            msg = str(body.get("message") or ("Thành công" if ok else f"Lỗi máy chủ ({resp.status_code})"))
            return ApiResult(ok, resp.status_code, body, msg)
        except Exception as exc:
            return ApiResult(False, 0, {}, f"Không thể kết nối máy chủ: {exc}")

    def get(self, path: str, params: Optional[dict] = None) -> ApiResult:
        return self.request("GET", path, params=params)

    def post(self, path: str, body: Optional[dict] = None, files: Optional[dict] = None) -> ApiResult:
        return self.request("POST", path, json_body=body, files=files)

    def patch(self, path: str, body: Optional[dict] = None) -> ApiResult:
        return self.request("PATCH", path, json_body=body)

    def put(self, path: str, body: Optional[dict] = None) -> ApiResult:
        return self.request("PUT", path, json_body=body)

    def delete(self, path: str, body: Optional[dict] = None) -> ApiResult:
        return self.request("DELETE", path, json_body=body)

    def get_bytes(self, path: str, params: Optional[dict] = None) -> Optional[bytes]:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        try:
            resp = self.http.get(url, params=params, timeout=30)
            return resp.content if resp.ok else None
        except Exception:
            return None

    def restore_session(self) -> Optional[UserSession]:
        r = self.get("/auth/me")
        if r.ok and isinstance(r.data.get("admin"), dict):
            self.session = UserSession(r.data["admin"], is_student_only=False)
            self._refresh_lookup_flag()
            return self.session
        rs = self.get("/auth/student/me")
        if rs.ok and isinstance(rs.data.get("student"), dict):
            self.session = UserSession(rs.data["student"], is_student_only=True)
            self._refresh_lookup_flag()
            return self.session
        self.session = None
        return None

    def login_unified(self, username: str, password: str) -> tuple[Optional[UserSession], str]:
        u = username.strip()
        r = self.post("/auth/login", {"username": u, "password": password})
        if r.ok and isinstance(r.data.get("admin"), dict):
            self.session = UserSession(r.data["admin"], is_student_only=False)
            self.saved_username = u
            self.save_state()
            self._refresh_lookup_flag()
            return self.session, "Đăng nhập thành công"
        rs = self.post("/auth/student/login", {"studentNo": u, "password": password})
        if rs.ok and isinstance(rs.data.get("student"), dict):
            self.session = UserSession(rs.data["student"], is_student_only=True)
            self.saved_username = u
            self.save_state()
            self._refresh_lookup_flag()
            return self.session, "Đăng nhập thành công"
        msg = rs.message if rs.code in (400, 401, 403) else r.message
        return None, msg or "Sai tài khoản hoặc mật khẩu"

    def logout(self):
        try:
            self.post("/auth/logout")
            self.post("/auth/student/logout")
        except Exception:
            pass
        self.clear_cookies()

    def _refresh_lookup_flag(self):
        try:
            r = self.get("/settings/volunteer-lookup")
            if r.ok:
                self.volunteer_lookup_enabled = bool(r.data.get("enabled", True))
        except Exception:
            pass


class Worker(QThread):
    done = pyqtSignal(object)

    def __init__(self, fn: Callable[[], Any], parent=None):
        super().__init__(parent)
        self._fn = fn

    def run(self):
        try:
            res = self._fn()
        except Exception as exc:
            res = ApiResult(False, 0, {}, str(exc))
        self.done.emit(res)


_active_workers: list[Worker] = []


def run_async(fn: Callable[[], Any], on_done: Callable[[Any], None], parent=None) -> Worker:
    w = Worker(fn, parent)
    _active_workers.append(w)

    def _cleanup(result):
        if w in _active_workers:
            _active_workers.remove(w)
        on_done(result)

    w.done.connect(_cleanup)
    w.start()
    return w
