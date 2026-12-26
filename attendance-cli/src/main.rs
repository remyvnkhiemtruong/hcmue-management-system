//! HCMUE Attendance & Conference CLI Scanner (Windows & Linux)
//! Supports BOTH Attendance Sessions & Conferences for BOTH Students and Staff:
//! - ACR1252U PC/SC NFC (background auto-read)
//! - KAW 2D QR Serial (COM / /dev/ttyUSB*) & USB HID Keyboard-Wedge
//! - Manual unified input (MSSV / Mã CB / QR / NFC UID)

mod api;
mod hardware;

use api::{platform_code, url_encode, ApiClient, UserSession, APP_VERSION, DEFAULT_SERVER};
use hardware::{beep, init_console, spawn_nfc_worker, spawn_serial_worker, HardwareEvent};
use serde_json::json;
use std::env;
use std::io::{self, BufRead, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const RESET: &str = "\x1b[0m";
const BOLD: &str = "\x1b[1m";
const DIM: &str = "\x1b[2m";
const RED: &str = "\x1b[31m";
const GREEN: &str = "\x1b[32m";
const YELLOW: &str = "\x1b[33m";
const BLUE: &str = "\x1b[34m";
const MAGENTA: &str = "\x1b[35m";
const CYAN: &str = "\x1b[36m";
const BG_NAVY: &str = "\x1b[44;97m";
const BG_GREEN: &str = "\x1b[42;97m";

#[derive(Debug, Clone, PartialEq, Eq)]
enum AppMode {
    Attendance,
    Conference,
}

#[derive(Debug, Clone)]
struct CliArgs {
    server: Option<String>,
    user: Option<String>,
    pass: Option<String>,
    mode: Option<AppMode>,
    target_id: Option<String>,
    round_id: Option<String>,
    serial_port: Option<String>,
    baud: u32,
    no_nfc: bool,
    no_beep: bool,
    check_health: bool,
}

impl Default for CliArgs {
    fn default() -> Self {
        Self {
            server: None,
            user: None,
            pass: None,
            mode: None,
            target_id: None,
            round_id: None,
            serial_port: None,
            baud: 115200,
            no_nfc: false,
            no_beep: false,
            check_health: false,
        }
    }
}

fn print_help() {
    println!(
        "{BOLD}{CYAN}HCMUE Điểm danh & Hội nghị CLI v{APP_VERSION}{RESET} ({})\n\
        Công cụ dòng lệnh quét thẻ Sinh viên & Cán bộ cho cả Buổi điểm danh và Hội nghị.\n\n\
        {BOLD}SỬ DỤNG:{RESET}\n\
          hcmue-diemdanh-cli [TÙY CHỌN]\n\n\
        {BOLD}TÙY CHỌN:{RESET}\n\
          --server <URL>            Địa chỉ máy chủ (mặc định: {DEFAULT_SERVER})\n\
          --user <TAI_KHOAN>        Tên đăng nhập / MSSV\n\
          --pass <MAT_KHAU>         Mật khẩu\n\
          --mode <attendance|conference>  Chọn thẳng chế độ Buổi điểm danh hoặc Hội nghị\n\
          --id <ID>                 ID Buổi điểm danh hoặc Hội nghị cần mở ngay\n\
          --round <ROUND_ID>        ID Lượt điểm danh (cho buổi 2 lượt Đầu ca / Cuối ca)\n\
          --serial <PORT>           Cổng Serial KAW QR (VD: COM3 hoặc /dev/ttyUSB0)\n\
          --baud <RATE>             Tốc độ baud Serial (mặc định: 115200)\n\
          --no-nfc                  Tắt tự động đọc đầu đọc thẻ NFC ACR1252U\n\
          --no-beep                 Tắt âm thanh phản hồi khi quét\n\
          -v, --version             Xem phiên bản\n\
          -h, --help                Xem hướng dẫn này\n\n\
        {BOLD}LỆNH NHANH KHI ĐANG QUÉT:{RESET}\n\
          /mode                     Chuyển qua lại Buổi điểm danh <-> Hội nghị\n\
          /switch                   Chọn Buổi điểm danh / Hội nghị khác\n\
          /round                    Đổi lượt Đầu ca (Vào) / Cuối ca (Ra)\n\
          /stats                    Xem thống kê trực tiếp\n\
          /add                      (Hội nghị) Bổ sung & điểm danh ngay đại biểu vừa quét\n\
          /bind <MSSV|MaCB>         Gán thẻ NFC vừa quét chưa có trong hệ thống & điểm danh\n\
          /serial <PORT> [BAUD]     Kết nối hoặc ngắt (/serial off) máy quét QR Serial\n\
          /logout                   Đăng xuất tài khoản\n\
          /quit                     Thoát chương trình",
        platform_code()
    );
}

fn parse_args() -> Option<CliArgs> {
    let mut args = CliArgs::default();
    let raw: Vec<String> = env::args().skip(1).collect();
    let mut i = 0;
    while i < raw.len() {
        match raw[i].as_str() {
            "-h" | "--help" => {
                print_help();
                return None;
            }
            "-v" | "--version" => {
                println!("hcmue-diemdanh-cli v{} ({})", APP_VERSION, platform_code());
                return None;
            }
            "--server" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.server = Some(v.clone());
                }
            }
            "--user" | "-u" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.user = Some(v.clone());
                }
            }
            "--pass" | "-p" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.pass = Some(v.clone());
                }
            }
            "--mode" | "-m" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    match v.to_ascii_lowercase().as_str() {
                        "attendance" | "att" | "buoi" => args.mode = Some(AppMode::Attendance),
                        "conference" | "conf" | "hoinghi" => args.mode = Some(AppMode::Conference),
                        _ => eprintln!("{YELLOW}⚠ Chế độ không hợp lệ: {} (dùng attendance hoặc conference){RESET}", v),
                    }
                }
            }
            "--id" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.target_id = Some(v.clone());
                }
            }
            "--round" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.round_id = Some(v.clone());
                }
            }
            "--serial" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    args.serial_port = Some(v.clone());
                }
            }
            "--baud" => {
                i += 1;
                if let Some(v) = raw.get(i) {
                    if let Ok(b) = v.parse::<u32>() {
                        args.baud = b;
                    }
                }
            }
            "--no-nfc" => args.no_nfc = true,
            "--no-beep" => args.no_beep = true,
            "--check" => args.check_health = true,
            other => {
                eprintln!("{YELLOW}⚠ Bỏ qua tham số không nhận diện: {}{RESET}", other);
            }
        }
        i += 1;
    }
    Some(args)
}

