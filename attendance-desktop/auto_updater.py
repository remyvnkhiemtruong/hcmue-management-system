# -*- coding: utf-8 -*-
"""
HCMUE Desktop Auto-Updater (Windows, macOS, Ubuntu Linux)
© Copyright 2026 by Truong Minh Khiem
"""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import ssl
import stat
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.error
import urllib.request
import weakref
from typing import Optional, Tuple
from urllib.parse import urlparse

from PyQt6 import sip
from PyQt6.QtCore import QObject, QRunnable, Qt, QThreadPool, QTimer, pyqtSignal
from PyQt6.QtWidgets import QApplication, QMessageBox, QProgressDialog, QWidget

try:
    import certifi
except Exception:
    certifi = None

try:
    from desktop_app import APP_VERSION
except Exception:
    APP_VERSION = "2.3.0"

_STRICT_SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


class _UpdateApplyError(RuntimeError):
    """Intentional Vietnamese error message safe to display directly to users."""


def _resolve_server_url(server_or_api) -> str:
    if isinstance(server_or_api, str):
        return server_or_api.rstrip("/")
    return str(getattr(server_or_api, "server_url", "") or "").rstrip("/")


def _ssl_context() -> ssl.SSLContext:
    if certifi is not None:
        try:
            cafile = certifi.where()
            if cafile and os.path.exists(cafile):
                return ssl.create_default_context(cafile=cafile)
        except Exception:
            pass
    return ssl.create_default_context()


def _parse_semver(ver: str) -> Tuple[Tuple[int, ...], int, Tuple[Tuple[int, object], ...]]:
    """Parse semver into (core_ints, is_stable_flag, prerelease_tokens) where stable > prerelease."""
    s = str(ver or "").strip().lstrip("vV")
    s = s.split("+", 1)[0]
    if "-" in s:
        core_str, pre_str = s.split("-", 1)
        is_stable = 0
        pre_tokens = []
        for tok in pre_str.split("."):
            if tok.isdigit():
                pre_tokens.append((0, int(tok)))
            else:
                pre_tokens.append((1, tok.lower()))
        pre_tuple: Tuple[Tuple[int, object], ...] = tuple(pre_tokens)
    else:
        core_str = s
        is_stable = 1
        pre_tuple = ()

    core: list[int] = []
    for token in core_str.split("."):
        num = ""
        for ch in token:
            if ch.isdigit():
                num += ch
            else:
                break
        core.append(int(num) if num else 0)
    return (tuple(core) if core else (0,), is_stable, pre_tuple)


def is_newer_version(latest: str, current: str = APP_VERSION) -> bool:
    """Semver comparison: zero-pads core tuples and ranks stable releases above pre-releases."""
    if not latest or not str(latest).strip():
        return False
    c1, s1, p1 = _parse_semver(latest)
    c2, s2, p2 = _parse_semver(current)
    max_len = max(len(c1), len(c2))
    c1 = c1 + (0,) * (max_len - len(c1))
    c2 = c2 + (0,) * (max_len - len(c2))
    if c1 != c2:
        return c1 > c2
    if s1 != s2:
        return s1 > s2
    return p1 > p2


def _is_valid_download_url(download_url: str, server_url: str) -> bool:
    """Require exact same scheme & netloc as server_url (https anywhere, or http on localhost only)."""
    try:
        dl = urlparse(download_url.strip())
        srv = urlparse(server_url.strip())
        if not dl.netloc or not srv.netloc:
            return False
        if dl.scheme != srv.scheme or dl.netloc.lower() != srv.netloc.lower():
            return False
        if dl.scheme == "https":
            return True
        if dl.scheme == "http" and dl.hostname in ("localhost", "127.0.0.1", "::1"):
            return True
    except Exception:
        pass
    return False


