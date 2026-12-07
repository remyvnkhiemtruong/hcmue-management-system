#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui;
use hcmue_core::{
    configure_vietnamese_fonts, spawn_nfc_reader, type_unicode_and_enter, HcmueClient, APP_VERSION,
    COPYRIGHT_TEXT, DEFAULT_SERVER,
};
use serde_json::json;
use std::sync::mpsc::{self, Receiver};

struct HealthDesktopApp {
    server_url: String,
    username: String,
    password: String,
    logged_in: bool,
    active: bool,
    mark_examined: bool,
    client: Option<HcmueClient>,
    manual_query: String,
    status_msg: String,
    logs: Vec<String>,
    nfc_rx: Receiver<String>,
}

impl HealthDesktopApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        let (tx, rx) = mpsc::channel();
        spawn_nfc_reader(tx);
        Self {
            server_url: DEFAULT_SERVER.to_string(),
            username: String::new(),
            password: String::new(),
            logged_in: false,
            active: false,
            mark_examined: true,
            client: None,
            manual_query: String::new(),
            status_msg: "Đăng nhập để kích hoạt quét thẻ khám sức khỏe".to_string(),
            logs: Vec::new(),
            nfc_rx: rx,
        }
    }

    fn handle_lookup(&mut self, query: &str) {
        let Some(c) = &self.client else { return };
        match c.search_health_checkups(query) {
            Ok(list) => {
                if let Some(rec) = list.first() {
                    let stt = rec.stt.map(|n| n.to_string()).unwrap_or_else(|| "0".to_string());
                    let kb_text = format!("{stt}-{}", rec.full_name);
                    type_unicode_and_enter(&kb_text);
                    if self.mark_examined && !rec.is_examined {
                        let _ = c.update_health_checkup(&rec.id, json!({ "isExamined": true }));
                    }
                    let line = format!("Đã gõ: {kb_text}  (MSSV: {})", rec.student_no);
                    self.status_msg = line.clone();
                    self.logs.insert(0, line);
                } else {
                    self.status_msg = format!("Không tìm thấy hồ sơ cho: {query}");
                }
            }
            Err(e) => self.status_msg = e,
        }
    }
}

impl eframe::App for HealthDesktopApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.logged_in && self.active {
            if let Ok(uid) = self.nfc_rx.try_recv() {
                self.handle_lookup(&uid);
            }
            ctx.request_repaint_after(std::time::Duration::from_millis(250));
        }

        egui::TopBottomPanel::bottom("footer").show(ctx, |ui| {
            ui.small(format!("{COPYRIGHT_TEXT}  •  Phiên bản Rust v{APP_VERSION}"));
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("HCMUE — Khám sức khỏe Desktop (Bản Rust)");
            ui.separator();

            if !self.logged_in {
                ui.horizontal(|ui| {
                    ui.label("Máy chủ:");
                    ui.text_edit_singleline(&mut self.server_url);
                });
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
                        }
                        Err(e) => self.status_msg = e,
                    }
                }
                ui.label(&self.status_msg);
                return;
            }

            ui.horizontal(|ui| {
                let btn_lbl = if self.active {
                    "Đang kích hoạt — Nhấn để tạm dừng"
                } else {
                    "Kích hoạt tự gõ STT-Họ tên + Enter"
                };
                if ui.button(btn_lbl).clicked() {
                    self.active = !self.active;
                }
                ui.checkbox(&mut self.mark_examined, "Tự đánh dấu đã khám");
            });

            ui.add_space(6.0);
            ui.horizontal(|ui| {
                ui.label("Tra cứu MSSV / Quét QR:");
                let resp = ui.text_edit_singleline(&mut self.manual_query);
                if (ui.button("Gõ ngay").clicked()
                    || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter))))
                    && !self.manual_query.trim().is_empty()
                {
                    let q = self.manual_query.trim().to_string();
                    self.manual_query.clear();
                    self.handle_lookup(&q);
                }
            });

            ui.label(&self.status_msg);
            ui.separator();
            egui::ScrollArea::vertical().show(ui, |ui| {
                for l in &self.logs {
                    ui.label(l);
                }
            });
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([780.0, 520.0]),
        ..Default::default()
    };
    eframe::run_native(
        "HCMUE Khám sức khỏe Desktop (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(HealthDesktopApp::new(cc)))),
    )
}
