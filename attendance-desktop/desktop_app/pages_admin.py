"""Admin & Utility Pages: RoomBookingPage, AccountsPage, DevicesPage, AuditLogsPage, ImportPage, SettingsPage."""

from __future__ import annotations

import os
from typing import Callable, Optional

from PyQt6.QtCore import QDate, Qt
from PyQt6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDateEdit,
    QDialog,
    QDoubleSpinBox,
    QFileDialog,
    QFormLayout,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QInputDialog,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPlainTextEdit,
    QScrollArea,
    QSpinBox,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from . import APP_VERSION
from .api import (
    HCMUE_ROLES,
    ROLE_LABEL_MAP,
    ROOM_TIME_SLOTS,
    ROOM_UNIT_OPTIONS,
    ApiClient,
    UserSession,
    fmt_date,
    fmt_datetime,
    run_async,
    save_bytes_file,
    vn_label,
)
from .theme import (
    EmptyStateWidget,
    LoadingBar,
    NullableDateEdit,
    make_badge,
    make_btn,
    make_card,
    make_dialog,
    make_kpi_card,
    page_header,
    show_toast,
    style_table,
    wrap_cell_widget,
)


# ============================================================
# 1. ROOM BOOKING PAGE
# ============================================================


class RoomBookingPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.catalog: list[dict] = []
        self.can_manage = bool(self.api.session and self.api.session.can_manage_rooms)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        self.lbl_sub = QLabel("Đăng ký sử dụng hội trường, phòng họp và tra cứu lịch mượn phòng")
        lay.addWidget(
            page_header(
                "Đăng ký & Quản lý mượn phòng" if self.can_manage else "Đăng ký mượn phòng",
                "Đăng ký sử dụng hội trường, phòng họp và duyệt lịch mượn phòng",
                [
                    make_btn("Đăng ký mượn phòng", "PrimaryBtn", self._book_dialog, icon_name="plus"),
                    make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw"),
                ],
            )
        )

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Lookup Bookings
        t_lookup = QWidget()
        tl_lay = QVBoxLayout(t_lookup)
        tl_lay.setContentsMargins(0, 8, 0, 0)
        tl_lay.setSpacing(10)

        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        frow.setSpacing(8)
        self.dt_from = NullableDateEdit("Từ ngày")
        self.dt_to = NullableDateEdit("Đến ngày")
        self.cb_filter_campus = QComboBox()
        self.cb_filter_campus.addItem("Tất cả cơ sở", "")
        self.in_filter_unit = QLineEdit()
        self.in_filter_unit.setPlaceholderText("Lọc theo đơn vị...")
        self.in_filter_unit.returnPressed.connect(self._load_bookings)
        frow.addWidget(self.dt_from)
        frow.addWidget(self.dt_to)
        frow.addWidget(self.cb_filter_campus, 1)
        frow.addWidget(self.in_filter_unit, 1)
        frow.addWidget(make_btn("Lọc", "PrimaryBtn", self._load_bookings, icon_name="search"))
        flay.addLayout(frow)
        tl_lay.addWidget(fcard)

        tcard, tlay = make_card(12)
        cols = 7 if self.can_manage else 6
        self.tbl_lookup = QTableWidget(0, cols)
        headers = ["Ngày & Giờ", "Phòng / Cơ sở", "Người phụ trách", "Đơn vị", "Mục đích", "Trạng thái"]
        if self.can_manage:
            headers.append("Thao tác")
        self.tbl_lookup.setHorizontalHeaderLabels(headers)
        style_table(self.tbl_lookup, 46)
        hdr = self.tbl_lookup.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        if self.can_manage:
            hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(6, 208)
        tlay.addWidget(self.tbl_lookup, 1)
        self.empty_lookup = EmptyStateWidget("Chưa có lịch mượn phòng phù hợp", "", icon_name="building-2")
        self.empty_lookup.hide()
        tlay.addWidget(self.empty_lookup)
        tl_lay.addWidget(tcard, 1)
        self.tabs.addTab(t_lookup, "Tra cứu lịch mượn")

        # Tab 1: My Bookings
        t_mine = QWidget()
        tm_lay = QVBoxLayout(t_mine)
        tm_lay.setContentsMargins(0, 8, 0, 0)
        tm_lay.setSpacing(10)

        m_fcard, m_flay = make_card(12)
        m_frow = QHBoxLayout()
        m_frow.setSpacing(8)
        self.in_my_mssv = QLineEdit(self.api.session.username if self.api.session else "")
        self.in_my_mssv.setPlaceholderText("Nhập MSSV / Mã cán bộ để tra cứu đăng ký của bạn...")
        if self.api.session and self.api.session.is_student:
            self.in_my_mssv.setReadOnly(True)
        self.in_my_mssv.returnPressed.connect(self._load_my_bookings)
        m_frow.addWidget(QLabel("Mã tài khoản:"))
        m_frow.addWidget(self.in_my_mssv, 1)
        m_frow.addWidget(make_btn("Tra cứu của tôi", "PrimaryBtn", self._load_my_bookings, icon_name="search"))
        m_flay.addLayout(m_frow)
        tm_lay.addWidget(m_fcard)

        m_tcard, m_tlay = make_card(12)
        self.tbl_mine = QTableWidget(0, 5)
        self.tbl_mine.setHorizontalHeaderLabels(["Ngày & Giờ", "Cơ sở & Phòng", "Đơn vị", "Mục đích", "Trạng thái"])
        style_table(self.tbl_mine, 44)
        mhdr = self.tbl_mine.horizontalHeader()
        mhdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        mhdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        mhdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        mhdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        mhdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        m_tlay.addWidget(self.tbl_mine, 1)
        self.empty_mine = EmptyStateWidget("Bạn chưa có lịch đăng ký mượn phòng nào", "", icon_name="calendar-check")
        self.empty_mine.hide()
        m_tlay.addWidget(self.empty_mine)
        tm_lay.addWidget(m_tcard, 1)
        self.tabs.addTab(t_mine, "Đăng ký của tôi")

        # Tab 2: Manage Campuses & Rooms (Admin only)
        if self.can_manage:
            t_mgr = QWidget()
            mgr_row = QHBoxLayout(t_mgr)
            mgr_row.setContentsMargins(0, 8, 0, 0)
            mgr_row.setSpacing(12)

            # Left: Add Campus & Add Room forms
            left_col = QVBoxLayout()
            left_col.setSpacing(12)

            c_card, c_lay = make_card(14)
            ct = QLabel("Thêm cơ sở / phân hiệu mới")
            ct.setObjectName("SectionTitle")
            c_lay.addWidget(ct)
            cf = QFormLayout()
            self.in_new_campus = QLineEdit()
            self.in_new_campus.setPlaceholderText("VD: Cơ sở An Dương Vương")
            self.in_new_campus_addr = QLineEdit()
            self.in_new_campus_addr.setPlaceholderText("Địa chỉ (tùy chọn)")
            cf.addRow("Tên cơ sở *:", self.in_new_campus)
            cf.addRow("Địa chỉ:", self.in_new_campus_addr)
            c_lay.addLayout(cf)
            c_lay.addWidget(make_btn("Thêm cơ sở", "PrimaryBtn", self._add_campus, icon_name="plus"))
            left_col.addWidget(c_card)

            r_card, r_lay = make_card(14)
            rt = QLabel("Thêm phòng vào cơ sở")
            rt.setObjectName("SectionTitle")
            r_lay.addWidget(rt)
            rf = QFormLayout()
            self.cb_new_room_campus = QComboBox()
            self.in_new_room_name = QLineEdit()
            self.in_new_room_name.setPlaceholderText("VD: Hội trường B, Phòng A.204")
            self.sp_new_room_cap = QSpinBox()
            self.sp_new_room_cap.setRange(1, 5000)
            self.sp_new_room_cap.setValue(50)
            self.sp_new_room_cap.setSuffix(" người")
            rf.addRow("Cơ sở *:", self.cb_new_room_campus)
            rf.addRow("Tên phòng *:", self.in_new_room_name)
            rf.addRow("Sức chứa *:", self.sp_new_room_cap)
            r_lay.addLayout(rf)
            r_lay.addWidget(make_btn("Thêm phòng", "SuccessBtn", self._add_room, icon_name="plus"))
            left_col.addWidget(r_card)
            left_col.addStretch()

            left_w = QWidget()
            left_w.setFixedWidth(360)
            left_w.setLayout(left_col)
            mgr_row.addWidget(left_w)

            # Right: Catalog Scroll Area
            cat_scroll = QScrollArea()
            cat_scroll.setWidgetResizable(True)
            self.cat_inner = QWidget()
            self.cat_lay = QVBoxLayout(self.cat_inner)
            self.cat_lay.setContentsMargins(0, 0, 4, 0)
            self.cat_lay.setSpacing(10)
            cat_scroll.setWidget(self.cat_inner)
            mgr_row.addWidget(cat_scroll, 1)

            self.tabs.addTab(t_mgr, "Quản lý Cơ sở & Phòng")

        self.tabs.currentChanged.connect(self._on_tab_changed)

    def _on_tab_changed(self, idx: int) -> None:
        if idx == 1:
            self._load_my_bookings()

    def refresh(self) -> None:
        self._load_catalog()
        self._load_bookings()
        if self.tabs.currentIndex() == 1:
            self._load_my_bookings()

    def _load_catalog(self) -> None:
        def _done(res):
            if not res.ok:
                return
            self.catalog = res.data.get("data") or []
            cur_f = self.cb_filter_campus.currentData()
            self.cb_filter_campus.blockSignals(True)
            self.cb_filter_campus.clear()
            self.cb_filter_campus.addItem("Tất cả cơ sở", "")
            for c in self.catalog:
                self.cb_filter_campus.addItem(c["name"], c["name"])
            idx = self.cb_filter_campus.findData(cur_f)
            if idx >= 0:
                self.cb_filter_campus.setCurrentIndex(idx)
            self.cb_filter_campus.blockSignals(False)

            if self.can_manage:
                cur_cid = self.cb_new_room_campus.currentData()
                self.cb_new_room_campus.clear()
                for c in self.catalog:
                    self.cb_new_room_campus.addItem(c["name"], c["id"])
                ci = self.cb_new_room_campus.findData(cur_cid)
                if ci >= 0:
                    self.cb_new_room_campus.setCurrentIndex(ci)
                self._render_catalog()

        run_async(lambda: self.api.get("/rooms/catalog"), _done, self)

    def _render_catalog(self) -> None:
        while self.cat_lay.count():
            it = self.cat_lay.takeAt(0)
            if it.widget():
                it.widget().deleteLater()
        if not self.catalog:
            self.cat_lay.addWidget(EmptyStateWidget("Chưa có cơ sở nào", "", icon_name="building-2"))
            self.cat_lay.addStretch()
            return
        for c in self.catalog:
            card, clay = make_card(12)
            top = QHBoxLayout()
            tcol = QVBoxLayout()
            tcol.setSpacing(2)
            t1 = QLabel(f"<b>{c.get('name', '')}</b>")
            t1.setStyleSheet("font-size: 13px;")
            t2 = QLabel(str(c.get("address") or "Chưa cập nhật địa chỉ"))
            t2.setObjectName("Muted")
            tcol.addWidget(t1)
            tcol.addWidget(t2)
            top.addLayout(tcol, 1)
            rooms = c.get("rooms") or []
            top.addWidget(make_badge(f"{len(rooms)} phòng", "#E0F2FE", "#1E3A5F"))
            top.addWidget(make_btn("Xóa cơ sở", "TableDangerBtn", lambda _=False, cp=c: self._delete_campus(cp)))
            clay.addLayout(top)

            if rooms:
                rgrid = QGridLayout()
                rgrid.setSpacing(6)
                for ridx, rm in enumerate(rooms):
                    rf = QFrame()
                    rf.setStyleSheet("background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px;")
                    rl = QHBoxLayout(rf)
                    rl.setContentsMargins(9, 5, 7, 5)
                    rl.addWidget(QLabel(f"<b>{rm['name']}</b> ({rm.get('capacity', 0)} chỗ)"), 1)
                    rl.addWidget(make_btn("", "TableDangerBtn", lambda _=False, r=rm: self._delete_room(r), icon_name="trash-2"))
                    rgrid.addWidget(rf, ridx // 2, ridx % 2)
                clay.addLayout(rgrid)
            self.cat_lay.addWidget(card)
        self.cat_lay.addStretch()

    def _load_bookings(self) -> None:
        params: dict = {}
        if self.dt_from.iso_date():
            params["fromDate"] = self.dt_from.iso_date()
        if self.dt_to.iso_date():
            params["toDate"] = self.dt_to.iso_date()
        if self.cb_filter_campus.currentData():
            params["campus"] = self.cb_filter_campus.currentData()
        if self.in_filter_unit.text().strip():
            params["unitName"] = self.in_filter_unit.text().strip()

        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl_lookup.setVisible(len(rows) > 0)
            self.empty_lookup.setVisible(len(rows) == 0)
            self.tbl_lookup.setRowCount(len(rows))
            for i, b in enumerate(rows):
                st = str(b.get("status") or "PENDING")
                bg, fg = ("#ECFDF5", "#047857") if st == "APPROVED" else ("#FFF1F2", "#BE123C") if st == "REJECTED" else ("#FEF3C7", "#B45309")
                self.tbl_lookup.setItem(i, 0, QTableWidgetItem(f"{fmt_date(b.get('bookingDate'))}\n{b.get('startTime', '')} - {b.get('endTime', '')}"))
                self.tbl_lookup.setItem(i, 1, QTableWidgetItem(f"{b.get('roomName', '')}\n{b.get('campus', '')}"))
                self.tbl_lookup.setItem(i, 2, QTableWidgetItem(str(b.get("requester") or "")))
                self.tbl_lookup.setItem(i, 3, QTableWidgetItem(str(b.get("unitName") or "—")))
                self.tbl_lookup.setItem(i, 4, QTableWidgetItem(str(b.get("purpose") or "")))
                self.tbl_lookup.setCellWidget(i, 5, wrap_cell_widget(make_badge(vn_label(st), bg, fg)))
                if self.can_manage:
                    btns = []
                    if st != "APPROVED":
                        btns.append(make_btn("Duyệt", "TableSuccessBtn", lambda _=False, bid=b["id"]: self._set_status(bid, "APPROVED")))
                    if st != "REJECTED":
                        btns.append(make_btn("Từ chối", "TableBtn", lambda _=False, bid=b["id"]: self._set_status(bid, "REJECTED")))
                    btns.append(make_btn("Xóa", "TableDangerBtn", lambda _=False, bid=b["id"]: self._delete_booking(bid)))
                    self.tbl_lookup.setCellWidget(i, 6, wrap_cell_widget(*btns, spacing=4))

        run_async(lambda: self.api.get("/rooms", params), _done, self)

    def _load_my_bookings(self) -> None:
        params: dict = {}
        q = self.in_my_mssv.text().strip()
        if q:
            params["studentNo"] = q

        def _done(res):
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl_mine.setVisible(len(rows) > 0)
            self.empty_mine.setVisible(len(rows) == 0)
            self.tbl_mine.setRowCount(len(rows))
            for i, b in enumerate(rows):
                st = str(b.get("status") or "PENDING")
                bg, fg = ("#ECFDF5", "#047857") if st == "APPROVED" else ("#FFF1F2", "#BE123C") if st == "REJECTED" else ("#FEF3C7", "#B45309")
                self.tbl_mine.setItem(i, 0, QTableWidgetItem(f"{fmt_date(b.get('bookingDate'))} ({b.get('startTime', '')}-{b.get('endTime', '')})"))
                self.tbl_mine.setItem(i, 1, QTableWidgetItem(f"{b.get('roomName', '')} — {b.get('campus', '')}"))
                self.tbl_mine.setItem(i, 2, QTableWidgetItem(str(b.get("unitName") or "—")))
                self.tbl_mine.setItem(i, 3, QTableWidgetItem(str(b.get("purpose") or "")))
                self.tbl_mine.setCellWidget(i, 4, wrap_cell_widget(make_badge(vn_label(st), bg, fg)))

        run_async(lambda: self.api.get("/rooms", params), _done, self)

    def _set_status(self, bid: str, st: str) -> None:
        def _done(r):
            if r.ok:
                show_toast(self, "Đã duyệt lịch mượn phòng" if st == "APPROVED" else "Đã từ chối lịch mượn phòng", "success")
                self._load_bookings()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/rooms/{bid}/status", {"status": st}), _done, self)

    def _delete_booking(self, bid: str) -> None:
        if QMessageBox.question(self, "Xóa lịch mượn phòng", "Xác nhận xóa lịch đăng ký này?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._load_bookings()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/rooms/{bid}"), _done, self)

    def _add_campus(self) -> None:
        name = self.in_new_campus.text().strip()
        if not name:
            show_toast(self, "Vui lòng nhập tên cơ sở", "warning")
            return
        body = {"name": name, "address": self.in_new_campus_addr.text().strip() or None}

        def _done(r):
            if r.ok:
                self.in_new_campus.clear()
                self.in_new_campus_addr.clear()
                show_toast(self, "Đã thêm cơ sở mới", "success")
                self._load_catalog()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post("/rooms/campuses", body), _done, self)

    def _delete_campus(self, cp: dict) -> None:
        if QMessageBox.question(self, "Xóa cơ sở", f"Xóa '{cp['name']}' và toàn bộ phòng trực thuộc?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._load_catalog()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/rooms/campuses/{cp['id']}"), _done, self)

    def _add_room(self) -> None:
        cid = self.cb_new_room_campus.currentData()
        name = self.in_new_room_name.text().strip()
        if not cid or not name:
            show_toast(self, "Vui lòng chọn cơ sở và nhập tên phòng", "warning")
            return
        body = {"campusId": cid, "name": name, "capacity": int(self.sp_new_room_cap.value())}

        def _done(r):
            if r.ok:
                self.in_new_room_name.clear()
                show_toast(self, "Đã thêm phòng mới", "success")
                self._load_catalog()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post("/rooms/catalog", body), _done, self)

    def _delete_room(self, rm: dict) -> None:
        if QMessageBox.question(self, "Xóa phòng", f"Xác nhận xóa phòng '{rm['name']}'?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._load_catalog()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/rooms/catalog/{rm['id']}"), _done, self)

    def _book_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Đăng ký mượn phòng", 520)
        f = QFormLayout()
        f.setSpacing(9)

        de_date = QDateEdit(QDate.currentDate())
        de_date.setCalendarPopup(True)
        de_date.setDisplayFormat("dd/MM/yyyy")

        cb_slot = QComboBox()
        cb_slot.addItems(ROOM_TIME_SLOTS)

        cb_campus = QComboBox()
        for cp in self.catalog:
            cb_campus.addItem(cp["name"], cp)

        lbl_addr = QLabel("")
        lbl_addr.setObjectName("Muted")

        sp_att = QSpinBox()
        sp_att.setRange(1, 5000)
        sp_att.setValue(30)
        sp_att.setSuffix(" người")

        cb_room = QComboBox()
        cb_room.setEditable(True)

        def _sync_rooms():
            cb_room.clear()
            cp = cb_campus.currentData()
            cap_req = int(sp_att.value())
            if isinstance(cp, dict):
                lbl_addr.setText(str(cp.get("address") or ""))
                rooms = cp.get("rooms") or []
                eligible = [r for r in rooms if int(r.get("capacity") or 0) >= cap_req]
                for rm in eligible:
                    cb_room.addItem(f"{rm['name']} — Sức chứa {rm.get('capacity', 0)} người", rm["name"])
                if not eligible:
                    cb_room.setEditText("")
            else:
                lbl_addr.setText("")

        cb_campus.currentIndexChanged.connect(lambda _: _sync_rooms())
        sp_att.valueChanged.connect(lambda _: _sync_rooms())
        _sync_rooms()

        cb_unit = QComboBox()
        cb_unit.setEditable(True)
        cb_unit.addItems(ROOM_UNIT_OPTIONS)
        if self.api.session and self.api.session.department:
            cb_unit.setCurrentText(self.api.session.department)

        in_req = QLineEdit(self.api.session.full_name if self.api.session else "")
        in_phone = QLineEdit(self.api.session.phone if self.api.session else "")
        in_sno = QLineEdit(self.api.session.username if self.api.session else "")
        in_purpose = QPlainTextEdit()
        in_purpose.setMaximumHeight(78)
        in_purpose.setPlaceholderText("Nội dung chương trình / cuộc họp...")

        f.addRow("Ngày sử dụng *:", de_date)
        f.addRow("Khung giờ *:", cb_slot)
        f.addRow("Cơ sở / Phân hiệu *:", cb_campus)
        f.addRow("", lbl_addr)
        f.addRow("Số lượng người *:", sp_att)
        f.addRow("Phòng *:", cb_room)
        f.addRow("Đơn vị *:", cb_unit)
        f.addRow("Người phụ trách *:", in_req)
        f.addRow("Số điện thoại:", in_phone)
        f.addRow("MSSV / Mã cán bộ:", in_sno)
        f.addRow("Mục đích sử dụng *:", in_purpose)
        lay.addLayout(f)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Gửi phiếu đăng ký", "PrimaryBtn", icon_name="check-circle")

        def _selected_room_name() -> str:
            idx = cb_room.currentIndex()
            if idx >= 0 and cb_room.currentText() == cb_room.itemText(idx) and cb_room.itemData(idx):
                return str(cb_room.itemData(idx))
            return cb_room.currentText().strip()

        def _ok():
            room_val = _selected_room_name()
            if not cb_campus.currentText().strip() or not room_val or not in_req.text().strip() or not in_purpose.toPlainText().strip():
                show_toast(dlg, "Vui lòng điền đầy đủ Cơ sở, Phòng, Người phụ trách và Mục đích", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            slot = cb_slot.currentText()
            parts = slot.split(" - ")
            st_time = parts[0] if len(parts) >= 1 else slot
            en_time = parts[1] if len(parts) >= 2 else slot
            room_val = _selected_room_name()
            phone_val = in_phone.text().strip()
            req_val = f"{in_req.text().strip()} ({phone_val})" if phone_val else in_req.text().strip()
            body = {
                "campus": cb_campus.currentText().strip(),
                "roomName": room_val,
                "bookingDate": de_date.date().toString("yyyy-MM-dd"),
                "startTime": st_time,
                "endTime": en_time,
                "unitName": cb_unit.currentText().strip(),
                "requester": req_val,
                "studentNo": in_sno.text().strip() or None,
                "purpose": f"[{sp_att.value()} người] {in_purpose.toPlainText().strip()}",
            }

            def _done(r):
                if r.ok:
                    show_toast(self, r.message, "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/rooms", body), _done, self)


