#!/usr/bin/env python3
"""
Core helpers, NFC PC/SC reader thread, anti-portable check, and UI utilities.
© Copyright by Truong Minh Khiem
"""
import os
import sys
import time
import winreg
from typing import Any

import requests
from PyQt6.QtCore import Qt, QThread, pyqtSignal
from PyQt6.QtGui import QColor, QPalette
from PyQt6.QtWidgets import QApplication, QFileDialog, QHeaderView, QMessageBox, QTableWidget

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

FACULTIES = [
    "Khoa Toán - Tin học", "Khoa Công nghệ Thông tin", "Khoa Vật lý", "Khoa Hóa học",
    "Khoa Sinh học", "Khoa Ngữ văn", "Khoa Lịch sử", "Khoa Địa lý", "Khoa Tiếng Anh",
    "Khoa Tiếng Pháp", "Khoa Tiếng Nga", "Khoa Tiếng Trung", "Khoa Tiếng Nhật",
    "Khoa Tiếng Hàn Quốc", "Khoa Giáo dục Chính trị", "Khoa Tâm lý học",
    "Khoa Khoa học Giáo dục", "Khoa Giáo dục Tiểu học", "Khoa Giáo dục Mầm non",
    "Khoa Giáo dục Quốc phòng", "Khoa Giáo dục Đặc biệt", "Khoa Giáo dục Thể chất",
]

HCMUE_UNITS = (
    [
        "Đoàn TNCS Hồ Chí Minh Trường", "Hội Sinh viên Việt Nam Trường", "Đảng ủy", "Công đoàn",
        "Hội đồng Trường", "Ban Giám hiệu", "Phòng Tổ chức - Hành chính", "Phòng Đào tạo",
        "Phòng Sau đại học", "Phòng Khảo thí và Đảm bảo chất lượng",
        "Phòng Khoa học Công nghệ và Môi trường - Tạp chí khoa học", "Phòng Hợp tác Quốc tế",
        "Phòng Công tác chính trị và Học sinh, sinh viên", "Phòng Quản trị - Thiết bị",
        "Phòng Kế hoạch - Tài chính", "Phòng Công nghệ Thông tin", "Phòng Thanh tra Đào tạo",
        "Trạm Y tế", "Thư viện", "Ký túc xá",
    ]
    + FACULTIES
    + ["Tổ Giáo dục Nữ công"]
    + [f"Đoàn TNCS Hồ Chí Minh {f}" for f in FACULTIES]
    + [
        "Trường Trung học Thực hành", "Viện Nghiên cứu Giáo dục",
        "Trung tâm Giáo dục trẻ khuyết tật Thuận An", "Trung tâm Ngoại ngữ", "Trung tâm Tin học",
        "Trung tâm Hỗ trợ Sinh viên và Phát triển khởi nghiệp", "Trung tâm Thể thao và giải trí",
        "Phân hiệu Long An", "Đoàn TNCS Hồ Chí Minh Phân hiệu Long An",
        "Phân hiệu Gia Lai", "Đoàn TNCS Hồ Chí Minh Phân hiệu Gia Lai",
    ]
)

TIME_SLOTS = [
    "06g30 - 09g00", "09g00 - 11g30", "06g30 - 11g00",
    "12g30 - 15g00", "15g00 - 17g00", "12g30 - 17g00",
    "17g40 - 21g00", "06g30 - 17g00",
]

PERM_DEFS = [
    ("canManageAttendance", "Quản lý điểm danh & sinh viên"),
    ("canManageVolunteer", "Quản lý kết quả ngày tình nguyện"),
    ("canCreateActivity", "Tạo & quản lý hoạt động tình nguyện"),
    ("canBookRoom", "Đăng ký mượn phòng"),
    ("canManageRooms", "Quản lý cơ sở, phòng & duyệt mượn phòng"),
]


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
    return isinstance(perms, dict) and any(v is True for v in perms.values())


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


def make_table(headers: list[str]) -> QTableWidget:
    t = QTableWidget(0, len(headers))
    t.setHorizontalHeaderLabels(headers)
    t.verticalHeader().setVisible(False)
    t.verticalHeader().setDefaultSectionSize(36)
    t.setShowGrid(False)
    t.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
    t.setSelectionBehavior(QTableWidget.SelectionBehavior.SelectRows)
    t.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
    t.setStyleSheet(
        "QTableWidget { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; outline: none; }"
        "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 6px 8px; }"
        "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; font-size: 12px; }"
    )
    return t


def download_excel(parent, http: requests.Session, url: str, default_name: str):
    path, _ = QFileDialog.getSaveFileName(parent, "Lưu file Excel", default_name, "Excel Files (*.xlsx)")
    if not path:
        return
    try:
        res = http.get(url, timeout=60)
        if not res.ok:
            QMessageBox.critical(parent, "Lỗi xuất Excel", f"HTTP {res.status_code}")
            return
        with open(path, "wb") as f:
            f.write(res.content)
        QMessageBox.information(parent, "Xuất Excel thành công", f"Đã lưu file tại:\n{path}")
    except Exception as e:
        QMessageBox.critical(parent, "Lỗi", str(e))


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


def apply_light_theme(app: QApplication):
    app.setStyle("Fusion")
    pal = QPalette()
    pal.setColor(QPalette.ColorRole.Window, QColor("#f8fafc"))
    pal.setColor(QPalette.ColorRole.WindowText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Base, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.AlternateBase, QColor("#f8fafc"))
    pal.setColor(QPalette.ColorRole.Text, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Button, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.ButtonText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Highlight, QColor("#1e3a5f"))
    pal.setColor(QPalette.ColorRole.HighlightedText, QColor("#ffffff"))
    app.setPalette(pal)
    app.setStyleSheet(
        """
        QMainWindow, QDialog, QWidget { background-color: #f8fafc; color: #0f172a; font-family: "Segoe UI"; }
        QLineEdit, QComboBox, QTextEdit, QDateEdit, QSpinBox {
            background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px;
        }
        QLineEdit:focus, QComboBox:focus, QTextEdit:focus { border: 1.5px solid #1e3a5f; }
        QPushButton { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; font-weight: 500; }
        QPushButton:hover { background: #f1f5f9; }
        QTabWidget::pane { border: 1px solid #e2e8f0; border-radius: 10px; background: #ffffff; }
        QTabBar::tab { background: #e2e8f0; color: #334155; padding: 8px 16px; border-top-left-radius: 8px; border-top-right-radius: 8px; margin-right: 4px; font-weight: 600; }
        QTabBar::tab:selected { background: #1e3a5f; color: #ffffff; }
        """
    )
