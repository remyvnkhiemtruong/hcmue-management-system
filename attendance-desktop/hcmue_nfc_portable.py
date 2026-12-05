#!/usr/bin/env python3
"""
HCMUE Management System - Portable NFC Attendance Tool (NFC ONLY)
© Copyright by Truong Minh Khiem
"""
import base64
import hashlib
import json
import os
import platform
import socket
import struct
import sys
import threading
import time
import uuid
from datetime import datetime
from typing import Any, Optional

import requests
from PyQt6.QtCore import Qt, QThread, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QIcon, QPalette, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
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
CONFIG_PATH = os.path.expanduser("~/.hcmue_nfc_portable.json")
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


def has_any_permission(perms: Any) -> bool:
    if not isinstance(perms, dict):
        return False
    return any(v is True for v in perms.values())


WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


class LocalBrowserWsBridge:
    """Zero-dependency RFC 6455 WebSocket server on 127.0.0.1:8765 for PC browsers (ACR1252)."""

    def __init__(self, host: str = "127.0.0.1", port: int = 8765):
        self.host = host
        self.port = port
        self._clients: set[socket.socket] = set()
        self._lock = threading.Lock()
        self._server: Optional[socket.socket] = None
        self._running = False
        self._last_status: dict[str, Any] = {"type": "status", "ready": False, "reader": "", "message": "Đang khởi tạo..."}

    def start(self):
        if self._running:
            return
        self._running = True
        threading.Thread(target=self._serve, daemon=True).start()

    def stop(self):
        self._running = False
        try:
            if self._server:
                self._server.close()
        except Exception:
            pass
        with self._lock:
            for c in list(self._clients):
                try:
                    c.close()
                except Exception:
                    pass
            self._clients.clear()

    def _encode_frame(self, text: str) -> bytes:
        data = text.encode("utf-8")
        length = len(data)
        if length < 126:
            header = bytes([0x81, length])
        elif length < 65536:
            header = struct.pack("!BBH", 0x81, 126, length)
        else:
            header = struct.pack("!BBQ", 0x81, 127, length)
        return header + data

    def broadcast(self, payload: dict[str, Any]):
        if payload.get("type") == "status":
            self._last_status = payload
        frame = self._encode_frame(json.dumps(payload, ensure_ascii=False))
        dead = []
        with self._lock:
            for c in list(self._clients):
                try:
                    c.sendall(frame)
                except Exception:
                    dead.append(c)
            for c in dead:
                self._clients.discard(c)
                try:
                    c.close()
                except Exception:
                    pass

    def _serve(self):
        try:
            srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            srv.bind((self.host, self.port))
            srv.listen(16)
            srv.settimeout(1.0)
            self._server = srv
        except Exception:
            self._running = False
            return

        while self._running:
            try:
                conn, _ = srv.accept()
                threading.Thread(target=self._handle_client, args=(conn,), daemon=True).start()
            except socket.timeout:
                continue
            except Exception:
                break

    def _handle_client(self, conn: socket.socket):
        try:
            conn.settimeout(5.0)
            req = conn.recv(4096).decode("utf-8", errors="ignore")
            key = ""
            for line in req.splitlines():
                if line.lower().startswith("sec-websocket-key:"):
                    key = line.split(":", 1)[1].strip()
                    break
            if not key:
                conn.close()
                return
            accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode("ascii")).digest()).decode("ascii")
            resp = (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
            )
            conn.sendall(resp.encode("ascii"))
            with self._lock:
                self._clients.add(conn)
            try:
                conn.sendall(self._encode_frame(json.dumps(self._last_status, ensure_ascii=False)))
            except Exception:
                pass
            conn.settimeout(None)
            while self._running:
                chunk = conn.recv(1024)
                if not chunk:
                    break
                opcode = chunk[0] & 0x0F
                if opcode == 0x08:  # close
                    break
        except Exception:
            pass
        finally:
            with self._lock:
                self._clients.discard(conn)
            try:
                conn.close()
            except Exception:
                pass


