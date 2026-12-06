#!/usr/bin/env python3
"""
HCMUE Management System - Portable NFC Attendance Tool
Unified with Web & Android APK (1-Round & Check-in/Check-out, Search, Pagination, Excel Export)
© Copyright 2026 by Truong Minh Khiem
"""
import base64
import hashlib
import json
import math
import os
import platform
import re
import socket
import struct
import sys
import threading
import time
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

import requests
from PyQt6.QtCore import QEvent, Qt, QThread, QTimer, pyqtSignal
from PyQt6.QtGui import QColor, QFont, QIcon, QPalette, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QFileDialog,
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

try:
    import serial
    import serial.tools.list_ports as serial_list_ports
    HAS_PYSERIAL = True
except Exception:
    HAS_PYSERIAL = False

DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
CONFIG_PATH = os.path.expanduser("~/.hcmue_nfc_portable.json")
APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
VN_TZ = timezone(timedelta(hours=7))


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


def normalize_vn(text: str) -> str:
    s = unicodedata.normalize("NFD", str(text or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return s.replace("đ", "d").replace("Đ", "D").lower().strip()


def format_vn_time(iso_str: Optional[str], date_and_time: bool = False) -> str:
    if not iso_str:
        return "—"
    try:
        s = str(iso_str).strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.fromisoformat(s).astimezone(VN_TZ)
        return dt.strftime("%d/%m/%Y %H:%M:%S") if date_and_time else dt.strftime("%H:%M:%S")
    except Exception:
        return str(iso_str)[11:19] if len(str(iso_str)) >= 19 else str(iso_str)


def sanitize_filename(raw: str, fallback: str = "diem-danh") -> str:
    s = re.sub(r"[/\\]+", "-", str(raw or ""))
    s = re.sub(r'[:*?"<>|\r\n\t]+', " ", s)
    s = re.sub(r"\s+", " ", s).strip().rstrip(". ")
    return s or fallback


def is_single_round_session(sess: Optional[dict]) -> bool:
    if not sess:
        return False
    stype = str(sess.get("sessionType") or "").upper()
    rounds = sess.get("rounds") or []
    return stype in ("SINGLE_ROUND", "FREE") or (len(rounds) > 0 and len(rounds) <= 1)


def is_round_checkout(r: dict) -> bool:
    rt = str(r.get("roundType") or "").upper()
    if rt == "CHECK_OUT":
        return True
    if rt in ("CHECK_IN", "SINGLE"):
        return False
    rn = r.get("roundNumber") or 0
    rname = str(r.get("roundName") or "").lower()
    return rn == 2 or "cuối ca" in rname or "check-out" in rname or "(ra)" in rname


def looks_like_qr(raw: str) -> bool:
    s = str(raw or "").strip()
    if not s:
        return False
    low = s.lower()
    if low.startswith("http://") or low.startswith("https://"):
        return True
    if "?q=" in low or "&q=" in low:
        return True
    if len(s.split("-")) >= 5:
        return True
    if len(s) >= 24 and re.search(r"[^0-9A-Fa-f]", s):
        return True
    return False


def list_kaw_com_ports() -> list[tuple[str, str]]:
    if not HAS_PYSERIAL:
        return []
    out = []
    try:
        for p in serial_list_ports.comports():
            desc = f"{p.description or ''} {p.manufacturer or ''}".strip()
            if "bluetooth" in desc.lower():
                continue
            out.append((p.device, desc or p.device))
    except Exception:
        pass
    return out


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
                if opcode == 0x08:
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
            self.reader_status.emit("Chưa cài đặt trình điều khiển đầu đọc thẻ NFC", "", False)
            return

        last_status = ""
        while self._running:
            try:
                rlist = pcsc_readers()
                if not rlist:
                    msg = "Chưa kết nối đầu đọc thẻ NFC"
                    if msg != last_status:
                        self.reader_status.emit(msg, "", False)
                        last_status = msg
                    time.sleep(1.0)
                    continue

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


class KawQrSerialThread(QThread):
    """Background USB Virtual COM (VCP) reader for KAW 2D QR scanners (immune to UniKey IME)."""

    qr_detected = pyqtSignal(str, str)
    qr_status = pyqtSignal(str, str, bool)

    def __init__(self, port_mode: str = "AUTO", baudrate: int = 9600, debounce_sec: float = 2.2):
        super().__init__()
        self.port_mode = port_mode  # "OFF", "AUTO", or "COMx"
        self.baudrate = baudrate
        self.debounce_sec = debounce_sec
        self._running = True
        self._reload_flag = False
        self._last_qr = ""
        self._last_ts = 0.0

    def configure(self, port_mode: str, baudrate: int):
        self.port_mode = port_mode
        self.baudrate = baudrate
        self._reload_flag = True

    def stop(self):
        self._running = False
        self._reload_flag = True
        self.wait(1500)

    def _pick_port(self) -> tuple[str, str]:
        if self.port_mode == "OFF":
            return "", ""
        ports = list_kaw_com_ports()
        if self.port_mode == "AUTO":
            if not ports:
                return "", ""
            # Prefer USB Serial / KAW / CH340 / CP210x / CDC devices
            for dev, desc in ports:
                low = desc.lower()
                if any(k in low for k in ("kaw", "barcode", "scanner", "qr", "usb", "ch340", "cp210", "cdc", "serial")):
                    return dev, desc
            return ports[0]
        for dev, desc in ports:
            if dev.upper() == self.port_mode.upper():
                return dev, desc
        return self.port_mode, self.port_mode

    def _emit_clean(self, raw: str, label: str):
        cleaned = re.sub(r"[\x00-\x1F\x7F]+", "", raw).strip()
        if len(cleaned) < 4:
            return
        now = time.time()
        if cleaned == self._last_qr and (now - self._last_ts) < self.debounce_sec:
            return
        self._last_qr = cleaned
        self._last_ts = now
        self.qr_detected.emit(cleaned, label)

    def run(self):
        if not HAS_PYSERIAL:
            self.qr_status.emit("Máy quét QR: Sẵn sàng", "", False)
            return

        last_status = ""
        while self._running:
            self._reload_flag = False
            if self.port_mode == "OFF":
                msg = "Máy quét QR: Sẵn sàng"
                if msg != last_status:
                    self.qr_status.emit(msg, "", False)
                    last_status = msg
                time.sleep(0.5)
                continue

            dev, desc = self._pick_port()
            if not dev:
                msg = "Máy quét QR: Sẵn sàng (chế độ bàn phím)"
                if msg != last_status:
                    self.qr_status.emit(msg, "", False)
                    last_status = msg
                time.sleep(1.5)
                continue

            ser = None
            try:
                ser = serial.Serial(dev, baudrate=self.baudrate, timeout=0.12)
                label = f"KAW QR ({dev})"
                msg = f"QR KAW sẵn sàng: {dev} ({self.baudrate})"
                if msg != last_status:
                    self.qr_status.emit(msg, label, True)
                    last_status = msg

                buf = ""
                last_rx = 0.0
                while self._running and not self._reload_flag:
                    chunk = ser.read(256)
                    if chunk:
                        buf += chunk.decode("utf-8", errors="ignore")
                        last_rx = time.time()
                        if "\r" in buf or "\n" in buf:
                            parts = re.split(r"[\r\n]+", buf)
                            buf = parts.pop()
                            for line in parts:
                                if line.strip():
                                    self._emit_clean(line, label)
                    elif buf and (time.time() - last_rx) >= 0.14:
                        payload = buf
                        buf = ""
                        self._emit_clean(payload, label)
            except Exception as e:
                msg = f"QR KAW ({dev}): lỗi cổng COM ({e})"
                if msg != last_status:
                    self.qr_status.emit(msg, "", False)
                    last_status = msg
                time.sleep(1.5)
            finally:
                if ser:
                    try:
                        ser.close()
                    except Exception:
                        pass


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
                f"{self.server_url}/api/attendance/sessions",
                headers=self.headers,
                timeout=10,
            )
            data = res.json()
            if res.ok and data.get("success"):
                items = data.get("data", [])
                # Sort OPEN sessions first, preserving chronological newest-first within each group
                items.sort(key=lambda s: 0 if s.get("status") == "OPEN" else 1)
                self.loaded.emit(items, "")
            else:
                self.loaded.emit([], data.get("message") or f"HTTP {res.status_code}")
        except Exception as e:
            self.loaded.emit([], str(e))


class SummaryFetchWorker(QThread):
    loaded = pyqtSignal(str, dict, list, str)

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
                timeout=12,
            )
            data = res.json()
            if res.ok and data.get("success"):
                self.loaded.emit(self.session_id, data.get("stats") or {}, data.get("data") or [], "")
            else:
                self.loaded.emit(self.session_id, {}, [], data.get("message") or f"HTTP {res.status_code}")
        except Exception as e:
            self.loaded.emit(self.session_id, {}, [], str(e))


