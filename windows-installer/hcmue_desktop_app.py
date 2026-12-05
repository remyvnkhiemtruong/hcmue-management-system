#!/usr/bin/env python3
"""
HCMUE Management System — Native PyQt6 Windows Desktop Application (Full Suite)
- 100% Native PyQt6 UI (no embedded web browser)
- Installation-Only (Anti-Portable): verifies Windows Registry & installed.lock
- Role-Restricted: ONLY Admin & delegated users (blocks regular students)
© Copyright by Truong Minh Khiem
"""
import ctypes
import os
import platform
import sys
import time
import uuid
import winreg
from datetime import datetime
from typing import Any, Optional

import requests
from PyQt6.QtCore import QEvent, Qt, QThread, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QIcon, QPalette, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QComboBox,
    QDialog,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QStackedWidget,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

try:
    import winsound
except ImportError:
    winsound = None

try:
    from smartcard.System import readers as pcsc_readers
    from smartcard.util import toHexString
    HAS_PYSCARD = True
except Exception:
    HAS_PYSCARD = False

DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
REG_PATH = r"Software\HCMUE-MS"
APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


def verify_official_installation() -> bool:
    if not getattr(sys, "frozen", False):
        return True
    try:
        exe_dir = os.path.normcase(os.path.abspath(os.path.dirname(sys.executable)))
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, REG_PATH) as key:
            install_dir, _ = winreg.QueryValueEx(key, "InstallDir")
            install_token, _ = winreg.QueryValueEx(key, "InstallToken")
        expected_dir = os.path.normcase(os.path.abspath(str(install_dir)))
        lock_file = os.path.join(expected_dir, "installed.lock")
        if exe_dir != expected_dir or not os.path.exists(lock_file):
            return False
        with open(lock_file, "r", encoding="utf-8") as f:
            file_token = f.read().strip()
        return bool(install_token) and file_token == str(install_token).strip()
    except Exception:
        return False


def has_any_permission(perms: Any) -> bool:
    if not isinstance(perms, dict):
        return False
    return any(v is True for v in perms.values())


def play_beep(kind: str):
    if not winsound:
        return
    try:
        if kind == "ok":
            winsound.Beep(1200, 110)
        elif kind == "warn":
            winsound.Beep(800, 140)
            winsound.Beep(800, 140)
        else:
            winsound.Beep(400, 260)
    except Exception:
        pass


class NfcReaderThread(QThread):
    uid_detected = pyqtSignal(str)
    reader_status = pyqtSignal(str)

    def __init__(self, debounce_sec: float = 3.0):
        super().__init__()
        self.debounce_sec = debounce_sec
        self._running = True
        self._last_uid = ""
        self._last_ts = 0.0

    def stop(self):
        self._running = False
        self.wait(1500)

    def run(self):
        if not HAS_PYSCARD:
            self.reader_status.emit("Không có thư viện pyscard")
            return
        last_status = ""
        while self._running:
            try:
                rlist = pcsc_readers()
                if not rlist:
                    msg = "Chưa phát hiện đầu đọc NFC"
                    if msg != last_status:
                        self.reader_status.emit(msg)
                        last_status = msg
                    time.sleep(1.0)
                    continue
                reader = rlist[0]
                msg = f"NFC sẵn sàng: {reader}"
                if msg != last_status:
                    self.reader_status.emit(msg)
                    last_status = msg
                conn = reader.createConnection()
                try:
                    conn.connect()
                    data, sw1, sw2 = conn.transmit(APDU_GET_UID)
                    if sw1 == 0x90 and sw2 == 0x00 and data:
                        uid = toHexString(data).replace(" ", "").upper()
                        now = time.time()
                        if uid and (uid != self._last_uid or now - self._last_ts >= self.debounce_sec):
                            self._last_uid = uid
                            self._last_ts = now
                            self.uid_detected.emit(uid)
                except Exception:
                    pass
                finally:
                    try:
                        conn.disconnect()
                    except Exception:
                        pass
            except Exception as e:
                msg = f"Lỗi NFC: {e}"
                if msg != last_status:
                    self.reader_status.emit(msg)
                    last_status = msg
                time.sleep(1.0)
            time.sleep(0.25)


