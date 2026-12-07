#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui::{self, Color32, Frame, Margin, RichText, Rounding, Stroke};
use hcmue_core::{
    configure_vietnamese_fonts, hcmue_card, hcmue_kpi_card, hcmue_primary_btn, load_app_icon,
    spawn_nfc_reader, spawn_qr_serial_reader, HcmueClient, ScanOutcome, SessionItem, SummaryData,
    APP_VERSION, COPYRIGHT_TEXT, DEFAULT_SERVER, HCMUE_AMBER, HCMUE_EMERALD, HCMUE_NAVY, HCMUE_RED,
    HCMUE_TEAL, SLATE_MUTED, SLATE_TEXT,
};
use std::sync::mpsc::{self, Receiver};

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
    summary: SummaryData,
    right_tab: usize, // 0 = Danh sách điểm danh, 1 = Lịch sử quét
    search_query: String,
    filter_mode: usize, // 0 = Tất cả, 1 = Đủ Vào/Ra, 2 = Thiếu Ra
    nfc_rx: Receiver<String>,
    qr_rx: Receiver<String>,
    hid_buf: String,
    update_banner: Option<(String, String)>,
}

impl NfcApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        let (tx, rx) = mpsc::channel();
        spawn_nfc_reader(tx);
        let (qr_tx, qr_rx) = mpsc::channel();
        spawn_qr_serial_reader(qr_tx);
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
            summary: SummaryData::default(),
            right_tab: 0,
            search_query: String::new(),
            filter_mode: 0,
            nfc_rx: rx,
            qr_rx,
            hid_buf: String::new(),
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
                    self.refresh_summary();
                }
                Err(e) => self.status_msg = e,
            }
        }
    }

    fn refresh_summary(&mut self) {
        let Some(c) = &self.client else { return };
        let Some(sess) = self.sessions.get(self.selected_session_idx) else {
            self.summary = SummaryData::default();
            return;
        };
        if let Ok(sum) = c.fetch_session_summary(&sess.id) {
            self.summary = sum;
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
        if self.history.len() > 200 {
            self.history.truncate(200);
        }
        self.refresh_summary();
    }
}

