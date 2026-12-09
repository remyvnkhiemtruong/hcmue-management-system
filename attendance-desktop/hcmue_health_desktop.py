#!/usr/bin/env python3
"""
HCMUE Management System - Health Checkup Desktop Client (NFC + QR KAW -> Keyboard Wedge STT-Ten + Enter)
© Copyright 2026 by Truong Minh Khiem
"""
import ctypes
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from datetime import datetime
from typing import Any, Optional

IS_WINDOWS = sys.platform == "win32"
IS_MACOS = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")
if IS_WINDOWS:
    from ctypes import wintypes
else:
    wintypes = None

import requests
from PyQt6.QtCore import Qt, QThread, pyqtSignal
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

try:
    import serial
    import serial.tools.list_ports as serial_list_ports
    HAS_PYSERIAL = True
except Exception:
    HAS_PYSERIAL = False

DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
CONFIG_PATH = os.path.expanduser("~/.hcmue_health_desktop.json")
APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
INJECTED_TAG = 0x48434D55  # "HCMU" extraInfo marker so our hook ignores our own SendInput


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


def play_beep(kind: str):
    if not winsound:
        return
    try:
        if kind == "ok":
            winsound.Beep(1300, 100)
        elif kind == "warn":
            winsound.Beep(850, 120)
            winsound.Beep(850, 120)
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


def list_com_ports() -> list[tuple[str, str]]:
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


# ============================================================================
# Cross-platform Unicode Typing + Enter (Windows SendInput / macOS / Ubuntu)
# ============================================================================
INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
VK_RETURN = 0x0D
VK_SHIFT = 0x10
VK_CONTROL = 0x11
VK_MENU = 0x12
VK_LWIN = 0x5B
VK_RWIN = 0x5C
VK_F9 = 0x78
WH_KEYBOARD_LL = 13
WM_KEYDOWN = 0x0100
WM_SYSKEYDOWN = 0x0104
WM_QUIT = 0x0012

ULONG_PTR = ctypes.c_uint64 if ctypes.sizeof(ctypes.c_void_p) == 8 else ctypes.c_uint32

if IS_WINDOWS:
    class KEYBDINPUT(ctypes.Structure):
        _fields_ = [
            ("wVk", wintypes.WORD),
            ("wScan", wintypes.WORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class MOUSEINPUT(ctypes.Structure):
        _fields_ = [
            ("dx", wintypes.LONG),
            ("dy", wintypes.LONG),
            ("mouseData", wintypes.DWORD),
            ("dwFlags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    class HARDWAREINPUT(ctypes.Structure):
        _fields_ = [
            ("uMsg", wintypes.DWORD),
            ("wParamL", wintypes.WORD),
            ("wParamH", wintypes.WORD),
        ]

    class _INPUT_UNION(ctypes.Union):
        _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT), ("hi", HARDWAREINPUT)]

    class INPUT(ctypes.Structure):
        _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]

    class KBDLLHOOKSTRUCT(ctypes.Structure):
        _fields_ = [
            ("vkCode", wintypes.DWORD),
            ("scanCode", wintypes.DWORD),
            ("flags", wintypes.DWORD),
            ("time", wintypes.DWORD),
            ("dwExtraInfo", ULONG_PTR),
        ]

    LowLevelKeyboardProc = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)


def type_unicode_and_enter(text: str, press_enter: bool = True):
    """Paste full Vietnamese Unicode text via Clipboard + Ctrl+V + Enter (100% immune to Unikey/Shift/Word/Excel)."""
    if not text:
        return

    if IS_WINDOWS:
        user32 = ctypes.windll.user32
        user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
        user32.SendInput.restype = wintypes.UINT
        try:
            cb = QApplication.clipboard()
            if cb is not None:
                cb.setText(text)
                time.sleep(0.025)
                events: list[INPUT] = []
                # Ctrl+V
                for vk, flags in [(VK_CONTROL, 0), (0x56, 0), (0x56, KEYEVENTF_KEYUP), (VK_CONTROL, KEYEVENTF_KEYUP)]:
                    ev = INPUT(type=INPUT_KEYBOARD)
                    ev.union.ki = KEYBDINPUT(vk, 0, flags, 0, INJECTED_TAG)
                    events.append(ev)
                arr = (INPUT * len(events))(*events)
                sent = user32.SendInput(len(events), arr, ctypes.sizeof(INPUT))
                if sent > 0:
                    if press_enter:
                        time.sleep(0.03)
                        ent = (INPUT * 2)(
                            INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(VK_RETURN, 0, 0, 0, INJECTED_TAG))),
                            INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(VK_RETURN, 0, KEYEVENTF_KEYUP, 0, INJECTED_TAG))),
                        )
                        user32.SendInput(2, ent, ctypes.sizeof(INPUT))
                    return
        except Exception:
            pass
        # Fallback: SendInput Unicode
        events: list[INPUT] = []
        utf16 = text.encode("utf-16-le")
        for i in range(0, len(utf16), 2):
            code_unit = int.from_bytes(utf16[i : i + 2], "little")
            down = INPUT(type=INPUT_KEYBOARD)
            down.union.ki = KEYBDINPUT(0, code_unit, KEYEVENTF_UNICODE, 0, INJECTED_TAG)
            up = INPUT(type=INPUT_KEYBOARD)
            up.union.ki = KEYBDINPUT(0, code_unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, 0, INJECTED_TAG)
            events.append(down)
            events.append(up)

        if press_enter:
            ent_down = INPUT(type=INPUT_KEYBOARD)
            ent_down.union.ki = KEYBDINPUT(VK_RETURN, 0, 0, 0, INJECTED_TAG)
            ent_up = INPUT(type=INPUT_KEYBOARD)
            ent_up.union.ki = KEYBDINPUT(VK_RETURN, 0, KEYEVENTF_KEYUP, 0, INJECTED_TAG)
            events.append(ent_down)
            events.append(ent_up)

        arr = (INPUT * len(events))(*events)
        user32.SendInput(len(events), arr, ctypes.sizeof(INPUT))
        return

    if IS_MACOS:
        try:
            subprocess.run(["pbcopy"], input=text.encode("utf-8"), check=True)
            script = 'tell application "System Events" to keystroke "v" using command down'
            if press_enter:
                script += '\ndelay 0.05\ntell application "System Events" to key code 36'
            subprocess.run(["osascript", "-e", script], check=False)
        except Exception:
            pass
        return

    if IS_LINUX:
        try:
            if shutil.which("xdotool"):
                if shutil.which("xclip"):
                    subprocess.run(["xclip", "-selection", "clipboard"], input=text.encode("utf-8"), check=False)
                    subprocess.run(["xdotool", "key", "--clearmodifiers", "ctrl+v"], check=False)
                else:
                    subprocess.run(["xdotool", "type", "--clearmodifiers", "--delay", "5", text], check=False)
                if press_enter:
                    time.sleep(0.04)
                    subprocess.run(["xdotool", "key", "--clearmodifiers", "Return"], check=False)
            elif shutil.which("wtype"):
                cmd = ["wtype", text]
                if press_enter:
                    cmd += ["-k", "Return"]
                subprocess.run(cmd, check=False)
        except Exception:
            pass


