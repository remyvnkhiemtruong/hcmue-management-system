"""Thread-safe API client, session state, Vietnamese attendance formatters, and zero-crash QThreadPool async runner."""

from __future__ import annotations

import json
import os
import platform
import re
import sys
import tempfile
import threading
import time
import unicodedata
import weakref
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional
from urllib.parse import urlparse

import requests
from PyQt6 import sip
from PyQt6.QtCore import QObject, QRunnable, Qt, QThreadPool, pyqtSignal

from . import APP_VERSION, DEFAULT_SERVER

VN_TZ = timezone(timedelta(hours=7))
SESSION_FILE = os.path.expanduser("~/.hcmue_desktop_session.json")

UNAUTHORIZED_ATTENDANCE_MSG = (
    "Tài khoản này chưa được cấp quyền Điểm danh. "
    "Vui lòng dùng tài khoản được cấp quyền Điểm danh hoặc sử dụng phiên bản Web."
)

_AUTH_PROBE_PREFIXES = (
    "/auth/login",
    "/auth/me",
    "/auth/logout",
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


def _is_allowed_server_url(raw: str) -> bool:
    try:
        parsed = urlparse(raw.strip())
        if parsed.scheme == "https" and bool(parsed.netloc):
            return True
        if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1"):
            return True
    except Exception:
        pass
    return False


def friendly_error(exc: Exception) -> str:
    """Convert low-level network/TLS/OS exceptions into clean Vietnamese messages."""
    if isinstance(exc, requests.Timeout):
        return "Kết nối máy chủ quá thời gian chờ. Vui lòng kiểm tra mạng và thử lại."
    if isinstance(exc, requests.exceptions.SSLError):
        return "Lỗi chứng chỉ bảo mật (SSL/TLS) khi kết nối máy chủ. Kiểm tra lại ngày giờ hệ thống."
    if isinstance(exc, requests.exceptions.ConnectionError):
        raw = str(exc).lower()
        if "nameresolutionerror" in raw or "getaddrinfo" in raw or "failed to resolve" in raw:
            return "Không thể phân giải địa chỉ máy chủ. Vui lòng kiểm tra kết nối Internet."
        if "refused" in raw:
            return "Máy chủ từ chối kết nối. Vui lòng thử lại sau."
        return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra đường truyền mạng."
    if isinstance(exc, PermissionError):
        return "Không có quyền ghi tệp (tệp đang được mở ở chương trình khác hoặc thư mục bị khóa)."
    if isinstance(exc, OSError):
        return "Không thể đọc/ghi tệp trên máy tính. Vui lòng kiểm tra dung lượng ổ đĩa và quyền truy cập."
    return "Đã xảy ra lỗi khi kết nối máy chủ. Vui lòng thử lại."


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
    # Session & Round Status / Mode
    "OPEN": "Đang mở",
    "PAUSED": "Tạm dừng",
    "CLOSED": "Đã kết thúc",
    "ARCHIVED": "Đã lưu trữ",
    "DRAFT": "Bản nháp",
    "PENDING": "Chờ mở",
    "CANCELLED": "Đã hủy",
    "COMPLETED": "Hoàn thành",
    "SINGLE_ROUND": "Điểm danh 1 lượt",
    "FREE": "Điểm danh 1 lượt",
    "SINGLE": "Điểm danh 1 lượt",
    "CHECK_IN_OUT": "Đầu ca & Cuối ca",
    "MULTI_ROUND": "Nhiều lượt",
    "STANDARD": "Tiêu chuẩn",
    "CHECK_IN": "Đầu ca (Vào)",
    "CHECK_OUT": "Cuối ca (Ra)",
    "MISSING_CHECK_OUT": "Thiếu cuối ca (Ra)",
    "MISSING_CHECK_IN": "Thiếu đầu ca (Vào)",
    # Scan & Attendance Status
    "SUCCESS": "Thành công",
    "RECORDED": "Đã điểm danh",
    "MANUAL": "Nhập thủ công",
    "DUPLICATE": "Đã điểm danh trước đó",
    "RFID_REGISTERED": "Đã bổ sung thẻ",
    "RFID_REPLACED": "Đã thay thế thẻ",
    "RFID_CONFLICT": "Xung đột thẻ",
    "CONFLICT": "Xung đột",
    "ROUND_CLOSED": "Lượt điểm danh đã khóa",
    "SESSION_CLOSED": "Buổi điểm danh đã kết thúc",
    "NOT_REGISTERED": "Chưa đăng ký hoạt động",
    "NOT_FOUND": "Không tìm thấy",
    "STUDENT_NOT_IN_DB": "Sinh viên chưa có trong hệ thống",
    "SESSION_NOT_FOUND": "Không tìm thấy buổi điểm danh",
    "ROUND_NOT_FOUND": "Không tìm thấy lượt điểm danh",
    "INVALID_UID": "UID thẻ NFC không hợp lệ",
    # Scan Types & Import Sources
    "NFC": "Thẻ NFC",
    "QR": "Mã QR",
    "QR_CCCD": "Mã QR CCCD",
    "QR_DIRECT": "Mã QR",
    "QR_BASE64": "Mã QR",
    "QR_FIXED": "Mã QR cố định",
    "STUDENT_NO": "Nhập MSSV",
    "EXCEL_IMPORT": "Nhập từ Excel",
    "GOOGLE_SHEETS_IMPORT": "Nhập từ Google Sheets",
}