class ScanWorker(QThread):
    finished = pyqtSignal(str, str, dict)

    def __init__(
        self,
        session: requests.Session,
        server_url: str,
        headers: dict,
        mode: str,
        value: str,
        session_id: Optional[str],
        round_id: Optional[str] = None,
    ):
        super().__init__()
        self.session = session
        self.server_url = server_url.rstrip("/")
        self.headers = headers
        self.mode = mode  # "NFC" or "MSSV"
        self.value = value
        self.session_id = session_id
        self.round_id = round_id

    def run(self):
        try:
            payload: dict[str, Any] = {
                "platform": f"DESKTOP_NFC_{platform.system().upper()}",
                "requestId": str(uuid.uuid4()),
            }
            if self.mode == "NFC":
                payload["uid"] = self.value
                endpoint = "/api/scan/nfc"
            elif self.mode == "QR":
                payload["qr"] = self.value
                payload["platform"] = f"DESKTOP_QR_KAW_{platform.system().upper()}"
                endpoint = "/api/scan/qr"
            else:
                payload["studentNo"] = self.value
                endpoint = "/api/scan/student-no"

            if self.session_id:
                payload["sessionId"] = self.session_id
            if self.round_id:
                payload["roundId"] = self.round_id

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


class SessionPickerDialog(QDialog):
    """Spacious searchable session picker displaying full Vietnamese session names without truncation."""

    def __init__(self, sessions: list[dict], current_id: Optional[str], parent=None):
        super().__init__(parent)
        self.sessions = sessions
        self.selected_id = current_id
        self.setWindowTitle("Chọn buổi điểm danh")
        self.resize(780, 580)
        self._build_ui()
        self._populate("")

    def _build_ui(self):
        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(10)

        hdr = QLabel(f"Danh sách buổi điểm danh ({len(self.sessions)} buổi)")
        hdr.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        lay.addWidget(hdr)

        top = QHBoxLayout()
        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText("Tìm nhanh theo tên buổi, ngày (VD: khám sức khỏe, 19/09, Chánh Hưng)...")
        self.search_input.setMinimumHeight(36)
        self.search_input.textChanged.connect(self._populate)
        self.chk_open_only = QCheckBox("Chỉ hiện đang mở")
        self.chk_open_only.stateChanged.connect(lambda _: self._populate(self.search_input.text()))
        top.addWidget(self.search_input, 1)
        top.addWidget(self.chk_open_only)
        lay.addLayout(top)

        self.list_widget = QListWidget()
        self.list_widget.setWordWrap(True)
        self.list_widget.setSpacing(4)
        self.list_widget.setStyleSheet(
            "QListWidget { background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 6px; }"
            "QListWidget::item { padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 4px; }"
            "QListWidget::item:selected { background: #eff6ff; color: #0f172a; border: 1px solid #1e3a5f; }"
        )
        self.list_widget.itemDoubleClicked.connect(self._accept_selected)
        lay.addWidget(self.list_widget, 1)

        btns = QHBoxLayout()
        btns.addStretch()
        btn_cancel = QPushButton("Đóng")
        btn_cancel.clicked.connect(self.reject)
        btn_ok = QPushButton("Mở buổi đã chọn")
        btn_ok.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:8px;padding:8px 18px;font-weight:bold;")
        btn_ok.clicked.connect(self._accept_selected)
        btns.addWidget(btn_cancel)
        btns.addWidget(btn_ok)
        lay.addLayout(btns)

    def _populate(self, query: str):
        q = normalize_vn(query)
        open_only = self.chk_open_only.isChecked()
        self.list_widget.clear()
        for s in self.sessions:
            if open_only and s.get("status") != "OPEN":
                continue
            name = str(s.get("name") or "")
            if q and q not in normalize_vn(name):
                continue
            mode_txt = "1 lượt" if is_single_round_session(s) else "Đầu / Cuối ca"
            st = s.get("status")
            st_txt = "Đang mở" if st == "OPEN" else ("Tạm dừng" if st == "PAUSED" else "Đã kết thúc")
            cnt = (s.get("_count") or {}).get("attendanceRecords", 0)
            dt_txt = format_vn_time(s.get("createdAt"), date_and_time=True)
            item = QListWidgetItem(f"{name}\n[{mode_txt}]  •  [{st_txt}]  •  {dt_txt}  •  {cnt} lượt")
            item.setData(Qt.ItemDataRole.UserRole, s.get("id"))
            font = QFont("Segoe UI", 10)
            if st == "OPEN":
                font.setBold(True)
            item.setFont(font)
            self.list_widget.addItem(item)
            if s.get("id") == self.selected_id:
                self.list_widget.setCurrentItem(item)

    def _accept_selected(self):
        cur = self.list_widget.currentItem()
        if not cur:
            return
        self.selected_id = cur.data(Qt.ItemDataRole.UserRole)
        self.accept()