class GlobalHidQrHookThread(QThread):
    """
    Captures KAW USB HID barcode/QR scanner input globally across Windows
    and swallows raw QR characters so ZERO raw QR text ever leaks into Excel / HIS!
    Press F9 anytime to toggle capture on/off.
    """

    qr_detected = pyqtSignal(str, str)
    hotkey_toggle = pyqtSignal()

    def __init__(self):
        super().__init__()
        self._active = False
        self._swallow_hid = True
        self._own_pid = os.getpid()
        self._thread_id: Optional[int] = None
        self._buf = ""
        self._last_ts = 0.0
        self._last_qr = ""
        self._last_emit = 0.0
        self._hook_id = None
        self._proc_ref = None

    def set_capture(self, active: bool, swallow_hid: bool):
        self._active = active
        self._swallow_hid = swallow_hid
        self._buf = ""

    def stop(self):
        self._active = False
        if IS_WINDOWS and self._thread_id:
            try:
                ctypes.windll.user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
            except Exception:
                pass
        self.wait(1500)

    def _vk_to_char(self, vk: int, scan: int) -> str:
        user32 = ctypes.windll.user32
        state = (ctypes.c_ubyte * 256)()
        if user32.GetKeyState(VK_SHIFT) & 0x8000:
            state[VK_SHIFT] = 0x80
        buf = ctypes.create_unicode_buffer(8)
        n = user32.ToUnicode(vk, scan, state, buf, 8, 0)
        if n > 0:
            return buf.value[:n]
        return ""

    def _is_own_window_foreground(self) -> bool:
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return False
        pid = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        return pid.value == self._own_pid

    def run(self):
        if IS_WINDOWS:
            user32 = ctypes.windll.user32
            kernel32 = ctypes.windll.kernel32
            user32.SetWindowsHookExW.argtypes = [ctypes.c_int, LowLevelKeyboardProc, wintypes.HINSTANCE, wintypes.DWORD]
            user32.SetWindowsHookExW.restype = wintypes.HHOOK
            user32.CallNextHookEx.argtypes = [wintypes.HHOOK, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM]
            user32.CallNextHookEx.restype = ctypes.c_ssize_t
            user32.UnhookWindowsHookEx.argtypes = [wintypes.HHOOK]
            user32.UnhookWindowsHookEx.restype = wintypes.BOOL
            user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
            user32.GetMessageW.restype = wintypes.BOOL
            user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
            user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
            user32.PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
            user32.PostThreadMessageW.restype = wintypes.BOOL
            user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
            user32.GetAsyncKeyState.restype = ctypes.c_short
            kernel32.GetCurrentThreadId.argtypes = []
            kernel32.GetCurrentThreadId.restype = wintypes.DWORD

        import kaw_raw_input as kri
        self._thread_id = kernel32.GetCurrentThreadId()
        self._in_burst = False
        self._fast_pairs = 0
        self._leaked_chars = 0
        self._shift_down = False
        WM_KEYUP = 0x0101
        WM_SYSKEYUP = 0x0105

        def callback(nCode, wParam, lParam):
            try:
                if nCode >= 0:
                    kb = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents

                    # Always pass through our own SendInput Unicode keystrokes!
                    if kb.dwExtraInfo == INJECTED_TAG or (kb.flags & 0x10):
                        return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

                    is_down = wParam in (WM_KEYDOWN, WM_SYSKEYDOWN)
                    is_up = wParam in (WM_KEYUP, WM_SYSKEYUP)
                    vk = kb.vkCode

                    # NEVER swallow Shift/Ctrl/Alt/Win so real keyboard modifiers NEVER get stuck!
                    if vk in (kri.VK_SHIFT, kri.VK_LSHIFT, kri.VK_RSHIFT):
                        self._shift_down = is_down
                        return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

                    # F9 global hotkey toggles active state
                    if is_down and vk == VK_F9:
                        self.hotkey_toggle.emit()
                        return 1

                    if self._active and self._swallow_hid:
                        now = time.monotonic()
                        # Reset burst state after 180ms of silence
                        if self._buf and (now - self._last_ts) > 0.18:
                            self._buf = ""
                            self._in_burst = False
                            self._fast_pairs = 0
                            self._leaked_chars = 0

                        if is_up:
                            if self._in_burst:
                                return 1
                            return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

                        if is_down:
                            ctrl = bool(user32.GetAsyncKeyState(VK_CONTROL) & 0x8000)
                            alt = bool(user32.GetAsyncKeyState(VK_MENU) & 0x8000)
                            win = bool((user32.GetAsyncKeyState(VK_LWIN) | user32.GetAsyncKeyState(VK_RWIN)) & 0x8000)
                            if not (ctrl or alt or win):
                                if vk in (VK_RETURN, 0x09):
                                    if self._in_burst and len(self._buf.strip()) >= 4:
                                        payload = self._buf.strip()
                                        leaked = self._leaked_chars
                                        self._buf = ""
                                        self._in_burst = False
                                        self._fast_pairs = 0
                                        self._leaked_chars = 0
                                        ts_now = time.time()
                                        if payload != self._last_qr or (ts_now - self._last_emit) >= 2.0:
                                            self._last_qr = payload
                                            self._last_emit = ts_now
                                            self.qr_detected.emit(payload, f"KAW_HOOK:{leaked}")
                                        return 1  # Swallow Enter completely!
                                    self._buf = ""
                                    self._in_burst = False
                                    self._fast_pairs = 0
                                    self._leaked_chars = 0
                                    return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

                                ch = kri.vk_to_char(vk, self._shift_down)
                                if ch:
                                    gap = now - self._last_ts if self._buf else 999.0
                                    self._last_ts = now
                                    if self._in_burst:
                                        self._buf += ch
                                        return 1  # Swallow KAW scanner burst completely!
                                    if self._buf and gap < 0.12:
                                        self._buf += ch
                                        if gap < 0.035:
                                            self._fast_pairs += 1
                                        # Trigger swallow on 2 ultra-fast pairs (<35ms) OR "http" prefix (works at any KAW speed!)
                                        if self._fast_pairs >= 2 or self._buf.lower().startswith("http"):
                                            self._in_burst = True
                                            return 1  # Swallow this char and all remaining URL chars!
                                        self._leaked_chars += 1
                                    else:
                                        # Normal human typing: pass through untouched
                                        self._buf = ch
                                        self._fast_pairs = 0
                                        self._leaked_chars = 1
                                        self._in_burst = False
            except Exception:
                pass

            return user32.CallNextHookEx(self._hook_id, nCode, wParam, lParam)

        self._proc_ref = LowLevelKeyboardProc(callback)
        self._hook_id = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self._proc_ref, None, 0)
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))
        if self._hook_id:
            user32.UnhookWindowsHookEx(self._hook_id)
            self._hook_id = None