fn prompt_line(label: &str) -> String {
    print!("{}", label);
    let _ = io::stdout().flush();
    let mut s = String::new();
    if io::stdin().read_line(&mut s).is_err() {
        return String::new();
    }
    s.trim().to_string()
}

fn is_staff_type(pt: Option<&str>) -> bool {
    matches!(
        pt.unwrap_or("").to_ascii_uppercase().as_str(),
        "CAN_BO" | "GIANG_VIEN_CBNV"
    )
}

fn print_banner(user: &UserSession, server: &str) {
    println!("\n{BG_NAVY}  HCMUE — ĐIỂM DANH & HỘI NGHỊ CLI v{APP_VERSION} ({})  {RESET}", platform_code());
    println!(
        "{DIM}Máy chủ:{RESET} {CYAN}{}{RESET}  |  {DIM}Tài khoản:{RESET} {BOLD}{}{RESET} ({})",
        server, user.full_name, user.username
    );
    println!("{DIM}Hỗ trợ thống nhất thẻ Sinh viên & Cán bộ (NFC ACR1252U • QR KAW USB/Serial • Nhập mã){RESET}");
}

fn ensure_login(client: &mut ApiClient, args: &CliArgs) -> Option<UserSession> {
    if args.user.is_none() && args.pass.is_none() {
        if let Some(sess) = client.restore_session() {
            if sess.can_manage_attendance {
                return Some(sess);
            }
            client.logout();
        }
    }

    if let (Some(u), Some(p)) = (&args.user, &args.pass) {
        match client.login(u, p) {
            Ok(sess) => return Some(sess),
            Err(e) => {
                eprintln!("{RED}✗ Đăng nhập thất bại: {}{RESET}", e);
                return None;
            }
        }
    }

    println!("\n{BOLD}{CYAN}=== ĐĂNG NHẬP HỆ THỐNG HCMUE ==={RESET}");
    println!("{DIM}Sinh viên đăng nhập lần đầu: Tên đăng nhập = MSSV, Mật khẩu = MSSV{RESET}");
    loop {
        let default_hint = if !client.saved_username.is_empty() {
            format!(" [{}]", client.saved_username)
        } else {
            String::new()
        };
        let mut u = prompt_line(&format!("Tên đăng nhập / MSSV{}: ", default_hint));
        if u.is_empty() && !client.saved_username.is_empty() {
            u = client.saved_username.clone();
        }
        if u.is_empty() || u.eq_ignore_ascii_case("/quit") {
            return None;
        }
        print!("Mật khẩu: ");
        let _ = io::stdout().flush();
        let p = rpassword::read_password().unwrap_or_default();
        match client.login(&u, &p) {
            Ok(sess) => {
                println!("{GREEN}✓ Đăng nhập thành công! Xin chào {BOLD}{}{RESET}", sess.full_name);
                if sess.must_change_password {
                    println!("{YELLOW}⚠ Tài khoản đang dùng mật khẩu mặc định — khuyến nghị đổi mật khẩu trên Web.{RESET}");
                }
                return Some(sess);
            }
            Err(e) => {
                println!("{RED}✗ {}{RESET}\n", e);
            }
        }
    }
}