def vn_label(code: Optional[str]) -> str:
    if not code:
        return "—"
    raw = str(code).strip()
    return STATUS_LABELS.get(raw.upper(), STATUS_LABELS.get(raw, raw))


class ApiResult:
    def __init__(self, ok: bool, code: int, data: dict, message: str):
        self.ok = ok
        self.code = code
        self.data = data
        self.message = message


class ApiEvents(QObject):
    session_expired = pyqtSignal(str)


class UserSession:
    def __init__(self, raw: dict):
        self.username = str(raw.get("username") or raw.get("studentNo") or "")
        self.full_name = str(raw.get("fullName") or self.username)
        self.role = str(raw.get("role") or "ADMIN")
        self.position = str(raw.get("position") or "")
        self.must_change_password = bool(raw.get("mustChangePassword", False))

        self.is_delegated = bool(raw.get("isDelegatedStudent")) or self.role.upper() == "SINH_VIEN"
        self.is_student = self.is_delegated or self.role.upper() == "SINH_VIEN"
        perms = raw.get("permissions")
        self.permissions: dict[str, bool] = (
            {str(k): bool(v) for k, v in perms.items()} if isinstance(perms, dict) else {}
        )

    @property
    def is_super_admin(self) -> bool:
        return (not self.is_student) and (
            self.username == "admin"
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
    def can_manage_attendance(self) -> bool:
        return self.has_perm("canManageAttendance")

    @property
    def can_volunteer(self) -> bool:
        return self.has_perm("canManageVolunteer")

    @property
    def can_create_activity(self) -> bool:
        return self.has_perm("canCreateActivity") or self.can_volunteer


class ApiClient:
    """Thread-safe HTTP client using per-thread requests.Session + locked cookie snapshot."""

    def __init__(self):
        self.server_url = DEFAULT_SERVER
        self.events = ApiEvents()
        self._lock = threading.RLock()
        self._file_lock = threading.Lock()
        self._local = threading.local()
        # (name, domain, path) -> (value, secure)
        self._cookies: dict[tuple[str, str, str], tuple[str, bool]] = {}
        self._last_saved_snapshot: str = ""
        self.session: Optional[UserSession] = None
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
        with self._lock:
            sess.cookies.clear()
            for (name, domain, path), (value, is_secure) in self._cookies.items():
                sess.cookies.set(name, value, domain=domain, path=path, secure=is_secure)
        return sess

    def _absorb_response_cookies(self, resp: requests.Response, http: requests.Session, req_gen: int) -> None:
        if not resp.cookies and "set-cookie" not in {k.lower() for k in resp.headers.keys()}:
            return
        changed = False
        with self._lock:
            if self.auth_generation != req_gen:
                return
            rebuilt: dict[tuple[str, str, str], tuple[str, bool]] = {}
            for c in http.cookies:
                if c.is_expired():
                    continue
                if c.value is None or c.value == "":
                    continue
                key = (str(c.name), str(c.domain or ""), str(c.path or "/"))
                rebuilt[key] = (str(c.value), bool(c.secure))
            if rebuilt != self._cookies:
                self._cookies = rebuilt
                changed = True
        if changed:
            self.save_state()

    def _load_state(self) -> None:
        try:
            if not os.path.exists(SESSION_FILE):
                return
            with open(SESSION_FILE, "r", encoding="utf-8") as f:
                st = json.load(f)
            if not isinstance(st, dict):
                return
            raw_url = str(st.get("server_url") or DEFAULT_SERVER).rstrip("/")
            safe_url = raw_url if _is_allowed_server_url(raw_url) else DEFAULT_SERVER
            with self._lock:
                self.server_url = safe_url
                self.saved_username = str(st.get("username") or "")
                self._cookies.clear()
                for ck in st.get("cookies") or []:
                    if not isinstance(ck, dict):
                        continue
                    name = ck.get("name")
                    val = ck.get("value")
                    if name and val:
                        key = (str(name), str(ck.get("domain") or ""), str(ck.get("path") or "/"))
                        self._cookies[key] = (str(val), bool(ck.get("secure", safe_url.startswith("https://"))))
                self._last_saved_snapshot = self._serialize_state_unlocked()
        except Exception:
            pass

    def _serialize_state_unlocked(self) -> str:
        cks = [
            {"name": name, "value": val, "domain": dom, "path": pth, "secure": sec}
            for (name, dom, pth), (val, sec) in sorted(self._cookies.items())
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
        with self._file_lock:
            try:
                with self._lock:
                    payload = self._serialize_state_unlocked()
                    if not force and payload == self._last_saved_snapshot:
                        return
                parent_dir = os.path.dirname(SESSION_FILE) or os.path.expanduser("~")
                fd, tmp_path = tempfile.mkstemp(prefix=".hcmue_sess_", suffix=".tmp", dir=parent_dir)
                replaced = False
                try:
                    with os.fdopen(fd, "w", encoding="utf-8") as f:
                        f.write(payload)
                    for attempt in range(3):
                        try:
                            os.replace(tmp_path, SESSION_FILE)
                            replaced = True
                            break
                        except PermissionError:
                            if attempt < 2:
                                time.sleep(0.05 * (attempt + 1))
                finally:
                    if not replaced:
                        try:
                            os.unlink(tmp_path)
                        except Exception:
                            pass
                if replaced:
                    with self._lock:
                        self._last_saved_snapshot = payload
            except Exception:
                pass

    def clear_cookies(self) -> None:
        with self._lock:
            self._cookies.clear()
            self.session = None
            self.auth_generation += 1
        self.save_state(force=True)

    def revoke_and_clear_session(self) -> None:
        """Immediately wipe local cookies/session and best-effort revoke old cookies on server."""
        with self._lock:
            cookie_snapshot = dict(self._cookies)
            server_url = self.server_url
        self.clear_cookies()
        if not cookie_snapshot:
            return

        def _bg_revoke() -> None:
            try:
                with requests.Session() as s:
                    s.headers.update({"Accept": "application/json", "User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
                    for (name, domain, path), (value, is_secure) in cookie_snapshot.items():
                        s.cookies.set(name, value, domain=domain, path=path, secure=is_secure)
                    try:
                        s.post(f"{server_url}/api/auth/logout", timeout=(5, 8))
                    except Exception:
                        pass
            except Exception:
                pass

        threading.Thread(target=_bg_revoke, name="hcmue-revoke-session", daemon=True).start()

    def _is_auth_probe(self, path: str) -> bool:
        p = path.split("?", 1)[0]
        return any(p.startswith(prefix) for prefix in _AUTH_PROBE_PREFIXES)

    def _maybe_notify_401(self, path: str, status_code: int, req_gen: int) -> None:
        if status_code != 401 or self._is_auth_probe(path):
            return
        should_emit = False
        with self._lock:
            if (
                self.auth_generation == req_gen
                and self.session is not None
                and self._expired_notified_gen != self.auth_generation
            ):
                self._expired_notified_gen = self.auth_generation
                should_emit = True
        if should_emit:
            try:
                self.events.session_expired.emit("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.")
            except RuntimeError:
                pass

    def request(
        self,
        method: str,
        path: str,
        json_body: Optional[dict] = None,
        params: Optional[dict] = None,
        timeout: Optional[tuple[float, float] | float] = None,
    ) -> ApiResult:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        req_timeout = timeout if timeout is not None else (8, 25)
        with self._lock:
            req_gen = self.auth_generation
        try:
            http = self._get_thread_session()
            resp = http.request(
                method.upper(),
                url,
                json=json_body,
                params=params,
                timeout=req_timeout,
            )
            self._absorb_response_cookies(resp, http, req_gen)
            self._maybe_notify_401(path, resp.status_code, req_gen)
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
            return ApiResult(False, 0, {}, friendly_error(exc))

    def get(self, path: str, params: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("GET", path, params=params, timeout=timeout)

    def post(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("POST", path, json_body=body, timeout=timeout)

    def patch(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("PATCH", path, json_body=body, timeout=timeout)

    def delete(self, path: str, body: Optional[dict] = None, timeout=None) -> ApiResult:
        return self.request("DELETE", path, json_body=body, timeout=timeout)

    def get_bytes(
        self,
        path: str,
        params: Optional[dict] = None,
        timeout: tuple[float, float] = (8, 45),
    ) -> tuple[Optional[bytes], str]:
        url = path if path.startswith("http") else f"{self.server_url}/api{path}"
        with self._lock:
            req_gen = self.auth_generation
        try:
            http = self._get_thread_session()
            resp = http.get(url, params=params, timeout=timeout)
            self._absorb_response_cookies(resp, http, req_gen)
            self._maybe_notify_401(path, resp.status_code, req_gen)
            if resp.ok:
                return resp.content, ""
            err_msg = f"Không thể tải tệp (mã lỗi {resp.status_code})"
            try:
                body = resp.json()
                if isinstance(body, dict) and body.get("message"):
                    err_msg = str(body["message"])
            except Exception:
                pass
            return None, err_msg
        except Exception as exc:
            return None, friendly_error(exc)

    def restore_session(self) -> Optional[UserSession]:
        try:
            with self._lock:
                start_gen = self.auth_generation
            r = self.get("/auth/me")
            if r.ok and isinstance(r.data.get("admin"), dict):
                with self._lock:
                    if self.auth_generation != start_gen:
                        return self.session
                    self.session = UserSession(r.data["admin"])
                    self.auth_generation += 1
                return self.session
            with self._lock:
                if self.auth_generation == start_gen and self.session is None:
                    self.session = None
            return None
        except Exception:
            return None

    def login_unified(
        self,
        username: str,
        password: str,
        require_attendance: bool = True,
    ) -> tuple[Optional[UserSession], str]:
        """Authenticate Admin/Staff or Delegated Student via POST /auth/login -> GET /auth/me."""
        try:
            u = username.strip()
            self.clear_cookies()
            r = self.post("/auth/login", {"username": u, "password": password})
            if not r.ok:
                return None, r.message or "Tên đăng nhập hoặc mật khẩu không đúng"

            me = self.get("/auth/me")
            if me.ok and isinstance(me.data.get("admin"), dict):
                sess = UserSession(me.data["admin"])
            elif isinstance(r.data.get("admin"), dict):
                sess = UserSession(r.data["admin"])
            elif isinstance(r.data.get("student"), dict):
                stu_raw = dict(r.data["student"])
                stu_raw.setdefault("role", "SINH_VIEN")
                stu_raw.setdefault("isDelegatedStudent", True)
                sess = UserSession(stu_raw)
            else:
                self.revoke_and_clear_session()
                return None, "Máy chủ trả về dữ liệu phiên đăng nhập không hợp lệ."

            if require_attendance and not sess.can_manage_attendance:
                self.revoke_and_clear_session()
                return None, UNAUTHORIZED_ATTENDANCE_MSG

            with self._lock:
                self.session = sess
                self.saved_username = u
                self.auth_generation += 1
            self.save_state(force=True)
            return sess, "Đăng nhập thành công"
        except Exception as exc:
            return None, friendly_error(exc)

    def change_password(self, current_password: str, new_password: str) -> ApiResult:
        """Change password via POST /auth/change-password (supports both Admin/Staff & delegated accounts)."""
        sess = self.session
        res = self.post("/auth/change-password", {"currentPassword": current_password, "newPassword": new_password})
        if res.ok and sess is not None:
            sess.must_change_password = False
        return res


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
            res = ApiResult(False, 0, {}, friendly_error(exc))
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
        try:
            if parent_ref is not None:
                p = parent_ref()
                if p is None or sip.isdeleted(p):
                    return
            if expected_gen is not None and isinstance(tracked_api, ApiClient):
                if tracked_api.auth_generation != expected_gen:
                    return
            on_done(result)
        finally:
            _inflight_signals.discard(sig)
            if not sip.isdeleted(sig):
                sig.deleteLater()

    sig.done.connect(_deliver, Qt.ConnectionType.QueuedConnection)
    QThreadPool.globalInstance().start(_ApiRunnable(fn, sig))
    return sig
