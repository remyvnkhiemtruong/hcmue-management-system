#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui::{self, Color32, Frame, Margin, RichText};
use hcmue_core::{
    configure_vietnamese_fonts, hcmue_card, hcmue_primary_btn, load_app_icon, HcmueClient,
    HealthRecord, APP_VERSION, COPYRIGHT_TEXT, DEFAULT_SERVER, HCMUE_EMERALD, HCMUE_NAVY,
    HCMUE_TEAL, SLATE_MUTED, SLATE_TEXT,
};
use serde_json::json;

struct HealthEntryApp {
    server_url: String,
    username: String,
    password: String,
    logged_in: bool,
    client: Option<HcmueClient>,
    search_query: String,
    filter_examined: usize, // 0 = Tất cả, 1 = Đã khám, 2 = Chưa khám
    records: Vec<HealthRecord>,
    selected_idx: Option<usize>,
    edit_height: String,
    edit_weight: String,
    edit_pulse: String,
    edit_bp: String,
    edit_vision_no: String,
    edit_vision_yes: String,
    edit_internal: String,
    edit_surgery: String,
    edit_ent: String,
    edit_dental: String,
    edit_derm: String,
    edit_grade: String,
    edit_conclusion: String,
    edit_note: String,
    edit_examined: bool,
    status_msg: String,
}

impl HealthEntryApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        configure_vietnamese_fonts(&cc.egui_ctx);
        Self {
            server_url: DEFAULT_SERVER.to_string(),
            username: String::new(),
            password: String::new(),
            logged_in: false,
            client: None,
            search_query: String::new(),
            filter_examined: 0,
            records: Vec::new(),
            selected_idx: None,
            edit_height: String::new(),
            edit_weight: String::new(),
            edit_pulse: String::new(),
            edit_bp: String::new(),
            edit_vision_no: String::new(),
            edit_vision_yes: String::new(),
            edit_internal: String::new(),
            edit_surgery: String::new(),
            edit_ent: String::new(),
            edit_dental: String::new(),
            edit_derm: String::new(),
            edit_grade: String::new(),
            edit_conclusion: String::new(),
            edit_note: String::new(),
            edit_examined: true,
            status_msg: "Đăng nhập để nhập liệu hồ sơ khám sức khỏe".to_string(),
        }
    }

    fn load_records(&mut self) {
        let Some(c) = &self.client else { return };
        match c.search_health_checkups(&self.search_query) {
            Ok(list) => {
                self.status_msg = format!("Tìm thấy {} hồ sơ", list.len());
                self.records = list;
                self.selected_idx = None;
            }
            Err(e) => self.status_msg = e,
        }
    }

    fn select_record(&mut self, idx: usize) {
        if let Some(r) = self.records.get(idx) {
            self.selected_idx = Some(idx);
            self.edit_height = r.height.map(|v| v.to_string()).unwrap_or_default();
            self.edit_weight = r.weight.map(|v| v.to_string()).unwrap_or_default();
            self.edit_pulse = r.pulse.map(|v| v.to_string()).unwrap_or_default();
            self.edit_bp = r.blood_pressure.clone().unwrap_or_default();
            self.edit_vision_no = r.vision_without_glasses.clone().unwrap_or_default();
            self.edit_vision_yes = r.vision_with_glasses.clone().unwrap_or_default();
            self.edit_internal = r.internal_medicine.clone().unwrap_or_default();
            self.edit_surgery = r.surgery.clone().unwrap_or_default();
            self.edit_ent = r.ent.clone().unwrap_or_default();
            self.edit_dental = r.dental.clone().unwrap_or_default();
            self.edit_derm = r.dermatology.clone().unwrap_or_default();
            self.edit_grade = r.health_grade.clone().unwrap_or_default();
            self.edit_conclusion = r.conclusion.clone().unwrap_or_default();
            self.edit_note = r.note.clone().unwrap_or_default();
            self.edit_examined = r.is_examined;
        }
    }

    fn save_selected(&mut self) {
        let Some(c) = &self.client else { return };
        let Some(idx) = self.selected_idx else { return };
        let Some(r) = self.records.get(idx) else { return };
        let payload = json!({
            "height": self.edit_height.trim().parse::<f64>().ok(),
            "weight": self.edit_weight.trim().parse::<f64>().ok(),
            "pulse": self.edit_pulse.trim().parse::<i64>().ok(),
            "bloodPressure": self.edit_bp.trim(),
            "visionWithoutGlasses": self.edit_vision_no.trim(),
            "visionWithGlasses": self.edit_vision_yes.trim(),
            "internalMedicine": self.edit_internal.trim(),
            "surgery": self.edit_surgery.trim(),
            "ent": self.edit_ent.trim(),
            "dental": self.edit_dental.trim(),
            "dermatology": self.edit_derm.trim(),
            "healthGrade": self.edit_grade.trim(),
            "conclusion": self.edit_conclusion.trim(),
            "note": self.edit_note.trim(),
            "isExamined": self.edit_examined,
        });
        match c.update_health_checkup(&r.id, payload) {
            Ok(()) => {
                self.status_msg = format!("Đã lưu hồ sơ {} ({})", r.full_name, r.student_no);
                self.load_records();
            }
            Err(e) => self.status_msg = e,
        }
    }
}