class NfcReaderThread(QThread):
    uid_detected = pyqtSignal(str, str)
    reader_status = pyqtSignal(str, str, bool)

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
            self.reader_status.emit("Thiếu thư viện pyscard", "", False)
            return

        last_status = ""
        while self._running:
            try:
                rlist = pcsc_readers()
                if not rlist:
                    msg = "Chưa phát hiện đầu đọc NFC PC/SC"
                    if msg != last_status:
                        self.reader_status.emit(msg, "", False)
                        last_status = msg
                    time.sleep(1.0)
                    continue

                # Prioritize ACS ACR1252U PICC contactless reader if present
                acr_picc = [r for r in rlist if ("acr1252" in str(r).lower() or "arc1252" in str(r).lower()) and "picc" in str(r).lower()]
                acr_any = [r for r in rlist if "acr1252" in str(r).lower() or "arc1252" in str(r).lower()]
                reader = acr_picc[0] if acr_picc else (acr_any[0] if acr_any else rlist[0])
                reader_name = str(reader)
                msg = f"NFC sẵn sàng: {reader_name}"
                if msg != last_status:
                    self.reader_status.emit(msg, reader_name, True)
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
                            self.uid_detected.emit(uid, reader_name)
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
                    self.reader_status.emit(msg, "", False)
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


class SummaryFetchWorker(QThread):
    loaded = pyqtSignal(dict, list, str)

    def __init__(self, session: requests.Session, server_url: str, headers: dict, session_id: str):
        super().__init__()
        self.session = session
        self.server_url = server_url.rstrip("/")
        self.headers = headers
        self.session_id = session_id

    def run(self):
        try:
            res = self.session.get(
                f"{self.server_url}/api/attendance/sessions/{self.session_id}/summary",
                headers=self.headers,
                timeout=8,
            )
            data = res.json()
            if res.ok and data.get("success"):
                self.loaded.emit(data.get("stats") or {}, data.get("data") or [], "")
            else:
                self.loaded.emit({}, [], data.get("message") or f"HTTP {res.status_code}")
        except Exception as e:
            self.loaded.emit({}, [], str(e))


class NfcScanWorker(QThread):
    finished = pyqtSignal(str, dict)

    def __init__(
        self,
        session: requests.Session,
        server_url: str,
        headers: dict,
        uid: str,
        session_id: Optional[str],
        round_id: Optional[str] = None,
    ):
        super().__init__()
        self.session = session
        self.server_url = server_url.rstrip("/")
        self.headers = headers
        self.uid = uid
        self.session_id = session_id
        self.round_id = round_id

    def run(self):
        try:
            payload: dict[str, Any] = {
                "uid": self.uid,
                "platform": f"DESKTOP_NFC_{platform.system().upper()}",
                "requestId": str(uuid.uuid4()),
            }
            if self.session_id:
                payload["sessionId"] = self.session_id
            if self.round_id:
                payload["roundId"] = self.round_id

            res = self.session.post(
                f"{self.server_url}/api/scan/nfc",
                headers=self.headers,
                json=payload,
                timeout=12,
            )
            try:
                data = res.json()
            except Exception:
                data = {"success": False, "status": "ERROR", "message": f"HTTP {res.status_code}"}
            self.finished.emit(self.uid, data)
        except Exception as e:
            self.finished.emit(self.uid, {"success": False, "status": "ERROR", "message": f"Lỗi kết nối: {e}"})