class ApiWorker(QThread):
    done = pyqtSignal(object, str)

    def __init__(self, fn):
        super().__init__()
        self.fn = fn

    def run(self):
        try:
            res = self.fn()
            self.done.emit(res, "")
        except Exception as e:
            self.done.emit(None, str(e))


class LoginDialog(QDialog):
    def __init__(self):
        super().__init__()
        self.server_url = DEFAULT_SERVER
        self.http_session = requests.Session()
        self.user_info: dict[str, Any] = {}
        self.setWindowTitle("HCMUE Management System — Đăng nhập")
        self.setMinimumWidth(420)
        self._build_ui()

    def _build_ui(self):
        layout = QVBoxLayout(self)
        layout.setSpacing(12)
        layout.setContentsMargins(24, 24, 24, 20)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            lbl_logo = QLabel()
            pix = QPixmap(logo_path).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            lbl_logo.setPixmap(pix)
            lbl_logo.setAlignment(Qt.AlignmentFlag.AlignCenter)
            layout.addWidget(lbl_logo)

        title = QLabel("HCMUE Management System")
        title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(title)

        form = QFormLayout()
        self.server_input = QLineEdit(DEFAULT_SERVER)
        self.user_input = QLineEdit()
        self.pass_input = QLineEdit()
        self.pass_input.setEchoMode(QLineEdit.EchoMode.Password)
        form.addRow("Server:", self.server_input)
        form.addRow("Tên đăng nhập:", self.user_input)
        form.addRow("Mật khẩu:", self.pass_input)
        layout.addLayout(form)

        btn = QPushButton("Đăng nhập")
        btn.setStyleSheet("background:#1e3a5f;color:white;padding:9px;border-radius:8px;font-weight:bold;border:none;")
        btn.clicked.connect(self._do_login)
        layout.addWidget(btn)

        lbl_copy = QLabel("© Copyright by Truong Minh Khiem")
        lbl_copy.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 11px; padding-top: 4px;")
        layout.addWidget(lbl_copy)
        self.pass_input.returnPressed.connect(self._do_login)

    def _do_login(self):
        self.server_url = self.server_input.text().strip().rstrip("/") or DEFAULT_SERVER
        u = self.user_input.text().strip()
        p = self.pass_input.text()
        if not u or not p:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập Tên đăng nhập và Mật khẩu.")
            return
        try:
            res = self.http_session.post(f"{self.server_url}/api/auth/login", json={"username": u, "password": p}, timeout=12)
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.critical(self, "Đăng nhập thất bại", data.get("message") or "Tên đăng nhập hoặc mật khẩu không đúng")
                return
            is_admin = data.get("accountType") == "ADMIN"
            student_perms = (data.get("student") or {}).get("permissions")
            if not is_admin and not has_any_permission(student_perms):
                QMessageBox.warning(
                    self,
                    "Không có quyền truy cập",
                    "Chỉ Quản trị viên và người được cấp quyền mới được phép sử dụng ứng dụng Windows.\nSinh viên vui lòng sử dụng phiên bản Web.",
                )
                return
            me_res = self.http_session.get(f"{self.server_url}/api/auth/me", timeout=10).json()
            self.user_info = me_res.get("admin") or {
                "username": u,
                "fullName": (data.get("admin") or data.get("student") or {}).get("fullName", u),
                "role": data.get("role", "ADMIN"),
                "permissions": student_perms or {},
            }
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))


