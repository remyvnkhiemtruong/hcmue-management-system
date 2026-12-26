//! Pure-Rust HTTPS API client with persistent cookie storage (~/.hcmue_cli_session.json).

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use ureq::config::Config;
use ureq::Agent;

pub const APP_VERSION: &str = "2.4.0";
pub const DEFAULT_SERVER: &str = "https://tinhnguyen.tmkhiem.id.vn";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct StoredState {
    server_url: String,
    username: String,
    cookies: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct UserSession {
    pub username: String,
    pub full_name: String,
    pub role: String,
    pub is_real_admin: bool,
    pub can_manage_attendance: bool,
    pub must_change_password: bool,
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct ApiResponse {
    pub ok: bool,
    pub status: u16,
    pub body: Value,
    pub message: String,
}

#[derive(Clone)]
pub struct ApiClient {
    agent: Agent,
    pub server_url: String,
    cookies: Arc<Mutex<BTreeMap<String, String>>>,
    pub saved_username: String,
}

impl ApiClient {
    pub fn new(server_override: Option<String>) -> Self {
        let _ = rustls_rustcrypto::provider().install_default();

        let tls = TlsConfig::builder()
            .provider(TlsProvider::Rustls)
            .root_certs(RootCerts::WebPki)
            .build();

        let cfg = Config::builder()
            .tls_config(tls)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(20)))
            .user_agent(format!("HCMUE-CLI/{}", APP_VERSION))
            .build();

        let agent: Agent = cfg.into();
        let stored = Self::load_state();

        let server_url = server_override
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                if !stored.server_url.is_empty() {
                    stored.server_url.clone()
                } else {
                    DEFAULT_SERVER.to_string()
                }
            })
            .trim_end_matches('/')
            .to_string();

        let cookies = if server_url == stored.server_url {
            stored.cookies
        } else {
            BTreeMap::new()
        };

        Self {
            agent,
            server_url,
            cookies: Arc::new(Mutex::new(cookies)),
            saved_username: stored.username,
        }
    }

    fn state_path() -> PathBuf {
        dirs::home_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".hcmue_cli_session.json")
    }

    fn load_state() -> StoredState {
        let path = Self::state_path();
        fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<StoredState>(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_state(&self) {
        let cookies = self.cookies.lock().map(|g| g.clone()).unwrap_or_default();
        let st = StoredState {
            server_url: self.server_url.clone(),
            username: self.saved_username.clone(),
            cookies,
        };
        if let Ok(text) = serde_json::to_string_pretty(&st) {
            let path = Self::state_path();
            let _ = fs::write(&path, text);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
            }
        }
    }

    pub fn clear_session(&self) {
        if let Ok(mut g) = self.cookies.lock() {
            g.clear();
        }
        self.save_state();
    }

    fn cookie_header(&self) -> Option<String> {
        let g = self.cookies.lock().ok()?;
        if g.is_empty() {
            return None;
        }
        let s = g
            .iter()
            .map(|(k, v)| format!("{}={}", k, v))
            .collect::<Vec<_>>()
            .join("; ");
        Some(s)
    }

    fn absorb_cookies(&self, resp: &ureq::http::Response<ureq::Body>) {
        let mut changed = false;
        if let Ok(mut jar) = self.cookies.lock() {
            for val in resp.headers().get_all("set-cookie") {
                if let Ok(raw) = val.to_str() {
                    let first = raw.split(';').next().unwrap_or("").trim();
                    if let Some((k, v)) = first.split_once('=') {
                        let key = k.trim().to_string();
                        let value = v.trim().to_string();
                        let lower = raw.to_ascii_lowercase();
                        if value.is_empty() || lower.contains("max-age=0") {
                            if jar.remove(&key).is_some() {
                                changed = true;
                            }
                        } else if jar.get(&key).map(|x| x != &value).unwrap_or(true) {
                            jar.insert(key, value);
                            changed = true;
                        }
                    }
                }
            }
        }
        if changed {
            self.save_state();
        }
    }

    pub fn request(&self, method: &str, path: &str, body: Option<Value>) -> ApiResponse {
        let url = if path.starts_with("http://") || path.starts_with("https://") {
            path.to_string()
        } else {
            format!("{}/api{}", self.server_url, path)
        };

        let cookie_hdr = self.cookie_header();

        let res = match method {
            "GET" => {
                let mut req = self.agent.get(&url).header("Accept", "application/json");
                if let Some(c) = cookie_hdr {
                    req = req.header("Cookie", &c);
                }
                req.call()
            }
            "POST" => {
                let mut req = self.agent.post(&url).header("Accept", "application/json");
                if let Some(c) = cookie_hdr {
                    req = req.header("Cookie", &c);
                }
                req.send_json(body.unwrap_or_else(|| json!({})))
            }
            "PATCH" => {
                let mut req = self.agent.patch(&url).header("Accept", "application/json");
                if let Some(c) = cookie_hdr {
                    req = req.header("Cookie", &c);
                }
                req.send_json(body.unwrap_or_else(|| json!({})))
            }
            "DELETE" => {
                let mut req = self.agent.delete(&url).header("Accept", "application/json");
                if let Some(c) = cookie_hdr {
                    req = req.header("Cookie", &c);
                }
                req.call()
            }
            _ => return ApiResponse {
                ok: false,
                status: 0,
                body: json!({}),
                message: format!("Unsupported HTTP method: {}", method),
            },
        };

        match res {
            Ok(mut resp) => {
                self.absorb_cookies(&resp);
                let status = resp.status().as_u16();
                let text = resp.body_mut().read_to_string().unwrap_or_default();
                let parsed: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({ "raw": text }));
                let ok = (200..300).contains(&status) && parsed.get("success").and_then(|v| v.as_bool()) != Some(false);
                let msg = parsed
                    .get("message")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| {
                        if ok {
                            "Thành công".to_string()
                        } else {
                            format!("Lỗi máy chủ (HTTP {})", status)
                        }
                    });
                ApiResponse {
                    ok,
                    status,
                    body: parsed,
                    message: msg,
                }
            }
            Err(e) => ApiResponse {
                ok: false,
                status: 0,
                body: json!({}),
                message: format!("Lỗi kết nối máy chủ: {}", e),
            },
        }
    }

    pub fn get(&self, path: &str) -> ApiResponse {
        self.request("GET", path, None)
    }

    pub fn post(&self, path: &str, body: Value) -> ApiResponse {
        self.request("POST", path, Some(body))
    }

    pub fn patch(&self, path: &str, body: Value) -> ApiResponse {
        self.request("PATCH", path, Some(body))
    }

    fn parse_user(admin: &Value) -> UserSession {
        let username = admin
            .get("username")
            .or_else(|| admin.get("studentNo"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let full_name = admin
            .get("fullName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(&username)
            .to_string();
        let role = admin
            .get("role")
            .and_then(|v| v.as_str())
            .unwrap_or("ADMIN")
            .to_string();
        let is_delegated = admin
            .get("isDelegatedStudent")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
            || role.eq_ignore_ascii_case("SINH_VIEN");
        let is_real_admin = !is_delegated && !role.eq_ignore_ascii_case("SINH_VIEN");
        let is_super = is_real_admin
            && (username == "admin"
                || matches!(
                    role.to_ascii_uppercase().as_str(),
                    "ADMIN" | "SUPER_ADMIN" | "QUAN_TRI"
                ));
        let perms = admin.get("permissions").and_then(|v| v.as_object());
        let has_att = perms
            .and_then(|p| p.get("canManageAttendance"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let must_change_password = admin
            .get("mustChangePassword")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        UserSession {
            username,
            full_name,
            role,
            is_real_admin,
            can_manage_attendance: is_super || has_att,
            must_change_password,
        }
    }

    pub fn restore_session(&self) -> Option<UserSession> {
        let r = self.get("/auth/me");
        if r.ok {
            if let Some(admin) = r.body.get("admin") {
                return Some(Self::parse_user(admin));
            }
        }
        None
    }

    pub fn login(&mut self, username: &str, password: &str) -> Result<UserSession, String> {
        self.clear_session();
        let r = self.post("/auth/login", json!({ "username": username.trim(), "password": password }));
        if !r.ok {
            return Err(r.message);
        }
        let user = self
            .restore_session()
            .or_else(|| r.body.get("admin").map(Self::parse_user))
            .ok_or_else(|| "Không thể đọc thông tin phiên đăng nhập từ máy chủ".to_string())?;
        if !user.can_manage_attendance {
            let _ = self.post("/auth/logout", json!({}));
            self.clear_session();
            return Err("Tài khoản này chưa được cấp quyền Điểm danh.".to_string());
        }
        self.saved_username = username.trim().to_string();
        self.save_state();
        Ok(user)
    }

    pub fn logout(&self) {
        let _ = self.post("/auth/logout", json!({}));
        self.clear_session();
    }
}

pub fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

pub fn platform_code() -> &'static str {
    if cfg!(windows) {
        "WINDOWS_CLI"
    } else if cfg!(target_os = "macos") {
        "MACOS_CLI"
    } else {
        "LINUX_CLI"
    }
}