# ============================================================
# 2. DEVICES PAGE
# ============================================================


class DevicesPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Quản lý thiết bị quét",
                "Quản lý máy quét NFC/QR, tạo mã ghép nối 6 ký tự và phân quyền cập nhật thẻ",
                [
                    make_btn("Tạo mã ghép nối", "PrimaryBtn", self._create_pairing_code, icon_name="plus"),
                    make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw"),
                ],
            )
        )

        # Pairing Code Banner (shown after generating a 6-char code)
        self.pair_banner = QFrame()
        self.pair_banner.setObjectName("AlertInfo")
        pb_row = QHBoxLayout(self.pair_banner)
        pb_row.setContentsMargins(14, 10, 14, 10)
        pb_row.setSpacing(12)
        self.lbl_pair_code = QLabel("")
        self.lbl_pair_code.setStyleSheet("color: #0369A1; font-size: 13px;")
        pb_row.addWidget(self.lbl_pair_code, 1)
        self._current_pair_code = ""
        pb_row.addWidget(make_btn("Sao chép mã", "OutlineBtn", self._copy_pair_code, icon_name="copy"))
        pb_row.addWidget(make_btn("", "GhostIconBtn", self.pair_banner.hide, icon_name="x"))
        self.pair_banner.hide()
        lay.addWidget(self.pair_banner)

        c, cl = make_card(12)
        self.tbl = QTableWidget(0, 7)
        self.tbl.setHorizontalHeaderLabels(
            ["Tên thiết bị", "Loại / Nền tảng", "Trạng thái", "Cập nhật RFID", "Lượt quét", "Hoạt động cuối", "Thao tác"]
        )
        style_table(self.tbl, 44)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(6, 92)
        cl.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget(
            "Chưa có thiết bị quét nào ghép nối",
            "Bấm '+ Tạo mã ghép nối' để kết nối ứng dụng quét di động hoặc trạm quét PC.",
            icon_name="cpu",
        )
        self.empty.hide()
        cl.addWidget(self.empty)
        lay.addWidget(c, 1)

    def _create_pairing_code(self) -> None:
        name, ok = QInputDialog.getText(self, "Tạo mã ghép nối thiết bị", "Tên gợi nhớ cho thiết bị (tùy chọn):")
        if not ok:
            return
        body = {"deviceName": name.strip()} if name.strip() else {}

        def _done(res):
            if res.ok:
                code = str(res.data.get("code") or "")
                exp = fmt_datetime(res.data.get("expiresAt"))
                self._current_pair_code = code
                self.lbl_pair_code.setText(
                    f"Mã ghép nối mới: <b style='font-size:16px;letter-spacing:2px;color:#1E3A5F'>{code}</b> "
                    f"&nbsp;•&nbsp; Hiệu lực đến: <b>{exp}</b> (10 phút)"
                )
                self.pair_banner.show()
                show_toast(self, f"Đã tạo mã ghép nối: {code}", "success")
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post("/devices/pairing-code", body), _done, self)

    def _copy_pair_code(self) -> None:
        if self._current_pair_code:
            QApplication.clipboard().setText(self._current_pair_code)
            show_toast(self, f"Đã sao chép mã: {self._current_pair_code}", "success")

    def refresh(self) -> None:
        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl.setVisible(len(rows) > 0)
            self.empty.setVisible(len(rows) == 0)
            self.tbl.setRowCount(len(rows))
            for i, d in enumerate(rows):
                did = d["id"]
                is_active = bool(d.get("isActive", True))
                can_rfid = bool(d.get("canUpdateRfid", False))
                scans = int((d.get("_count") or {}).get("scanLogs", 0))

                self.tbl.setItem(i, 0, QTableWidgetItem(str(d.get("name") or d.get("deviceName") or "—")))
                plat = f" • {vn_label(d.get('platform'))}" if d.get("platform") else ""
                self.tbl.setItem(i, 1, QTableWidgetItem(f"{vn_label(d.get('deviceType'))}{plat}"))

                btn_act = make_btn(
                    "Đang bật" if is_active else "Đang khóa",
                    "TableSuccessBtn" if is_active else "TableDangerBtn",
                    lambda _=False, x=did, cur=is_active: self._patch_device(x, {"isActive": not cur}),
                )
                self.tbl.setCellWidget(i, 2, wrap_cell_widget(btn_act))

                btn_rf = make_btn(
                    "Cho phép" if can_rfid else "Tắt",
                    "TableSuccessBtn" if can_rfid else "TableBtn",
                    lambda _=False, x=did, cur=can_rfid: self._patch_device(x, {"canUpdateRfid": not cur}),
                )
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(btn_rf))

                self.tbl.setCellWidget(i, 4, wrap_cell_widget(make_badge(f"{scans:,}", "#E0F2FE", "#1E3A5F")))
                self.tbl.setItem(i, 5, QTableWidgetItem(fmt_datetime(d.get("lastSeen"))))
                self.tbl.setCellWidget(
                    i,
                    6,
                    wrap_cell_widget(
                        make_btn("Xóa", "TableDangerBtn", lambda _=False, x=did, nm=str(d.get("name") or ""): self._delete_device(x, nm))
                    ),
                )

        run_async(lambda: self.api.get("/devices"), _done, self)

    def _patch_device(self, did: str, body: dict) -> None:
        def _done(r):
            if r.ok:
                show_toast(self, "Đã cập nhật thiết bị", "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/devices/{did}", body), _done, self)

    def _delete_device(self, did: str, name: str) -> None:
        if QMessageBox.question(self, "Thu hồi thiết bị", f"Xác nhận thu hồi và xóa thiết bị '{name}'?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/devices/{did}"), _done, self)


