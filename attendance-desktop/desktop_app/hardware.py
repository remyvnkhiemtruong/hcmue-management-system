"""Hardware workers for ACR1252U PC/SC NFC reader, KAW Serial QR scanner, and async audio feedback."""

from __future__ import annotations

import re
import threading
import time

from PyQt6.QtCore import QThread, pyqtSignal

try:
    import winsound
except Exception:
    winsound = None

try:
    from smartcard.System import readers as pcsc_readers

    HAS_PYSCARD = True
except Exception:
    HAS_PYSCARD = False

try:
    import serial
    import serial.tools.list_ports as serial_list_ports

    HAS_PYSERIAL = True
except Exception:
    HAS_PYSERIAL = False

APDU_GET_UID = [0xFF, 0xCA, 0x00, 0x00, 0x00]
_CTRL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]+")


def play_beep(kind: str | bool = "success") -> None:
    """Play non-blocking distinct audio cue on a daemon thread (never freezes Qt UI)."""
    if not winsound:
        return
    if kind is True:
        tone = "success"
    elif kind is False:
        tone = "error"
    else:
        tone = str(kind or "success").lower()

    def _run() -> None:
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

    threading.Thread(target=_run, name="hcmue-beep", daemon=True).start()


def list_com_ports() -> list[tuple[str, str]]:
    """Return [(device, 'COMx — Description'), ...] sorted by device name."""
    if not HAS_PYSERIAL:
        return []
    try:
        ports = sorted(serial_list_ports.comports(), key=lambda p: p.device or "")
        out: list[tuple[str, str]] = []
        for p in ports:
            desc = (p.description or "").strip()
            if desc and desc != p.device:
                label = f"{p.device} — {desc}"
            else:
                label = p.device
            out.append((p.device, label))
        return out
    except Exception:
        return []


def _select_nfc_reader(rds: list):
    """Prioritize ACR1252 PICC interface over SAM 0 slot."""
    def _score(r) -> tuple[int, str]:
        low = str(r).lower()
        is_sam = "sam" in low
        if "1252" in low and "picc" in low and not is_sam:
            return (0, low)
        if "picc" in low and not is_sam:
            return (1, low)
        if "1252" in low and not is_sam:
            return (2, low)
        if not is_sam:
            return (3, low)
        return (4, low)

    return min(rds, key=_score)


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

    def stop(self) -> None:
        self._stop_event.set()

    def run(self) -> None:
        self._stop_event.clear()
        if not HAS_PYSCARD:
            self.connected_changed.emit(False)
            self.status_changed.emit("Chưa cài đặt driver PC/SC (pyscard)")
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
                rname = str(target)
                if rname != last_reader_name:
                    last_reader_name = rname
                    self.connected_changed.emit(True)
                    self.status_changed.emit(f"Đã kết nối NFC: {rname}")

                conn = None
                read_ok = False
                try:
                    conn = target.createConnection()
                    conn.connect()
                    data, sw1, sw2 = conn.transmit(APDU_GET_UID)
                    if sw1 == 0x90 and sw2 == 0x00 and data:
                        read_ok = True
                        uid = "".join(f"{b:02X}" for b in data)
                        now = time.monotonic()
                        if not self._card_present:
                            if uid != self._last_uid or (now - self._last_ts) >= 1.5:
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

                if not read_ok:
                    self._card_present = False
                self._stop_event.wait(0.18)
            except Exception:
                self._card_present = False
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
        self._stop_event.clear()
        if not HAS_PYSERIAL:
            self.connected_changed.emit(False)
            self.status_changed.emit("Thiếu thư viện pyserial")
            return

        while not self._stop_event.is_set():
            ser = None
            try:
                ser = serial.Serial(self.port, self.baud, timeout=0.05)
                self.connected_changed.emit(True)
                self.status_changed.emit(f"KAW COM ({self.port} @ {self.baud})")
                buf = bytearray()
                last_rx = 0.0

                while not self._stop_event.is_set():
                    chunk = ser.read(256)
                    now = time.monotonic()
                    if chunk:
                        buf.extend(chunk)
                        last_rx = now
                        # Extract all complete CR/LF-terminated frames while keeping partial tail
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
                        # 130ms idle flush for scanners that omit trailing CR/LF
                        frame = bytes(buf)
                        buf.clear()
                        self._emit_payload(frame)
            except Exception as exc:
                self.connected_changed.emit(False)
                if not self._stop_event.is_set():
                    self.status_changed.emit(f"Mất kết nối {self.port} ({exc}) — thử lại sau 2.5s...")
            finally:
                if ser is not None:
                    try:
                        ser.close()
                    except Exception:
                        pass
                self.connected_changed.emit(False)

            if not self._stop_event.is_set():
                self._stop_event.wait(2.5)
