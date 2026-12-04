#!/usr/bin/env python3
"""
HCMUE Management System - Desktop Attendance Tool (PyQt6)
Hỗ trợ:
- Đăng nhập tài khoản Admin hoặc ghép nối thiết bị (Device Token)
- Chọn buổi điểm danh đang mở
- Quét thẻ NFC/RFID qua đầu đọc PC/SC (APDU FF CA 00 00 00)
- Quét QR / Barcode qua máy quét USB
- Điểm danh thủ công bằng MSSV
"""
import json
import os
import platform
import sys
import time
import uuid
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
    QMainWindow,
    QMessageBox,
    QPushButton,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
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
CONFIG_PATH = os.path.expanduser("~/.hcmue_attendance_desktop.json")
APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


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


def load_config() -> dict:
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"server_url": DEFAULT_SERVER}


def save_config(cfg: dict):
    try:
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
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
            self.reader_status.emit("Không có thư viện pyscard (chỉ dùng QR / MSSV)")
            return

        last_status = ""
        while self._running:
            try:
                rlist = pcsc_readers()
                if not rlist:
                    msg = "Chưa phát hiện đầu đọc NFC PC/SC"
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
                        if uid and (uid != self._last_uid or (now - self._last_ts) >= self.debounce_sec):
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
                msg = f"Lỗi đầu đọc NFC: {e}"
                if msg != last_status:
                    self.reader_status.emit(msg)
                    last_status = msg
                time.sleep(1.0)

            time.sleep(0.25)


class SessionsFetchWorker(QThread):
    loaded = pyqtSignal(list, str)

    def __init__(self, session: requests.Session, server_url: str, headers: dict):
        super().__init__()
        self.session = session
        self.server_url = server_url.rstrip("/")
        self.headers = headers

    def run(self):
        try:
            res = self.session.get(
                f"{self.server_url}/api/attendance/sessions?status=OPEN",
                headers=self.headers,
                timeout=8,
            )
            data = res.json()
            if res.ok and data.get("success"):
                self.loaded.emit(data.get("data", []), "")
            else:
                self.loaded.emit([], data.get("message") or f"HTTP {res.status_code}")
        except Exception as e:
            self.loaded.emit([], str(e))


class ScanWorker(QThread):
    finished = pyqtSignal(str, str, dict)

    def __init__(self, session: requests.Session, server_url: str, headers: dict, mode: str, value: str, session_id: Optional[str]):
        super().__init__()
        self.session = session
        self.server_url = server_url.rstrip("/")
        self.headers = headers
        self.mode = mode
        self.value = value
        self.session_id = session_id

    def run(self):
        try:
            payload: dict[str, Any] = {
                "platform": f"DESKTOP_PYQT6_{platform.system().upper()}",
                "requestId": str(uuid.uuid4()),
            }
            if self.session_id:
                payload["sessionId"] = self.session_id

            if self.mode == "NFC":
                endpoint = "/api/scan/nfc"
                payload["uid"] = self.value
            elif self.mode == "QR":
                endpoint = "/api/scan/qr"
                payload["qr"] = self.value
            else:
                endpoint = "/api/scan/student-no"
                payload["studentNo"] = self.value

            res = self.session.post(
                f"{self.server_url}{endpoint}",
                headers=self.headers,
                json=payload,
                timeout=12,
            )
            try:
                data = res.json()
            except Exception:
                data = {"success": False, "status": "ERROR", "message": f"HTTP {res.status_code}"}
            self.finished.emit(self.mode, self.value, data)
        except Exception as e:
            self.finished.emit(self.mode, self.value, {"success": False, "status": "ERROR", "message": f"Lỗi kết nối: {e}"})


