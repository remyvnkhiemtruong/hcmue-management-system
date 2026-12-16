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
import weakref
from typing import Optional, Tuple

from PyQt6 import sip
from PyQt6.QtCore import QObject, QRunnable, Qt, QThreadPool, QTimer, pyqtSignal
from PyQt6.QtWidgets import QApplication, QMessageBox, QProgressDialog, QWidget

try:
    from desktop_app import APP_VERSION
except Exception:
    APP_VERSION = "2.2.0"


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


def is_newer_version(latest: str, current: str = APP_VERSION) -> bool:
    return bool(latest) and _parse_version(latest) > _parse_version(current)


def _platform_key() -> str:
    sys_name = platform.system().lower()
    if sys_name.startswith("win"):
        return "windows"
    if sys_name == "darwin":
        return "macos"
    return "linux"


def fetch_app_version_info(server_url: str, timeout: int = 8) -> Optional[dict]:
    url = f"{server_url.rstrip('/')}/api/app-version"
    req = urllib.request.Request(url, headers={"User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if resp.status != 200:
            return None
        return json.loads(resp.read().decode("utf-8"))


class _UpdateSignals(QObject):
    update_available = pyqtSignal(str, str, str)
    up_to_date = pyqtSignal(str)
    check_failed = pyqtSignal(str)
    progress = pyqtSignal(int)
    finished_ok = pyqtSignal(str)
    failed = pyqtSignal(str)


_inflight_update_signals: set[_UpdateSignals] = set()


class _CheckRunnable(QRunnable):
    def __init__(self, server_url: str, app_key: str, signals: _UpdateSignals):
        super().__init__()
        self.setAutoDelete(True)
        self.server_url = server_url.rstrip("/")
        self.app_key = app_key
        self.signals = signals

    def run(self) -> None:
        try:
            data = fetch_app_version_info(self.server_url, timeout=8)
            if not isinstance(data, dict):
                self.signals.check_failed.emit("Máy chủ không trả về thông tin phiên bản.")
                return
            latest = str(data.get("latestVersion") or "").strip()
            if not latest or not is_newer_version(latest, APP_VERSION):
                self.signals.up_to_date.emit(latest or APP_VERSION)
                return
            plat = _platform_key()
            dl_url = (data.get("downloads") or {}).get(plat, {}).get(self.app_key) or ""
            notes = str(data.get("releaseNotes") or "").strip()
            self.signals.update_available.emit(latest, dl_url, notes)
        except Exception as exc:
            self.signals.check_failed.emit(str(exc))


class _DownloadRunnable(QRunnable):
    def __init__(self, download_url: str, dest_path: str, signals: _UpdateSignals):
        super().__init__()
        self.setAutoDelete(True)
        self.download_url = download_url
        self.dest_path = dest_path
        self.signals = signals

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
                            self.signals.progress.emit(min(99, int(downloaded * 100 / total)))
            self.signals.progress.emit(100)
            self.signals.finished_ok.emit(self.dest_path)
        except Exception as exc:
            self.signals.failed.emit(str(exc))


def _apply_downloaded_update(downloaded_file: str) -> None:
    plat = _platform_key()
    exe_path = os.path.abspath(sys.executable)

    if plat == "windows":
        bat_path = os.path.join(tempfile.gettempdir(), f"hcmue_update_{os.getpid()}.bat")
        script = (
            "@echo off\r\n"
            "chcp 65001 >nul\r\n"
            "timeout /t 2 /nobreak >nul\r\n"
            "for /l %%i in (1,1,10) do (\r\n"
            f'  move /y "{downloaded_file}" "{exe_path}" >nul 2>nul && goto installed\r\n'
            "  timeout /t 1 /nobreak >nul\r\n"
            ")\r\n"
            f'start "" explorer.exe /select,"{downloaded_file}"\r\n'
            "goto cleanup\r\n"
            ":installed\r\n"
            f'start "" "{exe_path}"\r\n'
            ":cleanup\r\n"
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


def _start_download_and_apply(window: QWidget, app_key: str, latest: str, download_url: str) -> None:
    ext = ".exe" if _platform_key() == "windows" else (".zip" if _platform_key() == "macos" else ".tar.gz")
    dest = os.path.join(tempfile.gettempdir(), f"hcmue_{app_key}_{latest}{ext}")

    dlg = QProgressDialog(
        f"Phát hiện phiên bản mới v{latest}. Đang tải bản cập nhật...",
        None,
        0,
        100,
        window,
    )
    dlg.setWindowTitle("Cập nhật ứng dụng HCMUE")
    dlg.setWindowModality(Qt.WindowModality.ApplicationModal)
    dlg.setCancelButton(None)
    dlg.setMinimumDuration(0)
    dlg.setValue(0)
    dlg.show()

    sig = _UpdateSignals()
    _inflight_update_signals.add(sig)
    win_ref = weakref.ref(window)

    def _on_prog(val: int) -> None:
        if not sip.isdeleted(dlg):
            dlg.setValue(val)

    def _on_done(path: str) -> None:
        _inflight_update_signals.discard(sig)
        if not sip.isdeleted(dlg):
            dlg.close()
        w = win_ref()
        try:
            _apply_downloaded_update(path)
            QApplication.quit()
        except Exception as exc:
            if w is not None and not sip.isdeleted(w):
                QMessageBox.warning(
                    w,
                    "Cập nhật ứng dụng",
                    f"Không thể tự động cài đặt bản v{latest}: {exc}",
                )

    def _on_fail(err: str) -> None:
        _inflight_update_signals.discard(sig)
        if not sip.isdeleted(dlg):
            dlg.close()
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            QMessageBox.warning(
                w,
                "Cập nhật ứng dụng",
                f"Không thể tải bản cập nhật v{latest}: {err}",
            )

    sig.progress.connect(_on_prog)
    sig.finished_ok.connect(_on_done)
    sig.failed.connect(_on_fail)
    QThreadPool.globalInstance().start(_DownloadRunnable(download_url, dest, sig))


def check_for_updates(
    window: QWidget,
    server_url: str,
    app_key: str = "nfc",
    silent: bool = False,
) -> None:
    """Non-blocking version check safe on QThreadPool (supports manual and startup checks)."""
    sig = _UpdateSignals()
    _inflight_update_signals.add(sig)
    win_ref = weakref.ref(window)

    def _cleanup() -> None:
        _inflight_update_signals.discard(sig)

    def _on_available(latest: str, download_url: str, notes: str) -> None:
        _cleanup()
        w = win_ref()
        if w is None or sip.isdeleted(w):
            return
        if not getattr(sys, "frozen", False):
            if not silent:
                msg = f"Có phiên bản mới v{latest} (hiện tại: v{APP_VERSION})."
                if notes:
                    msg += f"\n\nGhi chú phát hành:\n{notes}"
                if download_url:
                    msg += f"\n\nLiên kết tải:\n{download_url}"
                QMessageBox.information(w, "Cập nhật ứng dụng", msg)
            return
        if not download_url:
            if not silent:
                QMessageBox.information(
                    w,
                    "Cập nhật ứng dụng",
                    f"Phát hiện phiên bản v{latest}, nhưng chưa có gói cài đặt cho hệ điều hành này.",
                )
            return
        prompt = f"Đã có phiên bản mới v{latest} (hiện tại: v{APP_VERSION})."
        if notes:
            prompt += f"\n\n{notes}"
        prompt += "\n\nBạn có muốn tải và cập nhật ngay bây giờ không?"
        if QMessageBox.question(w, "Phát hiện bản cập nhật mới", prompt) == QMessageBox.StandardButton.Yes:
            _start_download_and_apply(w, app_key, latest, download_url)

    def _on_up_to_date(latest: str) -> None:
        _cleanup()
        if silent:
            return
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            QMessageBox.information(
                w,
                "Kiểm tra cập nhật",
                f"Bạn đang sử dụng phiên bản mới nhất (v{APP_VERSION}).\nPhiên bản máy chủ công bố: v{latest}.",
            )

    def _on_error(err: str) -> None:
        _cleanup()
        if silent:
            return
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            QMessageBox.warning(
                w,
                "Kiểm tra cập nhật",
                f"Không thể kiểm tra phiên bản mới từ máy chủ:\n{err}",
            )

    sig.update_available.connect(_on_available)
    sig.up_to_date.connect(_on_up_to_date)
    sig.check_failed.connect(_on_error)
    QThreadPool.globalInstance().start(_CheckRunnable(server_url, app_key, sig))


def schedule_auto_update(window: QWidget, server_url: str, app_key: str = "nfc", delay_ms: int = 1800) -> None:
    """Non-blocking startup auto-updater for Windows, macOS, and Ubuntu Linux."""
    win_ref = weakref.ref(window)

    def _start_check() -> None:
        w = win_ref()
        if w is None or sip.isdeleted(w):
            return
        check_for_updates(w, server_url, app_key=app_key, silent=True)

    QTimer.singleShot(delay_ms, _start_check)