impl eframe::App for NfcApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        if self.logged_in {
            if let Ok(uid) = self.nfc_rx.try_recv() {
                self.perform_scan("NFC", &uid);
            }
            if let Ok(qr_code) = self.qr_rx.try_recv() {
                self.perform_scan("QR", &qr_code);
            }
            // Continuous HID USB QR scanner capture even when input box is not focused
            if !ctx.wants_keyboard_input() {
                let mut submitted_hid: Option<String> = None;
                ctx.input(|i| {
                    for ev in &i.events {
                        match ev {
                            egui::Event::Text(t) => self.hid_buf.push_str(t),
                            egui::Event::Key { key: egui::Key::Enter, pressed: true, .. } => {
                                let s = self.hid_buf.trim().to_string();
                                self.hid_buf.clear();
                                if s.len() >= 6 {
                                    submitted_hid = Some(s);
                                }
                            }
                            _ => {}
                        }
                    }
                });
                if let Some(code) = submitted_hid {
                    self.perform_scan("QR", &code);
                }
            }
            ctx.request_repaint_after(std::time::Duration::from_millis(200));
        }

        // Top Navy Header Bar (identical to Python PyQt6)
        egui::TopBottomPanel::top("header")
            .frame(Frame::none().fill(HCMUE_NAVY).inner_margin(Margin::symmetric(16.0, 10.0)))
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("HCMUE — ĐIỂM DANH NFC & QR")
                            .color(Color32::WHITE)
                            .size(15.0)
                            .strong(),
                    );
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if self.logged_in {
                            if ui.button("Đăng xuất").clicked() {
                                self.logged_in = false;
                                self.client = None;
                                self.sessions.clear();
                                self.summary = SummaryData::default();
                            }
                            if let Some(c) = &self.client {
                                ui.label(
                                    RichText::new(format!("{}  •  ● NFC Sẵn sàng", c.account_label))
                                        .color(Color32::from_rgb(203, 213, 225))
                                        .size(12.0),
                                );
                            }
                        } else {
                            ui.label(
                                RichText::new(format!("Phiên bản Rust v{APP_VERSION}"))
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
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new(format!("{COPYRIGHT_TEXT}  •  v{APP_VERSION}"))
                            .size(11.0)
                            .color(SLATE_MUTED),
                    );
                    if let Some((ver, url)) = &self.update_banner {
                        ui.separator();
                        ui.hyperlink_to(format!("Có bản mới v{ver} — Tải bộ cài"), url);
                    }
                });
            });

        egui::CentralPanel::default().show(ctx, |ui| {
            if !self.logged_in {
                ui.vertical_centered(|ui| {
                    ui.add_space(40.0);
                    hcmue_card().show(ui, |ui| {
                        ui.set_max_width(420.0);
                        ui.heading(RichText::new("Đăng nhập hệ thống HCMUE").color(HCMUE_NAVY));
                        ui.add_space(10.0);
                        ui.horizontal(|ui| {
                            ui.label("Máy chủ:");
                            ui.text_edit_singleline(&mut self.server_url);
                        });
                        ui.add_space(6.0);
                        ui.horizontal(|ui| {
                            ui.selectable_value(&mut self.use_pair_code, false, "Đăng nhập Cán bộ / SV");
                            ui.selectable_value(&mut self.use_pair_code, true, "Mã ghép nối 6 ký tự");
                        });
                        ui.add_space(8.0);
                        if !self.use_pair_code {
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
                            ui.add_space(8.0);
                            if hcmue_primary_btn(ui, "Ghép nối thiết bị", HCMUE_TEAL).clicked() {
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
                        ui.label(RichText::new(&self.status_msg).color(SLATE_MUTED).size(12.0));
                    });
                });
                return;
            }

            // 2-Column Main Layout matching Python PyQt6 (Left 390px Controls + Result + KPIs, Right Table Card)
            ui.horizontal_top(|ui| {
                // LEFT COLUMN (390px)
                ui.vertical(|ui| {
                    ui.set_width(390.0);

                    hcmue_card().show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new("Buổi điểm danh đang mở").strong().color(HCMUE_NAVY));
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.button("Làm mới").clicked() {
                                    self.refresh_sessions();
                                }
                            });
                        });
                        ui.add_space(4.0);
                        if self.sessions.is_empty() {
                            ui.colored_label(HCMUE_RED, "Hiện không có buổi điểm danh nào đang mở.");
                        } else {
                            let mut changed = false;
                            egui::ComboBox::from_id_salt("session_combo")
                                .width(355.0)
                                .selected_text(&self.sessions[self.selected_session_idx].name)
                                .show_ui(ui, |ui| {
                                    for (i, s) in self.sessions.iter().enumerate() {
                                        if ui.selectable_value(&mut self.selected_session_idx, i, &s.name).clicked() {
                                            self.selected_round_idx = 0;
                                            changed = true;
                                        }
                                    }
                                });
                            if changed {
                                self.refresh_summary();
                            }
                            let rounds = &self.sessions[self.selected_session_idx].rounds;
                            if !rounds.is_empty() {
                                ui.add_space(6.0);
                                ui.horizontal(|ui| {
                                    for (i, r) in rounds.iter().enumerate() {
                                        let active = self.selected_round_idx == i;
                                        let fill = if active {
                                            if i == 0 { HCMUE_NAVY } else { HCMUE_TEAL }
                                        } else {
                                            Color32::from_rgb(241, 245, 249)
                                        };
                                        let txt = if active { Color32::WHITE } else { SLATE_TEXT };
                                        if ui
                                            .add(
                                                egui::Button::new(RichText::new(&r.round_name).color(txt).strong())
                                                    .fill(fill)
                                                    .rounding(Rounding::same(6.0)),
                                            )
                                            .clicked()
                                        {
                                            self.selected_round_idx = i;
                                        }
                                    }
                                });
                            }
                        }

                        ui.add_space(8.0);
                        ui.label(RichText::new("Nhập MSSV / Quét QR thủ công").size(12.0).color(SLATE_MUTED));
                        ui.horizontal(|ui| {
                            let resp = ui.add(
                                egui::TextEdit::singleline(&mut self.manual_code)
                                    .desired_width(250.0)
                                    .hint_text("Nhập MSSV rồi bấm Enter..."),
                            );
                            let submit = hcmue_primary_btn(ui, "Điểm danh", HCMUE_TEAL).clicked()
                                || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)));
                            if submit && !self.manual_code.trim().is_empty() {
                                let code = self.manual_code.trim().to_string();
                                self.manual_code.clear();
                                let low = code.to_lowercase();
                                let mode = if low.starts_with("http://")
                                    || low.starts_with("https://")
                                    || low.contains("?q=")
                                    || low.contains("&q=")
                                    || code.contains('|')
                                    || code.split('-').count() >= 5
                                    || code.len() >= 24
                                {
                                    "QR"
                                } else {
                                    "MSSV"
                                };
                                self.perform_scan(mode, &code);
                            }
                        });
                    });

                    ui.add_space(10.0);

                    // Result Card
                    let (border_col, badge_txt, title_txt, detail_txt) = if let Some(o) = &self.last_outcome {
                        let col = if o.ok { HCMUE_EMERALD } else { HCMUE_RED };
                        let badge = if o.ok { "ĐIỂM DANH THÀNH CÔNG" } else { "KHÔNG THÀNH CÔNG" };
                        let title = if !o.full_name.is_empty() {
                            format!("{} ({})", o.full_name, o.student_no)
                        } else {
                            o.message.clone()
                        };
                        let detail = format!("{} • {}", o.message, o.department);
                        (col, badge, title, detail)
                    } else {
                        (
                            Color32::from_rgb(148, 163, 184),
                            "SẴN SÀNG QUÉT THẺ NFC & QR",
                            "Chờ chạm thẻ NFC hoặc nhập MSSV...".to_string(),
                            "Hỗ trợ đầu đọc thẻ NFC PC/SC và máy quét mã QR.".to_string(),
                        )
                    };
                    Frame::none()
                        .fill(Color32::WHITE)
                        .stroke(Stroke::new(2.0, border_col))
                        .rounding(Rounding::same(12.0))
                        .inner_margin(Margin::same(14.0))
                        .show(ui, |ui| {
                            ui.set_width(362.0);
                            ui.label(RichText::new(badge_txt).size(11.0).strong().color(border_col));
                            ui.label(RichText::new(title_txt).size(15.0).strong().color(SLATE_TEXT));
                            ui.label(RichText::new(detail_txt).size(12.0).color(SLATE_MUTED));
                        });

                    ui.add_space(10.0);

                    // 4 KPI Cards Row (matching Python PyQt6)
                    ui.columns(4, |cols| {
                        hcmue_kpi_card(&mut cols[0], &self.summary.check_in_count.to_string(), "Đầu ca", HCMUE_NAVY);
                        hcmue_kpi_card(&mut cols[1], &self.summary.check_out_count.to_string(), "Cuối ca", HCMUE_TEAL);
                        hcmue_kpi_card(&mut cols[2], &self.summary.completed_count.to_string(), "Đủ Vào/Ra", HCMUE_EMERALD);
                        hcmue_kpi_card(&mut cols[3], &self.summary.missing_out_count.to_string(), "Thiếu Ra", HCMUE_AMBER);
                    });
                });

                ui.add_space(12.0);

                // RIGHT COLUMN: Table Card
                hcmue_card().show(ui, |ui| {
                    ui.set_min_height(ui.available_height());
                    ui.horizontal(|ui| {
                        ui.selectable_value(&mut self.right_tab, 0, format!("Danh sách điểm danh ({})", self.summary.rows.len()));
                        ui.selectable_value(&mut self.right_tab, 1, format!("Lịch sử quét ({})", self.history.len()));
                    });
                    ui.separator();

                    if self.right_tab == 0 {
                        ui.horizontal(|ui| {
                            ui.add(
                                egui::TextEdit::singleline(&mut self.search_query)
                                    .desired_width(220.0)
                                    .hint_text("Tìm MSSV / Họ tên / Đơn vị..."),
                            );
                            ui.selectable_value(&mut self.filter_mode, 0, "Tất cả");
                            ui.selectable_value(&mut self.filter_mode, 1, "Đủ Vào/Ra");
                            ui.selectable_value(&mut self.filter_mode, 2, "Thiếu Ra");
                            if ui.button("Làm mới").clicked() {
                                self.refresh_summary();
                            }
                        });
                        ui.add_space(6.0);
                        let q = self.search_query.to_lowercase();
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            egui::Grid::new("summary_grid")
                                .striped(true)
                                .spacing([12.0, 6.0])
                                .show(ui, |ui| {
                                    for h in ["MSSV", "Họ và tên", "Đơn vị", "Đầu ca", "Cuối ca", "Trạng thái"] {
                                        ui.label(RichText::new(h).strong().size(12.0).color(HCMUE_NAVY));
                                    }
                                    ui.end_row();
                                    for r in &self.summary.rows {
                                        if self.filter_mode == 1 && r.status != "COMPLETED" {
                                            continue;
                                        }
                                        if self.filter_mode == 2 && r.status == "COMPLETED" {
                                            continue;
                                        }
                                        if !q.is_empty()
                                            && !r.student_no.to_lowercase().contains(&q)
                                            && !r.full_name.to_lowercase().contains(&q)
                                            && !r.department.to_lowercase().contains(&q)
                                        {
                                            continue;
                                        }
                                        ui.label(&r.student_no);
                                        ui.label(&r.full_name);
                                        ui.label(&r.department);
                                        ui.label(&r.check_in_time);
                                        ui.label(&r.check_out_time);
                                        let (st, col) = if r.status == "COMPLETED" {
                                            ("Đủ Vào/Ra", HCMUE_EMERALD)
                                        } else {
                                            ("Thiếu Ra", HCMUE_AMBER)
                                        };
                                        ui.label(RichText::new(st).color(col).strong());
                                        ui.end_row();
                                    }
                                });
                        });
                    } else {
                        egui::ScrollArea::vertical().show(ui, |ui| {
                            egui::Grid::new("hist_grid")
                                .striped(true)
                                .spacing([12.0, 6.0])
                                .show(ui, |ui| {
                                    for h in ["Thời gian", "Nguồn", "MSSV", "Họ và tên", "Kết quả"] {
                                        ui.label(RichText::new(h).strong().size(12.0).color(HCMUE_NAVY));
                                    }
                                    ui.end_row();
                                    for item in &self.history {
                                        ui.label(&item.time);
                                        ui.label(&item.mode);
                                        ui.label(&item.student_no);
                                        ui.label(&item.full_name);
                                        let col = if item.ok { HCMUE_EMERALD } else { HCMUE_RED };
                                        ui.label(RichText::new(&item.message).color(col));
                                        ui.end_row();
                                    }
                                });
                        });
                    }
                });
            });
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 720.0])
            .with_icon(load_app_icon()),
        ..Default::default()
    };
    eframe::run_native(
        "HCMUE — Điểm danh NFC & QR (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(NfcApp::new(cc)))),
    )
}
