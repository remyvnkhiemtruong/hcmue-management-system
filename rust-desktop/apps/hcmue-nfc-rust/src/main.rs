#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui;
use hcmue_core::{
    configure_vietnamese_fonts, spawn_nfc_reader, HcmueClient, ScanOutcome, SessionItem,
    APP_VERSION, COPYRIGHT_TEXT, DEFAULT_SERVER,
};
use std::sync::mpsc::{self, Receiver};
use std::thread;

struct NfcApp {
    server_url: String,
    username: String,
    password: String,
    pair_code: String,
    use_pair_code: bool,
    logged_in: bool,
    client: Option<HcmueClient>,
    status_msg: String,
    sessions: Vec<SessionItem>,
    selected_session_idx: usize,
    selected_round_idx: usize,
    manual_code: String,
    last_outcome: Option<ScanOutcome>,
    history: Vec<ScanOutcome>,
    nfc_rx: Receiver<String>,
    update_banner: Option<(String, String)>,
}

impl NfcApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        let (tx, rx) = mpsc::channel();
        spawn_nfc_reader(tx);
        let client = HcmueClient::new(DEFAULT_SERVER);
        let update_banner = client.check_latest_version();
        Self {
            server_url: DEFAULT_SERVER.to_string(),
            username: String::new(),
            password: String::new(),
            pair_code: String::new(),
            use_pair_code: false,
            logged_in: false,
            client: None,
            status_msg: "Sẵn sàng đăng nhập".to_string(),
            sessions: Vec::new(),
            selected_session_idx: 0,
            selected_round_idx: 0,
            manual_code: String::new(),
            last_outcome: None,
            history: Vec::new(),
            nfc_rx: rx,
            update_banner,
        }
    }

    fn refresh_sessions(&mut self) {
        if let Some(c) = &self.client {
            match c.fetch_open_sessions() {
                Ok(list) => {
                    self.sessions = list;
                    self.selected_session_idx = 0;
                    self.selected_round_idx = 0;
                    self.status_msg = format!("Đang mở {} buổi điểm danh", self.sessions.len());
                }
                Err(e) => self.status_msg = e,
            }
        }
    }

    fn perform_scan(&mut self, mode: &str, value: &str) {
        let Some(c) = &self.client else { return };
        let Some(sess) = self.sessions.get(self.selected_session_idx) else {
            self.status_msg = "Chưa có buổi điểm danh đang mở".to_string();
            return;
        };
        let round_id = sess
            .rounds
            .get(self.selected_round_idx)
            .map(|r| r.id.as_str())
            .unwrap_or("");
        let out = c.scan(mode, value, &sess.id, round_id);
        self.status_msg = out.message.clone();
        self.last_outcome = Some(out.clone());
        self.history.insert(0, out);
        if self.history.len() > 100 {
            self.history.truncate(100);
        }
    }
}

