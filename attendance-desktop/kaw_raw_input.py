"""
Direct Win32 Raw Input reader locked exclusively to KAW 2D QR Scanner (VID_9901&PID_0301).
- Ignores all normal laptop/USB keyboards completely.
- Reads raw virtual-key codes BEFORE Unikey/IME (zero Vietnamese keyboard corruption).
- Works even when the HCMUE app is minimized or unfocused (RIDEV_INPUTSINK).
"""
import ctypes
import sys
import time
from ctypes import wintypes
from PyQt6.QtCore import QThread, pyqtSignal

TARGET_HWIDS = ("VID_9901&PID_0301",)

WM_INPUT = 0x00FF
RIM_TYPEKEYBOARD = 1
RID_INPUT = 0x10000003
RIDI_DEVICENAME = 0x20000007
RIDEV_INPUTSINK = 0x00000100
RI_KEY_BREAK = 0x0001
VK_SHIFT = 0x10
VK_LSHIFT = 0xA0
VK_RSHIFT = 0xA1
VK_RETURN = 0x0D

SHIFT_MAP = {
    0x30: ")", 0x31: "!", 0x32: "@", 0x33: "#", 0x34: "$",
    0x35: "%", 0x36: "^", 0x37: "&", 0x38: "*", 0x39: "(",
    0xBD: "_", 0xBB: "+", 0xDB: "{", 0xDD: "}", 0xDC: "|",
    0xBA: ":", 0xDE: '"', 0xBC: "<", 0xBE: ">", 0xBF: "?", 0xC0: "~",
}
NORMAL_MAP = {
    0xBD: "-", 0xBB: "=", 0xDB: "[", 0xDD: "]", 0xDC: "\\",
    0xBA: ";", 0xDE: "'", 0xBC: ",", 0xBE: ".", 0xBF: "/", 0xC0: "`",
    0x20: " ",
}


def vk_to_char(vk: int, shift: bool) -> str:
    if 0x30 <= vk <= 0x39:
        return SHIFT_MAP[vk] if shift else chr(vk)
    if 0x60 <= vk <= 0x69:
        return chr(vk - 0x60 + 0x30)
    if 0x41 <= vk <= 0x5A:
        return chr(vk) if shift else chr(vk + 32)
    if shift and vk in SHIFT_MAP:
        return SHIFT_MAP[vk]
    if not shift and vk in NORMAL_MAP:
        return NORMAL_MAP[vk]
    return ""


class RAWINPUTDEVICE(ctypes.Structure):
    _fields_ = [
        ("usUsagePage", wintypes.USHORT),
        ("usUsage", wintypes.USHORT),
        ("dwFlags", wintypes.DWORD),
        ("hwndTarget", wintypes.HWND),
    ]


class RAWINPUTHEADER(ctypes.Structure):
    _fields_ = [
        ("dwType", wintypes.DWORD),
        ("dwSize", wintypes.DWORD),
        ("hDevice", wintypes.HANDLE),
        ("wParam", wintypes.WPARAM),
    ]


class RAWKEYBOARD(ctypes.Structure):
    _fields_ = [
        ("MakeCode", wintypes.USHORT),
        ("Flags", wintypes.USHORT),
        ("Reserved", wintypes.USHORT),
        ("VKey", wintypes.USHORT),
        ("Message", wintypes.UINT),
        ("ExtraInformation", wintypes.ULONG),
    ]


class RAWINPUT_KB(ctypes.Structure):
    _fields_ = [
        ("header", RAWINPUTHEADER),
        ("keyboard", RAWKEYBOARD),
    ]


WNDPROC = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)


class WNDCLASSW(ctypes.Structure):
    _fields_ = [
        ("style", wintypes.UINT),
        ("lpfnWndProc", WNDPROC),
        ("cbClsExtra", ctypes.c_int),
        ("cbWndExtra", ctypes.c_int),
        ("hInstance", wintypes.HINSTANCE),
        ("hIcon", wintypes.HICON),
        ("hCursor", wintypes.HICON),
        ("hbrBackground", wintypes.HBRUSH),
        ("lpszMenuName", wintypes.LPCWSTR),
        ("lpszClassName", wintypes.LPCWSTR),
    ]


