#!/usr/bin/env python3
"""
HCMUE Management System — Installed Windows Desktop Application (Full Web + NFC)
- Installation-Only (Anti-Portable): verifies Windows Registry & install lock
- Role-Restricted: ONLY Admin & delegated users with permissions (blocks regular students)
© Copyright by Truong Minh Khiem
"""
import ctypes
import json
import os
import sys
import threading
import time
import uuid
import winreg

import requests
import webview
from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QFont, QIcon, QPalette, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QDialog,
    QFormLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QVBoxLayout,
)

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
    """Enforce installation-only execution (blocks portable/copied execution)."""
    if not getattr(sys, "frozen", False):
        return True  # Allow dev execution via python interpreter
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


def has_any_permission(perms) -> bool:
    if not isinstance(perms, dict):
        return False
    return any(v is True for v in perms.values())


class GateLoginDialog(QDialog):
    def __init__(self):
        super().__init__()
        self.server_url = DEFAULT_SERVER
        self.username = ""
        self.password = ""
        self.http_session = requests.Session()
        self.setWindowTitle("HCMUE Management System — Đăng nhập")
        self.setMinimumWidth(400)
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

        sub = QLabel("Dành cho Quản trị viên & Cán bộ / Sinh viên được cấp quyền")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setStyleSheet("color: #64748b; font-size: 11px;")
        layout.addWidget(sub)

        form = QFormLayout()
        self.user_input = QLineEdit()
        self.pass_input = QLineEdit()
        self.pass_input.setEchoMode(QLineEdit.EchoMode.Password)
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
            self.username = u
            self.password = p
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))


def start_background_nfc(http_session: requests.Session, server_url: str, stop_event: threading.Event):
    if not HAS_PYSCARD:
        return
    last_uid = ""
    last_ts = 0.0
    while not stop_event.is_set():
        try:
            rlist = pcsc_readers()
            if not rlist:
                time.sleep(1.0)
                continue
            conn = rlist[0].createConnection()
            try:
                conn.connect()
                data, sw1, sw2 = conn.transmit(APDU_GET_UID)
                if sw1 == 0x90 and sw2 == 0x00 and data:
                    uid = toHexString(data).replace(" ", "").upper()
                    now = time.time()
                    if uid and (uid != last_uid or now - last_ts >= 3.0):
                        last_uid = uid
                        last_ts = now
                        http_session.post(
                            f"{server_url}/api/scan/nfc",
                            json={"uid": uid, "platform": "WINDOWS_APP_NFC", "requestId": str(uuid.uuid4())},
                            timeout=10,
                        )
            except Exception:
                pass
            finally:
                try:
                    conn.disconnect()
                except Exception:
                    pass
        except Exception:
            time.sleep(1.0)
        time.sleep(0.25)


def main():
    if not verify_official_installation():
        ctypes.windll.user32.MessageBoxW(
            0,
            "Ứng dụng HCMUE Management System không hỗ trợ chạy Portable.\nVui lòng cài đặt thông qua bộ cài chính thức HCMUE-MS-Setup.exe.",
            "HCMUE Management System",
            0x10,
        )
        sys.exit(1)

    qt_app = QApplication(sys.argv)
    qt_app.setStyle("Fusion")
    pal = QPalette()
    pal.setColor(QPalette.ColorRole.Window, QColor("#f8fafc"))
    pal.setColor(QPalette.ColorRole.WindowText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Base, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.Text, QColor("#0f172a"))
    qt_app.setPalette(pal)
    logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if os.path.exists(logo_path):
        qt_app.setWindowIcon(QIcon(logo_path))

    dlg = GateLoginDialog()
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    stop_event = threading.Event()
    nfc_thread = threading.Thread(
        target=start_background_nfc,
        args=(dlg.http_session, dlg.server_url, stop_event),
        daemon=True,
    )
    nfc_thread.start()

    window = webview.create_window(
        "HCMUE Management System — © Copyright by Truong Minh Khiem",
        url=f"{dlg.server_url}/login",
        width=1280,
        height=820,
        min_size=(960, 640),
    )

    def on_loaded():
        # Auto-sign-in inside WebView using the already-verified admin/delegated credentials
        u_json = json.dumps(dlg.username)
        p_json = json.dumps(dlg.password)
        js = f"""
        (async () => {{
          if (window.location.pathname === '/login' || window.location.pathname === '/admin/login') {{
            const res = await fetch('/api/auth/login', {{
              method: 'POST',
              headers: {{ 'Content-Type': 'application/json' }},
              credentials: 'include',
              body: JSON.stringify({{ username: {u_json}, password: {p_json} }})
            }});
            if (res.ok) window.location.href = '/admin';
          }}
        }})();
        """
        try:
            window.evaluate_js(js)
        except Exception:
            pass

    window.events.loaded += on_loaded
    webview.start()
    stop_event.set()


if __name__ == "__main__":
    main()
