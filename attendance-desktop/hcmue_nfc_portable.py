#!/usr/bin/env python3
"""
HCMUE Attendance — Native Desktop Application (PyQt6) v2.3.0
Attendance-Only (NFC ACR1252U, KAW 2D QR Serial/USB HID, Manual MSSV), 100% Light Mode, Zero WebView.
© Copyright 2026 by Truong Minh Khiem
"""

import ctypes
import datetime
import faulthandler
import os
import sys
import threading
import traceback

_CRASH_LOCK = threading.Lock()
_CRASH_MAX_BYTES = 2 * 1024 * 1024
_APP_VER_FALLBACK = "2.3.0"
_IPC_SERVER_NAME = "HCMUE.Attendance.Desktop.IPC"
_WIN_MUTEX_NAME = "Local\\HCMUE.Attendance.Desktop.SingleInstance"
_fault_log_file = None


def _crash_log_path() -> str:
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        log_dir = os.path.join(base, "HCMUE")
    else:
        log_dir = os.path.join(os.path.expanduser("~"), ".local", "share", "HCMUE")
    os.makedirs(log_dir, exist_ok=True)
    return os.path.join(log_dir, "crash.log")


def _rotate_crash_log_unlocked(path: str) -> None:
    try:
        if os.path.exists(path) and os.path.getsize(path) >= _CRASH_MAX_BYTES:
            backup = path + ".1"
            try:
                os.replace(path, backup)
            except Exception:
                pass
    except Exception:
        pass


def _append_crash_text(context: str, text: str) -> str:
    path = _crash_log_path()
    with _CRASH_LOCK:
        try:
            _rotate_crash_log_unlocked(path)
            ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            with open(path, "a", encoding="utf-8") as f:
                f.write(f"\n[{ts}] [{context}] HCMUE Attendance v{_APP_VER_FALLBACK}\n{text}\n")
        except Exception:
            pass
    return path


def _show_fatal_dialog_windows(log_path: str) -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.user32.MessageBoxW(
            0,
            f"Ứng dụng Điểm danh HCMUE gặp lỗi không mong muốn và phải đóng.\n\n"
            f"Chi tiết lỗi đã được lưu tại:\n{log_path}",
            "Điểm danh HCMUE — Lỗi hệ thống",
            0x00000010,  # MB_ICONERROR
        )
    except Exception:
        pass


def _install_exception_hooks() -> None:
    global _fault_log_file
    # On Windows, Python's faulthandler VEH intercepts normal handled first-chance SEH
    # exceptions (such as winscard.dll 0x8010002e SCARD_E_NO_READERS_AVAILABLE on every poll).
    # Enable faulthandler on POSIX platforms or when explicitly opted in via env var.
    if sys.platform != "win32" or os.environ.get("HCMUE_DEBUG_FAULTHANDLER") == "1":
        try:
            path = _crash_log_path()
            with _CRASH_LOCK:
                _rotate_crash_log_unlocked(path)
            _fault_log_file = open(path, "a", encoding="utf-8")
            faulthandler.enable(file=_fault_log_file, all_threads=True)
        except Exception:
            pass

    prev_sys_hook = sys.excepthook

    def _sys_hook(exc_type, exc_value, exc_tb):
        if issubclass(exc_type, KeyboardInterrupt):
            prev_sys_hook(exc_type, exc_value, exc_tb)
            return
        formatted = "".join(traceback.format_exception(exc_type, exc_value, exc_tb))
        log_path = _append_crash_text("MAIN_THREAD", formatted)
        try:
            prev_sys_hook(exc_type, exc_value, exc_tb)
        except Exception:
            pass
        if getattr(sys, "frozen", False):
            _show_fatal_dialog_windows(log_path)

    def _thread_hook(args: threading.ExceptHookArgs):
        if args.exc_type and issubclass(args.exc_type, SystemExit):
            return
        ctx = f"THREAD:{getattr(args.thread, 'name', 'unknown')}"
        formatted = "".join(traceback.format_exception(args.exc_type, args.exc_value, args.exc_traceback))
        _append_crash_text(ctx, formatted)

    sys.excepthook = _sys_hook
    threading.excepthook = _thread_hook