class AuthDialog(QDialog):
    def __init__(self, cfg: dict, http_session: requests.Session, parent=None):
        super().__init__(parent)
        self.cfg = cfg
        self.http_session = http_session
        self.auth_info: dict[str, Any] = {}
        self.setWindowTitle("Đăng nhập — HCMUE Điểm danh")
        self.setMinimumWidth(420)
        self._build_ui()

    def _build_ui(self):
        layout = QVBoxLayout(self)
        layout.setSpacing(12)
        layout.setContentsMargins(24, 24, 24, 24)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo_lbl = QLabel()
            pix = QPixmap(logo_path).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            logo_lbl.setPixmap(pix)
            logo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
            layout.addWidget(logo_lbl)

        title = QLabel("HCMUE Management System")
        title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title.setStyleSheet("color: #0f172a;")
        layout.addWidget(title)

        server_row = QFormLayout()
        self.server_input = QLineEdit(self.cfg.get("server_url", DEFAULT_SERVER))
        server_row.addRow("Địa chỉ Server:", self.server_input)
        layout.addLayout(server_row)

        tabs = QTabWidget()

        # Tab 1: Admin Login
        admin_tab = QWidget()
        admin_form = QFormLayout(admin_tab)
        self.username_input = QLineEdit(self.cfg.get("last_username", "admin"))
        self.password_input = QLineEdit()
        self.password_input.setEchoMode(QLineEdit.EchoMode.Password)
        admin_form.addRow("Tên đăng nhập:", self.username_input)
        admin_form.addRow("Mật khẩu:", self.password_input)
        btn_admin = QPushButton("Đăng nhập Quản trị")
        btn_admin.setStyleSheet("background:#1e3a5f;color:white;padding:8px;border-radius:6px;font-weight:bold;")
        btn_admin.clicked.connect(self._do_admin_login)
        admin_form.addRow(btn_admin)
        tabs.addTab(admin_tab, "Tài khoản Quản trị")

        # Tab 2: Device Pairing
        pair_tab = QWidget()
        pair_form = QFormLayout(pair_tab)
        self.pair_code_input = QLineEdit()
        self.device_name_input = QLineEdit(f"Desktop PyQt6 ({platform.node()})")
        pair_form.addRow("Mã ghép nối (6 ký tự):", self.pair_code_input)
        pair_form.addRow("Tên thiết bị:", self.device_name_input)
        btn_pair = QPushButton("Ghép nối thiết bị")
        btn_pair.setStyleSheet("background:#0f766e;color:white;padding:8px;border-radius:6px;font-weight:bold;")
        btn_pair.clicked.connect(self._do_pair)
        pair_form.addRow(btn_pair)

        if self.cfg.get("device_token"):
            btn_use_saved = QPushButton(f"Dùng thiết bị đã lưu ({self.cfg.get('device_name', 'Device')})")
            btn_use_saved.setStyleSheet("background:#334155;color:white;padding:8px;border-radius:6px;")
            btn_use_saved.clicked.connect(self._use_saved_device)
            pair_form.addRow(btn_use_saved)

        tabs.addTab(pair_tab, "Ghép nối Thiết bị")
        layout.addWidget(tabs)

        lbl_copy = QLabel("© Copyright by Truong Minh Khiem")
        lbl_copy.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 11px; background: transparent; border: none; padding-top: 4px;")
        layout.addWidget(lbl_copy)

        self.password_input.returnPressed.connect(self._do_admin_login)

    def _do_admin_login(self):
        server = self.server_input.text().strip().rstrip("/")
        username = self.username_input.text().strip()
        password = self.password_input.text()
        if not server or not username or not password:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập đầy đủ Server, Tên đăng nhập và Mật khẩu.")
            return
        try:
            res = self.http_session.post(
                f"{server}/api/auth/login",
                json={"username": username, "password": password},
                timeout=12,
            )
            data = res.json()
            if not res.ok or not data.get("success") or data.get("accountType") != "ADMIN":
                QMessageBox.critical(self, "Đăng nhập thất bại", data.get("message") or "Tài khoản không có quyền quản trị")
                return
            self.cfg["server_url"] = server
            self.cfg["last_username"] = username
            save_config(self.cfg)
            self.auth_info = {
                "mode": "ADMIN",
                "server_url": server,
                "label": f"Admin: {data['admin']['fullName']} ({data['admin']['username']})",
                "headers": {},
            }
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))

    def _do_pair(self):
        server = self.server_input.text().strip().rstrip("/")
        code = self.pair_code_input.text().strip().upper()
        name = self.device_name_input.text().strip() or f"Desktop PyQt6 ({platform.node()})"
        if not server or not code:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập Server và Mã ghép nối.")
            return
        try:
            res = self.http_session.post(
                f"{server}/api/devices/pair",
                json={
                    "code": code,
                    "name": name,
                    "deviceType": "PC_BRIDGE",
                    "platform": f"PYQT6_{platform.system().upper()}",
                    "capabilities": {"nfc": HAS_PYSCARD, "qr": True, "manual": True},
                },
                timeout=12,
            )
            data = res.json()
            if not res.ok or not data.get("token"):
                QMessageBox.critical(self, "Ghép nối thất bại", data.get("message") or "Mã ghép nối không hợp lệ")
                return
            self.cfg["server_url"] = server
            self.cfg["device_token"] = data["token"]
            self.cfg["device_name"] = data.get("name", name)
            save_config(self.cfg)
            self.auth_info = {
                "mode": "DEVICE",
                "server_url": server,
                "label": f"Thiết bị: {self.cfg['device_name']}",
                "headers": {"x-device-token": data["token"]},
            }
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))

    def _use_saved_device(self):
        server = self.server_input.text().strip().rstrip("/")
        self.cfg["server_url"] = server
        save_config(self.cfg)
        self.auth_info = {
            "mode": "DEVICE",
            "server_url": server,
            "label": f"Thiết bị: {self.cfg.get('device_name', 'Device')}",
            "headers": {"x-device-token": self.cfg["device_token"]},
        }
        self.accept()


