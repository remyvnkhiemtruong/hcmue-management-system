"""Attendance Management Page — Searchable Session Modal, Adaptive 1/2-Round Cards, ACR1252 NFC, KAW COM & USB HID QR."""

from __future__ import annotations

import html
import re
import time
import uuid
from datetime import datetime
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
    QScrollArea,
    QSizePolicy,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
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

_MSSV_RE = re.compile(r"^\d{2}\.\d{2}\.\d{3}\.\d{3}$|^[0-9]{10}$")
_HEX_ONLY_RE = re.compile(r"^[0-9A-Fa-f]+$")
_HEX_UID_DELIM_RE = re.compile(r"^[0-9A-Fa-f]{2}(?:[\s:-][0-9A-Fa-f]{2}){3,11}$")


def looks_like_qr_payload(text: str) -> bool:
    """Detect whether scanned text is a QR/CCCD/VinaID payload vs plain MSSV/NFC UID/search text."""
    s = (text or "").strip()
    if len(s) < 6:
        return False
    if _HEX_UID_DELIM_RE.match(s):
        return False
    low = s.lower()
    if "|" in s or "://" in s or "http" in low or s.startswith("{") or "?q=" in low or "&q=" in low:
        return True
    if len(s.split("-")) >= 5:
        return True
    if "=" in s and len(s) >= 16:
        return True
    if len(s) >= 24 and not _HEX_ONLY_RE.match(s) and not any(ch.isspace() for ch in s):
        return True
    return False


def _elide_text(text: str, max_chars: int = 34) -> str:
    s = str(text or "")
    return s if len(s) <= max_chars else (s[: max_chars - 1] + "…")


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
        self._closed = False
        self._lookup_seq = 0
        self._binding = False
        self._found_student: Optional[dict] = None
        self._found_query = ""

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
            f"Thẻ NFC <b>{html.escape(uid)}</b> chưa được liên kết với sinh viên nào.<br>"
            f"Tra cứu sinh viên theo MSSV để kiểm tra trước khi gán thẻ và điểm danh ngay."
        )
        al_lbl.setTextFormat(Qt.TextFormat.RichText)
        al_lbl.setWordWrap(True)
        al_lbl.setStyleSheet("color: #92400E; font-size: 12px;")
        al.addWidget(al_lbl)
        lay.addWidget(alert)

        srow = QHBoxLayout()
        self.in_mssv = QLineEdit()
        self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 50.01.104.001)...")
        self.in_mssv.returnPressed.connect(self._on_enter)
        self.in_mssv.textChanged.connect(self._on_mssv_changed)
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
        QTimer.singleShot(0, self.in_mssv.setFocus)

    def _release_nfc(self) -> None:
        if self.set_nfc_override:
            self.set_nfc_override(None)

    def done(self, result: int) -> None:
        self._closed = True
        self._release_nfc()
        super().done(result)

    def closeEvent(self, event) -> None:
        self._closed = True
        self._release_nfc()
        super().closeEvent(event)

    def _on_mssv_changed(self, _txt: str) -> None:
        self._lookup_seq += 1
        self._found_student = None
        self._found_query = ""
        self.btn_lookup.setEnabled(not self._binding)
        self.btn_bind.setEnabled(False)
        self.btn_bind.setText("Xác nhận gán thẻ & Điểm danh")
        self.lbl_preview.setText("Nhập MSSV và bấm 'Tra cứu SV' để xác nhận đúng sinh viên.")

    def _on_enter(self) -> None:
        if self._binding:
            return
        cur = self.in_mssv.text().strip()
        if self._found_student and cur == self._found_query and self.btn_bind.isEnabled():
            self._bind_card()
        else:
            self._lookup_student()

    def _lookup_student(self) -> None:
        if self._binding or not self.btn_lookup.isEnabled():
            return
        mssv = self.in_mssv.text().strip()
        cleaned = re.sub(r"[\s.]", "", mssv)
        if not mssv or mssv in (".", "..") or mssv.lower() in ("filters", "export") or len(cleaned) < 4:
            show_toast(self, "MSSV không hợp lệ. Vui lòng nhập đúng mã số sinh viên.", "warning")
            return
        self._lookup_seq += 1
        seq = self._lookup_seq
        self.btn_lookup.setEnabled(False)
        self.btn_bind.setEnabled(False)
        self._found_student = None
        self._found_query = ""
        enc = quote(mssv, safe="")

        def _done(res) -> None:
            if self._closed or sip.isdeleted(self) or seq != self._lookup_seq or self.in_mssv.text().strip() != mssv:
                return
            self.btn_lookup.setEnabled(True)
            if not isinstance(res, ApiResult) or not res.ok:
                msg = res.message if isinstance(res, ApiResult) else "Không thể tra cứu sinh viên."
                self.lbl_preview.setText(f"<span style='color:#BE123C'><b>Không tìm thấy:</b> {html.escape(msg)}</span>")
                return
            st = res.data.get("data")
            if not isinstance(st, dict) or not st.get("studentNo"):
                self.lbl_preview.setText("<span style='color:#BE123C'><b>Không tìm thấy sinh viên tương ứng với MSSV này.</b></span>")
                return
            self._found_student = st
            self._found_query = mssv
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

        run_async(lambda: self.api.get(f"/students/{enc}"), _done, self, api=self.api)

    def _bind_card(self) -> None:
        if self._binding or not self.btn_bind.isEnabled() or not self._found_student:
            return
        sno = str(self._found_student.get("studentNo") or "")
        if not sno:
            return
        enc = quote(sno, safe="")
        self._binding = True
        self.in_mssv.setEnabled(False)
        self.btn_lookup.setEnabled(False)
        self.btn_bind.setEnabled(False)
        self.btn_bind.setText("Đang gán thẻ...")

        def _done(res) -> None:
            if self._closed or sip.isdeleted(self):
                return
            self._binding = False
            self.in_mssv.setEnabled(True)
            self.btn_lookup.setEnabled(True)
            self.btn_bind.setEnabled(True)
            if isinstance(res, ApiResult) and res.ok:
                self.bound_ok = True
                self.accept()
            else:
                self.btn_bind.setText("Xác nhận gán thẻ & Điểm danh")
                msg = res.message if isinstance(res, ApiResult) else "Không thể gán thẻ NFC."
                show_toast(self, msg, "error")

        run_async(
            lambda: self.api.patch(
                f"/students/{enc}/rfid",
                {"rfid": self.uid, "reason": "Gán thẻ khi điểm danh trên ứng dụng máy tính"},
            ),
            _done,
            self,
            api=self.api,
        )