class NfcReaderThread(QThread):
    uid_detected = pyqtSignal(str, str)
    reader_status = pyqtSignal(str, bool)

    def __init__(self, debounce_sec: float = 2.8):
        super().__init__()
        self.debounce_sec = debounce_sec
        self._running = True
        self._active = False
        self._last_uid = ""
        self._last_ts = 0.0

    def set_active(self, active: bool):
        self._active = active

    def stop(self):
        self._running = False
        self.wait(1500)

    def run(self):
        if not HAS_PYSCARD:
            self.reader_status.emit("Chưa cài đặt trình điều khiển đầu đọc thẻ NFC", False)
            return

        last_status = ""
        while self._running:
            try:
                rlist = pcsc_readers()
                if not rlist:
                    msg = "NFC: Chưa kết nối đầu đọc thẻ"
                    if msg != last_status:
                        self.reader_status.emit(msg, False)
                        last_status = msg
                    time.sleep(1.0)
                    continue

                acr_picc = [r for r in rlist if ("acr1252" in str(r).lower() or "arc1252" in str(r).lower()) and "picc" in str(r).lower()]
                acr_any = [r for r in rlist if "acr1252" in str(r).lower() or "arc1252" in str(r).lower()]
                reader = acr_picc[0] if acr_picc else (acr_any[0] if acr_any else rlist[0])
                reader_name = str(reader)
                msg = f"NFC sẵn sàng: {reader_name}"
                if msg != last_status:
                    self.reader_status.emit(msg, True)
                    last_status = msg

                if not self._active:
                    time.sleep(0.3)
                    continue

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
                msg = f"NFC lỗi: {e}"
                if msg != last_status:
                    self.reader_status.emit(msg, False)
                    last_status = msg
                time.sleep(1.0)
            time.sleep(0.22)


class KawQrSerialThread(QThread):
    qr_detected = pyqtSignal(str, str)
    qr_status = pyqtSignal(str, bool)

    def __init__(self, port_mode: str = "AUTO", baudrate: int = 9600, debounce_sec: float = 2.2):
        super().__init__()
        self.port_mode = port_mode
        self.baudrate = baudrate
        self.debounce_sec = debounce_sec
        self._running = True
        self._active = False
        self._reload = False
        self._last_qr = ""
        self._last_ts = 0.0

    def set_active(self, active: bool):
        self._active = active

    def configure(self, port_mode: str, baudrate: int):
        self.port_mode = port_mode
        self.baudrate = baudrate
        self._reload = True

    def stop(self):
        self._running = False
        self._reload = True
        self.wait(1500)

    def _pick_port(self) -> tuple[str, str]:
        if self.port_mode == "OFF":
            return "", ""
        ports = list_com_ports()
        if self.port_mode == "AUTO":
            if not ports:
                return "", ""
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
        if not self._active:
            return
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
            self.qr_status.emit("Máy quét QR: Sẵn sàng", False)
            return

        last_status = ""
        while self._running:
            self._reload = False
            if self.port_mode == "OFF":
                msg = "Máy quét QR: Chế độ bàn phím"
                if msg != last_status:
                    self.qr_status.emit(msg, True)
                    last_status = msg
                time.sleep(0.5)
                continue

            dev, _ = self._pick_port()
            if not dev:
                msg = "Máy quét QR: Sẵn sàng (chế độ bàn phím)"
                if msg != last_status:
                    self.qr_status.emit(msg, True)
                    last_status = msg
                time.sleep(1.5)
                continue

            ser = None
            try:
                ser = serial.Serial(dev, baudrate=self.baudrate, timeout=0.12)
                label = f"KAW QR ({dev})"
                msg = f"QR KAW sẵn sàng: {dev} ({self.baudrate})"
                if msg != last_status:
                    self.qr_status.emit(msg, True)
                    last_status = msg
                buf = ""
                last_rx = 0.0
                while self._running and not self._reload:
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
                msg = f"QR KAW ({dev}): lỗi COM ({e})"
                if msg != last_status:
                    self.qr_status.emit(msg, False)
                    last_status = msg
                time.sleep(1.5)
            finally:
                if ser:
                    try:
                        ser.close()
                    except Exception:
                        pass