impl eframe::App for NfcApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.logged_in {
            if let Ok(uid) = self.nfc_rx.try_recv() {
                self.perform_scan("NFC", &uid);
            }
            ctx.request_repaint_after(std::time::Duration::from_millis(250));
        }

        egui::TopBottomPanel::bottom("footer").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.small(format!("{COPYRIGHT_TEXT}  •  Phiên bản Rust v{APP_VERSION}"));
                if let Some((ver, url)) = &self.update_banner {
                    ui.separator();
                    ui.hyperlink_to(format!("Có bản mới v{ver} — Tải bộ cài"), url);
                }
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("HCMUE — Điểm danh NFC & QR (Bản Rust)");
            ui.separator();

            if !self.logged_in {
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    ui.label("Máy chủ:");
                    ui.text_edit_singleline(&mut self.server_url);
                });
                ui.horizontal(|ui| {
                    ui.selectable_value(&mut self.use_pair_code, false, "Đăng nhập Cán bộ");
                    ui.selectable_value(&mut self.use_pair_code, true, "Mã ghép nối 6 ký tự");
                });
                ui.add_space(6.0);
                if !self.use_pair_code {
                    ui.horizontal(|ui| {
                        ui.label("Tài khoản:");
                        ui.text_edit_singleline(&mut self.username);
                    });
                    ui.horizontal(|ui| {
                        ui.label("Mật khẩu:");
                        ui.add(egui::TextEdit::singleline(&mut self.password).password(true));
                    });
                    if ui.button("Đăng nhập").clicked() {
                        let mut c = HcmueClient::new(&self.server_url);
                        match c.login(&self.username, &self.password) {
                            Ok(name) => {
                                self.status_msg = format!("Đã đăng nhập: {name}");
                                self.client = Some(c);
                                self.logged_in = true;
                                self.refresh_sessions();
                            }
                            Err(e) => self.status_msg = e,
                        }
                    }
                } else {
                    ui.horizontal(|ui| {
                        ui.label("Mã ghép nối:");
                        ui.text_edit_singleline(&mut self.pair_code);
                    });
                    if ui.button("Ghép nối thiết bị").clicked() {
                        let mut c = HcmueClient::new(&self.server_url);
                        match c.pair_device(&self.pair_code) {
                            Ok(name) => {
                                self.status_msg = format!("Đã ghép nối: {name}");
                                self.client = Some(c);
                                self.logged_in = true;
                                self.refresh_sessions();
                            }
                            Err(e) => self.status_msg = e,
                        }
                    }
                }
                ui.add_space(6.0);
                ui.label(&self.status_msg);
                return;
            }

            ui.horizontal(|ui| {
                if let Some(c) = &self.client {
                    ui.label(format!("Tài khoản: {}", c.account_label));
                }
                if ui.button("Làm mới buổi đang mở").clicked() {
                    self.refresh_sessions();
                }
                if ui.button("Đăng xuất").clicked() {
                    self.logged_in = false;
                    self.client = None;
                    self.sessions.clear();
                }
            });

            ui.add_space(6.0);
            if self.sessions.is_empty() {
                ui.colored_label(egui::Color32::DARK_RED, "Hiện không có buổi điểm danh nào đang mở.");
            } else {
                egui::ComboBox::from_label("Buổi điểm danh đang mở")
                    .selected_text(&self.sessions[self.selected_session_idx].name)
                    .show_ui(ui, |ui| {
                        for (i, s) in self.sessions.iter().enumerate() {
                            if ui.selectable_value(&mut self.selected_session_idx, i, &s.name).clicked() {
                                self.selected_round_idx = 0;
                            }
                        }
                    });
                let rounds = &self.sessions[self.selected_session_idx].rounds;
                if !rounds.is_empty() {
                    ui.horizontal(|ui| {
                        ui.label("Lượt:");
                        for (i, r) in rounds.iter().enumerate() {
                            ui.selectable_value(&mut self.selected_round_idx, i, &r.round_name);
                        }
                    });
                }
            }

            ui.add_space(8.0);
            ui.horizontal(|ui| {
                ui.label("Nhập MSSV / QR:");
                let resp = ui.text_edit_singleline(&mut self.manual_code);
                let submit = ui.button("Điểm danh").clicked()
                    || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
                if submit && !self.manual_code.trim().is_empty() {
                    let code = self.manual_code.trim().to_string();
                    self.manual_code.clear();
                    self.perform_scan("MSSV", &code);
                }
            });

            ui.add_space(6.0);
            if let Some(o) = &self.last_outcome {
                let color = if o.ok {
                    egui::Color32::from_rgb(5, 120, 75)
                } else {
                    egui::Color32::from_rgb(185, 28, 28)
                };
                ui.colored_label(
                    color,
                    format!(
                        "{} — {} ({}) {}",
                        o.message, o.full_name, o.student_no, o.department
                    ),
                );
            } else {
                ui.label(&self.status_msg);
            }

            ui.separator();
            ui.label(format!("Lịch sử quét phiên này ({}):", self.history.len()));
            egui::ScrollArea::vertical().show(ui, |ui| {
                for item in &self.history {
                    let mark = if item.ok { "✓" } else { "✗" };
                    ui.label(format!(
                        "{mark}  {}  |  {}  |  {}",
                        item.student_no, item.full_name, item.message
                    ));
                }
            });
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([860.0, 600.0]),
        ..Default::default()
    };
    let _ = thread::Builder::new();
    eframe::run_native(
        "HCMUE Điểm danh NFC (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(NfcApp::new(cc)))),
    )
}