# ============================================================
# 3. AUDIT & SCAN LOGS PAGE (2 TABS MATCHING WEB LogsPage.tsx)
# ============================================================


class AuditLogsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Nhật ký hệ thống",
                "Theo dõi lịch sử quét NFC/QR/MSSV và nhật ký thao tác quản trị",
                [make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw")],
            )
        )

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Scan Logs (/scan-logs)
        c0, cl0 = make_card(12)
        self.tbl_scan = QTableWidget(0, 7)
        self.tbl_scan.setHorizontalHeaderLabels(
            ["Thời gian", "Loại", "Mã quét (RFID / QR / MSSV)", "Sinh viên", "Nguồn", "Trạng thái", "Xử lý"]
        )
        style_table(self.tbl_scan, 42)
        shdr = self.tbl_scan.horizontalHeader()
        shdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        shdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(6, QHeaderView.ResizeMode.ResizeToContents)
        cl0.addWidget(self.tbl_scan, 1)
        self.tabs.addTab(c0, "Lịch sử quét (0)")

        # Tab 1: Audit Logs (/audit-logs)
        c1, cl1 = make_card(12)
        self.tbl_audit = QTableWidget(0, 5)
        self.tbl_audit.setHorizontalHeaderLabels(["Thời gian", "Người thực hiện", "Hành động", "Đối tượng", "Chi tiết"])
        style_table(self.tbl_audit, 42)
        ahdr = self.tbl_audit.horizontalHeader()
        ahdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(4, QHeaderView.ResizeMode.Stretch)
        cl1.addWidget(self.tbl_audit, 1)
        self.tabs.addTab(c1, "Nhật ký quản trị (0)")

    def refresh(self) -> None:
        self.loading_bar.start()

        def _fetch():
            return (
                self.api.get("/scan-logs", {"limit": 200}),
                self.api.get("/audit-logs", {"limit": 200}),
            )

        def _done(pair):
            self.loading_bar.stop()
            r_scan, r_audit = pair

            scans = r_scan.data.get("data") or [] if r_scan.ok else []
            self.tabs.setTabText(0, f"Lịch sử quét ({len(scans)})")
            self.tbl_scan.setRowCount(len(scans))
            for i, l in enumerate(scans):
                stu = l.get("student") or {}
                sc = str(l.get("scanType") or "")
                sc_bg, sc_fg = ("#ECFDF5", "#047857") if sc == "NFC" else ("#E0F2FE", "#0369A1") if sc == "QR" else ("#F1F5F9", "#334155")
                st = str(l.get("status") or "")
                ok_st = st in ("SUCCESS", "RFID_REGISTERED", "RFID_REPLACED")
                self.tbl_scan.setItem(i, 0, QTableWidgetItem(fmt_datetime(l.get("createdAt"))))
                self.tbl_scan.setCellWidget(i, 1, wrap_cell_widget(make_badge(vn_label(sc), sc_bg, sc_fg)))
                self.tbl_scan.setItem(i, 2, QTableWidgetItem(str(l.get("maskedIdentifier") or "—")))
                self.tbl_scan.setItem(i, 3, QTableWidgetItem(f"{stu.get('fullName')} ({stu.get('studentNo')})" if stu else "—"))
                self.tbl_scan.setItem(i, 4, QTableWidgetItem(vn_label(l.get("source"))))
                self.tbl_scan.setCellWidget(
                    i,
                    5,
                    wrap_cell_widget(
                        make_badge(vn_label(st), "#ECFDF5" if ok_st else "#FFF1F2", "#047857" if ok_st else "#BE123C")
                    ),
                )
                rt = l.get("responseTime")
                self.tbl_scan.setItem(i, 6, QTableWidgetItem(f"{rt}ms" if rt else "—"))

            audits = r_audit.data.get("data") or [] if r_audit.ok else []
            self.tabs.setTabText(1, f"Nhật ký quản trị ({len(audits)})")
            self.tbl_audit.setRowCount(len(audits))
            for i, a in enumerate(audits):
                adm = a.get("admin") or {}
                nv = a.get("newValue")
                if isinstance(nv, dict):
                    details = " • ".join(
                        f"{k}: {', '.join(map(str, v)) if isinstance(v, list) else v}"
                        for k, v in list(nv.items())[:4]
                        if v is not None and v != ""
                    ) or "—"
                else:
                    details = str(nv) if nv else "—"
                self.tbl_audit.setItem(i, 0, QTableWidgetItem(fmt_datetime(a.get("createdAt"))))
                self.tbl_audit.setItem(i, 1, QTableWidgetItem(str(adm.get("fullName") or adm.get("username") or "Hệ thống")))
                self.tbl_audit.setItem(i, 2, QTableWidgetItem(vn_label(a.get("action"))))
                self.tbl_audit.setItem(i, 3, QTableWidgetItem(vn_label(a.get("targetType"))))
                item_det = QTableWidgetItem(details)
                item_det.setToolTip(details)
                self.tbl_audit.setItem(i, 4, item_det)

        run_async(_fetch, _done, self)