#[derive(Debug, Clone)]
struct ActiveTarget {
    mode: AppMode,
    id: String,
    name: String,
    code: String,
    status: String,
    round_id: Option<String>,
    round_name: String,
    rounds: Vec<(String, String, String)>, // (id, name, status)
}

fn choose_mode() -> Option<AppMode> {
    println!("\n{BOLD}Chọn chế độ quét:{RESET}");
    println!("  {CYAN}[1]{RESET} Buổi điểm danh (1 lượt / 2 lượt Đầu ca - Cuối ca)");
    println!("  {CYAN}[2]{RESET} Hội nghị (Cán bộ & Sinh viên • Hiện vị trí ghế ngồi)");
    println!("  {DIM}[0] Thoát{RESET}");
    loop {
        let c = prompt_line("Chọn (1/2/0) [1]: ");
        match c.as_str() {
            "" | "1" => return Some(AppMode::Attendance),
            "2" => return Some(AppMode::Conference),
            "0" | "q" | "/quit" => return None,
            _ => println!("{YELLOW}Vui lòng nhập 1 hoặc 2.{RESET}"),
        }
    }
}

fn pick_attendance_session(client: &ApiClient, preferred_id: Option<&str>, preferred_round: Option<&str>) -> Option<ActiveTarget> {
    let res = client.get("/attendance/sessions");
    if !res.ok {
        println!("{RED}✗ Không tải được danh sách buổi điểm danh: {}{RESET}", res.message);
        return None;
    }
    let items = res.body.get("data").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    if items.is_empty() {
        println!("{YELLOW}⚠ Hiện chưa có buổi điểm danh nào.{RESET}");
        return None;
    }

    let picked = if let Some(pid) = preferred_id {
        items.iter().find(|s| s.get("id").and_then(|v| v.as_str()) == Some(pid)).cloned()
    } else {
        println!("\n{BOLD}{CYAN}=== DANH SÁCH BUỔI ĐIỂM DANH ==={RESET}");
        let limit = items.len().min(25);
        for (idx, s) in items.iter().take(limit).enumerate() {
            let name = s.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let st = s.get("status").and_then(|v| v.as_str()).unwrap_or("");
            let cnt = s.get("_count").and_then(|c| c.get("attendanceRecords")).and_then(|v| v.as_u64()).unwrap_or(0);
            let st_col = if st == "OPEN" { GREEN } else { DIM };
            println!("  {CYAN}[{:>2}]{RESET} {} {st_col}[{}]{RESET} {DIM}({} lượt){RESET}", idx + 1, name, st, cnt);
        }
        let inp = prompt_line("Chọn số thứ tự [1]: ");
        if inp == "0" || inp.eq_ignore_ascii_case("/quit") {
            return None;
        }
        let idx = inp.parse::<usize>().unwrap_or(1).saturating_sub(1);
        items.get(idx).or_else(|| items.first()).cloned()
    }?;

    let id = picked.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let name = picked.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let status = picked.get("status").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let rounds: Vec<(String, String, String)> = picked
        .get("rounds")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .map(|r| {
                    (
                        r.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                        r.get("roundName").and_then(|v| v.as_str()).unwrap_or("Lượt").to_string(),
                        r.get("status").and_then(|v| v.as_str()).unwrap_or("OPEN").to_string(),
                    )
                })
                .collect()
        })
        .unwrap_or_default();

    let (round_id, round_name) = if rounds.len() > 1 {
        if let Some(pr) = preferred_round {
            if let Some(found) = rounds.iter().find(|r| r.0 == pr) {
                (Some(found.0.clone()), found.1.clone())
            } else {
                (Some(rounds[0].0.clone()), rounds[0].1.clone())
            }
        } else {
            println!("\n{BOLD}Chọn lượt điểm danh:{RESET}");
            for (idx, r) in rounds.iter().enumerate() {
                let col = if r.2 == "OPEN" { GREEN } else { RED };
                println!("  {CYAN}[{}]{RESET} {} {col}[{}]{RESET}", idx + 1, r.1, r.2);
            }
            let c = prompt_line("Chọn lượt [1]: ");
            let ridx = c.parse::<usize>().unwrap_or(1).saturating_sub(1);
            let chosen = rounds.get(ridx).unwrap_or(&rounds[0]);
            (Some(chosen.0.clone()), chosen.1.clone())
        }
    } else if let Some(first) = rounds.first() {
        (Some(first.0.clone()), first.1.clone())
    } else {
        (None, String::new())
    };

    Some(ActiveTarget {
        mode: AppMode::Attendance,
        id,
        name,
        code: String::new(),
        status,
        round_id,
        round_name,
        rounds,
    })
}

