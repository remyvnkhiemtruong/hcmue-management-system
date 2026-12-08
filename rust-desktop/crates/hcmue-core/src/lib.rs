use chrono::Local;
use egui::{Color32, Frame, Margin, RichText, Rounding, Stroke, Ui};
use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::{Duration, Instant};

pub const APP_VERSION: &str = "1.3.10";
pub const DEFAULT_SERVER: &str = "https://tinhnguyen.tmkhiem.id.vn";
pub const COPYRIGHT_TEXT: &str = "© Copyright 2026 by Truong Minh Khiem";

pub const HCMUE_NAVY: Color32 = Color32::from_rgb(30, 58, 95);
pub const HCMUE_TEAL: Color32 = Color32::from_rgb(15, 118, 110);
pub const HCMUE_EMERALD: Color32 = Color32::from_rgb(5, 150, 105);
pub const HCMUE_AMBER: Color32 = Color32::from_rgb(217, 119, 6);
pub const HCMUE_RED: Color32 = Color32::from_rgb(220, 38, 38);
pub const SLATE_BG: Color32 = Color32::from_rgb(248, 250, 252);
pub const SLATE_BORDER: Color32 = Color32::from_rgb(226, 232, 240);
pub const SLATE_TEXT: Color32 = Color32::from_rgb(15, 23, 42);
pub const SLATE_MUTED: Color32 = Color32::from_rgb(100, 116, 139);

pub const LOGO_PNG_BYTES: &[u8] = include_bytes!("../../../../attendance-desktop/assets/logo_hcmue.png");

pub fn load_app_icon() -> egui::IconData {
    eframe::icon_data::from_png_bytes(LOGO_PNG_BYTES).unwrap_or_default()
}