class HcmueDesktopApp(QMainWindow):
    def __init__(self, server_url: str, http_session: requests.Session, user_info: dict):
        super().__init__()
        self.server_url = server_url
        self.http = http_session
        self.user = user_info
        self.workers: list[QThread] = []
        self._qr_buf = ""
        self._qr_last = 0.0
        self.count_ok = self.count_dup = self.count_err = 0

        role = str(user_info.get("role", "")).upper()
        self.is_super = user_info.get("username") == "admin" or role in ("ADMIN", "SUPER_ADMIN")
        self.perms = user_info.get("permissions") or {}

        self.setWindowTitle("HCMUE Management System")
        self.resize(1240, 760)
        self._build_ui()
        QApplication.instance().installEventFilter(self)

        self.nfc_thread = NfcReaderThread(debounce_sec=3.0)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

        self.session_timer = QTimer(self)
        self.session_timer.timeout.connect(self._load_open_sessions)
        self.session_timer.start(10000)

        self._load_dashboard()
        self._load_open_sessions()

    def _run_bg(self, fn, cb):
        w = ApiWorker(fn)
        w.done.connect(cb)
        self.workers.append(w)
        w.start()

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        main_lay = QHBoxLayout(central)
        main_lay.setContentsMargins(0, 0, 0, 0)
        main_lay.setSpacing(0)

        # Sidebar
        sidebar = QFrame()
        sidebar.setObjectName("sidebar")
        sidebar.setFixedWidth(230)
        sidebar.setStyleSheet("#sidebar { background: #ffffff; border-right: 1px solid #e2e8f0; }")
        sb_lay = QVBoxLayout(sidebar)
        sb_lay.setContentsMargins(14, 16, 14, 14)
        sb_lay.setSpacing(12)

        brand = QHBoxLayout()
        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            lbl_logo = QLabel()
            lbl_logo.setPixmap(QPixmap(logo_path).scaled(34, 34, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
            brand.addWidget(lbl_logo)
        b_text = QVBoxLayout()
        lbl_b = QLabel("HCMUE MS")
        lbl_b.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        lbl_u = QLabel(self.user.get("fullName", ""))
        lbl_u.setStyleSheet("color: #64748b; font-size: 11px;")
        b_text.addWidget(lbl_b)
        b_text.addWidget(lbl_u)
        brand.addLayout(b_text)
        brand.addStretch()
        sb_lay.addLayout(brand)

        self.nav_list = QListWidget()
        self.nav_list.setStyleSheet(
            "QListWidget { border: none; background: transparent; outline: none; }"
            "QListWidget::item { padding: 10px 12px; border-radius: 8px; margin-bottom: 3px; font-weight: 600; color: #334155; }"
            "QListWidget::item:selected { background: #1e3a5f; color: #ffffff; }"
            "QListWidget::item:hover:!selected { background: #f1f5f9; }"
        )
        sb_lay.addWidget(self.nav_list, 1)

        self.lbl_nfc_side = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc_side.setWordWrap(True)
        self.lbl_nfc_side.setStyleSheet("color: #64748b; font-size: 11px;")
        sb_lay.addWidget(self.lbl_nfc_side)

        lbl_copy = QLabel("© Copyright by Truong Minh Khiem")
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 10px;")
        sb_lay.addWidget(lbl_copy)
        main_lay.addWidget(sidebar)

        # Right Stacked Pages
        self.stack = QStackedWidget()
        self.page_keys: list[str] = []

        def add_module(key: str, label: str, widget: QWidget):
            self.page_keys.append(key)
            self.nav_list.addItem(QListWidgetItem(label))
            self.stack.addWidget(widget)

        add_module("DASH", "Tổng quan", self._build_dashboard_page())
        if self.is_super or self.perms.get("canManageAttendance"):
            add_module("SCAN", "Điểm danh trực tiếp", self._build_attendance_page())
        if self.is_super or self.perms.get("canManageAttendance") or self.perms.get("canManageVolunteer"):
            add_module("STUDENTS", "Danh sách sinh viên", self._build_students_page())
        if self.is_super or self.perms.get("canCreateActivity") or self.perms.get("canManageVolunteer"):
            add_module("ACTIVITIES", "Hoạt động tình nguyện", self._build_activities_page())
        if self.is_super or self.perms.get("canManageVolunteer"):
            add_module("VOLUNTEER", "Kết quả tình nguyện", self._build_volunteer_page())
        if self.is_super or self.perms.get("canBookRoom") or self.perms.get("canManageRooms"):
            add_module("ROOMS", "Quản lý mượn phòng", self._build_rooms_page())

        self.nav_list.currentRowChanged.connect(self._on_nav_changed)
        self.nav_list.setCurrentRow(0)
        main_lay.addWidget(self.stack, 1)

    def _on_nav_changed(self, idx: int):
        if idx < 0 or idx >= len(self.page_keys):
            return
        self.stack.setCurrentIndex(idx)
        key = self.page_keys[idx]
        if key == "DASH":
            self._load_dashboard()
        elif key == "STUDENTS":
            self._load_students()
        elif key == "ACTIVITIES":
            self._load_activities()
        elif key == "VOLUNTEER":
            self._load_volunteer()
        elif key == "ROOMS":
            self._load_rooms()

    def _make_table(self, headers: list[str]) -> QTableWidget:
        t = QTableWidget(0, len(headers))
        t.setHorizontalHeaderLabels(headers)
        t.verticalHeader().setVisible(False)
        t.verticalHeader().setDefaultSectionSize(36)
        t.setShowGrid(False)
        t.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        t.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        t.setStyleSheet(
            "QTableWidget { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }"
            "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 6px; }"
            "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; }"
        )
        return t

    # --- PAGE 1: DASHBOARD ---
    def _build_dashboard_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(16)

        hdr = QHBoxLayout()
        t = QLabel("Tổng quan hệ thống")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn = QPushButton("Làm mới")
        btn.clicked.connect(self._load_dashboard)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(btn)
        lay.addLayout(hdr)

        grid = QHBoxLayout()
        grid.setSpacing(12)
        self.dash_kpis: dict[str, QLabel] = {}
        for k, label, color in [
            ("students", "Tổng sinh viên", "#1e3a5f"),
            ("rfid", "Đã liên kết RFID", "#059669"),
            ("days", "Tổng ngày tình nguyện", "#0284c7"),
            ("sessions", "Buổi điểm danh mở", "#d97706"),
        ]:
            card = QFrame()
            card.setObjectName("kpiCard")
            card.setStyleSheet("#kpiCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
            cl = QVBoxLayout(card)
            cl.setContentsMargins(16, 14, 16, 14)
            v = QLabel("—")
            v.setFont(QFont("Segoe UI", 22, QFont.Weight.Bold))
            v.setStyleSheet(f"color: {color}; border: none; background: transparent;")
            l = QLabel(label)
            l.setStyleSheet("color: #64748b; font-size: 12px; border: none; background: transparent;")
            cl.addWidget(v)
            cl.addWidget(l)
            grid.addWidget(card)
            self.dash_kpis[k] = v
        lay.addLayout(grid)
        lay.addStretch()
        return w

    def _load_dashboard(self):
        def fetch():
            d = self.http.get(f"{self.server_url}/api/dashboard", timeout=10).json()
            s = self.http.get(f"{self.server_url}/api/attendance/sessions?status=OPEN", timeout=10).json()
            return d, s
        def on_done(res, err):
            if err or not res:
                return
            d, s = res
            ov = d.get("overview") or d.get("data") or d
            self.dash_kpis["students"].setText(str(ov.get("totalStudents", "—")))
            self.dash_kpis["rfid"].setText(str(ov.get("studentsWithRfid", "—")))
            self.dash_kpis["days"].setText(str(ov.get("totalVolunteerDays", "—")))
            self.dash_kpis["sessions"].setText(str(len(s.get("data", []))))
        self._run_bg(fetch, on_done)

    # --- PAGE 2: LIVE ATTENDANCE ---
    def _build_attendance_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(14)

        top = QHBoxLayout()
        t = QLabel("Điểm danh trực tiếp (NFC / QR USB / MSSV)")
        t.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        self.lbl_open_count = QLabel("Đang mở: 0 buổi")
        self.lbl_open_count.setStyleSheet("color: #059669; font-weight: bold;")
        top.addWidget(t)
        top.addStretch()
        top.addWidget(self.lbl_open_count)
        lay.addLayout(top)

        row = QHBoxLayout()
        self.session_combo = QComboBox()
        self.session_combo.setMinimumHeight(36)
        self.scan_input = QLineEdit()
        self.scan_input.setPlaceholderText("Quét QR USB hoặc nhập MSSV...")
        self.scan_input.setMinimumHeight(36)
        self.scan_input.returnPressed.connect(self._scan_manual)
        btn_scan = QPushButton("Điểm danh")
        btn_scan.setMinimumHeight(36)
        btn_scan.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:0 16px;font-weight:bold;")
        btn_scan.clicked.connect(self._scan_manual)
        row.addWidget(self.session_combo, 1)
        row.addWidget(self.scan_input, 1)
        row.addWidget(btn_scan)
        lay.addLayout(row)

        self.result_card = QFrame()
        self.result_card.setObjectName("resCard")
        self.result_card.setStyleSheet("#resCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 10px; }")
        rl = QVBoxLayout(self.result_card)
        rl.setContentsMargins(16, 12, 16, 12)
        self.lbl_res_title = QLabel("Sẵn sàng quét thẻ NFC / mã QR / MSSV")
        self.lbl_res_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        self.lbl_res_title.setStyleSheet("border: none; background: transparent;")
        self.lbl_res_sub = QLabel("")
        self.lbl_res_sub.setStyleSheet("color: #64748b; font-size: 12px; border: none; background: transparent;")
        rl.addWidget(self.lbl_res_title)
        rl.addWidget(self.lbl_res_sub)
        lay.addWidget(self.result_card)

        self.scan_table = self._make_table(["Thời gian", "Loại", "MSSV / Mã", "Họ và tên", "Trạng thái", "Chi tiết"])
        lay.addWidget(self.scan_table, 1)
        return w

    def _load_open_sessions(self):
        if not hasattr(self, "session_combo"):
            return
        def fetch():
            return self.http.get(f"{self.server_url}/api/attendance/sessions?status=OPEN", timeout=8).json()
        def on_done(res, err):
            if err or not res:
                return
            sessions = res.get("data", [])
            now_str = datetime.now().strftime("%H:%M:%S")
            self.lbl_open_count.setText(f"Đang mở: {len(sessions)} buổi ({now_str})")
            cur = self.session_combo.currentData()
            self.session_combo.blockSignals(True)
            self.session_combo.clear()
            self.session_combo.addItem("— Tự động theo buổi mở gần nhất —", None)
            restore = 0
            for i, s in enumerate(sessions, 1):
                self.session_combo.addItem(f"{s.get('name')}", s.get("id"))
                if cur and s.get("id") == cur:
                    restore = i
            self.session_combo.setCurrentIndex(restore)
            self.session_combo.blockSignals(False)
        self._run_bg(fetch, on_done)

    def _on_nfc_status(self, msg: str):
        self.lbl_nfc_side.setText(f"● {msg}")

    def _on_nfc_uid(self, uid: str):
        self._trigger_scan("NFC", uid)

    def _scan_manual(self):
        val = self.scan_input.text().strip()
        if not val:
            return
        self.scan_input.clear()
        cleaned = val.replace(".", "").replace(" ", "")
        mode = "MSSV" if (cleaned.isdigit() and 8 <= len(cleaned) <= 12) else "QR"
        self._trigger_scan(mode, val)

    def _trigger_scan(self, mode: str, value: str):
        sid = self.session_combo.currentData() if hasattr(self, "session_combo") else None
        def do_post():
            payload: dict[str, Any] = {"platform": f"WIN_APP_{platform.system().upper()}", "requestId": str(uuid.uuid4())}
            if sid:
                payload["sessionId"] = sid
            if mode == "NFC":
                ep, payload["uid"] = "/api/scan/nfc", value
            elif mode == "QR":
                ep, payload["qr"] = "/api/scan/qr", value
            else:
                ep, payload["studentNo"] = "/api/scan/student-no", value
            return self.http.post(f"{self.server_url}{ep}", json=payload, timeout=12).json()

        def on_done(data, err):
            if err or not isinstance(data, dict):
                data = {"success": False, "status": "ERROR", "message": err or "Lỗi kết nối"}
            status = str(data.get("status") or ("SUCCESS" if data.get("success") else "ERROR")).upper()
            msg = str(data.get("message") or "")
            st = data.get("student") or {}
            fn = st.get("fullName") or "—"
            sno = st.get("studentNo") or value
            is_dup = "DUPLICATE" in status
            is_ok = not is_dup and (status in ("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") or data.get("success") is True)
            if is_dup:
                play_beep("warn")
                if hasattr(self, "result_card"):
                    self.result_card.setStyleSheet("#resCard { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 10px; }")
            elif is_ok:
                play_beep("ok")
                if hasattr(self, "result_card"):
                    self.result_card.setStyleSheet("#resCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #22c55e; border-radius: 10px; }")
            else:
                play_beep("err")
                if hasattr(self, "result_card"):
                    self.result_card.setStyleSheet("#resCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 10px; }")
            if hasattr(self, "lbl_res_title"):
                self.lbl_res_title.setText(f"{status} — {fn} ({sno})")
                self.lbl_res_sub.setText(msg)
                self.scan_table.insertRow(0)
                now_str = datetime.now().strftime("%H:%M:%S")
                for col, txt in enumerate([now_str, mode, str(sno), str(fn), status, msg]):
                    self.scan_table.setItem(0, col, QTableWidgetItem(txt))
        self._run_bg(do_post, on_done)

    def eventFilter(self, obj, event):
        if event.type() == QEvent.Type.KeyPress and self.isActiveWindow() and hasattr(self, "scan_input"):
            fw = QApplication.focusWidget()
            if not isinstance(fw, QLineEdit):
                now = time.time()
                if now - self._qr_last > 0.5:
                    self._qr_buf = ""
                self._qr_last = now
                if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
                    code = self._qr_buf.strip()
                    self._qr_buf = ""
                    if len(code) >= 4:
                        self._trigger_scan("QR", code)
                        return True
                elif event.text() and event.text().isprintable():
                    self._qr_buf += event.text()
                    return True
        return super().eventFilter(obj, event)

    # --- PAGE 3: STUDENTS ---
    def _build_students_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)
        row = QHBoxLayout()
        t = QLabel("Danh sách sinh viên")
        t.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        self.st_search = QLineEdit()
        self.st_search.setPlaceholderText("Tìm MSSV, Họ tên, RFID...")
        self.st_search.returnPressed.connect(self._load_students)
        btn = QPushButton("Tìm")
        btn.clicked.connect(self._load_students)
        row.addWidget(t)
        row.addStretch()
        row.addWidget(self.st_search)
        row.addWidget(btn)
        lay.addLayout(row)
        self.st_table = self._make_table(["MSSV", "Họ và tên", "Đơn vị", "Khóa", "RFID", "Ngày TN"])
        lay.addWidget(self.st_table, 1)
        return w

    def _load_students(self):
        q = self.st_search.text().strip()
        def fetch():
            return self.http.get(f"{self.server_url}/api/students", params={"page": 1, "limit": 50, "search": q}, timeout=10).json()
        def on_done(res, err):
            if err or not res:
                return
            rows = res.get("data", [])
            self.st_table.setRowCount(len(rows))
            for i, s in enumerate(rows):
                vals = [s.get("studentNo", ""), s.get("fullName", ""), s.get("department") or "—", s.get("cohort") or "—", s.get("rfid") or "—", str(s.get("totalVolunteerDays", 0))]
                for c, v in enumerate(vals):
                    self.st_table.setItem(i, c, QTableWidgetItem(v))
        self._run_bg(fetch, on_done)

    # --- PAGE 4: ACTIVITIES ---
    def _build_activities_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)
        row = QHBoxLayout()
        t = QLabel("Hoạt động tình nguyện")
        t.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        btn = QPushButton("Làm mới")
        btn.clicked.connect(self._load_activities)
        row.addWidget(t)
        row.addStretch()
        row.addWidget(btn)
        lay.addLayout(row)
        self.act_table = self._make_table(["Tên hoạt động", "Ngày", "Số ngày TN", "Trạng thái"])
        lay.addWidget(self.act_table, 1)
        return w

    def _load_activities(self):
        def fetch():
            return self.http.get(f"{self.server_url}/api/activities", timeout=10).json()
        def on_done(res, err):
            if err or not res:
                return
            rows = res.get("data", [])
            self.act_table.setRowCount(len(rows))
            for i, a in enumerate(rows):
                dt = str(a.get("activityDate") or "")[:10]
                for c, v in enumerate([a.get("name", ""), dt, str(a.get("volunteerDays", 1)), a.get("status", "")]):
                    self.act_table.setItem(i, c, QTableWidgetItem(v))
        self._run_bg(fetch, on_done)

    # --- PAGE 5: VOLUNTEER RECORDS ---
    def _build_volunteer_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)
        row = QHBoxLayout()
        t = QLabel("Kết quả & Ngày tình nguyện")
        t.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        self.vol_search = QLineEdit()
        self.vol_search.setPlaceholderText("Tìm MSSV, Họ tên, Hoạt động...")
        self.vol_search.returnPressed.connect(self._load_volunteer)
        btn = QPushButton("Tìm")
        btn.clicked.connect(self._load_volunteer)
        row.addWidget(t)
        row.addStretch()
        row.addWidget(self.vol_search)
        row.addWidget(btn)
        lay.addLayout(row)
        self.vol_table = self._make_table(["MSSV", "Họ và tên", "Hoạt động", "Ngày", "Số ngày TN"])
        lay.addWidget(self.vol_table, 1)
        return w

    def _load_volunteer(self):
        q = self.vol_search.text().strip()
        def fetch():
            return self.http.get(f"{self.server_url}/api/volunteer/records", params={"page": 1, "limit": 50, "search": q}, timeout=10).json()
        def on_done(res, err):
            if err or not res:
                return
            rows = res.get("data", [])
            self.vol_table.setRowCount(len(rows))
            for i, r in enumerate(rows):
                st = r.get("student") or {}
                dt = str(r.get("activityDate") or "")[:10]
                for c, v in enumerate([st.get("studentNo", ""), st.get("fullName", ""), r.get("activityName", ""), dt, str(r.get("volunteerDays", 0))]):
                    self.vol_table.setItem(i, c, QTableWidgetItem(v))
        self._run_bg(fetch, on_done)

    # --- PAGE 6: ROOM BOOKINGS ---
    def _build_rooms_page(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(12)
        row = QHBoxLayout()
        t = QLabel("Quản lý mượn phòng")
        t.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        btn = QPushButton("Làm mới")
        btn.clicked.connect(self._load_rooms)
        row.addWidget(t)
        row.addStretch()
        row.addWidget(btn)
        lay.addLayout(row)
        self.room_table = self._make_table(["Ngày", "Giờ", "Cơ sở", "Phòng", "Người phụ trách", "Trạng thái"])
        lay.addWidget(self.room_table, 1)
        return w

    def _load_rooms(self):
        def fetch():
            return self.http.get(f"{self.server_url}/api/rooms", timeout=10).json()
        def on_done(res, err):
            if err or not res:
                return
            rows = res.get("data", [])
            self.room_table.setRowCount(len(rows))
            for i, b in enumerate(rows):
                dt = str(b.get("bookingDate") or "")[:10]
                tm = f"{b.get('startTime', '')} - {b.get('endTime', '')}"
                for c, v in enumerate([dt, tm, b.get("campus", ""), b.get("roomName", ""), b.get("requester", ""), b.get("status", "")]):
                    self.room_table.setItem(i, c, QTableWidgetItem(v))
        self._run_bg(fetch, on_done)

    def closeEvent(self, event):
        if hasattr(self, "nfc_thread"):
            self.nfc_thread.stop()
        event.accept()


def apply_light_theme(app: QApplication):
    app.setStyle("Fusion")
    pal = QPalette()
    pal.setColor(QPalette.ColorRole.Window, QColor("#f8fafc"))
    pal.setColor(QPalette.ColorRole.WindowText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Base, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.Text, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Button, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.ButtonText, QColor("#0f172a"))
    app.setPalette(pal)
    app.setStyleSheet(
        """
        QMainWindow, QDialog, QWidget { background-color: #f8fafc; color: #0f172a; font-family: "Segoe UI"; }
        QLineEdit, QComboBox { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; }
        QPushButton { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; }
        QPushButton:hover { background: #f1f5f9; }
        """
    )


def main():
    if not verify_official_installation():
        ctypes.windll.user32.MessageBoxW(
            0,
            "Ứng dụng HCMUE Management System không hỗ trợ chạy Portable.\nVui lòng cài đặt thông qua bộ cài chính thức HCMUE-MS-Setup.exe.",
            "HCMUE Management System",
            0x10,
        )
        sys.exit(1)

    app = QApplication(sys.argv)
    apply_light_theme(app)
    logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if os.path.exists(logo_path):
        app.setWindowIcon(QIcon(logo_path))

    dlg = LoginDialog()
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    win = HcmueDesktopApp(dlg.server_url, dlg.http_session, dlg.user_info)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