class AuthDialog(QDialog):
    def __init__(self, cfg: dict, http_session: requests.Session, parent=None):
        super().__init__(parent)
        self.cfg = cfg
        self.http_session = http_session
        self.auth_info: dict[str, Any] = {}
        self.setWindowTitle("HCMUE — Điểm danh NFC")
        self.setMinimumWidth(420)
        self._build_ui()

    def _build_ui(self):
        layout = QVBoxLayout(self)
        layout.setSpacing(12)
        layout.setContentsMargins(24, 24, 24, 20)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo_lbl = QLabel()
            pix = QPixmap(logo_path).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            logo_lbl.setPixmap(pix)
            logo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
            layout.addWidget(logo_lbl)

        title = QLabel("HCMUE — Điểm danh NFC")
        title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(title)

        server_row = QFormLayout()
        self.server_input = QLineEdit(self.cfg.get("server_url", DEFAULT_SERVER))
        server_row.addRow("Server:", self.server_input)
        layout.addLayout(server_row)

        tabs = QTabWidget()

        admin_tab = QWidget()
        admin_form = QFormLayout(admin_tab)
        self.username_input = QLineEdit(self.cfg.get("last_username", "admin"))
        self.password_input = QLineEdit()
        self.password_input.setEchoMode(QLineEdit.EchoMode.Password)
        admin_form.addRow("Tên đăng nhập:", self.username_input)
        admin_form.addRow("Mật khẩu:", self.password_input)
        btn_admin = QPushButton("Đăng nhập")
        btn_admin.setStyleSheet("background:#1e3a5f;color:white;padding:8px;border-radius:6px;font-weight:bold;border:none;")
        btn_admin.clicked.connect(self._do_login)
        admin_form.addRow(btn_admin)
        tabs.addTab(admin_tab, "Tài khoản")

        pair_tab = QWidget()
        pair_form = QFormLayout(pair_tab)
        self.pair_code_input = QLineEdit()
        self.device_name_input = QLineEdit(f"NFC Portable ({platform.node()})")
        pair_form.addRow("Mã ghép nối:", self.pair_code_input)
        pair_form.addRow("Tên thiết bị:", self.device_name_input)
        btn_pair = QPushButton("Ghép nối")
        btn_pair.setStyleSheet("background:#0f766e;color:white;padding:8px;border-radius:6px;font-weight:bold;border:none;")
        btn_pair.clicked.connect(self._do_pair)
        pair_form.addRow(btn_pair)

        if self.cfg.get("device_token"):
            btn_saved = QPushButton(f"Dùng thiết bị đã lưu ({self.cfg.get('device_name', 'NFC')})")
            btn_saved.clicked.connect(self._use_saved)
            pair_form.addRow(btn_saved)

        tabs.addTab(pair_tab, "Ghép nối Thiết bị")
        layout.addWidget(tabs)

        btn_bridge = QPushButton("Chạy Cầu nối ACR1252 cho Trình duyệt Web PC (Không cần đăng nhập)")
        btn_bridge.setStyleSheet("background:#059669;color:white;padding:9px;border-radius:8px;font-weight:bold;border:none;")
        btn_bridge.clicked.connect(self._use_web_bridge)
        layout.addWidget(btn_bridge)

        lbl_copy = QLabel("© Copyright by Truong Minh Khiem")
        lbl_copy.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 11px;")
        layout.addWidget(lbl_copy)

        self.password_input.returnPressed.connect(self._do_login)

    def _do_login(self):
        server = self.server_input.text().strip().rstrip("/")
        username = self.username_input.text().strip()
        password = self.password_input.text()
        if not server or not username or not password:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập đầy đủ thông tin đăng nhập.")
            return
        try:
            res = self.http_session.post(f"{server}/api/auth/login", json={"username": username, "password": password}, timeout=12)
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.critical(self, "Đăng nhập thất bại", data.get("message") or "Sai thông tin đăng nhập")
                return
            is_admin = data.get("accountType") == "ADMIN"
            student_perms = (data.get("student") or {}).get("permissions")
            if not is_admin and not has_any_permission(student_perms):
                QMessageBox.warning(self, "Không có quyền", "Chỉ Quản trị viên và người được cấp quyền mới được sử dụng công cụ điểm danh NFC.")
                return
            self.cfg["server_url"] = server
            self.cfg["last_username"] = username
            save_config(self.cfg)
            display = (data.get("admin") or data.get("student") or {}).get("fullName") or username
            self.auth_info = {"mode": "ADMIN", "server_url": server, "label": f"{display} ({username})", "headers": {}}
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))

    def _do_pair(self):
        server = self.server_input.text().strip().rstrip("/")
        code = self.pair_code_input.text().strip().upper()
        name = self.device_name_input.text().strip() or f"NFC Portable ({platform.node()})"
        if not server or not code:
            return
        try:
            res = self.http_session.post(
                f"{server}/api/devices/pair",
                json={"code": code, "name": name, "deviceType": "PC_BRIDGE", "platform": "PORTABLE_NFC", "capabilities": {"nfc": True}},
                timeout=12,
            )
            data = res.json()
            if not res.ok or not data.get("token"):
                QMessageBox.critical(self, "Thất bại", data.get("message") or "Mã ghép nối không hợp lệ")
                return
            self.cfg["server_url"] = server
            self.cfg["device_token"] = data["token"]
            self.cfg["device_name"] = data.get("name", name)
            save_config(self.cfg)
            self.auth_info = {"mode": "DEVICE", "server_url": server, "label": f"Thiết bị: {self.cfg['device_name']}", "headers": {"x-device-token": data["token"]}}
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))

    def _use_saved(self):
        server = self.server_input.text().strip().rstrip("/")
        self.cfg["server_url"] = server
        save_config(self.cfg)
        self.auth_info = {"mode": "DEVICE", "server_url": server, "label": f"Thiết bị: {self.cfg.get('device_name', 'NFC')}", "headers": {"x-device-token": self.cfg["device_token"]}}
        self.accept()

    def _use_web_bridge(self):
        server = self.server_input.text().strip().rstrip("/") or DEFAULT_SERVER
        self.auth_info = {"mode": "WEB_BRIDGE", "server_url": server, "label": "Cầu nối ACR1252 -> Trình duyệt Web PC", "headers": {}}
        self.accept()


