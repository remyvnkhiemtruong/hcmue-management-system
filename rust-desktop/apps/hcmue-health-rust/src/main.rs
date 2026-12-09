#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui::{self, Color32, Frame, Margin, RichText, Rounding, Stroke};
use hcmue_core::{
    configure_vietnamese_fonts, hcmue_card, hcmue_primary_btn, load_app_icon, now_hms,
    spawn_nfc_reader, spawn_qr_serial_reader, type_unicode_and_enter, HcmueClient, APP_VERSION, COPYRIGHT_TEXT,
    DEFAULT_SERVER, HCMUE_EMERALD, HCMUE_NAVY, HCMUE_RED, HCMUE_TEAL, SLATE_MUTED, SLATE_TEXT,
};
use serde_json::json;
use std::sync::mpsc::{self, Receiver};

struct HealthLogRow {
    time: String,
    typed: String,
    student_no: String,
    mode: String,
    note: String,
    ok: bool,
}

struct HealthDesktopApp {
    server_url: String,
    username: String,
    password: String,
    logged_in: bool,
    active: bool,
    mark_examined: bool,
    scan_count: usize,
    client: Option<HcmueClient>,
    manual_query: String,
    status_title: String,
    status_sub: String,
    last_ok: Option<bool>,
    logs: Vec<HealthLogRow>,
    nfc_rx: Receiver<String>,
    qr_rx: Receiver<String>,
}

impl HealthDesktopApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        let (tx, rx) = mpsc::channel();
        spawn_nfc_reader(tx);
        let (qr_tx, qr_rx) = mpsc::channel();
        spawn_qr_serial_reader(qr_tx);
        Self {
            server_url: DEFAULT_SERVER.to_string(),
            username: String::new(),
            password: String::new(),
            logged_in: false,
            active: false,
            mark_examined: false,
            scan_count: 0,
            client: None,
            manual_query: String::new(),
            status_title: "Chưa kích hoạt — Nhấn nút kích hoạt để bắt đầu".to_string(),
            status_sub: "Đặt con trỏ vào Excel hoặc phần mềm khám, sau đó chạm thẻ NFC hoặc quét QR.".to_string(),
            last_ok: None,
            logs: Vec::new(),
            nfc_rx: rx,
            qr_rx,
        }
    }

    fn handle_lookup(&mut self, mode: &str, query: &str) {
        let Some(c) = &self.client else { return };
        let time = now_hms();
        match c.search_health_checkups(query, "ALL") {
            Ok(list) => {
                if let Some(rec) = list.first() {
                    let stt = rec.stt.map(|n| n.to_string()).unwrap_or_else(|| "0".to_string());
                    let kb_text = format!("{stt}-{}", rec.full_name);
                    type_unicode_and_enter(&kb_text);
                    if self.mark_examined && !rec.is_examined {
                        let _ = c.update_health_checkup(&rec.id, json!({ "isExamined": true }));
                    }
                    self.scan_count += 1;
                    self.last_ok = Some(true);
                    self.status_title = format!("Đã gõ: {kb_text}  [Enter]   (Tổng: {})", self.scan_count);
                    self.status_sub = format!("MSSV: {}  •  Nguồn: {mode}", rec.student_no);
                    self.logs.insert(
                        0,
                        HealthLogRow {
                            time,
                            typed: kb_text,
                            student_no: rec.student_no.clone(),
                            mode: mode.to_string(),
                            note: if self.mark_examined { "Đã đánh dấu khám".to_string() } else { "Chỉ gõ".to_string() },
                            ok: true,
                        },
                    );
                } else {
                    self.last_ok = Some(false);
                    self.status_title = format!("Không tìm thấy sinh viên ({mode})");
                    self.status_sub = format!("Không có hồ sơ khám sức khỏe khớp: {query}");
                    self.logs.insert(
                        0,
                        HealthLogRow {
                            time,
                            typed: "—".to_string(),
                            student_no: "—".to_string(),
                            mode: mode.to_string(),
                            note: "Không tìm thấy hồ sơ".to_string(),
                            ok: false,
                        },
                    );
                }
            }
            Err(e) => {
                self.last_ok = Some(false);
                self.status_title = "Lỗi kết nối máy chủ".to_string();
                self.status_sub = e;
            }
        }
    }
}

