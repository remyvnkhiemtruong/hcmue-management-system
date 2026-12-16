"""Attendance Management Page — Searchable Session Modal, Adaptive 1/2-Round Cards, ACR1252 NFC, KAW COM & USB HID QR."""

from __future__ import annotations

import html
import re
import time
import uuid
from typing import Callable, Optional
from urllib.parse import quote

from PyQt6 import sip
from PyQt6.QtCore import QEvent, Qt, QTimer, pyqtSignal
from PyQt6.QtGui import QKeyEvent
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPlainTextEdit,
    QPushButton,
    QScrollArea,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import (
    ApiClient,
    desktop_platform_code,
    fmt_datetime,
    fmt_time,
    run_async,
    sanitize_filename,
    save_bytes_file,
    strip_vn_accents,
    vn_label,
)
from .hardware import KawSerialWorker, list_com_ports, play_beep
from .icons import svg_icon
from .theme import (
    EmptyStateWidget,
    LoadingBar,
    make_badge,
    make_btn,
    make_card,
    make_dialog,
    make_kpi_card,
    show_toast,
    style_table,
    wrap_cell_widget,
)

_MSSV_RE = re.compile(r"^\d{2}\.\d{2}\.\d{3}\.\d{3}$|^[0-9]{8,12}$")


def looks_like_qr_payload(text: str) -> bool:
    """Detect whether scanned HID text is a QR/CCCD/VinaID payload vs plain MSSV/NFC UID."""
    s = (text or "").strip()
    if len(s) < 6:
        return False
    if "|" in s or "://" in s or "http" in s.lower() or s.startswith("{"):
        return True
    if "=" in s and len(s) >= 16:
        return True
    if len(s) >= 24:
        return True
    return False


class _RoundCard(QFrame):
    clicked = pyqtSignal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.pos()):
            self.clicked.emit()
        super().mouseReleaseEvent(event)


class BindRfidModal(QDialog):
    """Lookup student by MSSV first, confirm details, then bind/replace RFID card."""

    def __init__(self, api: ApiClient, uid: str, set_nfc_override=None, parent=None):
        super().__init__(parent)
        self.api = api
        self.uid = uid
        self.set_nfc_override = set_nfc_override
        self.bound_ok = False
        self._found_student: Optional[dict] = None

        self.setWindowTitle("Gán / Thay thẻ NFC chưa có trong hệ thống")
        self.setMinimumWidth(480)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 18, 20, 18)
        lay.setSpacing(12)

        alert = QFrame()
        alert.setObjectName("AlertWarning")
        al = QVBoxLayout(alert)
        al.setContentsMargins(12, 10, 12, 10)
        al_lbl = QLabel(
            f"Thẻ NFC <b>{html.escape(uid)}</b> chưa được liên kết với sinh viên nào.\n"
            f"Tra cứu sinh viên theo MSSV để kiểm tra trước khi gán thẻ và điểm danh ngay."
        )
        al_lbl.setWordWrap(True)
        al_lbl.setStyleSheet("color: #92400E; font-size: 12.5px;")
        al.addWidget(al_lbl)
        lay.addWidget(alert)

        srow = QHBoxLayout()
        self.in_mssv = QLineEdit()
        self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 50.01.104.001)...")
        self.in_mssv.returnPressed.connect(self._lookup_student)
        self.btn_lookup = make_btn("Tra cứu SV", "OutlineBtn", self._lookup_student, icon_name="search")
        srow.addWidget(self.in_mssv, 1)
        srow.addWidget(self.btn_lookup)
        lay.addLayout(srow)

        self.preview_card, prev_lay = make_card(12, soft=True)
        self.lbl_preview = QLabel("Nhập MSSV và bấm 'Tra cứu SV' để xác nhận đúng sinh viên.")
        self.lbl_preview.setWordWrap(True)
        self.lbl_preview.setObjectName("Muted")
        prev_lay.addWidget(self.lbl_preview)
        lay.addWidget(self.preview_card)

        brow = QHBoxLayout()
        brow.addStretch()
        brow.addWidget(make_btn("Hủy", "OutlineBtn", self.reject))
        self.btn_bind = make_btn("Xác nhận gán thẻ & Điểm danh", "PrimaryBtn", self._bind_card, icon_name="credit-card")
        self.btn_bind.setEnabled(False)
        brow.addWidget(self.btn_bind)
        lay.addLayout(brow)

        if self.set_nfc_override:
            self.set_nfc_override(lambda _new_uid: None)

    def _release_nfc(self) -> None:
        if self.set_nfc_override:
            self.set_nfc_override(None)

    def done(self, result: int) -> None:
        self._release_nfc()
        super().done(result)

    def closeEvent(self, event) -> None:
        self._release_nfc()
        super().closeEvent(event)

    def _lookup_student(self) -> None:
        mssv = self.in_mssv.text().strip()
        if not mssv:
            show_toast(self, "Vui lòng nhập MSSV cần tra cứu", "warning")
            return
        self.btn_lookup.setEnabled(False)
        self.btn_bind.setEnabled(False)
        self._found_student = None
        enc = quote(mssv, safe="")

        def _done(res):
            self.btn_lookup.setEnabled(True)
            if not res.ok:
                self.lbl_preview.setText(f"<span style='color:#BE123C'><b>Không tìm thấy:</b> {html.escape(res.message)}</span>")
                return
            st = res.data.get("data") or {}
            self._found_student = st
            old_rfid = str(st.get("rfid") or "")
            warn_html = (
                f"<br><span style='color:#B45309'><b>Lưu ý:</b> Sinh viên đang có thẻ <code>{html.escape(old_rfid)}</code> — thao tác này sẽ thay thế bằng thẻ mới!</span>"
                if old_rfid
                else "<br><span style='color:#047857'>Sinh viên chưa có thẻ RFID — sẽ gán mới.</span>"
            )
            self.lbl_preview.setText(
                f"<b>{html.escape(str(st.get('fullName') or ''))}</b> ({html.escape(str(st.get('studentNo') or ''))})"
                f"<br>Đơn vị: {html.escape(str(st.get('department') or '—'))} • Khóa: {html.escape(str(st.get('cohort') or '—'))}"
                f"{warn_html}"
            )
            self.btn_bind.setText("Thay thẻ & Điểm danh" if old_rfid else "Gán thẻ & Điểm danh")
            self.btn_bind.setEnabled(True)

        run_async(lambda: self.api.get(f"/students/{enc}"), _done, self)

    def _bind_card(self) -> None:
        if not self._found_student:
            return
        sno = str(self._found_student.get("studentNo") or "")
        enc = quote(sno, safe="")
        self.btn_bind.setEnabled(False)

        def _done(res):
            self.btn_bind.setEnabled(True)
            if res.ok:
                self.bound_ok = True
                self.accept()
            else:
                show_toast(self, res.message, "error")

        run_async(
            lambda: self.api.patch(f"/students/{enc}/rfid", {"rfid": self.uid, "reason": "Gán thẻ khi điểm danh Desktop"}),
            _done,
            self,
        )