class HealthScanWorker(QThread):
    """
    1. Calls /api/scan/nfc or /api/scan/qr (full RFID auto-register / auto-replace + attendance recording).
    2. Calls /api/health-checkups/check-in-student to get STT-FullName & mark examined today.
    """

    result_ready = pyqtSignal(dict)

    def __init__(
        self,
        http_session: requests.Session,
        server_url: str,
        headers: dict,
        mode: str,
        value: str,
        session_id: Optional[str],
        round_id: Optional[str],
        mark_examined: bool,
        round_type: str,
        source: str,
    ):
        super().__init__()
        self.http_session = http_session
        self.server_url = server_url.rstrip("/")
        self.headers = headers
        self.mode = mode  # "NFC" or "QR"
        self.value = value
        self.session_id = session_id
        self.round_id = round_id
        self.mark_examined = mark_examined
        self.round_type = round_type
        self.source = source

    def run(self):
        try:
            payload: dict[str, Any] = {
                "platform": f"DESKTOP_HEALTH_{self.mode}_{platform.system().upper()}",
                "requestId": str(uuid.uuid4()),
            }
            if self.mode == "NFC":
                payload["uid"] = self.value
                endpoint = "/api/scan/nfc"
            else:
                payload["qr"] = self.value
                endpoint = "/api/scan/qr"

            if self.session_id:
                payload["sessionId"] = self.session_id
            if self.round_id:
                payload["roundId"] = self.round_id

            res = self.http_session.post(
                f"{self.server_url}{endpoint}",
                headers=self.headers,
                json=payload,
                timeout=12,
            )
            scan_data = res.json() if res.content else {}
            student = scan_data.get("student") or {}
            student_no = student.get("studentNo")
            full_name = student.get("fullName") or ""

            attendance = scan_data.get("attendance") or {}
            attendance_status = attendance.get("status")
            if not res.ok or not scan_data.get("success") or not student_no or attendance_status not in ("RECORDED", "DUPLICATE"):
                self.result_ready.emit({
                    "ok": False,
                    "mode": self.mode,
                    "message": scan_data.get("message") or f"Không tìm thấy sinh viên ({self.mode})",
                    "rfidStatus": scan_data.get("status", "ERROR"),
                })
                return

            # Fetch Health Checkup STT-FullName & mark examined
            hc_res = self.http_session.post(
                f"{self.server_url}/api/health-checkups/check-in-student",
                headers=self.headers,
                json={"studentNo": student_no, "sessionId": self.session_id, "markExamined": self.mark_examined},
                timeout=10,
            )
            hc_json = hc_res.json() if hc_res.content else {}
            if not hc_res.ok or not hc_json.get("success"):
                self.result_ready.emit({
                    "ok": False,
                    "mode": self.mode,
                    "message": hc_json.get("message") or f"Không thể tải hồ sơ khám (HTTP {hc_res.status_code})",
                })
                return
            hc_data = hc_json.get("data") or {}
            keyboard_text = hc_data.get("keyboardText") or full_name

            rfid_note = ""
            st = str(scan_data.get("status") or "").upper()
            if st == "RFID_REGISTERED":
                rfid_note = "Đã tự động thêm RFID mới"
            elif st == "RFID_REPLACED":
                rfid_note = "Đã tự động thay thế RFID mới"
            elif (scan_data.get("attendance") or {}).get("status") == "DUPLICATE":
                rfid_note = "Đã điểm danh trước đó (vẫn điền STT-Tên)"
            else:
                rfid_note = "Đã điểm danh & ghi nhận khám"

            self.result_ready.emit({
                "ok": True,
                "mode": self.mode,
                "studentNo": student_no,
                "fullName": hc_data.get("fullName") or full_name,
                "stt": hc_data.get("stt"),
                "keyboardText": keyboard_text,
                "roundType": self.round_type,
                "source": self.source,
                "rfidStatus": st,
                "rfidNote": rfid_note,
            })
        except Exception as e:
            self.result_ready.emit({
                "ok": False,
                "mode": self.mode,
                "message": f"Lỗi kết nối: {e}",
                "rfidStatus": "ERROR",
            })


