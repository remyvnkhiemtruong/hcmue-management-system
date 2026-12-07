"""
Direct WinUSB / libusb reader for KAW-K136F 2D QR Scanner (VID_9901&PID_0301).
When the scanner is bound to WinUSB (via Zadig), Windows detaches kbdhid.sys so:
- ZERO raw URL characters can ever be typed into Word/Excel/Chrome.
- ZERO keyboard hooks are needed (real keyboard is 100% untouched).
- Reads raw 8-byte USB HID keyboard reports directly from the KAW-K136F chip in the background.
"""
import time
from PyQt6.QtCore import QThread, pyqtSignal

KAW_VID = 0x9901
KAW_PIDS = (0x0301, 0x0103)

# Standard USB HID Keyboard Usage IDs (Page 0x07)
HID_NORMAL = {
    0x04: "a", 0x05: "b", 0x06: "c", 0x07: "d", 0x08: "e", 0x09: "f",
    0x0A: "g", 0x0B: "h", 0x0C: "i", 0x0D: "j", 0x0E: "k", 0x0F: "l",
    0x10: "m", 0x11: "n", 0x12: "o", 0x13: "p", 0x14: "q", 0x15: "r",
    0x16: "s", 0x17: "t", 0x18: "u", 0x19: "v", 0x1A: "w", 0x1B: "x",
    0x1C: "y", 0x1D: "z",
    0x1E: "1", 0x1F: "2", 0x20: "3", 0x21: "4", 0x22: "5",
    0x23: "6", 0x24: "7", 0x25: "8", 0x26: "9", 0x27: "0",
    0x2C: " ", 0x2D: "-", 0x2E: "=", 0x2F: "[", 0x30: "]", 0x31: "\\",
    0x33: ";", 0x34: "'", 0x35: "`", 0x36: ",", 0x37: ".", 0x38: "/",
    # Numpad digits
    0x59: "1", 0x5A: "2", 0x5B: "3", 0x5C: "4", 0x5D: "5",
    0x5E: "6", 0x5F: "7", 0x60: "8", 0x61: "9", 0x62: "0",
    0x54: "/", 0x55: "*", 0x56: "-", 0x57: "+", 0x63: ".",
}

HID_SHIFT = {
    0x04: "A", 0x05: "B", 0x06: "C", 0x07: "D", 0x08: "E", 0x09: "F",
    0x0A: "G", 0x0B: "H", 0x0C: "I", 0x0D: "J", 0x0E: "K", 0x0F: "L",
    0x10: "M", 0x11: "N", 0x12: "O", 0x13: "P", 0x14: "Q", 0x15: "R",
    0x16: "S", 0x17: "T", 0x18: "U", 0x19: "V", 0x1A: "W", 0x1B: "X",
    0x1C: "Y", 0x1D: "Z",
    0x1E: "!", 0x1F: "@", 0x20: "#", 0x21: "$", 0x22: "%",
    0x23: "^", 0x24: "&", 0x25: "*", 0x26: "(", 0x27: ")",
    0x2C: " ", 0x2D: "_", 0x2E: "+", 0x2F: "{", 0x30: "}", 0x31: "|",
    0x33: ":", 0x34: '"', 0x35: "~", 0x36: "<", 0x37: ">", 0x38: "?",
    0x59: "1", 0x5A: "2", 0x5B: "3", 0x5C: "4", 0x5D: "5",
    0x5E: "6", 0x5F: "7", 0x60: "8", 0x61: "9", 0x62: "0",
}

HID_ENTER_CODES = (0x28, 0x58)  # Enter & Numpad Enter


class KawWinUsbThread(QThread):
    qr_detected = pyqtSignal(str, str)
    qr_status = pyqtSignal(str, bool)

    def __init__(self, debounce_sec: float = 2.0):
        super().__init__()
        self.debounce_sec = debounce_sec
        self._running = True
        self._active = False

    def set_active(self, active: bool):
        self._active = active

    def stop(self):
        self._running = False
        self.wait(1500)

    def _get_backend(self):
        try:
            import libusb_package
            return libusb_package.get_libusb1_backend()
        except Exception:
            return None

    def run(self):
        try:
            import usb.core
            import usb.util
        except Exception:
            return

        backend = self._get_backend()
        buf: list[str] = []
        prev_keys: set[int] = set()
        last_qr = ""
        last_emit = 0.0

        while self._running:
            dev = None
            try:
                for pid in KAW_PIDS:
                    dev = usb.core.find(idVendor=KAW_VID, idProduct=pid, backend=backend)
                    if dev is not None:
                        break
                if dev is None:
                    time.sleep(2.0)
                    continue

                try:
                    dev.set_configuration()
                except Exception:
                    pass

                cfg = dev.get_active_configuration()
                ep_in = None
                intf_num = None
                for intf in cfg:
                    for ep in intf:
                        is_in = usb.util.endpoint_direction(ep.bEndpointAddress) == usb.util.ENDPOINT_IN
                        is_intr = usb.util.endpoint_type(ep.bmAttributes) == usb.util.ENDPOINT_TYPE_INTR
                        if is_in and is_intr:
                            ep_in = ep
                            intf_num = intf.bInterfaceNumber
                            break
                    if ep_in is not None:
                        break

                if ep_in is None:
                    time.sleep(2.5)
                    continue

                try:
                    usb.util.claim_interface(dev, intf_num)
                except Exception:
                    # Device is still bound to kbdhid.sys (not WinUSB yet) — wait quietly
                    time.sleep(3.0)
                    continue

                self.qr_status.emit("KAW-K136F (WinUSB trực tiếp — Chặn link 100%)", True)
                buf.clear()
                prev_keys.clear()

                while self._running:
                    try:
                        data = dev.read(ep_in.bEndpointAddress, ep_in.wMaxPacketSize, timeout=250)
                        if len(data) < 3:
                            continue
                        modifier = int(data[0])
                        shift = bool(modifier & 0x22)  # Left Shift (0x02) or Right Shift (0x20)
                        cur_keys = {int(k) for k in data[2:8] if int(k) != 0}
                        new_keys = cur_keys - prev_keys
                        prev_keys = cur_keys

                        for code in new_keys:
                            if code in HID_ENTER_CODES:
                                line = "".join(buf).strip()
                                buf.clear()
                                now = time.monotonic()
                                if self._active and len(line) >= 4:
                                    if line != last_qr or (now - last_emit) >= self.debounce_sec:
                                        last_qr = line
                                        last_emit = now
                                        self.qr_detected.emit(line, "KAW_WINUSB")
                            else:
                                ch = (HID_SHIFT if shift else HID_NORMAL).get(code, "")
                                if ch:
                                    buf.append(ch)
                    except usb.core.USBTimeoutError:
                        continue
                    except Exception:
                        break

                try:
                    usb.util.release_interface(dev, intf_num)
                except Exception:
                    pass
                try:
                    usb.util.dispose_resources(dev)
                except Exception:
                    pass
            except Exception:
                time.sleep(2.5)