# Install crash hooks & faulthandler BEFORE importing PyQt6 / desktop_app
_install_exception_hooks()

from PyQt6.QtCore import Qt, QtMsgType, QThreadPool, qInstallMessageHandler
from PyQt6.QtGui import QGuiApplication
from PyQt6.QtNetwork import QLocalServer, QLocalSocket
from PyQt6.QtWidgets import QApplication

from desktop_app import APP_VERSION
from desktop_app.icons import svg_pixmap
from desktop_app.main_window import MainWindow
from desktop_app.theme import apply_light_theme

_APP_VER_FALLBACK = APP_VERSION


def _qt_message_handler(msg_type, _context, message: str) -> None:
    if msg_type in (QtMsgType.QtCriticalMsg, QtMsgType.QtFatalMsg):
        _append_crash_text(f"QT_{msg_type.name}", str(message))


_kernel32 = None
if sys.platform == "win32":
    try:
        from ctypes import wintypes

        _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        _kernel32.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
        _kernel32.CreateMutexW.restype = wintypes.HANDLE
        _kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        _kernel32.CloseHandle.restype = wintypes.BOOL
    except Exception:
        _kernel32 = None


def _close_win_handle(handle) -> None:
    if handle and _kernel32 is not None:
        try:
            _kernel32.CloseHandle(handle)
        except Exception:
            pass


def _acquire_single_instance_mutex():
    """Return (already_running, win_mutex_handle) using 64-bit-safe HANDLE & GetLastError."""
    if sys.platform == "win32" and _kernel32 is not None:
        try:
            ctypes.set_last_error(0)
            handle = _kernel32.CreateMutexW(None, False, _WIN_MUTEX_NAME)
            err = ctypes.get_last_error()
            if handle:
                if err == 183:  # ERROR_ALREADY_EXISTS
                    _close_win_handle(handle)
                    return True, None
                return False, handle
        except Exception:
            pass
    return False, None


def _notify_existing_instance() -> bool:
    sock = QLocalSocket()
    sock.connectToServer(_IPC_SERVER_NAME)
    if sock.waitForConnected(400):
        sock.write(b"SHOW")
        sock.flush()
        sock.waitForBytesWritten(300)
        sock.disconnectFromServer()
        return True
    return False


def main() -> int:
    qInstallMessageHandler(_qt_message_handler)

    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(
                "HCMUE.Attendance.Desktop.2"
            )
        except Exception:
            pass

    already_running, mutex_handle = _acquire_single_instance_mutex()

    QGuiApplication.setHighDpiScaleFactorRoundingPolicy(
        Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
    )

    app = QApplication(sys.argv)
    app.setApplicationName("Điểm danh HCMUE")
    app.setOrganizationName("HCMUE")
    app.setApplicationVersion(APP_VERSION)

    notified = _notify_existing_instance()
    if already_running or notified:
        if mutex_handle and sys.platform == "win32":
            _close_win_handle(mutex_handle)
        return 0

    apply_light_theme(app)

    win = MainWindow()

    # Single-instance IPC server to wake existing window when user double-clicks exe again
    ipc_server = QLocalServer()
    QLocalServer.removeServer(_IPC_SERVER_NAME)
    if ipc_server.listen(_IPC_SERVER_NAME):
        def _on_ipc_conn() -> None:
            while ipc_server.hasPendingConnections():
                conn = ipc_server.nextPendingConnection()
                if conn is not None:
                    conn.readAll()
                    conn.disconnectFromServer()
                    conn.deleteLater()
            win.bring_to_front()

        ipc_server.newConnection.connect(_on_ipc_conn)

    app.aboutToQuit.connect(win.shutdown_on_quit)

    win.show()
    code = app.exec()

    try:
        ipc_server.close()
    except Exception:
        pass
    win.shutdown_on_quit()
    QThreadPool.globalInstance().waitForDone(1500)
    svg_pixmap.cache_clear()
    del win

    if mutex_handle and sys.platform == "win32":
        _close_win_handle(mutex_handle)

    return code


if __name__ == "__main__":
    sys.exit(main())