# ============================================================
# 4. ACCOUNTS PAGE (ADMIN CRUD + STUDENT PAGINATION/LOCK/PERMS)
# ============================================================


class AccountsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.stu_page = 1
        self.stu_total_pages = 1

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Quản lý tài khoản & Phân quyền",
                "Quản trị viên theo sơ đồ tổ chức HCMUE và phân quyền tài khoản sinh viên",
                [
                    make_btn("Tạo tài khoản", "PrimaryBtn", self._create_admin_dialog, icon_name="plus"),
                    make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw"),
                ],
            )
        )

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Admins & Staff
        t0 = QWidget()
        t0l = QVBoxLayout(t0)
        t0l.setContentsMargins(0, 8, 0, 0)
        c0, cl0 = make_card(12)
        self.tbl_admins = QTableWidget(0, 7)
        self.tbl_admins.setHorizontalHeaderLabels(
            ["Tài khoản", "Nhóm quyền", "Họ và tên", "Đơn vị / Chức vụ", "Đăng nhập cuối", "Trạng thái", "Thao tác"]
        )
        style_table(self.tbl_admins, 44)
        ahdr = self.tbl_admins.horizontalHeader()
        ahdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        ahdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        ahdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Fixed)
        ahdr.resizeSection(6, 232)
        cl0.addWidget(self.tbl_admins, 1)
        t0l.addWidget(c0, 1)
        self.tabs.addTab(t0, "Quản trị & Đơn vị (0)")

        # Tab 1: Student Accounts
        t1 = QWidget()
        t1l = QVBoxLayout(t1)
        t1l.setContentsMargins(0, 8, 0, 0)
        t1l.setSpacing(10)

        s_card, s_lay = make_card(12)
        srow = QHBoxLayout()
        srow.setSpacing(8)
        self.in_stu_search = QLineEdit()
        self.in_stu_search.setPlaceholderText("Tìm MSSV, họ tên, đơn vị sinh viên...")
        self.in_stu_search.returnPressed.connect(self._on_stu_search)
        srow.addWidget(self.in_stu_search, 1)
        srow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self._on_stu_search, icon_name="search"))
        s_lay.addLayout(srow)
        t1l.addWidget(s_card)

        c1, cl1 = make_card(12)
        self.tbl_stus = QTableWidget(0, 7)
        self.tbl_stus.setHorizontalHeaderLabels(
            ["MSSV", "Họ và tên", "Đơn vị", "Khóa", "Trạng thái", "Quyền đang cấp", "Thao tác"]
        )
        style_table(self.tbl_stus, 44)
        shdr = self.tbl_stus.horizontalHeader()
        shdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        shdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        shdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Stretch)
        shdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Fixed)
        shdr.resizeSection(6, 272)
        cl1.addWidget(self.tbl_stus, 1)

        prow = QHBoxLayout()
        self.btn_stu_prev = make_btn("← Trang trước", "OutlineBtn", lambda: self._go_stu_page(self.stu_page - 1))
        self.lbl_stu_page = QLabel("Trang 1 / 1")
        self.lbl_stu_page.setObjectName("Muted")
        self.btn_stu_next = make_btn("Trang sau →", "OutlineBtn", lambda: self._go_stu_page(self.stu_page + 1))
        prow.addWidget(self.btn_stu_prev)
        prow.addStretch()
        prow.addWidget(self.lbl_stu_page)
        prow.addStretch()
        prow.addWidget(self.btn_stu_next)
        cl1.addLayout(prow)
        t1l.addWidget(c1, 1)
        self.tabs.addTab(t1, "Tài khoản Sinh viên (0)")

    def _on_stu_search(self) -> None:
        self.stu_page = 1
        self.refresh()

    def _go_stu_page(self, p: int) -> None:
        if 1 <= p <= self.stu_total_pages:
            self.stu_page = p
            self.refresh()

    def refresh(self) -> None:
        q = self.in_stu_search.text().strip()
        stu_params: dict = {"page": self.stu_page, "limit": 25}
        if q:
            stu_params["search"] = q

        self.loading_bar.start()

        def _fetch():
            return (self.api.get("/auth/admins"), self.api.get("/auth/student-accounts", stu_params))

        def _done(pair):
            self.loading_bar.stop()
            ra, rs = pair

            admins = ra.data.get("data") or [] if ra.ok else []
            self.tabs.setTabText(0, f"Quản trị & Đơn vị ({len(admins)})")
            self.tbl_admins.setRowCount(len(admins))
            for i, a in enumerate(admins):
                uname = str(a.get("username") or "")
                role = str(a.get("role") or "ADMIN")
                is_root = uname == "admin"
                is_super = is_root or role in ("ADMIN", "SUPER_ADMIN", "QUAN_TRI")
                active = bool(a.get("isActive", True))

                self.tbl_admins.setItem(i, 0, QTableWidgetItem(f"@{uname}" + (" ★" if is_super else "")))
                self.tbl_admins.setCellWidget(
                    i,
                    1,
                    wrap_cell_widget(make_badge("Quản trị viên" if is_super else ROLE_LABEL_MAP.get(role, role), "#F1F5F9", "#334155")),
                )
                self.tbl_admins.setItem(i, 2, QTableWidgetItem(str(a.get("fullName") or "")))
                unit_pos = " • ".join(p for p in (a.get("department"), a.get("position")) if p) or "—"
                self.tbl_admins.setItem(i, 3, QTableWidgetItem(unit_pos))
                self.tbl_admins.setItem(i, 4, QTableWidgetItem(fmt_datetime(a.get("lastLoginAt"))))
                self.tbl_admins.setCellWidget(
                    i,
                    5,
                    wrap_cell_widget(
                        make_badge(
                            "Đang hoạt động" if active else "Đã khóa",
                            "#ECFDF5" if active else "#FFF1F2",
                            "#047857" if active else "#BE123C",
                        )
                    ),
                )

                btns = [make_btn("Reset MK", "TableBtn", lambda _=False, item=a: self._reset_admin_pw(item))]
                if not is_root:
                    btns.append(
                        make_btn(
                            "Khóa" if active else "Mở khóa",
                            "TableDangerBtn" if active else "TableSuccessBtn",
                            lambda _=False, item=a: self._toggle_admin_active(item),
                        )
                    )
                    btns.append(make_btn("Xóa", "TableDangerBtn", lambda _=False, item=a: self._delete_admin(item)))
                self.tbl_admins.setCellWidget(i, 6, wrap_cell_widget(*btns, spacing=4))

            stus = rs.data.get("data") or [] if rs.ok else []
            pg = rs.data.get("pagination") or {} if rs.ok else {}
            total_s = int(pg.get("total", len(stus)))
            self.stu_total_pages = max(1, int(pg.get("totalPages", 1)))
            self.tabs.setTabText(1, f"Tài khoản Sinh viên ({total_s:,})")
            self.lbl_stu_page.setText(f"Trang {self.stu_page} / {self.stu_total_pages} ({total_s:,} SV)")
            self.btn_stu_prev.setEnabled(self.stu_page > 1)
            self.btn_stu_next.setEnabled(self.stu_page < self.stu_total_pages)

            perm_labels = {
                "canManageAttendance": "Điểm danh",
                "canManageVolunteer": "QL Tình nguyện",
                "canCreateActivity": "Tạo HĐ",
                "canBookRoom": "Mượn phòng",
            }
            self.tbl_stus.setRowCount(len(stus))
            for i, s in enumerate(stus):
                # FIX: backend /auth/student-accounts returns `username` (NOT `studentNo`)
                mssv = str(s.get("username") or s.get("studentNo") or "—")
                perms = s.get("permissions") or {}
                active_p = [perm_labels[k] for k in perm_labels if perms.get(k)]
                is_locked = bool(s.get("isLocked"))
                is_act = bool(s.get("isActivated"))

                self.tbl_stus.setItem(i, 0, QTableWidgetItem(mssv))
                self.tbl_stus.setItem(i, 1, QTableWidgetItem(str(s.get("fullName") or "")))
                self.tbl_stus.setItem(i, 2, QTableWidgetItem(str(s.get("department") or "—")))
                self.tbl_stus.setItem(i, 3, QTableWidgetItem(str(s.get("cohort") or "—")))

                if is_locked:
                    st_badge = make_badge("Đã khóa", "#FFF1F2", "#BE123C")
                elif is_act:
                    st_badge = make_badge("Đã kích hoạt", "#ECFDF5", "#047857")
                else:
                    st_badge = make_badge("Chưa kích hoạt", "#FEF3C7", "#B45309")
                self.tbl_stus.setCellWidget(i, 4, wrap_cell_widget(st_badge))

                self.tbl_stus.setItem(i, 5, QTableWidgetItem(", ".join(active_p) if active_p else "Sinh viên thường"))

                btns = [
                    make_btn("Phân quyền", "TableSuccessBtn", lambda _=False, item=s: self._perm_dialog(item)),
                    make_btn(
                        "Mở khóa" if is_locked else "Khóa",
                        "TableSuccessBtn" if is_locked else "TableDangerBtn",
                        lambda _=False, item=s: self._toggle_student_lock(item),
                    ),
                    make_btn("Reset MK", "TableBtn", lambda _=False, item=s: self._reset_student_pw(item)),
                ]
                self.tbl_stus.setCellWidget(i, 6, wrap_cell_widget(*btns, spacing=4))

        run_async(_fetch, _done, self)

    def _create_admin_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Tạo tài khoản Quản trị / Đơn vị mới", 520)
        f = QFormLayout()
        f.setSpacing(9)

        cb_role = QComboBox()
        for code, lbl, _ in HCMUE_ROLES:
            cb_role.addItem(lbl, code)
        cb_role.setCurrentIndex(3)  # PHONG_CHUC_NANG

        cb_dept = QComboBox()
        cb_dept.setEditable(True)

        in_user = QLineEdit()
        in_user.setPlaceholderText("Tối thiểu 3 ký tự")
        in_pw = QLineEdit()
        in_pw.setEchoMode(QLineEdit.EchoMode.Password)
        in_pw.setPlaceholderText("Tối thiểu 6 ký tự")
        in_name = QLineEdit()
        in_pos = QLineEdit()
        in_email = QLineEdit()

        cb_book = QCheckBox("Đăng ký mượn phòng (canBookRoom)")
        cb_book.setChecked(True)
        cb_mrooms = QCheckBox("Quản lý phòng & cơ sở (canManageRooms)")
        cb_vol = QCheckBox("Quản lý tình nguyện (canManageVolunteer)")
        cb_vol.setChecked(True)
        cb_cre = QCheckBox("Tạo hoạt động tình nguyện (canCreateActivity)")
        cb_cre.setChecked(True)
        cb_att = QCheckBox("Quản lý điểm danh (canManageAttendance)")
        cb_att.setChecked(True)

        def _sync_role():
            code = cb_role.currentData()
            units = next((u for c, _, u in HCMUE_ROLES if c == code), [])
            cb_dept.clear()
            cb_dept.addItems(units)
            is_stu_role = code == "SINH_VIEN"
            cb_mrooms.setVisible(not is_stu_role)
            if is_stu_role:
                cb_mrooms.setChecked(False)

        cb_role.currentIndexChanged.connect(lambda _: _sync_role())
        _sync_role()

        f.addRow("Nhóm quyền *:", cb_role)
        f.addRow("Đơn vị / Khoa / Phòng:", cb_dept)
        f.addRow("Tên đăng nhập *:", in_user)
        f.addRow("Mật khẩu *:", in_pw)
        f.addRow("Họ và tên *:", in_name)
        f.addRow("Chức vụ:", in_pos)
        f.addRow("Email:", in_email)
        lay.addLayout(f)

        pcard, play = make_card(10, soft=True)
        play.addWidget(QLabel("<b>Phân quyền chức năng:</b>"))
        for c in (cb_att, cb_vol, cb_cre, cb_book, cb_mrooms):
            play.addWidget(c)
        lay.addWidget(pcard)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Tạo tài khoản", "PrimaryBtn", icon_name="plus")

        def _ok():
            if len(in_user.text().strip()) < 3:
                show_toast(dlg, "Tên đăng nhập tối thiểu 3 ký tự", "warning")
                return
            if len(in_pw.text()) < 6:
                show_toast(dlg, "Mật khẩu tối thiểu 6 ký tự", "warning")
                return
            if not in_name.text().strip():
                show_toast(dlg, "Vui lòng nhập họ và tên", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            role_val = cb_role.currentData()
            perms = {
                "canBookRoom": cb_book.isChecked(),
                "canManageVolunteer": cb_vol.isChecked(),
                "canCreateActivity": cb_cre.isChecked(),
                "canManageAttendance": cb_att.isChecked(),
            }
            if role_val != "SINH_VIEN":
                perms["canManageRooms"] = cb_mrooms.isChecked()
            body: dict = {
                "username": in_user.text().strip(),
                "password": in_pw.text(),
                "role": role_val,
                "fullName": in_name.text().strip(),
                "permissions": perms,
            }
            if cb_dept.currentText().strip():
                body["department"] = cb_dept.currentText().strip()
            if in_pos.text().strip():
                body["position"] = in_pos.text().strip()
            if in_email.text().strip():
                body["email"] = in_email.text().strip()

            def _done(r):
                if r.ok:
                    show_toast(self, r.message, "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/auth/admins", body), _done, self)

    def _reset_admin_pw(self, a: dict) -> None:
        pw, ok = QInputDialog.getText(
            self,
            "Đặt lại mật khẩu quản trị",
            f"Nhập mật khẩu mới cho @{a.get('username')} (tối thiểu 8 ký tự):",
            QLineEdit.EchoMode.Password,
        )
        if not ok:
            return
        if len(pw.strip()) < 8:
            show_toast(self, "Mật khẩu mới phải có ít nhất 8 ký tự", "warning")
            return

        def _done(r):
            show_toast(self, f"Đã đặt lại mật khẩu cho @{a.get('username')}" if r.ok else r.message, "success" if r.ok else "error")

        run_async(lambda: self.api.patch(f"/auth/admins/{a['id']}", {"newPassword": pw.strip()}), _done, self)

    def _toggle_admin_active(self, a: dict) -> None:
        next_active = not bool(a.get("isActive", True))

        def _done(r):
            if r.ok:
                show_toast(self, "Đã mở khóa tài khoản" if next_active else "Đã khóa tài khoản", "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/auth/admins/{a['id']}", {"isActive": next_active}), _done, self)

    def _delete_admin(self, a: dict) -> None:
        if QMessageBox.question(self, "Xóa tài khoản", f"Xác nhận xóa vĩnh viễn tài khoản @{a.get('username')}?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/auth/admins/{a['id']}"), _done, self)

    def _perm_dialog(self, s: dict) -> None:
        mssv = str(s.get("username") or s.get("studentNo") or "")
        dlg, lay = make_dialog(self, f"Phân quyền sinh viên — {s.get('fullName', '')} ({mssv})", 430)
        perms = s.get("permissions") or {}
        # FIX: backend STUDENT_PERMISSION_KEYS uses `canBookRoom`, NOT `canManageRooms`!
        cb_att = QCheckBox("Quản lý điểm danh (canManageAttendance)")
        cb_att.setChecked(bool(perms.get("canManageAttendance")))
        cb_cre = QCheckBox("Tạo hoạt động tình nguyện (canCreateActivity)")
        cb_cre.setChecked(bool(perms.get("canCreateActivity")))
        cb_vol = QCheckBox("Quản lý hoạt động tình nguyện (canManageVolunteer)")
        cb_vol.setChecked(bool(perms.get("canManageVolunteer")))
        cb_book = QCheckBox("Đăng ký mượn phòng (canBookRoom)")
        cb_book.setChecked(bool(perms.get("canBookRoom")))

        for c in (cb_att, cb_cre, cb_vol, cb_book):
            lay.addWidget(c)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu phân quyền", "PrimaryBtn", dlg.accept, icon_name="check-circle"))
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "permissions": {
                    "canManageAttendance": cb_att.isChecked(),
                    "canCreateActivity": cb_cre.isChecked(),
                    "canManageVolunteer": cb_vol.isChecked(),
                    "canBookRoom": cb_book.isChecked(),
                }
            }

            def _done(r):
                if r.ok:
                    show_toast(self, r.message, "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.patch(f"/auth/student-accounts/{s['id']}/permissions", body), _done, self)

    def _toggle_student_lock(self, s: dict) -> None:
        mssv = str(s.get("username") or s.get("studentNo") or "")
        next_locked = not bool(s.get("isLocked"))
        msg = f"Khóa tài khoản sinh viên {mssv}?" if next_locked else f"Mở khóa tài khoản sinh viên {mssv}?"
        if QMessageBox.question(self, "Trạng thái tài khoản", msg) != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/auth/student-accounts/{s['id']}/lock", {"isLocked": next_locked}), _done, self)

    def _reset_student_pw(self, s: dict) -> None:
        mssv = str(s.get("username") or s.get("studentNo") or "")
        if QMessageBox.question(self, "Đặt lại mật khẩu", f"Đặt lại mật khẩu của {mssv} về MSSV mặc định?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post(f"/auth/student-accounts/{s['id']}/reset-password"), _done, self)


# ============================================================
# 5. IMPORT PAGE (NEW — 100% PARITY WITH WEB ImportPage.tsx)
# ============================================================


class ImportPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.selected_path: str = ""

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Nhập dữ liệu từ Excel",
                "Hỗ trợ nhập danh sách sinh viên, thẻ RFID và kết quả ngày tình nguyện kèm chế độ chạy thử",
                [make_btn("Làm mới lịch sử", "OutlineBtn", self.refresh, icon_name="refresh-cw")],
            )
        )

        # Upload Form Card
        ucard, ulay = make_card(16)
        top_row = QHBoxLayout()
        top_row.setSpacing(10)

        self.cb_type = QComboBox()
        self.cb_type.addItem("Danh sách Sinh viên & RFID", "RFID")
        self.cb_type.addItem("Kết quả hoạt động tình nguyện", "VOLUNTEER")
        self.cb_type.setMinimumWidth(240)

        self.in_file = QLineEdit()
        self.in_file.setReadOnly(True)
        self.in_file.setPlaceholderText("Chưa chọn tệp Excel (.xlsx, .xls)...")

        btn_pick = make_btn("Chọn tệp Excel", "OutlineBtn", self._pick_file, icon_name="file-spreadsheet")
        btn_tpl = make_btn("Tải tệp mẫu", "OutlineBtn", self._download_template, icon_name="download")

        top_row.addWidget(QLabel("Loại dữ liệu:"))
        top_row.addWidget(self.cb_type)
        top_row.addWidget(self.in_file, 1)
        top_row.addWidget(btn_pick)
        top_row.addWidget(btn_tpl)
        ulay.addLayout(top_row)

        bot_row = QHBoxLayout()
        self.cb_dry_run = QCheckBox("Chạy thử kiểm tra dữ liệu trước khi ghi vào cơ sở dữ liệu (dryRun)")
        self.cb_dry_run.setChecked(True)
        self.cb_dry_run.toggled.connect(self._sync_btn_label)
        self.btn_upload = make_btn("Kiểm tra dữ liệu", "PrimaryBtn", self._do_upload, icon_name="upload")
        self.btn_upload.setEnabled(False)
        bot_row.addWidget(self.cb_dry_run, 1)
        bot_row.addWidget(self.btn_upload)
        ulay.addLayout(bot_row)

        # Summary Result Panel (hidden until first run)
        self.res_card, self.res_lay = make_card(12, soft=True)
        self.res_grid = QGridLayout()
        self.res_grid.setSpacing(8)
        self.res_kpis = {
            "total": make_kpi_card("Tổng dòng", "0", "", "#0F172A"),
            "inserted": make_kpi_card("Thêm mới", "0", "", "#047857"),
            "updated": make_kpi_card("Cập nhật", "0", "", "#1E3A5F"),
            "conflict": make_kpi_card("Xung đột", "0", "", "#B45309"),
            "failed": make_kpi_card("Lỗi", "0", "", "#BE123C"),
            "skipped": make_kpi_card("Bỏ qua", "0", "", "#64748B"),
        }
        for idx, k in enumerate(("total", "inserted", "updated", "conflict", "failed", "skipped")):
            self.res_grid.addWidget(self.res_kpis[k], 0, idx)
        self.res_lay.addLayout(self.res_grid)

        self.txt_details = QPlainTextEdit()
        self.txt_details.setReadOnly(True)
        self.txt_details.setMaximumHeight(110)
        self.txt_details.hide()
        self.res_lay.addWidget(self.txt_details)
        self.res_card.hide()
        ulay.addWidget(self.res_card)
        lay.addWidget(ucard)

        # Import History Table
        hcard, hlay = make_card(12)
        ht = QLabel("Lịch sử nhập dữ liệu Excel")
        ht.setObjectName("SectionTitle")
        hlay.addWidget(ht)

        self.tbl = QTableWidget(0, 7)
        self.tbl.setHorizontalHeaderLabels(
            ["Thời gian", "Tên tệp", "Người thực hiện", "Tổng dòng", "Thêm mới", "Xung đột", "Bỏ qua"]
        )
        style_table(self.tbl, 42)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.ResizeToContents)
        hlay.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget("Chưa có lịch sử nhập tệp Excel nào", "", icon_name="upload")
        self.empty.hide()
        hlay.addWidget(self.empty)
        lay.addWidget(hcard, 1)

    def _sync_btn_label(self) -> None:
        self.btn_upload.setText("Kiểm tra dữ liệu" if self.cb_dry_run.isChecked() else "Nhập dữ liệu ngay")

    def _pick_file(self) -> None:
        path, _ = QFileDialog.getOpenFileName(self, "Chọn tệp Excel", "", "Excel (*.xlsx *.xls)")
        if not path:
            return
        self.selected_path = path
        kb = os.path.getsize(path) / 1024.0
        self.in_file.setText(f"{os.path.basename(path)} ({kb:.1f} KB)")
        self.btn_upload.setEnabled(True)

    def _download_template(self) -> None:
        imp_type = str(self.cb_type.currentData() or "RFID")
        default_name = "mau-import-sinh-vien-rfid.xlsx" if imp_type == "RFID" else "mau-import-tinh-nguyen.xlsx"
        path, _ = QFileDialog.getSaveFileName(self, "Lưu tệp mẫu Excel", default_name, "Excel (*.xlsx)")
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể tải tệp mẫu Excel", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã tải tệp mẫu: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes("/import/template", {"type": imp_type}), _done, self)

    def _do_upload(self) -> None:
        if not self.selected_path or not os.path.exists(self.selected_path):
            show_toast(self, "Vui lòng chọn tệp Excel hợp lệ", "warning")
            return
        imp_type = str(self.cb_type.currentData() or "RFID")
        dry_run = self.cb_dry_run.isChecked()
        if not dry_run:
            if (
                QMessageBox.question(
                    self,
                    "Xác nhận nhập dữ liệu",
                    f"Nhập tệp '{os.path.basename(self.selected_path)}' vào cơ sở dữ liệu ({imp_type})?",
                )
                != QMessageBox.StandardButton.Yes
            ):
                return

        self.btn_upload.setEnabled(False)
        self.loading_bar.start()

        def _upload():
            with open(self.selected_path, "rb") as fh:
                content = fh.read()
            files = {
                "file": (
                    os.path.basename(self.selected_path),
                    content,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            }
            data = {"type": imp_type, "dryRun": "true" if dry_run else "false"}
            return self.api.post("/import/excel", files=files, data=data)

        def _done(res):
            self.loading_bar.stop()
            self.btn_upload.setEnabled(True)
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            s = res.data.get("summary") or {}
            self.res_kpis["total"]._value_label.setText(str(s.get("totalRows", 0)))  # type: ignore[attr-defined]
            self.res_kpis["inserted"]._value_label.setText(str(s.get("insertedRows", 0)))  # type: ignore[attr-defined]
            self.res_kpis["updated"]._value_label.setText(str(s.get("updatedRows", 0)))  # type: ignore[attr-defined]
            self.res_kpis["conflict"]._value_label.setText(str(s.get("conflictRows", 0)))  # type: ignore[attr-defined]
            self.res_kpis["failed"]._value_label.setText(str(s.get("failedRows", 0)))  # type: ignore[attr-defined]
            self.res_kpis["skipped"]._value_label.setText(str(s.get("skippedRows", 0)))  # type: ignore[attr-defined]

            details: list[str] = []
            section_titles = {
                "conflicts": "XUNG ĐỘT",
                "errors": "LỖI DỮ LIỆU",
                "warnings": "CẢNH BÁO",
            }
            for key_list in ("conflicts", "errors", "warnings"):
                items = s.get(key_list)
                if isinstance(items, list) and items:
                    details.append(f"[{section_titles.get(key_list, key_list.upper())}]")
                    for it in items[:50]:
                        if isinstance(it, dict):
                            row_num = it.get("row") or it.get("rowNumber") or it.get("line")
                            reason = it.get("reason") or it.get("message") or it.get("error") or ""
                            sno = it.get("studentNo") or it.get("mssv") or ""
                            prefix = f"Dòng {row_num}: " if row_num is not None else ""
                            sno_part = f"[{sno}] " if sno else ""
                            text_line = f"{prefix}{sno_part}{reason}".strip()
                            if not text_line:
                                text_line = ", ".join(f"{k}: {v}" for k, v in it.items() if v is not None)
                            details.append(f"  • {text_line}")
                        else:
                            details.append(f"  • {it}")
            if details:
                self.txt_details.setPlainText("\n".join(details))
                self.txt_details.show()
            else:
                self.txt_details.hide()

            self.res_card.show()
            show_toast(
                self,
                "Chạy thử kiểm tra dữ liệu hoàn tất!" if dry_run else "Đã nhập dữ liệu từ Excel thành công!",
                "success",
            )
            if not dry_run:
                self.refresh()

        run_async(_upload, _done, self)

    def refresh(self) -> None:
        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl.setVisible(len(rows) > 0)
            self.empty.setVisible(len(rows) == 0)
            self.tbl.setRowCount(len(rows))
            for i, h in enumerate(rows):
                adm = h.get("admin") or {}
                self.tbl.setItem(i, 0, QTableWidgetItem(fmt_datetime(h.get("createdAt"))))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(h.get("fileName") or "—")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(adm.get("fullName") or adm.get("username") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(str(h.get("totalRows", 0))))
                self.tbl.setCellWidget(i, 4, wrap_cell_widget(make_badge(str(h.get("insertedRows", 0)), "#ECFDF5", "#047857")))
                cf = int(h.get("conflictRows", 0))
                self.tbl.setCellWidget(
                    i, 5, wrap_cell_widget(make_badge(str(cf), "#FEF3C7" if cf else "#F1F5F9", "#B45309" if cf else "#64748B"))
                )
                self.tbl.setItem(i, 6, QTableWidgetItem(str(h.get("skippedRows", 0))))

        run_async(lambda: self.api.get("/import/history"), _done, self)


# ============================================================
# 6. SETTINGS & PROFILE PAGE
# ============================================================


class SettingsPage(QWidget):
    def __init__(self, api: ApiClient, on_profile_updated: Optional[Callable[[UserSession], None]] = None):
        super().__init__()
        self.api = api
        self.on_profile_updated = on_profile_updated
        self._settings_map: dict[str, str] = {}

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        self.loading_bar = LoadingBar()
        root.addWidget(self.loading_bar)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        inner = QWidget()
        lay = QVBoxLayout(inner)
        lay.setContentsMargins(20, 14, 20, 22)
        lay.setSpacing(14)

        lay.addWidget(
            page_header(
                "Cài đặt & Tài khoản",
                "Cập nhật hồ sơ cá nhân, đổi mật khẩu, cấu hình hệ thống và kiểm tra phiên bản",
                [make_btn("Kiểm tra cập nhật", "OutlineBtn", self._check_update, icon_name="download")],
            )
        )

        # Row 1: Profile Edit + Change Password side by side
        row1 = QHBoxLayout()
        row1.setSpacing(14)

        # Profile Edit Card (PATCH /auth/profile)
        prof_card, prof_lay = make_card(16)
        pt0 = QLabel("Thông tin tài khoản cá nhân")
        pt0.setObjectName("SectionTitle")
        prof_lay.addWidget(pt0)

        sess = self.api.session
        pf0 = QFormLayout()
        pf0.setSpacing(9)
        self.in_prof_name = QLineEdit(sess.full_name if sess else "")
        self.in_prof_code = QLineEdit(sess.staff_code if sess else "")
        self.in_prof_pos = QLineEdit(sess.position if sess else "")
        self.in_prof_dept = QLineEdit(sess.department if sess else "")
        self.in_prof_email = QLineEdit(sess.email if sess else "")
        self.in_prof_phone = QLineEdit(sess.phone if sess else "")
        is_pure_student = bool(sess and sess.is_student and not sess.is_delegated)
        is_delegated_student = bool(sess and sess.is_student and sess.is_delegated)
        if is_pure_student:
            for fld in (
                self.in_prof_name,
                self.in_prof_code,
                self.in_prof_pos,
                self.in_prof_dept,
                self.in_prof_email,
                self.in_prof_phone,
            ):
                fld.setReadOnly(True)
        elif is_delegated_student:
            for fld in (
                self.in_prof_name,
                self.in_prof_code,
                self.in_prof_pos,
                self.in_prof_dept,
                self.in_prof_email,
            ):
                fld.setReadOnly(True)

        pf0.addRow("Họ và tên *:", self.in_prof_name)
        pf0.addRow("Mã cán bộ / MSSV:", self.in_prof_code)
        pf0.addRow("Chức vụ:", self.in_prof_pos)
        pf0.addRow("Đơn vị:", self.in_prof_dept)
        pf0.addRow("Email:", self.in_prof_email)
        pf0.addRow("Số điện thoại:", self.in_prof_phone)
        prof_lay.addLayout(pf0)

        prow0 = QHBoxLayout()
        prow0.addStretch()
        self.btn_save_profile = make_btn(
            "Lưu số điện thoại" if is_delegated_student else "Lưu hồ sơ",
            "PrimaryBtn",
            self._save_profile,
            icon_name="check-circle",
        )
        if is_pure_student:
            self.btn_save_profile.setEnabled(False)
            self.btn_save_profile.hide()
        prow0.addWidget(self.btn_save_profile)
        prof_lay.addLayout(prow0)
        prof_lay.addStretch()

        # Password Card
        pw_card, pw_lay = make_card(16)
        pt1 = QLabel("Đổi mật khẩu tài khoản")
        pt1.setObjectName("SectionTitle")
        pw_lay.addWidget(pt1)
        min_len = 6 if is_pure_student else 8
        pw_hint = QLabel(f"Mật khẩu mới tối thiểu {min_len} ký tự và phải khác mật khẩu hiện tại.")
        pw_hint.setObjectName("Muted")
        pw_lay.addWidget(pw_hint)

        pf1 = QFormLayout()
        pf1.setSpacing(9)
        self.in_cur = QLineEdit()
        self.in_cur.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new = QLineEdit()
        self.in_new.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new.setPlaceholderText(f"Tối thiểu {min_len} ký tự")
        self.in_confirm = QLineEdit()
        self.in_confirm.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_confirm.setPlaceholderText("Nhập lại mật khẩu mới")
        pf1.addRow("Mật khẩu hiện tại *:", self.in_cur)
        pf1.addRow("Mật khẩu mới *:", self.in_new)
        pf1.addRow("Xác nhận mật khẩu *:", self.in_confirm)
        pw_lay.addLayout(pf1)

        prow1 = QHBoxLayout()
        prow1.addStretch()
        self.btn_change_pw = make_btn("Cập nhật mật khẩu", "PrimaryBtn", self._change_pw, icon_name="key")
        prow1.addWidget(self.btn_change_pw)
        pw_lay.addLayout(prow1)
        pw_lay.addStretch()

        row1.addWidget(prof_card, 1)
        row1.addWidget(pw_card, 1)
        r1_wrap = QWidget()
        r1_wrap.setLayout(row1)
        lay.addWidget(r1_wrap)

        # System Settings Card (Super Admin only)
        self.is_super = bool(sess and sess.is_super_admin)
        if self.is_super:
            scard, slay = make_card(16)
            st = QLabel("Cấu hình hệ thống toàn trường")
            st.setObjectName("SectionTitle")
            slay.addWidget(st)

            self.cb_lookup = QCheckBox("Cho phép tra cứu ngày tình nguyện sau khi đăng nhập")
            self.cb_sound = QCheckBox("Phát âm thanh phản hồi khi quét thẻ NFC / mã QR")
            slay.addWidget(self.cb_lookup)
            slay.addWidget(self.cb_sound)

            sgrid = QFormLayout()
            sgrid.setSpacing(9)
            self.cb_default_mode = QComboBox()
            self.cb_default_mode.addItem("Đầu ca & Cuối ca (2 lượt)", "CHECK_IN_OUT")
            self.cb_default_mode.addItem("Điểm danh 1 lượt", "SINGLE_ROUND")

            self.sp_debounce = QSpinBox()
            self.sp_debounce.setRange(500, 30000)
            self.sp_debounce.setSingleStep(500)
            self.sp_debounce.setValue(3000)
            self.sp_debounce.setSuffix(" ms")

            self.sp_display = QSpinBox()
            self.sp_display.setRange(1000, 30000)
            self.sp_display.setSingleStep(500)
            self.sp_display.setValue(5000)
            self.sp_display.setSuffix(" ms")

            self.sp_target_days = QDoubleSpinBox()
            self.sp_target_days.setRange(0.0, 100.0)
            self.sp_target_days.setSingleStep(0.5)
            self.sp_target_days.setDecimals(1)
            self.sp_target_days.setSuffix(" ngày")

            self.sp_retention = QSpinBox()
            self.sp_retention.setRange(7, 3650)
            self.sp_retention.setValue(90)
            self.sp_retention.setSuffix(" ngày")

            sgrid.addRow("Chế độ điểm danh mặc định:", self.cb_default_mode)
            sgrid.addRow("Thời gian chống quét trùng:", self.sp_debounce)
            sgrid.addRow("Thời gian hiển thị kết quả quét:", self.sp_display)
            sgrid.addRow("Ngưỡng mục tiêu ngày TN:", self.sp_target_days)
            sgrid.addRow("Thời gian lưu giữ nhật ký:", self.sp_retention)
            slay.addLayout(sgrid)

            srow = QHBoxLayout()
            srow.addStretch()
            self.btn_save_sys = make_btn("Lưu cấu hình hệ thống", "PrimaryBtn", self._save_settings, icon_name="check-circle")
            srow.addWidget(self.btn_save_sys)
            slay.addLayout(srow)
            lay.addWidget(scard)

        # Health & Version Status Card
        hcard, hlay = make_card(16)
        ht_row = QHBoxLayout()
        ht = QLabel("Trạng thái máy chủ & Phiên bản ứng dụng")
        ht.setObjectName("SectionTitle")
        ht_row.addWidget(ht, 1)
        ht_row.addWidget(make_btn("Kiểm tra máy chủ", "OutlineBtn", self._load_health, icon_name="refresh-cw"))
        ht_row.addWidget(make_btn("Kiểm tra cập nhật", "PrimaryBtn", self._check_update, icon_name="download"))
        hlay.addLayout(ht_row)

        self.health_box = QFrame()
        self.health_box.setObjectName("AlertInfo")
        hb_l = QVBoxLayout(self.health_box)
        hb_l.setContentsMargins(12, 10, 12, 10)
        self.lbl_health = QLabel(f"Phiên bản Desktop Native: v{APP_VERSION} • Máy chủ: {self.api.server_url}")
        self.lbl_health.setWordWrap(True)
        self.lbl_health.setStyleSheet("color: #0F172A; font-size: 12.5px;")
        hb_l.addWidget(self.lbl_health)
        hlay.addWidget(self.health_box)
        lay.addWidget(hcard)

        lay.addStretch()
        scroll.setWidget(inner)
        root.addWidget(scroll, 1)

    def refresh(self) -> None:
        self._load_health()
        if self.is_super:
            self.loading_bar.start()

            def _done(res):
                self.loading_bar.stop()
                if not res.ok:
                    return
                d = res.data.get("data") or {}
                self._settings_map = {str(k): str(v) for k, v in d.items()}
                self.cb_lookup.setChecked(self._settings_map.get("VOLUNTEER_LOOKUP_ENABLED", "true").lower() == "true")
                self.cb_sound.setChecked(self._settings_map.get("SCAN_SOUND_ENABLED", "true").lower() == "true")
                idx = self.cb_default_mode.findData(self._settings_map.get("DEFAULT_ATTENDANCE_MODE", "CHECK_IN_OUT"))
                if idx >= 0:
                    self.cb_default_mode.setCurrentIndex(idx)
                try:
                    self.sp_debounce.setValue(int(self._settings_map.get("SCAN_DEBOUNCE_MS", "3000")))
                except Exception:
                    pass
                try:
                    self.sp_display.setValue(int(self._settings_map.get("RESULT_DISPLAY_MS", "5000")))
                except Exception:
                    pass
                try:
                    self.sp_target_days.setValue(float(self._settings_map.get("VOLUNTEER_TARGET_DAYS", "0")))
                except Exception:
                    pass
                try:
                    self.sp_retention.setValue(int(self._settings_map.get("LOG_RETENTION_DAYS", "90")))
                except Exception:
                    pass

            run_async(lambda: self.api.get("/settings"), _done, self)

    def _load_health(self) -> None:
        def _done(res):
            if res.ok and res.data.get("status") == "ok":
                self.health_box.setObjectName("AlertSuccess")
                self.health_box.style().unpolish(self.health_box)
                self.health_box.style().polish(self.health_box)
                tz = res.data.get("timezone", "Asia/Ho_Chi_Minh")
                self.lbl_health.setText(
                    f"<b>✓ Hệ thống máy chủ hoạt động bình thường</b> • Kết nối cơ sở dữ liệu ổn định<br>"
                    f"Máy chủ: {self.api.server_url} • Múi giờ: <b>{tz}</b> • Ứng dụng Desktop Native: <b>v{APP_VERSION}</b>"
                )
            else:
                self.health_box.setObjectName("AlertError")
                self.health_box.style().unpolish(self.health_box)
                self.health_box.style().polish(self.health_box)
                self.lbl_health.setText(
                    f"<b>✗ Không thể kiểm tra trạng thái máy chủ:</b> {res.message}<br>"
                    f"Ứng dụng Desktop Native: <b>v{APP_VERSION}</b>"
                )

        run_async(lambda: self.api.get("/health"), _done, self)

    def _check_update(self) -> None:
        try:
            from auto_updater import check_for_updates

            check_for_updates(self.window(), self.api.server_url, app_key="nfc", silent=False)
        except Exception as exc:
            show_toast(self, f"Lỗi kiểm tra cập nhật: {exc}", "error")

    def _save_profile(self) -> None:
        sess = self.api.session
        if not sess or (sess.is_student and not sess.is_delegated):
            return
        if sess.is_student and sess.is_delegated:
            body = {"phone": self.in_prof_phone.text().strip() or None}
            fn = sess.full_name
        else:
            fn = self.in_prof_name.text().strip()
            if not fn:
                show_toast(self, "Vui lòng nhập họ và tên", "warning")
                return
            body = {
                "fullName": fn,
                "staffCode": self.in_prof_code.text().strip() or None,
                "position": self.in_prof_pos.text().strip() or None,
                "department": self.in_prof_dept.text().strip() or None,
                "email": self.in_prof_email.text().strip() or None,
                "phone": self.in_prof_phone.text().strip() or None,
            }
        self.btn_save_profile.setEnabled(False)

        def _done(r):
            self.btn_save_profile.setEnabled(True)
            if r.ok:
                adm = r.data.get("admin")
                if isinstance(adm, dict) and self.api.session:
                    self.api.session.full_name = str(adm.get("fullName") or fn)
                    self.api.session.staff_code = str(adm.get("staffCode") or "")
                    self.api.session.position = str(adm.get("position") or "")
                    self.api.session.department = str(adm.get("department") or "")
                    self.api.session.email = str(adm.get("email") or "")
                    self.api.session.phone = str(adm.get("phone") or "")
                    if self.on_profile_updated:
                        self.on_profile_updated(self.api.session)
                show_toast(self, r.message, "success")
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch("/auth/profile", body), _done, self)

    def _change_pw(self) -> None:
        sess = self.api.session
        is_pure_student = bool(sess and sess.is_student and not sess.is_delegated)
        min_len = 6 if is_pure_student else 8

        cur = self.in_cur.text()
        new_pw = self.in_new.text()
        confirm = self.in_confirm.text()

        if not cur or not new_pw or not confirm:
            show_toast(self, "Vui lòng điền đầy đủ mật khẩu hiện tại, mật khẩu mới và xác nhận", "warning")
            return
        if len(new_pw) < min_len:
            show_toast(self, f"Mật khẩu mới phải có ít nhất {min_len} ký tự", "warning")
            return
        if new_pw != confirm:
            show_toast(self, "Mật khẩu xác nhận không khớp với mật khẩu mới", "warning")
            return

        path = "/auth/student/change-password" if is_pure_student else "/auth/change-password"
        body = {"currentPassword": cur, "newPassword": new_pw}
        self.btn_change_pw.setEnabled(False)

        def _done(r):
            self.btn_change_pw.setEnabled(True)
            if r.ok:
                self.in_cur.clear()
                self.in_new.clear()
                self.in_confirm.clear()
                show_toast(self, r.message, "success")
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post(path, body), _done, self)

    def _save_settings(self) -> None:
        payload = dict(self._settings_map)
        payload.update(
            {
                "VOLUNTEER_LOOKUP_ENABLED": "true" if self.cb_lookup.isChecked() else "false",
                "SCAN_SOUND_ENABLED": "true" if self.cb_sound.isChecked() else "false",
                "DEFAULT_ATTENDANCE_MODE": str(self.cb_default_mode.currentData() or "CHECK_IN_OUT"),
                "SCAN_DEBOUNCE_MS": str(self.sp_debounce.value()),
                "RESULT_DISPLAY_MS": str(self.sp_display.value()),
                "VOLUNTEER_TARGET_DAYS": f"{self.sp_target_days.value():g}",
                "LOG_RETENTION_DAYS": str(self.sp_retention.value()),
            }
        )
        self.btn_save_sys.setEnabled(False)

        def _done(r):
            self.btn_save_sys.setEnabled(True)
            if r.ok:
                self._settings_map = payload
                self.api.volunteer_lookup_enabled = self.cb_lookup.isChecked()
                show_toast(self, r.message, "success")
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.put("/settings", payload), _done, self)
