#!/usr/bin/env python3
"""
HCMUE Management System — 100% Native PyQt6 Full Desktop Suite (Installation-Only)
- Anti-Portable: enforces official installation via Windows Registry & installed.lock
- Role-Restricted: ONLY Admin & delegated users with permissions (blocks regular students)
- 100% Web Feature Parity (10 interactive native modules, zero web browser embedded)
© Copyright by Truong Minh Khiem
"""
import ctypes
import os
import sys
import time
from typing import Any

import requests
from PyQt6.QtCore import QEvent, Qt, QTimer
from PyQt6.QtGui import QFont, QIcon, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QDialog,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from core import (
    DEFAULT_SERVER,
    ApiWorker,
    NfcReaderThread,
    apply_light_theme,
    has_any_permission,
    resource_path,
    verify_official_installation,
)
from pages_admin import AccountsPage, DevicesPage, LogsPage, SettingsProfilePage
from pages_ops import AttendanceManagerPage, DashboardPage, RfidHistoryPage, StudentsPage
from pages_vol_rooms import ActivitiesPage, RoomsPage, VolunteerPage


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
            lbl_logo.setPixmap(QPixmap(logo_path).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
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
        self._workers: list[ApiWorker] = []
        self._qr_buf = ""
        self._qr_last = 0.0

        role = str(user_info.get("role", "")).upper()
        self.is_super = user_info.get("username") == "admin" or role in ("ADMIN", "SUPER_ADMIN")
        self.perms = user_info.get("permissions") or {}
        self.attendance_page: AttendanceManagerPage | None = None

        self.setWindowTitle("HCMUE Management System")
        self.resize(1280, 780)
        self._build_ui()
        QApplication.instance().installEventFilter(self)

        self.nfc_thread = NfcReaderThread(debounce_sec=3.0)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

        self.session_timer = QTimer(self)
        self.session_timer.timeout.connect(self._poll_sessions)
        self.session_timer.start(10000)

    def run_bg(self, fn, cb):
        w = ApiWorker(fn)
        w.done.connect(cb)
        self._workers.append(w)
        w.start()

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        main_lay = QHBoxLayout(central)
        main_lay.setContentsMargins(0, 0, 0, 0)
        main_lay.setSpacing(0)

        sidebar = QFrame()
        sidebar.setObjectName("sidebar")
        sidebar.setFixedWidth(240)
        sidebar.setStyleSheet("#sidebar { background: #ffffff; border-right: 1px solid #e2e8f0; }")
        sb_lay = QVBoxLayout(sidebar)
        sb_lay.setContentsMargins(14, 16, 14, 14)
        sb_lay.setSpacing(12)

        brand = QHBoxLayout()
        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            lbl_logo = QLabel()
            lbl_logo.setPixmap(QPixmap(logo_path).scaled(36, 36, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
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

        self.lbl_nfc = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc.setWordWrap(True)
        self.lbl_nfc.setStyleSheet("color: #64748b; font-size: 11px;")
        sb_lay.addWidget(self.lbl_nfc)

        lbl_copy = QLabel("© Copyright by Truong Minh Khiem")
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 10px;")
        sb_lay.addWidget(lbl_copy)
        main_lay.addWidget(sidebar)

        self.stack = QStackedWidget()
        self.pages: list[QWidget] = []

        def add_mod(label: str, page: QWidget):
            self.pages.append(page)
            self.nav_list.addItem(QListWidgetItem(label))
            self.stack.addWidget(page)

        add_mod("Tổng quan", DashboardPage(self))
        if self.is_super or self.perms.get("canManageAttendance"):
            self.attendance_page = AttendanceManagerPage(self)
            add_mod("Điểm danh & Buổi", self.attendance_page)
        if self.is_super or self.perms.get("canManageAttendance") or self.perms.get("canManageVolunteer"):
            add_mod("Danh sách sinh viên", StudentsPage(self))
        if self.is_super or self.perms.get("canManageAttendance"):
            add_mod("Lịch sử RFID", RfidHistoryPage(self))
        if self.is_super or self.perms.get("canCreateActivity") or self.perms.get("canManageVolunteer"):
            add_mod("Hoạt động tình nguyện", ActivitiesPage(self))
        if self.is_super or self.perms.get("canManageVolunteer"):
            add_mod("Kết quả tình nguyện", VolunteerPage(self))
        if self.is_super or self.perms.get("canBookRoom") or self.perms.get("canManageRooms"):
            add_mod("Đăng ký mượn phòng", RoomsPage(self))
        if self.is_super:
            add_mod("Quản lý thiết bị", DevicesPage(self))
            add_mod("Nhật ký hệ thống", LogsPage(self))
            add_mod("Quản lý tài khoản", AccountsPage(self))
        add_mod("Hồ sơ & Cài đặt", SettingsProfilePage(self))

        self.nav_list.currentRowChanged.connect(self._on_nav)
        self.nav_list.setCurrentRow(0)
        main_lay.addWidget(self.stack, 1)

    def _on_nav(self, idx: int):
        if 0 <= idx < len(self.pages):
            self.stack.setCurrentIndex(idx)
            page = self.pages[idx]
            if hasattr(page, "refresh"):
                page.refresh()

    def _poll_sessions(self):
        if self.attendance_page is not None:
            self.attendance_page.refresh_open_sessions()

    def _on_nfc_status(self, msg: str):
        color = "#059669" if "sẵn sàng" in msg.lower() else "#64748b"
        self.lbl_nfc.setText(f"● {msg}")
        self.lbl_nfc.setStyleSheet(f"color: {color}; font-size: 11px; font-weight: 600;")

    def _on_nfc_uid(self, uid: str):
        if self.attendance_page is not None:
            self.attendance_page.trigger_scan("NFC", uid)

    def eventFilter(self, obj, event):
        if event.type() == QEvent.Type.KeyPress and self.isActiveWindow() and self.attendance_page is not None:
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
                        self.attendance_page.trigger_scan("QR", code)
                        return True
                elif event.text() and event.text().isprintable():
                    self._qr_buf += event.text()
                    return True
        return super().eventFilter(obj, event)

    def closeEvent(self, event):
        if hasattr(self, "nfc_thread"):
            self.nfc_thread.stop()
        event.accept()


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