class _SameHostRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Reject HTTP redirects that downgrade scheme or leave the trusted server netloc."""

    def __init__(self, server_url: str):
        super().__init__()
        self.server_url = server_url

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not _is_valid_download_url(newurl, self.server_url):
            raise urllib.error.URLError("Chuyển hướng tải xuống không hợp lệ.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _build_opener(server_url: str) -> urllib.request.OpenerDirector:
    return urllib.request.build_opener(
        urllib.request.HTTPSHandler(context=_ssl_context()),
        _SameHostRedirectHandler(server_url),
    )


def _platform_key() -> str:
    sys_name = platform.system().lower()
    if sys_name.startswith("win"):
        return "windows"
    if sys_name == "darwin":
        return "macos"
    return "linux"


def fetch_app_version_info(server_url: str, timeout: int = 8) -> Optional[dict]:
    base = server_url.rstrip("/")
    url = f"{base}/api/app-version"
    req = urllib.request.Request(url, headers={"User-Agent": f"HCMUE-Desktop/{APP_VERSION}"})
    opener = _build_opener(base)
    with opener.open(req, timeout=timeout) as resp:
        if resp.status != 200:
            return None
        data = json.loads(resp.read().decode("utf-8"))
        return data if isinstance(data, dict) else None


class _UpdateSignals(QObject):
    update_available = pyqtSignal(str, str, str)
    up_to_date = pyqtSignal(str)
    check_failed = pyqtSignal(str)
    progress = pyqtSignal(int)
    finished_ok = pyqtSignal(str)
    failed = pyqtSignal(str)
    cancelled = pyqtSignal()


_inflight_update_signals: set[_UpdateSignals] = set()
_check_active = False
_download_active = False


def _emit_signal(signals: _UpdateSignals, attr: str, *args) -> None:
    if sip.isdeleted(signals):
        return
    try:
        getattr(signals, attr).emit(*args)
    except RuntimeError:
        pass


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
            if not isinstance(data, dict) or data.get("success") is False:
                _emit_signal(self.signals, "check_failed", "Máy chủ không trả về thông tin phiên bản hợp lệ.")
                return
            latest = str(data.get("latestVersion") or "").strip()
            if not _STRICT_SEMVER_RE.match(latest):
                _emit_signal(self.signals, "check_failed", "Định dạng số phiên bản từ máy chủ không hợp lệ.")
                return
            if not is_newer_version(latest, APP_VERSION):
                _emit_signal(self.signals, "up_to_date", latest)
                return
            plat = _platform_key()
            downloads = data.get("downloads")
            plat_map = downloads.get(plat) if isinstance(downloads, dict) else None
            dl_url = str(plat_map.get(self.app_key) or "").strip() if isinstance(plat_map, dict) else ""
            if dl_url and not _is_valid_download_url(dl_url, self.server_url):
                dl_url = ""
            notes = str(data.get("releaseNotes") or "").strip()
            _emit_signal(self.signals, "update_available", latest, dl_url, notes)
        except Exception:
            _emit_signal(self.signals, "check_failed", "Không thể kết nối máy chủ kiểm tra cập nhật.")


class _DownloadRunnable(QRunnable):
    def __init__(
        self,
        server_url: str,
        download_url: str,
        dest_path: str,
        signals: _UpdateSignals,
        cancel_event: threading.Event,
    ):
        super().__init__()
        self.setAutoDelete(True)
        self.server_url = server_url.rstrip("/")
        self.download_url = download_url
        self.dest_path = dest_path
        self.signals = signals
        self.cancel_event = cancel_event

    def run(self) -> None:
        part_path = f"{self.dest_path}.{os.getpid()}.part"
        replaced = False
        try:
            if not _is_valid_download_url(self.download_url, self.server_url):
                _emit_signal(self.signals, "failed", "Liên kết tải bản cập nhật không hợp lệ.")
                return
            req = urllib.request.Request(
                self.download_url, headers={"User-Agent": f"HCMUE-Desktop/{APP_VERSION}"}
            )
            opener = _build_opener(self.server_url)
            with opener.open(req, timeout=60) as resp:
                if resp.status != 200:
                    _emit_signal(self.signals, "failed", f"Máy chủ trả về mã lỗi {resp.status}.")
                    return
                ctype = str(resp.headers.get("Content-Type") or "").lower().split(";", 1)[0].strip()
                if ctype.startswith("text/") or ctype == "application/json":
                    _emit_signal(self.signals, "failed", "Tệp cập nhật không hợp lệ (máy chủ trả về trang lỗi).")
                    return
                raw_len = resp.headers.get("Content-Length")
                try:
                    total = int(raw_len) if raw_len else 0
                except Exception:
                    total = 0
                if total <= 0:
                    _emit_signal(self.signals, "progress", -1)

                downloaded = 0
                head = bytearray()
                with open(part_path, "wb") as f:
                    while True:
                        if self.cancel_event.is_set():
                            _emit_signal(self.signals, "cancelled")
                            return
                        chunk = resp.read(65536)
                        if not chunk:
                            break
                        if len(head) < 4:
                            head.extend(chunk[: 4 - len(head)])
                        f.write(chunk)
                        downloaded += len(chunk)
                        if total > 0:
                            _emit_signal(self.signals, "progress", min(99, int(downloaded * 100 / total)))

            if self.cancel_event.is_set():
                _emit_signal(self.signals, "cancelled")
                return
            if downloaded <= 0 or (total > 0 and downloaded != total):
                _emit_signal(self.signals, "failed", "Tệp tải xuống không đầy đủ. Vui lòng thử lại.")
                return

            plat = _platform_key()
            if plat == "windows" and (not bytes(head).startswith(b"MZ") or downloaded < 1_048_576):
                _emit_signal(self.signals, "failed", "Tệp cập nhật Windows không hợp lệ hoặc bị hỏng.")
                return
            if plat == "linux" and not bytes(head).startswith(b"\x1f\x8b"):
                _emit_signal(self.signals, "failed", "Gói cập nhật Linux (.tar.gz) không hợp lệ.")
                return
            if plat == "macos" and not bytes(head).startswith(b"PK"):
                _emit_signal(self.signals, "failed", "Gói cập nhật macOS (.zip) không hợp lệ.")
                return

            os.replace(part_path, self.dest_path)
            replaced = True
            _emit_signal(self.signals, "progress", 100)
            _emit_signal(self.signals, "finished_ok", self.dest_path)
        except Exception:
            if self.cancel_event.is_set():
                _emit_signal(self.signals, "cancelled")
            else:
                _emit_signal(self.signals, "failed", "Không thể tải bản cập nhật. Vui lòng kiểm tra kết nối mạng.")
        finally:
            if not replaced and os.path.exists(part_path):
                try:
                    os.unlink(part_path)
                except Exception:
                    pass


def _build_windows_update_bat(pid: int) -> str:
    """Build CRLF UTF-8 (no BOM) Windows self-replace script using clean env vars & PowerShell Wait-Process."""
    return (
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        f'powershell -NoProfile -NonInteractive -Command "Wait-Process -Id {pid} -Timeout 15 -ErrorAction SilentlyContinue" >nul 2>nul\r\n'
        "for /l %%i in (1,1,10) do (\r\n"
        '  move /y "%HCMUE_UPD_SRC%" "%HCMUE_UPD_DST%" >nul 2>nul && goto installed\r\n'
        '  powershell -NoProfile -NonInteractive -Command "Start-Sleep -Milliseconds 1000" >nul 2>nul || ping -n 2 127.0.0.1 >nul\r\n'
        ")\r\n"
        'start "" explorer.exe /select,"%HCMUE_UPD_SRC%"\r\n'
        "goto cleanup\r\n"
        ":installed\r\n"
        'start "" "%HCMUE_UPD_DST%"\r\n'
        ":cleanup\r\n"
        '(goto) 2>nul & del /f /q "%~f0" >nul 2>nul\r\n'
    )


def _clean_relaunch_env(downloaded_file: str, exe_path: str, extra: Optional[dict[str, str]] = None) -> dict[str, str]:
    """Strip PyInstaller 6.x _PYI_* / _MEIPASS2 variables so relaunched exe bootstraps cleanly."""
    clean_env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith("_PYI_") and k != "_MEIPASS2"
    }
    clean_env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    clean_env["HCMUE_UPD_SRC"] = downloaded_file
    clean_env["HCMUE_UPD_DST"] = exe_path
    if extra:
        clean_env.update(extra)
    return clean_env


def _apply_downloaded_update(downloaded_file: str) -> None:
    if not getattr(sys, "frozen", False):
        raise _UpdateApplyError("Chỉ hỗ trợ tự động cài đặt cho phiên bản đã đóng gói.")
    plat = _platform_key()
    exe_path = os.path.abspath(sys.executable)

    if plat == "windows":
        pid = os.getpid()
        bat_path = os.path.join(tempfile.gettempdir(), f"hcmue_update_{pid}.bat")
        script = _build_windows_update_bat(pid)
        with open(bat_path, "w", encoding="utf-8", newline="") as f:
            f.write(script)
        subprocess.Popen(
            ["cmd", "/d", "/c", "call", bat_path],
            env=_clean_relaunch_env(downloaded_file, exe_path),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            close_fds=True,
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
            raise _UpdateApplyError("Không tìm thấy tệp thực thi trong gói cập nhật Ubuntu.")
        os.chmod(new_bin, os.stat(new_bin).st_mode | stat.S_IEXEC)
        shutil.copy2(new_bin, exe_path + ".new")
        os.replace(exe_path + ".new", exe_path)
        subprocess.Popen([exe_path], env=_clean_relaunch_env(downloaded_file, exe_path))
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
            raise _UpdateApplyError("Không tìm thấy ứng dụng .app trong gói cập nhật macOS.")
        parts = exe_path.split(os.sep)
        app_idx = next((i for i, p in enumerate(parts) if p.endswith(".app")), None)
        if app_idx is None:
            subprocess.Popen(["open", "-R", new_app])
            return
        current_app = os.sep.join(parts[: app_idx + 1])
        sh_path = os.path.join(extract_dir, f"hcmue_update_{os.getpid()}.sh")
        with open(sh_path, "w", encoding="utf-8", newline="\n") as f:
            f.write(
                "#!/bin/sh\n"
                "sleep 2\n"
                'rm -rf "$HCMUE_UPD_CUR_APP"\n'
                'mv "$HCMUE_UPD_NEW_APP" "$HCMUE_UPD_CUR_APP"\n'
                'open -n "$HCMUE_UPD_CUR_APP"\n'
                'rm -rf "$HCMUE_UPD_EXTRACT" "$HCMUE_UPD_DL" "$0"\n'
            )
        os.chmod(sh_path, 0o755)
        mac_env = _clean_relaunch_env(
            downloaded_file,
            exe_path,
            extra={
                "HCMUE_UPD_CUR_APP": current_app,
                "HCMUE_UPD_NEW_APP": new_app,
                "HCMUE_UPD_EXTRACT": extract_dir,
                "HCMUE_UPD_DL": downloaded_file,
            },
        )
        subprocess.Popen(["/bin/sh", sh_path], env=mac_env)


def _alert(window: QWidget, title: str, text: str, kind: str = "info") -> None:
    try:
        from desktop_app.theme import alert_dialog

        alert_dialog(window, title, text, kind=kind)
    except Exception:
        box = QMessageBox(window)
        box.setWindowTitle(title)
        box.setText(text)
        btn = box.addButton("Đóng", QMessageBox.ButtonRole.AcceptRole)
        box.setDefaultButton(btn)
        try:
            box.exec()
        finally:
            box.deleteLater()


def _confirm_update(window: QWidget, title: str, text: str) -> bool:
    """Localized update confirmation defaulting to 'Để sau' so Enter never quits mid-session."""
    box = QMessageBox(window)
    box.setWindowTitle(title)
    box.setText(text)
    box.setIcon(QMessageBox.Icon.Information)
    btn_later = box.addButton("Để sau", QMessageBox.ButtonRole.RejectRole)
    btn_now = box.addButton("Cập nhật ngay", QMessageBox.ButtonRole.AcceptRole)
    box.setDefaultButton(btn_later)
    box.setEscapeButton(btn_later)
    try:
        box.exec()
        return box.clickedButton() == btn_now
    finally:
        box.deleteLater()


def _start_download_and_apply(
    window: QWidget,
    server_url: str,
    app_key: str,
    latest: str,
    download_url: str,
) -> None:
    global _download_active
    if _download_active:
        return
    _download_active = True

    plat = _platform_key()
    ext = ".exe" if plat == "windows" else (".zip" if plat == "macos" else ".tar.gz")
    safe_key = _SAFE_NAME_RE.sub("_", str(app_key or "nfc"))
    safe_ver = _SAFE_NAME_RE.sub("_", str(latest))
    dl_dir = tempfile.mkdtemp(prefix="hcmue_dl_") if plat == "linux" else tempfile.gettempdir()
    dest = os.path.join(dl_dir, f"hcmue_{safe_key}_{safe_ver}{ext}")

    cancel_event = threading.Event()
    dlg = QProgressDialog(
        f"Phát hiện phiên bản mới v{latest}. Đang tải bản cập nhật...",
        "Hủy",
        0,
        100,
        window,
    )
    dlg.setWindowTitle("Cập nhật ứng dụng HCMUE")
    dlg.setWindowModality(Qt.WindowModality.ApplicationModal)
    dlg.setProperty("hcmue_keep_on_expiry", True)
    dlg.setAutoClose(False)
    dlg.setAutoReset(False)
    dlg.setMinimumDuration(0)
    dlg.setValue(0)
    dlg.canceled.connect(cancel_event.set)
    dlg.show()

    sig = _UpdateSignals()
    _inflight_update_signals.add(sig)
    win_ref = weakref.ref(window)

    def _finish_ui() -> None:
        global _download_active
        _download_active = False
        _inflight_update_signals.discard(sig)
        if not sip.isdeleted(sig):
            sig.deleteLater()
        if not sip.isdeleted(dlg):
            dlg.close()
            dlg.deleteLater()

    def _on_prog(val: int) -> None:
        if sip.isdeleted(dlg):
            return
        if val < 0:
            dlg.setRange(0, 0)
        else:
            if dlg.maximum() == 0:
                dlg.setRange(0, 100)
            dlg.setValue(val)

    def _on_done(path: str) -> None:
        _finish_ui()
        w = win_ref()
        try:
            _apply_downloaded_update(path)
            QApplication.quit()
        except _UpdateApplyError as exc:
            if w is not None and not sip.isdeleted(w):
                _alert(w, "Cập nhật ứng dụng", f"Không thể tự động cài đặt bản v{latest}:\n{exc}", kind="warning")
        except (PermissionError, OSError) as exc:
            if w is not None and not sip.isdeleted(w):
                try:
                    from desktop_app.api import friendly_error

                    msg = friendly_error(exc)
                except Exception:
                    msg = "Không thể ghi hoặc thay thế tệp cài đặt."
                _alert(w, "Cập nhật ứng dụng", f"Không thể tự động cài đặt bản v{latest}:\n{msg}", kind="warning")
        except Exception:
            if w is not None and not sip.isdeleted(w):
                _alert(
                    w,
                    "Cập nhật ứng dụng",
                    f"Không thể giải nén hoặc khởi chạy trình cài đặt cập nhật v{latest}. Vui lòng thử lại.",
                    kind="warning",
                )

    def _on_fail(err: str) -> None:
        _finish_ui()
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            _alert(w, "Cập nhật ứng dụng", f"Không thể tải bản cập nhật v{latest}:\n{err}", kind="warning")

    def _on_cancelled() -> None:
        _finish_ui()

    sig.progress.connect(_on_prog, Qt.ConnectionType.QueuedConnection)
    sig.finished_ok.connect(_on_done, Qt.ConnectionType.QueuedConnection)
    sig.failed.connect(_on_fail, Qt.ConnectionType.QueuedConnection)
    sig.cancelled.connect(_on_cancelled, Qt.ConnectionType.QueuedConnection)
    QThreadPool.globalInstance().start(_DownloadRunnable(server_url, download_url, dest, sig, cancel_event))


def _has_open_attendance_session(window: QWidget) -> bool:
    att = getattr(window, "attendance_page", None)
    if att is None or sip.isdeleted(att):
        return False
    sess = getattr(att, "current_session", None)
    return isinstance(sess, dict) and sess.get("status") == "OPEN"


def check_for_updates(
    window: QWidget,
    server_url,
    app_key: str = "nfc",
    silent: bool = False,
) -> None:
    """Non-blocking version check safe on QThreadPool (accepts server_url str or ApiClient)."""
    global _check_active
    if _check_active or _download_active:
        return
    _check_active = True

    resolved_url = _resolve_server_url(server_url)
    sig = _UpdateSignals()
    _inflight_update_signals.add(sig)
    win_ref = weakref.ref(window)

    def _cleanup() -> None:
        global _check_active
        _check_active = False
        _inflight_update_signals.discard(sig)
        if not sip.isdeleted(sig):
            sig.deleteLater()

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
                _alert(w, "Cập nhật ứng dụng", msg, kind="info")
            return
        if not download_url:
            if not silent:
                _alert(
                    w,
                    "Cập nhật ứng dụng",
                    f"Phát hiện phiên bản v{latest}, nhưng chưa có gói cài đặt hợp lệ cho hệ điều hành này.",
                    kind="info",
                )
            return
        if silent and _has_open_attendance_session(w):
            try:
                from desktop_app.theme import show_toast

                show_toast(
                    w,
                    f"Đã có bản cập nhật v{latest}. Mở menu tài khoản → Kiểm tra cập nhật sau khi xong buổi.",
                    "info",
                    duration_ms=6000,
                )
            except Exception:
                pass
            return
        prompt = f"Đã có phiên bản mới v{latest} (hiện tại: v{APP_VERSION})."
        if notes:
            prompt += f"\n\n{notes}"
        prompt += "\n\nBạn có muốn tải và cập nhật ngay bây giờ không?"
        if _confirm_update(w, "Phát hiện bản cập nhật mới", prompt):
            if not sip.isdeleted(w):
                _start_download_and_apply(w, resolved_url, app_key, latest, download_url)

    def _on_up_to_date(latest: str) -> None:
        _cleanup()
        if silent:
            return
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            _alert(
                w,
                "Kiểm tra cập nhật",
                f"Bạn đang sử dụng phiên bản mới nhất (v{APP_VERSION}).\nPhiên bản máy chủ công bố: v{latest}.",
                kind="info",
            )

    def _on_error(err: str) -> None:
        _cleanup()
        if silent:
            return
        w = win_ref()
        if w is not None and not sip.isdeleted(w):
            _alert(
                w,
                "Kiểm tra cập nhật",
                f"Không thể kiểm tra phiên bản mới từ máy chủ:\n{err}",
                kind="warning",
            )

    sig.update_available.connect(_on_available, Qt.ConnectionType.QueuedConnection)
    sig.up_to_date.connect(_on_up_to_date, Qt.ConnectionType.QueuedConnection)
    sig.check_failed.connect(_on_error, Qt.ConnectionType.QueuedConnection)
    QThreadPool.globalInstance().start(_CheckRunnable(resolved_url, app_key, sig))


def schedule_auto_update(window: QWidget, server_url, app_key: str = "nfc", delay_ms: int = 1800) -> None:
    """Non-blocking startup auto-updater for Windows, macOS, and Ubuntu Linux."""
    resolved_url = _resolve_server_url(server_url)
    win_ref = weakref.ref(window)

    def _start_check() -> None:
        w = win_ref()
        if w is None or sip.isdeleted(w):
            return
        check_for_updates(w, resolved_url, app_key=app_key, silent=True)

    QTimer.singleShot(delay_ms, _start_check)
