"""Hardware workers for ACR1252U PC/SC NFC reader, KAW Serial QR scanner, and serialized audio feedback."""

from __future__ import annotations

import re
import threading
import time
from typing import Optional

from PyQt6 import sip
from PyQt6.QtCore import QThread, pyqtSignal

try:
    import winsound
except Exception:
    winsound = None

try:
    from smartcard.scard import SCARD_LEAVE_CARD
    from smartcard.System import readers as pcsc_readers

    HAS_PYSCARD = True
except Exception:
    SCARD_LEAVE_CARD = 0
    HAS_PYSCARD = False

try:
    import serial
    import serial.tools.list_ports as serial_list_ports

    HAS_PYSERIAL = True
except Exception:
    HAS_PYSERIAL = False

APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
_CTRL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")
_SAM_RE = re.compile(r"\bsam\b", re.IGNORECASE)
_COM_SPLIT_RE = re.compile(r"(\d+)")

# Keep references to threads that outlive wait() (e.g. wedged PC/SC or COM driver) so Qt never aborts on GC
_orphaned_threads: set[QThread] = set()


def retire_thread(thread: Optional[QThread], wait_ms: int = 1200) -> None:
    """Safely stop and dispose of a parentless hardware QThread without ever triggering Qt abort."""
    if thread is None or sip.isdeleted(thread):
        return
    if hasattr(thread, "stop"):
        try:
            thread.stop()  # type: ignore[attr-defined]
        except Exception:
            pass
    if thread.isRunning():
        if not thread.wait(wait_ms):
            _orphaned_threads.add(thread)

            def _on_orphan_done(t: QThread = thread) -> None:
                _orphaned_threads.discard(t)
                if not sip.isdeleted(t):
                    t.deleteLater()

            try:
                thread.finished.connect(_on_orphan_done)
            except Exception:
                pass
            if not thread.isRunning():
                _on_orphan_done()
            return
    if not sip.isdeleted(thread):
        thread.deleteLater()


# Serialized single-slot audio feedback worker (drops superseded tones, never blocks UI)
_beep_lock = threading.Lock()
_beep_cond = threading.Condition(_beep_lock)
_beep_pending: Optional[str] = None
_beep_started = False


def _beep_worker_loop() -> None:
    global _beep_pending
    while True:
        with _beep_cond:
            while _beep_pending is None:
                _beep_cond.wait()
            tone = _beep_pending
            _beep_pending = None
        if not winsound:
            continue
        try:
            if tone == "success":
                winsound.Beep(1240, 85)
            elif tone == "warning":
                winsound.Beep(680, 80)
                time.sleep(0.05)
                winsound.Beep(680, 80)
            else:
                winsound.Beep(360, 210)
        except Exception:
            pass


def play_beep(kind: str = "success") -> None:
    """Enqueue a non-blocking audio cue on a single serialized daemon worker (drops superseded tones)."""
    global _beep_pending, _beep_started
    if not winsound:
        return
    tone = str(kind or "success").lower()
    with _beep_cond:
        if not _beep_started:
            _beep_started = True
            threading.Thread(target=_beep_worker_loop, name="hcmue-beep-worker", daemon=True).start()
        _beep_pending = tone
        _beep_cond.notify()


def _natural_port_key(port_info) -> list:
    dev = str(getattr(port_info, "device", "") or "")
    return [int(tok) if tok.isdigit() else tok.upper() for tok in _COM_SPLIT_RE.split(dev)]


def list_com_ports() -> list[tuple[str, str]]:
    """Return [(device, 'COMx — Description'), ...] in natural numeric order (COM2 before COM10)."""
    if not HAS_PYSERIAL:
        return []
    try:
        ports = sorted(serial_list_ports.comports(), key=_natural_port_key)
        out: list[tuple[str, str]] = []
        for p in ports:
            desc = (p.description or "").strip()
            label = f"{p.device} — {desc}" if (desc and desc != p.device) else p.device
            out.append((p.device, label))
        return out
    except Exception:
        return []


def _select_nfc_reader(rds: list):
    """Prioritize ACR1252 PICC interface and exclude SAM-only slots (returns None if only SAM exists)."""
    non_sam = [r for r in rds if not _SAM_RE.search(str(r))]
    if not non_sam:
        return None

    def _score(r) -> tuple[int, str]:
        low = str(r).lower()
        if "1252" in low and "picc" in low:
            return (0, low)
        if "picc" in low:
            return (1, low)
        if "1252" in low:
            return (2, low)
        return (3, low)

    return min(non_sam, key=_score)


def _friendly_serial_error(port: str, exc: Exception) -> str:
    low = str(exc).lower()
    if "permissionerror" in low or "access is denied" in low or "in use" in low:
        return f"Cổng {port} đang được ứng dụng khác sử dụng — thử lại sau 2.5s..."
    if "filenotfound" in low or "cannot find" in low or "does not exist" in low:
        return f"Không thấy cổng {port} — thử lại sau 2.5s..."
    return f"Mất kết nối {port} — thử lại sau 2.5s..."