fn pick_conference(client: &ApiClient, preferred_id: Option<&str>) -> Option<ActiveTarget> {
    let res = client.get("/conferences");
    if !res.ok {
        println!("{RED}✗ Không tải được danh sách Hội nghị: {}{RESET}", res.message);
        return None;
    }
    let items = res.body.get("data").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    if items.is_empty() {
        println!("{YELLOW}⚠ Hiện chưa có Hội nghị nào.{RESET}");
        return None;
    }

    let picked = if let Some(pid) = preferred_id {
        items.iter().find(|c| c.get("id").and_then(|v| v.as_str()) == Some(pid)).cloned()
    } else {
        println!("\n{BOLD}{CYAN}=== DANH SÁCH HỘI NGHỊ ==={RESET}");
        let limit = items.len().min(25);
        for (idx, c) in items.iter().take(limit).enumerate() {
            let code = c.get("code").and_then(|v| v.as_str()).unwrap_or("");
            let name = c.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let st = c.get("status").and_then(|v| v.as_str()).unwrap_or("");
            let tot = c.get("totalParticipants").and_then(|v| v.as_u64()).unwrap_or(0);
            let chk = c.get("checkedInCount").and_then(|v| v.as_u64()).unwrap_or(0);
            let st_col = if st == "OPEN" { GREEN } else { DIM };
            println!(
                "  {CYAN}[{:>2}]{RESET} [{BOLD}{}{RESET}] {} {st_col}[{}]{RESET} {DIM}({}/{}){RESET}",
                idx + 1,
                code,
                name,
                st,
                chk,
                tot
            );
        }
        let inp = prompt_line("Chọn số thứ tự [1]: ");
        if inp == "0" || inp.eq_ignore_ascii_case("/quit") {
            return None;
        }
        let idx = inp.parse::<usize>().unwrap_or(1).saturating_sub(1);
        items.get(idx).or_else(|| items.first()).cloned()
    }?;

    Some(ActiveTarget {
        mode: AppMode::Conference,
        id: picked.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        name: picked.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        code: picked.get("code").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        status: picked.get("status").and_then(|v| v.as_str()).unwrap_or("").to_string(),
        round_id: None,
        round_name: String::new(),
        rounds: Vec::new(),
    })
}

fn print_target_header(t: &ActiveTarget) {
    println!("\n{BLUE}══════════════════════════════════════════════════════════════════════{RESET}");
    match t.mode {
        AppMode::Attendance => {
            println!("{BOLD}CHẾ ĐỘ:{RESET} {CYAN}BUỔI ĐIỂM DANH{RESET} ({})", t.status);
            println!("{BOLD}BUỔI  :{RESET} {}", t.name);
            if !t.round_name.is_empty() {
                println!("{BOLD}LƯỢT  :{RESET} {YELLOW}{}{RESET}", t.round_name);
            }
        }
        AppMode::Conference => {
            println!("{BOLD}CHẾ ĐỘ:{RESET} {MAGENTA}HỘI NGHỊ (SV & CÁN BỘ){RESET} ({})", t.status);
            println!("{BOLD}TÊN HN:{RESET} [{}] {}", t.code, t.name);
        }
    }
    println!("{DIM}Quét thẻ NFC, quét mã QR (USB HID / Serial) hoặc gõ MSSV / Mã CB + Enter. Gõ /help để xem lệnh.{RESET}");
    println!("{BLUE}══════════════════════════════════════════════════════════════════════{RESET}");
}

#[derive(Default)]
struct ScanMemory {
    last_unknown_nfc: Option<String>,
    last_walkin_person_id: Option<String>,
    last_walkin_label: Option<String>,
    last_key: String,
    last_ts: Option<Instant>,
    scan_count: u64,
}