impl eframe::App for HealthDesktopApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.logged_in && self.active {
            if let Ok(uid) = self.nfc_rx.try_recv() {
                self.handle_lookup("NFC", &uid);
            }
            if let Ok(qr_code) = self.qr_rx.try_recv() {
                self.handle_lookup("QR", &qr_code);
            }
            ctx.request_repaint_after(std::time::Duration::from_millis(250));
        }

        egui::TopBottomPanel::top("header")
            .frame(Frame::none().fill(HCMUE_NAVY).inner_margin(Margin::symmetric(16.0, 10.0)))
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("HCMUE — KHÁM SỨC KHỎE DESKTOP")
                            .color(Color32::WHITE)
                            .size(15.0)
                            .strong(),
                    );
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if let Some(c) = &self.client {
                            ui.label(
                                RichText::new(format!("{}  •  ● NFC Sẵn sàng", c.account_label))
                                    .color(Color32::from_rgb(203, 213, 225))
                                    .size(12.0),
                            );
                        }
                    });
                });
            });

        egui::TopBottomPanel::bottom("footer")
            .frame(Frame::none().fill(Color32::WHITE).inner_margin(Margin::symmetric(14.0, 6.0)))
            .show(ctx, |ui| {
                ui.label(
                    RichText::new(format!("{COPYRIGHT_TEXT}  •  Phiên bản Rust v{APP_VERSION}"))
                        .size(11.0)
                        .color(SLATE_MUTED),
                );
            });

        egui::CentralPanel::default().show(ctx, |ui| {
            if !self.logged_in {
                ui.vertical_centered(|ui| {
                    ui.add_space(40.0);
                    hcmue_card().show(ui, |ui| {
                        ui.set_max_width(420.0);
                        ui.heading(RichText::new("Đăng nhập Khám sức khỏe Desktop").color(HCMUE_NAVY));
                        ui.add_space(8.0);
                        ui.horizontal(|ui| {
                            ui.label("Máy chủ:");
                            ui.text_edit_singleline(&mut self.server_url);
                        });
                        ui.horizontal(|ui| {
                            ui.label("Tài khoản:");
                            ui.text_edit_singleline(&mut self.username);
                        });
                        ui.horizontal(|ui| {
                            ui.label("Mật khẩu: ");
                            ui.add(egui::TextEdit::singleline(&mut self.password).password(true));
                        });
                        ui.add_space(8.0);
                        if hcmue_primary_btn(ui, "Đăng nhập", HCMUE_NAVY).clicked() {
                            let mut c = HcmueClient::new(&self.server_url);
                            match c.login(&self.username, &self.password) {
                                Ok(_) => {
                                    self.client = Some(c);
                                    self.logged_in = true;
                                }
                                Err(e) => self.status_sub = e,
                            }
                        }
                        ui.label(RichText::new(&self.status_sub).size(12.0).color(SLATE_MUTED));
                    });
                });
                return;
            }

            hcmue_card().show(ui, |ui| {
                ui.horizontal(|ui| {
                    let (btn_lbl, btn_col) = if self.active {
                        ("Đang hoạt động — Nhấn để tạm dừng", HCMUE_RED)
                    } else {
                        ("Kích hoạt tự gõ STT-Họ tên + Enter", HCMUE_TEAL)
                    };
                    if hcmue_primary_btn(ui, btn_lbl, btn_col).clicked() {
                        self.active = !self.active;
                        if self.active {
                            self.status_title = "Đã kích hoạt. Hãy đặt con trỏ chuột vào ô cần nhập trên Excel...".to_string();
                        } else {
                            self.status_title = "Đã tạm dừng chế độ tự gõ.".to_string();
                        }
                    }
                    ui.separator();
                    ui.label(RichText::new("Chế độ:").strong());
                    if ui.selectable_label(!self.mark_examined, "Check-in (Tiếp nhận)").clicked() {
                        self.mark_examined = false;
                    }
                    if ui.selectable_label(self.mark_examined, "Check-out (Đã khám xong)").clicked() {
                        self.mark_examined = true;
                    }
                });
                ui.add_space(8.0);
                ui.horizontal(|ui| {
                    ui.label("Tra cứu MSSV / QR:");
                    let resp = ui.add(
                        egui::TextEdit::singleline(&mut self.manual_query)
                            .desired_width(280.0)
                            .hint_text("Nhập MSSV hoặc quét mã QR..."),
                    );
                    if (hcmue_primary_btn(ui, "Gõ ngay", HCMUE_NAVY).clicked()
                        || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter))))
                        && !self.manual_query.trim().is_empty()
                    {
                        let q = self.manual_query.trim().to_string();
                        self.manual_query.clear();
                        self.handle_lookup("MSSV/QR", &q);
                    }
                });
            });

            ui.add_space(10.0);

            let res_col = match self.last_ok {
                Some(true) => HCMUE_EMERALD,
                Some(false) => HCMUE_RED,
                None => Color32::from_rgb(148, 163, 184),
            };
            Frame::none()
                .fill(Color32::WHITE)
                .stroke(Stroke::new(2.0, res_col))
                .rounding(Rounding::same(12.0))
                .inner_margin(Margin::same(14.0))
                .show(ui, |ui| {
                    ui.set_width(ui.available_width());
                    ui.label(RichText::new(&self.status_title).size(15.0).strong().color(SLATE_TEXT));
                    ui.label(RichText::new(&self.status_sub).size(12.0).color(SLATE_MUTED));
                });

            ui.add_space(10.0);

            hcmue_card().show(ui, |ui| {
                ui.label(RichText::new(format!("Lịch sử gõ tự động ({})", self.logs.len())).strong().color(HCMUE_NAVY));
                ui.separator();
                egui::ScrollArea::vertical().show(ui, |ui| {
                    egui::Grid::new("health_log_grid")
                        .striped(true)
                        .spacing([14.0, 6.0])
                        .show(ui, |ui| {
                            for h in ["Thời gian", "Chuỗi đã gõ", "MSSV", "Nguồn", "Trạng thái"] {
                                ui.label(RichText::new(h).strong().size(12.0).color(HCMUE_NAVY));
                            }
                            ui.end_row();
                            for row in &self.logs {
                                ui.label(&row.time);
                                ui.label(RichText::new(&row.typed).strong().color(HCMUE_TEAL));
                                ui.label(&row.student_no);
                                ui.label(&row.mode);
                                let col = if row.ok { HCMUE_EMERALD } else { HCMUE_RED };
                                ui.label(RichText::new(&row.note).color(col));
                                ui.end_row();
                            }
                        });
                });
            });
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([920.0, 620.0])
            .with_icon(load_app_icon()),
        ..Default::default()
    };
    eframe::run_native(
        "HCMUE — Khám sức khỏe Desktop (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(HealthDesktopApp::new(cc)))),
    )
}