class NfcPortableWindow(QMainWindow):
    def __init__(self, auth_info: dict, http_session: requests.Session):
        super().__init__()
        self.auth_info = auth_info
        self.http_session = http_session
        self.workers: list[NfcScanWorker] = []
        self.sessions_data: list[dict] = []
        self.count_ok = 0
        self.count_dup = 0
        self.count_err = 0

        self.setWindowTitle("HCMUE — Điểm danh NFC")
        self.resize(1000, 660)
        self._build_ui()
        if self.auth_info.get("mode") == "WEB_BRIDGE":
            self.chk_web_bridge.setChecked(True)
            self.chk_web_only.setChecked(True)
            self.lbl_open_count.setText("Chế độ Cầu nối Web PC (ws://127.0.0.1:8765)")
            self.session_combo.addItem("— Điều khiển trực tiếp trên Trình duyệt Web —", None)
            self.round_combo.addItem("— Chọn lượt Vào/Ra trên Trình duyệt Web —", None)
        else:
            self._load_sessions()
            self.session_timer = QTimer(self)
            self.session_timer.timeout.connect(self._load_sessions)
            self.session_timer.start(10000)

        self.ws_bridge = LocalBrowserWsBridge()
        self.ws_bridge.start()

        self.nfc_thread = NfcReaderThread(debounce_sec=3.0)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(20, 16, 20, 14)
        root.setSpacing(14)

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
        lbl_title = QLabel("HCMUE — Điểm danh NFC")
        lbl_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        lbl_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        lbl_sub = QLabel(f"{self.auth_info['label']}  •  {self.auth_info['server_url']}")
        lbl_sub.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
        title_box.addWidget(lbl_title)
        title_box.addWidget(lbl_sub)
        h_lay.addLayout(title_box)
        h_lay.addStretch()

        self.lbl_nfc = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc.setStyleSheet("color: #64748b; font-size: 12px; font-weight: 600; background: transparent; border: none;")
        h_lay.addWidget(self.lbl_nfc)
        root.addWidget(header)

        body = QHBoxLayout()
        body.setSpacing(16)

        left_col = QVBoxLayout()
        left_col.setSpacing(14)

        ctrl_card = QFrame()
        ctrl_card.setObjectName("ctrlCard")
        ctrl_card.setFixedWidth(370)
        ctrl_card.setStyleSheet("#ctrlCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        c_lay = QVBoxLayout(ctrl_card)
        c_lay.setContentsMargins(18, 16, 18, 16)
        c_lay.setSpacing(10)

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
        self.session_combo = QComboBox()
        self.session_combo.setMinimumHeight(36)
        self.session_combo.currentIndexChanged.connect(self._update_rounds_combo)
        btn_refresh = QPushButton("Làm mới")
        btn_refresh.setMinimumHeight(36)
        btn_refresh.clicked.connect(self._load_sessions)
        sess_row.addWidget(self.session_combo, 1)
        sess_row.addWidget(btn_refresh)
        c_lay.addLayout(sess_row)

        lbl_r = QLabel("Lượt điểm danh (Đầu ca / Cuối ca)")
        lbl_r.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_r.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        c_lay.addWidget(lbl_r)

        round_btns = QHBoxLayout()
        round_btns.setSpacing(8)
        self.btn_round_in = QPushButton("Đầu ca (Check-in)")
        self.btn_round_in.setMinimumHeight(36)
        self.btn_round_in.clicked.connect(lambda: self._select_round_kind("IN"))
        self.btn_round_out = QPushButton("Cuối ca (Check-out)")
        self.btn_round_out.setMinimumHeight(36)
        self.btn_round_out.clicked.connect(lambda: self._select_round_kind("OUT"))
        round_btns.addWidget(self.btn_round_in, 1)
        round_btns.addWidget(self.btn_round_out, 1)
        c_lay.addLayout(round_btns)

        self.round_combo = QComboBox()
        self.round_combo.setMinimumHeight(34)
        self.round_combo.currentIndexChanged.connect(self._sync_round_buttons)
        c_lay.addWidget(self.round_combo)

        self.chk_web_bridge = QCheckBox("Chuyển tiếp ACR1252 lên trình duyệt Web PC")
        self.chk_web_bridge.setChecked(True)
        self.chk_web_bridge.setStyleSheet("color: #334155; font-size: 11px;")
        self.chk_web_only = QCheckBox("Chỉ quét trên trình duyệt (không tự gửi từ app)")
        self.chk_web_only.setChecked(False)
        self.chk_web_only.setStyleSheet("color: #64748b; font-size: 11px;")
        c_lay.addWidget(self.chk_web_bridge)
        c_lay.addWidget(self.chk_web_only)
        left_col.addWidget(ctrl_card)

        self.result_frame = QFrame()
        self.result_frame.setObjectName("resultCard")
        self.result_frame.setFixedWidth(370)
        self.result_frame.setStyleSheet("#resultCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 12px; }")
        r_lay = QVBoxLayout(self.result_frame)
        r_lay.setContentsMargins(18, 16, 18, 16)
        r_lay.setSpacing(6)

        self.lbl_result_badge = QLabel("CHẾ ĐỘ QUÉT THẺ NFC")
        self.lbl_result_badge.setStyleSheet("color: #64748b; font-size: 11px; font-weight: 700; background: transparent; border: none;")
        self.lbl_result_status = QLabel("Chờ chạm thẻ sinh viên...")
        self.lbl_result_status.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        self.lbl_result_status.setWordWrap(True)
        self.lbl_result_status.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_result_detail = QLabel("Đặt thẻ NFC lên đầu đọc PC/SC để ghi nhận điểm danh.")
        self.lbl_result_detail.setWordWrap(True)
        self.lbl_result_detail.setStyleSheet("color: #64748b; font-size: 12px; background: transparent; border: none;")
        r_lay.addWidget(self.lbl_result_badge)
        r_lay.addWidget(self.lbl_result_status)
        r_lay.addWidget(self.lbl_result_detail)
        left_col.addWidget(self.result_frame)

        kpi_row = QHBoxLayout()
        kpi_row.setSpacing(10)

        def make_kpi(label_text: str, color: str):
            card = QFrame()
            card.setObjectName("kpiCard")
            card.setStyleSheet("#kpiCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }")
            lay = QVBoxLayout(card)
            lay.setContentsMargins(12, 10, 12, 10)
            val = QLabel("0")
            val.setFont(QFont("Segoe UI", 18, QFont.Weight.Bold))
            val.setStyleSheet(f"color: {color}; background: transparent; border: none;")
            lbl = QLabel(label_text)
            lbl.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
            lay.addWidget(val)
            lay.addWidget(lbl)
            return card, val

        c_in, self.lbl_kpi_in = make_kpi("Đầu ca", "#1e3a5f")
        c_out, self.lbl_kpi_out = make_kpi("Cuối ca", "#4f46e5")
        c_done, self.lbl_kpi_done = make_kpi("Đủ Vào/Ra", "#059669")
        c_miss, self.lbl_kpi_miss = make_kpi("Thiếu Ra", "#d97706")
        kpi_row.addWidget(c_in)
        kpi_row.addWidget(c_out)
        kpi_row.addWidget(c_done)
        kpi_row.addWidget(c_miss)
        left_col.addLayout(kpi_row)
        left_col.addStretch()
        body.addLayout(left_col)

        table_card = QFrame()
        table_card.setObjectName("tableCard")
        table_card.setStyleSheet("#tableCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        t_lay = QVBoxLayout(table_card)
        t_lay.setContentsMargins(14, 14, 14, 14)
        t_lay.setSpacing(10)

        tbl_css = (
            "QTableWidget { background: #ffffff; border: none; outline: none; }"
            "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 6px 8px; }"
            "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; font-size: 12px; }"
        )

        self.right_tabs = QTabWidget()

        # Tab 1: Paired Check-in / Check-out Summary
        sum_tab = QWidget()
        s_lay = QVBoxLayout(sum_tab)
        s_lay.setContentsMargins(6, 10, 6, 6)
        s_lay.setSpacing(8)

        s_hdr = QHBoxLayout()
        self.lbl_sum_title = QLabel("Tổng hợp Đầu ca & Cuối ca")
        self.lbl_sum_title.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        self.lbl_sum_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        btn_sum_ref = QPushButton("Làm mới")
        btn_sum_ref.clicked.connect(self._load_summary)
        self.btn_approve_done = QPushButton("Duyệt & Cộng ngày TN (0 SV đủ)")
        self.btn_approve_done.setStyleSheet("background:#059669;color:white;border:none;border-radius:6px;padding:6px 12px;font-weight:bold;")
        self.btn_approve_done.clicked.connect(self._approve_completed)
        self.btn_approve_done.setVisible(False)
        s_hdr.addWidget(self.lbl_sum_title)
        s_hdr.addStretch()
        s_hdr.addWidget(self.btn_approve_done)
        s_hdr.addWidget(btn_sum_ref)
        s_lay.addLayout(s_hdr)

        self.summary_table = QTableWidget(0, 6)
        self.summary_table.setHorizontalHeaderLabels(["MSSV", "Họ và tên", "Đầu ca (Vào)", "Cuối ca (Ra)", "Thời lượng", "Trạng thái"])
        self.summary_table.verticalHeader().setVisible(False)
        self.summary_table.verticalHeader().setDefaultSectionSize(36)
        self.summary_table.setShowGrid(False)
        self.summary_table.setStyleSheet(tbl_css)
        self.summary_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.summary_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        s_lay.addWidget(self.summary_table, 1)

        # Tab 2: Live NFC Scan History
        hist_tab = QWidget()
        h2_lay = QVBoxLayout(hist_tab)
        h2_lay.setContentsMargins(6, 10, 6, 6)
        h2_lay.setSpacing(8)

        t_hdr = QHBoxLayout()
        lbl_hist = QLabel("Nhật ký quét thẻ NFC")
        lbl_hist.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_hist.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        btn_clear = QPushButton("Xóa bảng tạm")
        btn_clear.clicked.connect(self._clear_table)
        t_hdr.addWidget(lbl_hist)
        t_hdr.addStretch()
        t_hdr.addWidget(btn_clear)
        h2_lay.addLayout(t_hdr)

        self.table = QTableWidget(0, 5)
        self.table.setHorizontalHeaderLabels(["Thời gian", "MSSV / UID", "Họ và tên", "Trạng thái", "Chi tiết"])
        self.table.verticalHeader().setVisible(False)
        self.table.verticalHeader().setDefaultSectionSize(36)
        self.table.setShowGrid(False)
        self.table.setStyleSheet(tbl_css)
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        self.table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        h2_lay.addWidget(self.table, 1)

        self.right_tabs.addTab(sum_tab, "Tổng hợp Đầu / Cuối ca")
        self.right_tabs.addTab(hist_tab, "Nhật ký quét thẻ NFC")
        t_lay.addWidget(self.right_tabs, 1)

        body.addWidget(table_card, 1)
        root.addLayout(body, 1)

        footer = QLabel("© Copyright by Truong Minh Khiem")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94a3b8; font-size: 11px; background: transparent; border: none;")
        root.addWidget(footer)

    def _load_sessions(self):
        if getattr(self, "_sess_worker", None) and self._sess_worker.isRunning():
            return
        self._sess_worker = SessionsFetchWorker(self.http_session, self.auth_info["server_url"], self.auth_info["headers"])
        self._sess_worker.loaded.connect(self._on_sessions_loaded)
        self._sess_worker.start()

    def _on_sessions_loaded(self, sessions: list, err: str):
        if err:
            return
        self.sessions_data = sessions
        now_str = datetime.now().strftime("%H:%M:%S")
        self.lbl_open_count.setText(f"Đang mở: {len(sessions)} buổi ({now_str})")
        current_id = self.session_combo.currentData()
        self.session_combo.blockSignals(True)
        self.session_combo.clear()
        if not sessions:
            self.session_combo.addItem("— Chưa có buổi điểm danh đang mở —", None)
        restore_idx = 0
        for idx, s in enumerate(sessions):
            self.session_combo.addItem(f"{s.get('name')} ({s.get('status')})", s.get("id"))
            if current_id and s.get("id") == current_id:
                restore_idx = idx
        self.session_combo.setCurrentIndex(restore_idx)
        self.session_combo.blockSignals(False)
        self._update_rounds_combo()

    def _update_rounds_combo(self):
        sid = self.session_combo.currentData()
        current_rid = self.round_combo.currentData()
        self.round_combo.blockSignals(True)
        self.round_combo.clear()
        sess = next((s for s in self.sessions_data if s.get("id") == sid), None)
        rounds = (sess.get("rounds") or []) if sess else []
        restore_idx = 0
        if not rounds:
            self.round_combo.addItem("— Mặc định theo buổi —", None)
        else:
            for idx, r in enumerate(rounds):
                label = f"Lượt {r.get('roundNumber', idx + 1)}: {r.get('roundName', '')}"
                self.round_combo.addItem(label, r.get("id"))
                if current_rid and r.get("id") == current_rid:
                    restore_idx = idx
        self.round_combo.setCurrentIndex(restore_idx)
        self.round_combo.blockSignals(False)
        self._sync_round_buttons()
        self._load_summary()

    def _select_round_kind(self, kind: str):
        sid = self.session_combo.currentData()
        sess = next((s for s in self.sessions_data if s.get("id") == sid), None)
        rounds = (sess.get("rounds") or []) if sess else []
        for idx, r in enumerate(rounds):
            rt = str(r.get("roundType") or "").upper()
            rn = r.get("roundNumber") or 0
            rname = str(r.get("roundName") or "").lower()
            is_out = rt == "CHECK_OUT" or rn == 2 or "cuối ca" in rname or "check-out" in rname
            if (kind == "IN" and not is_out) or (kind == "OUT" and is_out):
                self.round_combo.setCurrentIndex(idx)
                break
        self._sync_round_buttons()

    def _sync_round_buttons(self):
        idx = self.round_combo.currentIndex()
        sid = self.session_combo.currentData()
        sess = next((s for s in self.sessions_data if s.get("id") == sid), None)
        rounds = (sess.get("rounds") or []) if sess else []
        stype = str((sess or {}).get("sessionType") or "").upper()
        is_single = stype in ("SINGLE_ROUND", "FREE") or len(rounds) <= 1

        if is_single:
            self.btn_round_in.setText("Điểm danh (1 lượt)")
            self.btn_round_in.setStyleSheet("background:#1e3a5f;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
            self.btn_round_out.setVisible(False)
            return

        self.btn_round_in.setText("Đầu ca (Check-in)")
        self.btn_round_out.setVisible(True)
        is_out = False
        if 0 <= idx < len(rounds):
            r = rounds[idx]
            rt = str(r.get("roundType") or "").upper()
            rn = r.get("roundNumber") or 0
            rname = str(r.get("roundName") or "").lower()
            is_out = rt == "CHECK_OUT" or rn == 2 or "cuối ca" in rname or "check-out" in rname
        if is_out:
            self.btn_round_in.setStyleSheet("background:#ffffff;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-weight:600;")
            self.btn_round_out.setStyleSheet("background:#4f46e5;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
        else:
            self.btn_round_in.setStyleSheet("background:#1e3a5f;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
            self.btn_round_out.setStyleSheet("background:#ffffff;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-weight:600;")

    def _load_summary(self):
        if self.auth_info.get("mode") == "WEB_BRIDGE":
            return
        sid = self.session_combo.currentData()
        if not sid:
            return
        if getattr(self, "_sum_worker", None) and self._sum_worker.isRunning():
            return
        self._sum_worker = SummaryFetchWorker(self.http_session, self.auth_info["server_url"], self.auth_info["headers"], sid)
        self._sum_worker.loaded.connect(self._on_summary_loaded)
        self._sum_worker.start()

    def _on_summary_loaded(self, stats: dict, rows: list, err: str):
        if err:
            return
        is_single_mode = str(stats.get("sessionMode") or "").upper() == "SINGLE_ROUND"
        self.lbl_kpi_in.setText(str(stats.get("checkedInCount", 0)))
        self.lbl_kpi_out.setText("—" if is_single_mode else str(stats.get("checkedOutCount", 0)))
        done_cnt = int(stats.get("completedCount", 0))
        self.lbl_kpi_done.setText(str(done_cnt))
        self.lbl_kpi_miss.setText("0" if is_single_mode else str(stats.get("missingCheckOutCount", 0)))

        sid = self.session_combo.currentData()
        sess = next((s for s in self.sessions_data if s.get("id") == sid), None)
        has_act = bool(sess and sess.get("activityId"))
        can_approve = (not is_single_mode) and has_act and self.auth_info.get("mode") == "ADMIN"
        self.btn_approve_done.setVisible(can_approve)
        self.btn_approve_done.setText(f"Duyệt & Cộng ngày TN ({done_cnt} SV đủ)")
        self.btn_approve_done.setEnabled(done_cnt > 0)

        self.summary_table.setRowCount(len(rows))
        for i, r in enumerate(rows):
            cin = str(r.get("checkInTime") or "")[11:19] if r.get("checkInTime") else "—"
            cout = "—" if is_single_mode else (str(r.get("checkOutTime") or "")[11:19] if r.get("checkOutTime") else "Chưa ra")
            dur = "—" if is_single_mode else (f"{r['durationMinutes']}p" if r.get("durationMinutes") is not None else "—")
            st = r.get("status", "")
            st_txt = "Đã điểm danh" if is_single_mode else ("Đủ Vào & Ra" if st == "COMPLETED" else "Thiếu Cuối ca")
            if r.get("approvedVolunteer"):
                st_txt += " (Đã cộng TN)"
            for col, val in enumerate([r.get("studentNo", ""), r.get("fullName", ""), cin, cout, dur, st_txt]):
                it = QTableWidgetItem(str(val))
                if col == 5:
                    it.setForeground(QColor("#059669" if st == "COMPLETED" else "#d97706"))
                    f = it.font()
                    f.setBold(True)
                    it.setFont(f)
                self.summary_table.setItem(i, col, it)

    def _approve_completed(self):
        sid = self.session_combo.currentData()
        if not sid:
            return
        try:
            res = self.http_session.post(
                f"{self.auth_info['server_url']}/api/attendance/sessions/{sid}/approve-completed",
                headers=self.auth_info["headers"],
                json={},
                timeout=20,
            )
            data = res.json()
            if res.ok and data.get("success"):
                QMessageBox.information(self, "Thành công", data.get("message", "Đã duyệt & cộng ngày tình nguyện"))
                self._load_summary()
            else:
                QMessageBox.warning(self, "Thông báo", data.get("message", "Không thể duyệt"))
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _on_nfc_status(self, msg: str, reader_name: str, is_ready: bool):
        color = "#059669" if is_ready else "#64748b"
        self.lbl_nfc.setText(f"● {msg}")
        self.lbl_nfc.setStyleSheet(f"color: {color}; font-size: 12px; font-weight: 600; background: transparent; border: none;")
        if hasattr(self, "ws_bridge"):
            self.ws_bridge.broadcast({"type": "status", "ready": is_ready, "reader": reader_name, "message": msg})

    def _on_nfc_uid(self, uid: str, reader_name: str):
        if self.chk_web_bridge.isChecked() and hasattr(self, "ws_bridge"):
            self.ws_bridge.broadcast({"type": "uid", "uid": uid, "reader": reader_name})
        if self.chk_web_only.isChecked():
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #1e3a5f; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ CHUYỂN LÊN TRÌNH DUYỆT WEB PC")
            self.lbl_result_badge.setStyleSheet("color: #1e3a5f; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(uid)
            self.lbl_result_detail.setText(f"Đã gửi UID qua ws://127.0.0.1:8765 ({reader_name})")
            return

        worker = NfcScanWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
            uid,
            self.session_combo.currentData(),
            self.round_combo.currentData(),
        )
        worker.finished.connect(self._on_scan_result)
        self.workers.append(worker)
        worker.start()

    def _on_scan_result(self, uid: str, data: dict):
        att = data.get("attendance") or {}
        att_status = str(att.get("status") or "").upper()
        round_name = str(att.get("roundName") or "")
        status = att_status or str(data.get("status") or ("SUCCESS" if data.get("success") else "ERROR")).upper()
        base_msg = str(att.get("message") or data.get("message") or "")
        message = f"[{round_name}] {base_msg}" if round_name else base_msg
        student = data.get("student") or {}
        full_name = student.get("fullName") or "—"
        student_no = student.get("studentNo") or uid

        is_dup = "DUPLICATE" in status
        is_blocked = status in ("MISSING_CHECK_IN", "ROUND_CLOSED", "SESSION_CLOSED", "NOT_REGISTERED")
        is_ok = not is_dup and not is_blocked and (status in ("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") or data.get("success") is True)

        if is_dup:
            self.count_dup += 1
            play_beep("warn")
            self.result_frame.setStyleSheet("#resultCard { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ ĐIỂM DANH TRƯỚC ĐÓ")
            self.lbl_result_badge.setStyleSheet("color: #d97706; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#d97706")
        elif is_ok:
            self.count_ok += 1
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #22c55e; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐIỂM DANH THÀNH CÔNG")
            self.lbl_result_badge.setStyleSheet("color: #059669; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#059669")
            self._load_summary()
        else:
            self.count_err += 1
            play_beep("err")
            self.result_frame.setStyleSheet("#resultCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 12px; }")
            self.lbl_result_badge.setText("CHƯA ĐIỂM DANH ĐẦU CA" if status == "MISSING_CHECK_IN" else "KHÔNG THÀNH CÔNG")
            self.lbl_result_badge.setStyleSheet("color: #dc2626; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})" if full_name != "—" else uid)
            badge_color = QColor("#dc2626")

        self.lbl_result_detail.setText(message)

        self.table.insertRow(0)
        now_str = datetime.now().strftime("%H:%M:%S")
        for col, text in enumerate([now_str, str(student_no), str(full_name), status, message]):
            item = QTableWidgetItem(text)
            if col == 3:
                item.setForeground(badge_color)
                f = item.font()
                f.setBold(True)
                item.setFont(f)
            self.table.setItem(0, col, item)

    def _clear_table(self):
        self.table.setRowCount(0)
        self.count_ok = self.count_dup = self.count_err = 0

    def closeEvent(self, event):
        if hasattr(self, "ws_bridge"):
            self.ws_bridge.stop()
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
    pal.setColor(QPalette.ColorRole.Highlight, QColor("#1e3a5f"))
    pal.setColor(QPalette.ColorRole.HighlightedText, QColor("#ffffff"))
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

    win = NfcPortableWindow(dlg.auth_info, http_session)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