class AuthDialog(QDialog):
    def __init__(self, cfg: dict, http_session: requests.Session, parent=None):
        super().__init__(parent)
        self.cfg = cfg
        self.http_session = http_session
        self.auth_info: dict[str, Any] = {}
        self.setWindowTitle("HCMUE — Điểm danh NFC")
        self.setMinimumWidth(430)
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

        btn_bridge = QPushButton("Kết nối đầu đọc thẻ cho trình duyệt web (không cần đăng nhập)")
        btn_bridge.setStyleSheet("background:#059669;color:white;padding:9px;border-radius:8px;font-weight:bold;border:none;")
        btn_bridge.clicked.connect(self._use_web_bridge)
        layout.addWidget(btn_bridge)

        lbl_copy = QLabel("© Copyright 2026 by Truong Minh Khiem")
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
        self.auth_info = {"mode": "WEB_BRIDGE", "server_url": server, "label": "Kết nối đầu đọc thẻ cho trình duyệt web", "headers": {}}
        self.accept()


class NfcPortableWindow(QMainWindow):
    def __init__(self, auth_info: dict, http_session: requests.Session):
        super().__init__()
        self.auth_info = auth_info
        self.http_session = http_session
        self.workers: list[ScanWorker] = []
        self.sessions_data: list[dict] = []
        self.selected_session_id: Optional[str] = None
        self.selected_round_id: Optional[str] = None
        self.summary_rows_all: list[dict] = []
        self.summary_is_single = False
        self.summary_filter = "ALL"  # ALL | COMPLETED | MISSING_CHECK_OUT
        self.summary_page = 1
        self.summary_limit = 50

        # KAW USB HID wedge buffer state
        self._hid_buf = ""
        self._hid_start_ts = 0.0
        self._hid_last_ts = 0.0
        self._hid_last_qr = ""
        self._hid_last_emit_ts = 0.0
        self._hid_flush_timer = QTimer(self)
        self._hid_flush_timer.setSingleShot(True)
        self._hid_flush_timer.timeout.connect(self._flush_hid_buffer)

        self.setWindowTitle("HCMUE — Điểm danh NFC & QR KAW")
        self.resize(1200, 760)
        self._build_ui()

        if self.auth_info.get("mode") == "WEB_BRIDGE":
            self.chk_web_bridge.setChecked(True)
            self.chk_web_only.setChecked(True)
            self.lbl_open_count.setText("Chế độ kết nối trình duyệt web")
            self.lbl_session_name.setText("Điều khiển trực tiếp trên trình duyệt web")
            self.lbl_session_meta.setText("Chạm thẻ NFC hoặc quét mã QR để gửi dữ liệu lên trình duyệt web")
            self.btn_pick_session.setEnabled(False)
            self.btn_export_excel.setVisible(False)
        else:
            self._load_sessions()
            self.session_timer = QTimer(self)
            self.session_timer.timeout.connect(self._load_sessions)
            self.session_timer.start(15000)

        self.ws_bridge = LocalBrowserWsBridge()
        self.ws_bridge.start()

        self.nfc_thread = NfcReaderThread(debounce_sec=3.0)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

        cfg = load_config()
        kaw_port = cfg.get("kaw_com_port", "AUTO")
        kaw_baud = int(cfg.get("kaw_baud", 9600))
        self._refresh_kaw_ports(select_port=kaw_port, select_baud=kaw_baud)
        self.qr_thread = KawQrSerialThread(port_mode=kaw_port, baudrate=kaw_baud, debounce_sec=2.2)
        self.qr_thread.qr_detected.connect(self._on_kaw_qr)
        self.qr_thread.qr_status.connect(self._on_kaw_status)
        self.qr_thread.start()

        app = QApplication.instance()
        if app is not None:
            app.installEventFilter(self)

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(18, 14, 18, 12)
        root.setSpacing(12)

        # Header
        header = QFrame()
        header.setObjectName("headerCard")
        header.setStyleSheet("#headerCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        h_lay = QHBoxLayout(header)
        h_lay.setContentsMargins(16, 10, 16, 10)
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
        lbl_title = QLabel("HCMUE — Điểm danh NFC & QR KAW")
        lbl_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        lbl_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        lbl_sub = QLabel(f"{self.auth_info['label']}  •  {self.auth_info['server_url']}")
        lbl_sub.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
        title_box.addWidget(lbl_title)
        title_box.addWidget(lbl_sub)
        h_lay.addLayout(title_box)
        h_lay.addStretch()

        hw_box = QVBoxLayout()
        hw_box.setSpacing(2)
        self.lbl_nfc = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc.setAlignment(Qt.AlignmentFlag.AlignRight)
        self.lbl_nfc.setStyleSheet("color: #64748b; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        self.lbl_kaw = QLabel("● Máy quét QR: Sẵn sàng")
        self.lbl_kaw.setAlignment(Qt.AlignmentFlag.AlignRight)
        self.lbl_kaw.setStyleSheet("color: #0f766e; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        hw_box.addWidget(self.lbl_nfc)
        hw_box.addWidget(self.lbl_kaw)
        h_lay.addLayout(hw_box)
        root.addWidget(header)

        body = QHBoxLayout()
        body.setSpacing(14)

        # Left column
        left_col = QVBoxLayout()
        left_col.setSpacing(12)

        ctrl_card = QFrame()
        ctrl_card.setObjectName("ctrlCard")
        ctrl_card.setFixedWidth(390)
        ctrl_card.setStyleSheet("#ctrlCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        c_lay = QVBoxLayout(ctrl_card)
        c_lay.setContentsMargins(16, 14, 16, 14)
        c_lay.setSpacing(10)

        sess_hdr = QHBoxLayout()
        lbl_s = QLabel("Buổi điểm danh")
        lbl_s.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_s.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_open_count = QLabel("Đang tải...")
        self.lbl_open_count.setStyleSheet("color: #059669; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        sess_hdr.addWidget(lbl_s)
        sess_hdr.addStretch()
        sess_hdr.addWidget(self.lbl_open_count)
        c_lay.addLayout(sess_hdr)

        # Full non-truncated session name display box
        sess_box = QFrame()
        sess_box.setStyleSheet("background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;")
        sb_lay = QVBoxLayout(sess_box)
        sb_lay.setContentsMargins(10, 8, 10, 8)
        sb_lay.setSpacing(4)
        self.lbl_session_name = QLabel("— Chưa chọn buổi điểm danh —")
        self.lbl_session_name.setWordWrap(True)
        self.lbl_session_name.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        self.lbl_session_name.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_session_meta = QLabel("")
        self.lbl_session_meta.setWordWrap(True)
        self.lbl_session_meta.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
        sb_lay.addWidget(self.lbl_session_name)
        sb_lay.addWidget(self.lbl_session_meta)
        c_lay.addWidget(sess_box)

        sess_btn_row = QHBoxLayout()
        sess_btn_row.setSpacing(8)
        self.btn_pick_session = QPushButton("Chọn buổi điểm danh...")
        self.btn_pick_session.setMinimumHeight(34)
        self.btn_pick_session.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:8px;font-weight:bold;padding:0 12px;")
        self.btn_pick_session.clicked.connect(self._open_session_picker)
        btn_refresh = QPushButton("Làm mới")
        btn_refresh.setMinimumHeight(34)
        btn_refresh.clicked.connect(self._load_sessions)
        sess_btn_row.addWidget(self.btn_pick_session, 1)
        sess_btn_row.addWidget(btn_refresh)
        c_lay.addLayout(sess_btn_row)

        # Round selector (unified 2 modes)
        self.lbl_round_title = QLabel("Lượt điểm danh")
        self.lbl_round_title.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        self.lbl_round_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        c_lay.addWidget(self.lbl_round_title)

        round_btns = QHBoxLayout()
        round_btns.setSpacing(8)
        self.btn_round_in = QPushButton("Đầu ca (Vào)")
        self.btn_round_in.setMinimumHeight(36)
        self.btn_round_in.clicked.connect(lambda: self._select_round_kind(False))
        self.btn_round_out = QPushButton("Cuối ca (Ra)")
        self.btn_round_out.setMinimumHeight(36)
        self.btn_round_out.clicked.connect(lambda: self._select_round_kind(True))
        round_btns.addWidget(self.btn_round_in, 1)
        round_btns.addWidget(self.btn_round_out, 1)
        c_lay.addLayout(round_btns)

        # Quick manual MSSV / KAW QR input (unified with Web & APK)
        mssv_row = QHBoxLayout()
        mssv_row.setSpacing(6)
        self.mssv_input = QLineEdit()
        self.mssv_input.setPlaceholderText("Hoặc nhập MSSV / quét QR KAW rồi Enter...")
        self.mssv_input.setMinimumHeight(34)
        self.mssv_input.returnPressed.connect(self._submit_manual_mssv)
        btn_mssv = QPushButton("Điểm danh")
        btn_mssv.setMinimumHeight(34)
        btn_mssv.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:6px;font-weight:bold;padding:0 12px;")
        btn_mssv.clicked.connect(self._submit_manual_mssv)
        mssv_row.addWidget(self.mssv_input, 1)
        mssv_row.addWidget(btn_mssv)
        c_lay.addLayout(mssv_row)

        # KAW 2D QR Scanner USB COM Port selector (HID always works automatically!)
        kaw_lbl = QLabel("Cổng kết nối máy quét QR")
        kaw_lbl.setFont(QFont("Segoe UI", 9, QFont.Weight.Bold))
        kaw_lbl.setStyleSheet("color: #0f766e; background: transparent; border: none;")
        c_lay.addWidget(kaw_lbl)

        kaw_row = QHBoxLayout()
        kaw_row.setSpacing(6)
        self.kaw_port_combo = QComboBox()
        self.kaw_port_combo.setMinimumHeight(30)
        self.kaw_port_combo.currentIndexChanged.connect(self._on_kaw_config_changed)
        self.kaw_baud_combo = QComboBox()
        self.kaw_baud_combo.setMinimumHeight(30)
        self.kaw_baud_combo.addItem("9600", 9600)
        self.kaw_baud_combo.addItem("115200", 115200)
        self.kaw_baud_combo.currentIndexChanged.connect(self._on_kaw_config_changed)
        btn_kaw_ref = QPushButton("Quét lại")
        btn_kaw_ref.setFixedWidth(32)
        btn_kaw_ref.setMinimumHeight(30)
        btn_kaw_ref.setToolTip("Quét lại danh sách cổng kết nối")
        btn_kaw_ref.clicked.connect(lambda: self._refresh_kaw_ports())
        kaw_row.addWidget(self.kaw_port_combo, 1)
        kaw_row.addWidget(self.kaw_baud_combo)
        kaw_row.addWidget(btn_kaw_ref)
        c_lay.addLayout(kaw_row)

        self.chk_web_bridge = QCheckBox("Chuyển tiếp dữ liệu quét lên trình duyệt web")
        self.chk_web_bridge.setChecked(True)
        self.chk_web_bridge.setStyleSheet("color: #334155; font-size: 11px;")
        self.chk_web_only = QCheckBox("Chỉ gửi lên trình duyệt (không điểm danh tại ứng dụng này)")
        self.chk_web_only.setChecked(False)
        self.chk_web_only.setStyleSheet("color: #64748b; font-size: 11px;")
        c_lay.addWidget(self.chk_web_bridge)
        c_lay.addWidget(self.chk_web_only)
        left_col.addWidget(ctrl_card)

        # Result Card
        self.result_frame = QFrame()
        self.result_frame.setObjectName("resultCard")
        self.result_frame.setFixedWidth(390)
        self.result_frame.setStyleSheet("#resultCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 12px; }")
        r_lay = QVBoxLayout(self.result_frame)
        r_lay.setContentsMargins(16, 14, 16, 14)
        r_lay.setSpacing(5)

        self.lbl_result_badge = QLabel("SẴN SÀNG QUÉT THẺ NFC & QR KAW")
        self.lbl_result_badge.setStyleSheet("color: #64748b; font-size: 11px; font-weight: 700; background: transparent; border: none;")
        self.lbl_result_status = QLabel("Chờ chạm thẻ NFC, quét QR KAW hoặc nhập MSSV...")
        self.lbl_result_status.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        self.lbl_result_status.setWordWrap(True)
        self.lbl_result_status.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_result_detail = QLabel("Hỗ trợ đầu đọc thẻ NFC và máy quét mã QR.")
        self.lbl_result_detail.setWordWrap(True)
        self.lbl_result_detail.setStyleSheet("color: #64748b; font-size: 12px; background: transparent; border: none;")
        r_lay.addWidget(self.lbl_result_badge)
        r_lay.addWidget(self.lbl_result_status)
        r_lay.addWidget(self.lbl_result_detail)
        left_col.addWidget(self.result_frame)

        # KPI Cards
        kpi_row = QHBoxLayout()
        kpi_row.setSpacing(8)

        def make_kpi(label_text: str, color: str):
            card = QFrame()
            card.setObjectName("kpiCard")
            card.setStyleSheet("#kpiCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }")
            lay = QVBoxLayout(card)
            lay.setContentsMargins(10, 8, 10, 8)
            val = QLabel("0")
            val.setFont(QFont("Segoe UI", 16, QFont.Weight.Bold))
            val.setStyleSheet(f"color: {color}; background: transparent; border: none;")
            lbl = QLabel(label_text)
            lbl.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
            lay.addWidget(val)
            lay.addWidget(lbl)
            return card, val

        self.kpi_in_card, self.lbl_kpi_in = make_kpi("Đầu ca", "#1e3a5f")
        self.kpi_out_card, self.lbl_kpi_out = make_kpi("Cuối ca", "#4f46e5")
        self.kpi_done_card, self.lbl_kpi_done = make_kpi("Đủ Vào/Ra", "#059669")
        self.kpi_miss_card, self.lbl_kpi_miss = make_kpi("Thiếu Ra", "#d97706")
        kpi_row.addWidget(self.kpi_in_card)
        kpi_row.addWidget(self.kpi_out_card)
        kpi_row.addWidget(self.kpi_done_card)
        kpi_row.addWidget(self.kpi_miss_card)
        left_col.addLayout(kpi_row)
        left_col.addStretch()
        body.addLayout(left_col)

        # Right Column: Table Card (Unified with Web: Search + Filter + Pagination + Excel Export, NO volunteer approval)
        table_card = QFrame()
        table_card.setObjectName("tableCard")
        table_card.setStyleSheet("#tableCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        t_lay = QVBoxLayout(table_card)
        t_lay.setContentsMargins(14, 12, 14, 12)
        t_lay.setSpacing(8)

        tbl_css = (
            "QTableWidget { background: #ffffff; border: none; outline: none; }"
            "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 5px 8px; }"
            "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; font-size: 12px; }"
        )

        self.right_tabs = QTabWidget()

        # Tab 1: Attendance List / Paired Summary
        sum_tab = QWidget()
        s_lay = QVBoxLayout(sum_tab)
        s_lay.setContentsMargins(6, 8, 6, 6)
        s_lay.setSpacing(8)

        s_hdr = QHBoxLayout()
        s_hdr.setSpacing(8)
        self.search_summary_input = QLineEdit()
        self.search_summary_input.setPlaceholderText("Tìm MSSV / Họ tên / Đơn vị...")
        self.search_summary_input.setMinimumHeight(32)
        self.search_summary_input.textChanged.connect(self._on_summary_search_changed)

        self.filter_combo = QComboBox()
        self.filter_combo.setMinimumHeight(32)
        self.filter_combo.addItem("Tất cả", "ALL")
        self.filter_combo.addItem("Đủ Đầu & Cuối ca", "COMPLETED")
        self.filter_combo.addItem("Thiếu Cuối ca", "MISSING_CHECK_OUT")
        self.filter_combo.currentIndexChanged.connect(self._on_summary_filter_changed)

        self.btn_export_excel = QPushButton("Xuất Excel")
        self.btn_export_excel.setMinimumHeight(32)
        self.btn_export_excel.setStyleSheet("background:#059669;color:white;border:none;border-radius:6px;padding:0 12px;font-weight:bold;")
        self.btn_export_excel.clicked.connect(self._export_excel)
        self.btn_export_excel.setVisible(self.auth_info.get("mode") == "ADMIN")

        btn_sum_ref = QPushButton("Làm mới")
        btn_sum_ref.setMinimumHeight(32)
        btn_sum_ref.clicked.connect(self._load_summary)

        s_hdr.addWidget(self.search_summary_input, 1)
        s_hdr.addWidget(self.filter_combo)
        s_hdr.addWidget(self.btn_export_excel)
        s_hdr.addWidget(btn_sum_ref)
        s_lay.addLayout(s_hdr)

        self.summary_table = QTableWidget(0, 7)
        self.summary_table.setHorizontalHeaderLabels(["STT", "MSSV", "Họ và tên", "Đơn vị", "Đầu ca (Vào)", "Cuối ca (Ra)", "Trạng thái"])
        self.summary_table.verticalHeader().setVisible(False)
        self.summary_table.verticalHeader().setDefaultSectionSize(34)
        self.summary_table.setShowGrid(False)
        self.summary_table.setStyleSheet(tbl_css)
        self.summary_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.summary_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.horizontalHeader().setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        self.summary_table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        s_lay.addWidget(self.summary_table, 1)

        # Pagination bar (unified with Web)
        pag_bar = QHBoxLayout()
        pag_bar.setSpacing(6)
        self.lbl_pag_info = QLabel("Hiển thị 0 sinh viên")
        self.lbl_pag_info.setStyleSheet("color: #475569; font-size: 12px;")
        self.page_size_combo = QComboBox()
        self.page_size_combo.addItem("50 / trang", 50)
        self.page_size_combo.addItem("100 / trang", 100)
        self.page_size_combo.addItem("200 / trang", 200)
        self.page_size_combo.currentIndexChanged.connect(self._on_page_size_changed)

        self.btn_first = QPushButton("«")
        self.btn_prev = QPushButton("‹ Trước")
        self.lbl_page_num = QLabel("Trang 1 / 1")
        self.lbl_page_num.setStyleSheet("font-weight: bold; color: #0f172a; padding: 0 6px;")
        self.btn_next = QPushButton("Sau ›")
        self.btn_last = QPushButton("»")

        self.btn_first.clicked.connect(lambda: self._go_page(1))
        self.btn_prev.clicked.connect(lambda: self._go_page(self.summary_page - 1))
        self.btn_next.clicked.connect(lambda: self._go_page(self.summary_page + 1))
        self.btn_last.clicked.connect(lambda: self._go_page(999999))

        pag_bar.addWidget(self.lbl_pag_info)
        pag_bar.addWidget(self.page_size_combo)
        pag_bar.addStretch()
        pag_bar.addWidget(self.btn_first)
        pag_bar.addWidget(self.btn_prev)
        pag_bar.addWidget(self.lbl_page_num)
        pag_bar.addWidget(self.btn_next)
        pag_bar.addWidget(self.btn_last)
        s_lay.addLayout(pag_bar)

        # Tab 2: Live Scan History on this PC
        hist_tab = QWidget()
        h2_lay = QVBoxLayout(hist_tab)
        h2_lay.setContentsMargins(6, 8, 6, 6)
        h2_lay.setSpacing(8)

        t_hdr = QHBoxLayout()
        lbl_hist = QLabel("Nhật ký quét trực tiếp trên máy này")
        lbl_hist.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_hist.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        btn_clear = QPushButton("Xóa bảng tạm")
        btn_clear.clicked.connect(self._clear_table)
        t_hdr.addWidget(lbl_hist)
        t_hdr.addStretch()
        t_hdr.addWidget(btn_clear)
        h2_lay.addLayout(t_hdr)

        self.table = QTableWidget(0, 5)
        self.table.setHorizontalHeaderLabels(["Thời gian", "MSSV / Mã thẻ", "Họ và tên", "Trạng thái", "Chi tiết"])
        self.table.verticalHeader().setVisible(False)
        self.table.verticalHeader().setDefaultSectionSize(34)
        self.table.setShowGrid(False)
        self.table.setStyleSheet(tbl_css)
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        self.table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        h2_lay.addWidget(self.table, 1)

        self.right_tabs.addTab(sum_tab, "Danh sách điểm danh")
        self.right_tabs.addTab(hist_tab, "Nhật ký quét trực tiếp")
        t_lay.addWidget(self.right_tabs, 1)

        body.addWidget(table_card, 1)
        root.addLayout(body, 1)

        footer = QLabel("© Copyright 2026 by Truong Minh Khiem")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94a3b8; font-size: 11px; background: transparent; border: none;")
        root.addWidget(footer)

    def _current_session(self) -> Optional[dict]:
        return next((s for s in self.sessions_data if s.get("id") == self.selected_session_id), None)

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
        open_cnt = sum(1 for s in sessions if s.get("status") == "OPEN")
        now_str = datetime.now().strftime("%H:%M:%S")
        self.lbl_open_count.setText(f"Đang mở: {open_cnt} / Tổng: {len(sessions)} buổi ({now_str})")
        self.btn_pick_session.setText(f"Chọn buổi điểm danh ({len(sessions)})...")

        if not sessions:
            self.selected_session_id = None
            self.selected_round_id = None
            self._sync_session_ui()
            return

        if not self.selected_session_id or not any(s.get("id") == self.selected_session_id for s in sessions):
            # Prefer first OPEN session, else newest session
            first_open = next((s for s in sessions if s.get("status") == "OPEN"), sessions[0])
            self.selected_session_id = first_open.get("id")
            self.selected_round_id = None
            self.summary_page = 1

        self._sync_session_ui()
        self._load_summary()

    def _open_session_picker(self):
        if not self.sessions_data:
            QMessageBox.information(self, "Thông báo", "Chưa có buổi điểm danh nào.")
            return
        dlg = SessionPickerDialog(self.sessions_data, self.selected_session_id, self)
        if dlg.exec() == QDialog.DialogCode.Accepted and dlg.selected_id:
            if dlg.selected_id != self.selected_session_id:
                self.selected_session_id = dlg.selected_id
                self.selected_round_id = None
                self.summary_page = 1
                self.search_summary_input.setText("")
                self.filter_combo.setCurrentIndex(0)
                self._sync_session_ui()
                self._load_summary()

    def _sync_session_ui(self):
        sess = self._current_session()
        if not sess:
            self.lbl_session_name.setText("— Chưa có buổi điểm danh —")
            self.lbl_session_meta.setText("")
            self.btn_round_in.setVisible(False)
            self.btn_round_out.setVisible(False)
            return

        is_single = is_single_round_session(sess)
        st = sess.get("status")
        st_txt = "Đang mở" if st == "OPEN" else ("Tạm dừng" if st == "PAUSED" else "Đã kết thúc")
        mode_txt = "Điểm danh 1 lượt" if is_single else "Đầu ca & Cuối ca (2 lượt)"
        self.lbl_session_name.setText(str(sess.get("name") or ""))
        self.lbl_session_meta.setText(f"{mode_txt}  •  {st_txt}")
        self.lbl_session_meta.setStyleSheet(
            f"color: {'#059669' if st == 'OPEN' else '#64748b'}; font-size: 11px; font-weight: 600; background: transparent; border: none;"
        )

        rounds = sess.get("rounds") or []
        if not self.selected_round_id or not any(r.get("id") == self.selected_round_id for r in rounds):
            open_r = next((r for r in rounds if r.get("status") == "OPEN"), rounds[0] if rounds else None)
            self.selected_round_id = open_r.get("id") if open_r else None

        self.btn_round_in.setVisible(True)
        if is_single:
            self.lbl_round_title.setText("Chế độ buổi điểm danh")
            self.btn_round_in.setText("Điểm danh (1 lượt)")
            self.btn_round_in.setStyleSheet("background:#1e3a5f;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
            self.btn_round_out.setVisible(False)
            self.filter_combo.setVisible(False)
            self.kpi_out_card.setVisible(False)
            self.kpi_done_card.setVisible(False)
            self.kpi_miss_card.setVisible(False)
            self.btn_export_excel.setText("Xuất Excel")
        else:
            self.lbl_round_title.setText("Chọn lượt đang quét")
            self.btn_round_in.setText("Đầu ca (Vào)")
            self.btn_round_out.setVisible(True)
            self.filter_combo.setVisible(True)
            self.kpi_out_card.setVisible(True)
            self.kpi_done_card.setVisible(True)
            self.kpi_miss_card.setVisible(True)
            self.btn_export_excel.setText("Xuất Excel")
            active_r = next((r for r in rounds if r.get("id") == self.selected_round_id), None)
            is_out = bool(active_r and is_round_checkout(active_r))
            if is_out:
                self.btn_round_in.setStyleSheet("background:#ffffff;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-weight:600;")
                self.btn_round_out.setStyleSheet("background:#4f46e5;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
            else:
                self.btn_round_in.setStyleSheet("background:#1e3a5f;color:#ffffff;border:none;border-radius:8px;font-weight:bold;")
                self.btn_round_out.setStyleSheet("background:#ffffff;color:#475569;border:1px solid #cbd5e1;border-radius:8px;font-weight:600;")

    def _select_round_kind(self, want_out: bool):
        sess = self._current_session()
        if not sess:
            return
        rounds = sess.get("rounds") or []
        match = next((r for r in rounds if is_round_checkout(r) == want_out), None)
        if match:
            self.selected_round_id = match.get("id")
            self._sync_session_ui()

    def _load_summary(self):
        if self.auth_info.get("mode") == "WEB_BRIDGE" or not self.selected_session_id:
            return
        if getattr(self, "_sum_worker", None) and self._sum_worker.isRunning():
            return
        self._sum_worker = SummaryFetchWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
            self.selected_session_id,
        )
        self._sum_worker.loaded.connect(self._on_summary_loaded)
        self._sum_worker.start()

    def _on_summary_loaded(self, session_id: str, stats: dict, rows: list, err: str):
        if err or session_id != self.selected_session_id:
            return
        self.summary_is_single = str(stats.get("sessionMode") or "").upper() == "SINGLE_ROUND" or is_single_round_session(self._current_session())
        self.summary_rows_all = rows

        c_in = int(stats.get("checkedInCount", len(rows)))
        c_out = int(stats.get("checkedOutCount", 0))
        c_done = int(stats.get("completedCount", len(rows)))
        c_miss = int(stats.get("missingCheckOutCount", 0))

        self.lbl_kpi_in.setText(str(c_in))
        self.lbl_kpi_out.setText(str(c_out))
        self.lbl_kpi_done.setText(str(c_done))
        self.lbl_kpi_miss.setText(str(c_miss))

        tab_title = f"Danh sách đã điểm danh ({len(rows)})" if self.summary_is_single else f"Tổng hợp Đầu / Cuối ca ({len(rows)})"
        self.right_tabs.setTabText(0, tab_title)
        self._render_summary_page()

    def _filtered_summary_rows(self) -> list[dict]:
        q = normalize_vn(self.search_summary_input.text())
        out = []
        for r in self.summary_rows_all:
            if not self.summary_is_single and self.summary_filter != "ALL":
                if r.get("status") != self.summary_filter:
                    continue
            if q:
                hay = normalize_vn(f"{r.get('studentNo', '')} {r.get('fullName', '')} {r.get('department', '')}")
                if q not in hay:
                    continue
            out.append(r)
        return out

    def _render_summary_page(self):
        rows = self._filtered_summary_rows()
        total = len(rows)
        total_pages = max(1, math.ceil(total / self.summary_limit))
        self.summary_page = max(1, min(self.summary_page, total_pages))
        start_idx = (self.summary_page - 1) * self.summary_limit
        page_rows = rows[start_idx : start_idx + self.summary_limit]

        if self.summary_is_single:
            self.summary_table.setColumnCount(6)
            self.summary_table.setHorizontalHeaderLabels(["STT", "MSSV", "Họ và tên", "Đơn vị", "Thời gian", "Trạng thái"])
            self.summary_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
            self.summary_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        else:
            self.summary_table.setColumnCount(7)
            self.summary_table.setHorizontalHeaderLabels(["STT", "MSSV", "Họ và tên", "Đơn vị", "Đầu ca (Vào)", "Cuối ca (Ra)", "Trạng thái"])
            self.summary_table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
            self.summary_table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
            self.summary_table.horizontalHeader().setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)

        self.summary_table.setRowCount(len(page_rows))
        for i, r in enumerate(page_rows):
            stt = str(start_idx + i + 1)
            mssv = str(r.get("studentNo") or "")
            fname = str(r.get("fullName") or "")
            dept = str(r.get("department") or "—")
            st = r.get("status", "")
            if self.summary_is_single:
                t_txt = format_vn_time(r.get("checkInTime"), date_and_time=True)
                vals = [stt, mssv, fname, dept, t_txt, "Đã điểm danh"]
                status_col = 5
                is_done = True
            else:
                cin = format_vn_time(r.get("checkInTime"), date_and_time=False)
                cout = format_vn_time(r.get("checkOutTime"), date_and_time=False) if r.get("checkOutTime") else "Chưa ra"
                dur = r.get("durationMinutes")
                st_txt = f"Đủ Vào & Ra ({dur}p)" if (st == "COMPLETED" and dur is not None) else ("Đủ Vào & Ra" if st == "COMPLETED" else "Thiếu Cuối ca")
                vals = [stt, mssv, fname, dept, cin, cout, st_txt]
                status_col = 6
                is_done = st == "COMPLETED"

            for col, val in enumerate(vals):
                it = QTableWidgetItem(val)
                if col == status_col:
                    it.setForeground(QColor("#059669" if is_done else "#d97706"))
                    f = it.font()
                    f.setBold(True)
                    it.setFont(f)
                self.summary_table.setItem(i, col, it)

        if total == 0:
            self.lbl_pag_info.setText("Hiển thị 0 sinh viên")
        else:
            self.lbl_pag_info.setText(f"Hiển thị {start_idx + 1}–{min(total, start_idx + self.summary_limit)} / {total} sinh viên")
        self.lbl_page_num.setText(f"Trang {self.summary_page} / {total_pages}")
        self.btn_first.setEnabled(self.summary_page > 1)
        self.btn_prev.setEnabled(self.summary_page > 1)
        self.btn_next.setEnabled(self.summary_page < total_pages)
        self.btn_last.setEnabled(self.summary_page < total_pages)

    def _on_summary_search_changed(self, _text: str):
        self.summary_page = 1
        self._render_summary_page()

    def _on_summary_filter_changed(self, _idx: int):
        self.summary_filter = self.filter_combo.currentData() or "ALL"
        self.summary_page = 1
        self._render_summary_page()

    def _on_page_size_changed(self, _idx: int):
        self.summary_limit = int(self.page_size_combo.currentData() or 50)
        self.summary_page = 1
        self._render_summary_page()

    def _go_page(self, page: int):
        self.summary_page = max(1, page)
        self._render_summary_page()

    def _export_excel(self):
        sess = self._current_session()
        if not sess:
            return
        default_name = f"{sanitize_filename(sess.get('name', ''), 'diem-danh')}.xlsx"
        save_path, _ = QFileDialog.getSaveFileName(self, "Lưu tệp Excel điểm danh", default_name, "Tệp Excel (*.xlsx)")
        if not save_path:
            return
        try:
            res = self.http_session.get(
                f"{self.auth_info['server_url']}/api/attendance/sessions/{sess['id']}/export",
                headers=self.auth_info["headers"],
                timeout=30,
            )
            if not res.ok:
                QMessageBox.warning(self, "Lỗi xuất Excel", f"Server trả về HTTP {res.status_code}")
                return
            with open(save_path, "wb") as f:
                f.write(res.content)
            QMessageBox.information(self, "Xuất Excel thành công", f"Đã lưu file:\n{save_path}")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi xuất Excel", str(e))

    def _submit_manual_mssv(self):
        val = self.mssv_input.text().strip()
        if not val:
            return
        self.mssv_input.clear()
        if looks_like_qr(val):
            self._on_kaw_qr(val, "KAW QR (USB HID)")
        else:
            self._dispatch_scan("MSSV", val)

    def _refresh_kaw_ports(self, select_port: Optional[str] = None, select_baud: Optional[int] = None):
        cur_port = select_port if select_port is not None else (self.kaw_port_combo.currentData() or "AUTO")
        self.kaw_port_combo.blockSignals(True)
        self.kaw_port_combo.clear()
        self.kaw_port_combo.addItem("Tự động nhận cổng kết nối", "AUTO")
        self.kaw_port_combo.addItem("Chế độ bàn phím (không dùng cổng nối tiếp)", "OFF")
        for dev, desc in list_kaw_com_ports():
            short = desc if len(desc) <= 30 else desc[:27] + "..."
            self.kaw_port_combo.addItem(f"{dev} — {short}", dev)
        idx = self.kaw_port_combo.findData(cur_port)
        self.kaw_port_combo.setCurrentIndex(idx if idx >= 0 else 0)
        self.kaw_port_combo.blockSignals(False)

        if select_baud is not None:
            self.kaw_baud_combo.blockSignals(True)
            bidx = self.kaw_baud_combo.findData(select_baud)
            if bidx >= 0:
                self.kaw_baud_combo.setCurrentIndex(bidx)
            self.kaw_baud_combo.blockSignals(False)

    def _on_kaw_config_changed(self, _idx: int):
        port_mode = str(self.kaw_port_combo.currentData() or "AUTO")
        baud = int(self.kaw_baud_combo.currentData() or 9600)
        cfg = load_config()
        cfg["kaw_com_port"] = port_mode
        cfg["kaw_baud"] = baud
        save_config(cfg)
        if hasattr(self, "qr_thread"):
            self.qr_thread.configure(port_mode, baud)

    def _on_kaw_status(self, msg: str, _port_label: str, is_ready: bool):
        color = "#059669" if is_ready else "#0f766e"
        self.lbl_kaw.setText(f"● {msg}")
        self.lbl_kaw.setStyleSheet(f"color: {color}; font-size: 11px; font-weight: 600; background: transparent; border: none;")

    def _on_kaw_qr(self, qr_text: str, reader_name: str):
        cleaned = re.sub(r"[\x00-\x1F\x7F]+", "", str(qr_text or "")).strip()
        if len(cleaned) < 4:
            return
        if self.chk_web_bridge.isChecked() and hasattr(self, "ws_bridge"):
            self.ws_bridge.broadcast({"type": "qr", "qr": cleaned, "reader": reader_name})
        if self.chk_web_only.isChecked():
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #0f766e; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ GỬI MÃ QR LÊN TRÌNH DUYỆT")
            self.lbl_result_badge.setStyleSheet("color: #0f766e; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(cleaned[:48] + ("..." if len(cleaned) > 48 else ""))
            self.lbl_result_detail.setText(f"Đã gửi QR qua ws://127.0.0.1:8765 ({reader_name})")
            return
        self._dispatch_scan("QR", cleaned)

    def _reset_hid_buffer(self):
        self._hid_buf = ""
        self._hid_start_ts = 0.0
        self._hid_last_ts = 0.0
        self._hid_flush_timer.stop()

    def _emit_hid_qr(self, payload: str):
        cleaned = payload.strip()
        if len(cleaned) < 5:
            return
        now = time.time()
        if cleaned == self._hid_last_qr and (now - self._hid_last_emit_ts) < 2.2:
            return
        self._hid_last_qr = cleaned
        self._hid_last_emit_ts = now
        self._on_kaw_qr(cleaned, "KAW QR (USB HID)")

    def _flush_hid_buffer(self):
        buf = self._hid_buf
        n = len(buf)
        avg = (self._hid_last_ts - self._hid_start_ts) / max(1, n - 1) if n > 1 else 999.0
        self._reset_hid_buffer()
        if n >= 8 and avg < 0.055:
            self._emit_hid_qr(buf)

    def eventFilter(self, obj, event):
        if event.type() == QEvent.Type.KeyPress and self.isActiveWindow():
            focus_w = QApplication.focusWidget()
            # Let QLineEdit fields handle normal typing directly
            if isinstance(focus_w, QLineEdit):
                return super().eventFilter(obj, event)

            mods = event.modifiers()
            if mods & (Qt.KeyboardModifier.ControlModifier | Qt.KeyboardModifier.AltModifier | Qt.KeyboardModifier.MetaModifier):
                return super().eventFilter(obj, event)

            key = event.key()
            text = event.text() or ""
            now = time.monotonic()

            if self._hid_buf and (now - self._hid_last_ts) > 0.085:
                self._reset_hid_buffer()

            if key in (Qt.Key.Key_Return, Qt.Key.Key_Enter, Qt.Key.Key_Tab):
                n = len(self._hid_buf)
                avg = (now - self._hid_start_ts) / max(1, n - 1) if n > 1 else 999.0
                if n >= 5 and avg < 0.070:
                    payload = self._hid_buf
                    self._reset_hid_buffer()
                    self._emit_hid_qr(payload)
                    return True
                self._reset_hid_buffer()
                return super().eventFilter(obj, event)

            if len(text) == 1 and ord(text) >= 32:
                if not self._hid_buf:
                    self._hid_start_ts = now
                self._hid_buf += text
                self._hid_last_ts = now
                self._hid_flush_timer.start(160)
                return False

        return super().eventFilter(obj, event)

    def _on_nfc_status(self, msg: str, reader_name: str, is_ready: bool):
        color = "#059669" if is_ready else "#64748b"
        self.lbl_nfc.setText(f"● {msg}")
        self.lbl_nfc.setStyleSheet(f"color: {color}; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        if hasattr(self, "ws_bridge"):
            self.ws_bridge.broadcast({"type": "status", "ready": is_ready, "reader": reader_name, "message": msg})

    def _on_nfc_uid(self, uid: str, reader_name: str):
        if self.chk_web_bridge.isChecked() and hasattr(self, "ws_bridge"):
            self.ws_bridge.broadcast({"type": "uid", "uid": uid, "reader": reader_name})
        if self.chk_web_only.isChecked():
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #1e3a5f; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ GỬI MÃ THẺ LÊN TRÌNH DUYỆT")
            self.lbl_result_badge.setStyleSheet("color: #1e3a5f; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(uid)
            self.lbl_result_detail.setText(f"Đã gửi UID qua ws://127.0.0.1:8765 ({reader_name})")
            return
        self._dispatch_scan("NFC", uid)

    def _dispatch_scan(self, mode: str, value: str):
        worker = ScanWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
            mode,
            value,
            self.selected_session_id,
            self.selected_round_id,
        )
        worker.finished.connect(self._on_scan_result)
        self.workers.append(worker)
        worker.start()

    def _on_scan_result(self, mode: str, raw_val: str, data: dict):
        att = data.get("attendance") or {}
        att_status = str(att.get("status") or "").upper()
        round_name = str(att.get("roundName") or "")
        status = att_status or str(data.get("status") or ("SUCCESS" if data.get("success") else "ERROR")).upper()
        base_msg = str(att.get("message") or data.get("message") or "")
        message = f"[{round_name}] {base_msg}" if round_name else base_msg
        student = data.get("student") or {}
        full_name = student.get("fullName") or "—"
        student_no = student.get("studentNo") or raw_val

        is_dup = "DUPLICATE" in status
        is_blocked = status in ("MISSING_CHECK_IN", "ROUND_CLOSED", "SESSION_CLOSED", "NOT_REGISTERED")
        is_ok = not is_dup and not is_blocked and (status in ("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") or data.get("success") is True)

        if is_dup:
            play_beep("warn")
            self.result_frame.setStyleSheet("#resultCard { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐÃ ĐIỂM DANH LƯỢT NÀY")
            self.lbl_result_badge.setStyleSheet("color: #d97706; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#d97706")
        elif is_ok:
            play_beep("ok")
            self.result_frame.setStyleSheet("#resultCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #22c55e; border-radius: 12px; }")
            self.lbl_result_badge.setText("ĐIỂM DANH THÀNH CÔNG")
            self.lbl_result_badge.setStyleSheet("color: #059669; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})")
            badge_color = QColor("#059669")
            self._load_summary()
        else:
            play_beep("err")
            self.result_frame.setStyleSheet("#resultCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 12px; }")
            self.lbl_result_badge.setText("CHƯA ĐIỂM DANH ĐẦU CA" if status == "MISSING_CHECK_IN" else f"KHÔNG THÀNH CÔNG ({mode})")
            self.lbl_result_badge.setStyleSheet("color: #dc2626; font-size: 11px; font-weight: 700; background: transparent; border: none;")
            self.lbl_result_status.setText(f"{full_name} ({student_no})" if full_name != "—" else raw_val)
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

    def closeEvent(self, event):
        if hasattr(self, "ws_bridge"):
            self.ws_bridge.stop()
        if hasattr(self, "nfc_thread"):
            self.nfc_thread.stop()
        if hasattr(self, "qr_thread"):
            self.qr_thread.stop()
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
        QMainWindow, QDialog, QWidget { background-color: #f8fafc; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Ubuntu", "Noto Sans", sans-serif; }
        QLineEdit, QComboBox { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 10px; }
        QPushButton { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; }
        QPushButton:hover { background: #f1f5f9; }
        QPushButton:disabled { color: #94a3b8; background: #f8fafc; }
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
    try:
        from auto_updater import schedule_auto_update
        schedule_auto_update(dlg, cfg.get("server_url") or DEFAULT_SERVER_URL, "nfc", delay_ms=800)
    except Exception:
        pass
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    win = NfcPortableWindow(dlg.auth_info, http_session)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