class SessionPickerModal(QDialog):
    """Searchable Session Modal with diacritic-insensitive search, status filter, archive/delete, and quick-create."""

    def __init__(self, api: ApiClient, current_id: Optional[str], parent=None):
        super().__init__(parent)
        self.api = api
        self.current_id = current_id
        self.sessions: list[dict] = []
        self.selected_session: Optional[dict] = None
        self.wants_create = False
        self.list_mutated = False
        self._picker_seq = 0
        self._deleting_ids: set[str] = set()

        self.setWindowTitle("Chọn buổi điểm danh")
        self.resize(780, 540)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        top = QHBoxLayout()
        top.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm buổi điểm danh (không cần dấu)...")
        self.in_search.setClearButtonEnabled(True)
        self.in_search.textChanged.connect(lambda _: self._render())
        self.in_search.returnPressed.connect(self._on_search_enter)

        self.cb_status = QComboBox()
        self.cb_status.addItem("Tất cả trạng thái", "")
        self.cb_status.addItem("Đang mở", "OPEN")
        self.cb_status.addItem("Tạm dừng", "PAUSED")
        self.cb_status.addItem("Đã kết thúc", "CLOSED")
        self.cb_status.addItem("Đã lưu trữ", "ARCHIVED")
        self.cb_status.currentIndexChanged.connect(self._on_status_changed)

        self.cb_archived = QCheckBox("Hiện đã lưu trữ")
        self.cb_archived.toggled.connect(lambda _: self._load())

        top.addWidget(self.in_search, 1)
        top.addWidget(self.cb_status)
        top.addWidget(self.cb_archived)
        top.addWidget(make_btn("Tạo buổi mới", "PrimaryBtn", self._quick_create, icon_name="plus"))
        lay.addLayout(top)

        self.tbl = QTableWidget(0, 5)
        self.tbl.setHorizontalHeaderLabels(["Tên buổi điểm danh", "Chế độ", "Lượt quét", "Trạng thái", "Thao tác"])
        style_table(self.tbl, 52)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(1, 138)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(2, 92)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(3, 106)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(4, 150)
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
        QTimer.singleShot(0, self.in_search.setFocus)

    def _on_status_changed(self) -> None:
        if self.cb_status.currentData() == "ARCHIVED" and not self.cb_archived.isChecked():
            self.cb_archived.setChecked(True)
            return
        self._render()

    def _on_search_enter(self) -> None:
        if len(self._filtered) == 1:
            self._pick(self._filtered[0])

    def _load(self) -> None:
        self._picker_seq += 1
        seq = self._picker_seq
        self.loading_bar.start()
        params = {"includeArchived": "true"} if self.cb_archived.isChecked() else {}

        def _done(res) -> None:
            if sip.isdeleted(self) or seq != self._picker_seq:
                return
            self.loading_bar.stop()
            if isinstance(res, ApiResult) and res.ok:
                self.sessions = res.data.get("data") or []
                self._render()
            else:
                msg = res.message if isinstance(res, ApiResult) else "Không thể tải danh sách buổi điểm danh."
                show_toast(self, msg, "error")

        run_async(lambda: self.api.get("/attendance/sessions", params), _done, self, api=self.api)

    def _render(self) -> None:
        q = strip_vn_accents(self.in_search.text().strip())
        st_filter = self.cb_status.currentData() or ""
        rows = []
        for s in self.sessions:
            if st_filter and str(s.get("status") or "") != st_filter:
                continue
            if q:
                hay = strip_vn_accents(
                    f"{s.get('name') or ''} {s.get('location') or ''} {(s.get('activity') or {}).get('name') or ''}"
                )
                if q not in hay:
                    continue
            rows.append(s)

        self._filtered = rows
        scroll_y = self.tbl.verticalScrollBar().value()
        self.tbl.clearContents()
        self.tbl.setRowCount(0)

        self.tbl.setVisible(len(rows) > 0)
        self.empty.setVisible(len(rows) == 0)
        self.tbl.setRowCount(len(rows))

        for i, s in enumerate(rows):
            sid = str(s.get("id") or "")
            st = str(s.get("status") or "")
            cnt = int((s.get("_count") or {}).get("attendanceRecords", 0))
            is_cur = sid == self.current_id

            title_w = QWidget()
            title_w.setStyleSheet("background: transparent;")
            tl = QVBoxLayout(title_w)
            tl.setContentsMargins(4, 2, 4, 2)
            tl.setSpacing(1)
            t1 = QLabel(f"{'● ' if is_cur else ''}{s.get('name') or ''}")
            t1.setStyleSheet(
                f"font-weight: {'700' if is_cur else '600'}; color: {'#1E3A5F' if is_cur else '#0F172A'}; font-size: 12px;"
            )
            sub_parts = [fmt_datetime(s.get("createdAt"))]
            if s.get("location"):
                sub_parts.append(str(s["location"]))
            t2 = QLabel(" • ".join(sub_parts))
            t2.setStyleSheet("color: #64748B; font-size: 11px;")
            tl.addWidget(t1)
            tl.addWidget(t2)
            title_w.setToolTip(f"{s.get('name') or ''}\n{' • '.join(sub_parts)}")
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
            btn_pick.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            row_btns: list[QWidget] = [btn_pick]
            if self.api.session and self.api.session.is_real_admin:
                if not (st == "ARCHIVED" and cnt > 0):
                    btn_del = make_btn(
                        "Lưu trữ" if cnt > 0 else "Xóa",
                        "TableDangerBtn",
                        lambda _=False, item=s: self._delete_item(item),
                    )
                    btn_del.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                    if sid in self._deleting_ids:
                        btn_del.setEnabled(False)
                    row_btns.append(btn_del)
            self.tbl.setCellWidget(i, 4, wrap_cell_widget(*row_btns, spacing=4))

        self.tbl.verticalScrollBar().setValue(scroll_y)

    def _on_dbl_click(self, row: int, _col: int) -> None:
        if 0 <= row < len(self._filtered):
            self._pick(self._filtered[row])

    def _pick(self, item: dict) -> None:
        self.selected_session = item
        self.accept()

    def _quick_create(self) -> None:
        self.wants_create = True
        self.reject()

    def _delete_item(self, item: dict) -> None:
        sid = str(item.get("id") or "")
        if not sid or sid in self._deleting_ids:
            return
        cnt = int((item.get("_count") or {}).get("attendanceRecords", 0))
        msg = (
            f"Buổi '{item.get('name')}' đã có {cnt} lượt điểm danh nên sẽ được chuyển sang Lưu trữ. Tiếp tục?"
            if cnt > 0
            else f"Xóa vĩnh viễn buổi điểm danh '{item.get('name')}'?"
        )
        if not confirm_dialog(
            self,
            "Lưu trữ buổi điểm danh" if cnt > 0 else "Xóa buổi điểm danh",
            msg,
            confirm_label="Lưu trữ" if cnt > 0 else "Xóa buổi",
            cancel_label="Hủy",
            destructive=True,
        ):
            return
        if sip.isdeleted(self) or not self.api.session:
            return

        self._deleting_ids.add(sid)
        self._render()
        enc_id = quote(sid, safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            self._deleting_ids.discard(sid)
            if isinstance(res, ApiResult) and res.ok:
                self.list_mutated = True
                show_toast(self, res.message, "success")
                self._load()
            else:
                msg_err = res.message if isinstance(res, ApiResult) else "Không thể xóa buổi điểm danh."
                show_toast(self, msg_err, "error")
                self._render()

        run_async(lambda: self.api.delete(f"/attendance/sessions/{enc_id}"), _done, self, api=self.api)


class AttendancePage(QWidget):
    """2-column native attendance workstation: ACR1252 NFC, KAW COM/USB HID QR & Manual MSSV."""

    def __init__(self, api: ApiClient, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.api = api
        self.set_nfc_override: Optional[Callable] = (
            parent.set_nfc_override if (parent is not None and hasattr(parent, "set_nfc_override")) else None
        )
        self.sessions: list[dict] = []
        self.current_session: Optional[dict] = None
        self.selected_round_id: Optional[str] = None
        self.summary_rows: list[dict] = []
        self.raw_records: list[dict] = []
        self.session_total_scans = 0
        self.raw_filtered_total = 0
        self.raw_total_pages = 1
        self.filter_mode = "ALL"
        self.page = 1
        self.right_tab_idx = 0
        self.sound_enabled = True
        self.kaw_worker: Optional[KawSerialWorker] = None

        # Concurrency, ordering & lifecycle guards
        self._data_seq = 0
        self._session_seq = 0
        self._scan_seq = 0
        self._inflight_data = False
        self._loading_count = 0
        self._pending_scans: set[tuple[str, str, str]] = set()
        self._bind_modal_open = False
        self._exporting = False
        self._cleaned_up = False
        self._last_render_ctx: tuple[str, int] = ("", -1)
        self._last_nfc_connected = False
        self._last_nfc_text = "Đang chờ đầu đọc..."

        # USB HID Keyboard-Wedge scanner buffer + debounce
        self._hid_buf: list[str] = []
        self._hid_last_ts = 0.0
        self._hid_last_payload = ""
        self._hid_last_emit_ts = 0.0
        self._hid_filter_installed = False

        # Coalesced post-scan reload (400ms) & Tab 1 search debounce (300ms)
        self._reload_timer = QTimer(self)
        self._reload_timer.setSingleShot(True)
        self._reload_timer.setInterval(400)
        self._reload_timer.timeout.connect(lambda: self._load_session_data(silent=True))

        self._search_timer = QTimer(self)
        self._search_timer.setSingleShot(True)
        self._search_timer.setInterval(300)
        self._search_timer.timeout.connect(self._on_debounced_raw_search)

        # 15s auto-refresh timer while session is OPEN
        self._auto_timer = QTimer(self)
        self._auto_timer.setInterval(15000)
        self._auto_timer.timeout.connect(self._on_auto_refresh)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(14, 10, 14, 12)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        # Clean 2-Row Session Header Card (stays compact well below 960px width)
        hdr_card, hdr_lay = make_card(11)
        hdr_lay.setSpacing(7)

        hdr_row1 = QHBoxLayout()
        hdr_row1.setSpacing(8)
        self.lbl_sess_name = QLabel("Chưa chọn buổi điểm danh")
        self.lbl_sess_name.setObjectName("PageTitle")
        self.lbl_sess_name.setWordWrap(True)
        self.lbl_sess_name.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        self.badge_sess_status = make_badge("—", "#F1F5F9", "#475569")
        self.badge_sess_mode = make_badge("—", "#E0F2FE", "#1E3A5F")
        hdr_row1.addWidget(self.lbl_sess_name, 1)
        hdr_row1.addWidget(self.badge_sess_status)
        hdr_row1.addWidget(self.badge_sess_mode)

        self.btn_sound = make_btn("", "OutlineBtn", self._toggle_sound, icon_name="volume-2")
        self.btn_sound.setToolTip("Bật / Tắt âm thanh phản hồi khi quét")
        self.btn_sound.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.btn_refresh = make_btn("", "OutlineBtn", self._load_session_data, icon_name="refresh-cw")
        self.btn_refresh.setToolTip("Làm mới dữ liệu buổi điểm danh")
        self.btn_refresh.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        hdr_row1.addWidget(self.btn_sound)
        hdr_row1.addWidget(self.btn_refresh)
        hdr_lay.addLayout(hdr_row1)

        hdr_row2 = QHBoxLayout()
        hdr_row2.setSpacing(7)
        self.lbl_sess_meta = QLabel("Chọn buổi điểm danh hoặc tạo buổi mới để bắt đầu quét NFC / Mã QR / MSSV.")
        self.lbl_sess_meta.setObjectName("Muted")
        self.lbl_sess_meta.setWordWrap(True)
        hdr_row2.addWidget(self.lbl_sess_meta, 1)

        self.btn_pick_session = make_btn("Chọn buổi", "OutlineBtn", self._open_session_picker, icon_name="calendar-check")
        self.btn_create_session = make_btn("Tạo buổi", "PrimaryBtn", self._create_session_dialog, icon_name="plus")
        self.btn_edit_session = make_btn("Sửa", "OutlineBtn", self._edit_session_dialog, icon_name="edit")
        self.btn_toggle_status = make_btn("Kết thúc buổi", "OutlineBtn", self._toggle_session_status)
        self.btn_approve_vol = make_btn("Duyệt ngày TN", "SuccessBtn", self._approve_completed_volunteer, icon_name="award")
        self.btn_approve_vol.setToolTip("Duyệt và cộng ngày tình nguyện cho sinh viên đủ Vào & Ra")
        self.btn_approve_vol.hide()

        for b in (
            self.btn_pick_session,
            self.btn_create_session,
            self.btn_edit_session,
            self.btn_toggle_status,
            self.btn_approve_vol,
        ):
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            hdr_row2.addWidget(b)
        hdr_lay.addLayout(hdr_row2)
        lay.addWidget(hdr_card)

        # KPI Grid (0 margins for exact horizontal alignment & compact height)
        self.kpi_grid = QGridLayout()
        self.kpi_grid.setContentsMargins(0, 0, 0, 0)
        self.kpi_grid.setSpacing(10)
        self.kpi_in = make_kpi_card("Đầu ca (Vào)", "0", "", "#0F172A", icon_name="users")
        self.kpi_out = make_kpi_card("Cuối ca (Ra)", "0", "", "#0F172A", icon_name="check-circle")
        self.kpi_done = make_kpi_card("Đủ Đầu & Cuối ca", "0", "", "#047857", icon_name="award")
        self.kpi_miss = make_kpi_card("Chưa điểm danh ra", "0", "", "#B45309", icon_name="alert-circle")
        self.kpi_grid.addWidget(self.kpi_in, 0, 0)
        self.kpi_grid.addWidget(self.kpi_out, 0, 1)
        self.kpi_grid.addWidget(self.kpi_done, 0, 2)
        self.kpi_grid.addWidget(self.kpi_miss, 0, 3)
        kpi_wrap = QWidget()
        kpi_wrap.setLayout(self.kpi_grid)
        lay.addWidget(kpi_wrap)

        # Main 2-column body (Left 340px Scan Workstation | Right Stretch Table)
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

        # 1. HERO LIVE SCAN RESULT BANNER — ABOVE THE FOLD AT TOP OF LEFT PANEL
        self.hero_banner = QFrame()
        hero_lay = QVBoxLayout(self.hero_banner)
        hero_lay.setContentsMargins(12, 10, 12, 10)
        hero_lay.setSpacing(3)

        self.lbl_hero_headline = QLabel("Sẵn sàng điểm danh")
        self.lbl_hero_headline.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_headline.setWordWrap(True)
        self.lbl_hero_student = QLabel("")
        self.lbl_hero_student.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_student.setWordWrap(True)
        self.lbl_hero_student.hide()
        self.lbl_hero_meta = QLabel("Chạm thẻ NFC, quét mã QR (USB / KAW COM) hoặc nhập MSSV.")
        self.lbl_hero_meta.setTextFormat(Qt.TextFormat.PlainText)
        self.lbl_hero_meta.setWordWrap(True)

        hero_lay.addWidget(self.lbl_hero_headline)
        hero_lay.addWidget(self.lbl_hero_student)
        hero_lay.addWidget(self.lbl_hero_meta)
        self._set_hero_banner("idle", "Sẵn sàng điểm danh", "", "Chạm thẻ NFC, quét mã QR (USB / KAW COM) hoặc nhập MSSV.")
        left_col.addWidget(self.hero_banner)

        # Optional Closed-Session / Closed-Round Action Notice
        self.notice_banner = QFrame()
        self.notice_banner.setObjectName("AlertWarning")
        nb_lay = QHBoxLayout(self.notice_banner)
        nb_lay.setContentsMargins(10, 8, 10, 8)
        nb_lay.setSpacing(8)
        self.lbl_notice = QLabel("")
        self.lbl_notice.setWordWrap(True)
        self.lbl_notice.setStyleSheet("color: #92400E; font-size: 12px; font-weight: 600;")
        self.btn_notice_action = make_btn("Mở lại", "TableSuccessBtn", self._on_notice_action)
        self.btn_notice_action.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        nb_lay.addWidget(self.lbl_notice, 1)
        nb_lay.addWidget(self.btn_notice_action)
        self.notice_banner.hide()
        self._notice_action_mode = ""
        left_col.addWidget(self.notice_banner)

        # 2. Round Cards Card (hidden in 1-round mode)
        self.rounds_card, self.rounds_lay = make_card(11)
        rt = QLabel("Chọn lượt đang quét")
        rt.setObjectName("SectionTitle")
        self.rounds_lay.addWidget(rt)
        self.rounds_box = QVBoxLayout()
        self.rounds_box.setSpacing(7)
        self.rounds_lay.addLayout(self.rounds_box)
        left_col.addWidget(self.rounds_card)

        # 3. Scan Input & Hardware Card
        scard, slay = make_card(11)
        slay.setSpacing(8)
        st = QLabel("Quét điểm danh")
        st.setObjectName("SectionTitle")
        slay.addWidget(st)

        self.mode_tabs = QTabWidget()
        self.in_nfc = QLineEdit()
        self.in_nfc.setPlaceholderText("Chạm thẻ ACR1252 hoặc nhập UID...")
        self.in_nfc.returnPressed.connect(lambda: self._submit_input("nfc", self.in_nfc))
        self.in_qr = QLineEdit()
        self.in_qr.setPlaceholderText("Quét mã QR (USB HID / KAW COM)...")
        self.in_qr.returnPressed.connect(lambda: self._submit_input("qr", self.in_qr))
        self.in_mssv = QLineEdit()
        self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 50.01.104.001)...")
        self.in_mssv.returnPressed.connect(lambda: self._submit_input("student-no", self.in_mssv))

        for widget, title in [(self.in_nfc, "NFC / RFID"), (self.in_qr, "Mã QR"), (self.in_mssv, "MSSV")]:
            w = QWidget()
            wl = QVBoxLayout(w)
            wl.setContentsMargins(0, 6, 0, 2)
            wl.addWidget(widget)
            self.mode_tabs.addTab(w, title)
        self.mode_tabs.currentChanged.connect(self._on_mode_tab_changed)
        slay.addWidget(self.mode_tabs)

        self.btn_submit_scan = make_btn("Xác nhận điểm danh", "PrimaryBtn", self._submit_active_tab, icon_name="check-circle")
        self.btn_submit_scan.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        slay.addWidget(self.btn_submit_scan)

        # Hardware Status Badges & KAW COM Controls (strictly constrained to fit 332px)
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

        # Right Column: Tabs + Filter Pills + Search + Export + Table + Pagination
        right_card, r_lay = make_card(12)
        top_tools = QHBoxLayout()
        top_tools.setSpacing(6)
        self.btn_tab_sum = make_btn("Tổng hợp (0)", "PillBtn", lambda: self._set_right_tab(0))
        self.btn_tab_sum.setProperty("active", True)
        self.btn_tab_sum.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.btn_tab_raw = make_btn("Nhật ký lượt quét (0)", "PillBtn", lambda: self._set_right_tab(1))
        self.btn_tab_raw.setFocusPolicy(Qt.FocusPolicy.NoFocus)

        self.in_table_search = QLineEdit()
        self.in_table_search.setPlaceholderText("Tìm MSSV / Họ tên / Đơn vị...")
        self.in_table_search.setClearButtonEnabled(True)
        self.in_table_search.setMaximumWidth(230)
        self.in_table_search.textChanged.connect(self._on_table_search_changed)
        self.in_table_search.returnPressed.connect(self._on_table_search_submit)
        self.in_table_search.installEventFilter(self)

        self.btn_export = make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download")
        self.btn_export.setFocusPolicy(Qt.FocusPolicy.NoFocus)

        top_tools.addWidget(self.btn_tab_sum)
        top_tools.addWidget(self.btn_tab_raw)
        top_tools.addStretch()
        top_tools.addWidget(self.in_table_search)
        top_tools.addWidget(self.btn_export)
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
            p.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            pill_row.addWidget(p)
        pill_row.addStretch()
        r_lay.addWidget(self.pill_wrap)

        self.tbl = QTableWidget(0, 6)
        style_table(self.tbl, 54)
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
        self._sync_session_ui()

    def _set_hero_banner(self, kind: str, headline: str, student_line: str = "", meta_line: str = "") -> None:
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
        self.lbl_hero_headline.setStyleSheet(f"font-size: 16px; font-weight: 800; color: {head_fg}; border: none;")
        self.lbl_hero_headline.setText(headline)
        self.lbl_hero_student.setStyleSheet(f"font-size: 14px; font-weight: 700; color: {stu_fg}; border: none;")
        self.lbl_hero_student.setText(student_line)
        self.lbl_hero_student.setVisible(bool(student_line))
        self.lbl_hero_meta.setStyleSheet(f"font-size: 12px; font-weight: 500; color: {meta_fg}; border: none;")
        self.lbl_hero_meta.setText(meta_line)
        self.lbl_hero_meta.setVisible(bool(meta_line))

    def _begin_loading(self) -> None:
        self._loading_count += 1
        self.loading_bar.start()

    def _end_loading(self) -> None:
        self._loading_count = max(0, self._loading_count - 1)
        if self._loading_count == 0:
            self.loading_bar.stop()

    def _reset_session_view_state(self, clear_filters: bool = True) -> None:
        self.summary_rows = []
        self.raw_records = []
        self.session_total_scans = 0
        self.raw_filtered_total = 0
        self.raw_total_pages = 1
        self.page = 1
        self._last_render_ctx = ("", -1)
        if clear_filters:
            self.filter_mode = "ALL"
            self.in_table_search.blockSignals(True)
            self.in_table_search.clear()
            self.in_table_search.blockSignals(False)
            self._update_pill_styles()
        for kpi in (self.kpi_in, self.kpi_out, self.kpi_done, self.kpi_miss):
            kpi._value_label.setText("0")  # type: ignore[attr-defined]
        self.btn_tab_sum.setText("Tổng hợp (0)")
        self.btn_tab_raw.setText("Nhật ký lượt quét (0)")
        self.pill_all.setText("Tất cả (0)")
        self.pill_done.setText("Đủ Đầu & Cuối ca (0)")
        self.pill_miss_out.setText("Thiếu Cuối ca (0)")
        self.pill_miss_in.setText("Thiếu Đầu ca (0)")
        self._set_hero_banner("idle", "Sẵn sàng điểm danh", "", "Chạm thẻ NFC, quét mã QR (USB / KAW COM) hoặc nhập MSSV.")
        self._render_table()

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
        """Stop hardware threads, HID filter & timers cleanly on logout or app exit."""
        self._cleaned_up = True
        self._remove_hid_filter()
        self._auto_timer.stop()
        self._reload_timer.stop()
        self._search_timer.stop()
        self._stop_kaw_worker()

    def showEvent(self, event) -> None:
        super().showEvent(event)
        if not self._cleaned_up:
            self._install_hid_filter()
            if self.current_session and self.current_session.get("status") == "OPEN":
                self._auto_timer.start()

    def hideEvent(self, event) -> None:
        self._remove_hid_filter()
        self._auto_timer.stop()
        super().hideEvent(event)

    def eventFilter(self, obj, event) -> bool:
        """Handle Escape on search box + application-wide USB HID keyboard-wedge capture."""
        if event.type() == QEvent.Type.KeyPress and isinstance(event, QKeyEvent):
            # Escape clears & unfocuses table search box cleanly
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
                        if scanned == self._hid_last_payload and (now - self._hid_last_emit_ts) < 2.2:
                            return True
                        self._hid_last_payload = scanned
                        self._hid_last_emit_ts = now
                        if looks_like_qr_payload(scanned):
                            self.on_qr_data(scanned)
                        elif _MSSV_RE.match(scanned):
                            self._submit_scan("student-no", scanned)
                        else:
                            self.on_qr_data(scanned)
                    return True
                self._hid_buf.clear()
                return False

            txt = event.text()
            if txt and txt.isprintable():
                if not self._hid_buf and txt.isspace():
                    return False
                self._hid_buf.append(txt)
                # Consume rapid printable keys on QComboBox so cb_com/cb_baud never mutate mid-QR
                if isinstance(fw, QComboBox) and len(self._hid_buf) >= 2 and delta <= 0.28:
                    return True
                # Consume Spacebar during active non-empty HID bursts matching 0.28s window
                if (
                    event.key() == Qt.Key.Key_Space
                    and len(self._hid_buf) >= 2
                    and any(not c.isspace() for c in self._hid_buf[:-1])
                    and delta <= 0.28
                ):
                    return True
        return False

    def _is_single_round(self) -> bool:
        s = self.current_session
        if not s:
            return False
        st = str(s.get("sessionType") or "").upper()
        rounds = s.get("rounds") or []
        return st in ("SINGLE_ROUND", "FREE") or len(rounds) <= 1

    def _active_input(self) -> QLineEdit:
        idx = self.mode_tabs.currentIndex()
        return self.in_nfc if idx == 0 else (self.in_qr if idx == 1 else self.in_mssv)

    def _on_mode_tab_changed(self, _idx: int) -> None:
        QTimer.singleShot(0, self._active_input().setFocus)

    def _toggle_sound(self) -> None:
        self.sound_enabled = not self.sound_enabled
        self.btn_sound.setIcon(svg_icon("volume-2" if self.sound_enabled else "volume-x", color="#475569", size=14))
        show_toast(self, "Đã bật âm thanh phản hồi" if self.sound_enabled else "Đã tắt âm thanh phản hồi", "info")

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
        if sip.isdeleted(self):
            return
        bg, fg = ("#ECFDF5", "#047857") if connected else ("#FEF3C7", "#B45309")
        self.badge_kaw_hw.setStyleSheet(
            f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 8px; font-size: 11px; font-weight: 600;"
        )

    def _on_kaw_status(self, msg: str) -> None:
        if sip.isdeleted(self):
            return
        self.badge_kaw_hw.setText(_elide_text(msg, 32))
        self.badge_kaw_hw.setToolTip(msg)

    def _toggle_kaw(self) -> None:
        if self.kaw_worker and self.kaw_worker.isRunning():
            self._stop_kaw_worker()
            self.badge_kaw_hw.setText("USB HID sẵn sàng • COM đã ngắt")
            self.badge_kaw_hw.setToolTip("USB HID sẵn sàng • COM đã ngắt")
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
        worker.status_changed.connect(self._on_kaw_status)
        worker.connected_changed.connect(self._on_kaw_connected)
        self.kaw_worker = worker
        self.cb_com.setEnabled(False)
        self.cb_baud.setEnabled(False)
        self.btn_kaw.setText("Ngắt KAW COM")
        worker.start()

    def refresh(self) -> None:
        if self._cleaned_up or sip.isdeleted(self):
            return
        self._session_seq += 1
        seq = self._session_seq
        self._begin_loading()

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            self._end_loading()
            if seq != self._session_seq:
                return
            if not isinstance(res, ApiResult) or not res.ok:
                msg = res.message if isinstance(res, ApiResult) else "Không thể tải danh sách buổi điểm danh."
                show_toast(self, msg, "error")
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
            changed = (chosen.get("id") if chosen else None) != cur_id
            self.current_session = chosen
            if chosen is None or changed:
                self.selected_round_id = None
                self._reset_session_view_state(clear_filters=True)
            self._sync_session_ui()
            if chosen is not None:
                self._load_session_data()

        run_async(lambda: self.api.get("/attendance/sessions"), _done, self, api=self.api)

    def _on_auto_refresh(self) -> None:
        if (
            self._cleaned_up
            or not self.isVisible()
            or QApplication.activeModalWidget() is not None
            or self._inflight_data
            or not self.current_session
            or self.current_session.get("status") != "OPEN"
        ):
            return
        self._load_session_data(silent=True, sync_session=True)

    def _open_session_picker(self) -> None:
        cur_id = self.current_session.get("id") if self.current_session else None
        dlg = SessionPickerModal(self.api, cur_id, self)
        try:
            res_code = dlg.exec()
            picked = dlg.selected_session
            wants_create = dlg.wants_create
            mutated = dlg.list_mutated
        finally:
            dlg.deleteLater()
        if sip.isdeleted(self) or not self.api.session:
            return
        if wants_create:
            self._create_session_dialog()
            return
        if res_code == QDialog.DialogCode.Accepted and picked:
            self.current_session = picked
            self.selected_round_id = None
            self._reset_session_view_state(clear_filters=True)
            self._sync_session_ui()
            self._load_session_data()
        elif mutated:
            self.refresh()

    def _sync_session_ui(self) -> None:
        s = self.current_session
        has_s = s is not None
        for b in (self.btn_edit_session, self.btn_toggle_status, self.btn_refresh, self.btn_export, self.btn_submit_scan):
            b.setEnabled(has_s and (not self._exporting if b is self.btn_export else True))

        if not s:
            self.lbl_sess_name.setText("Chưa có buổi điểm danh nào")
            self.badge_sess_status.setText("Trống")
            self.badge_sess_status.setStyleSheet(
                "background-color: #F1F5F9; color: #475569; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
            )
            self.badge_sess_mode.setText("—")
            self.lbl_sess_meta.setText("Bấm '+ Tạo buổi' để bắt đầu điểm danh.")
            self.btn_approve_vol.hide()
            self.rounds_card.hide()
            self.notice_banner.hide()
            self._auto_timer.stop()
            return

        st = str(s.get("status") or "")
        is_open = st == "OPEN"
        self.lbl_sess_name.setText(str(s.get("name") or ""))
        self.badge_sess_status.setText(vn_label(st))
        sbg, sfg = (
            ("#ECFDF5", "#047857")
            if is_open
            else ("#FEF3C7", "#B45309")
            if st == "PAUSED"
            else ("#F1F5F9", "#475569")
        )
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

        self.btn_toggle_status.setText("Kết thúc buổi" if is_open else "Mở lại buổi")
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
            self.kpi_in._title_label.setText("Đã điểm danh")  # type: ignore[attr-defined]
            self.kpi_done._title_label.setText("Tổng lượt quét")  # type: ignore[attr-defined]
        else:
            self.kpi_in._title_label.setText("Đầu ca (Vào)")  # type: ignore[attr-defined]
            self.kpi_done._title_label.setText("Đủ Đầu & Cuối ca")  # type: ignore[attr-defined]

        rounds = s.get("rounds") or []
        if not any(r.get("id") == self.selected_round_id for r in rounds):
            open_r = next((r for r in rounds if r.get("status") == "OPEN"), None)
            self.selected_round_id = (open_r or rounds[0]).get("id") if rounds else None

        # Notice banner for closed session OR closed single round
        if not is_open:
            self._notice_action_mode = "REOPEN_SESSION"
            self.lbl_notice.setText(f"Buổi điểm danh hiện đang {vn_label(st).lower()} — không thể quét mới.")
            self.btn_notice_action.setText("Mở lại buổi")
            self.notice_banner.show()
        elif single and rounds and rounds[0].get("status") != "OPEN":
            self._notice_action_mode = "OPEN_SINGLE_ROUND"
            self.lbl_notice.setText("Lượt điểm danh đang bị khóa — mở lại để tiếp tục quét.")
            self.btn_notice_action.setText("Mở lại lượt")
            self.notice_banner.show()
        else:
            self._notice_action_mode = ""
            self.notice_banner.hide()

        self._render_round_cards()

    def _on_notice_action(self) -> None:
        if self._notice_action_mode == "REOPEN_SESSION":
            self._toggle_session_status()
        elif self._notice_action_mode == "OPEN_SINGLE_ROUND" and self.current_session:
            rounds = self.current_session.get("rounds") or []
            if rounds and rounds[0].get("id"):
                self._toggle_round_lock(str(rounds[0]["id"]), False)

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
            rid = str(rd.get("id") or "")
            active = rid == self.selected_round_id
            rd_open = rd.get("status") == "OPEN"

            card = _RoundCard()
            card.setStyleSheet(
                f"QFrame {{ background: {'#EFF6FF' if active else '#F8FAFC'}; "
                f"border: {'2px solid #1E3A5F' if active else '1px solid #E2E8F0'}; border-radius: 10px; }}"
            )
            card.clicked.connect(lambda r_id=rid: self._select_round_id(r_id))
            hl = QHBoxLayout(card)
            hl.setContentsMargins(9, 7, 9, 7)
            hl.setSpacing(6)

            vl = QVBoxLayout()
            vl.setSpacing(1)
            rd_label = rd.get("roundName") or f"Lượt {rd.get('roundNumber', '')}"
            t1 = QLabel(f"{'● ' if active else ''}{rd_label}")
            t1.setStyleSheet(f"font-weight: 700; font-size: 12px; color: {'#1E3A5F' if active else '#0F172A'}; border: none;")
            t2 = QLabel("Đang chọn để quét" if active else "Nhấp để chuyển lượt quét")
            t2.setStyleSheet(f"font-size: 11px; color: {'#475569' if active else '#64748B'}; border: none;")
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
                lambda _=False, r_id=rid, is_o=rd_open, name=rd_label: self._toggle_round_lock(r_id, is_o, str(name)),
            )
            btn_lock.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            hl.addWidget(btn_lock)
            self.rounds_box.addWidget(card)

    def _select_round_id(self, round_id: str) -> None:
        self.selected_round_id = round_id
        self._render_round_cards()

    def _toggle_round_lock(self, round_id: str, is_currently_open: bool, round_name: str = "") -> None:
        if is_currently_open:
            label = f" '{round_name}'" if round_name else ""
            if not confirm_dialog(
                self,
                "Khóa lượt điểm danh",
                f"Xác nhận khóa lượt điểm danh{label}? Sinh viên sẽ không thể quét vào lượt này khi đang khóa.",
                confirm_label="Khóa lượt",
                cancel_label="Hủy",
                destructive=True,
            ):
                return
            if sip.isdeleted(self) or not self.api.session:
                return
        act = "close" if is_currently_open else "open"
        enc_rid = quote(str(round_id), safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, "Đã khóa lượt điểm danh" if is_currently_open else "Đã mở lượt điểm danh", "success")
                if is_currently_open and self.current_session and self.selected_round_id == round_id:
                    other_open = next(
                        (
                            str(r.get("id"))
                            for r in (self.current_session.get("rounds") or [])
                            if str(r.get("id")) != round_id and r.get("status") == "OPEN"
                        ),
                        None,
                    )
                    if other_open:
                        self.selected_round_id = other_open
                self._reload_current_session()
            else:
                msg = res.message if isinstance(res, ApiResult) else "Không thể cập nhật trạng thái lượt."
                show_toast(self, msg, "error")

        run_async(lambda: self.api.post(f"/attendance/rounds/{enc_rid}/{act}"), _done, self, api=self.api)

    def _reload_current_session(self) -> None:
        if not self.current_session:
            return
        sid = str(self.current_session["id"])
        enc_sid = quote(sid, safe="")

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            if not self.current_session or str(self.current_session.get("id")) != sid:
                return
            if isinstance(res, ApiResult) and res.ok and isinstance(res.data.get("data"), dict):
                self.current_session = res.data["data"]
                self._sync_session_ui()
                self._load_session_data()
            elif isinstance(res, ApiResult) and res.code == 404:
                self.refresh()

        run_async(lambda: self.api.get(f"/attendance/sessions/{enc_sid}"), _done, self, api=self.api)

    def _submit_input(self, mode: str, field: QLineEdit) -> None:
        raw = field.text().strip()
        if not raw:
            return
        # Auto-route QR payloads even if scanned while NFC or MSSV tab input has focus
        if mode in ("nfc", "student-no") and looks_like_qr_payload(raw):
            self._submit_scan("qr", raw, clear_field=field)
        else:
            self._submit_scan(mode, raw, clear_field=field)

    def _submit_active_tab(self) -> None:
        idx = self.mode_tabs.currentIndex()
        if idx == 0:
            self._submit_input("nfc", self.in_nfc)
        elif idx == 1:
            self._submit_input("qr", self.in_qr)
        else:
            self._submit_input("student-no", self.in_mssv)
        QTimer.singleShot(0, self._active_input().setFocus)

    def _submit_scan(
        self,
        mode: str,
        value: str,
        clear_field: Optional[QLineEdit] = None,
        override_round_id: Optional[str] = None,
        source_btn: Optional[QWidget] = None,
    ) -> None:
        if not value or not self.current_session:
            if not self.current_session:
                show_toast(self, "Vui lòng chọn hoặc tạo buổi điểm danh trước khi quét", "warning")
            return
        if clear_field is not None:
            clear_field.clear()

        target_round = override_round_id or self.selected_round_id or ""
        dedup_key = (mode, target_round, value)
        if dedup_key in self._pending_scans:
            return
        self._pending_scans.add(dedup_key)

        if source_btn is not None and not sip.isdeleted(source_btn):
            source_btn.setEnabled(False)

        self._scan_seq += 1
        scan_num = self._scan_seq
        self._set_hero_banner("info", "⏳ Đang kiểm tra...", "", f"Đang xác thực dữ liệu quét #{scan_num}...")

        payload: dict = {
            "sessionId": self.current_session["id"],
            "platform": desktop_platform_code(),
            "requestId": str(uuid.uuid4()),
        }
        if target_round:
            payload["roundId"] = target_round
        if mode == "nfc":
            payload["uid"] = value
        elif mode == "qr":
            payload["qr"] = value
        else:
            payload["studentNo"] = value

        def _done(res) -> None:
            self._pending_scans.discard(dedup_key)
            if sip.isdeleted(self):
                return
            if source_btn is not None and not sip.isdeleted(source_btn):
                source_btn.setEnabled(True)
            if not isinstance(res, ApiResult):
                self._set_hero_banner("error", "✗ Lỗi hệ thống", "", "Không thể xử lý kết quả quét.")
                return

            now_str = datetime.now().strftime("%H:%M:%S")
            stu = res.data.get("student") or {}
            att = res.data.get("attendance") or {}
            status_code = str(res.data.get("status") or "").upper()
            att_status = str(att.get("status") or "").upper()
            att_msg = str(att.get("message") or "").strip()
            display_msg = att_msg or res.message

            stu_name = str(stu.get("fullName") or "").strip()
            stu_no = str(stu.get("studentNo") or "").strip()
            stu_dept = str(stu.get("department") or "").strip()
            meta_parts = [p for p in (stu_no, stu_dept, now_str, f"#{scan_num}") if p]
            meta_line = " • ".join(meta_parts)

            rfid_note = ""
            if status_code in ("RFID_REGISTERED", "RFID_REPLACED") or res.data.get("rfidUpdated"):
                rfid_lbl = vn_label(status_code if status_code in ("RFID_REGISTERED", "RFID_REPLACED") else "RFID_REGISTERED")
                rfid_note = f" [{rfid_lbl}]"
                show_toast(self, f"{rfid_lbl}: {stu_no}", "info")

            error_statuses = {
                "MISSING_CHECK_IN",
                "ROUND_CLOSED",
                "SESSION_CLOSED",
                "NOT_REGISTERED",
                "NOT_FOUND",
                "STUDENT_NOT_IN_DB",
                "ROUND_NOT_FOUND",
                "SESSION_NOT_FOUND",
                "RFID_CONFLICT",
                "INVALID_UID",
            }

            if att_status == "DUPLICATE" or status_code == "DUPLICATE":
                if self.sound_enabled:
                    play_beep("warning")
                self._set_hero_banner("warning", f"⚠ {display_msg}{rfid_note}", stu_name, meta_line)
                show_toast(self, f"Trùng lượt: {stu_name or display_msg}", "warning")
                return

            if (not res.ok) or (att_status in error_statuses) or (status_code in error_statuses):
                if self.sound_enabled:
                    play_beep("error")
                code_tag = att_status if att_status in error_statuses else (status_code if status_code in error_statuses else "")
                tag_suffix = f" [{vn_label(code_tag)}]" if code_tag and vn_label(code_tag).lower() not in display_msg.lower() else ""
                self._set_hero_banner("error", f"✗ {display_msg}{tag_suffix}", stu_name, meta_line)
                if att_status in ("SESSION_CLOSED", "ROUND_CLOSED") or status_code in ("SESSION_CLOSED", "ROUND_CLOSED"):
                    self._reload_current_session()
                elif att_status == "SESSION_NOT_FOUND" or status_code == "SESSION_NOT_FOUND":
                    self.refresh()
                elif (
                    mode == "nfc"
                    and status_code == "NOT_FOUND"
                    and not self._bind_modal_open
                    and self.api.session
                    and self.api.session.is_real_admin
                    and self.api.session.can_manage_attendance
                ):
                    self._prompt_bind_card(value)
                return

            if self.sound_enabled:
                play_beep("success")
            self._set_hero_banner("success", f"✓ {display_msg}{rfid_note}", stu_name, meta_line)
            self._reload_timer.start()

        run_async(lambda: self.api.post(f"/scan/{mode}", payload), _done, self, api=self.api)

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

    def _load_session_data(self, silent: bool = False, sync_session: bool = False) -> None:
        if not self.current_session:
            self._reset_session_view_state(clear_filters=False)
            return
        sid = str(self.current_session["id"])
        enc_sid = quote(sid, safe="")
        self._data_seq += 1
        seq = self._data_seq
        self._inflight_data = True
        if not silent:
            self._begin_loading()

        q = self.in_table_search.text().strip()
        is_raw_search = bool(q and self.right_tab_idx == 1)
        raw_params: dict = {"page": self.page if self.right_tab_idx == 1 else 1, "limit": 30}
        if is_raw_search:
            raw_params["search"] = q

        def _fetch():
            try:
                r_sess = self.api.get(f"/attendance/sessions/{enc_sid}") if sync_session else None
                r_sum = self.api.get(f"/attendance/sessions/{enc_sid}/summary")
                r_raw = self.api.get(f"/attendance/sessions/{enc_sid}/records", raw_params)
                return (r_sess, r_sum, r_raw)
            except Exception as exc:
                err = ApiResult(False, 0, {}, friendly_error(exc))
                return (None, err, err)

        def _done(triple) -> None:
            if sip.isdeleted(self):
                return
            if not silent:
                self._end_loading()
            if seq != self._data_seq:
                return
            self._inflight_data = False
            if not (isinstance(triple, tuple) and len(triple) == 3):
                if not silent:
                    show_toast(self, "Không thể tải dữ liệu buổi điểm danh.", "error")
                return
            r_sess, r_sum, r_raw = triple
            if not self.current_session or str(self.current_session.get("id")) != sid:
                return

            if isinstance(r_sess, ApiResult) and r_sess.ok and isinstance(r_sess.data.get("data"), dict):
                self.current_session = r_sess.data["data"]
                self._sync_session_ui()

            if isinstance(r_sum, ApiResult) and r_sum.ok:
                st = r_sum.data.get("stats") or {}
                self.summary_rows = r_sum.data.get("data") or []
                if self._is_single_round():
                    self.kpi_in._value_label.setText(str(st.get("totalStudents", len(self.summary_rows))))  # type: ignore[attr-defined]
                else:
                    self.kpi_in._value_label.setText(str(st.get("checkedInCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_out._value_label.setText(str(st.get("checkedOutCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_done._value_label.setText(str(st.get("completedCount", 0)))  # type: ignore[attr-defined]
                    self.kpi_miss._value_label.setText(str(st.get("missingCheckOutCount", 0)))  # type: ignore[attr-defined]
            elif not silent and isinstance(r_sum, ApiResult):
                show_toast(self, r_sum.message, "error")

            if isinstance(r_raw, ApiResult) and r_raw.ok:
                self.raw_records = r_raw.data.get("data") or []
                pg = r_raw.data.get("pagination") or {}
                total_val = int(pg.get("total", len(self.raw_records)))
                self.raw_filtered_total = total_val
                self.raw_total_pages = max(1, int(pg.get("totalPages", 1)))
                if not is_raw_search:
                    self.session_total_scans = total_val
                if self._is_single_round():
                    self.kpi_done._value_label.setText(str(self.session_total_scans))  # type: ignore[attr-defined]
                # If current page exceeded total pages (e.g. after deleting last row on page), clamp & re-fetch
                if self.right_tab_idx == 1 and self.page > self.raw_total_pages:
                    self.page = self.raw_total_pages
                    self._load_session_data(silent=True)
                    return
            elif not silent and isinstance(r_raw, ApiResult):
                show_toast(self, r_raw.message, "error")

            c_all = len(self.summary_rows)
            c_done = sum(1 for r in self.summary_rows if r.get("status") == "COMPLETED")
            c_miss_out = sum(1 for r in self.summary_rows if r.get("status") == "MISSING_CHECK_OUT")
            c_miss_in = sum(1 for r in self.summary_rows if r.get("status") == "MISSING_CHECK_IN")

            self.btn_tab_sum.setText(f"Tổng hợp ({c_all})")
            self.btn_tab_raw.setText(f"Nhật ký lượt quét ({self.session_total_scans})")
            self.pill_all.setText(f"Tất cả ({c_all})")
            self.pill_done.setText(f"Đủ Đầu & Cuối ca ({c_done})")
            self.pill_miss_out.setText(f"Thiếu Cuối ca ({c_miss_out})")
            self.pill_miss_in.setText(f"Thiếu Đầu ca ({c_miss_in})")
            self._render_table()

        run_async(_fetch, _done, self, api=self.api)

    def _on_debounced_raw_search(self) -> None:
        if self.right_tab_idx == 1 and self.current_session:
            self.page = 1
            self._load_session_data()

    def _on_table_search_changed(self, _txt: str) -> None:
        self.page = 1
        if self.right_tab_idx == 0:
            self._render_table()
        else:
            self._search_timer.start()

    def _on_table_search_submit(self) -> None:
        raw = self.in_table_search.text().strip()
        if raw and looks_like_qr_payload(raw):
            self.in_table_search.clear()
            self._submit_scan("qr", raw)
            return
        self._search_timer.stop()
        self.page = 1
        if self.right_tab_idx == 1:
            self._load_session_data()
        else:
            self._render_table()

    def _set_right_tab(self, idx: int) -> None:
        self.right_tab_idx = idx
        self.page = 1
        self._search_timer.stop()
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
        vl.setContentsMargins(4, 2, 4, 2)
        vl.setSpacing(1)
        l1 = QLabel(full_name or "—")
        l1.setStyleSheet("font-weight: 600; font-size: 12px; color: #0F172A;")
        l2 = QLabel(f"{student_no} • {dept or '—'}")
        l2.setStyleSheet("font-size: 11px; color: #64748B;")
        vl.addWidget(l1)
        vl.addWidget(l2)
        w.setToolTip(f"{full_name or '—'}\n{student_no} • {dept or '—'}")
        return w

    def _round_id_by_kind(self, kind: str) -> Optional[str]:
        if not self.current_session:
            return None
        rounds = self.current_session.get("rounds") or []
        for r in rounds:
            if str(r.get("roundType") or "").upper() == kind:
                return str(r.get("id")) if r.get("id") else None
        if kind == "CHECK_IN" and len(rounds) >= 1 and rounds[0].get("id"):
            return str(rounds[0]["id"])
        if kind == "CHECK_OUT" and len(rounds) >= 2 and rounds[1].get("id"):
            return str(rounds[1]["id"])
        return None

    def resizeEvent(self, event) -> None:
        super().resizeEvent(event)
        self._update_student_col_mode()

    def _update_student_col_mode(self) -> None:
        """Deterministically size 'Sinh viên' (col 1): >= 185px at 960x620, fills remaining width when wider."""
        if getattr(self, "_fitting_cols", False) or self.tbl.columnCount() < 5:
            return
        tbl_w = self.tbl.width()
        if tbl_w <= 0:
            return
        self._fitting_cols = True
        try:
            hdr = self.tbl.horizontalHeader()
            if hdr.sectionResizeMode(1) != QHeaderView.ResizeMode.Interactive:
                hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Interactive)
            other_w = sum(self.tbl.columnWidth(c) for c in range(self.tbl.columnCount()) if c != 1)
            target = max(185, tbl_w - other_w - 14)
            if abs(self.tbl.columnWidth(1) - target) > 2:
                hdr.resizeSection(1, target)
        finally:
            self._fitting_cols = False

    def _render_table(self) -> None:
        cur_sid = str(self.current_session.get("id") or "") if self.current_session else ""
        ctx = (cur_sid, self.right_tab_idx)
        preserve_scroll = ctx == self._last_render_ctx
        scroll_y = self.tbl.verticalScrollBar().value() if preserve_scroll else 0
        self._last_render_ctx = ctx

        # Clear stale cellWidgets before switching columns/rows (prevents ghost widget overlay!)
        self.tbl.clearContents()
        self.tbl.setRowCount(0)

        if self.right_tab_idx == 1:
            rows = self.raw_records
            self.tbl.setVisible(len(rows) > 0)
            self.empty_tbl.setVisible(len(rows) == 0)
            self.tbl.setColumnCount(6)
            self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Lượt", "Phương thức", "Thời gian", "Thao tác"])
            hdr = self.tbl.horizontalHeader()
            hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(0, 44)
            hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(3, 146)
            hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(5, 86)

            self.lbl_page.setText(f"Trang {self.page} / {self.raw_total_pages} ({self.raw_filtered_total} lượt)")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.raw_total_pages)

            can_del = bool(self.api.session and self.api.session.is_real_admin)
            start = (self.page - 1) * 30
            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                rd = r.get("round") or {}
                sc = str(r.get("scanType") or "").upper()
                bg, fg = (
                    ("#ECFDF5", "#047857")
                    if sc == "NFC"
                    else ("#E0F2FE", "#0369A1")
                    if sc.startswith("QR")
                    else ("#F1F5F9", "#475569")
                )
                self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
                self.tbl.setCellWidget(
                    i,
                    1,
                    self._make_student_cell(
                        str(stu.get("fullName") or ""),
                        str(stu.get("studentNo") or ""),
                        str(stu.get("department") or ""),
                    ),
                )
                self.tbl.setItem(i, 2, QTableWidgetItem(str(rd.get("roundName") or "—")))
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(sc), bg, fg)))
                self.tbl.setItem(i, 4, QTableWidgetItem(fmt_datetime(r.get("attendanceTime"))))
                if can_del and r.get("id"):
                    btn_d = make_btn("Xóa", "TableDangerBtn", lambda _=False, rid=str(r["id"]): self._delete_record(rid))
                    btn_d.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                    self.tbl.setCellWidget(i, 5, wrap_cell_widget(btn_d))
                else:
                    self.tbl.setCellWidget(i, 5, wrap_cell_widget(make_badge("—", "#F8FAFC", "#94A3B8")))
            self._update_student_col_mode()
            if preserve_scroll:
                self.tbl.verticalScrollBar().setValue(scroll_y)
            return

        # Summary Table (client-side diacritic-insensitive + dot-stripped MSSV search)
        q = strip_vn_accents(self.in_table_search.text().strip())
        q_nodot = q.replace(".", "")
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
                sno_raw = str(r.get("studentNo") or "")
                hay = strip_vn_accents(f"{r.get('fullName') or ''} {sno_raw} {r.get('department') or ''}")
                sno_nodot = strip_vn_accents(sno_raw).replace(".", "")
                if q not in hay and (not q_nodot or q_nodot not in sno_nodot):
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

        can_del = bool(self.api.session and self.api.session.is_real_admin)

        if single:
            self.tbl.setColumnCount(5)
            self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Giờ điểm danh", "Trạng thái", "Thao tác"])
            hdr = self.tbl.horizontalHeader()
            hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(0, 44)
            hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
            hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(3, 124)
            hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(4, 90)
            self.tbl.setRowCount(len(chunk))
            for i, r in enumerate(chunk):
                self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
                self.tbl.setCellWidget(
                    i,
                    1,
                    self._make_student_cell(
                        str(r.get("fullName") or ""),
                        str(r.get("studentNo") or ""),
                        str(r.get("department") or ""),
                    ),
                )
                self.tbl.setItem(i, 2, QTableWidgetItem(fmt_time(r.get("checkInTime"))))
                badges = [make_badge("Đã điểm danh", "#ECFDF5", "#047857")]
                if r.get("approvedVolunteer") is True:
                    badges = [make_badge("Đã duyệt TN", "#E0F2FE", "#0369A1")]
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(*badges))
                rid = r.get("checkInRecordId")
                if rid and can_del:
                    btn_d = make_btn("Xóa", "TableDangerBtn", lambda _=False, x=str(rid): self._delete_record(x))
                    btn_d.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                    self.tbl.setCellWidget(i, 4, wrap_cell_widget(btn_d))
                else:
                    self.tbl.setCellWidget(i, 4, wrap_cell_widget(make_badge("—", "#F8FAFC", "#94A3B8")))
            self._update_student_col_mode()
            if preserve_scroll:
                self.tbl.verticalScrollBar().setValue(scroll_y)
            return

        self.tbl.setColumnCount(6)
        self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Vào", "Ra", "Trạng thái", "Thao tác"])
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(0, 44)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(2, 70)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(3, 70)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(4, 152)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(5, 164)
        self._update_student_col_mode()

        is_open = bool(self.current_session and self.current_session.get("status") == "OPEN")
        self.tbl.setRowCount(len(chunk))
        for i, r in enumerate(chunk):
            self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
            self.tbl.setCellWidget(
                i,
                1,
                self._make_student_cell(
                    str(r.get("fullName") or ""),
                    str(r.get("studentNo") or ""),
                    str(r.get("department") or ""),
                ),
            )
            self.tbl.setItem(i, 2, QTableWidgetItem(fmt_time(r.get("checkInTime"))))
            self.tbl.setItem(i, 3, QTableWidgetItem(fmt_time(r.get("checkOutTime"))))

            st = str(r.get("status") or "")
            dur = f" ({r.get('durationMinutes')} phút)" if r.get("durationMinutes") is not None else ""
            if r.get("approvedVolunteer") is True:
                badge = make_badge(f"Đã duyệt TN{dur}", "#E0F2FE", "#0369A1")
            elif st == "COMPLETED":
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
                if out_rid:
                    btn_q = make_btn("Điểm danh ra", "TableSuccessBtn")
                    btn_q.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                    btn_q.clicked.connect(
                        lambda _=False, s_no=sno, rd=out_rid, b=btn_q: self._submit_scan(
                            "student-no", s_no, override_round_id=rd, source_btn=b
                        )
                    )
                    actions.append(btn_q)
            elif is_open and st == "MISSING_CHECK_IN":
                in_rid = self._round_id_by_kind("CHECK_IN")
                if in_rid:
                    btn_q = make_btn("Điểm danh vào", "TableSuccessBtn")
                    btn_q.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                    btn_q.clicked.connect(
                        lambda _=False, s_no=sno, rd=in_rid, b=btn_q: self._submit_scan(
                            "student-no", s_no, override_round_id=rd, source_btn=b
                        )
                    )
                    actions.append(btn_q)

            in_id = str(r["checkInRecordId"]) if r.get("checkInRecordId") else None
            out_id = str(r["checkOutRecordId"]) if r.get("checkOutRecordId") else None
            if can_del and (in_id or out_id):
                btn_d = make_btn(
                    "Xóa",
                    "TableDangerBtn",
                    lambda _=False, iid=in_id, oid=out_id, fn=str(r.get("fullName") or sno): self._delete_summary_row(iid, oid, fn),
                )
                btn_d.setFocusPolicy(Qt.FocusPolicy.NoFocus)
                actions.append(btn_d)
            if not actions:
                actions.append(make_badge("—", "#F8FAFC", "#94A3B8"))
            self.tbl.setCellWidget(i, 5, wrap_cell_widget(*actions, spacing=4))

        if preserve_scroll:
            self.tbl.verticalScrollBar().setValue(scroll_y)

    def _delete_summary_row(self, in_id: Optional[str], out_id: Optional[str], name: str) -> None:
        if in_id and out_id:
            box = QMessageBox(self)
            box.setWindowTitle("Chọn lượt điểm danh cần xóa")
            box.setText(f"Sinh viên {name} đã có cả lượt Đầu ca (Vào) và Cuối ca (Ra).\nBạn muốn xóa lượt nào?")
            btn_in = box.addButton("Xóa Đầu ca (Vào)", QMessageBox.ButtonRole.ActionRole)
            btn_out = box.addButton("Xóa Cuối ca (Ra)", QMessageBox.ButtonRole.ActionRole)
            btn_both = box.addButton("Xóa cả hai", QMessageBox.ButtonRole.DestructiveRole)
            btn_cancel = box.addButton("Hủy", QMessageBox.ButtonRole.RejectRole)
            box.setDefaultButton(btn_cancel)
            box.setEscapeButton(btn_cancel)
            try:
                box.exec()
                clicked = box.clickedButton()
            finally:
                box.deleteLater()
            if sip.isdeleted(self) or not self.api.session:
                return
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
            results: list[ApiResult] = []
            for rid in ids:
                enc_id = quote(str(rid), safe="")
                results.append(self.api.delete(f"/attendance/records/{enc_id}"))
            return results

        def _done(results) -> None:
            if sip.isdeleted(self):
                return
            if not isinstance(results, list):
                show_toast(self, "Không thể xóa lượt điểm danh.", "error")
                return
            ok_cnt = sum(1 for r in results if isinstance(r, ApiResult) and r.ok)
            fail_msgs = [r.message for r in results if isinstance(r, ApiResult) and not r.ok]
            if ok_cnt > 0:
                if fail_msgs:
                    show_toast(self, f"Đã xóa {ok_cnt}/{len(results)} lượt. Lỗi còn lại: {fail_msgs[0]}", "warning")
                else:
                    show_toast(self, "Đã xóa lượt điểm danh", "success")
                self._load_session_data()
            elif fail_msgs:
                show_toast(self, fail_msgs[0], "error")

        run_async(_run, _done, self, api=self.api)

    def _delete_record(self, rid: str) -> None:
        if not confirm_dialog(
            self,
            "Xóa lượt điểm danh",
            "Xác nhận xóa bản ghi điểm danh này? Thao tác này không thể hoàn tác.",
            confirm_label="Xóa lượt",
            cancel_label="Hủy",
            destructive=True,
        ):
            return
        if sip.isdeleted(self) or not self.api.session:
            return
        self._delete_records_batch([rid])

    def _toggle_session_status(self) -> None:
        if not self.current_session:
            return
        sid = str(self.current_session["id"])
        is_open = self.current_session.get("status") == "OPEN"
        if is_open:
            if not confirm_dialog(
                self,
                "Kết thúc buổi điểm danh",
                f"Xác nhận kết thúc buổi '{self.current_session.get('name') or ''}'?\nCác đầu đọc NFC/QR sẽ tạm ngừng ghi nhận cho buổi này.",
                confirm_label="Kết thúc buổi",
                cancel_label="Hủy",
                destructive=True,
            ):
                return
            if sip.isdeleted(self) or not self.api.session:
                return
        act = "close" if is_open else "reopen"
        enc_sid = quote(sid, safe="")
        self.btn_toggle_status.setEnabled(False)

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            self.btn_toggle_status.setEnabled(True)
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, "Đã kết thúc buổi điểm danh" if is_open else "Đã mở lại buổi điểm danh", "success")
                self._reload_current_session()
            else:
                msg = res.message if isinstance(res, ApiResult) else "Không thể đổi trạng thái buổi."
                show_toast(self, msg, "error")

        run_async(lambda: self.api.post(f"/attendance/sessions/{enc_sid}/{act}"), _done, self, api=self.api)

    def _approve_completed_volunteer(self) -> None:
        if not self.current_session or not self.current_session.get("activityId"):
            return
        if not confirm_dialog(
            self,
            "Duyệt ngày tình nguyện",
            "Duyệt và cộng ngày tình nguyện cho tất cả sinh viên đã điểm danh đủ cả Đầu ca (Vào) và Cuối ca (Ra) trong buổi này?",
            confirm_label="Duyệt ngày TN",
            cancel_label="Hủy",
            destructive=False,
        ):
            return
        if sip.isdeleted(self) or not self.api.session:
            return
        sid = str(self.current_session["id"])
        enc_sid = quote(sid, safe="")
        self.btn_approve_vol.setEnabled(False)

        def _done(res) -> None:
            if sip.isdeleted(self):
                return
            self.btn_approve_vol.setEnabled(True)
            if isinstance(res, ApiResult) and res.ok:
                show_toast(self, res.message, "success")
                self._load_session_data()
            else:
                msg = res.message if isinstance(res, ApiResult) else "Không thể duyệt ngày tình nguyện."
                show_toast(self, msg, "error")

        run_async(lambda: self.api.post(f"/attendance/sessions/{enc_sid}/approve-completed"), _done, self, api=self.api)

    def _create_session_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Tạo buổi điểm danh mới", 480)
        form = QFormLayout()
        form.setSpacing(10)

        in_name = QLineEdit()
        in_name.setMaxLength(200)
        in_name.setPlaceholderText("VD: Điểm danh Kỳ thi Đánh giá năng lực — Sáng 28/05")
        in_loc = QLineEdit()
        in_loc.setPlaceholderText("VD: Cơ sở 280 An Dương Vương (tùy chọn)")

        can_link_act = bool(self.api.session and self.api.session.can_create_activity)
        cb_act = QComboBox()
        cb_act.setSizeAdjustPolicy(QComboBox.SizeAdjustPolicy.AdjustToMinimumContentsLengthWithIcon)
        cb_act.setMinimumContentsLength(24)
        cb_act.addItem("-- Không gắn hoạt động tình nguyện --", "")

        cb_mode = QComboBox()
        cb_mode.addItem("Đầu ca & Cuối ca (2 lượt)", "CHECK_IN_OUT")
        cb_mode.addItem("Điểm danh 1 lượt", "SINGLE_ROUND")

        cb_req_reg = QCheckBox("Chỉ cho phép sinh viên đã đăng ký hoạt động điểm danh")
        cb_req_reg.setEnabled(False)

        form.addRow("Tên buổi *:", in_name)
        form.addRow("Địa điểm:", in_loc)
        if can_link_act:
            form.addRow("Gắn hoạt động:", cb_act)
        form.addRow("Chế độ:", cb_mode)
        if can_link_act:
            form.addRow("", cb_req_reg)
        lay.addLayout(form)

        if can_link_act:
            def _got_acts(res) -> None:
                if isinstance(res, ApiResult) and res.ok and not sip.isdeleted(cb_act):
                    for a in (res.data.get("data") or [])[:60]:
                        cb_act.addItem(str(a.get("name") or ""), a.get("id"))

            run_async(lambda: self.api.get("/activities"), _got_acts, dlg, api=self.api)

        def _sync_mode() -> None:
            has_act = bool(cb_act.currentData())
            if has_act:
                cb_mode.setCurrentIndex(0)
            else:
                cb_req_reg.setChecked(False)
            cb_mode.setEnabled(not has_act)
            cb_req_reg.setEnabled(has_act)

        cb_act.currentIndexChanged.connect(lambda _: _sync_mode())

        err_lbl = QLabel("")
        err_lbl.setWordWrap(True)
        err_lbl.setStyleSheet("color: #BE123C; font-size: 12px; font-weight: 600;")
        err_lbl.hide()
        lay.addWidget(err_lbl)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Tạo buổi điểm danh", "PrimaryBtn", icon_name="plus")
        created_holder: dict = {"session": None}

        def _submit() -> None:
            if not btn_ok.isEnabled():
                return
            name = in_name.text().strip()
            if not name:
                err_lbl.setText("Vui lòng nhập tên buổi điểm danh.")
                err_lbl.show()
                in_name.setFocus()
                return
            err_lbl.hide()
            btn_ok.setEnabled(False)
            btn_ok.setText("Đang tạo...")
            body: dict = {
                "name": name,
                "sessionType": cb_mode.currentData(),
                "requireRegistration": bool(cb_act.currentData() and cb_req_reg.isChecked()),
            }
            if in_loc.text().strip():
                body["location"] = in_loc.text().strip()
            if can_link_act and cb_act.currentData():
                body["activityId"] = cb_act.currentData()

            def _done(r) -> None:
                if sip.isdeleted(dlg):
                    return
                btn_ok.setEnabled(True)
                btn_ok.setText("Tạo buổi điểm danh")
                if isinstance(r, ApiResult) and r.ok:
                    created_holder["session"] = r.data.get("data")
                    dlg.accept()
                else:
                    err_lbl.setText(r.message if isinstance(r, ApiResult) else "Không thể tạo buổi điểm danh.")
                    err_lbl.show()

            run_async(lambda: self.api.post("/attendance/sessions", body), _done, dlg, api=self.api)

        btn_ok.clicked.connect(_submit)
        in_name.returnPressed.connect(in_loc.setFocus)
        in_loc.returnPressed.connect(_submit)
        row.addWidget(btn_ok)
        lay.addLayout(row)
        QTimer.singleShot(0, in_name.setFocus)

        try:
            accepted = dlg.exec() == QDialog.DialogCode.Accepted
        finally:
            dlg.deleteLater()
        if sip.isdeleted(self) or not self.api.session:
            return
        if accepted:
            self.current_session = created_holder["session"]
            self.selected_round_id = None
            self._reset_session_view_state(clear_filters=True)
            show_toast(self, "Đã tạo buổi điểm danh mới", "success")
            self.refresh()

    def _edit_session_dialog(self) -> None:
        s = self.current_session
        if not s:
            return
        dlg, lay = make_dialog(self, "Cập nhật thông tin buổi điểm danh", 460)
        form = QFormLayout()
        form.setSpacing(10)

        in_name = QLineEdit(str(s.get("name") or ""))
        in_name.setMaxLength(200)
        in_loc = QLineEdit(str(s.get("location") or ""))
        in_desc = QPlainTextEdit(str(s.get("description") or ""))
        in_desc.setMaximumHeight(90)
        cb_req = QCheckBox("Yêu cầu sinh viên đã đăng ký hoạt động")
        cb_req.setChecked(bool(s.get("requireRegistration")))
        cb_req.setEnabled(bool(s.get("activityId")))

        form.addRow("Tên buổi *:", in_name)
        form.addRow("Địa điểm:", in_loc)
        form.addRow("Mô tả:", in_desc)
        if s.get("activityId"):
            form.addRow("", cb_req)
        lay.addLayout(form)

        err_lbl = QLabel("")
        err_lbl.setWordWrap(True)
        err_lbl.setStyleSheet("color: #BE123C; font-size: 12px; font-weight: 600;")
        err_lbl.hide()
        lay.addWidget(err_lbl)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Lưu thay đổi", "PrimaryBtn", icon_name="check-circle")
        sid = str(s["id"])
        enc_sid = quote(sid, safe="")

        def _submit() -> None:
            if not btn_ok.isEnabled():
                return
            name = in_name.text().strip()
            if not name:
                err_lbl.setText("Tên buổi không được để trống.")
                err_lbl.show()
                in_name.setFocus()
                return
            err_lbl.hide()
            btn_ok.setEnabled(False)
            btn_ok.setText("Đang lưu...")
            body = {
                "name": name,
                "location": in_loc.text().strip() or None,
                "description": in_desc.toPlainText().strip() or None,
                "requireRegistration": bool(s.get("activityId") and cb_req.isChecked()),
            }

            def _done(r) -> None:
                if sip.isdeleted(dlg):
                    return
                btn_ok.setEnabled(True)
                btn_ok.setText("Lưu thay đổi")
                if isinstance(r, ApiResult) and r.ok:
                    dlg.accept()
                else:
                    err_lbl.setText(r.message if isinstance(r, ApiResult) else "Không thể cập nhật buổi điểm danh.")
                    err_lbl.show()

            run_async(lambda: self.api.patch(f"/attendance/sessions/{enc_sid}", body), _done, dlg, api=self.api)

        btn_ok.clicked.connect(_submit)
        in_name.returnPressed.connect(in_loc.setFocus)
        in_loc.returnPressed.connect(_submit)
        row.addWidget(btn_ok)
        lay.addLayout(row)
        QTimer.singleShot(0, in_name.setFocus)

        try:
            accepted = dlg.exec() == QDialog.DialogCode.Accepted
        finally:
            dlg.deleteLater()
        if sip.isdeleted(self) or not self.api.session:
            return
        if accepted:
            show_toast(self, "Đã cập nhật buổi điểm danh", "success")
            self._reload_current_session()

    def _export_excel(self) -> None:
        if not self.current_session or self._exporting:
            return
        sid = str(self.current_session["id"])
        enc_sid = quote(sid, safe="")
        default_name = f"{sanitize_filename(str(self.current_session.get('name') or ''), 'diem-danh')}.xlsx"
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel điểm danh", default_name, "Excel (*.xlsx)")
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
            self.btn_export.setEnabled(self.current_session is not None)
            self.btn_export.setText("Xuất Excel")
            if isinstance(pair, tuple) and len(pair) == 2:
                data_bytes, err_msg = pair
            else:
                data_bytes = None
                err_msg = pair.message if isinstance(pair, ApiResult) else "Không thể xuất tệp Excel điểm danh."
            if not data_bytes:
                show_toast(self, err_msg or "Không thể xuất tệp Excel điểm danh.", "error")
                return
            try:
                save_bytes_file(path, data_bytes)
                show_toast(self, f"Đã lưu tệp Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, friendly_error(exc), "error")

        run_async(lambda: self.api.get_bytes(f"/attendance/sessions/{enc_sid}/export"), _done, self, api=self.api)
