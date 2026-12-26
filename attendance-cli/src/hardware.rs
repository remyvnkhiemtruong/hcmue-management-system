//! Cross-platform hardware support:
//! - Windows: Native winscard.dll PC/SC ACR1252U NFC + Win32 COM Serial + Beep + UTF-8/ANSI console
//! - Linux:   Native POSIX termios Serial (/dev/ttyUSB*, /dev/ttyACM*) + libpcsclite.so.1 ACR1252U NFC bridge + ANSI bell

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::Sender;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone)]
pub enum HardwareEvent {
    NfcUid(String),
    NfcStatus(bool, String),
    SerialQr(String),
    SerialStatus(bool, String),
}

// ============================================================
// Console UTF-8 / ANSI Initialization & Beep
// ============================================================

#[cfg(windows)]
pub fn init_console() {
    extern "system" {
        fn SetConsoleOutputCP(wCodePageID: u32) -> i32;
        fn SetConsoleCP(wCodePageID: u32) -> i32;
        fn GetStdHandle(nStdHandle: u32) -> isize;
        fn GetConsoleMode(hConsoleHandle: isize, lpMode: *mut u32) -> i32;
        fn SetConsoleMode(hConsoleHandle: isize, dwMode: u32) -> i32;
    }
    const STD_OUTPUT_HANDLE: u32 = (-11i32) as u32;
    const ENABLE_VIRTUAL_TERMINAL_PROCESSING: u32 = 0x0004;
    unsafe {
        SetConsoleOutputCP(65001);
        SetConsoleCP(65001);
        let h = GetStdHandle(STD_OUTPUT_HANDLE);
        if h != 0 && h != -1 {
            let mut mode: u32 = 0;
            if GetConsoleMode(h, &mut mode) != 0 {
                let _ = SetConsoleMode(h, mode | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn init_console() {}

pub fn beep(kind: &str, enabled: bool) {
    if !enabled {
        return;
    }
    let kind_owned = kind.to_string();
    thread::spawn(move || {
        #[cfg(windows)]
        {
            extern "system" {
                fn Beep(dwFreq: u32, dwDuration: u32) -> i32;
            }
            unsafe {
                match kind_owned.as_str() {
                    "success" => {
                        let _ = Beep(1240, 80);
                    }
                    "warning" => {
                        let _ = Beep(720, 75);
                        thread::sleep(Duration::from_millis(45));
                        let _ = Beep(720, 75);
                    }
                    _ => {
                        let _ = Beep(360, 190);
                    }
                }
            }
        }
        #[cfg(not(windows))]
        {
            use std::io::Write;
            let count = if kind_owned == "success" { 1 } else { 2 };
            for i in 0..count {
                print!("\x07");
                let _ = std::io::stdout().flush();
                if i + 1 < count {
                    thread::sleep(Duration::from_millis(80));
                }
            }
        }
    });
}

// ============================================================
// ACR1252U PC/SC NFC Reader Background Thread
// ============================================================

pub fn spawn_nfc_worker(tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    thread::spawn(move || {
        #[cfg(windows)]
        win_nfc_loop(tx, stop);

        #[cfg(target_os = "linux")]
        linux_nfc_loop(tx, stop);

        #[cfg(not(any(windows, target_os = "linux")))]
        {
            let _ = tx.send(HardwareEvent::NfcStatus(false, "NFC PC/SC chưa hỗ trợ trên hệ điều hành này".to_string()));
            let _ = stop;
        }
    });
}

#[cfg(windows)]
fn win_nfc_loop(tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    #[repr(C)]
    struct ScardIoRequest {
        dw_protocol: u32,
        cb_pci_length: u32,
    }

    #[link(name = "winscard")]
    extern "system" {
        fn SCardEstablishContext(dwScope: u32, pvReserved1: *const u8, pvReserved2: *const u8, phContext: *mut usize) -> i32;
        fn SCardReleaseContext(hContext: usize) -> i32;
        fn SCardListReadersW(hContext: usize, mszGroups: *const u16, mszReaders: *mut u16, pcchReaders: *mut u32) -> i32;
        fn SCardConnectW(
            hContext: usize,
            szReader: *const u16,
            dwShareMode: u32,
            dwPreferredProtocols: u32,
            phCard: *mut usize,
            pdwActiveProtocol: *mut u32,
        ) -> i32;
        fn SCardDisconnect(hCard: usize, dwDisposition: u32) -> i32;
        fn SCardTransmit(
            hCard: usize,
            pioSendPci: *const ScardIoRequest,
            pbSendBuffer: *const u8,
            cbSendLength: u32,
            pioRecvPci: *mut ScardIoRequest,
            pbRecvBuffer: *mut u8,
            pcbRecvLength: *mut u32,
        ) -> i32;
    }

    const SCARD_SCOPE_USER: u32 = 0;
    const SCARD_SHARE_SHARED: u32 = 2;
    const SCARD_PROTOCOL_T0: u32 = 1;
    const SCARD_PROTOCOL_T1: u32 = 2;
    const SCARD_LEAVE_CARD: u32 = 0;
    const APDU_GET_UID: [u8; 5] = [0xFF, 0xCA, 0x00, 0x00, 0x00];

    let mut ctx: usize = 0;
    let mut last_reader = String::new();
    let mut card_present = false;
    let mut last_uid = String::new();
    let mut last_ts = Instant::now() - Duration::from_secs(10);

    while !stop.load(Ordering::Relaxed) {
        if ctx == 0 {
            let rc = unsafe { SCardEstablishContext(SCARD_SCOPE_USER, std::ptr::null(), std::ptr::null(), &mut ctx) };
            if rc != 0 {
                if last_reader != "ERR_CTX" {
                    last_reader = "ERR_CTX".to_string();
                    let _ = tx.send(HardwareEvent::NfcStatus(false, "Dịch vụ Smart Card (SCardSvr) chưa chạy".to_string()));
                }
                thread::sleep(Duration::from_millis(1200));
                continue;
            }
        }

        let mut needed: u32 = 0;
        let rc_len = unsafe { SCardListReadersW(ctx, std::ptr::null(), std::ptr::null_mut(), &mut needed) };
        if rc_len != 0 || needed <= 1 {
            card_present = false;
            if last_reader != "NONE" {
                last_reader = "NONE".to_string();
                let _ = tx.send(HardwareEvent::NfcStatus(false, "Chưa phát hiện đầu đọc ACR1252U (đang chờ cắm USB...)".to_string()));
            }
            thread::sleep(Duration::from_millis(800));
            continue;
        }

        let mut buf = vec![0u16; needed as usize];
        let rc_list = unsafe { SCardListReadersW(ctx, std::ptr::null(), buf.as_mut_ptr(), &mut needed) };
        if rc_list != 0 {
            thread::sleep(Duration::from_millis(600));
            continue;
        }

        let mut readers: Vec<String> = Vec::new();
        let mut start = 0usize;
        for i in 0..buf.len() {
            if buf[i] == 0 {
                if i > start {
                    readers.push(String::from_utf16_lossy(&buf[start..i]));
                }
                start = i + 1;
                if i + 1 < buf.len() && buf[i + 1] == 0 {
                    break;
                }
            }
        }

        let chosen = pick_best_reader(&readers);
        let Some(reader_name) = chosen else {
            card_present = false;
            if last_reader != "SAM_ONLY" {
                last_reader = "SAM_ONLY".to_string();
                let _ = tx.send(HardwareEvent::NfcStatus(false, "Chỉ thấy khe SAM — chưa thấy giao diện PICC NFC".to_string()));
            }
            thread::sleep(Duration::from_millis(800));
            continue;
        };

        if reader_name != last_reader {
            last_reader = reader_name.clone();
            let _ = tx.send(HardwareEvent::NfcStatus(true, format!("Đã kết nối NFC: {}", reader_name)));
        }

        let wide: Vec<u16> = reader_name.encode_utf16().chain(std::iter::once(0)).collect();
        let mut hcard: usize = 0;
        let mut active_proto: u32 = 0;
        let rc_conn = unsafe {
            SCardConnectW(
                ctx,
                wide.as_ptr(),
                SCARD_SHARE_SHARED,
                SCARD_PROTOCOL_T0 | SCARD_PROTOCOL_T1,
                &mut hcard,
                &mut active_proto,
            )
        };

        if rc_conn == 0 && hcard != 0 {
            let pci = ScardIoRequest {
                dw_protocol: if active_proto == 0 { SCARD_PROTOCOL_T1 } else { active_proto },
                cb_pci_length: std::mem::size_of::<ScardIoRequest>() as u32,
            };
            let mut recv = [0u8; 64];
            let mut recv_len: u32 = recv.len() as u32;
            let rc_tx = unsafe {
                SCardTransmit(
                    hcard,
                    &pci,
                    APDU_GET_UID.as_ptr(),
                    APDU_GET_UID.len() as u32,
                    std::ptr::null_mut(),
                    recv.as_mut_ptr(),
                    &mut recv_len,
                )
            };
            unsafe {
                let _ = SCardDisconnect(hcard, SCARD_LEAVE_CARD);
            }
            if rc_tx == 0 && recv_len >= 2 {
                let n = recv_len as usize;
                let sw1 = recv[n - 2];
                let sw2 = recv[n - 1];
                if sw1 == 0x90 && sw2 == 0x00 && n > 2 {
                    let uid: String = recv[..n - 2].iter().map(|b| format!("{:02X}", b)).collect();
                    let now = Instant::now();
                    if uid != last_uid || (!card_present && now.duration_since(last_ts) >= Duration::from_millis(1500)) {
                        last_uid = uid.clone();
                        last_ts = now;
                        let _ = tx.send(HardwareEvent::NfcUid(uid));
                    }
                    card_present = true;
                } else {
                    card_present = false;
                }
            } else {
                card_present = false;
            }
        } else {
            card_present = false;
        }

        thread::sleep(Duration::from_millis(180));
    }

    if ctx != 0 {
        unsafe {
            let _ = SCardReleaseContext(ctx);
        }
    }
}

#[cfg(target_os = "linux")]
fn linux_nfc_loop(tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    // Tiny zero-pip stdlib ctypes bridge to libpcsclite.so.1 so static musl ELF works on EVERY Linux distro!
    const PY_PCSC_BRIDGE: &str = r#"
import ctypes, ctypes.util, sys, time

lib = None
for cand in ("libpcsclite.so.1", "libpcsclite.so", "/usr/lib/x86_64-linux-gnu/libpcsclite.so.1", "/usr/lib64/libpcsclite.so.1"):
    try:
        lib = ctypes.CDLL(cand)
        break
    except OSError:
        pass
if not lib:
    print("STATUS:0:Chưa cài libpcsclite1 (cài: sudo apt install pcscd libpcsclite1)", flush=True)
    sys.exit(0)

class SCARD_IO_REQUEST(ctypes.Structure):
    _fields_ = [("dwProtocol", ctypes.c_ulong), ("cbPciLength", ctypes.c_ulong)]

ULONG = ctypes.c_ulong
LONG = ctypes.c_long
DWORD = ctypes.c_ulong
SCARDCONTEXT = LONG
SCARDHANDLE = LONG

lib.SCardEstablishContext.argtypes = [DWORD, ctypes.c_void_p, ctypes.c_void_p, ctypes.POINTER(SCARDCONTEXT)]
lib.SCardEstablishContext.restype = LONG
lib.SCardListReaders.argtypes = [SCARDCONTEXT, ctypes.c_char_p, ctypes.c_char_p, ctypes.POINTER(DWORD)]
lib.SCardListReaders.restype = LONG
lib.SCardConnect.argtypes = [SCARDCONTEXT, ctypes.c_char_p, DWORD, DWORD, ctypes.POINTER(SCARDHANDLE), ctypes.POINTER(DWORD)]
lib.SCardConnect.restype = LONG
lib.SCardDisconnect.argtypes = [SCARDHANDLE, DWORD]
lib.SCardDisconnect.restype = LONG
lib.SCardTransmit.argtypes = [SCARDHANDLE, ctypes.POINTER(SCARD_IO_REQUEST), ctypes.POINTER(ctypes.c_ubyte), DWORD, ctypes.c_void_p, ctypes.POINTER(ctypes.c_ubyte), ctypes.POINTER(DWORD)]
lib.SCardTransmit.restype = LONG

ctx = SCARDCONTEXT(0)
last_reader = ""
card_present = False
last_uid = ""
last_ts = 0.0
apdu = (ctypes.c_ubyte * 5)(0xFF, 0xCA, 0x00, 0x00, 0x00)

while True:
    if ctx.value == 0:
        rc = lib.SCardEstablishContext(2, None, None, ctypes.byref(ctx))
        if rc != 0:
            if last_reader != "NO_DAEMON":
                last_reader = "NO_DAEMON"
                print("STATUS:0:Dịch vụ pcscd chưa chạy (chạy: sudo systemctl start pcscd)", flush=True)
            time.sleep(1.5)
            continue
    sz = DWORD(0)
    rc = lib.SCardListReaders(ctx, None, None, ctypes.byref(sz))
    if rc != 0 or sz.value <= 1:
        card_present = False
        if last_reader != "NONE":
            last_reader = "NONE"
            print("STATUS:0:Chưa phát hiện đầu đọc ACR1252U (đang chờ cắm USB...)", flush=True)
        time.sleep(0.8)
        continue
    buf = ctypes.create_string_buffer(sz.value)
    if lib.SCardListReaders(ctx, None, buf, ctypes.byref(sz)) != 0:
        time.sleep(0.6)
        continue
    rds = [r.decode("utf-8", "ignore") for r in buf.raw.split(b"\x00") if r]
    non_sam = [r for r in rds if "sam" not in r.lower()]
    if not non_sam:
        card_present = False
        if last_reader != "SAM_ONLY":
            last_reader = "SAM_ONLY"
            print("STATUS:0:Chỉ thấy khe SAM — chưa thấy giao diện PICC NFC", flush=True)
        time.sleep(0.8)
        continue
    non_sam.sort(key=lambda r: (0 if ("1252" in r.lower() and "picc" in r.lower()) else 1 if "picc" in r.lower() else 2 if "1252" in r.lower() else 3, r.lower()))
    target = non_sam[0]
    if target != last_reader:
        last_reader = target
        print(f"STATUS:1:Đã kết nối NFC: {target}", flush=True)
    hcard = SCARDHANDLE(0)
    proto = DWORD(0)
    rc = lib.SCardConnect(ctx, target.encode("utf-8"), 2, 3, ctypes.byref(hcard), ctypes.byref(proto))
    if rc == 0 and hcard.value:
        pci = SCARD_IO_REQUEST(proto.value or 2, ctypes.sizeof(SCARD_IO_REQUEST))
        recv = (ctypes.c_ubyte * 64)()
        rlen = DWORD(64)
        rtx = lib.SCardTransmit(hcard, ctypes.byref(pci), apdu, 5, None, recv, ctypes.byref(rlen))
        lib.SCardDisconnect(hcard, 0)
        if rtx == 0 and rlen.value > 2 and recv[rlen.value - 2] == 0x90 and recv[rlen.value - 1] == 0x00:
            uid = "".join(f"{recv[i]:02X}" for i in range(rlen.value - 2))
            now = time.monotonic()
            if uid != last_uid or (not card_present and (now - last_ts) >= 1.5):
                last_uid = uid
                last_ts = now
                print(f"UID:{uid}", flush=True)
            card_present = True
        else:
            card_present = False
    else:
        card_present = False
    time.sleep(0.18)
"#;

    let mut child = match Command::new("python3")
        .args(["-u", "-c", PY_PCSC_BRIDGE])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(c) => c,
        Err(_) => {
            let _ = tx.send(HardwareEvent::NfcStatus(
                false,
                "Không tìm thấy python3 cho cầu PC/SC NFC (vẫn dùng QR USB HID / Serial / Bàn phím bình thường)".to_string(),
            ));
            return;
        }
    };

    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            if let Some(uid) = line.strip_prefix("UID:") {
                let clean = uid.trim().to_string();
                if !clean.is_empty() {
                    let _ = tx.send(HardwareEvent::NfcUid(clean));
                }
            } else if let Some(rest) = line.strip_prefix("STATUS:") {
                if let Some((flag, msg)) = rest.split_once(':') {
                    let _ = tx.send(HardwareEvent::NfcStatus(flag == "1", msg.to_string()));
                }
            }
        }
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(windows)]
fn pick_best_reader(readers: &[String]) -> Option<String> {
    let mut non_sam: Vec<&String> = readers
        .iter()
        .filter(|r| !r.to_ascii_lowercase().contains("sam"))
        .collect();
    if non_sam.is_empty() {
        return None;
    }
    non_sam.sort_by_key(|r| {
        let low = r.to_ascii_lowercase();
        let rank = if low.contains("1252") && low.contains("picc") {
            0
        } else if low.contains("picc") {
            1
        } else if low.contains("1252") {
            2
        } else {
            3
        };
        (rank, low)
    });
    Some(non_sam[0].clone())
}

// ============================================================
// KAW Serial QR Scanner Background Thread (Windows COM & Linux /dev/tty*)
// ============================================================

pub fn spawn_serial_worker(port: String, baud: u32, tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    thread::spawn(move || {
        #[cfg(windows)]
        win_serial_loop(port, baud, tx, stop);

        #[cfg(target_os = "linux")]
        linux_serial_loop(port, baud, tx, stop);

        #[cfg(not(any(windows, target_os = "linux")))]
        {
            let _ = tx.send(HardwareEvent::SerialStatus(false, format!("Serial {} chưa hỗ trợ", port)));
            let _ = (baud, stop);
        }
    });
}

fn flush_serial_frames(buf: &mut Vec<u8>, last_qr: &mut String, last_ts: &mut Instant, tx: &Sender<HardwareEvent>) {
    while let Some(pos) = buf.iter().position(|&b| b == b'\n' || b == b'\r') {
        let frame: Vec<u8> = buf.drain(..=pos).collect();
        emit_serial_frame(&frame, last_qr, last_ts, tx);
    }
}

fn emit_serial_frame(raw: &[u8], last_qr: &mut String, last_ts: &mut Instant, tx: &Sender<HardwareEvent>) {
    let text: String = String::from_utf8_lossy(raw)
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_string();
    if text.is_empty() {
        return;
    }
    let now = Instant::now();
    if text == *last_qr && now.duration_since(*last_ts) < Duration::from_millis(2200) {
        return;
    }
    *last_qr = text.clone();
    *last_ts = now;
    let _ = tx.send(HardwareEvent::SerialQr(text));
}

#[cfg(windows)]
fn win_serial_loop(port: String, baud: u32, tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    #[repr(C)]
    struct DCB {
        dcb_length: u32,
        baud_rate: u32,
        flags: u32,
        w_reserved: u16,
        xon_lim: u16,
        xoff_lim: u16,
        byte_size: u8,
        parity: u8,
        stop_bits: u8,
        xon_char: i8,
        xoff_char: i8,
        error_char: i8,
        eof_char: i8,
        evt_char: i8,
        w_reserved1: u16,
    }
    #[repr(C)]
    struct CommTimeouts {
        read_interval_timeout: u32,
        read_total_timeout_multiplier: u32,
        read_total_timeout_constant: u32,
        write_total_timeout_multiplier: u32,
        write_total_timeout_constant: u32,
    }
    extern "system" {
        fn CreateFileW(
            lpFileName: *const u16,
            dwDesiredAccess: u32,
            dwShareMode: u32,
            lpSecurityAttributes: *const u8,
            dwCreationDisposition: u32,
            dwFlagsAndAttributes: u32,
            hTemplateFile: isize,
        ) -> isize;
        fn GetCommState(hFile: isize, lpDCB: *mut DCB) -> i32;
        fn SetCommState(hFile: isize, lpDCB: *const DCB) -> i32;
        fn SetCommTimeouts(hFile: isize, lpCommTimeouts: *const CommTimeouts) -> i32;
        fn ReadFile(hFile: isize, lpBuffer: *mut u8, nNumberOfBytesToRead: u32, lpNumberOfBytesRead: *mut u32, lpOverlapped: *mut u8) -> i32;
        fn CloseHandle(hObject: isize) -> i32;
    }

    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const OPEN_EXISTING: u32 = 3;
    const INVALID_HANDLE_VALUE: isize = -1;

    let device_path = if port.starts_with("\\\\.\\") {
        port.clone()
    } else {
        format!("\\\\.\\{}", port)
    };
    let wide: Vec<u16> = device_path.encode_utf16().chain(std::iter::once(0)).collect();
    let mut last_qr = String::new();
    let mut last_ts = Instant::now() - Duration::from_secs(10);

    while !stop.load(Ordering::Relaxed) {
        let h = unsafe {
            CreateFileW(
                wide.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0,
                std::ptr::null(),
                OPEN_EXISTING,
                0,
                0,
            )
        };
        if h == INVALID_HANDLE_VALUE || h == 0 {
            let _ = tx.send(HardwareEvent::SerialStatus(false, format!("Không mở được {} — thử lại sau 2.5s", port)));
            thread::sleep(Duration::from_millis(2500));
            continue;
        }

        unsafe {
            let mut dcb: DCB = std::mem::zeroed();
            dcb.dcb_length = std::mem::size_of::<DCB>() as u32;
            if GetCommState(h, &mut dcb) != 0 {
                dcb.baud_rate = baud;
                dcb.byte_size = 8;
                dcb.parity = 0;
                dcb.stop_bits = 0;
                let _ = SetCommState(h, &dcb);
            }
            let timeouts = CommTimeouts {
                read_interval_timeout: 30,
                read_total_timeout_multiplier: 0,
                read_total_timeout_constant: 60,
                write_total_timeout_multiplier: 0,
                write_total_timeout_constant: 60,
            };
            let _ = SetCommTimeouts(h, &timeouts);
        }

        let _ = tx.send(HardwareEvent::SerialStatus(true, format!("Đã kết nối QR Serial {} @ {}", port, baud)));
        let mut buf: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 256];
        let mut last_rx = Instant::now();

        while !stop.load(Ordering::Relaxed) {
            let mut nread: u32 = 0;
            let ok = unsafe { ReadFile(h, chunk.as_mut_ptr(), chunk.len() as u32, &mut nread, std::ptr::null_mut()) };
            if ok == 0 {
                break;
            }
            if nread > 0 {
                buf.extend_from_slice(&chunk[..nread as usize]);
                if buf.len() > 4096 {
                    buf.clear();
                    continue;
                }
                last_rx = Instant::now();
                flush_serial_frames(&mut buf, &mut last_qr, &mut last_ts, &tx);
            } else if !buf.is_empty() && last_rx.elapsed() >= Duration::from_millis(140) {
                let frame = std::mem::take(&mut buf);
                emit_serial_frame(&frame, &mut last_qr, &mut last_ts, &tx);
            }
        }

        unsafe {
            let _ = CloseHandle(h);
        }
        if !stop.load(Ordering::Relaxed) {
            let _ = tx.send(HardwareEvent::SerialStatus(false, format!("Mất kết nối {} — đang thử lại...", port)));
            thread::sleep(Duration::from_millis(2000));
        }
    }
}

#[cfg(target_os = "linux")]
fn linux_serial_loop(port: String, baud: u32, tx: Sender<HardwareEvent>, stop: Arc<AtomicBool>) {
    use std::ffi::CString;

    let cpath = match CString::new(port.as_str()) {
        Ok(c) => c,
        Err(_) => return,
    };
    let mut last_qr = String::new();
    let mut last_ts = Instant::now() - Duration::from_secs(10);

    while !stop.load(Ordering::Relaxed) {
        let fd = unsafe { libc::open(cpath.as_ptr(), libc::O_RDWR | libc::O_NOCTTY | libc::O_NONBLOCK) };
        if fd < 0 {
            let _ = tx.send(HardwareEvent::SerialStatus(false, format!("Không mở được {} — thử lại sau 2.5s", port)));
            thread::sleep(Duration::from_millis(2500));
            continue;
        }

        unsafe {
            let mut tty: libc::termios = std::mem::zeroed();
            if libc::tcgetattr(fd, &mut tty) == 0 {
                let speed = match baud {
                    9600 => libc::B9600,
                    19200 => libc::B19200,
                    38400 => libc::B38400,
                    57600 => libc::B57600,
                    _ => libc::B115200,
                };
                libc::cfsetispeed(&mut tty, speed);
                libc::cfsetospeed(&mut tty, speed);
                libc::cfmakeraw(&mut tty);
                tty.c_cflag |= libc::CLOCAL | libc::CREAD;
                libc::tcsetattr(fd, libc::TCSANOW, &tty);
            }
        }

        let _ = tx.send(HardwareEvent::SerialStatus(true, format!("Đã kết nối QR Serial {} @ {}", port, baud)));
        let mut buf: Vec<u8> = Vec::new();
        let mut chunk = [0u8; 256];
        let mut last_rx = Instant::now();

        while !stop.load(Ordering::Relaxed) {
            let n = unsafe { libc::read(fd, chunk.as_mut_ptr() as *mut libc::c_void, chunk.len()) };
            if n > 0 {
                buf.extend_from_slice(&chunk[..n as usize]);
                if buf.len() > 4096 {
                    buf.clear();
                    continue;
                }
                last_rx = Instant::now();
                flush_serial_frames(&mut buf, &mut last_qr, &mut last_ts, &tx);
            } else if n < 0 {
                let err = std::io::Error::last_os_error();
                if err.kind() == std::io::ErrorKind::WouldBlock {
                    if !buf.is_empty() && last_rx.elapsed() >= Duration::from_millis(140) {
                        let frame = std::mem::take(&mut buf);
                        emit_serial_frame(&frame, &mut last_qr, &mut last_ts, &tx);
                    }
                    thread::sleep(Duration::from_millis(35));
                } else {
                    break;
                }
            } else {
                thread::sleep(Duration::from_millis(35));
            }
        }

        unsafe {
            libc::close(fd);
        }
        if !stop.load(Ordering::Relaxed) {
            let _ = tx.send(HardwareEvent::SerialStatus(false, format!("Mất kết nối {} — đang thử lại...", port)));
            thread::sleep(Duration::from_millis(2000));
        }
    }
}
