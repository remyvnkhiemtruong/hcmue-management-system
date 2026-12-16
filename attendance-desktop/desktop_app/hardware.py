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


def play_beep(success: bool = True):
    if not winsound:
        return
    try:
        if success:
            winsound.Beep(1200, 90)
        else:
            winsound.Beep(420, 220)
    except Exception:
        pass


def list_com_ports() -> list[str]:
    if not HAS_PYSERIAL:
        return []
    try:
        return [p.device for p in serial_list_ports.comports()]
    except Exception:
        return []


class NfcReaderWorker(QThread):
    uid_scanned = pyqtSignal(str)
    status_changed = pyqtSignal(str)

    def __init__(self, parent=None):
        super().__init__(parent)
        self._running = True
        self._last_uid = ""
        self._last_ts = 0.0

    def stop(self):
        self._running = False

    def run(self):
        if not HAS_PYSCARD:
            self.status_changed.emit("Chưa cài đặt driver PC/SC (pyscard)")
            return
        last_reader_name = ""
        while self._running:
            try:
                rds = pcsc_readers()
                if not rds:
                    if last_reader_name != "NONE":
                        last_reader_name = "NONE"
                        self.status_changed.emit("Chưa phát hiện đầu đọc thẻ ACR1252")
                    time.sleep(0.8)
                    continue
                target = next((r for r in rds if "1252" in str(r) or "PICC" in str(r).upper()), rds[0])
                rname = str(target)
                if rname != last_reader_name:
                    last_reader_name = rname
                    self.status_changed.emit(f"Đã kết nối NFC: {rname}")
                try:
                    conn = target.createConnection()
                    conn.connect()
                    data, sw1, sw2 = conn.transmit(APDU_GET_UID)
                    conn.disconnect()
                    if sw1 == 0x90 and sw2 == 0x00 and data:
                        uid = "".join(f"{b:02X}" for b in data)
                        now = time.time()
                        if uid != self._last_uid or (now - self._last_ts) > 2.2:
                            self._last_uid = uid
                            self._last_ts = now
                            self.uid_scanned.emit(uid)
                except Exception:
                    # No card present on reader
                    pass
                time.sleep(0.22)
            except Exception:
                time.sleep(1.0)


class KawSerialWorker(QThread):
    qr_scanned = pyqtSignal(str)
    status_changed = pyqtSignal(str)

    def __init__(self, port: str, baud: int = 115200, parent=None):
        super().__init__(parent)
        self.port = port
        self.baud = baud
        self._running = True

    def stop(self):
        self._running = False

    def run(self):
        if not HAS_PYSERIAL:
            self.status_changed.emit("Thiếu thư viện pyserial")
            return
        ser = None
        try:
            ser = serial.Serial(self.port, self.baud, timeout=0.3)
            self.status_changed.emit(f"Đã kết nối KAW COM ({self.port})")
            buf = bytearray()
            while self._running:
                chunk = ser.read(256)
                if chunk:
                    buf.extend(chunk)
                    while b"\n" in buf or b"\r" in buf:
                        raw = bytes(buf)
                        buf.clear()
                        for line in raw.replace(b"\r", b"\n").split(b"\n"):
                            text = line.decode("utf-8", errors="ignore").strip()
                            if text:
                                self.qr_scanned.emit(text)
        except Exception as exc:
            self.status_changed.emit(f"Lỗi cổng COM {self.port}: {exc}")
        finally:
            if ser:
                try:
                    ser.close()
                except Exception:
                    pass