impl eframe::App for HealthEntryApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("header")
            .frame(Frame::none().fill(HCMUE_NAVY).inner_margin(Margin::symmetric(16.0, 10.0)))
            .show(ctx, |ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("HCMUE — NHẬP LIỆU KHÁM SỨC KHỎE")
                            .color(Color32::WHITE)
                            .size(15.0)
                            .strong(),
                    );
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if let Some(c) = &self.client {
                            ui.label(
                                RichText::new(&c.account_label)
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
                        ui.heading(RichText::new("Đăng nhập Nhập liệu Khám sức khỏe").color(HCMUE_NAVY));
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
                                Ok(name) => {
                                    self.status_msg = format!("Đã đăng nhập: {name}");
                                    self.client = Some(c);
                                    self.logged_in = true;
                                    self.load_records();
                                }
                                Err(e) => self.status_msg = e,
                            }
                        }
                        ui.label(RichText::new(&self.status_msg).size(12.0).color(SLATE_MUTED));
                    });
                });
                return;
            }

            hcmue_card().show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.label("Tìm MSSV / Họ tên / Lớp:");
                    let resp = ui.add(
                        egui::TextEdit::singleline(&mut self.search_query)
                            .desired_width(240.0)
                            .hint_text("Nhập MSSV hoặc họ tên..."),
                    );
                    if hcmue_primary_btn(ui, "Tìm kiếm", HCMUE_TEAL).clicked()
                        || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)))
                    {
                        self.load_records();
                    }
                    ui.separator();
                    ui.selectable_value(&mut self.filter_examined, 0, "Tất cả");
                    ui.selectable_value(&mut self.filter_examined, 1, "Đã khám");
                    ui.selectable_value(&mut self.filter_examined, 2, "Chưa khám");
                    ui.separator();
                    ui.label(RichText::new(&self.status_msg).color(HCMUE_EMERALD).size(12.0));
                });
            });

            ui.add_space(10.0);

            ui.columns(2, |cols| {
                hcmue_card().show(&mut cols[0], |ui| {
                    ui.label(RichText::new("Danh sách sinh viên").strong().color(HCMUE_NAVY));
                    ui.separator();
                    egui::ScrollArea::vertical().id_salt("list").show(ui, |ui| {
                        let mut clicked = None;
                        for (i, r) in self.records.iter().enumerate() {
                            if self.filter_examined == 1 && !r.is_examined {
                                continue;
                            }
                            if self.filter_examined == 2 && r.is_examined {
                                continue;
                            }
                            let flag = if r.is_examined { "✓" } else { "○" };
                            let stt = r.stt.map(|n| format!("#{n} ")).unwrap_or_default();
                            let label = format!("{flag} {stt}{} — {}", r.student_no, r.full_name);
                            if ui.selectable_label(self.selected_idx == Some(i), label).clicked() {
                                clicked = Some(i);
                            }
                        }
                        if let Some(i) = clicked {
                            self.select_record(i);
                        }
                    });
                });

                hcmue_card().show(&mut cols[1], |ui| {
                    ui.label(RichText::new("Thông tin khám sức khỏe chi tiết").strong().color(HCMUE_NAVY));
                    ui.separator();
                    if let Some(idx) = self.selected_idx {
                        if let Some(r) = self.records.get(idx) {
                            ui.label(
                                RichText::new(format!("{} — {}", r.student_no, r.full_name))
                                    .size(15.0)
                                    .strong()
                                    .color(SLATE_TEXT),
                            );
                            ui.add_space(6.0);
                            egui::ScrollArea::vertical().id_salt("form").show(ui, |ui| {
                                ui.label(RichText::new("1. Thể lực & Sinh hiệu").strong().color(HCMUE_TEAL));
                                egui::Grid::new("g1").num_columns(2).spacing([10.0, 6.0]).show(ui, |ui| {
                                    ui.label("Chiều cao (cm):"); ui.text_edit_singleline(&mut self.edit_height); ui.end_row();
                                    ui.label("Cân nặng (kg):"); ui.text_edit_singleline(&mut self.edit_weight); ui.end_row();
                                    let bmi = match (self.edit_height.trim().parse::<f64>(), self.edit_weight.trim().parse::<f64>()) {
                                        (Ok(h), Ok(w)) if h > 0.0 => format!("{:.1}", w / ((h / 100.0) * (h / 100.0))),
                                        _ => "—".to_string(),
                                    };
                                    ui.label("BMI (tự tính):"); ui.label(RichText::new(bmi).strong()); ui.end_row();
                                    ui.label("Mạch (lần/phút):"); ui.text_edit_singleline(&mut self.edit_pulse); ui.end_row();
                                    ui.label("Huyết áp (mmHg):"); ui.text_edit_singleline(&mut self.edit_bp); ui.end_row();
                                });

                                ui.add_space(8.0);
                                ui.label(RichText::new("2. Chuyên khoa").strong().color(HCMUE_TEAL));
                                egui::Grid::new("g2").num_columns(2).spacing([10.0, 6.0]).show(ui, |ui| {
                                    ui.label("Thị lực không kính:"); ui.text_edit_singleline(&mut self.edit_vision_no); ui.end_row();
                                    ui.label("Thị lực có kính:"); ui.text_edit_singleline(&mut self.edit_vision_yes); ui.end_row();
                                    ui.label("Nội khoa:"); ui.text_edit_singleline(&mut self.edit_internal); ui.end_row();
                                    ui.label("Ngoại khoa:"); ui.text_edit_singleline(&mut self.edit_surgery); ui.end_row();
                                    ui.label("Tai - Mũi - Họng:"); ui.text_edit_singleline(&mut self.edit_ent); ui.end_row();
                                    ui.label("Răng - Hàm - Mặt:"); ui.text_edit_singleline(&mut self.edit_dental); ui.end_row();
                                    ui.label("Da liễu:"); ui.text_edit_singleline(&mut self.edit_derm); ui.end_row();
                                });

                                ui.add_space(8.0);
                                ui.label(RichText::new("3. Kết luận & Phân loại").strong().color(HCMUE_TEAL));
                                egui::Grid::new("g3").num_columns(2).spacing([10.0, 6.0]).show(ui, |ui| {
                                    ui.label("Phân loại sức khỏe:"); ui.text_edit_singleline(&mut self.edit_grade); ui.end_row();
                                    ui.label("Kết luận:"); ui.text_edit_singleline(&mut self.edit_conclusion); ui.end_row();
                                    ui.label("Ghi chú:"); ui.text_edit_singleline(&mut self.edit_note); ui.end_row();
                                });

                                ui.add_space(8.0);
                                ui.checkbox(&mut self.edit_examined, "Đã khám sức khỏe");
                                ui.add_space(6.0);
                                if hcmue_primary_btn(ui, "Lưu hồ sơ", HCMUE_TEAL).clicked() {
                                    self.save_selected();
                                }
                            });
                        }
                    } else {
                        ui.label(RichText::new("Chọn một sinh viên ở danh sách bên trái để nhập liệu.").color(SLATE_MUTED));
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
        "HCMUE — Nhập liệu Khám sức khỏe (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(HealthEntryApp::new(cc)))),
    )
}