class AttendanceWindow(QMainWindow):
    def __init__(self, auth_info: dict, http_session: requests.Session):
        super().__init__()
        self.auth_info = auth_info
        self.http_session = http_session
        self.sessions_data: list[dict] = []
        self.workers: list[ScanWorker] = []
        self.count_ok = 0
        self.count_dup = 0
        self.count_err = 0

        self.setWindowTitle("HCMUE Management System — Điểm danh")
        self.resize(1040, 700)
        self._qr_buffer = ""
        self._qr_last_key_ts = 0.0
        self._build_ui()
        self._load_sessions()
        QApplication.instance().installEventFilter(self)
        QTimer.singleShot(200, self.qr_input.setFocus)

        # Auto-check open attendance sessions continuously every 10 seconds
        self.session_timer = QTimer(self)
        self.session_timer.timeout.connect(self._load_sessions)
        self.session_timer.start(10000)

        self.nfc_thread = NfcReaderThread(debounce_sec=3.0)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

    def _build_ui(self):
        # Unified clean light QSS using objectName selectors (never leaks borders onto child QLabels)
        central = QWidget()
        central.setObjectName("appCanvas")
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(20, 16, 20, 20)
        root.setSpacing(16)

        # Top Header Bar
        header = QFrame()
        header.setObjectName("headerCard")
        header.setStyleSheet("#headerCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        h_lay = QHBoxLayout(header)
        h_lay.setContentsMargins(18, 12, 18, 12)
        h_lay.setSpacing(12)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo_lbl = QLabel()
            pix = QPixmap(logo_path).scaled(36, 36, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            logo_lbl.setPixmap(pix)
            logo_lbl.setStyleSheet("background: transparent; border: none;")
            h_lay.addWidget(logo_lbl)

        title_box = QVBoxLayout()
        title_box.setSpacing(1)
        lbl_title = QLabel("HCMUE — Điểm danh")
        lbl_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        lbl_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        lbl_sub = QLabel(f"{self.auth_info['label']}  •  {self.auth_info['server_url']}")
        lbl_sub.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
        title_box.addWidget(lbl_title)
        title_box.addWidget(lbl_sub)
        h_lay.addLayout(title_box)

        h_lay.addStretch()

        self.lbl_qr_status = QLabel("● QR USB: Sẵn sàng")
        self.lbl_qr_status.setStyleSheet("color: #059669; font-size: 12px; font-weight: 600; background: transparent; border: none; padding: 0 8px;")
        h_lay.addWidget(self.lbl_qr_status)

        self.lbl_nfc = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc.setStyleSheet("color: #64748b; font-size: 12px; font-weight: 500; background: transparent; border: none; padding: 0 4px;")
        h_lay.addWidget(self.lbl_nfc)
        root.addWidget(header)

        # Main 2-column content area
        body = QHBoxLayout()
        body.setSpacing(16)

        # LEFT PANEL (390px) — Controls + Live Result + KPIs
        left_col = QVBoxLayout()
        left_col.setSpacing(14)

        # Card 1: Session & Scan Input
        ctrl_card = QFrame()
        ctrl_card.setObjectName("ctrlCard")
        ctrl_card.setFixedWidth(390)
        ctrl_card.setStyleSheet("#ctrlCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        c_lay = QVBoxLayout(ctrl_card)
        c_lay.setContentsMargins(18, 16, 18, 18)
        c_lay.setSpacing(12)

        sess_hdr = QHBoxLayout()
        lbl_s = QLabel("Buổi điểm danh")
        lbl_s.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_s.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_open_count = QLabel("Đang mở: 0 buổi")
        self.lbl_open_count.setStyleSheet("color: #059669; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        sess_hdr.addWidget(lbl_s)
        sess_hdr.addStretch()
        sess_hdr.addWidget(self.lbl_open_count)
        c_lay.addLayout(sess_hdr)

        sess_row = QHBoxLayout()
        sess_row.setSpacing(8)
        self.session_combo = QComboBox()
        self.session_combo.setMinimumHeight(36)
        btn_refresh = QPushButton("Làm mới")
        btn_refresh.setMinimumHeight(36)
        btn_refresh.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_refresh.clicked.connect(self._load_sessions)
        sess_row.addWidget(self.session_combo, 1)
        sess_row.addWidget(btn_refresh)
        c_lay.addLayout(sess_row)

        divider = QFrame()
        divider.setFixedHeight(1)
        divider.setStyleSheet("background: #f1f5f9; border: none;")
        c_lay.addWidget(divider)

        lbl_scan = QLabel("Quét QR / Nhập MSSV")
        lbl_scan.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_scan.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        c_lay.addWidget(lbl_scan)

        scan_row = QHBoxLayout()
        scan_row.setSpacing(8)
        self.qr_input = QLineEdit()
        self.qr_input.setPlaceholderText("Quét mã QR hoặc nhập MSSV...")
        self.qr_input.setMinimumHeight(40)
        self.qr_input.returnPressed.connect(self._scan_unified)
        btn_scan = QPushButton("Điểm danh")
        btn_scan.setMinimumHeight(40)
        btn_scan.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_scan.setStyleSheet(
            "QPushButton { background: #1e3a5f; color: #ffffff; border: none; border-radius: 8px; padding: 0 18px; font-weight: 600; }"
            "QPushButton:hover { background: #162d4a; }"
        )
        btn_scan.clicked.connect(self._scan_unified)
        scan_row.addWidget(self.qr_input, 1)
        scan_row.addWidget(btn_scan)
        c_lay.addLayout(scan_row)

        # Keep hidden reference for eventFilter compatibility
        self.mssv_input = self.qr_input

        left_col.addWidget(ctrl_card)

        # Card 2: Live Result Card (clean left accent bar, NO nested borders!)
        self.result_frame = QFrame()
        self.result_frame.setObjectName("resultCard")
        self.result_frame.setFixedWidth(390)
        self.result_frame.setStyleSheet(
            "#resultCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 12px; }"
        )
        r_lay = QVBoxLayout(self.result_frame)
        r_lay.setContentsMargins(18, 16, 18, 16)
        r_lay.setSpacing(6)

        self.lbl_result_badge = QLabel("SẴN SÀNG")
        self.lbl_result_badge.setStyleSheet("color: #64748b; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; background: transparent; border: none;")

        self.lbl_result_status = QLabel("Chờ quét thẻ NFC / mã QR")
        self.lbl_result_status.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        self.lbl_result_status.setWordWrap(True)
        self.lbl_result_status.setStyleSheet("color: #0f172a; background: transparent; border: none;")

        self.lbl_result_detail = QLabel("Chạm thẻ lên đầu đọc hoặc quét mã QR để ghi nhận.")
        self.lbl_result_detail.setWordWrap(True)
        self.lbl_result_detail.setStyleSheet("color: #64748b; font-size: 12px; background: transparent; border: none;")

        r_lay.addWidget(self.lbl_result_badge)
        r_lay.addWidget(self.lbl_result_status)
        r_lay.addWidget(self.lbl_result_detail)
        left_col.addWidget(self.result_frame)

        # Card 3: 3 Clean KPI mini cards
        kpi_row = QHBoxLayout()
        kpi_row.setSpacing(10)

        def make_kpi(label_text: str, color: str):
            card = QFrame()
            card.setObjectName("kpiCard")
            card.setStyleSheet("#kpiCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }")
            lay = QVBoxLayout(card)
            lay.setContentsMargins(12, 10, 12, 10)
            lay.setSpacing(2)
            val = QLabel("0")
            val.setFont(QFont("Segoe UI", 18, QFont.Weight.Bold))
            val.setStyleSheet(f"color: {color}; background: transparent; border: none;")
            lbl = QLabel(label_text)
            lbl.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
            lay.addWidget(val)
            lay.addWidget(lbl)
            return card, val

        c_ok, self.lbl_kpi_ok = make_kpi("Thành công", "#059669")
        c_dup, self.lbl_kpi_dup = make_kpi("Trùng lượt", "#d97706")
        c_err, self.lbl_kpi_err = make_kpi("Lỗi", "#dc2626")
        kpi_row.addWidget(c_ok)
        kpi_row.addWidget(c_dup)
        kpi_row.addWidget(c_err)
        left_col.addLayout(kpi_row)
        left_col.addStretch()

        body.addLayout(left_col)

        # RIGHT PANEL — Clean History Table Card
        table_card = QFrame()
        table_card.setObjectName("tableCard")
        table_card.setStyleSheet("#tableCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        t_lay = QVBoxLayout(table_card)
        t_lay.setContentsMargins(18, 16, 18, 16)
        t_lay.setSpacing(12)

        t_hdr = QHBoxLayout()
        lbl_hist = QLabel("Lịch sử điểm danh trong phiên")
        lbl_hist.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        lbl_hist.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        btn_clear = QPushButton("Xóa bảng tạm")
        btn_clear.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_clear.clicked.connect(self._clear_table)
        t_hdr.addWidget(lbl_hist)
        t_hdr.addStretch()
        t_hdr.addWidget(btn_clear)
        t_lay.addLayout(t_hdr)

        self.table = QTableWidget(0, 6)
        self.table.setHorizontalHeaderLabels(["Thời gian", "Loại", "MSSV / Mã", "Họ và tên", "Trạng thái", "Chi tiết"])
        self.table.verticalHeader().setVisible(False)
        self.table.verticalHeader().setDefaultSectionSize(38)
        self.table.setShowGrid(False)
        self.table.setStyleSheet(
            "QTableWidget { background: #ffffff; border: none; outline: none; }"
            "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 6px 8px; }"
            "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; font-size: 12px; }"
        )
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        self.table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.table.setSelectionBehavior(QTableWidget.SelectionBehavior.SelectRows)
        t_lay.addWidget(self.table, 1)

        body.addWidget(table_card, 1)
        root.addLayout(body, 1)

        footer = QLabel("© Copyright by Truong Minh Khiem")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94a3b8; font-size: 11px; background: transparent; border: none;")
        root.addWidget(footer)

    def _load_sessions(self):
        if getattr(self, "_sess_worker", None) and self._sess_worker.isRunning():
            return
        self._sess_worker = SessionsFetchWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
        )
        self._sess_worker.loaded.connect(self._on_sessions_loaded)
        self._sess_worker.start()

    def _on_sessions_loaded(self, sessions: list, err: str):
        if err:
            self.lbl_open_count.setText("Không thể kiểm tra buổi")
            self.lbl_open_count.setStyleSheet(
                "background: #fee2e2; color: #b91c1c; padding: 5px 10px; border-radius: 6px; font-weight: bold; font-size: 11px;"
            )
            return

        self.sessions_data = sessions
        count = len(sessions)
        now_str = datetime.now().strftime("%H:%M:%S")
        self.lbl_open_count.setText(f"Đang mở: {count} buổi (cập nhật {now_str})")
        if count > 0:
            self.lbl_open_count.setStyleSheet(
                "background: #dcfce7; color: #15803d; padding: 5px 10px; border-radius: 6px; font-weight: bold; font-size: 11px;"
            )
        else:
            self.lbl_open_count.setStyleSheet(
                "background: #f1f5f9; color: #475569; padding: 5px 10px; border-radius: 6px; font-weight: bold; font-size: 11px;"
            )

        current_id = self.session_combo.currentData()
        self.session_combo.blockSignals(True)
        self.session_combo.clear()
        self.session_combo.addItem("— Tự động theo buổi đang mở gần nhất —", None)
        restore_idx = 0
        for idx, s in enumerate(sessions, start=1):
            label = f"{s.get('name')} ({s.get('status')})"
            sid = s.get("id")
            self.session_combo.addItem(label, sid)
            if current_id and sid == current_id:
                restore_idx = idx
        self.session_combo.setCurrentIndex(restore_idx)
        self.session_combo.blockSignals(False)

    def _on_nfc_status(self, msg: str):
        is_ready = "sẵn sàng" in msg.lower()
        color = "#059669" if is_ready else "#64748b"
        self.lbl_nfc.setText(f"● {msg}")
        self.lbl_nfc.setStyleSheet(f"color: {color}; font-size: 12px; font-weight: 600; background: transparent; border: none; padding: 0 4px;")

    def _on_nfc_uid(self, uid: str):
        self._trigger_scan("NFC", uid)

    def _scan_unified(self):
        val = self.qr_input.text().strip()
        if not val:
            return
        self.qr_input.clear()
        # Auto-detect: pure MSSV (digits/dots, 8-14 chars) -> MSSV, otherwise QR payload
        cleaned = val.replace(".", "").replace(" ", "")
        if cleaned.isdigit() and 8 <= len(cleaned) <= 12:
            self._trigger_scan("MSSV", val)
        else:
            self._trigger_scan("QR", val)
        self.qr_input.setFocus()

    def eventFilter(self, obj, event):
        # Global USB HID QR/Barcode scanner capture when not typing in manual MSSV box
        if event.type() == QEvent.Type.KeyPress and self.isActiveWindow():
            fw = QApplication.focusWidget()
            if fw is not self.mssv_input and fw is not self.qr_input:
                key = event.key()
                now = time.time()
                if now - self._qr_last_key_ts > 0.5:
                    self._qr_buffer = ""
                self._qr_last_key_ts = now

                if key in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
                    code = self._qr_buffer.strip()
                    self._qr_buffer = ""
                    if len(code) >= 4:
                        self._trigger_scan("QR", code)
                        return True
                else:
                    ch = event.text()
                    if ch and ch.isprintable():
                        self._qr_buffer += ch
                        return True
        return super().eventFilter(obj, event)

    def _scan_qr(self):
        val = self.qr_input.text().strip()
        if not val:
            return
        self.qr_input.clear()
        self._trigger_scan("QR", val)
        self.qr_input.setFocus()

    def _scan_mssv(self):
        val = self.mssv_input.text().strip()
        if not val:
            return
        self.mssv_input.clear()
        self._trigger_scan("MSSV", val)

    def _trigger_scan(self, mode: str, value: str):
        session_id = self.session_combo.currentData()
        worker = ScanWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
            mode,
            value,
            session_id,
        )
        worker.finished.connect(self._on_scan_result)
        self.workers.append(worker)
        worker.start()

    def _on_scan_result(self, mode: str, raw_value: str, data: dict):
        status = str(data.get("status") or ("SUCCESS" if data.get("success") else "ERROR")).upper()
        message = str(data.get("message") or "")
        student = data.get("student") or {}
        full_name = student.get("fullName") or "—"
        student_no = student.get("studentNo") or raw_value
        dept = student.get("department") or ""
        cohort = student.get("cohort") or ""
        days = student.get("totalVolunteerDays")

        is_ok = status in ("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") or (
            data.get("success") is True and "DUPLICATE" not in status
        )
        is_dup = "DUPLICATE" in status

        if is_dup:
            self.count_dup += 1
            play_beep("warn")
            self.result_frame.setStyleSheet("#resultCard { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ ĐIỂM DANH TRƯỚC ĐÓ")
            self.lbl_result_badge.setStyleSheet("color: #d97706; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#d97706")
        elif is_ok:
            self.count_ok += 1
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #22c55e; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐIỂM DANH THÀNH CÔNG")
            self.lbl_result_badge.setStyleSheet("color: #059669; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#059669")
        else:
            self.count_err += 1
            play_beep("err")
            self.result_frame.setStyleSheet("#resultCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 12px; }")
            self.lbl_result_badge.setText(f"KHÔNG THÀNH CÔNG ({mode})")
            self.lbl_result_badge.setStyleSheet("color: #dc2626; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{raw_value}")
            badge_color = QColor("#dc2626")

        extra_parts = [p for p in [dept, f"Khóa {cohort}" if cohort else "", f"Ngày TN: {days}" if days is not None else ""] if p]
        detail = f"{message}" + (f"  •  {' • '.join(extra_parts)}" if extra_parts else "")
        self.lbl_result_detail.setText(detail)
        self.lbl_kpi_ok.setText(str(self.count_ok))
        self.lbl_kpi_dup.setText(str(self.count_dup))
        self.lbl_kpi_err.setText(str(self.count_err))

        # Prepend row to table
        self.table.insertRow(0)
        now_str = datetime.now().strftime("%H:%M:%S")
        vals = [now_str, mode, str(student_no), str(full_name), status, message]
        for col, text in enumerate(vals):
            item = QTableWidgetItem(text)
            if col == 4:
                item.setForeground(badge_color)
                f = item.font()
                f.setBold(True)
                item.setFont(f)
            self.table.setItem(0, col, item)

    def _clear_table(self):
        self.table.setRowCount(0)
        self.count_ok = 0
        self.count_dup = 0
        self.count_err = 0
        self.lbl_kpi_ok.setText("0")
        self.lbl_kpi_dup.setText("0")
        self.lbl_kpi_err.setText("0")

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
    pal.setColor(QPalette.ColorRole.AlternateBase, QColor("#f1f5f9"))
    pal.setColor(QPalette.ColorRole.ToolTipBase, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.ToolTipText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Text, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Button, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.ButtonText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.BrightText, QColor("#dc2626"))
    pal.setColor(QPalette.ColorRole.Highlight, QColor("#1e3a5f"))
    pal.setColor(QPalette.ColorRole.HighlightedText, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.PlaceholderText, QColor("#94a3b8"))
    app.setPalette(pal)
    app.setStyleSheet(
        """
        QMainWindow, QDialog, QWidget {
            background-color: #f8fafc;
            color: #0f172a;
            font-family: "Segoe UI";
        }
        QLineEdit, QComboBox {
            background-color: #ffffff;
            color: #0f172a;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 6px 10px;
        }
        QLineEdit:focus, QComboBox:focus {
            border: 1.5px solid #1e3a5f;
        }
        QTabWidget::pane {
            border: 1px solid #cbd5e1;
            border-radius: 8px;
            background: #ffffff;
        }
        QTabBar::tab {
            background: #e2e8f0;
            color: #334155;
            padding: 7px 14px;
            border-top-left-radius: 6px;
            border-top-right-radius: 6px;
            margin-right: 4px;
            font-weight: 600;
        }
        QTabBar::tab:selected {
            background: #1e3a5f;
            color: #ffffff;
        }
        QTableWidget {
            background-color: #ffffff;
            alternate-background-color: #f8fafc;
            color: #0f172a;
            gridline-color: #e2e8f0;
            border: 1px solid #cbd5e1;
            border-radius: 8px;
        }
        QHeaderView::section {
            background-color: #f1f5f9;
            color: #1e293b;
            padding: 6px;
            border: none;
            border-bottom: 1px solid #cbd5e1;
            font-weight: bold;
        }
        QPushButton {
            background-color: #ffffff;
            color: #0f172a;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            padding: 6px 12px;
        }
        QPushButton:hover {
            background-color: #f1f5f9;
        }
        """
    )


def main():
    app = QApplication(sys.argv)
    apply_light_theme(app)
    logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if os.path.exists(logo_path):
        app.setWindowIcon(QIcon(logo_path))
    cfg = load_config()
    http_session = requests.Session()

    dlg = AuthDialog(cfg, http_session)
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    win = AttendanceWindow(dlg.auth_info, http_session)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
