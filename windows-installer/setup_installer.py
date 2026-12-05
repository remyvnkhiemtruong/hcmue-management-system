#!/usr/bin/env python3
"""
HCMUE Management System — Official Windows Installer (HCMUE-MS-Setup.exe)
Installs HCMUE-MS.exe into %LOCALAPPDATA%\Programs\HCMUE Management System,
writes Windows Registry installation lock (prevents portable execution),
registers Uninstall entry, and creates Desktop & Start Menu shortcuts.
© Copyright by Truong Minh Khiem
"""
import os
import shutil
import subprocess
import sys
import uuid
import winreg

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QFont, QIcon, QPalette, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QDialog,
    QLabel,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QVBoxLayout,
)

APP_NAME = "HCMUE Management System"
EXE_NAME = "HCMUE-MS.exe"
REG_PATH = r"Software\HCMUE-MS"
UNINSTALL_REG = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\HCMUE-MS"


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


def create_shortcut(target_exe: str, shortcut_path: str, icon_path: str, work_dir: str):
    ps = (
        f"$ws = New-Object -ComObject WScript.Shell; "
        f"$s = $ws.CreateShortcut('{shortcut_path}'); "
        f"$s.TargetPath = '{target_exe}'; "
        f"$s.WorkingDirectory = '{work_dir}'; "
        f"$s.IconLocation = '{icon_path}'; "
        f"$s.Save()"
    )
    subprocess.run(["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps], check=False)


class InstallerWizard(QDialog):
    def __init__(self):
        super().__init__()
        self.install_dir = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "Programs", APP_NAME)
        self.setWindowTitle(f"Cài đặt {APP_NAME}")
        self.setFixedSize(480, 360)
        self._build_ui()

    def _build_ui(self):
        lay = QVBoxLayout(self)
        lay.setContentsMargins(28, 24, 28, 20)
        lay.setSpacing(12)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            lbl_logo = QLabel()
            pix = QPixmap(logo_path).scaled(64, 64, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            lbl_logo.setPixmap(pix)
            lbl_logo.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(lbl_logo)

        title = QLabel(f"Cài đặt {APP_NAME}")
        title.setFont(QFont("Segoe UI", 14, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.addWidget(title)

        desc = QLabel(
            f"Thư mục cài đặt:\n{self.install_dir}\n\n"
            "Phiên bản cài đặt đầy đủ tính năng (chỉ dành cho Quản trị viên & người được cấp quyền)."
        )
        desc.setWordWrap(True)
        desc.setStyleSheet("color: #475569; font-size: 12px;")
        lay.addWidget(desc)

        self.chk_desktop = QCheckBox("Tạo biểu tượng ngoài màn hình Desktop")
        self.chk_desktop.setChecked(True)
        lay.addWidget(self.chk_desktop)

        self.progress = QProgressBar()
        self.progress.setRange(0, 100)
        self.progress.setValue(0)
        lay.addWidget(self.progress)

        self.btn_install = QPushButton("Cài đặt ngay")
        self.btn_install.setStyleSheet("background:#1e3a5f;color:white;padding:10px;border-radius:8px;font-weight:bold;border:none;")
        self.btn_install.clicked.connect(self._run_install)
        lay.addWidget(self.btn_install)

        footer = QLabel("© Copyright by Truong Minh Khiem")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94a3b8; font-size: 11px;")
        lay.addWidget(footer)

    def _run_install(self):
        self.btn_install.setEnabled(False)
        try:
            self.progress.setValue(20)
            os.makedirs(self.install_dir, exist_ok=True)

            src_exe = resource_path(os.path.join("payload", EXE_NAME))
            dst_exe = os.path.join(self.install_dir, EXE_NAME)
            shutil.copy2(src_exe, dst_exe)
            self.progress.setValue(55)

            src_ico = resource_path(os.path.join("assets", "logo_hcmue.ico"))
            dst_ico = os.path.join(self.install_dir, "logo_hcmue.ico")
            if os.path.exists(src_ico):
                shutil.copy2(src_ico, dst_ico)

            # Write installation lock token & Registry (blocks portable execution)
            token = str(uuid.uuid4())
            with open(os.path.join(self.install_dir, "installed.lock"), "w", encoding="utf-8") as f:
                f.write(token)

            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, REG_PATH) as key:
                winreg.SetValueEx(key, "InstallDir", 0, winreg.REG_SZ, self.install_dir)
                winreg.SetValueEx(key, "InstallToken", 0, winreg.REG_SZ, token)
                winreg.SetValueEx(key, "Version", 0, winreg.REG_SZ, "1.0.0")

            # Register in Windows Installed Apps
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_REG) as ukey:
                winreg.SetValueEx(ukey, "DisplayName", 0, winreg.REG_SZ, APP_NAME)
                winreg.SetValueEx(ukey, "DisplayVersion", 0, winreg.REG_SZ, "1.0.0")
                winreg.SetValueEx(ukey, "Publisher", 0, winreg.REG_SZ, "Truong Minh Khiem — HCMUE")
                winreg.SetValueEx(ukey, "InstallLocation", 0, winreg.REG_SZ, self.install_dir)
                winreg.SetValueEx(ukey, "DisplayIcon", 0, winreg.REG_SZ, dst_ico)
                winreg.SetValueEx(
                    ukey,
                    "UninstallString",
                    0,
                    winreg.REG_SZ,
                    f'powershell -NoProfile -Command "Remove-Item -Recurse -Force \'{self.install_dir}\'; Remove-Item -Path \'HKCU:\\{REG_PATH}\' -Force -ErrorAction SilentlyContinue; Remove-Item -Path \'HKCU:\\{UNINSTALL_REG}\' -Force -ErrorAction SilentlyContinue"',
                )

            self.progress.setValue(80)

            # Start Menu shortcut
            start_menu = os.path.join(os.environ.get("APPDATA", ""), "Microsoft", "Windows", "Start Menu", "Programs")
            if os.path.isdir(start_menu):
                create_shortcut(dst_exe, os.path.join(start_menu, f"{APP_NAME}.lnk"), dst_ico, self.install_dir)

            # Desktop shortcut
            if self.chk_desktop.isChecked():
                desktop = os.path.join(os.path.expanduser("~"), "Desktop")
                if os.path.isdir(desktop):
                    create_shortcut(dst_exe, os.path.join(desktop, f"{APP_NAME}.lnk"), dst_ico, self.install_dir)

            self.progress.setValue(100)
            QMessageBox.information(self, "Hoàn tất", f"Đã cài đặt thành công {APP_NAME}!\nBạn có thể mở ứng dụng từ Desktop hoặc Start Menu.")
            self.accept()
        except Exception as e:
            self.btn_install.setEnabled(True)
            QMessageBox.critical(self, "Lỗi cài đặt", str(e))


def main():
    app = QApplication(sys.argv)
    app.setStyle("Fusion")
    pal = QPalette()
    pal.setColor(QPalette.ColorRole.Window, QColor("#f8fafc"))
    pal.setColor(QPalette.ColorRole.WindowText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Base, QColor("#ffffff"))
    app.setPalette(pal)
    logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if os.path.exists(logo_path):
        app.setWindowIcon(QIcon(logo_path))

    w = InstallerWizard()
    w.exec()


if __name__ == "__main__":
    main()