pub fn now_hms() -> String {
    Local::now().format("%H:%M:%S").to_string()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundItem {
    pub id: String,
    pub round_number: i32,
    pub round_name: String,
    #[serde(default)]
    pub round_type: String,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionItem {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub session_type: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub rounds: Vec<RoundItem>,
}

#[derive(Debug, Clone, Default)]
pub struct SummaryRow {
    pub student_no: String,
    pub full_name: String,
    pub department: String,
    pub check_in_time: String,
    pub check_out_time: String,
    pub status: String,
}

#[derive(Debug, Clone, Default)]
pub struct SummaryData {
    pub check_in_count: usize,
    pub check_out_count: usize,
    pub completed_count: usize,
    pub missing_out_count: usize,
    pub rows: Vec<SummaryRow>,
}

#[derive(Debug, Clone)]
pub struct ScanOutcome {
    pub time: String,
    pub mode: String,
    pub ok: bool,
    pub status: String,
    pub message: String,
    pub student_no: String,
    pub full_name: String,
    pub department: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HealthRecord {
    pub id: String,
    #[serde(default)]
    pub stt: Option<i64>,
    #[serde(default)]
    pub student_no: String,
    #[serde(default)]
    pub full_name: String,
    #[serde(default)]
    pub class_name: Option<String>,
    #[serde(default)]
    pub department: Option<String>,
    #[serde(default)]
    pub is_examined: bool,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub weight: Option<f64>,
    #[serde(default)]
    pub pulse: Option<i64>,
    #[serde(default)]
    pub blood_pressure: Option<String>,
    #[serde(default)]
    pub vision_without_glasses: Option<String>,
    #[serde(default)]
    pub vision_with_glasses: Option<String>,
    #[serde(default)]
    pub internal_medicine: Option<String>,
    #[serde(default)]
    pub surgery: Option<String>,
    #[serde(default)]
    pub ent: Option<String>,
    #[serde(default)]
    pub dental: Option<String>,
    #[serde(default)]
    pub dermatology: Option<String>,
    #[serde(default)]
    pub health_grade: Option<String>,
    #[serde(default)]
    pub conclusion: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Clone)]
pub struct HcmueClient {
    http: Client,
    pub server_url: String,
    pub device_token: Option<String>,
    pub account_label: String,
}

impl HcmueClient {
    pub fn new(server_url: &str) -> Self {
        let http = Client::builder()
            .cookie_store(true)
            .timeout(Duration::from_secs(15))
            .user_agent(format!("HCMUE-Rust-Desktop/{APP_VERSION}"))
            .build()
            .expect("Failed to create HTTP client");
        Self {
            http,
            server_url: server_url.trim_end_matches('/').to_string(),
            device_token: None,
            account_label: String::new(),
        }
    }

    pub fn login(&mut self, username: &str, password: &str) -> Result<String, String> {
        let url = format!("{}/api/auth/login", self.server_url);
        let resp = self
            .http
            .post(&url)
            .json(&json!({ "username": username, "password": password }))
            .send()
            .map_err(|_| "Không thể kết nối máy chủ. Vui lòng kiểm tra mạng.".to_string())?;
        let status = resp.status();
        let body: Value = resp.json().unwrap_or_else(|_| json!({}));
        if !status.is_success() || !body.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Err(body
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("Đăng nhập thất bại")
                .to_string());
        }
        let name = body
            .pointer("/admin/fullName")
            .or_else(|| body.pointer("/student/fullName"))
            .and_then(|v| v.as_str())
            .unwrap_or(username)
            .to_string();
        self.device_token = None;
        self.account_label = name.clone();
        Ok(name)
    }

    pub fn pair_device(&mut self, code: &str) -> Result<String, String> {
        let url = format!("{}/api/devices/pair", self.server_url);
        let resp = self
            .http
            .post(&url)
            .json(&json!({ "code": code.trim().to_uppercase(), "platform": "WINDOWS_RUST" }))
            .send()
            .map_err(|_| "Không thể kết nối máy chủ. Vui lòng kiểm tra mạng.".to_string())?;
        let status = resp.status();
        let body: Value = resp.json().unwrap_or_else(|_| json!({}));
        let token = body
            .get("token")
            .or_else(|| body.pointer("/data/token"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !status.is_success() || token.is_empty() {
            return Err(body
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("Mã ghép nối không hợp lệ")
                .to_string());
        }
        let label = body
            .get("name")
            .or_else(|| body.pointer("/data/name"))
            .and_then(|v| v.as_str())
            .unwrap_or("Thiết bị Windows (Rust)")
            .to_string();
        self.device_token = Some(token.to_string());
        self.account_label = label.clone();
        Ok(label)
    }

    fn apply_auth(&self, req: reqwest::blocking::RequestBuilder) -> reqwest::blocking::RequestBuilder {
        if let Some(tok) = &self.device_token {
            req.header("x-device-token", tok)
        } else {
            req
        }
    }

    pub fn fetch_open_sessions(&self) -> Result<Vec<SessionItem>, String> {
        let url = format!("{}/api/attendance/sessions?status=OPEN", self.server_url);
        let resp = self
            .apply_auth(self.http.get(&url))
            .send()
            .map_err(|_| "Không thể tải danh sách buổi điểm danh.".to_string())?;
        let body: Value = resp.json().map_err(|_| "Dữ liệu máy chủ không hợp lệ.".to_string())?;
        let arr = body
            .get("data")
            .cloned()
            .unwrap_or_else(|| Value::Array(vec![]));
        let mut sessions: Vec<SessionItem> = serde_json::from_value(arr).unwrap_or_default();
        sessions.retain(|s| s.status == "OPEN");
        Ok(sessions)
    }

    pub fn fetch_session_summary(&self, session_id: &str) -> Result<SummaryData, String> {
        let url = format!("{}/api/attendance/sessions/{}/summary", self.server_url, session_id);
        let resp = self
            .apply_auth(self.http.get(&url))
            .send()
            .map_err(|_| "Không thể tải tổng hợp điểm danh.".to_string())?;
        let body: Value = resp.json().unwrap_or_else(|_| json!({}));
        let mut out = SummaryData::default();
        if let Some(items) = body
            .get("data")
            .and_then(|v| v.as_array())
            .or_else(|| body.pointer("/data/items").and_then(|v| v.as_array()))
            .or_else(|| body.get("items").and_then(|v| v.as_array()))
        {
            for item in items {
                let ci = item.get("checkInTime").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let co = item.get("checkOutTime").and_then(|v| v.as_str()).unwrap_or("").to_string();
                let st = item.get("status").and_then(|v| v.as_str()).unwrap_or("").to_string();
                if !ci.is_empty() {
                    out.check_in_count += 1;
                }
                if !co.is_empty() {
                    out.check_out_count += 1;
                }
                if st == "COMPLETED" {
                    out.completed_count += 1;
                } else {
                    out.missing_out_count += 1;
                }
                out.rows.push(SummaryRow {
                    student_no: item.get("studentNo").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    full_name: item.get("fullName").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    department: item.get("department").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    check_in_time: ci.chars().take(19).collect(),
                    check_out_time: co.chars().take(19).collect(),
                    status: st,
                });
            }
        }
        Ok(out)
    }

    pub fn scan(&self, mode: &str, value: &str, session_id: &str, round_id: &str) -> ScanOutcome {
        let (path, payload) = match mode {
            "NFC" => (
                "/api/scan/nfc",
                json!({ "uid": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
            "QR" => (
                "/api/scan/qr",
                json!({ "qr": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
            _ => (
                "/api/scan/student-no",
                json!({ "studentNo": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
        };
        let url = format!("{}{}", self.server_url, path);
        let res = self.apply_auth(self.http.post(&url)).json(&payload).send();
        let time = now_hms();
        match res {
            Ok(resp) => {
                let ok_http = resp.status().is_success();
                let body: Value = resp.json().unwrap_or_else(|_| json!({}));
                let ok = ok_http && body.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
                let status = body
                    .pointer("/attendance/status")
                    .and_then(|v| v.as_str())
                    .unwrap_or(if ok { "SUCCESS" } else { "ERROR" })
                    .to_string();
                let msg = body
                    .pointer("/attendance/message")
                    .or_else(|| body.get("message"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(if ok { "Điểm danh thành công" } else { "Không thể điểm danh" })
                    .to_string();
                let student_no = body
                    .pointer("/student/studentNo")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let full_name = body
                    .pointer("/student/fullName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let department = body
                    .pointer("/student/department")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                ScanOutcome {
                    time,
                    mode: mode.to_string(),
                    ok,
                    status,
                    message: msg,
                    student_no,
                    full_name,
                    department,
                }
            }
            Err(_) => ScanOutcome {
                time,
                mode: mode.to_string(),
                ok: false,
                status: "ERROR".to_string(),
                message: "Không thể kết nối máy chủ.".to_string(),
                student_no: String::new(),
                full_name: String::new(),
                department: String::new(),
            },
        }
    }

    pub fn search_health_checkups(&self, query: &str) -> Result<Vec<HealthRecord>, String> {
        let url = format!("{}/api/health-checkups", self.server_url);
        let resp = self
            .apply_auth(self.http.get(&url).query(&[("search", query), ("limit", "100")]))
            .send()
            .map_err(|_| "Không thể tải danh sách hồ sơ khám sức khỏe.".to_string())?;
        let body: Value = resp.json().map_err(|_| "Lỗi đọc dữ liệu hồ sơ.".to_string())?;
        let arr = body
            .get("data")
            .or_else(|| body.pointer("/items"))
            .cloned()
            .unwrap_or_else(|| Value::Array(vec![]));
        let list: Vec<HealthRecord> = serde_json::from_value(arr).unwrap_or_default();
        Ok(list)
    }

    pub fn update_health_checkup(&self, id: &str, payload: Value) -> Result<(), String> {
        let url = format!("{}/api/health-checkups/{}", self.server_url, id);
        let resp = self
            .apply_auth(self.http.patch(&url).json(&payload))
            .send()
            .map_err(|_| "Không thể kết nối máy chủ khi lưu hồ sơ.".to_string())?;
        if !resp.status().is_success() {
            let body: Value = resp.json().unwrap_or_else(|_| json!({}));
            return Err(body
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("Không thể lưu hồ sơ")
                .to_string());
        }
        Ok(())
    }

    pub fn check_latest_version(&self) -> Option<(String, String)> {
        let url = format!("{}/api/app-version", self.server_url);
        let resp = self.http.get(&url).send().ok()?;
        let body: Value = resp.json().ok()?;
        let latest = body.get("latestVersion")?.as_str()?.to_string();
        if is_newer_version(&latest, APP_VERSION) {
            let dl = body
                .pointer("/downloads/windows/rust_installer")
                .and_then(|v| v.as_str())
                .unwrap_or("https://tinhnguyen.tmkhiem.id.vn/downloads/HCMUE-Desktop-Rust-Setup.exe")
                .to_string();
            Some((latest, dl))
        } else {
            None
        }
    }
}

pub fn is_newer_version(remote: &str, local: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.trim()
            .trim_start_matches(['v', 'V'])
            .split('.')
            .map(|p| p.parse::<u32>().unwrap_or(0))
            .collect()
    };
    let r = parse(remote);
    let l = parse(local);
    let n = r.len().max(l.len());
    for i in 0..n {
        let rv = *r.get(i).unwrap_or(&0);
        let lv = *l.get(i).unwrap_or(&0);
        if rv != lv {
            return rv > lv;
        }
    }
    false
}

/// Spawns a background USB Serial (Virtual COM) manager for KAW 2D QR scanners.
/// Automatically discovers ALL USB serial ports concurrently (no keyboard hook!),
/// reads continuous lines directly from the scanner, and auto-reconnects on plug/unplug.
pub fn spawn_qr_serial_reader(tx: Sender<String>) {
    use std::collections::HashSet;
    use std::sync::{Arc, Mutex};

    thread::spawn(move || {
        let active_ports: Arc<Mutex<HashSet<String>>> = Arc::new(Mutex::new(HashSet::new()));
        let last_emit: Arc<Mutex<(String, Instant)>> =
            Arc::new(Mutex::new((String::new(), Instant::now() - Duration::from_secs(5))));

        loop {
            if let Ok(ports) = serialport::available_ports() {
                for p in ports {
                    if let serialport::SerialPortType::UsbPort(_) = p.port_type {
                        let port_name = p.port_name.clone();
                        let should_spawn = {
                            let mut guard = active_ports.lock().unwrap();
                            if guard.contains(&port_name) {
                                false
                            } else {
                                guard.insert(port_name.clone());
                                true
                            }
                        };
                        if !should_spawn {
                            continue;
                        }
                        let tx_c = tx.clone();
                        let active_c = Arc::clone(&active_ports);
                        let last_c = Arc::clone(&last_emit);
                        thread::spawn(move || {
                            if let Ok(mut port) = serialport::new(&port_name, 9600)
                                .timeout(Duration::from_millis(200))
                                .open()
                            {
                                let mut buf = Vec::new();
                                let mut byte = [0u8; 256];
                                let emit = |raw: &str| {
                                    let line = raw.trim().to_string();
                                    if line.len() < 4 {
                                        return;
                                    }
                                    let mut guard = last_c.lock().unwrap();
                                    if line != guard.0 || guard.1.elapsed() > Duration::from_secs(2) {
                                        guard.0 = line.clone();
                                        guard.1 = Instant::now();
                                        let _ = tx_c.send(line);
                                    }
                                };
                                loop {
                                    match port.read(&mut byte) {
                                        Ok(n) if n > 0 => {
                                            buf.extend_from_slice(&byte[..n]);
                                            while let Some(pos) =
                                                buf.iter().position(|&b| b == b'\n' || b == b'\r')
                                            {
                                                let line = String::from_utf8_lossy(&buf[..pos]).to_string();
                                                buf.drain(..=pos);
                                                emit(&line);
                                            }
                                        }
                                        Ok(_) => {}
                                        Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => {
                                            if !buf.is_empty() {
                                                let line = String::from_utf8_lossy(&buf).to_string();
                                                buf.clear();
                                                emit(&line);
                                            }
                                        }
                                        Err(_) => break,
                                    }
                                }
                            }
                            active_c.lock().unwrap().remove(&port_name);
                        });
                    }
                }
            }
            thread::sleep(Duration::from_secs(2));
        }
    });
}

/// Spawns a background PC/SC NFC reader polling thread that emits uppercase hex UIDs.
pub fn spawn_nfc_reader(tx: Sender<String>) {
    thread::spawn(move || {
        let mut last_uid = String::new();
        let mut last_time = Instant::now() - Duration::from_secs(5);
        loop {
            if let Ok(ctx) = pcsc::Context::establish(pcsc::Scope::User) {
                let mut buf = [0u8; 2048];
                if let Ok(readers) = ctx.list_readers(&mut buf) {
                    for reader in readers {
                        if let Ok(card) = ctx.connect(reader, pcsc::ShareMode::Shared, pcsc::Protocols::ANY) {
                            let apdu = [0xFF, 0xCA, 0x00, 0x00, 0x00];
                            let mut resp = [0u8; 64];
                            if let Ok(data) = card.transmit(&apdu, &mut resp) {
                                if data.len() >= 2 && data[data.len() - 2] == 0x90 && data[data.len() - 1] == 0x00 {
                                    let uid: String = data[..data.len() - 2]
                                        .iter()
                                        .map(|b| format!("{b:02X}"))
                                        .collect();
                                    if !uid.is_empty() && (uid != last_uid || last_time.elapsed() > Duration::from_secs(2)) {
                                        last_uid = uid.clone();
                                        last_time = Instant::now();
                                        let _ = tx.send(uid);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            thread::sleep(Duration::from_millis(350));
        }
    });
}

/// Types arbitrary Unicode text + Enter on Windows using SendInput (KEYEVENTF_UNICODE).
#[cfg(windows)]
pub fn type_unicode_and_enter(text: &str) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
        VK_RETURN,
    };

    let mut inputs: Vec<INPUT> = Vec::with_capacity(text.len() * 2 + 2);
    for unit in text.encode_utf16() {
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: 0,
                    wScan: unit,
                    dwFlags: KEYEVENTF_UNICODE,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
        inputs.push(INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: 0,
                    wScan: unit,
                    dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        });
    }
    inputs.push(INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VK_RETURN,
                wScan: 0,
                dwFlags: 0,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    });
    inputs.push(INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VK_RETURN,
                wScan: 0,
                dwFlags: KEYEVENTF_KEYUP,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    });
    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        );
    }
}

#[cfg(not(windows))]
pub fn type_unicode_and_enter(_text: &str) {}

/// Configures crisp Vietnamese font support and HCMUE Light Theme matching PyQt6 desktop apps.
pub fn configure_vietnamese_fonts(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    let candidates = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\tahoma.ttf",
    ];
    for path in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            fonts
                .font_data
                .insert("vn_sys".to_owned(), egui::FontData::from_owned(bytes));
            fonts
                .families
                .entry(egui::FontFamily::Proportional)
                .or_default()
                .insert(0, "vn_sys".to_owned());
            fonts
                .families
                .entry(egui::FontFamily::Monospace)
                .or_default()
                .insert(0, "vn_sys".to_owned());
            break;
        }
    }
    ctx.set_fonts(fonts);
    let mut visuals = egui::Visuals::light();
    visuals.panel_fill = SLATE_BG;
    visuals.window_fill = Color32::WHITE;
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, SLATE_BORDER);
    visuals.widgets.inactive.rounding = Rounding::same(6.0);
    visuals.widgets.hovered.rounding = Rounding::same(6.0);
    visuals.widgets.active.rounding = Rounding::same(6.0);
    ctx.set_visuals(visuals);
}

pub fn hcmue_card() -> Frame {
    Frame::none()
        .fill(Color32::WHITE)
        .stroke(Stroke::new(1.0, SLATE_BORDER))
        .rounding(Rounding::same(12.0))
        .inner_margin(Margin::same(14.0))
}

pub fn hcmue_kpi_card(ui: &mut Ui, value: &str, label: &str, color: Color32) {
    Frame::none()
        .fill(Color32::WHITE)
        .stroke(Stroke::new(1.0, SLATE_BORDER))
        .rounding(Rounding::same(10.0))
        .inner_margin(Margin::symmetric(10.0, 8.0))
        .show(ui, |ui| {
            ui.vertical(|ui| {
                ui.label(RichText::new(value).size(18.0).strong().color(color));
                ui.label(RichText::new(label).size(11.0).color(SLATE_MUTED));
            });
        });
}

pub fn hcmue_primary_btn(ui: &mut Ui, label: &str, fill: Color32) -> egui::Response {
    ui.add(
        egui::Button::new(RichText::new(label).color(Color32::WHITE).strong())
            .fill(fill)
            .rounding(Rounding::same(6.0)),
    )
}
