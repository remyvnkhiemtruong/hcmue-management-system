#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use eframe::egui;
use hcmue_core::{
    configure_vietnamese_fonts, HcmueClient, HealthRecord, APP_VERSION, COPYRIGHT_TEXT,
    DEFAULT_SERVER,
};
use serde_json::json;

struct HealthEntryApp {
    server_url: String,
    username: String,
    password: String,
    logged_in: bool,
    client: Option<HcmueClient>,
    search_query: String,
    records: Vec<HealthRecord>,
    selected_idx: Option<usize>,
    edit_height: String,
    edit_weight: String,
    edit_bp: String,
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
            records: Vec::new(),
            selected_idx: None,
            edit_height: String::new(),
            edit_weight: String::new(),
            edit_bp: String::new(),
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
            self.edit_bp = r.blood_pressure.clone().unwrap_or_default();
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
            "bloodPressure": self.edit_bp.trim(),
            "healthGrade": self.edit_grade.trim(),
            "conclusion": self.edit_conclusion.trim(),
            "note": self.edit_note.trim(),
            "isExamined": self.edit_examined,
        });
        match c.update_health_checkup(&r.id, payload) {
            Ok(()) => {
                self.status_msg = format!("Đã lưu hồ sơ sinh viên {} ({})", r.full_name, r.student_no);
                self.load_records();
            }
            Err(e) => self.status_msg = e,
        }
    }
}

impl eframe::App for HealthEntryApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        egui::TopBottomPanel::bottom("footer").show(ctx, |ui| {
            ui.small(format!("{COPYRIGHT_TEXT}  •  Phiên bản Rust v{APP_VERSION}"));
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            ui.heading("HCMUE — Nhập liệu Khám sức khỏe (Bản Rust)");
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
                            self.load_records();
                        }
                        Err(e) => self.status_msg = e,
                    }
                }
                ui.label(&self.status_msg);
                return;
            }

            ui.horizontal(|ui| {
                ui.label("Tìm MSSV / Họ tên:");
                let resp = ui.text_edit_singleline(&mut self.search_query);
                if ui.button("Tìm").clicked()
                    || (resp.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter)))
                {
                    self.load_records();
                }
                ui.label(&self.status_msg);
            });
            ui.separator();

            ui.columns(2, |cols| {
                cols[0].label("Danh sách hồ sơ:");
                egui::ScrollArea::vertical().id_salt("list").show(&mut cols[0], |ui| {
                    let mut clicked = None;
                    for (i, r) in self.records.iter().enumerate() {
                        let flag = if r.is_examined { "✓" } else { "○" };
                        let label = format!("{flag} {} — {}", r.student_no, r.full_name);
                        if ui.selectable_label(self.selected_idx == Some(i), label).clicked() {
                            clicked = Some(i);
                        }
                    }
                    if let Some(i) = clicked {
                        self.select_record(i);
                    }
                });

                cols[1].label("Chi tiết hồ sơ:");
                if let Some(idx) = self.selected_idx {
                    if let Some(r) = self.records.get(idx) {
                        cols[1].strong(format!("{} — {}", r.student_no, r.full_name));
                        cols[1].horizontal(|ui| {
                            ui.label("Chiều cao (cm):");
                            ui.text_edit_singleline(&mut self.edit_height);
                        });
                        cols[1].horizontal(|ui| {
                            ui.label("Cân nặng (kg):");
                            ui.text_edit_singleline(&mut self.edit_weight);
                        });
                        cols[1].horizontal(|ui| {
                            ui.label("Huyết áp:");
                            ui.text_edit_singleline(&mut self.edit_bp);
                        });
                        cols[1].horizontal(|ui| {
                            ui.label("Phân loại sức khỏe:");
                            ui.text_edit_singleline(&mut self.edit_grade);
                        });
                        cols[1].horizontal(|ui| {
                            ui.label("Kết luận:");
                            ui.text_edit_singleline(&mut self.edit_conclusion);
                        });
                        cols[1].horizontal(|ui| {
                            ui.label("Ghi chú:");
                            ui.text_edit_singleline(&mut self.edit_note);
                        });
                        cols[1].checkbox(&mut self.edit_examined, "Đã khám sức khỏe");
                        if cols[1].button("Lưu hồ sơ").clicked() {
                            self.save_selected();
                        }
                    }
                } else {
                    cols[1].label("Chọn một sinh viên ở cột bên trái để nhập liệu.");
                }
            });
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([960.0, 600.0]),
        ..Default::default()
    };
    eframe::run_native(
        "HCMUE Nhập liệu Khám sức khỏe (Rust)",
        options,
        Box::new(|cc| Ok(Box::new(HealthEntryApp::new(cc)))),
    )
}
