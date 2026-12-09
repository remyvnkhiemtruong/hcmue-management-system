#!/usr/bin/env python3
"""
HCMUE Management System - Fullscreen Health Checkup Data Entry Client
For assigned volunteer students (canInputHealthCheckup) & Admins.
Features:
  - Fullscreen / Maximized 3-column ergonomic workspace (F11 toggle)
  - Volunteer Activity / Session selector with live Created / Supplemented / Updated stats
  - Strict specialty-filtered local ICD-10 TT06/2026 lookup
  - Real QDateEdit calendar picker for examDate, live BMI calculation
  - Ctrl+S (Save) & Ctrl+Enter (Save & Next student)
© Copyright 2026 by Truong Minh Khiem
"""
import json
import math
import os
import sys
from datetime import datetime
from typing import Any, Optional

import requests
from PyQt6.QtCore import QDate, Qt, QTimer
from PyQt6.QtGui import QColor, QFont, QIcon, QKeySequence, QPalette, QPixmap, QShortcut
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDateEdit,
    QDialog,
    QFormLayout,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QInputDialog,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QSplitter,
    QVBoxLayout,
    QWidget,
)

DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
CONFIG_PATH = os.path.expanduser("~/.hcmue_health_entry.json")

SPECIALTIES = [
    ("mat", "Mắt"),
    ("rangHamMat", "Răng Hàm Mặt"),
    ("taiMuiHong", "Tai Mũi Họng"),
    ("tuanHoan", "Tuần hoàn"),
    ("hoHap", "Hô hấp"),
    ("tieuHoa", "Tiêu hóa"),
    ("daLieu", "Da liễu"),
    ("ngoaiKhoa", "Ngoại khoa"),
    ("noiTiet", "Nội tiết"),
    ("coXuongKhop", "Cơ xương khớp"),
    ("thanKinh", "Thần kinh"),
    ("tamThan", "Tâm thần"),
    ("thanTietNieu", "Thận - Tiết niệu"),
    ("sanKhoa", "Sản khoa"),
    ("phuKhoa", "Phụ khoa"),
]
SPEC_LABEL = dict(SPECIALTIES)


def resource_path(rel_path: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, rel_path)


def load_config() -> dict:
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"server_url": DEFAULT_SERVER}


def save_config(cfg: dict):
    try:
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
    except Exception:
        pass


class LoginDialog(QDialog):
    def __init__(self, cfg: dict, http_session: requests.Session, parent=None):
        super().__init__(parent)
        self.cfg = cfg
        self.http_session = http_session
        self.auth_info: dict[str, Any] = {}
        self.setWindowTitle("HCMUE — Đăng nhập Nhập liệu Khám sức khỏe")
        self.setMinimumWidth(430)
        self._build_ui()

    def _build_ui(self):
        lay = QVBoxLayout(self)
        lay.setSpacing(12)
        lay.setContentsMargins(24, 22, 24, 18)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo = QLabel()
            logo.setPixmap(QPixmap(logo_path).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
            logo.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(logo)

        title = QLabel("HCMUE — Nhập liệu Khám sức khỏe")
        title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.addWidget(title)

        sub = QLabel("Dành cho Quản trị viên & Sinh viên tình nguyện được phân công")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setStyleSheet("color: #64748b; font-size: 11px;")
        lay.addWidget(sub)

        form = QFormLayout()
        self.server_input = QLineEdit(self.cfg.get("server_url", DEFAULT_SERVER))
        self.user_input = QLineEdit(self.cfg.get("last_username", ""))
        self.user_input.setPlaceholderText("MSSV hoặc tên đăng nhập")
        self.pass_input = QLineEdit()
        self.pass_input.setEchoMode(QLineEdit.EchoMode.Password)
        self.pass_input.setPlaceholderText("Mật khẩu")
        form.addRow("Máy chủ:", self.server_input)
        form.addRow("Tài khoản:", self.user_input)
        form.addRow("Mật khẩu:", self.pass_input)
        lay.addLayout(form)

        btn = QPushButton("Đăng nhập & Mở giao diện Toàn màn hình")
        btn.setMinimumHeight(40)
        btn.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:8px;font-weight:bold;font-size:13px;")
        btn.clicked.connect(self._do_login)
        lay.addWidget(btn)
        lbl_copy = QLabel("© Copyright 2026 by Truong Minh Khiem")
        lbl_copy.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl_copy.setStyleSheet("color: #94a3b8; font-size: 11px; margin-top: 4px;")
        lay.addWidget(lbl_copy)
        self.pass_input.returnPressed.connect(self._do_login)

    def _do_login(self):
        server = self.server_input.text().strip().rstrip("/")
        username = self.user_input.text().strip()
        password = self.pass_input.text()
        if not server or not username or not password:
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập đầy đủ tài khoản và mật khẩu.")
            return
        try:
            res = self.http_session.post(f"{server}/api/auth/login", json={"username": username, "password": password}, timeout=12)
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.critical(self, "Đăng nhập thất bại", data.get("message") or "Sai thông tin đăng nhập")
                return
            is_admin = data.get("accountType") == "ADMIN"
            perms = (data.get("student") or {}).get("permissions") or {}
            if not is_admin and not perms.get("canInputHealthCheckup"):
                QMessageBox.warning(
                    self,
                    "Chưa được phân công",
                    "Tài khoản sinh viên của bạn chưa được cấp quyền 'Nhập liệu khám sức khỏe'. Vui lòng liên hệ cán bộ phụ trách.",
                )
                return
            self.cfg["server_url"] = server
            self.cfg["last_username"] = username
            save_config(self.cfg)
            display = (data.get("admin") or data.get("student") or {}).get("fullName") or username
            self.auth_info = {
                "server_url": server,
                "username": username,
                "fullName": display,
                "isAdmin": is_admin,
            }
            self.accept()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))