class SessionPickerModal(QDialog):
    """Searchable Session Modal with diacritic-insensitive search, status filter, archive/delete, and quick-create."""

    def __init__(self, api: ApiClient, current_id: Optional[str], on_create_cb: Callable[[], None], parent=None):
        super().__init__(parent)
        self.api = api
        self.current_id = current_id
        self.on_create_cb = on_create_cb
        self.sessions: list[dict] = []
        self.selected_session: Optional[dict] = None
        self.list_mutated = False

        self.setWindowTitle("Chọn buổi điểm danh")
        self.resize(740, 540)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        top = QHBoxLayout()
        top.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm buổi điểm danh (không cần dấu)...")
        self.in_search.textChanged.connect(lambda _: self._render())

        self.cb_status = QComboBox()
        self.cb_status.addItem("Tất cả trạng thái", "")
        self.cb_status.addItem("Đang mở", "OPEN")
        self.cb_status.addItem("Đã kết thúc", "CLOSED")
        self.cb_status.currentIndexChanged.connect(lambda _: self._render())

        self.cb_archived = QCheckBox("Hiện đã lưu trữ")
        self.cb_archived.toggled.connect(lambda _: self._load())

        top.addWidget(self.in_search, 1)
        top.addWidget(self.cb_status)
        top.addWidget(self.cb_archived)
        top.addWidget(make_btn("Tạo buổi mới", "PrimaryBtn", self._quick_create, icon_name="plus"))
        lay.addLayout(top)

        self.tbl = QTableWidget(0, 5)
        self.tbl.setHorizontalHeaderLabels(["Tên buổi điểm danh", "Chế độ", "Lượt quét", "Trạng thái", "Thao tác"])
        style_table(self.tbl, 46)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(4, 155)
        self.tbl.cellDoubleClicked.connect(self._on_dbl_click)
        lay.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget(
            "Không tìm thấy buổi điểm danh",
            "Bấm 'Tạo buổi mới' để mở buổi điểm danh.",
            icon_name="calendar-check",
        )
        self.empty.hide()
        lay.addWidget(self.empty)

        brow = QHBoxLayout()
        brow.addStretch()
        brow.addWidget(make_btn("Đóng", "OutlineBtn", self.reject))
        lay.addLayout(brow)

        self._filtered: list[dict] = []
        self._load()

    def _load(self) -> None:
        self.loading_bar.start()
        params = {"includeArchived": "true"} if self.cb_archived.isChecked() else {}

        def _done(res):
            self.loading_bar.stop()
            if res.ok:
                self.sessions = res.data.get("data") or []
                self._render()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.get("/attendance/sessions", params), _done, self)

    def _render(self) -> None:
        q = strip_vn_accents(self.in_search.text().strip())
        st_filter = self.cb_status.currentData() or ""
        rows = []
        for s in self.sessions:
            if st_filter and str(s.get("status") or "") != st_filter:
                continue
            if q:
                hay = strip_vn_accents(
                    f"{s.get('name', '')} {s.get('location', '')} {(s.get('activity') or {}).get('name', '')}"
                )
                if q not in hay:
                    continue
            rows.append(s)

        self._filtered = rows
        self.tbl.setVisible(len(rows) > 0)
        self.empty.setVisible(len(rows) == 0)
        self.tbl.setRowCount(len(rows))

        for i, s in enumerate(rows):
            sid = s["id"]
            st = str(s.get("status") or "")
            cnt = int((s.get("_count") or {}).get("attendanceRecords", 0))
            is_cur = sid == self.current_id

            title_w = QWidget()
            tl = QVBoxLayout(title_w)
            tl.setContentsMargins(4, 2, 4, 2)
            tl.setSpacing(1)
            t1 = QLabel(f"{'● ' if is_cur else ''}{s.get('name') or ''}")
            t1.setStyleSheet(f"font-weight: {'700' if is_cur else '600'}; color: {'#1E3A5F' if is_cur else '#0F172A'}; font-size: 12.5px;")
            sub_parts = [fmt_datetime(s.get("createdAt"))]
            if s.get("location"):
                sub_parts.append(str(s["location"]))
            t2 = QLabel(" • ".join(sub_parts))
            t2.setStyleSheet("color: #64748B; font-size: 11px;")
            tl.addWidget(t1)
            tl.addWidget(t2)
            self.tbl.setCellWidget(i, 0, title_w)

            self.tbl.setCellWidget(i, 1, wrap_cell_widget(make_badge(vn_label(s.get("sessionType")), "#F1F5F9", "#334155")))
            self.tbl.setCellWidget(i, 2, wrap_cell_widget(make_badge(f"{cnt} lượt", "#E0F2FE", "#1E3A5F")))
            bg, fg = (
                ("#ECFDF5", "#047857")
                if st == "OPEN"
                else ("#FEF3C7", "#B45309")
                if st == "PAUSED"
                else ("#F1F5F9", "#475569")
            )
            self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(st), bg, fg)))

            btn_pick = make_btn("Chọn", "TableSuccessBtn" if is_cur else "TableBtn", lambda _=False, item=s: self._pick(item))
            row_btns: list[QWidget] = [btn_pick]
            if self.api.session and self.api.session.is_real_admin:
                row_btns.append(
                    make_btn(
                        "Lưu trữ" if cnt > 0 else "Xóa",
                        "TableDangerBtn",
                        lambda _=False, item=s: self._delete_item(item),
                    )
                )
            self.tbl.setCellWidget(i, 4, wrap_cell_widget(*row_btns, spacing=5))

    def _on_dbl_click(self, row: int, _col: int) -> None:
        if 0 <= row < len(self._filtered):
            self._pick(self._filtered[row])

    def _pick(self, item: dict) -> None:
        self.selected_session = item
        self.accept()

    def _quick_create(self) -> None:
        self.reject()
        self.on_create_cb()

    def _delete_item(self, item: dict) -> None:
        cnt = int((item.get("_count") or {}).get("attendanceRecords", 0))
        msg = (
            f"Buổi '{item.get('name')}' đã có {cnt} lượt điểm danh nên sẽ được chuyển sang Lưu trữ. Tiếp tục?"
            if cnt > 0
            else f"Xóa vĩnh viễn buổi điểm danh '{item.get('name')}'?"
        )
        if QMessageBox.question(self, "Xác nhận", msg) != QMessageBox.StandardButton.Yes:
            return

        def _done(res):
            if res.ok:
                self.list_mutated = True
                show_toast(self, res.message, "success")
                self._load()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.delete(f"/attendance/sessions/{item['id']}"), _done, self)