class AuthDialog(QDialog):
    def __init__(self, cfg: dict, http_session: requests.Session, parent=None):
        super().__init__(parent)
        self.cfg = cfg
        self.http_session = http_session
        self.auth_info: dict[str, Any] = {}
        self.setWindowTitle("HCMUE — Tiếp nhận Khám sức khỏe")
        self.setMinimumWidth(420)
        self._build_ui()

    def _build_ui(self):
        lay = QVBoxLayout(self)
        lay.setSpacing(12)
        lay.setContentsMargins(24, 22, 24, 18)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo_lbl = QLabel()
            pix = QPixmap(logo_path).scaled(54, 54, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            logo_lbl.setPixmap(pix)
            logo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(logo_lbl)

        title = QLabel("HCMUE — Khám sức khỏe (NFC & QR)")
        title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.addWidget(title)

        srv_form = QFormLayout()
        self.server_input = QLineEdit(self.cfg.get("server_url", DEFAULT_SERVER))
        srv_form.addRow("Máy chủ:", self.server_input)
        lay.addLayout(srv_form)

        tabs = QTabWidget()

        t_acc = QWidget()
        f_acc = QFormLayout(t_acc)
        self.user_input = QLineEdit(self.cfg.get("last_username", "admin"))
        self.pass_input = QLineEdit()
        self.pass_input.setEchoMode(QLineEdit.EchoMode.Password)
        f_acc.addRow("Tên đăng nhập:", self.user_input)
        f_acc.addRow("Mật khẩu:", self.pass_input)
        btn_login = QPushButton("Đăng nhập")
        btn_login.setStyleSheet("background:#0f766e;color:white;padding:8px;border-radius:6px;font-weight:bold;border:none;")
        btn_login.clicked.connect(self._do_login)
        f_acc.addRow(btn_login)
        tabs.addTab(t_acc, "Tài khoản")

        t_pair = QWidget()
        f_pair = QFormLayout(t_pair)
        self.pair_input = QLineEdit()
        self.dev_name_input = QLineEdit(f"Khám sức khỏe ({platform.node()})")
        f_pair.addRow("Mã ghép nối:", self.pair_input)
        f_pair.addRow("Tên thiết bị:", self.dev_name_input)
        btn_pair = QPushButton("Ghép nối thiết bị")
        btn_pair.setStyleSheet("background:#1e3a5f;color:white;padding:8px;border-radius:6px;font-weight:bold;border:none;")
        btn_pair.clicked.connect(self._do_pair)
        f_pair.addRow(btn_pair)
        if self.cfg.get("device_token"):
            btn_saved = QPushButton(f"Dùng thiết bị đã lưu ({self.cfg.get('device_name', 'KSK')})")
            btn_saved.clicked.connect(self._use_saved)
            f_pair.addRow(btn_saved)
        tabs.addTab(t_pair, "Ghép nối Thiết bị")

        lay.addWidget(tabs)
        self.pass_input.returnPressed.connect(self._do_login)

    def _do_login(self):
        server = self.server_input.text().strip().rstrip("/")
        username = self.user_input.text().strip()
        password = self.pass_input.text()
        if not server or not username or not password:
            return
        try:
            res = self.http_session.post(f"{server}/api/auth/login", json={"username": username, "password": password}, timeout=12)
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.critical(self, "Đăng nhập thất bại", data.get("message") or "Sai thông tin đăng nhập")
                return
            is_admin = data.get("accountType") == "ADMIN"
            perms = (data.get("student") or {}).get("permissions") or {}
            if not is_admin and not perms.get("canInputHealthCheckup"):
                QMessageBox.warning(self, "Không có quyền", "Chỉ quản trị viên hoặc sinh viên được phân công khám sức khỏe mới được sử dụng công cụ này.")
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
        code = self.pair_input.text().strip().upper()
        name = self.dev_name_input.text().strip() or f"KSK ({platform.node()})"
        if not server or not code:
            return
        try:
            res = self.http_session.post(
                f"{server}/api/devices/pair",
                json={"code": code, "name": name, "deviceType": "PC_BRIDGE", "platform": "HEALTH_DESKTOP", "capabilities": {"nfc": True, "qr": True}},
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
        self.auth_info = {"mode": "DEVICE", "server_url": server, "label": f"Thiết bị: {self.cfg.get('device_name', 'KSK')}", "headers": {"x-device-token": self.cfg["device_token"]}}
        self.accept()


class HealthDesktopWindow(QMainWindow):
    def __init__(self, auth_info: dict, http_session: requests.Session):
        super().__init__()
        self.auth_info = auth_info
        self.http_session = http_session
        self.active = False
        self.session_id: Optional[str] = None
        self.rounds_by_type: dict[str, str] = {}
        self.session_name: str = ""
        self.workers: list[HealthScanWorker] = []
        self.scan_count = 0

        self.setWindowTitle("HCMUE — Khám sức khỏe (Tự điền STT-Tên)")
        self.resize(860, 620)
        self._build_ui()

        cfg = load_config()
        kaw_port = cfg.get("kaw_com_port", "AUTO")
        kaw_baud = int(cfg.get("kaw_baud", 9600))
        self._refresh_com_ports(select_port=kaw_port, select_baud=kaw_baud)

        self.nfc_thread = NfcReaderThread(debounce_sec=2.8)
        self.nfc_thread.uid_detected.connect(self._on_nfc_uid)
        self.nfc_thread.reader_status.connect(self._on_nfc_status)
        self.nfc_thread.start()

        self.qr_thread = KawQrSerialThread(port_mode=kaw_port, baudrate=kaw_baud, debounce_sec=2.2)
        self.qr_thread.qr_detected.connect(self._on_qr_scanned)
        self.qr_thread.qr_status.connect(self._on_qr_status)
        self.qr_thread.start()

        # ZERO keyboard hook (real keyboard is 100% untouched!).
        # Supports BOTH hardware-direct modes:
        # 1) USB-COM (Virtual Serial Port via self.qr_thread)
        # 2) Direct WinUSB (VID_9901&PID_0301 via self.winusb_thread when bound with Zadig)
        # 3) Fallback Qt Main-Thread Raw Input (read-only VID_9901&PID_0301)
        self.hid_hook = None
        self.winusb_thread = None
        try:
            from kaw_winusb_reader import KawWinUsbThread
            self.winusb_thread = KawWinUsbThread(debounce_sec=2.0)
            self.winusb_thread.qr_detected.connect(self._on_qr_scanned)
            self.winusb_thread.qr_status.connect(self._on_qr_status)
            self.winusb_thread.start()
        except Exception:
            self.winusb_thread = None

        self.kaw_raw_thread = None
        self._kaw_raw_registered = False
        self._kaw_device_cache = {}
        self._kaw_buf = []
        self._kaw_shift = False
        self._kaw_last_qr = ""
        self._kaw_last_ts = 0.0
        self._last_scan_source = ""

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(16, 14, 16, 12)
        root.setSpacing(12)

        # Header
        hdr = QFrame()
        hdr.setObjectName("hdr")
        hdr.setStyleSheet("#hdr { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        hl = QHBoxLayout(hdr)
        hl.setContentsMargins(16, 10, 16, 10)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo = QLabel()
            logo.setPixmap(QPixmap(logo_path).scaled(34, 34, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
            logo.setStyleSheet("background: transparent; border: none;")
            hl.addWidget(logo)

        tb = QVBoxLayout()
        t1 = QLabel("HCMUE — Tiếp nhận Khám sức khỏe (Tự điền STT - Họ tên)")
        t1.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        t1.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        t2 = QLabel(f"{self.auth_info['label']}  •  {self.auth_info['server_url']}")
        t2.setStyleSheet("color: #64748b; font-size: 11px; background: transparent; border: none;")
        tb.addWidget(t1)
        tb.addWidget(t2)
        hl.addLayout(tb)
        hl.addStretch()

        hw = QVBoxLayout()
        self.lbl_nfc = QLabel("● NFC: Đang kiểm tra...")
        self.lbl_nfc.setAlignment(Qt.AlignmentFlag.AlignRight)
        self.lbl_nfc.setStyleSheet("color: #64748b; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        self.lbl_qr = QLabel("● QR KAW: Đang kiểm tra...")
        self.lbl_qr.setAlignment(Qt.AlignmentFlag.AlignRight)
        self.lbl_qr.setStyleSheet("color: #0f766e; font-size: 11px; font-weight: 600; background: transparent; border: none;")
        hw.addWidget(self.lbl_nfc)
        hw.addWidget(self.lbl_qr)
        hl.addLayout(hw)
        root.addWidget(hdr)

        # Control Card
        ctrl = QFrame()
        ctrl.setObjectName("ctrl")
        ctrl.setStyleSheet("#ctrl { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        cl = QVBoxLayout(ctrl)
        cl.setContentsMargins(16, 14, 16, 14)
        cl.setSpacing(10)

        top_row = QHBoxLayout()
        self.btn_activate = QPushButton("Kích hoạt tiếp nhận")
        self.btn_activate.setMinimumHeight(46)
        self.btn_activate.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        self.btn_activate.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:10px;padding:0 20px;")
        self.btn_activate.clicked.connect(self._toggle_activate)
        top_row.addWidget(self.btn_activate, 1)

        self.lbl_session = QLabel("Chưa kích hoạt — Nhấn Kích hoạt để tự tạo buổi điểm danh khám sức khỏe hôm nay")
        self.lbl_session.setWordWrap(True)
        self.lbl_session.setStyleSheet("color: #475569; font-size: 12px; font-weight: 600; padding-left: 10px; background: transparent; border: none;")
        top_row.addWidget(self.lbl_session, 1)
        cl.addLayout(top_row)

        zone_row = QHBoxLayout()
        zone_row.setSpacing(8)
        lbl_zone = QLabel("Khu vực đặt máy:")
        lbl_zone.setStyleSheet("color: #0f172a; font-size: 12px; font-weight: 700;")
        self.zone_combo = QComboBox()
        self.zone_combo.addItem("Khu vực Check-in (Tiếp nhận — điền STT-Họ tên + Enter)", "CHECK_IN")
        self.zone_combo.addItem("Khu vực Check-out (Khám xong — Tự tích Đã khám, chờ nhập liệu)", "CHECK_OUT")
        self.zone_combo.currentIndexChanged.connect(
            lambda: self.chk_mark_examined.setChecked(self.zone_combo.currentData() == "CHECK_OUT")
        )
        zone_row.addWidget(lbl_zone)
        zone_row.addWidget(self.zone_combo, 1)
        cl.addLayout(zone_row)

        opts_row = QHBoxLayout()
        opts_row.setSpacing(14)
        self.chk_swallow_hid = QCheckBox("Chặn ký tự thô từ máy quét QR (chỉ điền STT - Họ tên)")
        self.chk_swallow_hid.setChecked(True)
        self.chk_swallow_hid.stateChanged.connect(self._sync_hook_state)
        self.chk_mark_examined = QCheckBox("Tự đánh dấu Đã khám (chờ nhập liệu) — bật khi ở Khu vực Check-out")
        self.chk_mark_examined.setChecked(False)
        self.chk_on_top = QCheckBox("Luôn nổi trên cùng")
        self.chk_on_top.stateChanged.connect(self._toggle_on_top)
        opts_row.addWidget(self.chk_swallow_hid)
        opts_row.addWidget(self.chk_mark_examined)
        opts_row.addWidget(self.chk_on_top)
        opts_row.addStretch()
        cl.addLayout(opts_row)

        com_row = QHBoxLayout()
        com_row.setSpacing(8)
        lbl_com = QLabel("Cổng kết nối máy quét QR (tùy chọn):")
        lbl_com.setStyleSheet("color: #475569; font-size: 11px; font-weight: 600;")
        self.com_combo = QComboBox()
        self.com_combo.currentIndexChanged.connect(self._on_com_changed)
        self.baud_combo = QComboBox()
        self.baud_combo.addItem("9600", 9600)
        self.baud_combo.addItem("115200", 115200)
        self.baud_combo.currentIndexChanged.connect(self._on_com_changed)
        btn_ref = QPushButton("Quét lại cổng")
        btn_ref.clicked.connect(lambda: self._refresh_com_ports())
        com_row.addWidget(lbl_com)
        com_row.addWidget(self.com_combo, 1)
        com_row.addWidget(self.baud_combo)
        com_row.addWidget(btn_ref)
        cl.addLayout(com_row)
        root.addWidget(ctrl)

        # Last Result Banner
        self.res_card = QFrame()
        self.res_card.setObjectName("resCard")
        self.res_card.setStyleSheet("#resCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 5px solid #94a3b8; border-radius: 12px; }")
        rl = QVBoxLayout(self.res_card)
        rl.setContentsMargins(16, 12, 16, 12)
        self.lbl_res_title = QLabel("Sẵn sàng — Nhấn Kích hoạt, sau đó đặt con trỏ vào ô Excel / phần mềm khám sức khỏe")
        self.lbl_res_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        self.lbl_res_title.setStyleSheet("color: #0f172a; background: transparent; border: none;")
        self.lbl_res_sub = QLabel("Khi sinh viên chạm thẻ NFC hoặc quét QR KAW, máy sẽ tự điền chính xác: STT-Họ và tên rồi nhấn Enter (không hiện mã thô).")
        self.lbl_res_sub.setStyleSheet("color: #64748b; font-size: 12px; background: transparent; border: none;")
        rl.addWidget(self.lbl_res_title)
        rl.addWidget(self.lbl_res_sub)
        root.addWidget(self.res_card)

        # History Table
        self.table = QTableWidget(0, 5)
        self.table.setHorizontalHeaderLabels(["Thời gian", "Chuỗi đã gõ (STT-Tên)", "MSSV", "Nguồn", "Trạng thái / RFID"])
        self.table.verticalHeader().setVisible(False)
        self.table.verticalHeader().setDefaultSectionSize(34)
        self.table.setShowGrid(False)
        self.table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.table.setStyleSheet(
            "QTableWidget { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; }"
            "QTableWidget::item { border-bottom: 1px solid #f1f5f9; padding: 5px 8px; }"
            "QHeaderView::section { background: #f8fafc; color: #475569; padding: 8px; border: none; border-bottom: 1px solid #e2e8f0; font-weight: 600; }"
        )
        self.table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.table.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        self.table.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        root.addWidget(self.table, 1)

        footer = QLabel("Phím tắt F9: Bật / Tạm dừng kích hoạt nhanh  •  © Copyright 2026 by Truong Minh Khiem")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94a3b8; font-size: 11px;")
        root.addWidget(footer)

    def _toggle_on_top(self, state: int):
        flags = self.windowFlags()
        if state == Qt.CheckState.Checked.value:
            self.setWindowFlags(flags | Qt.WindowType.WindowStaysOnTopHint)
        else:
            self.setWindowFlags(flags & ~Qt.WindowType.WindowStaysOnTopHint)
        self.show()

    def _refresh_com_ports(self, select_port: Optional[str] = None, select_baud: Optional[int] = None):
        cur = select_port if select_port is not None else (self.com_combo.currentData() or "AUTO")
        self.com_combo.blockSignals(True)
        self.com_combo.clear()
        self.com_combo.addItem("Tự động nhận cổng kết nối", "AUTO")
        self.com_combo.addItem("Chế độ bàn phím (không dùng cổng nối tiếp)", "OFF")
        for dev, desc in list_com_ports():
            self.com_combo.addItem(f"{dev} — {desc[:30]}", dev)
        idx = self.com_combo.findData(cur)
        self.com_combo.setCurrentIndex(idx if idx >= 0 else 0)
        self.com_combo.blockSignals(False)

        if select_baud is not None:
            self.baud_combo.blockSignals(True)
            bidx = self.baud_combo.findData(select_baud)
            if bidx >= 0:
                self.baud_combo.setCurrentIndex(bidx)
            self.baud_combo.blockSignals(False)

    def _on_com_changed(self, _idx: int):
        port = str(self.com_combo.currentData() or "AUTO")
        baud = int(self.baud_combo.currentData() or 9600)
        cfg = load_config()
        cfg["kaw_com_port"] = port
        cfg["kaw_baud"] = baud
        save_config(cfg)
        if hasattr(self, "qr_thread"):
            self.qr_thread.configure(port, baud)

    def _sync_hook_state(self):
        if getattr(self, "hid_hook", None):
            self.hid_hook.set_capture(self.active, self.chk_swallow_hid.isChecked())
        if getattr(self, "winusb_thread", None):
            self.winusb_thread.set_active(self.active)

    def _toggle_activate(self):
        if self.active:
            self.active = False
            self.nfc_thread.set_active(False)
            self.qr_thread.set_active(False)
            self._sync_hook_state()
            self.btn_activate.setText("Kích hoạt tiếp nhận")
            self.btn_activate.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:10px;padding:0 20px;")
            self.lbl_session.setText("Đã tạm dừng đọc NFC & QR (nhấn Kích hoạt hoặc F9 để tiếp tục)")
            self.lbl_session.setStyleSheet("color: #64748b; font-size: 12px; font-weight: 600; padding-left: 10px;")
            return

        # Activate: auto-create/open today's Health Checkup Attendance Session
        try:
            res = self.http_session.post(
                f"{self.auth_info['server_url']}/api/health-checkups/session/activate",
                headers=self.auth_info["headers"],
                json={},
                timeout=12,
            )
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.critical(self, "Không thể kích hoạt", data.get("message") or f"HTTP {res.status_code}")
                return
            sess = data.get("session") or {}
            rounds = {r.get("roundType"): r["id"] for r in sess.get("rounds", []) if r.get("id")}
            if not sess.get("id") or not all(rounds.get(kind) for kind in ("CHECK_IN", "CHECK_OUT")):
                QMessageBox.critical(self, "Không thể kích hoạt", "Buổi khám chưa có đủ lượt vào và lượt ra.")
                return
            self.session_id = sess["id"]
            self.rounds_by_type = rounds
            self.session_name = sess.get("name") or "Khám sức khỏe sinh viên"
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối máy chủ", str(e))
            return

        self.active = True
        self.nfc_thread.set_active(True)
        self.qr_thread.set_active(True)
        self._sync_hook_state()
        play_beep("ok")

        self.btn_activate.setText("Đang hoạt động — Nhấn để tạm dừng")
        self.btn_activate.setStyleSheet("background:#dc2626;color:white;border:none;border-radius:10px;padding:0 20px;")
        self.lbl_session.setText(f"ĐANG HOẠT ĐỘNG • Buổi: {self.session_name}")
        self.lbl_session.setStyleSheet("color: #059669; font-size: 12px; font-weight: 700; padding-left: 10px;")
        self.res_card.setStyleSheet("#resCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 5px solid #16a34a; border-radius: 12px; }")
        self.lbl_res_title.setText("Đã kích hoạt. Hãy đặt con trỏ chuột vào ô cần nhập trên Excel hoặc phần mềm khám...")
        self.lbl_res_sub.setText("Chạm thẻ NFC hoặc quét QR KAW — máy sẽ tự gõ STT-Họ và tên rồi Enter.")

    def showEvent(self, event):
        super().showEvent(event)
        if not self._kaw_raw_registered and sys.platform == "win32":
            self._kaw_raw_registered = True
            self._register_kaw_raw_input()

    def _register_kaw_raw_input(self):
        try:
            from ctypes import wintypes
            import kaw_raw_input as kri
            self._kri = kri
            user32 = ctypes.windll.user32
            user32.RegisterRawInputDevices.argtypes = [ctypes.POINTER(kri.RAWINPUTDEVICE), wintypes.UINT, wintypes.UINT]
            user32.RegisterRawInputDevices.restype = wintypes.BOOL
            user32.GetRawInputData.argtypes = [wintypes.HANDLE, wintypes.UINT, wintypes.LPVOID, ctypes.POINTER(wintypes.UINT), wintypes.UINT]
            user32.GetRawInputData.restype = wintypes.UINT
            user32.GetRawInputDeviceInfoW.argtypes = [wintypes.HANDLE, wintypes.UINT, wintypes.LPVOID, ctypes.POINTER(wintypes.UINT)]
            user32.GetRawInputDeviceInfoW.restype = wintypes.UINT
            rid = kri.RAWINPUTDEVICE()
            rid.usUsagePage = 0x01
            rid.usUsage = 0x06
            rid.dwFlags = kri.RIDEV_INPUTSINK
            rid.hwndTarget = wintypes.HWND(int(self.winId()))
            if user32.RegisterRawInputDevices(ctypes.byref(rid), 1, ctypes.sizeof(kri.RAWINPUTDEVICE)):
                self._kaw_raw_active = True
                if hasattr(self, "lbl_qr"):
                    self._on_qr_status("KAW 2D (VID_9901&PID_0301) — Sẵn sàng", True)
        except Exception:
            self._kaw_raw_active = False

    def nativeEvent(self, eventType, message):
        if getattr(self, "_kaw_raw_active", False) and sys.platform == "win32":
            try:
                from ctypes import wintypes
                kri = self._kri
                msg = wintypes.MSG.from_address(int(message))
                if msg.message == kri.WM_INPUT:
                    user32 = ctypes.windll.user32
                    size = wintypes.UINT(0)
                    user32.GetRawInputData(wintypes.HANDLE(msg.lParam), kri.RID_INPUT, None, ctypes.byref(size), ctypes.sizeof(kri.RAWINPUTHEADER))
                    if size.value >= ctypes.sizeof(kri.RAWINPUT_KB):
                        raw_buf = ctypes.create_string_buffer(size.value)
                        if user32.GetRawInputData(wintypes.HANDLE(msg.lParam), kri.RID_INPUT, raw_buf, ctypes.byref(size), ctypes.sizeof(kri.RAWINPUTHEADER)) > 0:
                            raw = ctypes.cast(raw_buf, ctypes.POINTER(kri.RAWINPUT_KB)).contents
                            if raw.header.dwType == kri.RIM_TYPEKEYBOARD:
                                h_dev = raw.header.hDevice
                                dev_key = int(h_dev or 0)
                                is_kaw = self._kaw_device_cache.get(dev_key)
                                if is_kaw is None:
                                    nsize = wintypes.UINT(0)
                                    user32.GetRawInputDeviceInfoW(h_dev, kri.RIDI_DEVICENAME, None, ctypes.byref(nsize))
                                    is_kaw = False
                                    if nsize.value > 0:
                                        nbuf = ctypes.create_unicode_buffer(nsize.value + 1)
                                        if user32.GetRawInputDeviceInfoW(h_dev, kri.RIDI_DEVICENAME, nbuf, ctypes.byref(nsize)) > 0:
                                            upper = nbuf.value.upper()
                                            is_kaw = any(h in upper for h in kri.TARGET_HWIDS)
                                    self._kaw_device_cache[dev_key] = is_kaw
                                if is_kaw:
                                    vk = raw.keyboard.VKey
                                    is_up = bool(raw.keyboard.Flags & kri.RI_KEY_BREAK)
                                    if vk in (kri.VK_SHIFT, kri.VK_LSHIFT, kri.VK_RSHIFT):
                                        self._kaw_shift = not is_up
                                    elif not is_up:
                                        if vk == kri.VK_RETURN:
                                            line = "".join(self._kaw_buf).strip()
                                            self._kaw_buf.clear()
                                            now = time.monotonic()
                                            if len(line) >= 4 and (line != self._kaw_last_qr or (now - self._kaw_last_ts) > 2.0):
                                                self._kaw_last_qr = line
                                                self._kaw_last_ts = now
                                                self._on_qr_scanned(line, "KAW_RAW")
                                        else:
                                            ch = kri.vk_to_char(vk, self._kaw_shift)
                                            if ch:
                                                self._kaw_buf.append(ch)
            except Exception:
                pass
        return False, 0

    def _on_nfc_status(self, msg: str, ready: bool):
        self.lbl_nfc.setText(f"● {msg}")
        self.lbl_nfc.setStyleSheet(f"color: {'#059669' if ready else '#64748b'}; font-size: 11px; font-weight: 600; background: transparent; border: none;")

    def _on_qr_status(self, msg: str, ready: bool):
        self.lbl_qr.setText(f"● {msg}")
        self.lbl_qr.setStyleSheet(f"color: {'#0f766e' if ready else '#d97706'}; font-size: 11px; font-weight: 600; background: transparent; border: none;")

    def _on_nfc_uid(self, uid: str, _reader: str):
        if not self.active:
            return
        self._dispatch_scan("NFC", uid, "NFC")

    def _on_qr_scanned(self, qr_text: str, source: str):
        if not self.active:
            return
        # Deduplicate across KAW_HOOK and KAW_RAW within 2.5s (never drop a valid scan!)
        now = time.monotonic()
        if qr_text == getattr(self, "_last_dispatched_qr", "") and (now - getattr(self, "_last_dispatched_ts", 0.0)) < 2.5:
            return
        self._last_dispatched_qr = qr_text
        self._last_dispatched_ts = now
        self._dispatch_scan("QR", qr_text, source)

    def _dispatch_scan(self, mode: str, value: str, source: str):
        round_type = self.zone_combo.currentData()
        round_id = self.rounds_by_type.get(round_type)
        if not self.session_id or not round_id:
            QMessageBox.warning(self, "Chưa có lượt điểm danh", "Vui lòng kích hoạt lại buổi tiếp nhận.")
            return
        w = HealthScanWorker(
            self.http_session,
            self.auth_info["server_url"],
            self.auth_info["headers"],
            mode,
            value,
            self.session_id,
            round_id,
            round_type == "CHECK_OUT" and self.chk_mark_examined.isChecked(),
            round_type,
            source,
        )
        w.result_ready.connect(self._on_scan_finished)
        w.finished.connect(lambda: self.workers.remove(w) if w in self.workers else None)
        w.finished.connect(w.deleteLater)
        self.workers.append(w)
        w.start()

    def _on_scan_finished(self, res: dict):
        now_str = datetime.now().strftime("%H:%M:%S")
        if res.get("ok"):
            kb_text = res["keyboardText"]
            is_checkout = res.get("roundType") == "CHECK_OUT"
            if not is_checkout and self.active:
                # Erase the 1-2 trigger characters ('ht') that passed before burst detection kicked in
                src = res.get("source", "")
                if src.startswith("KAW_HOOK:") and IS_WINDOWS:
                    try:
                        leaked = min(int(src.split(":", 1)[1]), 4)
                        if leaked > 0:
                            user32 = ctypes.windll.user32
                            events = []
                            for _ in range(leaked):
                                bs_down = INPUT(type=INPUT_KEYBOARD)
                                bs_down.union.ki = KEYBDINPUT(0x08, 0, 0, 0, INJECTED_TAG)  # VK_BACK
                                bs_up = INPUT(type=INPUT_KEYBOARD)
                                bs_up.union.ki = KEYBDINPUT(0x08, 0, KEYEVENTF_KEYUP, 0, INJECTED_TAG)
                                events.extend([bs_down, bs_up])
                            arr = (INPUT * len(events))(*events)
                            user32.SendInput(len(events), ctypes.byref(arr), ctypes.sizeof(INPUT))
                            time.sleep(0.02)
                    except Exception:
                        pass
                # Type STT-FullName + Enter via Windows Unicode SendInput
                type_unicode_and_enter(kb_text, press_enter=True)
            play_beep("ok")
            self.scan_count += 1

            self.res_card.setStyleSheet("#resCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 5px solid #059669; border-radius: 12px; }")
            status_text = "Đã ghi nhận lượt ra" if is_checkout else "Đã ghi nhận lượt vào"
            self.lbl_res_title.setText(f"{status_text}: {kb_text}   (Tổng: {self.scan_count})")
            self.lbl_res_sub.setText(f"MSSV: {res['studentNo']}  •  Nguồn: {res['mode']}  •  {res['rfidNote']}")

            self.table.insertRow(0)
            for col, val in enumerate([now_str, kb_text, res["studentNo"], res["mode"], res["rfidNote"]]):
                it = QTableWidgetItem(str(val))
                if col == 1:
                    f = it.font()
                    f.setBold(True)
                    it.setFont(f)
                    it.setForeground(QColor("#0f766e"))
                self.table.setItem(0, col, it)
        else:
            play_beep("err")
            msg = res.get("message") or "Không tìm thấy sinh viên"
            self.res_card.setStyleSheet("#resCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 5px solid #dc2626; border-radius: 12px; }")
            self.lbl_res_title.setText(f"Không nhận diện được ({res.get('mode', '')})")
            self.lbl_res_sub.setText(msg)

            self.table.insertRow(0)
            for col, val in enumerate([now_str, "—", "—", res.get("mode", ""), msg]):
                it = QTableWidgetItem(str(val))
                if col == 4:
                    it.setForeground(QColor("#dc2626"))
                self.table.setItem(0, col, it)

    def closeEvent(self, event):
        if any(worker.isRunning() for worker in self.workers):
            QMessageBox.information(self, "Đang xử lý", "Vui lòng đợi lượt quét đang xử lý hoàn tất.")
            event.ignore()
            return
        self.active = False
        if getattr(self, "hid_hook", None):
            self.hid_hook.stop()
        if getattr(self, "winusb_thread", None):
            self.winusb_thread.stop()
        if getattr(self, "kaw_raw_thread", None):
            self.kaw_raw_thread.stop()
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
    pal.setColor(QPalette.ColorRole.Highlight, QColor("#0f766e"))
    pal.setColor(QPalette.ColorRole.HighlightedText, QColor("#ffffff"))
    app.setPalette(pal)
    app.setStyleSheet(
        """
        QMainWindow, QDialog, QWidget { background-color: #f8fafc; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Ubuntu", "Noto Sans", sans-serif; }
        QLineEdit, QComboBox { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 10px; }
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
    try:
        from auto_updater import schedule_auto_update
        schedule_auto_update(dlg, cfg.get("server_url") or DEFAULT_SERVER_URL, "health", delay_ms=800)
    except Exception:
        pass
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    win = HealthDesktopWindow(dlg.auth_info, http_session)
    win.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
