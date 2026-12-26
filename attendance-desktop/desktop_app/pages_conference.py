"""Conference Check-in Page — Unified Staff & Student NFC/QR/Code Scanner, Seat Display, Walk-in Add & Excel Export."""

from __future__ import annotations

import time
import uuid
from datetime import datetime
from typing import Callable, Optional
from urllib.parse import quote

from PyQt6 import sip
from PyQt6.QtCore import QEvent, Qt, QTimer
from PyQt6.QtGui import QKeyEvent
from PyQt6.QtWidgets import (
    QApplication,
    QComboBox,
    QDialog,
    QFileDialog,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QPlainTextEdit,
    QScrollArea,
    QSizePolicy,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from .api import (
    ApiClient,
    ApiResult,
    desktop_platform_code,
    fmt_datetime,
    fmt_time,
    friendly_error,
    run_async,
    sanitize_filename,
    save_bytes_file,
    strip_vn_accents,
    vn_label,
)
from .hardware import KawSerialWorker, list_com_ports, play_beep, retire_thread
from .icons import svg_icon
from .pages_attendance import BindRfidModal, _elide_text
from .theme import (
    EmptyStateWidget,
    LoadingBar,
    confirm_dialog,
    make_badge,
    make_btn,
    make_card,
    make_dialog,
    make_kpi_card,
    show_toast,
    style_table,
    wrap_cell_widget,
)


def _is_staff_type(person_type: Optional[str]) -> bool:
    u = str(person_type or "").upper()
    return u in ("CAN_BO", "GIANG_VIEN_CBNV")


class ConferencePickerModal(QDialog):
    """Searchable modal for picking an active Conference."""

    def __init__(self, api: ApiClient, current_id: Optional[str], parent=None):
        super().__init__(parent)
        self.api = api
        self.current_id = current_id
        self.conferences: list[dict] = []
        self._filtered: list[dict] = []
        self.selected_conference: Optional[dict] = None
        self._seq = 0

        self.setWindowTitle("Chọn Hội nghị")
        self.resize(780, 520)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        top = QHBoxLayout()
        top.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm mã hoặc tên Hội nghị (không cần dấu)...")
        self.in_search.setClearButtonEnabled(True)
        self.in_search.textChanged.connect(lambda _: self._render())
        self.in_search.returnPressed.connect(self._on_search_enter)

        self.cb_status = QComboBox()
        self.cb_status.addItem("Tất cả trạng thái", "")
        self.cb_status.addItem("Đang mở", "OPEN")
        self.cb_status.addItem("Bản nháp", "DRAFT")
        self.cb_status.addItem("Đã kết thúc", "CLOSED")
        self.cb_status.currentIndexChanged.connect(lambda _: self._render())

        top.addWidget(self.in_search, 1)
        top.addWidget(self.cb_status)
        top.addWidget(make_btn("Làm mới", "OutlineBtn", self._load, icon_name="refresh-cw"))
        lay.addLayout(top)

        self.tbl = QTableWidget(0, 5)
        self.tbl.setHorizontalHeaderLabels(["Hội nghị", "Đại biểu", "Đã ĐD", "Trạng thái", "Thao tác"])
        style_table(self.tbl, 52)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(1, 118)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(2, 90)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(3, 108)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(4, 96)
        self.tbl.cellDoubleClicked.connect(self._on_dbl_click)
        lay.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget(
            "Không có Hội nghị nào",
            "Hãy tạo Hội nghị trên phiên bản Web, sau đó chọn lại tại đây.",
            icon_name="calendar-check",
        )
        self.empty.hide()
        lay.addWidget(self.empty)

        brow = QHBoxLayout()
        brow.addStretch()
        brow.addWidget(make_btn("Đóng", "OutlineBtn", self.reject))
        lay.addLayout(brow)

        self._load()
        QTimer.singleShot(0, self.in_search.setFocus)

    def _on_search_enter(self) -> None:
        if len(self._filtered) == 1:
            self._pick(self._filtered[0])

    def _load(self) -> None:
        self._seq += 1
        seq = self._seq
        self.loading_bar.start()

        def _done(res) -> None:
            if sip.isdeleted(self) or seq != self._seq:
                return
            self.loading_bar.stop()
            if isinstance(res, ApiResult) and res.ok:
                self.conferences = res.data.get("data") or []
                self._render()
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể tải danh sách Hội nghị.", "error")

        run_async(lambda: self.api.get("/conferences"), _done, self, api=self.api)

    def _render(self) -> None:
        q = strip_vn_accents(self.in_search.text().strip())
        st_filter = self.cb_status.currentData() or ""
        rows = []
        for c in self.conferences:
            if st_filter and str(c.get("status") or "") != st_filter:
                continue
            if q:
                hay = strip_vn_accents(f"{c.get('code') or ''} {c.get('name') or ''} {c.get('location') or ''}")
                if q not in hay:
                    continue
            rows.append(c)
        self._filtered = rows
        self.tbl.clearContents()
        self.tbl.setRowCount(0)
        self.tbl.setVisible(len(rows) > 0)
        self.empty.setVisible(len(rows) == 0)
        self.tbl.setRowCount(len(rows))

        for i, c in enumerate(rows):
            cid = str(c.get("id") or "")
            st = str(c.get("status") or "")
            is_cur = cid == self.current_id
            total = int(c.get("totalParticipants") or (c.get("_count") or {}).get("participants", 0))
            checked = int(c.get("checkedInCount") or len(c.get("participants") or []))
            staff_tot = int(c.get("staffTotal") or 0)
            stu_tot = int(c.get("studentTotal") or 0)

            title_w = QWidget()
            title_w.setStyleSheet("background: transparent;")
            tl = QVBoxLayout(title_w)
            tl.setContentsMargins(4, 2, 4, 2)
            tl.setSpacing(1)
            t1 = QLabel(f"{'● ' if is_cur else ''}{c.get('name') or ''}")
            t1.setStyleSheet(
                f"font-weight: {'700' if is_cur else '600'}; color: {'#1E3A5F' if is_cur else '#0F172A'}; font-size: 12px;"
            )
            sub_parts = [str(c.get("code") or "")]
            if c.get("location"):
                sub_parts.append(str(c["location"]))
            t2 = QLabel(" • ".join(p for p in sub_parts if p))
            t2.setStyleSheet("color: #64748B; font-size: 11px;")
            tl.addWidget(t1)
            tl.addWidget(t2)
            self.tbl.setCellWidget(i, 0, title_w)

            self.tbl.setCellWidget(i, 1, wrap_cell_widget(make_badge(f"CB {staff_tot} • SV {stu_tot}", "#F1F5F9", "#334155")))
            self.tbl.setCellWidget(i, 2, wrap_cell_widget(make_badge(f"{checked}/{total}", "#ECFDF5", "#047857")))
            bg, fg = (
                ("#ECFDF5", "#047857")
                if st == "OPEN"
                else ("#FEF3C7", "#B45309")
                if st == "DRAFT"
                else ("#F1F5F9", "#475569")
            )
            self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(st), bg, fg)))
            btn_pick = make_btn("Chọn", "TableSuccessBtn" if is_cur else "TableBtn", lambda _=False, item=c: self._pick(item))
            btn_pick.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            self.tbl.setCellWidget(i, 4, wrap_cell_widget(btn_pick))

    def _on_dbl_click(self, row: int, _col: int) -> None:
        if 0 <= row < len(self._filtered):
            self._pick(self._filtered[row])

    def _pick(self, item: dict) -> None:
        self.selected_conference = item
        self.accept()