class HealthEntryWindow(QMainWindow):
    def __init__(self, auth_info: dict, http_session: requests.Session):
        super().__init__()
        self.auth_info = auth_info
        self.http_session = http_session
        self.server_url = auth_info["server_url"].rstrip("/")

        self.rows: list[dict] = []
        self.current_record: Optional[dict] = None
        self.page = 1
        self.total_pages = 1
        self.total_items = 0
        self.active_specialty = "mat"
        self.icd_items: list[dict] = []
        self.spec_inputs: dict[str, QLineEdit] = {}
        self.spec_frames: dict[str, QFrame] = {}

        self.setWindowTitle("HCMUE — Nhập liệu Khám sức khỏe Toàn màn hình")
        self._build_ui()
        self._setup_shortcuts()

        self._icd_timer = QTimer(self)
        self._icd_timer.setSingleShot(True)
        self._icd_timer.timeout.connect(self._load_icd_codes)

        self._search_timer = QTimer(self)
        self._search_timer.setSingleShot(True)
        self._search_timer.timeout.connect(self._reload_students_page1)

        self._load_activities()
        if self.auth_info.get("isAdmin"):
            self._load_students()
        self._load_icd_codes()
        self._load_session_stats()

    def _setup_shortcuts(self):
        QShortcut(QKeySequence("Ctrl+S"), self, activated=lambda: self._save_current(False))
        QShortcut(QKeySequence("Ctrl+Return"), self, activated=lambda: self._save_current(True))
        QShortcut(QKeySequence("Ctrl+Enter"), self, activated=lambda: self._save_current(True))
        QShortcut(QKeySequence("F11"), self, activated=self._toggle_fullscreen)

    def _toggle_fullscreen(self):
        if self.isFullScreen():
            self.showMaximized()
            self.btn_fs.setText("Toàn màn hình (F11)")
        else:
            self.showFullScreen()
            self.btn_fs.setText("Thoát toàn màn hình (F11)")

    def _build_ui(self):
        central = QWidget()
        self.setCentralWidget(central)
        root = QVBoxLayout(central)
        root.setContentsMargins(14, 10, 14, 10)
        root.setSpacing(10)

        # Top Bar
        top = QFrame()
        top.setObjectName("topBar")
        top.setStyleSheet("#topBar { background: #1e3a5f; border-radius: 12px; }")
        tl = QHBoxLayout(top)
        tl.setContentsMargins(16, 10, 16, 10)
        tl.setSpacing(12)

        logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_path):
            logo = QLabel()
            logo.setPixmap(QPixmap(logo_path).scaled(34, 34, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
            logo.setStyleSheet("background: transparent;")
            tl.addWidget(logo)

        t_lbl = QLabel(f"NHẬP LIỆU KHÁM SỨC KHỎE  •  {self.auth_info['fullName']} ({self.auth_info['username']})")
        t_lbl.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        t_lbl.setStyleSheet("color: #ffffff; background: transparent;")
        tl.addWidget(t_lbl)

        tl.addStretch()

        self.activity_combo = None
        if self.auth_info.get("isAdmin"):
            lbl_act = QLabel("Hoạt động tình nguyện:")
            lbl_act.setStyleSheet("color: #cbd5e1; font-size: 11px; font-weight: 600; background: transparent;")
            self.activity_combo = QComboBox()
            self.activity_combo.setMinimumWidth(260)
            self.activity_combo.setMaximumWidth(360)
            self.activity_combo.currentIndexChanged.connect(lambda _: self._load_session_stats())
            tl.addWidget(lbl_act)
            tl.addWidget(self.activity_combo)

            btn_new_act = QPushButton("+ Tạo hoạt động")
            btn_new_act.setStyleSheet("background:#0284c7;color:white;border:none;border-radius:8px;padding:6px 10px;font-weight:bold;")
            btn_new_act.clicked.connect(self._create_volunteer_activity)
            tl.addWidget(btn_new_act)

        self.lbl_session_stats = QLabel("Mới: 0 • Bổ sung: 0 • Sửa: 0")
        self.lbl_session_stats.setStyleSheet(
            "background: rgba(255,255,255,0.14); color: #ffffff; padding: 6px 12px; border-radius: 8px; font-weight: 700; font-size: 11px;"
        )
        tl.addWidget(self.lbl_session_stats)

        self.btn_fs = QPushButton("Toàn màn hình (F11)")
        self.btn_fs.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:8px;padding:6px 12px;font-weight:bold;")
        self.btn_fs.clicked.connect(self._toggle_fullscreen)
        tl.addWidget(self.btn_fs)
        root.addWidget(top)

        # 3-Column Splitter
        splitter = QSplitter(Qt.Orientation.Horizontal)
        splitter.setHandleWidth(6)

        # LEFT PANEL: Student Queue
        left_card = QFrame()
        left_card.setObjectName("panel")
        left_card.setStyleSheet("#panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        ll = QVBoxLayout(left_card)
        ll.setContentsMargins(12, 12, 12, 12)
        ll.setSpacing(8)

        is_admin = bool(self.auth_info.get("isAdmin"))
        lbl_q = QLabel("1. Danh sách sinh viên" if is_admin else "1. Tra cứu đúng MSSV hoặc CCCD")
        lbl_q.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        ll.addWidget(lbl_q)

        search_row = QHBoxLayout()
        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText(
            "Tìm MSSV, Họ tên, Lớp, CCCD..." if is_admin else "Nhập chính xác MSSV hoặc số CCCD..."
        )
        self.search_input.setMinimumHeight(34)
        if is_admin:
            self.search_input.textChanged.connect(lambda _: self._search_timer.start(300))
        else:
            self.search_input.returnPressed.connect(self._reload_students_page1)
        search_row.addWidget(self.search_input, 1)
        if not is_admin:
            btn_find = QPushButton("Tìm")
            btn_find.setMinimumHeight(34)
            btn_find.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:0 12px;font-weight:bold;")
            btn_find.clicked.connect(self._reload_students_page1)
            search_row.addWidget(btn_find)
        ll.addLayout(search_row)

        if not is_admin:
            lbl_priv = QLabel("Chế độ bảo mật: Chỉ mở được hồ sơ khi nhập chính xác MSSV hoặc số CCCD trên phiếu khám.")
            lbl_priv.setWordWrap(True)
            lbl_priv.setStyleSheet("color: #64748b; font-size: 11px;")
            ll.addWidget(lbl_priv)

        f_row = QHBoxLayout()
        self.status_combo = QComboBox()
        self.status_combo.addItem("Tất cả sinh viên", "ALL")
        self.status_combo.addItem("Chưa khám (cần nhập)", "NOT_EXAMINED")
        self.status_combo.addItem("Đã khám (chỉnh/bổ sung)", "EXAMINED")
        self.status_combo.currentIndexChanged.connect(lambda _: self._reload_students_page1())
        btn_ref_list = QPushButton("Làm mới")
        btn_ref_list.setFixedWidth(34)
        btn_ref_list.clicked.connect(self._load_students)
        self.status_combo.setVisible(is_admin)
        btn_ref_list.setVisible(is_admin)
        f_row.addWidget(self.status_combo, 1)
        f_row.addWidget(btn_ref_list)
        if is_admin:
            ll.addLayout(f_row)

        self.student_list = QListWidget()
        self.student_list.setSpacing(3)
        self.student_list.setStyleSheet(
            "QListWidget { border: 1px solid #e2e8f0; border-radius: 8px; padding: 4px; background: #f8fafc; }"
            "QListWidget::item { padding: 8px 10px; border-radius: 6px; background: #ffffff; border: 1px solid #e2e8f0; }"
            "QListWidget::item:selected { background: #e0f2fe; border: 1px solid #0284c7; color: #0f172a; }"
        )
        self.student_list.currentRowChanged.connect(self._on_student_selected)
        ll.addWidget(self.student_list, 1)

        p_row = QHBoxLayout()
        self.btn_prev = QPushButton("‹ Trước")
        self.lbl_page = QLabel("1 / 1" if is_admin else "Nhập đúng MSSV / CCCD để tìm")
        self.lbl_page.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.btn_next = QPushButton("Sau ›")
        self.btn_prev.clicked.connect(lambda: self._go_page(self.page - 1))
        self.btn_next.clicked.connect(lambda: self._go_page(self.page + 1))
        self.btn_prev.setVisible(is_admin)
        self.btn_next.setVisible(is_admin)
        p_row.addWidget(self.btn_prev)
        p_row.addWidget(self.lbl_page, 1)
        p_row.addWidget(self.btn_next)
        ll.addLayout(p_row)
        splitter.addWidget(left_card)

        # CENTER PANEL: Full Health Data Entry Form
        center_card = QFrame()
        center_card.setObjectName("panel")
        center_card.setStyleSheet("#panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        cl = QVBoxLayout(center_card)
        cl.setContentsMargins(14, 12, 14, 12)
        cl.setSpacing(8)

        hdr_stu = QHBoxLayout()
        self.lbl_stu_title = QLabel("Chọn một sinh viên bên trái để nhập liệu")
        self.lbl_stu_title.setFont(QFont("Segoe UI", 13, QFont.Weight.Bold))
        self.lbl_stu_title.setStyleSheet("color: #0f172a;")
        hdr_stu.addWidget(self.lbl_stu_title, 1)

        self.chk_examined = QCheckBox("Đã khám (x)")
        self.chk_examined.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        self.chk_examined.setStyleSheet("color: #059669;")
        self.date_exam = QDateEdit()
        self.date_exam.setCalendarPopup(True)
        self.date_exam.setDisplayFormat("dd/MM/yyyy")
        self.date_exam.setDate(QDate.currentDate())
        self.chk_has_date = QCheckBox("Ngày khám:")
        self.chk_has_date.setChecked(True)
        hdr_stu.addWidget(self.chk_examined)
        hdr_stu.addWidget(self.chk_has_date)
        hdr_stu.addWidget(self.date_exam)
        cl.addLayout(hdr_stu)

        self.lbl_stu_meta = QLabel("")
        self.lbl_stu_meta.setStyleSheet("color: #64748b; font-size: 11px;")
        cl.addWidget(self.lbl_stu_meta)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        form_widget = QWidget()
        fl = QVBoxLayout(form_widget)
        fl.setSpacing(12)
        fl.setContentsMargins(2, 4, 8, 8)

        # Group 1: Vitals & Vision
        g_vit = QFrame()
        g_vit.setStyleSheet("background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;")
        vl = QVBoxLayout(g_vit)
        vl.setContentsMargins(12, 10, 12, 10)
        vh = QHBoxLayout()
        lbl_v = QLabel("THỂ LỰC & THỊ LỰC")
        lbl_v.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_v.setStyleSheet("color: #1e3a5f; border: none;")
        self.lbl_bmi = QLabel("BMI: —")
        self.lbl_bmi.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        self.lbl_bmi.setStyleSheet("color: #0f766e; border: none;")
        vh.addWidget(lbl_v)
        vh.addStretch()
        vh.addWidget(self.lbl_bmi)
        vl.addLayout(vh)

        grid = QGridLayout()
        grid.setSpacing(8)

        def add_field(r: int, c: int, label: str, ph: str = "") -> QLineEdit:
            box = QVBoxLayout()
            box.setSpacing(2)
            lb = QLabel(label)
            lb.setStyleSheet("color: #475569; font-size: 11px; border: none;")
            ed = QLineEdit()
            ed.setPlaceholderText(ph)
            ed.setMinimumHeight(32)
            box.addWidget(lb)
            box.addWidget(ed)
            grid.addLayout(box, r, c)
            return ed

        self.ed_height = add_field(0, 0, "Chiều cao (cm)", "165")
        self.ed_weight = add_field(0, 1, "Cân nặng (kg)", "55")
        self.ed_resp = add_field(0, 2, "Nhịp thở (l/p)", "20")
        self.ed_pulse = add_field(0, 3, "Mạch (l/p)", "80")
        self.ed_bp_sys = add_field(0, 4, "HA tâm thu", "120")
        self.ed_bp_dia = add_field(0, 5, "HA tâm trương", "70")

        self.ed_v_ur = add_field(1, 0, "Thị lực KK (MP)", "10")
        self.ed_v_ul = add_field(1, 1, "Thị lực KK (MT)", "10")
        self.ed_v_cr = add_field(1, 2, "Thị lực CK (MP)", "10")
        self.ed_v_cl = add_field(1, 3, "Thị lực CK (MT)", "10")
        self.ed_phone = add_field(1, 4, "Số điện thoại", "09...")
        self.ed_cccd = add_field(1, 5, "CCCD / CMND", "079...")

        self.ed_height.textChanged.connect(self._update_bmi)
        self.ed_weight.textChanged.connect(self._update_bmi)
        vl.addLayout(grid)
        fl.addWidget(g_vit)

        # Group 2: 15 Specialty ICD-10 Diagnoses
        lbl_sp = QLabel("CHẨN ĐOÁN 15 CHUYÊN KHOA (Chọn chuyên khoa để tra danh mục mã bệnh bên phải)")
        lbl_sp.setFont(QFont("Segoe UI", 10, QFont.Weight.Bold))
        lbl_sp.setStyleSheet("color: #0f766e;")
        fl.addWidget(lbl_sp)

        sp_grid = QGridLayout()
        sp_grid.setSpacing(8)
        for idx, (key, label) in enumerate(SPECIALTIES):
            fr = QFrame()
            fr.setStyleSheet("background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px;")
            fr_l = QVBoxLayout(fr)
            fr_l.setContentsMargins(8, 6, 8, 6)
            fr_l.setSpacing(4)
            btn_sel = QPushButton(label)
            btn_sel.setStyleSheet("text-align: left; border: none; background: transparent; font-weight: bold; font-size: 11px; color: #0f172a; padding: 0;")
            btn_sel.clicked.connect(lambda _=False, k=key: self._set_active_specialty(k))
            ed = QLineEdit()
            ed.setPlaceholderText("Mã ICD-10...")
            ed.setMinimumHeight(30)
            ed.installEventFilter(self)
            ed.setProperty("spec_key", key)
            fr_l.addWidget(btn_sel)
            fr_l.addWidget(ed)
            self.spec_inputs[key] = ed
            self.spec_frames[key] = fr
            sp_grid.addWidget(fr, idx // 3, idx % 3)
        fl.addLayout(sp_grid)
        fl.addStretch()

        scroll.setWidget(form_widget)
        cl.addWidget(scroll, 1)

        # Save Action Footer
        act_row = QHBoxLayout()
        self.lbl_save_status = QLabel("Phím tắt: Ctrl+S (Lưu) • Ctrl+Enter (Lưu và chuyển tiếp)")
        self.lbl_save_status.setStyleSheet("color: #64748b; font-size: 11px;")
        btn_save = QPushButton("Lưu hồ sơ (Ctrl+S)")
        btn_save.setMinimumHeight(40)
        btn_save.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:8px;padding:0 18px;font-weight:bold;")
        btn_save.clicked.connect(lambda: self._save_current(False))
        btn_next_sv = QPushButton("Lưu và chuyển tiếp (Ctrl+Enter)")
        btn_next_sv.setMinimumHeight(40)
        btn_next_sv.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:8px;padding:0 20px;font-weight:bold;")
        btn_next_sv.clicked.connect(lambda: self._save_current(True))
        btn_next_sv.setVisible(is_admin)
        act_row.addWidget(self.lbl_save_status, 1)
        act_row.addWidget(btn_save)
        act_row.addWidget(btn_next_sv)
        cl.addLayout(act_row)
        splitter.addWidget(center_card)

        # RIGHT PANEL: Strict Specialty ICD-10 Lookup
        right_card = QFrame()
        right_card.setObjectName("panel")
        right_card.setStyleSheet("#panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
        rl = QVBoxLayout(right_card)
        rl.setContentsMargins(12, 12, 12, 12)
        rl.setSpacing(8)

        self.lbl_icd_hdr = QLabel("3. Tra mã ICD-10 — Chuyên khoa: Mắt")
        self.lbl_icd_hdr.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        self.lbl_icd_hdr.setStyleSheet("color: #0f766e;")
        rl.addWidget(self.lbl_icd_hdr)

        self.icd_search_input = QLineEdit()
        self.icd_search_input.setPlaceholderText("Gõ tên bệnh hoặc mã ICD-10 thuộc khoa này...")
        self.icd_search_input.setMinimumHeight(34)
        self.icd_search_input.textChanged.connect(lambda _: self._icd_timer.start(220))
        rl.addWidget(self.icd_search_input)

        self.icd_list = QListWidget()
        self.icd_list.setWordWrap(True)
        self.icd_list.setSpacing(4)
        self.icd_list.setStyleSheet(
            "QListWidget { border: 1px solid #cbd5e1; border-radius: 8px; padding: 4px; background: #f8fafc; }"
            "QListWidget::item { padding: 8px 10px; border-radius: 6px; background: #ffffff; border: 1px solid #e2e8f0; }"
            "QListWidget::item:selected { background: #ccfbf1; border: 1px solid #0f766e; color: #0f172a; }"
        )
        self.icd_list.itemDoubleClicked.connect(self._pick_selected_icd)
        rl.addWidget(self.icd_list, 1)

        btn_add_icd = QPushButton("+ Thêm mã đã chọn vào chuyên khoa")
        btn_add_icd.setMinimumHeight(38)
        btn_add_icd.setStyleSheet("background:#0f766e;color:white;border:none;border-radius:8px;font-weight:bold;")
        btn_add_icd.clicked.connect(self._pick_selected_icd)
        rl.addWidget(btn_add_icd)
        splitter.addWidget(right_card)

        splitter.setSizes([300, 620, 360])
        root.addWidget(splitter, 1)

        lbl_footer = QLabel("Hệ thống Quản lý HCMUE — Nhập liệu Khám sức khỏe  •  © Copyright 2026 by Truong Minh Khiem")
        lbl_footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl_footer.setStyleSheet("color: #64748b; font-size: 11px; padding: 2px 0;")
        root.addWidget(lbl_footer)

        self._set_active_specialty("mat")

    def eventFilter(self, obj, event):
        if event.type() == event.Type.FocusIn and isinstance(obj, QLineEdit):
            sk = obj.property("spec_key")
            if sk:
                self._set_active_specialty(str(sk))
        return super().eventFilter(obj, event)

    def _set_active_specialty(self, spec_key: str):
        changed = (spec_key != getattr(self, "active_specialty", None))
        self.active_specialty = spec_key
        label = SPEC_LABEL.get(spec_key, spec_key)
        self.lbl_icd_hdr.setText(f"3. Tra mã ICD-10 — Khoa: {label}")
        if changed:
            self.icd_search_input.blockSignals(True)
            self.icd_search_input.clear()
            self.icd_search_input.blockSignals(False)
            self.icd_list.clear()
        for k, fr in self.spec_frames.items():
            if k == spec_key:
                fr.setStyleSheet("background: #f0fdfa; border: 2px solid #0f766e; border-radius: 8px;")
            else:
                fr.setStyleSheet("background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px;")
        self._load_icd_codes()

    def _update_bmi(self):
        try:
            h = float(self.ed_height.text().replace(",", "."))
            w = float(self.ed_weight.text().replace(",", "."))
            if h > 50 and w > 10:
                bmi = w / ((h / 100.0) ** 2)
                cat = "Thiếu cân" if bmi < 18.5 else ("Bình thường" if bmi < 25 else ("Thừa cân" if bmi < 30 else "Béo phì"))
                self.lbl_bmi.setText(f"BMI: {bmi:.1f} ({cat})")
                return
        except Exception:
            pass
        self.lbl_bmi.setText("BMI: —")

    def _load_activities(self):
        if not self.auth_info.get("isAdmin") or self.activity_combo is None:
            return
        try:
            res = self.http_session.get(f"{self.server_url}/api/health-checkups/activities", timeout=10)
            items = (res.json() or {}).get("data", []) if res.ok else []
            self.activity_combo.blockSignals(True)
            self.activity_combo.clear()
            self.activity_combo.addItem("— Không gắn hoạt động tình nguyện —", "")
            for a in items:
                self.activity_combo.addItem(a.get("name", ""), a.get("id", ""))
            self.activity_combo.blockSignals(False)
        except Exception:
            pass

    def _load_session_stats(self):
        try:
            act_id = (self.activity_combo.currentData() or "") if (self.auth_info.get("isAdmin") and self.activity_combo is not None) else ""
            params = {"limit": 1}
            if act_id:
                params["activityId"] = act_id
            res = self.http_session.get(f"{self.server_url}/api/health-checkups/logs", params=params, timeout=8)
            if not res.ok:
                return
            j = res.json()
            st = j.get("stats") or {}
            by_actor = j.get("byActor") or []
            mine = next((a for a in by_actor if a.get("actorUsername") == self.auth_info["username"]), None)
            my_cnt = mine.get("total", 0) if mine else 0
            self.lbl_session_stats.setText(
                f"Mới: {st.get('createdCount', 0)}  •  Bổ sung: {st.get('supplementedCount', 0)}  •  Sửa: {st.get('updatedCount', 0)}  |  Bạn: {my_cnt}"
            )
        except Exception:
            pass

    def _reload_students_page1(self):
        self.page = 1
        self._load_students()

    def _go_page(self, p: int):
        if 1 <= p <= self.total_pages:
            self.page = p
            self._load_students()

    def _load_students(self):
        try:
            params = {
                "page": self.page,
                "limit": 50,
                "status": self.status_combo.currentData() or "ALL",
            }
            q = self.search_input.text().strip()
            if q:
                params["search"] = q
            res = self.http_session.get(f"{self.server_url}/api/health-checkups", params=params, timeout=12)
            j = res.json()
            if not res.ok or not j.get("success"):
                self._clear_student_results()
                QMessageBox.warning(self, "Lỗi tải danh sách", j.get("message") or f"HTTP {res.status_code}")
                return
            self.rows = j.get("data") or []
            pag = j.get("pagination") or {}
            self.total_items = int(pag.get("total", len(self.rows)))
            self.total_pages = max(1, int(pag.get("totalPages", 1)))
            self.lbl_page.setText(f"Trang {self.page} / {self.total_pages} ({self.total_items:,} sinh viên)")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.total_pages)

            cur_id = self.current_record.get("id") if self.current_record else None
            self.student_list.blockSignals(True)
            self.student_list.clear()
            restore_row = 0
            for idx, r in enumerate(self.rows):
                badge = "Đã khám" if r.get("isExamined") else "Chưa khám"
                stt = f"#{r['stt']} " if r.get("stt") is not None else ""
                item = QListWidgetItem(f"{stt}{r.get('fullName', '')}\n{r.get('studentNo', '')} • {r.get('className') or '—'} • {badge}")
                self.student_list.addItem(item)
                if cur_id and r.get("id") == cur_id:
                    restore_row = idx
            self.student_list.blockSignals(False)
            if self.rows:
                self.student_list.setCurrentRow(restore_row)
                self._populate_form(self.rows[restore_row])
            else:
                self._clear_student_results()
        except Exception as e:
            self._clear_student_results()
            QMessageBox.warning(self, "Lỗi tải danh sách", str(e))

    def _clear_student_results(self):
        self.current_record = None
        self.rows = []
        self.student_list.clear()
        self.lbl_stu_title.setText("Chưa có hồ sơ được chọn")
        self.lbl_stu_meta.clear()
        self.lbl_save_status.clear()

    def _on_student_selected(self, row_idx: int):
        if 0 <= row_idx < len(self.rows):
            self._populate_form(self.rows[row_idx])

    def _populate_form(self, r: dict):
        self.current_record = r
        stt = f"STT #{r['stt']} • " if r.get("stt") is not None else ""
        self.lbl_stu_title.setText(f"{stt}{r.get('fullName', '')}")
        edited_note = f"  |  Cập nhật gần nhất: {r['lastEditedBy']}" if r.get("lastEditedBy") else ""
        self.lbl_stu_meta.setText(
            f"MSSV: {r.get('studentNo', '')}  •  Lớp: {r.get('className') or '—'}  •  NS: {r.get('dob') or '—'}  •  GT: {r.get('gender') or '—'}{edited_note}"
        )
        self.chk_examined.setChecked(bool(r.get("isExamined")))
        edate = r.get("examDate")
        if edate:
            qd = QDate.fromString(str(edate)[:10], "yyyy-MM-dd")
            if qd.isValid():
                self.date_exam.setDate(qd)
                self.chk_has_date.setChecked(True)
            else:
                self.date_exam.setDate(QDate.currentDate())
                self.chk_has_date.setChecked(bool(r.get("isExamined")))
        else:
            self.date_exam.setDate(QDate.currentDate())
            self.chk_has_date.setChecked(bool(r.get("isExamined")))

        def s(v):
            return "" if v is None else str(v)

        self.ed_height.setText(s(r.get("heightCm")))
        self.ed_weight.setText(s(r.get("weightKg")))
        self.ed_resp.setText(s(r.get("respiratoryRate")))
        self.ed_pulse.setText(s(r.get("pulse")))
        self.ed_bp_sys.setText(s(r.get("bpSystolic")))
        self.ed_bp_dia.setText(s(r.get("bpDiastolic")))
        self.ed_v_ur.setText(s(r.get("visionUncorrectedRight")))
        self.ed_v_ul.setText(s(r.get("visionUncorrectedLeft")))
        self.ed_v_cr.setText(s(r.get("visionCorrectedRight")))
        self.ed_v_cl.setText(s(r.get("visionCorrectedLeft")))
        self.ed_phone.setText(s(r.get("phone")))
        self.ed_cccd.setText(s(r.get("cccd")))
        self._update_bmi()

        diags = r.get("diagnoses") or {}
        for key, ed in self.spec_inputs.items():
            ed.setText(str(diags.get(key) or ""))

    def _create_volunteer_activity(self):
        default_name = f"Tình nguyện viên nhập liệu khám sức khỏe — Ngày {datetime.now().strftime('%d/%m/%Y')}"
        name, ok = QInputDialog.getText(self, "Tạo hoạt động tình nguyện", "Tên hoạt động tình nguyện:", text=default_name)
        if not ok or not name.strip():
            return
        days, ok2 = QInputDialog.getDouble(self, "Ngày tình nguyện", "Số ngày tình nguyện quy đổi:", 1.0, 0.25, 10.0, 2)
        if not ok2:
            return
        try:
            res = self.http_session.post(
                f"{self.server_url}/api/health-checkups/activities/create",
                json={"name": name.strip(), "volunteerDays": days},
                timeout=10,
            )
            data = res.json()
            if res.ok and data.get("success") and data.get("data"):
                act = data["data"]
                self._load_activities()
                idx = self.activity_combo.findData(act["id"])
                if idx >= 0:
                    self.activity_combo.setCurrentIndex(idx)
                QMessageBox.information(self, "Thành công", f"Đã tạo hoạt động tình nguyện:\n{act['name']}")
            else:
                QMessageBox.warning(self, "Lỗi", data.get("message") or "Không thể tạo hoạt động")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))

    def _load_icd_codes(self):
        try:
            params = {
                "q": self.icd_search_input.text().strip(),
                "specialty": self.active_specialty,
                "limit": 30,
            }
            res = self.http_session.get(f"{self.server_url}/api/health-checkups/icd-search", params=params, timeout=8)
            if not res.ok:
                return
            self.icd_items = (res.json() or {}).get("data") or []
            self.icd_list.clear()
            for it in self.icd_items:
                grp = f"\n{it['groupName']}" if it.get("groupName") else ""
                item = QListWidgetItem(f"{it.get('code', '')} — {it.get('nameVn', '')}{grp}")
                item.setData(Qt.ItemDataRole.UserRole, it.get("code", ""))
                self.icd_list.addItem(item)
        except Exception:
            pass

    def _pick_selected_icd(self):
        cur = self.icd_list.currentItem()
        if not cur:
            return
        code = str(cur.data(Qt.ItemDataRole.UserRole) or "").strip().upper()
        if not code:
            return
        ed = self.spec_inputs.get(self.active_specialty)
        if not ed:
            return
        parts = [p.strip() for p in ed.text().split(",") if p.strip()]
        if not any(p.upper() == code for p in parts):
            parts.append(code)
        ed.setText(", ".join(parts))
        self.lbl_save_status.setText(f"Đã thêm {code} vào chuyên khoa {SPEC_LABEL.get(self.active_specialty, '')}")

    def _save_current(self, go_next: bool):
        if not self.current_record:
            return

        def num(ed: QLineEdit):
            text = ed.text().strip().replace(",", ".")
            if not text:
                return None
            value = float(text)
            if not math.isfinite(value) or value <= 0:
                raise ValueError(text)
            return value

        fields = {
            "heightCm": self.ed_height, "weightKg": self.ed_weight, "respiratoryRate": self.ed_resp,
            "pulse": self.ed_pulse, "bpSystolic": self.ed_bp_sys, "bpDiastolic": self.ed_bp_dia,
        }
        try:
            measurements = {key: num(field) for key, field in fields.items()}
        except ValueError:
            QMessageBox.warning(self, "Số đo không hợp lệ", "Hãy nhập số dương cho các ô số đo hoặc để trống.")
            return

        diags = dict(self.current_record.get("diagnoses") or {})
        for k, ed in self.spec_inputs.items():
            v = ed.text().strip()
            if v:
                diags[k] = v
            else:
                diags.pop(k, None)

        exam_date_iso = self.date_exam.date().toString("yyyy-MM-dd") if (self.chk_has_date.isChecked() or self.chk_examined.isChecked()) else None
        payload = {
            "activityId": (self.activity_combo.currentData() or None) if (self.auth_info.get("isAdmin") and self.activity_combo is not None) else None,
            "isExamined": self.chk_examined.isChecked(),
            "examDate": exam_date_iso,
            **measurements,
            "expectedUpdatedAt": self.current_record.get("updatedAt"),
            "visionUncorrectedRight": self.ed_v_ur.text().strip() or None,
            "visionUncorrectedLeft": self.ed_v_ul.text().strip() or None,
            "visionCorrectedRight": self.ed_v_cr.text().strip() or None,
            "visionCorrectedLeft": self.ed_v_cl.text().strip() or None,
            "phone": self.ed_phone.text().strip() or None,
            "cccd": self.ed_cccd.text().strip() or None,
            "diagnoses": diags,
        }
        try:
            rid = self.current_record["id"]
            res = self.http_session.patch(f"{self.server_url}/api/health-checkups/{rid}", json=payload, timeout=12)
            data = res.json()
            if not res.ok or not data.get("success"):
                QMessageBox.warning(self, "Lỗi lưu hồ sơ", data.get("message") or f"HTTP {res.status_code}")
                return
            action_map = {"CREATED": "Nhập mới", "SUPPLEMENTED": "Bổ sung", "UPDATED": "Chỉnh sửa"}
            act_vn = action_map.get(data.get("actionType", ""), "Đã lưu")
            self.lbl_save_status.setText(f"✓ {act_vn}: {self.current_record.get('fullName')} ({datetime.now().strftime('%H:%M:%S')})")
            self._load_session_stats()

            cur_idx = self.student_list.currentRow()
            if data.get("data"):
                self.current_record = data["data"]
            # Update in-memory row
            if 0 <= cur_idx < len(self.rows) and data.get("data"):
                self.rows[cur_idx] = data["data"]
                r = self.rows[cur_idx]
                badge = "Đã khám" if r.get("isExamined") else "Chưa khám"
                stt = f"#{r['stt']} " if r.get("stt") is not None else ""
                self.student_list.item(cur_idx).setText(f"{stt}{r.get('fullName', '')}\n{r.get('studentNo', '')} • {r.get('className') or '—'} • {badge}")

            if go_next and cur_idx + 1 < len(self.rows):
                self.student_list.setCurrentRow(cur_idx + 1)
                self.ed_height.setFocus()
            elif not self.auth_info.get("isAdmin"):
                self.search_input.clear()
                self.search_input.setFocus()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi kết nối", str(e))


def apply_light_theme(app: QApplication):
    app.setStyle("Fusion")
    pal = QPalette()
    pal.setColor(QPalette.ColorRole.Window, QColor("#f1f5f9"))
    pal.setColor(QPalette.ColorRole.WindowText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Base, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.Text, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Button, QColor("#ffffff"))
    pal.setColor(QPalette.ColorRole.ButtonText, QColor("#0f172a"))
    pal.setColor(QPalette.ColorRole.Highlight, QColor("#0f766e"))
    pal.setColor(QPalette.ColorRole.HighlightedText, QColor("#ffffff"))
    app.setPalette(pal)
    app.setStyleSheet(
        """
        QMainWindow, QDialog, QWidget { background-color: #f1f5f9; color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Ubuntu", "Noto Sans", sans-serif; }
        QLineEdit, QComboBox, QDateEdit { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px; }
        QLineEdit:focus, QComboBox:focus, QDateEdit:focus { border: 1.5px solid #0f766e; }
        QPushButton { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 12px; }
        QPushButton:hover { background: #f8fafc; }
        """
    )


def main():
    app = QApplication(sys.argv)
    apply_light_theme(app)
    logo_path = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if os.path.exists(logo_path):
        app.setWindowIcon(QIcon(logo_path))

    cfg = load_config()
    http_session = requests.Session()
    dlg = LoginDialog(cfg, http_session)
    try:
        from auto_updater import schedule_auto_update
        schedule_auto_update(dlg, cfg.get("server_url") or DEFAULT_SERVER_URL, "health_entry", delay_ms=800)
    except Exception:
        pass
    if dlg.exec() != QDialog.DialogCode.Accepted:
        sys.exit(0)

    win = HealthEntryWindow(dlg.auth_info, http_session)
    win.showMaximized()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