class KawRawInputThread(QThread):
    qr_detected = pyqtSignal(str)
    qr_status = pyqtSignal(bool, str)

    def __init__(self, debounce_sec: float = 2.0):
        super().__init__()
        self.debounce_sec = debounce_sec
        self._running = True
        self._hwnd = None

    def stop(self):
        self._running = False
        if self._hwnd and sys.platform == "win32":
            try:
                ctypes.windll.user32.PostMessageW(self._hwnd, 0x0012, 0, 0)  # WM_QUIT
            except Exception:
                pass
        self.wait(1500)

    def run(self):
        if sys.platform != "win32":
            return

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        # Explicit 64-bit Win32 signatures to prevent pointer truncation / Access Violation
        kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
        kernel32.GetModuleHandleW.restype = wintypes.HMODULE
        user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.DefWindowProcW.restype = ctypes.c_ssize_t
        user32.GetRawInputDeviceInfoW.argtypes = [wintypes.HANDLE, wintypes.UINT, wintypes.LPVOID, ctypes.POINTER(wintypes.UINT)]
        user32.GetRawInputDeviceInfoW.restype = wintypes.UINT
        user32.GetRawInputData.argtypes = [wintypes.HANDLE, wintypes.UINT, wintypes.LPVOID, ctypes.POINTER(wintypes.UINT), wintypes.UINT]
        user32.GetRawInputData.restype = wintypes.UINT
        user32.RegisterRawInputDevices.argtypes = [ctypes.POINTER(RAWINPUTDEVICE), wintypes.UINT, wintypes.UINT]
        user32.RegisterRawInputDevices.restype = wintypes.BOOL
        user32.RegisterClassW.argtypes = [ctypes.POINTER(WNDCLASSW)]
        user32.RegisterClassW.restype = wintypes.ATOM
        user32.CreateWindowExW.argtypes = [
            wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
            ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
            wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID,
        ]
        user32.CreateWindowExW.restype = wintypes.HWND
        user32.DestroyWindow.argtypes = [wintypes.HWND]
        user32.DestroyWindow.restype = wintypes.BOOL
        user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.PostMessageW.restype = wintypes.BOOL
        user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
        user32.GetMessageW.restype = wintypes.BOOL
        user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
        user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]

        device_match_cache = {}
        buf = []
        shift_down = False
        last_qr = ""
        last_time = 0.0

        def is_kaw_device(h_dev) -> bool:
            key = int(h_dev or 0)
            if key in device_match_cache:
                return device_match_cache[key]
            size = wintypes.UINT(0)
            user32.GetRawInputDeviceInfoW(h_dev, RIDI_DEVICENAME, None, ctypes.byref(size))
            matched = False
            if size.value > 0:
                name_buf = ctypes.create_unicode_buffer(size.value + 1)
                if user32.GetRawInputDeviceInfoW(h_dev, RIDI_DEVICENAME, name_buf, ctypes.byref(size)) > 0:
                    upper = name_buf.value.upper()
                    matched = any(hwid in upper for hwid in TARGET_HWIDS)
            device_match_cache[key] = matched
            return matched

        def wnd_proc(hwnd, msg, wparam, lparam):
            nonlocal shift_down, last_qr, last_time
            try:
                if msg == WM_INPUT:
                    size = wintypes.UINT(0)
                    user32.GetRawInputData(
                        wintypes.HANDLE(lparam),
                        RID_INPUT,
                        None,
                        ctypes.byref(size),
                        ctypes.sizeof(RAWINPUTHEADER),
                    )
                    if size.value >= ctypes.sizeof(RAWINPUT_KB):
                        raw_buf = ctypes.create_string_buffer(size.value)
                        if (
                            user32.GetRawInputData(
                                wintypes.HANDLE(lparam),
                                RID_INPUT,
                                raw_buf,
                                ctypes.byref(size),
                                ctypes.sizeof(RAWINPUTHEADER),
                            )
                            > 0
                        ):
                            raw = ctypes.cast(raw_buf, ctypes.POINTER(RAWINPUT_KB)).contents
                            if raw.header.dwType == RIM_TYPEKEYBOARD and is_kaw_device(raw.header.hDevice):
                                vk = raw.keyboard.VKey
                                is_up = bool(raw.keyboard.Flags & RI_KEY_BREAK)
                                if vk in (VK_SHIFT, VK_LSHIFT, VK_RSHIFT):
                                    shift_down = not is_up
                                elif not is_up:
                                    if vk == VK_RETURN:
                                        line = "".join(buf).strip()
                                        buf.clear()
                                        now = time.monotonic()
                                        if len(line) >= 4 and (line != last_qr or (now - last_time) > self.debounce_sec):
                                            last_qr = line
                                            last_time = now
                                            self.qr_detected.emit(line)
                                    else:
                                        ch = vk_to_char(vk, shift_down)
                                        if ch:
                                            buf.append(ch)
                    return 0
            except Exception:
                return 0
            return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

        self._proc_ref = WNDPROC(wnd_proc)
        h_inst = kernel32.GetModuleHandleW(None)
        cls_name = f"HcmueKawRawInput_{int(time.time() * 1000)}"
        wc = WNDCLASSW()
        wc.lpfnWndProc = self._proc_ref
        wc.hInstance = h_inst
        wc.lpszClassName = cls_name
        user32.RegisterClassW(ctypes.byref(wc))

        hwnd = user32.CreateWindowExW(0, cls_name, cls_name, 0, 0, 0, 0, 0, None, None, h_inst, None)
        self._hwnd = hwnd
        if not hwnd:
            self.qr_status.emit(False, "Không khởi tạo được bộ đọc KAW Raw Input")
            return

        rid = RAWINPUTDEVICE()
        rid.usUsagePage = 0x01
        rid.usUsage = 0x06
        rid.dwFlags = RIDEV_INPUTSINK
        rid.hwndTarget = hwnd
        if not user32.RegisterRawInputDevices(ctypes.byref(rid), 1, ctypes.sizeof(RAWINPUTDEVICE)):
            self.qr_status.emit(False, "Không đăng ký được thiết bị KAW Raw Input")
            return

        self.qr_status.emit(True, "KAW 2D (VID_9901&PID_0301) — Sẵn sàng (Raw Input)")

        msg = wintypes.MSG()
        while self._running and user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

        user32.DestroyWindow(hwnd)
        self._hwnd = None
