use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::mpsc::Sender;
use std::thread;
use std::time::{Duration, Instant};

pub const APP_VERSION: &str = "1.3.4";
pub const DEFAULT_SERVER: &str = "https://tinhnguyen.tmkhiem.id.vn";
pub const COPYRIGHT_TEXT: &str = "© Copyright 2026 by Truong Minh Khiem";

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

#[derive(Debug, Clone)]
pub struct ScanOutcome {
    pub ok: bool,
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
    pub is_examined: bool,
    #[serde(default)]
    pub height: Option<f64>,
    #[serde(default)]
    pub weight: Option<f64>,
    #[serde(default)]
    pub blood_pressure: Option<String>,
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
            .map_err(|e| format!("Lỗi kết nối: {e}"))?;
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
            .map_err(|e| format!("Lỗi kết nối: {e}"))?;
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
            .map_err(|e| format!("Lỗi tải buổi điểm danh: {e}"))?;
        let body: Value = resp.json().map_err(|e| format!("Lỗi đọc dữ liệu: {e}"))?;
        let arr = body
            .get("data")
            .cloned()
            .unwrap_or_else(|| Value::Array(vec![]));
        let mut sessions: Vec<SessionItem> = serde_json::from_value(arr).unwrap_or_default();
        sessions.retain(|s| s.status == "OPEN");
        Ok(sessions)
    }

    pub fn scan(&self, mode: &str, value: &str, session_id: &str, round_id: &str) -> ScanOutcome {
        let (path, payload) = match mode {
            "NFC" => (
                "/api/scan/nfc",
                json!({ "uid": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
            "QR" => (
                "/api/scan/qr",
                json!({ "qrData": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
            _ => (
                "/api/scan/student-no",
                json!({ "studentNo": value, "sessionId": session_id, "roundId": round_id, "source": "WINDOWS_RUST" }),
            ),
        };
        let url = format!("{}{}", self.server_url, path);
        let res = self.apply_auth(self.http.post(&url)).json(&payload).send();
        match res {
            Ok(resp) => {
                let ok_http = resp.status().is_success();
                let body: Value = resp.json().unwrap_or_else(|_| json!({}));
                let ok = ok_http && body.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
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
                    ok,
                    message: msg,
                    student_no,
                    full_name,
                    department,
                }
            }
            Err(e) => ScanOutcome {
                ok: false,
                message: format!("Lỗi kết nối: {e}"),
                student_no: String::new(),
                full_name: String::new(),
                department: String::new(),
            },
        }
    }

    pub fn search_health_checkups(&self, query: &str) -> Result<Vec<HealthRecord>, String> {
        let url = format!("{}/api/health-checkups", self.server_url);
        let resp = self
            .apply_auth(self.http.get(&url).query(&[("search", query), ("limit", "50")]))
            .send()
            .map_err(|e| format!("Lỗi tải hồ sơ khám sức khỏe: {e}"))?;
        let body: Value = resp.json().map_err(|e| format!("Lỗi đọc JSON: {e}"))?;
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
            .map_err(|e| format!("Lỗi cập nhật: {e}"))?;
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
                .pointer("/downloads/windows/installer")
                .and_then(|v| v.as_str())
                .unwrap_or("https://tinhnguyen.tmkhiem.id.vn/downloads/HCMUE-Desktop-Suite-Setup.exe")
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

/// Configures crisp Vietnamese font support in egui using Windows system fonts.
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
    ctx.set_visuals(egui::Visuals::light());
}