class ConferencePage(QWidget):
    """2-column native Conference Check-in workstation for BOTH Staff and Students (NFC, QR, Code & Seats)."""

    def __init__(self, api: ApiClient, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.api = api
        self.set_nfc_override: Optional[Callable] = (
            parent.set_nfc_override if (parent is not None and hasattr(parent, "set_nfc_override")) else None
        )
        self.conferences: list[dict] = []
        self.current_conf: Optional[dict] = None
        self.participants: list[dict] = []
        self.filter_mode = "ALL"  # ALL | CHECKED | PENDING | STAFF | STUDENT
        self.page = 1
        self.sound_enabled = True
        self.kaw_worker: Optional[KawSerialWorker] = None

        self._conf_seq = 0
        self._data_seq = 0
        self._scan_seq = 0
        self._inflight_data = False
        self._loading_count = 0
        self._pending_scans: set[tuple[str, str]] = set()
        self._bind_modal_open = False
        self._exporting = False
        self._cleaned_up = False
        self._last_nfc_connected = False
        self._last_nfc_text = "Đang chờ đầu đọc..."
        self._walkin_person: Optional[dict] = None
        self._adding_walkin = False

        # USB HID Keyboard-Wedge scanner capture
        self._hid_buf: list[str] = []
        self._hid_last_ts = 0.0
        self._hid_last_payload = ""
        self._hid_last_emit_ts = 0.0
        self._hid_filter_installed = False

        self._reload_timer = QTimer(self)
        self._reload_timer.setSingleShot(True)
        self._reload_timer.setInterval(400)
        self._reload_timer.timeout.connect(lambda: self._load_participants(silent=True))

        self._auto_timer = QTimer(self)
        self._auto_timer.setInterval(15000)
        self._auto_timer.timeout.connect(self._on_auto_refresh)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(14, 10, 14, 12)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        # Header Card
        hdr_card, hdr_lay = make_card(11)
        hdr_lay.setSpacing(7)

        r1 = QHBoxLayout()
        r1.setSpacing(8)
        self.lbl_conf_name = QLabel("Chưa chọn Hội nghị")
        self.lbl_conf_name.setObjectName("PageTitle")
        self.lbl_conf_name.setWordWrap(True)
        self.lbl_conf_name.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        self.badge_conf_status = make_badge("—", "#F1F5F9", "#475569")
        self.badge_conf_code = make_badge("—", "#E0F2FE", "#1E3A5F")
        r1.addWidget(self.lbl_conf_name, 1)
        r1.addWidget(self.badge_conf_code)
        r1.addWidget(self.badge_conf_status)

        self.btn_sound = make_btn("", "OutlineBtn", self._toggle_sound, icon_name="volume-2")
        self.btn_sound.setToolTip("Bật / Tắt âm thanh phản hồi")
        self.btn_sound.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.btn_refresh = make_btn("", "OutlineBtn", self._load_participants, icon_name="refresh-cw")
        self.btn_refresh.setToolTip("Làm mới dữ liệu Hội nghị")
        self.btn_refresh.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        r1.addWidget(self.btn_sound)
        r1.addWidget(self.btn_refresh)
        hdr_lay.addLayout(r1)

        r2 = QHBoxLayout()
        r2.setSpacing(7)
        self.lbl_conf_meta = QLabel("Chọn Hội nghị để bắt đầu điểm danh thẻ Sinh viên & Cán bộ.")
        self.lbl_conf_meta.setObjectName("Muted")
        self.lbl_conf_meta.setWordWrap(True)
        r2.addWidget(self.lbl_conf_meta, 1)

        self.btn_pick_conf = make_btn("Chọn Hội nghị", "PrimaryBtn", self._open_conf_picker, icon_name="calendar-check")
        self.btn_toggle_status = make_btn("Đóng Hội nghị", "OutlineBtn", self._toggle_conf_status)
        self.btn_export = make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download")
        for b in (self.btn_pick_conf, self.btn_toggle_status, self.btn_export):
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            r2.addWidget(b)
        hdr_lay.addLayout(r2)
        lay.addWidget(hdr_card)

        # KPI Strip
        kpi_grid = QGridLayout()
        kpi_grid.setContentsMargins(0, 0, 0, 0)
        kpi_grid.setSpacing(10)
        self.kpi_total = make_kpi_card("Tổng đại biểu", "0", "", "#0F172A", icon_name="users")
        self.kpi_checked = make_kpi_card("Đã điểm danh", "0", "", "#047857", icon_name="check-circle")
        self.kpi_staff = make_kpi_card("Cán bộ / GV", "0 / 0", "", "#4338CA", icon_name="shield-check")
        self.kpi_student = make_kpi_card("Sinh viên", "0 / 0", "", "#0369A1", icon_name="award")
        kpi_grid.addWidget(self.kpi_total, 0, 0)
        kpi_grid.addWidget(self.kpi_checked, 0, 1)
        kpi_grid.addWidget(self.kpi_staff, 0, 2)
        kpi_grid.addWidget(self.kpi_student, 0, 3)
        kpi_wrap = QWidget()
        kpi_wrap.setLayout(kpi_grid)
        lay.addWidget(kpi_wrap)

        # Main 2-column body
        body = QHBoxLayout()
        body.setSpacing(12)

        left_scroll = QScrollArea()
        left_scroll.setWidgetResizable(True)
        left_scroll.setFixedWidth(340)
        left_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        left_wrap = QWidget()
        left_col = QVBoxLayout(left_wrap)
        left_col.setContentsMargins(0, 0, 4, 0)
        left_col.setSpacing(9)

        # 1. Hero Live Result Banner (with BIG Seat Badge!)
        self.hero_banner = QFrame()
        hero_lay = QVBoxLayout(self.hero_banner)
        hero_lay.setContentsMargins(12, 10, 12, 10)
        hero_lay.setSpacing(4)

        self.lbl_hero_headline = QLabel("Sẵn sàng điểm danh Hội nghị")
        self.lbl_hero_headline.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_headline.setWordWrap(True)
        self.lbl_hero_person = QLabel("")
        self.lbl_hero_person.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_person.setWordWrap(True)
        self.lbl_hero_person.hide()
        self.lbl_hero_meta = QLabel("Chạm thẻ NFC, quét mã QR (USB / KAW COM) hoặc nhập MSSV / Mã CB.")
        self.lbl_hero_meta.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_meta.setWordWrap(True)

        self.lbl_hero_seat = QLabel("")
        self.lbl_hero_seat.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.lbl_hero_seat.setStyleSheet(
            "background-color: #1E3A5F; color: #FFFFFF; border-radius: 8px; "
            "padding: 6px 10px; font-size: 16px; font-weight: 800; letter-spacing: 1px;"
        )
        self.lbl_hero_seat.hide()

        self.btn_walkin = make_btn("+ Thêm vào Hội nghị & Điểm danh ngay", "SuccessBtn", self._add_walkin_and_checkin, icon_name="plus")
        self.btn_walkin.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.btn_walkin.hide()

        hero_lay.addWidget(self.lbl_hero_headline)
        hero_lay.addWidget(self.lbl_hero_person)
        hero_lay.addWidget(self.lbl_hero_meta)
        hero_lay.addWidget(self.lbl_hero_seat)
        hero_lay.addWidget(self.btn_walkin)
        self._set_hero_banner("idle", "Sẵn sàng điểm danh Hội nghị", "", "Chạm thẻ NFC, quét mã QR hoặc nhập MSSV / Mã CB.")
        left_col.addWidget(self.hero_banner)

        # 2. Single Unified Scan Box + Hardware Card
        scard, slay = make_card(11)
        slay.setSpacing(8)
        st = QLabel("Quét điểm danh (Chung SV & Cán bộ)")
        st.setObjectName("SectionTitle")
        slay.addWidget(st)

        self.in_unified = QLineEdit()
        self.in_unified.setPlaceholderText("Quét thẻ NFC, mã QR hoặc nhập MSSV / Mã CB...")
        self.in_unified.setMinimumHeight(38)
        self.in_unified.returnPressed.connect(self._submit_unified_field)
        slay.addWidget(self.in_unified)

        self.btn_submit_scan = make_btn("Xác nhận điểm danh", "PrimaryBtn", self._submit_unified_field, icon_name="check-circle")
        self.btn_submit_scan.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        slay.addWidget(self.btn_submit_scan)

        hw_sep = QFrame()
        hw_sep.setFixedHeight(1)
        hw_sep.setStyleSheet("background: #E2E8F0;")
        slay.addWidget(hw_sep)

        nfc_row = QHBoxLayout()
        nfc_row.setSpacing(6)
        lbl_nfc_k = QLabel("<b>ACR1252:</b>")
        lbl_nfc_k.setFixedWidth(60)
        self.badge_nfc_hw = make_badge("Đang chờ đầu đọc...", "#F1F5F9", "#475569")
        self.badge_nfc_hw.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)
        self.badge_nfc_hw.setMinimumWidth(0)
        nfc_row.addWidget(lbl_nfc_k)
        nfc_row.addWidget(self.badge_nfc_hw, 1)
        slay.addLayout(nfc_row)

        kaw_stat_row = QHBoxLayout()
        kaw_stat_row.setSpacing(6)
        lbl_kaw_k = QLabel("<b>KAW QR:</b>")
        lbl_kaw_k.setFixedWidth(60)
        self.badge_kaw_hw = make_badge("USB HID sẵn sàng • COM ngắt", "#F1F5F9", "#475569")
        self.badge_kaw_hw.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)
        self.badge_kaw_hw.setMinimumWidth(0)
        kaw_stat_row.addWidget(lbl_kaw_k)
        kaw_stat_row.addWidget(self.badge_kaw_hw, 1)
        slay.addLayout(kaw_stat_row)

        com_row = QHBoxLayout()
        com_row.setSpacing(6)
        self.cb_com = QComboBox()
        self.cb_com.setSizeAdjustPolicy(QComboBox.SizeAdjustPolicy.AdjustToMinimumContentsLengthWithIcon)
        self.cb_com.setMinimumContentsLength(10)
        self.cb_com.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)
        self.cb_baud = QComboBox()
        self.cb_baud.addItem("115200", 115200)
        self.cb_baud.addItem("9600", 9600)
        self.cb_baud.setFixedWidth(90)
        btn_ref_com = make_btn("", "OutlineBtn", self._reload_com_ports, icon_name="refresh-cw")
        btn_ref_com.setToolTip("Làm mới danh sách cổng COM")
        btn_ref_com.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        com_row.addWidget(self.cb_com, 1)
        com_row.addWidget(self.cb_baud)
        com_row.addWidget(btn_ref_com)
        slay.addLayout(com_row)

        self.btn_kaw = make_btn("Kết nối KAW COM", "OutlineBtn", self._toggle_kaw, icon_name="cpu")
        self.btn_kaw.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        slay.addWidget(self.btn_kaw)
        self._reload_com_ports()
        left_col.addWidget(scard)
        left_col.addStretch()

        left_scroll.setWidget(left_wrap)
        body.addWidget(left_scroll)

        # Right Column: Filter Pills + Search + Participants Table + Pagination
        right_card, r_lay = make_card(12)
        top_tools = QHBoxLayout()
        top_tools.setSpacing(6)
        self.pill_all = make_btn("Tất cả (0)", "PillBtn", lambda: self._set_filter("ALL"))
        self.pill_checked = make_btn("Đã ĐD (0)", "PillBtn", lambda: self._set_filter("CHECKED"))
        self.pill_pending = make_btn("Chưa ĐD (0)", "PillBtn", lambda: self._set_filter("PENDING"))
        self.pill_staff = make_btn("Cán bộ (0)", "PillBtn", lambda: self._set_filter("STAFF"))
        self.pill_student = make_btn("Sinh viên (0)", "PillBtn", lambda: self._set_filter("STUDENT"))
        for p in (self.pill_all, self.pill_checked, self.pill_pending, self.pill_staff, self.pill_student):
            p.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            top_tools.addWidget(p)
        top_tools.addStretch()

        self.in_table_search = QLineEdit()
        self.in_table_search.setPlaceholderText("Tìm Mã / Họ tên / Đơn vị / Ghế...")
        self.in_table_search.setClearButtonEnabled(True)
        self.in_table_search.setMaximumWidth(230)
        self.in_table_search.textChanged.connect(lambda _: self._reset_page_and_render())
        self.in_table_search.installEventFilter(self)
        top_tools.addWidget(self.in_table_search)
        r_lay.addLayout(top_tools)

        self.tbl = QTableWidget(0, 6)
        self.tbl.setHorizontalHeaderLabels(["Mã CB / MSSV", "Họ và tên", "Đơn vị", "Ghế", "Trạng thái", "Thao tác"])
        style_table(self.tbl, 54)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(0, 120)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(3, 76)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(4, 128)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(5, 140)
        r_lay.addWidget(self.tbl, 1)

        self.empty_tbl = EmptyStateWidget(
            "Chưa có đại biểu nào",
            "Chọn Hội nghị hoặc quét thẻ để bắt đầu điểm danh.",
            icon_name="users",
        )
        self.empty_tbl.hide()
        r_lay.addWidget(self.empty_tbl)

        pg_row = QHBoxLayout()
        self.btn_prev = make_btn("← Trước", "OutlineBtn", lambda: self._set_page(self.page - 1))
        self.btn_prev.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.lbl_page = QLabel("Trang 1 / 1")
        self.lbl_page.setObjectName("Muted")
        self.btn_next = make_btn("Sau →", "OutlineBtn", lambda: self._set_page(self.page + 1))
        self.btn_next.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        pg_row.addWidget(self.btn_prev)
        pg_row.addStretch()
        pg_row.addWidget(self.lbl_page)
        pg_row.addStretch()
        pg_row.addWidget(self.btn_next)
        r_lay.addLayout(pg_row)

        body.addWidget(right_card, 1)
        lay.addLayout(body, 1)

        self._update_pill_styles()
        self._sync_conf_ui()

    def _set_hero_banner(
        self,
        kind: str,
        headline: str,
        person_line: str = "",
        meta_line: str = "",
        seat_code: str = "",
        walkin_person: Optional[dict] = None,
    ) -> None:
        palettes = {
            "success": ("#ECFDF5", "#A7F3D0", "#059669", "#047857", "#065F46", "#047857"),
            "warning": ("#FFFBEB", "#FDE68A", "#D97706", "#B45309", "#92400E", "#B45309"),
            "error": ("#FFF1F2", "#FECDD3", "#DC2626", "#BE123C", "#881337", "#BE123C"),
            "info": ("#F0F9FF", "#BAE6FD", "#0284C7", "#0369A1", "#0C4A6E", "#0369A1"),
            "idle": ("#F8FAFC", "#E2E8F0", "#94A3B8", "#334155", "#0F172A", "#64748B"),
        }
        bg, border, accent, head_fg, stu_fg, meta_fg = palettes.get(kind, palettes["idle"])
        self.hero_banner.setStyleSheet(
            f"QFrame {{ background-color: {bg}; border: 1px solid {border}; "
            f"border-left: 4px solid {accent}; border-radius: 10px; }}"
        )
        self.lbl_hero_headline.setStyleSheet(f"font-size: 15px; font-weight: 800; color: {head_fg}; border: none;")
        self.lbl_hero_headline.setText(headline)
        self.lbl_hero_person.setStyleSheet(f"font-size: 14px; font-weight: 700; color: {stu_fg}; border: none;")
        self.lbl_hero_person.setText(person_line)
        self.lbl_hero_person.setVisible(bool(person_line))
        self.lbl_hero_meta.setStyleSheet(f"font-size: 12px; font-weight: 500; color: {meta_fg}; border: none;")
        self.lbl_hero_meta.setText(meta_line)
        self.lbl_hero_meta.setVisible(bool(meta_line))
        if seat_code:
            self.lbl_hero_seat.setText(f"VỊ TRÍ GHẾ: {seat_code}")
            self.lbl_hero_seat.show()
        else:
            self.lbl_hero_seat.hide()
        self._walkin_person = walkin_person
        self.btn_walkin.setVisible(bool(walkin_person and walkin_person.get("personId") and self.current_conf and self.current_conf.get("status") == "OPEN"))

    def _begin_loading(self) -> None:
        self._loading_count += 1
        self.loading_bar.start()

    def _end_loading(self) -> None:
        self._loading_count = max(0, self._loading_count - 1)
        if self._loading_count == 0:
            self.loading_bar.stop()

    def _install_hid_filter(self) -> None:
        if self._hid_filter_installed or self._cleaned_up:
            return
        app = QApplication.instance()
        if app is not None:
            app.installEventFilter(self)
            self._hid_filter_installed = True

    def _remove_hid_filter(self) -> None:
        if not self._hid_filter_installed:
            return
        app = QApplication.instance()
        if app is not None:
            app.removeEventFilter(self)
        self._hid_filter_installed = False
        self._hid_buf.clear()

    def _stop_kaw_worker(self) -> None:
        worker = self.kaw_worker
        self.kaw_worker = None
        if worker is not None and not sip.isdeleted(worker):
            for sig in (worker.qr_scanned, worker.status_changed, worker.connected_changed):
                try:
                    sig.disconnect()
                except Exception:
                    pass
            retire_thread(worker, wait_ms=1500)
        if not sip.isdeleted(self):
            self.cb_com.setEnabled(True)
            self.cb_baud.setEnabled(True)
            self.btn_kaw.setText("Kết nối KAW COM")

    def cleanup(self) -> None:
        self._cleaned_up = True
        self._remove_hid_filter()
        self._auto_timer.stop()
        self._reload_timer.stop()
        self._stop_kaw_worker()

    def showEvent(self, event) -> None:
        super().showEvent(event)
        if not self._cleaned_up:
            self._install_hid_filter()
            if self.current_conf and self.current_conf.get("status") == "OPEN":
                self._auto_timer.start()
            QTimer.singleShot(0, self.in_unified.setFocus)

    def hideEvent(self, event) -> None:
        self._remove_hid_filter()
        self._auto_timer.stop()
        super().hideEvent(event)

    def eventFilter(self, obj, event) -> bool:
        if event.type() == QEvent.Type.KeyPress and isinstance(event, QKeyEvent):
            if obj is self.in_table_search and event.key() == Qt.Key.Key_Escape:
                if self.in_table_search.text():
                    self.in_table_search.clear()
                self.in_table_search.clearFocus()
                return True
            if self._cleaned_up:
                return False
            win = self.window()
            if (
                not self.isVisible()
                or win is None
                or not win.isActiveWindow()
                or QApplication.activeModalWidget() is not None
                or QApplication.activePopupWidget() is not None
            ):
                return False
            fw = QApplication.focusWidget()
            if isinstance(fw, (QLineEdit, QPlainTextEdit)):
                return False
            target = fw if fw is not None else win
            if obj is not target:
                return False
            if event.modifiers() & (
                Qt.KeyboardModifier.ControlModifier
                | Qt.KeyboardModifier.AltModifier
                | Qt.KeyboardModifier.MetaModifier
            ):
                return False
            now = time.monotonic()
            delta = now - self._hid_last_ts
            if delta > 0.28:
                self._hid_buf.clear()
            self._hid_last_ts = now
            if event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter):
                if len(self._hid_buf) >= 4:
                    scanned = "".join(self._hid_buf).strip()
                    self._hid_buf.clear()
                    if len(scanned) >= 4:
                        if scanned == self._hid_last_payload and (now - self._hid_last_emit_ts) < 2.2:
                            return True
                        self._hid_last_payload = scanned
                        self._hid_last_emit_ts = now
                        self._submit_scan("auto", scanned)
                    return True
                self._hid_buf.clear()
                return False
            txt = event.text()
            if txt and txt.isprintable():
                if not self._hid_buf and txt.isspace():
                    return False
                self._hid_buf.append(txt)
                if isinstance(fw, QComboBox) and len(self._hid_buf) >= 2 and delta <= 0.28:
                    return True
        return False

    def _toggle_sound(self) -> None:
        self.sound_enabled = not self.sound_enabled
        self.btn_sound.setIcon(svg_icon("volume-2" if self.sound_enabled else "volume-x", color="#475569", size=14))

    def _refresh_nfc_badge(self) -> None:
        short = self._last_nfc_text.replace("Đã kết nối NFC: ", "")
        self.badge_nfc_hw.setText(_elide_text(short, 32))
        self.badge_nfc_hw.setToolTip(self._last_nfc_text)
        bg, fg = ("#ECFDF5", "#047857") if self._last_nfc_connected else ("#F1F5F9", "#475569")
        self.badge_nfc_hw.setStyleSheet(
            f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 8px; font-size: 11px; font-weight: 600;"
        )

    def on_nfc_connected(self, connected: bool) -> None:
        self._last_nfc_connected = bool(connected)
        self._refresh_nfc_badge()

    def on_nfc_status(self, text: str) -> None:
        self._last_nfc_text = str(text or "")
        if "Đã kết nối" in self._last_nfc_text:
            self._last_nfc_connected = True
        elif "Chưa phát hiện" in self._last_nfc_text or "Chưa cài đặt" in self._last_nfc_text or "Chỉ thấy khe SAM" in self._last_nfc_text:
            self._last_nfc_connected = False
        self._refresh_nfc_badge()

    def on_nfc_uid(self, uid: str) -> None:
        if self._cleaned_up or not self.isVisible() or QApplication.activeModalWidget() is not None:
            return
        self._submit_scan("nfc", uid)

    def on_qr_data(self, qr: str) -> None:
        if self._cleaned_up or not self.isVisible() or QApplication.activeModalWidget() is not None:
            return
        self._submit_scan("auto", qr)

    def _reload_com_ports(self) -> None:
        cur = self.cb_com.currentData()
        self.cb_com.clear()
        ports = list_com_ports()
        if not ports:
            self.cb_com.addItem("Không có cổng COM", "")
        else:
            for dev, label in ports:
                self.cb_com.addItem(label, dev)
            idx = self.cb_com.findData(cur)
            if idx >= 0:
                self.cb_com.setCurrentIndex(idx)

    def _toggle_kaw(self) -> None:
        if self.kaw_worker and self.kaw_worker.isRunning():
            self._stop_kaw_worker()
            self.badge_kaw_hw.setText("USB HID sẵn sàng • COM đã ngắt")
            self.badge_kaw_hw.setStyleSheet(
                "background-color: #F1F5F9; color: #475569; border-radius: 10px; padding: 2px 8px; font-size: 11px; font-weight: 600;"
            )
            return
        port = self.cb_com.currentData()
        if not port:
            self._reload_com_ports()
            port = self.cb_com.currentData()
        if not port:
            show_toast(self, "Chưa thấy cổng COM. Nếu KAW ở chế độ bàn phím USB, quét trực tiếp mã QR.", "info")
            return
        baud = int(self.cb_baud.currentData() or 115200)
        worker = KawSerialWorker(port, baud, parent=None)
        worker.qr_scanned.connect(self.on_qr_data)
        worker.status_changed.connect(lambda m: (not sip.isdeleted(self)) and self.badge_kaw_hw.setText(_elide_text(m, 32)))
        worker.connected_changed.connect(
            lambda ok: (not sip.isdeleted(self))
            and self.badge_kaw_hw.setStyleSheet(
                f"background-color: {'#ECFDF5' if ok else '#FEF3C7'}; color: {'#047857' if ok else '#B45309'}; border-radius: 10px; padding: 2px 8px; font-size: 11px; font-weight: 600;"
            )
        )
        self.kaw_worker = worker
        self.cb_com.setEnabled(False)
        self.cb_baud.setEnabled(False)
        self.btn_kaw.setText("Ngắt KAW COM")
        worker.start()

    def refresh(self) -> None:
        if self._cleaned_up or sip.isdeleted(self):
            return
        self._conf_seq += 1
        seq = self._conf_seq
        self._begin_loading()

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            self._end_loading()
            if seq != self._conf_seq:
                return
            if not isinstance(res, ApiResult) or not res.ok:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể tải danh sách Hội nghị.", "error")
                return
            self.conferences = res.data.get("data") or []
            cur_id = self.current_conf.get("id") if self.current_conf else None
            chosen = next((c for c in self.conferences if c.get("id") == cur_id), None) if cur_id else None
            if chosen is None:
                chosen = next((c for c in self.conferences if c.get("status") == "OPEN"), None)
            if chosen is None and self.conferences:
                chosen = self.conferences[0]
            self.current_conf = chosen
            self._sync_conf_ui()
            if chosen is not None:
                self._load_participants()
            else:
                self.participants = []
                self._update_kpis_and_render()

        run_async(lambda: self.api.get("/conferences"), _done, self, api=self.api)

    def _on_auto_refresh(self) -> None:
        if (
            self._cleaned_up
            or not self.isVisible()
            or QApplication.activeModalWidget() is not None
            or self._inflight_data
            or not self.current_conf
            or self.current_conf.get("status") != "OPEN"
        ):
            return
        self._load_participants(silent=True)

    def _open_conf_picker(self) -> None:
        cur_id = self.current_conf.get("id") if self.current_conf else None
        dlg = ConferencePickerModal(self.api, cur_id, self)
        try:
            res_code = dlg.exec()
            picked = dlg.selected_conference
        finally:
            dlg.deleteLater()
        if sip.isdeleted(self) or not self.api.session:
            return
        if res_code == QDialog.DialogCode.Accepted and picked:
            self.current_conf = picked
            self.page = 1
            self.filter_mode = "ALL"
            self.in_table_search.clear()
            self._set_hero_banner("idle", "Sẵn sàng điểm danh Hội nghị", "", "Chạm thẻ NFC, quét mã QR hoặc nhập MSSV / Mã CB.")
            self._sync_conf_ui()
            self._load_participants()

    def _sync_conf_ui(self) -> None:
        c = self.current_conf
        has_c = c is not None
        is_admin = bool(self.api.session and self.api.session.is_real_admin)
        self.btn_refresh.setEnabled(has_c)
        self.btn_export.setEnabled(has_c and not self._exporting)
        self.btn_submit_scan.setEnabled(has_c)
        self.btn_toggle_status.setVisible(has_c and is_admin)

        if not c:
            self.lbl_conf_name.setText("Chưa có Hội nghị nào")
            self.badge_conf_code.setText("—")
            self.badge_conf_status.setText("Trống")
            self.lbl_conf_meta.setText("Hãy tạo Hội nghị trên hệ thống Web rồi bấm Làm mới.")
            self._auto_timer.stop()
            return

        st = str(c.get("status") or "")
        is_open = st == "OPEN"
        self.lbl_conf_name.setText(str(c.get("name") or ""))
        self.badge_conf_code.setText(str(c.get("code") or "HN"))
        self.badge_conf_status.setText(vn_label(st))
        bg, fg = ("#ECFDF5", "#047857") if is_open else ("#FEF3C7", "#B45309") if st == "DRAFT" else ("#F1F5F9", "#475569")
        self.badge_conf_status.setStyleSheet(
            f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
        )
        parts = []
        if c.get("location"):
            parts.append(f"Địa điểm: {c['location']}")
        if c.get("eventDate"):
            parts.append(f"Ngày: {fmt_datetime(c['eventDate'])[:10]}")
        self.lbl_conf_meta.setText(" • ".join(parts) if parts else "Hội nghị áp dụng chung cho Cán bộ & Sinh viên")
        self.btn_toggle_status.setText("Đóng Hội nghị" if is_open else "Mở Hội nghị")
        if is_open and self.isVisible():
            self._auto_timer.start()
        else:
            self._auto_timer.stop()

    def _toggle_conf_status(self) -> None:
        c = self.current_conf
        if not c:
            return
        next_st = "CLOSED" if c.get("status") == "OPEN" else "OPEN"
        enc = quote(str(c["id"]), safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, "Đã mở Hội nghị" if next_st == "OPEN" else "Đã đóng Hội nghị", "success")
                self.current_conf["status"] = next_st
                self._sync_conf_ui()
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể đổi trạng thái Hội nghị", "error")

        run_async(lambda: self.api.patch(f"/conferences/{enc}/status", {"status": next_st}), _done, self, api=self.api)

    def _load_participants(self, silent: bool = False) -> None:
        if not self.current_conf:
            return
        cid = str(self.current_conf["id"])
        enc = quote(cid, safe="")
        self._data_seq += 1
        seq = self._data_seq
        self._inflight_data = True
        if not silent:
            self._begin_loading()

        def _done(res) -> None:
            self._inflight_data = False
            if sip.isdeleted(self):
                return
            if not silent:
                self._end_loading()
            if seq != self._data_seq:
                return
            if isinstance(res, ApiResult) and res.ok:
                self.participants = res.data.get("data") or []
                self._update_kpis_and_render()
            elif not silent:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể tải danh sách đại biểu.", "error")

        run_async(lambda: self.api.get(f"/conferences/{enc}/participants"), _done, self, api=self.api)

    def _submit_unified_field(self) -> None:
        val = self.in_unified.text().strip()
        if not val:
            return
        self.in_unified.clear()
        self._submit_scan("auto", val)
        QTimer.singleShot(0, self.in_unified.setFocus)

    def _submit_scan(self, mode: str, value: str) -> None:
        if not value or not self.current_conf:
            if not self.current_conf:
                show_toast(self, "Vui lòng chọn Hội nghị trước khi quét", "warning")
            return
        cid = str(self.current_conf["id"])
        enc = quote(cid, safe="")
        dedup_key = (cid, value.strip().upper())
        if dedup_key in self._pending_scans:
            return
        self._pending_scans.add(dedup_key)

        self._scan_seq += 1
        scan_num = self._scan_seq
        self._set_hero_banner("info", "⏳ Đang kiểm tra...", "", f"Đang xác thực dữ liệu quét #{scan_num}...")

        if mode == "nfc":
            endpoint = f"/conferences/{enc}/scan/nfc"
            payload = {"uid": value, "platform": desktop_platform_code(), "requestId": str(uuid.uuid4())}
        else:
            endpoint = f"/conferences/{enc}/scan/auto"
            payload = {"input": value, "platform": desktop_platform_code(), "requestId": str(uuid.uuid4())}

        def _done(res) -> None:
            self._pending_scans.discard(dedup_key)
            if sip.isdeleted(self):
                return
            if not isinstance(res, ApiResult):
                self._set_hero_banner("error", "✗ Lỗi hệ thống", "", "Không thể xử lý kết quả quét.")
                return

            now_str = datetime.now().strftime("%H:%M:%S")
            status = str(res.data.get("status") or "").upper()
            p = res.data.get("participant") or {}
            p_name = str(p.get("fullName") or "").strip()
            p_code = str(p.get("personCode") or "").strip()
            p_dept = str(p.get("department") or "").strip()
            p_seat = str(p.get("seatCode") or "").strip()
            p_type = p.get("personType") or res.data.get("personType")
            role_tag = "Cán bộ" if _is_staff_type(p_type) else ("Sinh viên" if p_name else "")
            person_line = f"{p_name} [{role_tag}]" if (p_name and role_tag) else p_name
            meta_line = " • ".join(x for x in (p_code, p_dept, now_str, f"#{scan_num}") if x)

            if status == "DUPLICATE":
                if self.sound_enabled:
                    play_beep("warning")
                self._set_hero_banner("warning", f"⚠ {res.message or 'Đã điểm danh trước đó'}", person_line, meta_line, p_seat)
                return

            if status == "PERSON_NOT_REGISTERED_FOR_CONFERENCE":
                if self.sound_enabled:
                    play_beep("warning")
                self._set_hero_banner(
                    "warning",
                    "⚠ Chưa có trong danh sách Hội nghị",
                    person_line,
                    meta_line,
                    "",
                    walkin_person=p if p.get("personId") else None,
                )
                return

            if not res.ok:
                if self.sound_enabled:
                    play_beep("error")
                self._set_hero_banner("error", f"✗ {res.message or 'Không thể điểm danh'}", person_line, meta_line)
                if (
                    mode == "nfc"
                    and status == "NOT_FOUND"
                    and not self._bind_modal_open
                    and self.api.session
                    and self.api.session.is_real_admin
                    and self.api.session.can_manage_attendance
                ):
                    self._prompt_bind_card(value)
                return

            if self.sound_enabled:
                play_beep("success")
            rfid_note = " [Đã cập nhật RFID]" if res.data.get("rfidUpdated") else ""
            self._set_hero_banner("success", f"✓ {res.message or 'Điểm danh thành công'}{rfid_note}", person_line, meta_line, p_seat)
            self._reload_timer.start()

        run_async(lambda: self.api.post(endpoint, payload), _done, self, api=self.api)

    def _add_walkin_and_checkin(self) -> None:
        if not self.current_conf or not self._walkin_person or self._adding_walkin:
            return
        person_id = str(self._walkin_person.get("personId") or "")
        if not person_id:
            return
        self._adding_walkin = True
        self.btn_walkin.setEnabled(False)
        self.btn_walkin.setText("Đang bổ sung & điểm danh...")
        enc = quote(str(self.current_conf["id"]), safe="")
        person_snap = dict(self._walkin_person)

        def _done(res) -> None:
            self._adding_walkin = False
            if sip.isdeleted(self):
                return
            self.btn_walkin.setEnabled(True)
            self.btn_walkin.setText("+ Thêm vào Hội nghị & Điểm danh ngay")
            if isinstance(res, ApiResult) and res.ok:
                if self.sound_enabled:
                    play_beep("success")
                role_tag = "Cán bộ" if _is_staff_type(person_snap.get("personType")) else "Sinh viên"
                self._set_hero_banner(
                    "success",
                    "✓ Đã bổ sung & Điểm danh thành công",
                    f"{person_snap.get('fullName', '')} [{role_tag}]",
                    f"{person_snap.get('personCode', '')} • {person_snap.get('department') or ''}",
                )
                self._reload_timer.start()
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể bổ sung đại biểu", "error")

        run_async(
            lambda: self.api.post(f"/conferences/{enc}/participants", {"studentIds": [person_id], "autoCheckIn": True}),
            _done,
            self,
            api=self.api,
        )

    def _prompt_bind_card(self, uid: str) -> None:
        if self._bind_modal_open or sip.isdeleted(self):
            return
        self._bind_modal_open = True
        dlg = BindRfidModal(self.api, uid, self.set_nfc_override, self)
        try:
            dlg.exec()
            bound_ok = dlg.bound_ok
        finally:
            self._bind_modal_open = False
            if self.set_nfc_override:
                self.set_nfc_override(None)
            dlg.deleteLater()
        if sip.isdeleted(self) or not self.api.session:
            return
        if bound_ok:
            show_toast(self, "Đã gán thẻ thành công, đang tự động điểm danh...", "success")
            self._submit_scan("nfc", uid)

    def _set_filter(self, mode: str) -> None:
        self.filter_mode = mode
        self.page = 1
        self._update_pill_styles()
        self._render_table()

    def _reset_page_and_render(self) -> None:
        self.page = 1
        self._render_table()

    def _set_page(self, p: int) -> None:
        self.page = max(1, p)
        self._render_table()

    def _update_pill_styles(self) -> None:
        mapping = {
            "ALL": self.pill_all,
            "CHECKED": self.pill_checked,
            "PENDING": self.pill_pending,
            "STAFF": self.pill_staff,
            "STUDENT": self.pill_student,
        }
        for key, btn in mapping.items():
            btn.setProperty("active", self.filter_mode == key)
            btn.style().unpolish(btn)
            btn.style().polish(btn)

    def _update_kpis_and_render(self) -> None:
        total = len(self.participants)
        checked = sum(1 for p in self.participants if p.get("checkedInAt"))
        pending = total - checked
        staff_rows = [p for p in self.participants if _is_staff_type((p.get("student") or {}).get("personType"))]
        stu_rows = [p for p in self.participants if not _is_staff_type((p.get("student") or {}).get("personType"))]
        staff_in = sum(1 for p in staff_rows if p.get("checkedInAt"))
        stu_in = sum(1 for p in stu_rows if p.get("checkedInAt"))

        self.kpi_total._value_label.setText(str(total))  # type: ignore[attr-defined]
        self.kpi_checked._value_label.setText(f"{checked}/{total}" if total else "0")  # type: ignore[attr-defined]
        self.kpi_staff._value_label.setText(f"{staff_in} / {len(staff_rows)}")  # type: ignore[attr-defined]
        self.kpi_student._value_label.setText(f"{stu_in} / {len(stu_rows)}")  # type: ignore[attr-defined]

        self.pill_all.setText(f"Tất cả ({total})")
        self.pill_checked.setText(f"Đã ĐD ({checked})")
        self.pill_pending.setText(f"Chưa ĐD ({pending})")
        self.pill_staff.setText(f"Cán bộ ({len(staff_rows)})")
        self.pill_student.setText(f"Sinh viên ({len(stu_rows)})")
        self._render_table()

    def _render_table(self) -> None:
        q = strip_vn_accents(self.in_table_search.text().strip())
        filtered = []
        for p in self.participants:
            is_checked = bool(p.get("checkedInAt"))
            is_staff = _is_staff_type((p.get("student") or {}).get("personType"))
            if self.filter_mode == "CHECKED" and not is_checked:
                continue
            if self.filter_mode == "PENDING" and is_checked:
                continue
            if self.filter_mode == "STAFF" and not is_staff:
                continue
            if self.filter_mode == "STUDENT" and is_staff:
                continue
            if q:
                st = p.get("student") or {}
                hay = strip_vn_accents(
                    f"{p.get('employeeCodeSnapshot') or st.get('studentNo') or ''} "
                    f"{p.get('fullNameSnapshot') or st.get('fullName') or ''} "
                    f"{p.get('departmentSnapshot') or st.get('department') or ''} "
                    f"{p.get('seatCode') or ''}"
                )
                if q not in hay:
                    continue
            filtered.append(p)

        per_page = 30
        total_pages = max(1, (len(filtered) + per_page - 1) // per_page)
        self.page = min(self.page, total_pages)
        start = (self.page - 1) * per_page
        page_rows = filtered[start : start + per_page]

        self.lbl_page.setText(f"Trang {self.page} / {total_pages} ({len(filtered)} đại biểu)")
        self.btn_prev.setEnabled(self.page > 1)
        self.btn_next.setEnabled(self.page < total_pages)

        self.tbl.clearContents()
        self.tbl.setRowCount(0)
        self.tbl.setVisible(len(page_rows) > 0)
        self.empty_tbl.setVisible(len(page_rows) == 0)
        self.tbl.setRowCount(len(page_rows))

        is_open = bool(self.current_conf and self.current_conf.get("status") == "OPEN")
        for i, p in enumerate(page_rows):
            st = p.get("student") or {}
            is_staff = _is_staff_type(st.get("personType"))
            code = str(p.get("employeeCodeSnapshot") or st.get("studentNo") or "")
            name = str(p.get("fullNameSnapshot") or st.get("fullName") or "")
            dept = str(p.get("departmentSnapshot") or st.get("department") or "—")
            pos = str(p.get("positionSnapshot") or (st.get("position") if is_staff else st.get("cohort")) or "")
            seat = str(p.get("seatCode") or "")
            checked_at = p.get("checkedInAt")

            code_item = QTableWidgetItem(code)
            code_item.setFlags(Qt.ItemFlag.ItemIsEnabled | Qt.ItemFlag.ItemIsSelectable)
            self.tbl.setItem(i, 0, code_item)

            name_w = QWidget()
            name_w.setStyleSheet("background: transparent;")
            nl = QVBoxLayout(name_w)
            nl.setContentsMargins(4, 2, 4, 2)
            nl.setSpacing(1)
            l1 = QLabel(name)
            l1.setStyleSheet("font-weight: 600; color: #0F172A; font-size: 12px;")
            l2 = QLabel("Cán bộ / GV" if is_staff else f"Sinh viên{(' • ' + st.get('cohort')) if st.get('cohort') else ''}")
            l2.setStyleSheet(f"color: {'#4338CA' if is_staff else '#0369A1'}; font-size: 11px; font-weight: 600;")
            nl.addWidget(l1)
            nl.addWidget(l2)
            self.tbl.setCellWidget(i, 1, name_w)

            dept_w = QWidget()
            dept_w.setStyleSheet("background: transparent;")
            dl = QVBoxLayout(dept_w)
            dl.setContentsMargins(4, 2, 4, 2)
            dl.setSpacing(1)
            d1 = QLabel(_elide_text(dept, 34))
            d1.setToolTip(dept)
            d1.setStyleSheet("color: #334155; font-size: 12px;")
            dl.addWidget(d1)
            if pos:
                d2 = QLabel(_elide_text(pos, 32))
                d2.setStyleSheet("color: #64748B; font-size: 11px;")
                dl.addWidget(d2)
            self.tbl.setCellWidget(i, 2, dept_w)

            seat_badge = make_badge(seat or "—", "#E0F2FE" if seat else "#F1F5F9", "#1E3A5F" if seat else "#94A3B8")
            self.tbl.setCellWidget(i, 3, wrap_cell_widget(seat_badge))

            if checked_at:
                st_badge = make_badge(f"✓ {fmt_time(checked_at)}", "#ECFDF5", "#047857")
            else:
                st_badge = make_badge("Chưa ĐD", "#F1F5F9", "#64748B")
            self.tbl.setCellWidget(i, 4, wrap_cell_widget(st_badge))

            btns: list[QWidget] = []
            if checked_at:
                b_cancel = make_btn("Hủy", "TableDangerBtn", lambda _=False, item=p: self._cancel_checkin(item))
                b_cancel.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                btns.append(b_cancel)
            elif is_open:
                b_in = make_btn("Điểm danh", "TableSuccessBtn", lambda _=False, item=p: self._manual_checkin(item))
                b_in.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                btns.append(b_in)
            b_seat = make_btn("Ghế", "TableBtn", lambda _=False, item=p: self._edit_seat_dialog(item))
            b_seat.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            btns.append(b_seat)
            self.tbl.setCellWidget(i, 5, wrap_cell_widget(*btns, spacing=4))

    def _manual_checkin(self, p: dict) -> None:
        if not self.current_conf:
            return
        cid = quote(str(self.current_conf["id"]), safe="")
        pid = quote(str(p["id"]), safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if isinstance(res, ApiResult) and res.ok:
                if self.sound_enabled:
                    play_beep("success")
                show_toast(self, f"Đã điểm danh {p.get('fullNameSnapshot') or ''}", "success")
                self._load_participants(silent=True)
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể điểm danh", "error")

        run_async(lambda: self.api.post(f"/conferences/{cid}/participants/{pid}/check-in"), _done, self, api=self.api)

    def _cancel_checkin(self, p: dict) -> None:
        if not self.current_conf:
            return
        if not confirm_dialog(
            self,
            "Hủy điểm danh",
            f"Hủy trạng thái điểm danh của {p.get('fullNameSnapshot') or ''}?",
            confirm_label="Hủy điểm danh",
            cancel_label="Đóng",
            destructive=True,
        ):
            return
        cid = quote(str(self.current_conf["id"]), safe="")
        pid = quote(str(p["id"]), safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, "Đã hủy điểm danh", "info")
                self._load_participants(silent=True)
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể hủy điểm danh", "error")

        run_async(lambda: self.api.delete(f"/conferences/{cid}/participants/{pid}/check-in"), _done, self, api=self.api)

    def _edit_seat_dialog(self, p: dict) -> None:
        if not self.current_conf:
            return
        dlg, lay = make_dialog(self, "Cập nhật vị trí ghế ngồi", 360)
        lbl = QLabel(f"<b>{p.get('fullNameSnapshot') or ''}</b> ({p.get('employeeCodeSnapshot') or ''})")
        lbl.setWordWrap(True)
        lay.addWidget(lbl)
        in_seat = QLineEdit(str(p.get("seatCode") or ""))
        in_seat.setPlaceholderText("VD: A01, B12 (để trống = xóa ghế)")
        lay.addWidget(in_seat)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Lưu ghế", "PrimaryBtn", dlg.accept)
        row.addWidget(btn_ok)
        lay.addLayout(row)
        in_seat.returnPressed.connect(dlg.accept)
        QTimer.singleShot(0, in_seat.setFocus)
        try:
            accepted = dlg.exec() == QDialog.DialogCode.Accepted
            seat_val = in_seat.text().strip().upper()
        finally:
            dlg.deleteLater()
        if not accepted or sip.isdeleted(self):
            return
        cid = quote(str(self.current_conf["id"]), safe="")
        pid = quote(str(p["id"]), safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, f"Đã cập nhật ghế: {seat_val or 'Chưa gán'}", "success")
                self._load_participants(silent=True)
            else:
                show_toast(self, res.message if isinstance(res, ApiResult) else "Không thể cập nhật ghế", "error")

        run_async(
            lambda: self.api.patch(f"/conferences/{cid}/participants/{pid}/seat", {"seatCode": seat_val or None}),
            _done,
            self,
            api=self.api,
        )

    def _export_excel(self) -> None:
        if not self.current_conf or self._exporting:
            return
        cid = quote(str(self.current_conf["id"]), safe="")
        default_name = f"{sanitize_filename(str(self.current_conf.get('code') or self.current_conf.get('name') or ''), 'hoi-nghi')}.xlsx"
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel Hội nghị", default_name, "Excel (*.xlsx)")
        if sip.isdeleted(self) or not self.api.session or not path:
            return
        if not path.lower().endswith(".xlsx"):
            path += ".xlsx"
        self._exporting = True
        self.btn_export.setEnabled(False)
        self.btn_export.setText("Đang xuất...")
        self._begin_loading()

        def _done(pair) -> None:
            if sip.isdeleted(self):
                return
            self._end_loading()
            self._exporting = False
            self.btn_export.setEnabled(self.current_conf is not None)
            self.btn_export.setText("Xuất Excel")
            data_bytes, err_msg = pair if (isinstance(pair, tuple) and len(pair) == 2) else (None, "Lỗi xuất Excel")
            if not data_bytes:
                show_toast(self, err_msg or "Không thể xuất tệp Excel Hội nghị.", "error")
                return
            try:
                save_bytes_file(path, data_bytes)
                show_toast(self, f"Đã lưu tệp Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, friendly_error(exc), "error")

        run_async(lambda: self.api.get_bytes(f"/conferences/{cid}/export.xlsx"), _done, self, api=self.api)