fn process_scan(
    client: &ApiClient,
    target: &ActiveTarget,
    source_kind: &str, // "nfc" | "auto"
    raw_value: &str,
    sound_enabled: bool,
    mem: &mut ScanMemory,
) {
    let val = raw_value.trim();
    if val.is_empty() {
        return;
    }
    let dedup_key = format!("{}:{}:{}", target.id, source_kind, val.to_ascii_uppercase());
    if let Some(prev_ts) = mem.last_ts {
        if mem.last_key == dedup_key && prev_ts.elapsed() < Duration::from_millis(2000) {
            return;
        }
    }
    mem.last_key = dedup_key;
    mem.last_ts = Some(Instant::now());
    mem.scan_count += 1;

    match target.mode {
        AppMode::Attendance => {
            let endpoint = if source_kind == "nfc" { "/scan/nfc" } else { "/scan/auto" };
            let mut body = json!({
                "sessionId": target.id,
                "platform": platform_code(),
            });
            if let Some(rid) = &target.round_id {
                body["roundId"] = json!(rid);
            }
            if source_kind == "nfc" {
                body["uid"] = json!(val);
            } else {
                body["input"] = json!(val);
            }
            let res = client.post(endpoint, body);
            let stu = res.body.get("student");
            let att = res.body.get("attendance");
            let full_name = stu.and_then(|s| s.get("fullName")).and_then(|v| v.as_str()).unwrap_or("");
            let code = stu.and_then(|s| s.get("studentNo")).and_then(|v| v.as_str()).unwrap_or("");
            let dept = stu.and_then(|s| s.get("department")).and_then(|v| v.as_str()).unwrap_or("");
            let staff = is_staff_type(stu.and_then(|s| s.get("personType")).and_then(|v| v.as_str()));
            let role_tag = if full_name.is_empty() {
                ""
            } else if staff {
                " [Cán bộ]"
            } else {
                " [Sinh viên]"
            };
            let att_st = att.and_then(|a| a.get("status")).and_then(|v| v.as_str()).unwrap_or("");
            let top_st = res.body.get("status").and_then(|v| v.as_str()).unwrap_or("");
            let msg = att
                .and_then(|a| a.get("message"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(&res.message);

            if att_st == "DUPLICATE" || top_st == "DUPLICATE" {
                beep("warning", sound_enabled);
                println!(
                    "\r{YELLOW}{BOLD}⚠ [#{n}] {full_name}{role_tag}{RESET} ({code} • {dept}) — {YELLOW}{msg}{RESET}",
                    n = mem.scan_count
                );
            } else if res.ok && matches!(att_st, "RECORDED" | "MANUAL" | "") {
                beep("success", sound_enabled);
                let rfid_note = if res.body.get("rfidUpdated").and_then(|v| v.as_bool()).unwrap_or(false) {
                    " [Đã cập nhật RFID]"
                } else {
                    ""
                };
                println!(
                    "\r{GREEN}{BOLD}✓ [#{n}] {full_name}{role_tag}{RESET} ({code} • {dept}) — {GREEN}{msg}{rfid_note}{RESET}",
                    n = mem.scan_count
                );
                mem.last_unknown_nfc = None;
            } else {
                beep("error", sound_enabled);
                println!(
                    "\r{RED}{BOLD}✗ [#{n}] {msg}{RESET} {DIM}({val}){RESET}",
                    n = mem.scan_count
                );
                if source_kind == "nfc" && top_st == "NOT_FOUND" {
                    mem.last_unknown_nfc = Some(val.to_string());
                    println!("  {CYAN}↳ Thẻ NFC chưa gắn hồ sơ. Gõ {BOLD}/bind <MSSV|MaCB>{RESET}{CYAN} để gán thẻ & điểm danh ngay.{RESET}");
                }
            }
        }
        AppMode::Conference => {
            let enc = url_encode(&target.id);
            let (endpoint, body) = if source_kind == "nfc" {
                (
                    format!("/conferences/{}/scan/nfc", enc),
                    json!({ "uid": val, "platform": platform_code() }),
                )
            } else {
                (
                    format!("/conferences/{}/scan/auto", enc),
                    json!({ "input": val, "platform": platform_code() }),
                )
            };
            let res = client.post(&endpoint, body);
            let top_st = res.body.get("status").and_then(|v| v.as_str()).unwrap_or("");
            let p = res.body.get("participant");
            let full_name = p.and_then(|x| x.get("fullName")).and_then(|v| v.as_str()).unwrap_or("");
            let code = p.and_then(|x| x.get("personCode")).and_then(|v| v.as_str()).unwrap_or("");
            let dept = p.and_then(|x| x.get("department")).and_then(|v| v.as_str()).unwrap_or("");
            let seat = p.and_then(|x| x.get("seatCode")).and_then(|v| v.as_str()).unwrap_or("");
            let person_id = p.and_then(|x| x.get("personId")).and_then(|v| v.as_str()).unwrap_or("");
            let pt = p
                .and_then(|x| x.get("personType"))
                .and_then(|v| v.as_str())
                .or_else(|| res.body.get("personType").and_then(|v| v.as_str()));
            let role_tag = if full_name.is_empty() {
                ""
            } else if is_staff_type(pt) {
                " [Cán bộ]"
            } else {
                " [Sinh viên]"
            };
            let seat_banner = if !seat.is_empty() {
                format!("  {BG_GREEN} GHẾ: {} {RESET}", seat)
            } else {
                String::new()
            };

            if res.ok && top_st == "RECORDED" {
                beep("success", sound_enabled);
                println!(
                    "\r{GREEN}{BOLD}✓ [#{n}] {full_name}{role_tag}{RESET} ({code} • {dept}){seat_banner}",
                    n = mem.scan_count
                );
                mem.last_unknown_nfc = None;
                mem.last_walkin_person_id = None;
            } else if top_st == "DUPLICATE" {
                beep("warning", sound_enabled);
                println!(
                    "\r{YELLOW}{BOLD}⚠ [#{n}] {full_name}{role_tag}{RESET} ({code} • {dept}) — Đã điểm danh trước đó{seat_banner}",
                    n = mem.scan_count
                );
            } else if top_st == "PERSON_NOT_REGISTERED_FOR_CONFERENCE" {
                beep("warning", sound_enabled);
                println!(
                    "\r{YELLOW}{BOLD}⚠ [#{n}] {full_name}{role_tag}{RESET} ({code} • {dept}) — Chưa có trong danh sách Hội nghị",
                    n = mem.scan_count
                );
                if !person_id.is_empty() {
                    mem.last_walkin_person_id = Some(person_id.to_string());
                    mem.last_walkin_label = Some(format!("{}{} ({})", full_name, role_tag, code));
                    println!("  {CYAN}↳ Gõ {BOLD}/add{RESET}{CYAN} để bổ sung vào Hội nghị & điểm danh ngay!{RESET}");
                }
            } else {
                beep("error", sound_enabled);
                println!(
                    "\r{RED}{BOLD}✗ [#{n}] {}{RESET} {DIM}({val}){RESET}",
                    res.message,
                    n = mem.scan_count
                );
                if source_kind == "nfc" && top_st == "NOT_FOUND" {
                    mem.last_unknown_nfc = Some(val.to_string());
                    println!("  {CYAN}↳ Thẻ NFC chưa gắn hồ sơ. Gõ {BOLD}/bind <MSSV|MaCB>{RESET}{CYAN} để gán thẻ & điểm danh ngay.{RESET}");
                }
            }
        }
    }
    print!("{BOLD}{CYAN}Quét>{RESET} ");
    let _ = io::stdout().flush();
}

fn print_stats(client: &ApiClient, target: &ActiveTarget) {
    match target.mode {
        AppMode::Attendance => {
            let r = client.get(&format!("/attendance/sessions/{}/summary", url_encode(&target.id)));
            if let Some(st) = r.body.get("stats") {
                println!(
                    "\n{CYAN}📊 Thống kê buổi:{RESET} Tổng={BOLD}{}{RESET} | Vào={GREEN}{}{RESET} | Ra={BLUE}{}{RESET} | Đủ={GREEN}{}{RESET} | Thiếu ra={YELLOW}{}{RESET}",
                    st.get("totalStudents").and_then(|v| v.as_u64()).unwrap_or(0),
                    st.get("checkedInCount").and_then(|v| v.as_u64()).unwrap_or(0),
                    st.get("checkedOutCount").and_then(|v| v.as_u64()).unwrap_or(0),
                    st.get("completedCount").and_then(|v| v.as_u64()).unwrap_or(0),
                    st.get("missingCheckOutCount").and_then(|v| v.as_u64()).unwrap_or(0),
                );
            } else {
                println!("{RED}Không tải được thống kê: {}{RESET}", r.message);
            }
        }
        AppMode::Conference => {
            let r = client.get(&format!("/conferences/{}", url_encode(&target.id)));
            if let Some(d) = r.body.get("data") {
                println!(
                    "\n{MAGENTA}📊 Thống kê Hội nghị:{RESET} Đã ĐD={GREEN}{BOLD}{}{RESET}/{} | Cán bộ={}/{}, Sinh viên={}/{} | Đã gán ghế={}",
                    d.get("checkedInCount").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("totalParticipants").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("staffCheckedIn").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("staffTotal").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("studentCheckedIn").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("studentTotal").and_then(|v| v.as_u64()).unwrap_or(0),
                    d.get("assignedSeatsCount").and_then(|v| v.as_u64()).unwrap_or(0),
                );
            } else {
                println!("{RED}Không tải được thống kê Hội nghị: {}{RESET}", r.message);
            }
        }
    }
}

fn main() {
    init_console();
    let Some(args) = parse_args() else {
        return;
    };

    let mut client = ApiClient::new(args.server.clone());
    if args.check_health {
        let r = client.get("/health");
        if r.ok {
            println!("{GREEN}✓ Kết nối HTTPS OK tới {} — {}{RESET}", client.server_url, r.body);
            return;
        } else {
            eprintln!("{RED}✗ Không thể kết nối tới {}: {}{RESET}", client.server_url, r.message);
            std::process::exit(1);
        }
    }
    let Some(user) = ensure_login(&mut client, &args) else {
        return;
    };
    print_banner(&user, &client.server_url);

    let initial_mode = match &args.mode {
        Some(m) => m.clone(),
        None => match choose_mode() {
            Some(m) => m,
            None => return,
        },
    };

    let mut target = match initial_mode {
        AppMode::Attendance => pick_attendance_session(&client, args.target_id.as_deref(), args.round_id.as_deref()),
        AppMode::Conference => pick_conference(&client, args.target_id.as_deref()),
    };
    let Some(mut active_target) = target.take() else {
        return;
    };

    print_target_header(&active_target);
    let sound_enabled = !args.no_beep;

    // Shared state between stdin command loop and background hardware event loop
    let active_shared = Arc::new(Mutex::new(active_target.clone()));
    let mem_shared = Arc::new(Mutex::new(ScanMemory::default()));
    let stop_all = Arc::new(AtomicBool::new(false));
    let mut serial_stop: Option<Arc<AtomicBool>> = None;

    let (hw_tx, hw_rx): (Sender<HardwareEvent>, Receiver<HardwareEvent>) = mpsc::channel();
    if !args.no_nfc {
        spawn_nfc_worker(hw_tx.clone(), stop_all.clone());
    } else {
        println!("{DIM}[NFC] Đã tắt theo tham số --no-nfc{RESET}");
    }

    if let Some(port) = &args.serial_port {
        let s_stop = Arc::new(AtomicBool::new(false));
        spawn_serial_worker(port.clone(), args.baud, hw_tx.clone(), s_stop.clone());
        serial_stop = Some(s_stop);
    }

    // Background hardware consumer thread (immediately processes ACR1252U NFC & Serial QR without waiting for Enter!)
    {
        let client_bg = client.clone();
        let active_bg = active_shared.clone();
        let mem_bg = mem_shared.clone();
        let stop_bg = stop_all.clone();
        thread::spawn(move || {
            while !stop_bg.load(Ordering::Relaxed) {
                match hw_rx.recv_timeout(Duration::from_millis(250)) {
                    Ok(HardwareEvent::NfcStatus(ok, msg)) => {
                        let col = if ok { GREEN } else { YELLOW };
                        println!("\r{col}[NFC] {msg}{RESET}");
                        print!("{BOLD}{CYAN}Quét>{RESET} ");
                        let _ = io::stdout().flush();
                    }
                    Ok(HardwareEvent::SerialStatus(ok, msg)) => {
                        let col = if ok { GREEN } else { YELLOW };
                        println!("\r{col}[QR Serial] {msg}{RESET}");
                        print!("{BOLD}{CYAN}Quét>{RESET} ");
                        let _ = io::stdout().flush();
                    }
                    Ok(HardwareEvent::NfcUid(uid)) => {
                        let cur = active_bg.lock().unwrap().clone();
                        let mut m = mem_bg.lock().unwrap();
                        process_scan(&client_bg, &cur, "nfc", &uid, sound_enabled, &mut m);
                    }
                    Ok(HardwareEvent::SerialQr(qr)) => {
                        let cur = active_bg.lock().unwrap().clone();
                        let mut m = mem_bg.lock().unwrap();
                        process_scan(&client_bg, &cur, "auto", &qr, sound_enabled, &mut m);
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        });
    }

    // Foreground stdin loop (handles Keyboard input + USB HID QR scanner + interactive slash commands)
    let stdin = io::stdin();
    let mut reader = stdin.lock();
    loop {
        print!("{BOLD}{CYAN}Quét>{RESET} ");
        let _ = io::stdout().flush();
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) => break, // EOF
            Ok(_) => {}
            Err(_) => break,
        }
        let cmd = line.trim();
        if cmd.is_empty() {
            continue;
        }

        if cmd.eq_ignore_ascii_case("/quit") || cmd.eq_ignore_ascii_case("/exit") {
            println!("{DIM}Đang thoát...{RESET}");
            break;
        }
        if cmd.eq_ignore_ascii_case("/help") {
            print_help();
            continue;
        }
        if cmd.eq_ignore_ascii_case("/stats") {
            print_stats(&client, &active_target);
            continue;
        }
        if cmd.eq_ignore_ascii_case("/logout") {
            client.logout();
            println!("{YELLOW}Đã đăng xuất và xóa phiên lưu cục bộ.{RESET}");
            break;
        }
        if cmd.eq_ignore_ascii_case("/mode") {
            let next_mode = if active_target.mode == AppMode::Attendance {
                AppMode::Conference
            } else {
                AppMode::Attendance
            };
            drop(reader);
            let picked = match next_mode {
                AppMode::Attendance => pick_attendance_session(&client, None, None),
                AppMode::Conference => pick_conference(&client, None),
            };
            if let Some(t) = picked {
                active_target = t;
                *active_shared.lock().unwrap() = active_target.clone();
                print_target_header(&active_target);
            }
            reader = stdin.lock();
            continue;
        }
        if cmd.eq_ignore_ascii_case("/switch") {
            drop(reader);
            let picked = match active_target.mode {
                AppMode::Attendance => pick_attendance_session(&client, None, None),
                AppMode::Conference => pick_conference(&client, None),
            };
            if let Some(t) = picked {
                active_target = t;
                *active_shared.lock().unwrap() = active_target.clone();
                print_target_header(&active_target);
            }
            reader = stdin.lock();
            continue;
        }
        if cmd.eq_ignore_ascii_case("/round") {
            if active_target.mode != AppMode::Attendance || active_target.rounds.len() <= 1 {
                println!("{YELLOW}Buổi hiện tại không có nhiều lượt để chuyển.{RESET}");
                continue;
            }
            drop(reader);
            println!("\n{BOLD}Chọn lượt điểm danh:{RESET}");
            for (idx, r) in active_target.rounds.iter().enumerate() {
                println!("  {CYAN}[{}]{RESET} {} [{}]", idx + 1, r.1, r.2);
            }
            let c = prompt_line("Chọn lượt: ");
            if let Ok(n) = c.parse::<usize>() {
                if let Some(r) = active_target.rounds.get(n.saturating_sub(1)) {
                    active_target.round_id = Some(r.0.clone());
                    active_target.round_name = r.1.clone();
                    *active_shared.lock().unwrap() = active_target.clone();
                    println!("{GREEN}✓ Đã chuyển sang lượt: {BOLD}{}{RESET}", r.1);
                }
            }
            reader = stdin.lock();
            continue;
        }
        if cmd.eq_ignore_ascii_case("/add") {
            if active_target.mode != AppMode::Conference {
                println!("{YELLOW}Lệnh /add chỉ áp dụng trong chế độ Hội nghị.{RESET}");
                continue;
            }
            let (pid, lbl) = {
                let m = mem_shared.lock().unwrap();
                (m.last_walkin_person_id.clone(), m.last_walkin_label.clone())
            };
            let Some(person_id) = pid else {
                println!("{YELLOW}Chưa có đại biểu phát sinh nào vừa quét để bổ sung.{RESET}");
                continue;
            };
            let r = client.post(
                &format!("/conferences/{}/participants", url_encode(&active_target.id)),
                json!({ "studentIds": [person_id], "autoCheckIn": true }),
            );
            if r.ok {
                beep("success", sound_enabled);
                println!("{GREEN}{BOLD}✓ Đã bổ sung vào Hội nghị & điểm danh thành công: {}{RESET}", lbl.unwrap_or_default());
                mem_shared.lock().unwrap().last_walkin_person_id = None;
            } else {
                beep("error", sound_enabled);
                println!("{RED}✗ Không thể bổ sung: {}{RESET}", r.message);
            }
            continue;
        }
        if let Some(rest) = cmd.strip_prefix("/bind ").or_else(|| cmd.strip_prefix("/BIND ")) {
            let code = rest.trim();
            let uid = mem_shared.lock().unwrap().last_unknown_nfc.clone();
            let Some(uid) = uid else {
                println!("{YELLOW}Chưa có thẻ NFC lạ nào vừa quét để gán.{RESET}");
                continue;
            };
            if code.is_empty() {
                println!("{YELLOW}Cú pháp: /bind <MSSV hoặc Mã CB>{RESET}");
                continue;
            }
            let r = client.patch(
                &format!("/students/{}/rfid", url_encode(code)),
                json!({ "rfid": uid, "reason": "Gán thẻ NFC từ HCMUE CLI" }),
            );
            if r.ok {
                println!("{GREEN}✓ Đã gán thẻ {} cho {} — đang tự động điểm danh...{RESET}", uid, code);
                let mut m = mem_shared.lock().unwrap();
                m.last_key.clear();
                m.last_unknown_nfc = None;
                process_scan(&client, &active_target, "nfc", &uid, sound_enabled, &mut m);
            } else {
                println!("{RED}✗ Không thể gán thẻ: {}{RESET}", r.message);
            }
            continue;
        }
        if let Some(rest) = cmd.strip_prefix("/serial ").or_else(|| cmd.strip_prefix("/SERIAL ")) {
            let parts: Vec<&str> = rest.split_whitespace().collect();
            if let Some(old_stop) = serial_stop.take() {
                old_stop.store(true, Ordering::Relaxed);
            }
            if parts.is_empty() || parts[0].eq_ignore_ascii_case("off") {
                println!("{YELLOW}[QR Serial] Đã ngắt cổng Serial.{RESET}");
            } else {
                let port = parts[0].to_string();
                let baud = parts.get(1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(115200);
                let s_stop = Arc::new(AtomicBool::new(false));
                spawn_serial_worker(port, baud, hw_tx.clone(), s_stop.clone());
                serial_stop = Some(s_stop);
            }
            continue;
        }

        // Standard scan input (USB HID QR / Manual MSSV / Mã CB / Hex UID)
        let mut m = mem_shared.lock().unwrap();
        process_scan(&client, &active_target, "auto", cmd, sound_enabled, &mut m);
    }

    stop_all.store(true, Ordering::Relaxed);
    if let Some(s) = serial_stop {
        s.store(true, Ordering::Relaxed);
    }
}
