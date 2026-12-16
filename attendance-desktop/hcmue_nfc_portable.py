#!/usr/bin/env python3
"""
HCMUE Management System — Native Desktop Application (PyQt6) v2.1.0
Full feature parity with Web (Dashboard, Students, Card History, Attendance NFC/QR/MSSV,
Activities + Shifts/Groups/Approvals/Logs, Volunteer Portal & Lookup, Room Booking, Admin).
© Copyright 2026 by Truong Minh Khiem
"""
import sys
from PyQt6.QtWidgets import QApplication

from desktop_app.main_window import MainWindow


def main() -> int:
    app = QApplication(sys.argv)
    app.setApplicationName("HCMUE — Quản lý Hoạt động Sinh viên")
    app.setOrganizationName("HCMUE")
    win = MainWindow()
    win.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
