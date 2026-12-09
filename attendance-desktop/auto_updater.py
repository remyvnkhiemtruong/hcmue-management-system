# -*- coding: utf-8 -*-
"""
HCMUE Desktop Auto-Updater (Windows, macOS, Ubuntu Linux)
© Copyright 2026 by Truong Minh Khiem
"""

import json
import os
import platform
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from typing import Optional, Tuple

from PyQt6.QtCore import Qt, QThread, QTimer, pyqtSignal
from PyQt6.QtWidgets import QApplication, QMessageBox, QProgressDialog, QWidget

APP_VERSION = "1.3.12"


def _parse_version(ver: str) -> Tuple[int, ...]:
    parts = []
    for token in str(ver or "").strip().lstrip("vV").split("."):
        num = ""
        for ch in token:
            if ch.isdigit():
                num += ch
            else:
                break
        parts.append(int(num) if num else 0)
    return tuple(parts) if parts else (0,)


def _platform_key() -> str:
    sys_name = platform.system().lower()
    if sys_name.startswith("win"):
        return "windows"
    if sys_name == "darwin":
        return "macos"
    return "linux"


class _VersionCheckWorker(QThread):
    update_available = pyqtSignal(str, str, str)  # latest_version, download_url, release_notes

    def __init__(self, server_url: str, app_key: str, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.server_url = server_url.rstrip("/")
        self.app_key = app_key

    def run(self) -> None:
        try:
            url = f"{self.server_url}/api/app-version"
            req = urllib.request.Request(url, headers={"User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
            with urllib.request.urlopen(req, timeout=8) as resp:
                if resp.status != 200:
                    return
                data = json.loads(resp.read().decode("utf-8"))
            latest = str(data.get("latestVersion") or "").strip()
            if not latest or _parse_version(latest) <= _parse_version(APP_VERSION):
                return
            plat = _platform_key()
            dl_url = (data.get("downloads") or {}).get(plat, {}).get(self.app_key)
            if not dl_url:
                return
            notes = str(data.get("releaseNotes") or "").strip()
            self.update_available.emit(latest, dl_url, notes)
        except Exception:
            # Silent fail on startup if offline or server unreachable
            return


class _DownloadUpdateWorker(QThread):
    progress = pyqtSignal(int)
    finished_ok = pyqtSignal(str)
    failed = pyqtSignal(str)

    def __init__(self, download_url: str, dest_path: str, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.download_url = download_url
        self.dest_path = dest_path

    def run(self) -> None:
        try:
            req = urllib.request.Request(
                self.download_url, headers={"User-Agent": f"HCMUE-Desktop/{APP_VERSION}"}
            )
            with urllib.request.urlopen(req, timeout=60) as resp:
                total = int(resp.headers.get("Content-Length") or 0)
                downloaded = 0
                with open(self.dest_path, "wb") as f:
                    while True:
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        f.write(chunk)
                        downloaded += len(chunk)
                        if total > 0:
                            self.progress.emit(min(99, int(downloaded * 100 / total)))
            self.progress.emit(100)
            self.finished_ok.emit(self.dest_path)
        except Exception as exc:
            self.failed.emit(str(exc))


def _apply_downloaded_update(downloaded_file: str) -> None:
    plat = _platform_key()
    exe_path = os.path.abspath(sys.executable)

    if plat == "windows":
        bat_path = os.path.join(tempfile.gettempdir(), f"hcmue_update_{os.getpid()}.bat")
        script = (
            "@echo off\r\n"
            "timeout /t 2 /nobreak >nul\r\n"
            'for /l %%i in (1,1,10) do (\r\n'
            f'  move /y "{downloaded_file}" "{exe_path}" >nul 2>nul && goto installed\r\n'
            '  timeout /t 1 /nobreak >nul\r\n'
            ')\r\n'
            f'start "" explorer.exe /select,"{downloaded_file}"\r\n'
            'goto cleanup\r\n'
            ':installed\r\n'
            f'start "" "{exe_path}"\r\n'
            ':cleanup\r\n'
            'del "%~f0"\r\n'
        )
        with open(bat_path, "w", encoding="utf-8") as f:
            f.write(script)
        subprocess.Popen(
            ["cmd", "/c", bat_path],
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        return

    if plat == "linux":
        extract_dir = tempfile.mkdtemp(prefix="hcmue_upd_")
        with tarfile.open(downloaded_file, "r:gz") as tf:
            tf.extractall(extract_dir, filter="data")
        new_bin = None
        for root, _, files in os.walk(extract_dir):
            for fname in files:
                fpath = os.path.join(root, fname)
                if os.path.isfile(fpath) and not fname.endswith((".txt", ".md", ".sh")):
                    new_bin = fpath
                    break
            if new_bin:
                break
        if not new_bin:
            raise RuntimeError("Không tìm thấy tệp thực thi trong gói cập nhật Ubuntu.")
        os.chmod(new_bin, os.stat(new_bin).st_mode | stat.S_IEXEC)
        shutil.copy2(new_bin, exe_path + ".new")
        os.replace(exe_path + ".new", exe_path)
        subprocess.Popen([exe_path])
        return

    if plat == "macos":
        extract_dir = tempfile.mkdtemp(prefix="hcmue_upd_mac_")
        subprocess.run(["ditto", "-xk", downloaded_file, extract_dir], check=True)
        new_app = None
        for entry in os.listdir(extract_dir):
            if entry.endswith(".app"):
                new_app = os.path.join(extract_dir, entry)
                break
        if not new_app:
            raise RuntimeError("Không tìm thấy ứng dụng .app trong gói cập nhật macOS.")
        # Locate current .app bundle from sys.executable (.../Foo.app/Contents/MacOS/Foo)
        parts = exe_path.split(os.sep)
        app_idx = next((i for i, p in enumerate(parts) if p.endswith(".app")), None)
        if app_idx is None:
            subprocess.Popen(["open", "-R", new_app])
            return
        current_app = os.sep.join(parts[: app_idx + 1])
        sh_path = os.path.join(tempfile.gettempdir(), f"hcmue_update_{os.getpid()}.sh")
        with open(sh_path, "w", encoding="utf-8") as f:
            f.write(
                "#!/bin/sh\n"
                "sleep 2\n"
                f'rm -rf "{current_app}"\n'
                f'mv "{new_app}" "{current_app}"\n'
                f'open -n "{current_app}"\n'
                f'rm -rf "{extract_dir}" "{downloaded_file}" "$0"\n'
            )
        os.chmod(sh_path, 0o755)
        subprocess.Popen(["/bin/sh", sh_path])


def schedule_auto_update(window: QWidget, server_url: str, app_key: str, delay_ms: int = 1800) -> None:
    """Non-blocking startup auto-updater for Windows, macOS, and Ubuntu Linux."""

    def _start_check() -> None:
        checker = _VersionCheckWorker(server_url, app_key, window)
        setattr(window, "_hcmue_update_checker", checker)

        def _on_update_available(latest: str, download_url: str, notes: str) -> None:
            if not getattr(sys, "frozen", False):
                return
            ext = ".exe" if _platform_key() == "windows" else (".zip" if _platform_key() == "macos" else ".tar.gz")
            dest = os.path.join(tempfile.gettempdir(), f"hcmue_{app_key}_{latest}{ext}")

            dlg = QProgressDialog(
                f"Phát hiện phiên bản mới v{latest}. Đang tự động tải bản cập nhật...",
                None,
                0,
                100,
                window,
            )
            dlg.setWindowTitle("Tự động cập nhật ứng dụng")
            dlg.setWindowModality(Qt.WindowModality.ApplicationModal)
            dlg.setCancelButton(None)
            dlg.setMinimumDuration(0)
            dlg.setValue(0)
            dlg.show()

            downloader = _DownloadUpdateWorker(download_url, dest, window)
            setattr(window, "_hcmue_update_downloader", downloader)
            downloader.progress.connect(dlg.setValue)

            def _on_done(path: str) -> None:
                dlg.close()
                try:
                    _apply_downloaded_update(path)
                    QApplication.quit()
                except Exception as exc:
                    QMessageBox.warning(
                        window,
                        "Cập nhật ứng dụng",
                        f"Không thể tự động cài đặt bản v{latest}: {exc}",
                    )

            def _on_fail(err: str) -> None:
                dlg.close()
                QMessageBox.warning(
                    window,
                    "Cập nhật ứng dụng",
                    f"Không thể tải bản cập nhật v{latest}: {err}",
                )

            downloader.finished_ok.connect(_on_done)
            downloader.failed.connect(_on_fail)
            downloader.start()

        checker.update_available.connect(_on_update_available)
        checker.start()

    QTimer.singleShot(delay_ms, _start_check)