class AttendancePage(QWidget):
    """Exact 2-column native mirror of Web AttendanceDetailPage + ACR1252 NFC & KAW COM/USB HID QR."""

    def __init__(self, api: ApiClient, set_nfc_override=None):
        super().__init__()
        self.api = api
        self.set_nfc_override = set_nfc_override
        self.sessions: list[dict] = []
        self.current_session: Optional[dict] = None
        self.selected_round_id: Optional[str] = None
        self.summary_rows: list[dict] = []
        self.raw_records: list[dict] = []
        self.raw_total = 0
        self.raw_total_pages = 1
        self.filter_mode = "ALL"
        self.page = 1
        self.right_tab_idx = 0
        self.sound_enabled = True
        self.kaw_worker: Optional[KawSerialWorker] = None

        # USB HID Keyboard-Wedge scanner buffer
        self._hid_buf: list[str] = []
        self._hid_last_ts = 0.0
        self._hid_filter_installed = False

        # 15s auto-refresh timer while session is OPEN
        self._auto_timer = QTimer(self)
        self._auto_timer.setInterval(15000)
        self._auto_timer.timeout.connect(self._on_auto_refresh)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 12, 18, 14)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        # Clean Session Header Card
        hdr_card, hdr_lay = make_card(12)
        hdr_row = QHBoxLayout()
        hdr_row.setSpacing(10)

        title_col = QVBoxLayout()
        title_col.setSpacing(4)
        t_top = QHBoxLayout()
        t_top.setSpacing(8)
        self.lbl_sess_name = QLabel("Chưa chọn buổi điểm danh")
        self.lbl_sess_name.setObjectName("PageTitle")
        self.lbl_sess_name.setWordWrap(True)
        self.badge_sess_status = make_badge("—", "#F1F5F9", "#475569")
        self.badge_sess_mode = make_badge("—", "#E0F2FE", "#1E3A5F")
        t_top.addWidget(self.lbl_sess_name)
        t_top.addWidget(self.badge_sess_status)
        t_top.addWidget(self.badge_sess_mode)
        t_top.addStretch()

        self.lbl_sess_meta = QLabel("Chọn buổi điểm danh hoặc tạo buổi mới để bắt đầu quét NFC / QR / MSSV.")
        self.lbl_sess_meta.setObjectName("Muted")
        title_col.addLayout(t_top)
        title_col.addWidget(self.lbl_sess_meta)
        hdr_row.addLayout(title_col, 1)

        # Action Buttons
        self.btn_pick_session = make_btn("Chọn buổi", "OutlineBtn", self._open_session_picker, icon_name="calendar-check")
        self.btn_create_session = make_btn("Tạo buổi", "PrimaryBtn", self._create_session_dialog, icon_name="plus")
        self.btn_edit_session = make_btn("Sửa", "OutlineBtn", self._edit_session_dialog, icon_name="edit")
        self.btn_toggle_status = make_btn("Đóng buổi", "OutlineBtn", self._toggle_session_status)
        self.btn_approve_vol = make_btn("Duyệt ngày TN (đủ Vào & Ra)", "SuccessBtn", self._approve_completed_volunteer, icon_name="award")
        self.btn_approve_vol.hide()
        self.btn_sound = make_btn("", "OutlineBtn", self._toggle_sound, icon_name="volume-2")
        self.btn_sound.setToolTip("Bật / Tắt âm thanh phản hồi khi quét")
        self.btn_refresh = make_btn("", "OutlineBtn", self._load_session_data, icon_name="refresh-cw")
        self.btn_refresh.setToolTip("Làm mới dữ liệu buổi điểm danh")

        for b in (
            self.btn_pick_session,
            self.btn_create_session,
            self.btn_edit_session,
            self.btn_toggle_status,
            self.btn_approve_vol,
            self.btn_sound,
            self.btn_refresh,
        ):
            hdr_row.addWidget(b)
        hdr_lay.addLayout(hdr_row)
        lay.addWidget(hdr_card)

        # KPI Grid (adaptive: 4 cards for 2-round, 2 cards for 1-round)
        self.kpi_grid = QGridLayout()
        self.kpi_grid.setSpacing(10)
        self.kpi_in = make_kpi_card("Đầu ca (Vào)", "0", "", "#0F172A", icon_name="users")
        self.kpi_out = make_kpi_card("Cuối ca (Ra)", "0", "", "#0F172A", icon_name="check-circle")
        self.kpi_done = make_kpi_card("Đủ Đầu & Cuối ca", "0", "", "#047857", icon_name="award")
        self.kpi_miss = make_kpi_card("Chưa điểm danh ra", "0", "", "#D97706", icon_name="alert-circle")
        self.kpi_grid.addWidget(self.kpi_in, 0, 0)
        self.kpi_grid.addWidget(self.kpi_out, 0, 1)
        self.kpi_grid.addWidget(self.kpi_done, 0, 2)
        self.kpi_grid.addWidget(self.kpi_miss, 0, 3)
        kpi_wrap = QWidget()
        kpi_wrap.setLayout(self.kpi_grid)
        lay.addWidget(kpi_wrap)

        # Main 2-column body (Left 370px Scan Controls | Right Stretch Table)
        body = QHBoxLayout()
        body.setSpacing(14)

        left_scroll = QScrollArea()
        left_scroll.setWidgetResizable(True)
        left_scroll.setFixedWidth(374)
        left_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        left_wrap = QWidget()
        left_col = QVBoxLayout(left_wrap)
        left_col.setContentsMargins(0, 0, 4, 0)
        left_col.setSpacing(10)

        # Round Cards Card (hidden in 1-round mode)
        self.rounds_card, self.rounds_lay = make_card(12)
        rt = QLabel("Chọn lượt đang quét")
        rt.setObjectName("SectionTitle")
        self.rounds_lay.addWidget(rt)
        self.rounds_box = QVBoxLayout()
        self.rounds_box.setSpacing(8)
        self.rounds_lay.addLayout(self.rounds_box)
        left_col.addWidget(self.rounds_card)

        # Scan Input & Hardware Card
        scard, slay = make_card(12)
        st = QLabel("Quét điểm danh")
        st.setObjectName("SectionTitle")
        slay.addWidget(st)

        self.mode_tabs = QTabWidget()
        self.in_nfc = QLineEdit()
        self.in_nfc.setPlaceholderText("Chạm thẻ ACR1252 hoặc nhập UID...")
        self.in_nfc.returnPressed.connect(lambda: self._submit_scan("nfc", self.in_nfc.text().strip(), self.in_nfc))
        self.in_qr = QLineEdit()
        self.in_qr.setPlaceholderText("Quét mã QR (USB HID / KAW COM)...")
        self.in_qr.returnPressed.connect(lambda: self._submit_scan("qr", self.in_qr.text().strip(), self.in_qr))
        self.in_mssv = QLineEdit()
        self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 50.01.104.001)...")
        self.in_mssv.returnPressed.connect(lambda: self._submit_scan("student-no", self.in_mssv.text().strip(), self.in_mssv))

        for widget, title in [(self.in_nfc, "NFC / RFID"), (self.in_qr, "QR Code"), (self.in_mssv, "MSSV")]:
            w = QWidget()
            wl = QVBoxLayout(w)
            wl.setContentsMargins(0, 8, 0, 4)
            wl.addWidget(widget)
            self.mode_tabs.addTab(w, title)
        slay.addWidget(self.mode_tabs)
        slay.addWidget(make_btn("Xác nhận điểm danh", "PrimaryBtn", self._submit_active_tab, icon_name="check-circle"))

        # Separate Hardware Status Badges: ACR1252 NFC & KAW COM
        hw_sep = QFrame()
        hw_sep.setFixedHeight(1)
        hw_sep.setStyleSheet("background: #E2E8F0;")
        slay.addWidget(hw_sep)

        nfc_row = QHBoxLayout()
        nfc_row.addWidget(QLabel("<b>ACR1252:</b>"))
        self.badge_nfc_hw = make_badge("Đang chờ đầu đọc...", "#F1F5F9", "#475569")
        nfc_row.addWidget(self.badge_nfc_hw, 1)
        slay.addLayout(nfc_row)

        kaw_stat_row = QHBoxLayout()
        kaw_stat_row.addWidget(QLabel("<b>KAW QR:</b>"))
        self.badge_kaw_hw = make_badge("USB HID sẵn sàng • COM chưa nối", "#F1F5F9", "#475569")
        kaw_stat_row.addWidget(self.badge_kaw_hw, 1)
        slay.addLayout(kaw_stat_row)

        com_row1 = QHBoxLayout()
        com_row1.setSpacing(6)
        self.cb_com = QComboBox()
        self.cb_baud = QComboBox()
        self.cb_baud.addItem("115200", 115200)
        self.cb_baud.addItem("9600", 9600)
        self.cb_baud.setFixedWidth(84)
        btn_ref_com = make_btn("", "OutlineBtn", self._reload_com_ports, icon_name="refresh-cw")
        btn_ref_com.setToolTip("Làm mới danh sách cổng COM")
        com_row1.addWidget(self.cb_com, 1)
        com_row1.addWidget(self.cb_baud)
        com_row1.addWidget(btn_ref_com)
        slay.addLayout(com_row1)

        self.btn_kaw = make_btn("Kết nối KAW COM", "OutlineBtn", self._toggle_kaw, icon_name="cpu")
        slay.addWidget(self.btn_kaw)
        self._reload_com_ports()
        left_col.addWidget(scard)

        # Last Scan Result Banner
        res_card, res_lay = make_card(12)
        res_t = QLabel("Kết quả vừa quét")
        res_t.setObjectName("SectionTitle")
        res_lay.addWidget(res_t)
        self.lbl_last_scan = QLabel("Sẵn sàng quét thẻ NFC ACR1252, máy quét QR KAW (USB/COM) hoặc nhập MSSV.")
        self.lbl_last_scan.setWordWrap(True)
        self.lbl_last_scan.setStyleSheet(
            "padding: 11px; border-radius: 9px; background: #F8FAFC; border: 1px solid #E2E8F0; color: #334155; font-size: 12.5px;"
        )
        res_lay.addWidget(self.lbl_last_scan)
        left_col.addWidget(res_card)
        left_col.addStretch()

        left_scroll.setWidget(left_wrap)
        body.addWidget(left_scroll)

        # Right Column: Tabs + Filter Pills + Search + Export + Table + Pagination
        right_card, r_lay = make_card(12)
        top_tools = QHBoxLayout()
        top_tools.setSpacing(8)
        self.btn_tab_sum = make_btn("Tổng hợp (0)", "PillBtn", lambda: self._set_right_tab(0))
        self.btn_tab_sum.setProperty("active", True)
        self.btn_tab_raw = make_btn("Nhật ký lượt quét (0)", "PillBtn", lambda: self._set_right_tab(1))

        self.in_table_search = QLineEdit()
        self.in_table_search.setPlaceholderText("Tìm MSSV / Họ tên / Đơn vị...")
        self.in_table_search.setMaximumWidth(240)
        self.in_table_search.textChanged.connect(self._on_table_search_changed)
        self.in_table_search.returnPressed.connect(self._on_table_search_submit)

        top_tools.addWidget(self.btn_tab_sum)
        top_tools.addWidget(self.btn_tab_raw)
        top_tools.addStretch()
        top_tools.addWidget(self.in_table_search)
        top_tools.addWidget(make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download"))
        r_lay.addLayout(top_tools)

        self.pill_wrap = QWidget()
        pill_row = QHBoxLayout(self.pill_wrap)
        pill_row.setContentsMargins(0, 0, 0, 0)
        pill_row.setSpacing(6)
        self.pill_all = make_btn("Tất cả (0)", "PillBtn", lambda: self._set_filter("ALL"))
        self.pill_done = make_btn("Đủ Đầu & Cuối ca (0)", "PillBtn", lambda: self._set_filter("COMPLETE"))
        self.pill_miss_out = make_btn("Thiếu Cuối ca (0)", "PillBtn", lambda: self._set_filter("MISSING_OUT"))
        self.pill_miss_in = make_btn("Thiếu Đầu ca (0)", "PillBtn", lambda: self._set_filter("MISSING_IN"))
        for p in (self.pill_all, self.pill_done, self.pill_miss_out, self.pill_miss_in):
            pill_row.addWidget(p)
        pill_row.addStretch()
        r_lay.addWidget(self.pill_wrap)

        self.tbl = QTableWidget(0, 6)
        style_table(self.tbl, 48)
        r_lay.addWidget(self.tbl, 1)

        self.empty_tbl = EmptyStateWidget(
            "Chưa có lượt điểm danh nào",
            "Quét thẻ NFC, mã QR hoặc nhập MSSV ở khung bên trái để ghi nhận điểm danh.",
            icon_name="scan-line",
        )
        self.empty_tbl.hide()
        r_lay.addWidget(self.empty_tbl)

        pg_row = QHBoxLayout()
        self.btn_prev = make_btn("← Trước", "OutlineBtn", lambda: self._set_page(self.page - 1))
        self.lbl_page = QLabel("Trang 1 / 1")
        self.lbl_page.setObjectName("Muted")
        self.btn_next = make_btn("Sau →", "OutlineBtn", lambda: self._set_page(self.page + 1))
        pg_row.addWidget(self.btn_prev)
        pg_row.addStretch()
        pg_row.addWidget(self.lbl_page)
        pg_row.addStretch()
        pg_row.addWidget(self.btn_next)
        r_lay.addLayout(pg_row)

        body.addWidget(right_card, 1)
        lay.addLayout(body, 1)

        self._update_pill_styles()

    def _install_hid_filter(self) -> None:
        if self._hid_filter_installed:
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

    def cleanup(self) -> None:
        """Stop hardware threads, HID filter & timers cleanly on logout or app exit."""
        self._remove_hid_filter()
        self._auto_timer.stop()
        if self.kaw_worker and self.kaw_worker.isRunning():
            self.kaw_worker.stop()
            self.kaw_worker.wait(600)
        self.kaw_worker = None

    def showEvent(self, event) -> None:
        super().showEvent(event)
        self._install_hid_filter()
        if self.current_session and self.current_session.get("status") == "OPEN":
            self._auto_timer.start()

    def hideEvent(self, event) -> None:
        self._remove_hid_filter()
        self._auto_timer.stop()
        super().hideEvent(event)

    def eventFilter(self, obj, event) -> bool:
        """Application-wide USB HID keyboard-wedge capture when AttendancePage is active without modal dialogs."""
        if event.type() == QEvent.Type.KeyPress and isinstance(event, QKeyEvent):
            win = self.window()
            if (
                not self.isVisible()
                or win is None
                or not win.isActiveWindow()
                or QApplication.activeModalWidget() is not None
            ):
                return False
            fw = QApplication.focusWidget()
            if isinstance(fw, (QLineEdit, QPlainTextEdit)):
                return False
            # Handle each keystroke only once at the initial target (prevents ancestor propagation duplicates)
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
                if len(self._hid_buf) >= 6:
                    scanned = "".join(self._hid_buf).strip()
                    self._hid_buf.clear()
                    if len(scanned) >= 6:
                        if looks_like_qr_payload(scanned):
                            self.on_qr_data(scanned)
                        elif _MSSV_RE.match(scanned):
                            self.in_mssv.setText(scanned)
                            self._submit_scan("student-no", scanned, self.in_mssv)
                        else:
                            self.on_qr_data(scanned)
                    return True
                self._hid_buf.clear()
                return False
            txt = event.text()
            if txt and txt.isprintable():
                self._hid_buf.append(txt)
                # Consume Spacebar during rapid HID bursts so focused buttons are never clicked mid-QR
                if event.key() == Qt.Key.Key_Space and len(self._hid_buf) >= 2 and delta <= 0.12:
                    return True
        return False

    def _is_single_round(self) -> bool:
        s = self.current_session
        if not s:
            return False
        st = str(s.get("sessionType") or "").upper()
        rounds = s.get("rounds") or []
        return st in ("SINGLE_ROUND", "FREE") or len(rounds) <= 1

    def _toggle_sound(self) -> None:
        self.sound_enabled = not self.sound_enabled
        self.btn_sound.setIcon(svg_icon("volume-2" if self.sound_enabled else "volume-x", color="#475569", size=14))
        show_toast(self, "Đã bật âm thanh phản hồi" if self.sound_enabled else "Đã tắt âm thanh phản hồi", "info")

    def on_nfc_status(self, text: str) -> None:
        connected = "Đã kết nối" in text
        short = text.replace("Đã kết nối NFC: ", "")
        self.badge_nfc_hw.setText(short[:38] + ("…" if len(short) > 38 else ""))
        self.badge_nfc_hw.setToolTip(text)
        bg, fg = ("#ECFDF5", "#047857") if connected else ("#F1F5F9", "#475569")
        self.badge_nfc_hw.setStyleSheet(
            f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
        )

    def on_nfc_uid(self, uid: str) -> None:
        self.in_nfc.setText(uid)
        self._submit_scan("nfc", uid)

    def on_qr_data(self, qr: str) -> None:
        if not self.isVisible() or QApplication.activeModalWidget() is not None:
            return
        self.in_qr.setText(qr)
        self._submit_scan("qr", qr)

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

    def _on_kaw_connected(self, connected: bool) -> None:
        bg, fg = ("#ECFDF5", "#047857") if connected else ("#FEF3C7", "#B45309")
        self.badge_kaw_hw.setStyleSheet(
            f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
        )

    def _on_kaw_status(self, msg: str) -> None:
        self.badge_kaw_hw.setText(msg[:38] + ("…" if len(msg) > 38 else ""))
        self.badge_kaw_hw.setToolTip(msg)

    def _toggle_kaw(self) -> None:
        if self.kaw_worker and self.kaw_worker.isRunning():
            self.kaw_worker.stop()
            self.kaw_worker.wait(600)
            self.kaw_worker = None
            self.btn_kaw.setText("Kết nối KAW COM")
            self.badge_kaw_hw.setText("USB HID sẵn sàng • COM đã ngắt")
            self.badge_kaw_hw.setStyleSheet(
                "background-color: #F1F5F9; color: #475569; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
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
        self.kaw_worker = KawSerialWorker(port, baud, self)
        self.kaw_worker.qr_scanned.connect(self.on_qr_data)
        self.kaw_worker.status_changed.connect(self._on_kaw_status)
        self.kaw_worker.connected_changed.connect(self._on_kaw_connected)
        self.kaw_worker.start()
        self.btn_kaw.setText("Ngắt KAW COM")

    def refresh(self) -> None:
        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            self.sessions = res.data.get("data") or []
            cur_id = self.current_session.get("id") if self.current_session else None
            chosen = None
            if cur_id:
                chosen = next((s for s in self.sessions if s.get("id") == cur_id), None)
            if chosen is None:
                chosen = next((s for s in self.sessions if s.get("status") == "OPEN"), None)
            if chosen is None and self.sessions:
                chosen = self.sessions[0]
            self.current_session = chosen
            self._sync_session_ui()
            self._load_session_data()

        run_async(lambda: self.api.get("/attendance/sessions"), _done, self)

    def _on_auto_refresh(self) -> None:
        if self.isVisible() and self.current_session and self.current_session.get("status") == "OPEN":
            self._load_session_data(silent=True)

    def _open_session_picker(self) -> None:
        cur_id = self.current_session.get("id") if self.current_session else None
        dlg = SessionPickerModal(self.api, cur_id, self._create_session_dialog, self)
        if dlg.exec() == QDialog.DialogCode.Accepted and dlg.selected_session:
            self.current_session = dlg.selected_session
            self.selected_round_id = None
            self.page = 1
            self._sync_session_ui()
            self._load_session_data()
        elif dlg.list_mutated:
            self.refresh()

    def _sync_session_ui(self) -> None:
        s = self.current_session
        has_s = s is not None
        for b in (self.btn_edit_session, self.btn_toggle_status, self.btn_refresh):
            b.setEnabled(has_s)

        if not s:
            self.lbl_sess_name.setText("Chưa có buổi điểm danh nào")
            self.badge_sess_status.setText("Trống")
            self.badge_sess_mode.setText("—")
            self.lbl_sess_meta.setText("Bấm '+ Tạo buổi' để bắt đầu điểm danh.")
            self.btn_approve_vol.hide()
            self.rounds_card.hide()
            self._auto_timer.stop()
            return

        st = str(s.get("status") or "")
        is_open = st == "OPEN"
        self.lbl_sess_name.setText(str(s.get("name") or ""))
        self.badge_sess_status.setText(vn_label(st))
        sbg, sfg = ("#ECFDF5", "#047857") if is_open else ("#F1F5F9", "#475569")
        self.badge_sess_status.setStyleSheet(
            f"background-color: {sbg}; color: {sfg}; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
        )
        self.badge_sess_mode.setText(vn_label(s.get("sessionType")))

        meta_parts = []
        if s.get("location"):
            meta_parts.append(f"Địa điểm: {s['location']}")
        act = s.get("activity") or {}
        if act.get("name"):
            meta_parts.append(f"Hoạt động: {act['name']}")
        if s.get("requireRegistration"):
            meta_parts.append("Yêu cầu đã đăng ký trước")
        self.lbl_sess_meta.setText(" • ".join(meta_parts) if meta_parts else f"Tạo lúc {fmt_datetime(s.get('createdAt'))}")

        self.btn_toggle_status.setText("Đóng buổi" if is_open else "Mở lại buổi")
        self.btn_approve_vol.setVisible(
            bool(s.get("activityId"))
            and bool(self.api.session and self.api.session.is_real_admin and self.api.session.can_volunteer)
        )

        if is_open and self.isVisible():
            self._auto_timer.start()
        else:
            self._auto_timer.stop()

        # Adaptive 1-round vs 2-round UI
        single = self._is_single_round()
        self.kpi_out.setVisible(not single)
        self.kpi_miss.setVisible(not single)
        self.pill_wrap.setVisible(not single and self.right_tab_idx == 0)
        self.rounds_card.setVisible(not single)

        if single:
            self.kpi_in.findChild(QLabel).setText("Đã điểm danh")  # type: ignore[union-attr]
            self.kpi_done.findChild(QLabel).setText("Tổng lượt quét")  # type: ignore[union-attr]
        else:
            self.kpi_in.findChild(QLabel).setText("Đầu ca (Vào)")  # type: ignore[union-attr]
            self.kpi_done.findChild(QLabel).setText("Đủ Đầu & Cuối ca")  # type: ignore[union-attr]

        rounds = s.get("rounds") or []
        if not any(r.get("id") == self.selected_round_id for r in rounds):
            open_r = next((r for r in rounds if r.get("status") == "OPEN"), None)
            self.selected_round_id = (open_r or rounds[0]).get("id") if rounds else None

        self._render_round_cards()

    def _render_round_cards(self) -> None:
        while self.rounds_box.count():
            it = self.rounds_box.takeAt(0)
            if it.widget():
                it.widget().deleteLater()
        s = self.current_session
        if not s or self._is_single_round():
            return
        rounds = s.get("rounds") or []
        for rd in rounds:
            rid = rd.get("id")
            active = rid == self.selected_round_id
            rd_open = rd.get("status") == "OPEN"

            card = _RoundCard()
            card.setStyleSheet(
                f"QFrame {{ background: {'#EFF6FF' if active else '#F8FAFC'}; "
                f"border: {'2px solid #1E3A5F' if active else '1px solid #E2E8F0'}; border-radius: 10px; }}"
            )
            card.clicked.connect(lambda r_id=rid: self._select_round_id(r_id))
            hl = QHBoxLayout(card)
            hl.setContentsMargins(10, 8, 10, 8)
            hl.setSpacing(8)

            vl = QVBoxLayout()
            vl.setSpacing(2)
            rd_label = rd.get("roundName") or f"Lượt {rd.get('roundNumber', '')}"
            t1 = QLabel(f"{'● ' if active else ''}{rd_label}")
            t1.setStyleSheet(f"font-weight: 700; font-size: 12.5px; color: {'#1E3A5F' if active else '#0F172A'}; border: none;")
            t2 = QLabel("Đang chọn để quét" if active else "Nhấp để chuyển lượt quét")
            t2.setStyleSheet("font-size: 11px; color: #64748B; border: none;")
            vl.addWidget(t1)
            vl.addWidget(t2)
            hl.addLayout(vl, 1)

            hl.addWidget(
                make_badge(
                    "Đang mở" if rd_open else "Đã khóa",
                    "#ECFDF5" if rd_open else "#FFF1F2",
                    "#047857" if rd_open else "#BE123C",
                )
            )
            btn_lock = make_btn(
                "Khóa" if rd_open else "Mở",
                "TableDangerBtn" if rd_open else "TableSuccessBtn",
                lambda _=False, r_id=rid, is_o=rd_open: self._toggle_round_lock(r_id, is_o),
            )
            hl.addWidget(btn_lock)
            self.rounds_box.addWidget(card)

    def _select_round_id(self, round_id: str) -> None:
        self.selected_round_id = round_id
        self._render_round_cards()

    def _toggle_round_lock(self, round_id: str, is_currently_open: bool) -> None:
        act = "close" if is_currently_open else "open"

        def _done(res):
            if res.ok:
                show_toast(self, "Đã khóa lượt điểm danh" if is_currently_open else "Đã mở lượt điểm danh", "success")
                self._reload_current_session()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/attendance/rounds/{round_id}/{act}"), _done, self)

    def _reload_current_session(self) -> None:
        if not self.current_session:
            return
        sid = self.current_session["id"]

        def _done(res):
            if res.ok and isinstance(res.data.get("data"), dict):
                self.current_session = res.data["data"]
                self._sync_session_ui()
                self._load_session_data()

        run_async(lambda: self.api.get(f"/attendance/sessions/{sid}"), _done, self)

    def _submit_active_tab(self) -> None:
        idx = self.mode_tabs.currentIndex()
        if idx == 0:
            self._submit_scan("nfc", self.in_nfc.text().strip(), self.in_nfc)
        elif idx == 1:
            self._submit_scan("qr", self.in_qr.text().strip(), self.in_qr)
        else:
            self._submit_scan("student-no", self.in_mssv.text().strip(), self.in_mssv)

    def _submit_scan(
        self,
        mode: str,
        value: str,
        clear_field: Optional[QLineEdit] = None,
        override_round_id: Optional[str] = None,
    ) -> None:
        if not value or not self.current_session:
            if not self.current_session:
                show_toast(self, "Vui lòng chọn hoặc tạo buổi điểm danh trước khi quét", "warning")
            return
        if clear_field:
            clear_field.clear()

        payload: dict = {
            "sessionId": self.current_session["id"],
            "platform": desktop_platform_code(),
            "requestId": str(uuid.uuid4()),
        }
        target_round = override_round_id or self.selected_round_id
        if target_round:
            payload["roundId"] = target_round
        if mode == "nfc":
            payload["uid"] = value
        elif mode == "qr":
            payload["qr"] = value
        else:
            payload["studentNo"] = value

        def _done(res):
            stu = res.data.get("student") or {}
            att = res.data.get("attendance") or {}
            status_code = str(res.data.get("status") or "").upper()
            att_status = str(att.get("status") or "").upper()

            st_line = (
                f"\n{stu.get('fullName', '')} ({stu.get('studentNo', '')}) — {stu.get('department') or '—'}"
                if stu
                else ""
            )

            if res.ok and att_status == "DUPLICATE":
                if self.sound_enabled:
                    play_beep("warning")
                self.lbl_last_scan.setText(f"⚠ {res.message}{st_line}")
                self.lbl_last_scan.setStyleSheet(
                    "padding: 11px; border-radius: 9px; background: #FFFBEB; border: 1px solid #FDE68A; color: #B45309; font-weight: 600;"
                )
                show_toast(self, f"Trùng lượt: {stu.get('fullName') or res.message}", "warning")
                return

            if res.ok:
                if self.sound_enabled:
                    play_beep("success")
                extra = ""
                if status_code in ("RFID_REGISTERED", "RFID_REPLACED") or res.data.get("rfidUpdated"):
                    extra = f"\n[{vn_label(status_code or 'RFID_REGISTERED')}]"
                    show_toast(self, f"{vn_label(status_code or 'RFID_REGISTERED')}: {stu.get('studentNo', '')}", "info")
                self.lbl_last_scan.setText(f"✓ {res.message}{st_line}{extra}")
                self.lbl_last_scan.setStyleSheet(
                    "padding: 11px; border-radius: 9px; background: #ECFDF5; border: 1px solid #A7F3D0; color: #047857; font-weight: 600;"
                )
                self._load_session_data(silent=True)
            else:
                if self.sound_enabled:
                    play_beep("error")
                self.lbl_last_scan.setText(f"✗ {res.message}{st_line}")
                self.lbl_last_scan.setStyleSheet(
                    "padding: 11px; border-radius: 9px; background: #FFF1F2; border: 1px solid #FECDD3; color: #BE123C; font-weight: 600;"
                )
                if (
                    mode == "nfc"
                    and status_code == "NOT_FOUND"
                    and self.api.session
                    and self.api.session.is_real_admin
                ):
                    self._prompt_bind_card(value)

        run_async(lambda: self.api.post(f"/scan/{mode}", payload), _done, self)

    def _prompt_bind_card(self, uid: str) -> None:
        dlg = BindRfidModal(self.api, uid, self.set_nfc_override, self)
        try:
            dlg.exec()
        finally:
            if self.set_nfc_override:
                self.set_nfc_override(None)
        if dlg.bound_ok:
            show_toast(self, "Đã gán thẻ thành công, đang tự động điểm danh...", "success")
            self._submit_scan("nfc", uid)

    def _load_session_data(self, silent: bool = False) -> None:
        if not self.current_session:
            self.summary_rows = []
            self.raw_records = []
            self._render_table()
            return
        sid = self.current_session["id"]
        if not silent:
            self.loading_bar.start()

        q = self.in_table_search.text().strip()
        raw_params: dict = {"page": self.page if self.right_tab_idx == 1 else 1, "limit": 30}
        if q and self.right_tab_idx == 1:
            raw_params["search"] = q

        def _fetch():
            return (
                self.api.get(f"/attendance/sessions/{sid}/summary"),
                self.api.get(f"/attendance/sessions/{sid}/records", raw_params),
            )

        def _done(pair):
            if not silent:
                self.loading_bar.stop()
            r_sum, r_raw = pair
            if r_sum.ok:
                st = r_sum.data.get("stats") or {}
                self.summary_rows = r_sum.data.get("data") or []
                if self._is_single_round():
                    self.kpi_in._value_label.setText(str(st.get("totalStudents", len(self.summary_rows))))  # type: ignore[attr-defined]
                else:
                    self.kpi_in._value_label.setText(str(st.get("checkedInCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_out._value_label.setText(str(st.get("checkedOutCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_done._value_label.setText(str(st.get("completedCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_miss._value_label.setText(str(st.get("missingCheckOutCount", 0)))  # type: ignore[attr-defined]

            if r_raw.ok:
                self.raw_records = r_raw.data.get("data") or []
                pg = r_raw.data.get("pagination") or {}
                self.raw_total = int(pg.get("total", len(self.raw_records)))
                self.raw_total_pages = max(1, int(pg.get("totalPages", 1)))
                if self._is_single_round():
                    self.kpi_done._value_label.setText(str(self.raw_total))  # type: ignore[attr-defined]

            # Update tab & filter pill counts
            c_all = len(self.summary_rows)
            c_done = sum(1 for r in self.summary_rows if r.get("status") == "COMPLETED")
            c_miss_out = sum(1 for r in self.summary_rows if r.get("status") == "MISSING_CHECK_OUT")
            c_miss_in = sum(1 for r in self.summary_rows if r.get("status") == "MISSING_CHECK_IN")

            self.btn_tab_sum.setText(f"Tổng hợp ({c_all})")
            self.btn_tab_raw.setText(f"Nhật ký lượt quét ({self.raw_total})")
            self.pill_all.setText(f"Tất cả ({c_all})")
            self.pill_done.setText(f"Đủ Đầu & Cuối ca ({c_done})")
            self.pill_miss_out.setText(f"Thiếu Cuối ca ({c_miss_out})")
            self.pill_miss_in.setText(f"Thiếu Đầu ca ({c_miss_in})")
            self._render_table()

        run_async(_fetch, _done, self)

    def _on_table_search_changed(self, _txt: str) -> None:
        if self.right_tab_idx == 0:
            self.page = 1
            self._render_table()

    def _on_table_search_submit(self) -> None:
        self.page = 1
        if self.right_tab_idx == 1:
            self._load_session_data()
        else:
            self._render_table()

    def _set_right_tab(self, idx: int) -> None:
        self.right_tab_idx = idx
        self.page = 1
        self.btn_tab_sum.setProperty("active", idx == 0)
        self.btn_tab_raw.setProperty("active", idx == 1)
        for b in (self.btn_tab_sum, self.btn_tab_raw):
            b.style().unpolish(b)
            b.style().polish(b)
        self.pill_wrap.setVisible(idx == 0 and not self._is_single_round())
        if idx == 1:
            self._load_session_data()
        else:
            self._render_table()

    def _set_filter(self, mode: str) -> None:
        self.filter_mode = mode
        self.page = 1
        self._update_pill_styles()
        self._render_table()

    def _update_pill_styles(self) -> None:
        for btn, k in (
            (self.pill_all, "ALL"),
            (self.pill_done, "COMPLETE"),
            (self.pill_miss_out, "MISSING_OUT"),
            (self.pill_miss_in, "MISSING_IN"),
        ):
            btn.setProperty("active", self.filter_mode == k)
            btn.style().unpolish(btn)
            btn.style().polish(btn)

    def _set_page(self, p: int) -> None:
        self.page = max(1, p)
        if self.right_tab_idx == 1:
            self.page = min(self.page, self.raw_total_pages)
            self._load_session_data()
        else:
            self._render_table()

    def _make_student_cell(self, full_name: str, student_no: str, dept: str) -> QWidget:
        w = QWidget()
        w.setStyleSheet("background: transparent;")
        vl = QVBoxLayout(w)
        vl.setContentsMargins(6, 3, 6, 3)
        vl.setSpacing(1)
        l1 = QLabel(full_name or "—")
        l1.setStyleSheet("font-weight: 600; font-size: 12.5px; color: #0F172A;")
        l2 = QLabel(f"{student_no} • {dept or '—'}")
        l2.setStyleSheet("font-size: 11px; color: #64748B;")
        vl.addWidget(l1)
        vl.addWidget(l2)
        return w

    def _round_id_by_kind(self, kind: str) -> Optional[str]:
        if not self.current_session:
            return None
        rounds = self.current_session.get("rounds") or []
        for r in rounds:
            if str(r.get("roundType") or "").upper() == kind:
                return r.get("id")
        if kind == "CHECK_IN" and len(rounds) >= 1:
            return rounds[0].get("id")
        if kind == "CHECK_OUT" and len(rounds) >= 2:
            return rounds[1].get("id")
        return None

    def _render_table(self) -> None:
        if self.right_tab_idx == 1:
            # Server-side paginated Raw Scan Logs
            rows = self.raw_records
            self.tbl.setVisible(len(rows) > 0)
            self.empty_tbl.setVisible(len(rows) == 0)
            self.tbl.setColumnCount(6)
            self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Lượt", "Phương thức", "Thời gian", "Thao tác"])
            hdr = self.tbl.horizontalHeader()
            hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
            hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(5, 86)

            self.lbl_page.setText(f"Trang {self.page} / {self.raw_total_pages} ({self.raw_total} lượt)")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.raw_total_pages)

            can_del = bool(self.api.session and self.api.session.is_real_admin)
            start = (self.page - 1) * 30
            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                rd = r.get("round") or {}
                sc = str(r.get("scanType") or "")
                bg, fg = ("#ECFDF5", "#047857") if sc == "NFC" else ("#E0F2FE", "#0369A1") if sc == "QR" else ("#F1F5F9", "#475569")
                self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
                self.tbl.setCellWidget(i, 1, self._make_student_cell(str(stu.get("fullName") or ""), str(stu.get("studentNo") or ""), str(stu.get("department") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(rd.get("roundName") or "—")))
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(sc), bg, fg)))
                self.tbl.setItem(i, 4, QTableWidgetItem(fmt_datetime(r.get("attendanceTime"))))
                if can_del:
                    self.tbl.setCellWidget(
                        i,
                        5,
                        wrap_cell_widget(
                            make_btn("Xóa", "TableDangerBtn", lambda _=False, rid=r.get("id"): self._delete_record(rid))
                        ),
                    )
                else:
                    self.tbl.setCellWidget(i, 5, wrap_cell_widget(make_badge("—", "#F8FAFC", "#94A3B8")))
            return

        # Summary Table (client-side diacritic-insensitive filter + pagination)
        q = strip_vn_accents(self.in_table_search.text().strip())
        single = self._is_single_round()
        rows = []
        for r in self.summary_rows:
            st = str(r.get("status") or "")
            if not single:
                if self.filter_mode == "COMPLETE" and st != "COMPLETED":
                    continue
                if self.filter_mode == "MISSING_OUT" and st != "MISSING_CHECK_OUT":
                    continue
                if self.filter_mode == "MISSING_IN" and st != "MISSING_CHECK_IN":
                    continue
            if q:
                hay = strip_vn_accents(f"{r.get('fullName', '')} {r.get('studentNo', '')} {r.get('department', '')}")
                if q not in hay:
                    continue
            rows.append(r)

        self.tbl.setVisible(len(rows) > 0)
        self.empty_tbl.setVisible(len(rows) == 0)

        page_size = 15
        total_pages = max(1, (len(rows) + page_size - 1) // page_size)
        self.page = min(self.page, total_pages)
        start = (self.page - 1) * page_size
        chunk = rows[start : start + page_size]
        self.lbl_page.setText(f"Trang {self.page} / {total_pages} ({len(rows)} SV)")
        self.btn_prev.setEnabled(self.page > 1)
        self.btn_next.setEnabled(self.page < total_pages)

        if single:
            self.tbl.setColumnCount(5)
            self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Giờ điểm danh", "Trạng thái", "Thao tác"])
            hdr = self.tbl.horizontalHeader()
            hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
            hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(4, 90)
            can_del = bool(self.api.session and self.api.session.is_real_admin)
            self.tbl.setRowCount(len(chunk))
            for i, r in enumerate(chunk):
                self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
                self.tbl.setCellWidget(i, 1, self._make_student_cell(str(r.get("fullName") or ""), str(r.get("studentNo") or ""), str(r.get("department") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(fmt_time(r.get("checkInTime"))))
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge("Đã điểm danh", "#ECFDF5", "#047857")))
                rid = r.get("checkInRecordId")
                if rid and can_del:
                    self.tbl.setCellWidget(
                        i, 4, wrap_cell_widget(make_btn("Xóa", "TableDangerBtn", lambda _=False, x=rid: self._delete_record(x)))
                    )
                else:
                    self.tbl.setCellWidget(i, 4, wrap_cell_widget(make_badge("—", "#F8FAFC", "#94A3B8")))
            return

        self.tbl.setColumnCount(6)
        self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Đầu ca (Vào)", "Cuối ca (Ra)", "Trạng thái", "Thao tác"])
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(5, 196)

        is_open = bool(self.current_session and self.current_session.get("status") == "OPEN")
        self.tbl.setRowCount(len(chunk))
        for i, r in enumerate(chunk):
            self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
            self.tbl.setCellWidget(i, 1, self._make_student_cell(str(r.get("fullName") or ""), str(r.get("studentNo") or ""), str(r.get("department") or "")))
            self.tbl.setItem(i, 2, QTableWidgetItem(fmt_time(r.get("checkInTime"))))
            self.tbl.setItem(i, 3, QTableWidgetItem(fmt_time(r.get("checkOutTime"))))

            st = str(r.get("status") or "")
            dur = f" ({r.get('durationMinutes')}p)" if r.get("durationMinutes") is not None else ""
            if st == "COMPLETED":
                badge = make_badge(f"Đủ Vào & Ra{dur}", "#ECFDF5", "#047857")
            elif st == "MISSING_CHECK_OUT":
                badge = make_badge("Thiếu Cuối ca (Ra)", "#FEF3C7", "#B45309")
            else:
                badge = make_badge("Thiếu Đầu ca (Vào)", "#FFF1F2", "#BE123C")
            self.tbl.setCellWidget(i, 4, wrap_cell_widget(badge))

            actions: list[QWidget] = []
            sno = str(r.get("studentNo") or "")
            if is_open and st == "MISSING_CHECK_OUT":
                out_rid = self._round_id_by_kind("CHECK_OUT")
                actions.append(
                    make_btn(
                        "Điểm danh ra",
                        "TableSuccessBtn",
                        lambda _=False, s=sno, rd=out_rid: self._submit_scan("student-no", s, override_round_id=rd),
                    )
                )
            elif is_open and st == "MISSING_CHECK_IN":
                in_rid = self._round_id_by_kind("CHECK_IN")
                actions.append(
                    make_btn(
                        "Điểm danh vào",
                        "TableSuccessBtn",
                        lambda _=False, s=sno, rd=in_rid: self._submit_scan("student-no", s, override_round_id=rd),
                    )
                )

            can_del = bool(self.api.session and self.api.session.is_real_admin)
            in_id = r.get("checkInRecordId")
            out_id = r.get("checkOutRecordId")
            if can_del and (in_id or out_id):
                actions.append(
                    make_btn(
                        "Xóa",
                        "TableDangerBtn",
                        lambda _=False, iid=in_id, oid=out_id, fn=str(r.get("fullName") or sno): self._delete_summary_row(iid, oid, fn),
                    )
                )
            self.tbl.setCellWidget(i, 5, wrap_cell_widget(*actions, spacing=5))

    def _delete_summary_row(self, in_id: Optional[str], out_id: Optional[str], name: str) -> None:
        if in_id and out_id:
            box = QMessageBox(self)
            box.setWindowTitle("Chọn lượt điểm danh cần xóa")
            box.setText(f"Sinh viên {name} đã có cả lượt Đầu ca (Vào) và Cuối ca (Ra).\nBạn muốn xóa lượt nào?")
            btn_in = box.addButton("Xóa Đầu ca (Vào)", QMessageBox.ButtonRole.ActionRole)
            btn_out = box.addButton("Xóa Cuối ca (Ra)", QMessageBox.ButtonRole.ActionRole)
            btn_both = box.addButton("Xóa cả hai", QMessageBox.ButtonRole.DestructiveRole)
            box.addButton("Hủy", QMessageBox.ButtonRole.RejectRole)
            box.exec()
            clicked = box.clickedButton()
            if clicked == btn_in:
                self._delete_records_batch([in_id])
            elif clicked == btn_out:
                self._delete_records_batch([out_id])
            elif clicked == btn_both:
                self._delete_records_batch([out_id, in_id])
        else:
            rid = out_id or in_id
            if rid:
                self._delete_record(rid)

    def _delete_records_batch(self, ids: list[str]) -> None:
        def _run():
            last = None
            for rid in ids:
                last = self.api.delete(f"/attendance/records/{rid}")
            return last

        def _done(r):
            if r and r.ok:
                show_toast(self, "Đã xóa lượt điểm danh", "success")
                self._load_session_data()
            elif r:
                show_toast(self, r.message, "error")

        run_async(_run, _done, self)

    def _delete_record(self, rid: str) -> None:
        if QMessageBox.question(self, "Xóa lượt điểm danh", "Xác nhận xóa bản ghi điểm danh này?") != QMessageBox.StandardButton.Yes:
            return
        self._delete_records_batch([rid])

    def _toggle_session_status(self) -> None:
        if not self.current_session:
            return
        sid = self.current_session["id"]
        is_open = self.current_session.get("status") == "OPEN"
        act = "close" if is_open else "reopen"

        def _done(res):
            if res.ok:
                show_toast(self, "Đã kết thúc buổi điểm danh" if is_open else "Đã mở lại buổi điểm danh", "success")
                self._reload_current_session()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/attendance/sessions/{sid}/{act}"), _done, self)

    def _approve_completed_volunteer(self) -> None:
        if not self.current_session or not self.current_session.get("activityId"):
            return
        if (
            QMessageBox.question(
                self,
                "Duyệt ngày tình nguyện",
                "Duyệt và cộng ngày tình nguyện cho tất cả sinh viên đã điểm danh đủ cả Đầu ca (Vào) và Cuối ca (Ra) trong buổi này?",
            )
            != QMessageBox.StandardButton.Yes
        ):
            return
        sid = self.current_session["id"]
        self.btn_approve_vol.setEnabled(False)

        def _done(res):
            self.btn_approve_vol.setEnabled(True)
            if res.ok:
                show_toast(self, res.message, "success")
                self._load_session_data()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/attendance/sessions/{sid}/approve-completed"), _done, self)

    def _create_session_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Tạo buổi điểm danh mới", 480)
        form = QFormLayout()
        form.setSpacing(10)

        in_name = QLineEdit()
        in_name.setPlaceholderText("VD: Điểm danh Kỳ thi Đánh giá năng lực — Sáng 28/05")
        in_loc = QLineEdit()
        in_loc.setPlaceholderText("VD: Cơ sở 280 An Dương Vương (tùy chọn)")

        cb_act = QComboBox()
        cb_act.addItem("-- Không gắn hoạt động tình nguyện --", "")

        cb_mode = QComboBox()
        cb_mode.addItem("Đầu ca & Cuối ca (2 lượt)", "CHECK_IN_OUT")
        cb_mode.addItem("Điểm danh 1 lượt", "SINGLE_ROUND")

        cb_req_reg = QCheckBox("Chỉ cho phép sinh viên đã đăng ký hoạt động điểm danh")

        form.addRow("Tên buổi *:", in_name)
        form.addRow("Địa điểm:", in_loc)
        form.addRow("Gắn hoạt động:", cb_act)
        form.addRow("Chế độ:", cb_mode)
        form.addRow("", cb_req_reg)
        lay.addLayout(form)

        # Populate activities asynchronously (optional)
        if self.api.session and self.api.session.can_create_activity:
            def _got_acts(res):
                if res.ok and not sip.isdeleted(cb_act):
                    for a in (res.data.get("data") or [])[:60]:
                        cb_act.addItem(str(a.get("name") or ""), a.get("id"))

            run_async(lambda: self.api.get("/activities"), _got_acts, dlg, api=self.api)

        def _sync_mode():
            has_act = bool(cb_act.currentData())
            if has_act:
                cb_mode.setCurrentIndex(0)
            cb_mode.setEnabled(not has_act)

        cb_act.currentIndexChanged.connect(lambda _: _sync_mode())

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Tạo buổi điểm danh", "PrimaryBtn", icon_name="plus")

        def _ok():
            if not in_name.text().strip():
                show_toast(dlg, "Vui lòng nhập tên buổi điểm danh", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body: dict = {
                "name": in_name.text().strip(),
                "sessionType": cb_mode.currentData(),
                "requireRegistration": cb_req_reg.isChecked(),
            }
            # IMPORTANT: omit empty location (backend Zod schema has z.string().optional(), not nullable)
            if in_loc.text().strip():
                body["location"] = in_loc.text().strip()
            if cb_act.currentData():
                body["activityId"] = cb_act.currentData()

            def _done(r):
                if r.ok:
                    self.current_session = r.data.get("data")
                    self.selected_round_id = None
                    show_toast(self, "Đã tạo buổi điểm danh mới", "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/attendance/sessions", body), _done, self)

    def _edit_session_dialog(self) -> None:
        s = self.current_session
        if not s:
            return
        dlg, lay = make_dialog(self, "Cập nhật thông tin buổi điểm danh", 460)
        form = QFormLayout()
        form.setSpacing(10)

        in_name = QLineEdit(str(s.get("name") or ""))
        in_loc = QLineEdit(str(s.get("location") or ""))
        in_desc = QPlainTextEdit(str(s.get("description") or ""))
        in_desc.setMaximumHeight(90)
        cb_req = QCheckBox("Yêu cầu sinh viên đã đăng ký hoạt động")
        cb_req.setChecked(bool(s.get("requireRegistration")))

        form.addRow("Tên buổi *:", in_name)
        form.addRow("Địa điểm:", in_loc)
        form.addRow("Mô tả:", in_desc)
        form.addRow("", cb_req)
        lay.addLayout(form)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Lưu thay đổi", "PrimaryBtn", icon_name="check-circle")

        def _ok():
            if not in_name.text().strip():
                show_toast(dlg, "Tên buổi không được để trống", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            sid = s["id"]
            body = {
                "name": in_name.text().strip(),
                "location": in_loc.text().strip() or None,
                "description": in_desc.toPlainText().strip() or None,
                "requireRegistration": cb_req.isChecked(),
            }

            def _done(r):
                if r.ok:
                    show_toast(self, "Đã cập nhật buổi điểm danh", "success")
                    self._reload_current_session()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.patch(f"/attendance/sessions/{sid}", body), _done, self)

    def _export_excel(self) -> None:
        if not self.current_session:
            return
        sid = self.current_session["id"]
        default_name = f"{sanitize_filename(str(self.current_session.get('name') or ''), 'diem-danh')}.xlsx"
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel điểm danh", default_name, "Excel (*.xlsx)")
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể xuất tệp Excel điểm danh", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã lưu: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes(f"/attendance/sessions/{sid}/export"), _done, self)
