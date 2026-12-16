#!/usr/bin/env python3
"""
HCMUE Management System — Native Desktop Application (PyQt6) v2.2.0 (Light Mode Only)
Full feature parity with Web (Dashboard, Students, Card History, Attendance NFC/QR/MSSV,
Activities + Shifts/Groups/Approvals/Logs, Volunteer Portal & Lookup, Room Booking,
Excel Import, Devices, Audit Logs, Accounts & Settings).
© Copyright 2026 by Truong Minh Khiem
"""
import ctypes
import datetime
import os
import sys
import threading
import traceback

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QGuiApplication
from PyQt6.QtWidgets import QApplication

from desktop_app import APP_VERSION
from desktop_app.main_window import MainWindow
from desktop_app.theme import apply_light_theme


def _crash_log_path() -> str:
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        log_dir = os.path.join(base, "HCMUE")
    else:
        log_dir = os.path.join(os.path.expanduser("~"), ".local", "share", "HCMUE")
    os.makedirs(log_dir, exist_ok=True)
    return os.path.join(log_dir, "crash.log")


def _write_crash_log(context: str, exc_type, exc_value, exc_tb) -> None:
    try:
        ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        formatted = "".join(traceback.format_exception(exc_type, exc_value, exc_tb))
        with open(_crash_log_path(), "a", encoding="utf-8") as f:
            f.write(f"\n[{ts}] [{context}] HCMUE Desktop v{APP_VERSION}\n{formatted}\n")
    except Exception:
        pass


def _install_exception_hooks() -> None:
    prev_sys_hook = sys.excepthook

    def _sys_hook(exc_type, exc_value, exc_tb):
        if issubclass(exc_type, KeyboardInterrupt):
            prev_sys_hook(exc_type, exc_value, exc_tb)
            return
        _write_crash_log("MAIN_THREAD", exc_type, exc_value, exc_tb)
        try:
            prev_sys_hook(exc_type, exc_value, exc_tb)
        except Exception:
            pass

    def _thread_hook(args: threading.ExceptHookArgs):
        if args.exc_type and issubclass(args.exc_type, SystemExit):
            return
        ctx = f"THREAD:{getattr(args.thread, 'name', 'unknown')}"
        _write_crash_log(ctx, args.exc_type, args.exc_value, args.exc_traceback)

    sys.excepthook = _sys_hook
    threading.excepthook = _thread_hook


def main() -> int:
    _install_exception_hooks()

    # Set Windows AppUserModelID BEFORE QApplication so taskbar pinning & icon match cleanly
    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(
                "HCMUE.StudentManagement.Desktop.2"
            )
        except Exception:
            pass

    # Crisp fractional HiDPI scaling (125%, 150%, 175%) on Windows 10/11
    QGuiApplication.setHighDpiScaleFactorRoundingPolicy(
        Qt.HighDpiScaleFactorRoundingPolicy.PassThrough
    )

    app = QApplication(sys.argv)
    app.setApplicationName("HCMUE — Quản lý Hoạt động Sinh viên")
    app.setOrganizationName("HCMUE")
    app.setApplicationVersion(APP_VERSION)

    # Enforce 100% Light Mode regardless of Windows dark theme
    apply_light_theme(app)

    win = MainWindow()
    win.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