class NfcReaderWorker(QThread):
    uid_scanned = pyqtSignal(str)
    status_changed = pyqtSignal(str)
    connected_changed = pyqtSignal(bool)

    def __init__(self, parent=None):
        super().__init__(parent)
        self._stop_event = threading.Event()
        self._card_present = False
        self._last_uid = ""
        self._last_ts = 0.0

    def start(self, priority: QThread.Priority = QThread.Priority.InheritPriority) -> None:
        self._stop_event.clear()
        self._card_present = False
        self._last_uid = ""
        self._last_ts = 0.0
        super().start(priority)

    def stop(self) -> None:
        self._stop_event.set()

    def run(self) -> None:
        if not HAS_PYSCARD:
            self.connected_changed.emit(False)
            self.status_changed.emit("Chưa cài đặt trình điều khiển đầu đọc thẻ NFC")
            return

        last_reader_name = ""
        while not self._stop_event.is_set():
            try:
                rds = pcsc_readers()
                if not rds:
                    self._card_present = False
                    if last_reader_name != "NONE":
                        last_reader_name = "NONE"
                        self.connected_changed.emit(False)
                        self.status_changed.emit("Chưa phát hiện đầu đọc thẻ ACR1252")
                    self._stop_event.wait(0.75)
                    continue

                target = _select_nfc_reader(rds)
                if target is None:
                    self._card_present = False
                    if last_reader_name != "SAM_ONLY":
                        last_reader_name = "SAM_ONLY"
                        self.connected_changed.emit(False)
                        self.status_changed.emit("Chỉ thấy khe SAM — chưa phát hiện giao diện PICC NFC")
                    self._stop_event.wait(0.75)
                    continue

                rname = str(target)
                if rname != last_reader_name:
                    last_reader_name = rname
                    self.connected_changed.emit(True)
                    self.status_changed.emit(f"Đã kết nối NFC: {rname}")

                conn = None
                read_ok = False
                try:
                    conn = target.createConnection()
                    try:
                        conn.connect(disposition=SCARD_LEAVE_CARD)
                    except TypeError:
                        conn.connect()
                    data, sw1, sw2 = conn.transmit(APDU_GET_UID)
                    if sw1 == 0x90 and sw2 == 0x00 and data:
                        read_ok = True
                        uid = "".join(f"{b:02X}" for b in data)
                        now = time.monotonic()
                        # Allow immediate back-to-back reads of a DIFFERENT card; debounce same card >= 1.5s after removal
                        if uid != self._last_uid or (not self._card_present and (now - self._last_ts) >= 1.5):
                            self._last_uid = uid
                            self._last_ts = now
                            self.uid_scanned.emit(uid)
                        self._card_present = True
                except Exception:
                    # Card removed or not present
                    self._card_present = False
                finally:
                    if conn is not None:
                        try:
                            conn.disconnect()
                        except Exception:
                            pass
                        if hasattr(conn, "release"):
                            try:
                                conn.release()
                            except Exception:
                                pass

                if not read_ok:
                    self._card_present = False
                self._stop_event.wait(0.18)
            except Exception:
                self._card_present = False
                if last_reader_name != "NONE":
                    last_reader_name = "NONE"
                    self.connected_changed.emit(False)
                    self.status_changed.emit("Chưa phát hiện đầu đọc thẻ ACR1252")
                self._stop_event.wait(0.9)


class KawSerialWorker(QThread):
    qr_scanned = pyqtSignal(str)
    status_changed = pyqtSignal(str)
    connected_changed = pyqtSignal(bool)

    def __init__(self, port: str, baud: int = 115200, parent=None):
        super().__init__(parent)
        self.port = port
        self.baud = int(baud)
        self._stop_event = threading.Event()
        self._last_qr = ""
        self._last_ts = 0.0

    def start(self, priority: QThread.Priority = QThread.Priority.InheritPriority) -> None:
        self._stop_event.clear()
        self._last_qr = ""
        self._last_ts = 0.0
        super().start(priority)

    def stop(self) -> None:
        self._stop_event.set()

    def _emit_payload(self, raw_bytes: bytes) -> None:
        text = raw_bytes.decode("utf-8", errors="ignore")
        text = _CTRL_CHARS_RE.sub("", text).strip()
        if not text:
            return
        now = time.monotonic()
        if text == self._last_qr and (now - self._last_ts) < 2.2:
            return
        self._last_qr = text
        self._last_ts = now
        self.qr_scanned.emit(text)

    def run(self) -> None:
        if not HAS_PYSERIAL:
            self.connected_changed.emit(False)
            self.status_changed.emit("Thiếu trình điều khiển cổng nối tiếp COM")
            return

        while not self._stop_event.is_set():
            ser = None
            try:
                ser = serial.Serial(self.port, self.baud, timeout=0.05)
                if self._stop_event.is_set():
                    break
                try:
                    ser.reset_input_buffer()
                except Exception:
                    pass
                self.connected_changed.emit(True)
                self.status_changed.emit(f"KAW COM ({self.port} @ {self.baud})")
                buf = bytearray()
                last_rx = 0.0

                while not self._stop_event.is_set():
                    chunk = ser.read(256)
                    now = time.monotonic()
                    if chunk:
                        buf.extend(chunk)
                        if len(buf) > 4096:
                            buf.clear()
                            continue
                        last_rx = now
                        while True:
                            idx_n = buf.find(b"\n")
                            idx_r = buf.find(b"\r")
                            candidates = [i for i in (idx_n, idx_r) if i >= 0]
                            if not candidates:
                                break
                            cut = min(candidates)
                            frame = bytes(buf[:cut])
                            del buf[: cut + 1]
                            if frame:
                                self._emit_payload(frame)
                    elif buf and (now - last_rx) >= 0.13:
                        frame = bytes(buf)
                        buf.clear()
                        self._emit_payload(frame)
            except Exception as exc:
                if not self._stop_event.is_set():
                    self.status_changed.emit(_friendly_serial_error(self.port, exc))
            finally:
                if ser is not None:
                    try:
                        ser.close()
                    except Exception:
                        pass
                if not self._stop_event.is_set():
                    self.connected_changed.emit(False)

            if not self._stop_event.is_set():
                self._stop_event.wait(2.5)
