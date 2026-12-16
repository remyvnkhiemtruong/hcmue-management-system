"""Volunteer Activities Management — Auto-Shift Creator, Collapsible 2-Col Roster, Approvals & Logs."""

from __future__ import annotations

from PyQt6 import sip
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
    QPushButton,
    QScrollArea,
    QSpinBox,
    QStackedWidget,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import (
    ApiClient,
    fmt_date,
    fmt_datetime,
    run_async,
    sanitize_filename,
    save_bytes_file,
    strip_vn_accents,
    vn_label,
)
from .icons import svg_icon
from .theme import (
    EmptyStateWidget,
    LoadingBar,
    NullableDateEdit,
    make_badge,
    make_btn,
    make_card,
    make_dialog,
    page_header,
    show_toast,
    style_table,
    wrap_cell_widget,
)

_ACTIVITY_STATUSES = (
    "DRAFT",
    "REGISTRATION_OPEN",
    "REGISTRATION_CLOSED",
    "IN_PROGRESS",
    "PENDING_APPROVAL",
    "COMPLETED",
)

_SESSION_TIME_MAP = {
    "Sáng": "07:30 - 11:30",
    "Chiều": "13:30 - 17:00",
    "Tối": "18:00 - 21:00",
}


def _shift_sort_key(sh: dict) -> tuple[str, int, str]:
    date_part = str(sh.get("shiftDate") or "")[:10]
    lbl = strip_vn_accents(str(sh.get("sessionLabel") or ""))
    if "sang" in lbl:
        order = 0
    elif "chieu" in lbl:
        order = 1
    elif "toi" in lbl:
        order = 2
    else:
        order = 3
    return (date_part, order, str(sh.get("timeRange") or ""))


def _status_colors(st: str) -> tuple[str, str]:
    return {
        "REGISTRATION_OPEN": ("#ECFDF5", "#047857"),
        "IN_PROGRESS": ("#E0F2FE", "#0369A1"),
        "PENDING_APPROVAL": ("#FEF3C7", "#B45309"),
        "COMPLETED": ("#DCFCE7", "#15803D"),
        "REGISTRATION_CLOSED": ("#F1F5F9", "#475569"),
        "DRAFT": ("#F1F5F9", "#64748B"),
        "ARCHIVED": ("#F1F5F9", "#64748B"),
        "CANCELLED": ("#FFF1F2", "#BE123C"),
    }.get(st, ("#F1F5F9", "#475569"))


class ActivitiesPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.activities: list[dict] = []
        self.cur_activity: dict | None = None
        self.cur_shifts: list[dict] = []
        self.cur_regs: list[dict] = []
        self.cur_approvals: list[dict] = []
        self.cur_logs: list[dict] = []
        self.log_filter = "ALL"
        self._expanded_shifts: set[str] = set()
        self._expanded_activity_id: str = ""
        self._can_volunteer = bool(self.api.session and self.api.session.can_volunteer)
        self._can_manage = bool(self.api.session and self.api.session.is_real_admin and self.api.session.can_volunteer)

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        self.loading_bar = LoadingBar()
        root.addWidget(self.loading_bar)

        self.stack = QStackedWidget()
        root.addWidget(self.stack, 1)

        # Page 0: Activities List
        self.list_page = QWidget()
        ll = QVBoxLayout(self.list_page)
        ll.setContentsMargins(20, 14, 20, 16)
        ll.setSpacing(12)
        self.btn_create_act = make_btn("Tạo hoạt động", "PrimaryBtn", self._create_activity_dialog, icon_name="plus")
        self.btn_create_act.setVisible(bool(self.api.session and self.api.session.can_create_activity))
        ll.addWidget(
            page_header(
                "Hoạt động tình nguyện",
                "Quản lý đợt tình nguyện, lịch ca, phân nhóm công việc, xét duyệt và nhật ký",
                [
                    self.btn_create_act,
                    make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw"),
                ],
            )
        )

        # List Filter Bar
        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        frow.setSpacing(8)
        self.in_list_search = QLineEdit()
        self.in_list_search.setPlaceholderText("Tìm hoạt động theo tên...")
        self.in_list_search.returnPressed.connect(self.refresh)

        self.cb_list_status = QComboBox()
        self.cb_list_status.addItem("Tất cả trạng thái", "")
        for code in (*_ACTIVITY_STATUSES, "ARCHIVED"):
            self.cb_list_status.addItem(vn_label(code), code)
        self.cb_list_status.currentIndexChanged.connect(self.refresh)

        frow.addWidget(self.in_list_search, 1)
        frow.addWidget(self.cb_list_status)
        frow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self.refresh, icon_name="search"))
        flay.addLayout(frow)
        ll.addWidget(fcard)

        tcard, tlay = make_card(12)
        self.tbl_list = QTableWidget(0, 7)
        self.tbl_list.setHorizontalHeaderLabels(
            ["Tên hoạt động", "Ngày tổ chức", "Địa điểm", "Ngày TN", "ĐK / ĐD", "Trạng thái", "Thao tác"]
        )
        style_table(self.tbl_list, 44)
        lhdr = self.tbl_list.horizontalHeader()
        lhdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        lhdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        lhdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        lhdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        lhdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        lhdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        lhdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Fixed)
        lhdr.resizeSection(6, 118)
        self.tbl_list.cellDoubleClicked.connect(lambda r, _c: self._open_detail_row(r))
        tlay.addWidget(self.tbl_list, 1)

        self.empty_list = EmptyStateWidget(
            "Chưa có hoạt động tình nguyện nào",
            "Bấm '+ Tạo hoạt động' để khởi tạo đợt tình nguyện và lịch ca tự động.",
            icon_name="heart-handshake",
        )
        self.empty_list.hide()
        tlay.addWidget(self.empty_list)
        ll.addWidget(tcard, 1)
        self.stack.addWidget(self.list_page)

        # Page 1: Activity Detail (5 tabs identical to web)
        self.detail_page = QWidget()
        dl = QVBoxLayout(self.detail_page)
        dl.setContentsMargins(20, 14, 20, 14)
        dl.setSpacing(10)

        top_bar = QHBoxLayout()
        top_bar.setSpacing(8)
        top_bar.addWidget(
            make_btn(
                "Quay lại danh sách",
                "OutlineBtn",
                lambda: (self.stack.setCurrentIndex(0), self.refresh()),
                icon_name="arrow-left",
            )
        )
        top_bar.addStretch()
        top_bar.addWidget(make_btn("Sao chép liên kết ĐK", "OutlineBtn", self._copy_link, icon_name="copy"))
        top_bar.addWidget(
            make_btn(
                "Làm mới",
                "OutlineBtn",
                lambda: self._open_detail(self.cur_activity["id"]) if self.cur_activity else None,
                icon_name="refresh-cw",
            )
        )
        self.btn_del_act = make_btn("Xóa hoạt động", "DangerBtn", self._delete_activity, icon_name="trash-2")
        self.btn_del_act.setVisible(self._can_manage)
        top_bar.addWidget(self.btn_del_act)
        dl.addLayout(top_bar)

        hcard, hlay = make_card(14)
        h_top = QHBoxLayout()
        self.lbl_det_name = QLabel("")
        self.lbl_det_name.setObjectName("PageTitle")
        self.lbl_det_name.setWordWrap(True)
        self.badge_det_status = make_badge("—", "#F1F5F9", "#475569")
        h_top.addWidget(self.lbl_det_name, 1)
        h_top.addWidget(self.badge_det_status)
        hlay.addLayout(h_top)
        self.lbl_det_meta = QLabel("")
        self.lbl_det_meta.setObjectName("Muted")
        hlay.addWidget(self.lbl_det_meta)
        dl.addWidget(hcard)

        self.det_tabs = QTabWidget()
        dl.addWidget(self.det_tabs, 1)

        # Tab 0: Scrollable Overview Form
        ov_scroll = QScrollArea()
        ov_scroll.setWidgetResizable(True)
        tab_ov = QWidget()
        ov_wrap = QVBoxLayout(tab_ov)
        ov_wrap.setContentsMargins(2, 8, 4, 8)
        ov_card, ov_lay = make_card(16)
        f = QFormLayout()
        f.setSpacing(10)

        self.ed_name = QLineEdit()
        self.ed_date = NullableDateEdit("Có ngày tổ chức")
        self.ed_days = QDoubleSpinBox()
        self.ed_days.setRange(0.0, 30.0)
        self.ed_days.setSingleStep(0.5)
        self.ed_days.setDecimals(2)
        self.ed_days.setSuffix(" ngày")
        self.ed_loc = QLineEdit()
        self.ed_org = QLineEdit()
        self.ed_cap = QSpinBox()
        self.ed_cap.setRange(0, 100000)
        self.ed_cap.setSpecialValueText("Không giới hạn")
        self.ed_status = QComboBox()
        for code in _ACTIVITY_STATUSES:
            self.ed_status.addItem(vn_label(code), code)
        self.ed_req_reg = QCheckBox("Yêu cầu sinh viên đăng ký trước khi điểm danh")
        self.ed_desc = QPlainTextEdit()
        self.ed_desc.setMinimumHeight(110)
        self.ed_desc.setMaximumHeight(160)

        f.addRow("Tên hoạt động *:", self.ed_name)
        f.addRow("Ngày tổ chức:", self.ed_date)
        f.addRow("Số ngày TN / buổi:", self.ed_days)
        f.addRow("Địa điểm:", self.ed_loc)
        f.addRow("Đơn vị tổ chức:", self.ed_org)
        f.addRow("Số lượng tối đa:", self.ed_cap)
        f.addRow("Trạng thái:", self.ed_status)
        f.addRow("", self.ed_req_reg)
        f.addRow("Mô tả chi tiết:", self.ed_desc)
        ov_lay.addLayout(f)

        ov_btn_row = QHBoxLayout()
        ov_btn_row.addStretch()
        self.btn_save_ov = make_btn("Lưu thay đổi", "PrimaryBtn", self._save_overview, icon_name="check-circle")
        self.btn_save_ov.setVisible(self._can_manage)
        ov_btn_row.addWidget(self.btn_save_ov)
        ov_lay.addLayout(ov_btn_row)
        for ed_w in (
            self.ed_name,
            self.ed_date,
            self.ed_days,
            self.ed_loc,
            self.ed_org,
            self.ed_cap,
            self.ed_status,
            self.ed_req_reg,
            self.ed_desc,
        ):
            ed_w.setEnabled(self._can_manage)
        ov_wrap.addWidget(ov_card)
        ov_wrap.addStretch()
        ov_scroll.setWidget(tab_ov)
        self.det_tabs.addTab(ov_scroll, "Thông tin chi tiết")

        # Tab 1: Shifts & Groups
        tab_sh = QWidget()
        sh_wrap = QVBoxLayout(tab_sh)
        sh_wrap.setContentsMargins(0, 8, 0, 0)
        sh_wrap.setSpacing(10)
        sh_top = QHBoxLayout()
        sh_lbl = QLabel("Quản lý lịch ca & phân nhóm công việc (bấm vào tiêu đề ca để đóng/mở danh sách)")
        sh_lbl.setObjectName("Muted")
        sh_top.addWidget(sh_lbl, 1)
        sh_top.addWidget(make_btn("Mở tất cả", "OutlineBtn", self._expand_all_shifts))
        sh_top.addWidget(make_btn("Thu gọn", "OutlineBtn", self._collapse_all_shifts))
        self.btn_add_shift = make_btn("Thêm ca", "PrimaryBtn", self._add_shift_dialog, icon_name="plus")
        self.btn_export_all_shifts = make_btn("Xuất Excel tất cả ca", "OutlineBtn", lambda: self._export_shifts(None), icon_name="download")
        self.btn_add_shift.setVisible(self._can_manage)
        self.btn_export_all_shifts.setVisible(self._can_manage)
        sh_top.addWidget(self.btn_add_shift)
        sh_top.addWidget(self.btn_export_all_shifts)
        sh_wrap.addLayout(sh_top)

        sh_scroll = QScrollArea()
        sh_scroll.setWidgetResizable(True)
        self.sh_container = QWidget()
        self.sh_lay = QVBoxLayout(self.sh_container)
        self.sh_lay.setContentsMargins(0, 0, 4, 0)
        self.sh_lay.setSpacing(10)
        sh_scroll.setWidget(self.sh_container)
        sh_wrap.addWidget(sh_scroll, 1)
        self.det_tabs.addTab(tab_sh, "Lịch ca (0)")

        # Tab 2: Registrations
        tab_reg = QWidget()
        reg_lay = QVBoxLayout(tab_reg)
        reg_lay.setContentsMargins(0, 8, 0, 0)
        reg_lay.setSpacing(10)
        self.add_reg_wrap = QWidget()
        add_reg_row = QHBoxLayout(self.add_reg_wrap)
        add_reg_row.setContentsMargins(0, 0, 0, 0)
        add_reg_row.setSpacing(8)
        self.in_add_reg = QLineEdit()
        self.in_add_reg.setPlaceholderText("Nhập MSSV cần bổ sung (hoặc nhiều MSSV cách nhau bằng dấu phẩy)...")
        self.in_add_reg.returnPressed.connect(self._add_registration)
        add_reg_row.addWidget(self.in_add_reg, 1)
        add_reg_row.addWidget(make_btn("Thêm đăng ký", "PrimaryBtn", self._add_registration, icon_name="plus"))
        self.add_reg_wrap.setVisible(self._can_manage)
        reg_lay.addWidget(self.add_reg_wrap)

        self.tbl_regs = QTableWidget(0, 6)
        self.tbl_regs.setHorizontalHeaderLabels(["STT", "MSSV", "Họ và tên", "Đơn vị", "Khóa", "Thời gian đăng ký"])
        style_table(self.tbl_regs, 40)
        rhdr = self.tbl_regs.horizontalHeader()
        rhdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        rhdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        rhdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        rhdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        rhdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        rhdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        reg_lay.addWidget(self.tbl_regs, 1)
        self.det_tabs.addTab(tab_reg, "Danh sách đăng ký (0)")

        # Tab 3: Approvals
        tab_app = QWidget()
        app_lay = QVBoxLayout(tab_app)
        app_lay.setContentsMargins(0, 8, 0, 0)
        app_lay.setSpacing(10)
        app_top = QHBoxLayout()
        app_hint = QLabel("Chỉ sinh viên điểm danh đủ Đầu ca (Vào) và Cuối ca (Ra) trong cùng 1 buổi mới đủ điều kiện cộng ngày TN.")
        app_hint.setObjectName("Muted")
        app_top.addWidget(app_hint, 1)
        self.btn_approve_bulk = make_btn("Duyệt tất cả đủ điều kiện", "PrimaryBtn", self._approve_bulk, icon_name="check-circle")
        self.btn_approve_bulk.setVisible(self._can_manage)
        app_top.addWidget(self.btn_approve_bulk)
        app_lay.addLayout(app_top)

        self.tbl_apps = QTableWidget(0, 6)
        self.tbl_apps.setHorizontalHeaderLabels(["MSSV", "Họ tên", "Điểm danh (Vào / Ra)", "Số ngày TN", "Trạng thái", "Thao tác"])
        style_table(self.tbl_apps, 46)
        ahdr = self.tbl_apps.horizontalHeader()
        ahdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        ahdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Fixed)
        ahdr.resizeSection(3, 118)
        ahdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        ahdr.setSectionResizeMode(5, QHeaderView.ResizeMode.Fixed)
        ahdr.resizeSection(5, 190)
        app_lay.addWidget(self.tbl_apps, 1)
        self.det_tabs.addTab(tab_app, "Xét duyệt (0)")

        # Tab 4: Logs
        tab_log = QWidget()
        log_lay = QVBoxLayout(tab_log)
        log_lay.setContentsMargins(0, 8, 0, 0)
        log_lay.setSpacing(10)
        log_tools = QHBoxLayout()
        log_tools.setSpacing(6)
        self.log_pills: dict[str, QPushButton] = {}
        for k, lbl in [
            ("ALL", "Tất cả (0)"),
            ("REGISTER", "Đăng ký / Bổ sung (0)"),
            ("CANCEL", "Hủy / Xóa (0)"),
            ("CHANGE_GROUP", "Chuyển nhóm (0)"),
        ]:
            b = make_btn(lbl, "PillBtn", lambda _=False, key=k: self._set_log_filter(key))
            self.log_pills[k] = b
            log_tools.addWidget(b)
        log_tools.addStretch()
        self.in_log_search = QLineEdit()
        self.in_log_search.setPlaceholderText("Tìm MSSV, họ tên, nhóm, quản trị viên...")
        self.in_log_search.setMaximumWidth(260)
        self.in_log_search.textChanged.connect(lambda _: self._render_logs())
        log_tools.addWidget(self.in_log_search)
        log_lay.addLayout(log_tools)

        self.tbl_logs = QTableWidget(0, 5)
        self.tbl_logs.setHorizontalHeaderLabels(["Thời gian", "Hành động", "Sinh viên", "Ca & Nhóm", "Thực hiện bởi"])
        style_table(self.tbl_logs, 42)
        lghdr = self.tbl_logs.horizontalHeader()
        lghdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        lghdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        lghdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        lghdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        lghdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        log_lay.addWidget(self.tbl_logs, 1)

        self.empty_logs = EmptyStateWidget("Chưa có nhật ký đăng ký / chuyển nhóm", "", icon_name="history")
        self.empty_logs.hide()
        log_lay.addWidget(self.empty_logs)
        self.det_tabs.addTab(tab_log, "Nhật ký (0)")
        self.det_tabs.setTabVisible(1, self._can_volunteer)
        self.det_tabs.setTabVisible(2, self._can_volunteer)
        self.det_tabs.setTabVisible(3, self._can_volunteer)
        self.det_tabs.setTabVisible(4, self._can_manage)

        self.stack.addWidget(self.detail_page)

    def refresh(self) -> None:
        params: dict = {}
        if self.in_list_search.text().strip():
            params["search"] = self.in_list_search.text().strip()
        if self.cb_list_status.currentData():
            params["status"] = self.cb_list_status.currentData()

        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            self.activities = res.data.get("data") or []
            has_rows = len(self.activities) > 0
            self.tbl_list.setVisible(has_rows)
            self.empty_list.setVisible(not has_rows)
            self.tbl_list.setRowCount(len(self.activities))

            for i, a in enumerate(self.activities):
                cnt = a.get("_count") or {}
                regs_c = int(cnt.get("registrations", 0))
                att_c = int(cnt.get("attendanceRecords", 0))
                st = str(a.get("status") or "")
                bg, fg = _status_colors(st)

                self.tbl_list.setItem(i, 0, QTableWidgetItem(str(a.get("name") or "")))
                self.tbl_list.setItem(i, 1, QTableWidgetItem(fmt_date(a.get("activityDate"))))
                self.tbl_list.setItem(i, 2, QTableWidgetItem(str(a.get("location") or "—")))
                self.tbl_list.setItem(i, 3, QTableWidgetItem(f"{a.get('volunteerDays', 0)} ngày"))
                self.tbl_list.setCellWidget(i, 4, wrap_cell_widget(make_badge(f"{regs_c} ĐK / {att_c} ĐD", "#F1F5F9", "#334155")))
                self.tbl_list.setCellWidget(i, 5, wrap_cell_widget(make_badge(vn_label(st), bg, fg)))
                self.tbl_list.setCellWidget(
                    i,
                    6,
                    wrap_cell_widget(make_btn("Quản lý →", "TableBtn", lambda _=False, aid=a.get("id"): self._open_detail(aid))),
                )

        run_async(lambda: self.api.get("/activities", params), _done, self)

    def _open_detail_row(self, row: int) -> None:
        if 0 <= row < len(self.activities):
            self._open_detail(self.activities[row]["id"])

    def _open_detail(self, act_id: str) -> None:
        self.stack.setCurrentIndex(1)
        self.loading_bar.start()

        def _fetch():
            r_act = self.api.get(f"/activities/{act_id}")
            r_sh = self.api.get(f"/activities/{act_id}/shifts") if self._can_volunteer else None
            r_reg = self.api.get(f"/activities/{act_id}/registrations") if self._can_volunteer else None
            r_app = self.api.get(f"/activities/{act_id}/approvals") if self._can_volunteer else None
            r_log = self.api.get(f"/activities/{act_id}/logs") if self._can_manage else None
            return (r_act, r_sh, r_reg, r_app, r_log)

        def _done(bundle):
            self.loading_bar.stop()
            r_act, r_sh, r_reg, r_app, r_log = bundle
            if not r_act.ok:
                show_toast(self, r_act.message, "error")
                self.stack.setCurrentIndex(0)
                return

            a = r_act.data.get("data") or {}
            self.cur_activity = a
            raw_shifts = r_sh.data.get("data") or [] if (r_sh and r_sh.ok) else []
            self.cur_shifts = sorted(raw_shifts, key=_shift_sort_key)
            self.cur_regs = r_reg.data.get("data") or [] if (r_reg and r_reg.ok) else []
            self.cur_approvals = r_app.data.get("data") or [] if (r_app and r_app.ok) else []
            self.cur_logs = r_log.data.get("data") or [] if (r_log and r_log.ok) else []

            if self._expanded_activity_id != act_id:
                self._expanded_activity_id = act_id
                self._expanded_shifts = {self.cur_shifts[0]["id"]} if self.cur_shifts else set()
            else:
                valid_ids = {s["id"] for s in self.cur_shifts}
                self._expanded_shifts &= valid_ids

            st = str(a.get("status") or "")
            bg, fg = _status_colors(st)
            self.lbl_det_name.setText(str(a.get("name") or ""))
            self.badge_det_status.setText(vn_label(st))
            self.badge_det_status.setStyleSheet(
                f"background-color: {bg}; color: {fg}; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
            )
            self.lbl_det_meta.setText(
                f"{fmt_date(a.get('activityDate'))} • {a.get('location') or '—'} • "
                f"{a.get('volunteerDays', 0)} ngày TN/buổi • {len(self.cur_regs)} đăng ký • {len(self.cur_shifts)} ca"
            )
            self.det_tabs.setTabText(1, f"Lịch ca ({len(self.cur_shifts)})")
            self.det_tabs.setTabText(2, f"Danh sách đăng ký ({len(self.cur_regs)})")
            self.det_tabs.setTabText(3, f"Xét duyệt ({len(self.cur_approvals)})")
            self.det_tabs.setTabText(4, f"Nhật ký ({len(self.cur_logs)})")

            self.ed_name.setText(str(a.get("name") or ""))
            self.ed_date.set_iso_date(str(a.get("activityDate") or "")[:10] if a.get("activityDate") else None)
            try:
                self.ed_days.setValue(float(a.get("volunteerDays") if a.get("volunteerDays") is not None else 1.0))
            except Exception:
                self.ed_days.setValue(1.0)
            self.ed_loc.setText(str(a.get("location") or ""))
            self.ed_org.setText(str(a.get("organizer") or ""))
            self.ed_cap.setValue(int(a["capacity"]) if a.get("capacity") else 0)
            idx = self.ed_status.findData(st)
            if idx >= 0:
                self.ed_status.setCurrentIndex(idx)
            self.ed_req_reg.setChecked(bool(a.get("requireRegistration")))
            self.ed_desc.setPlainText(str(a.get("description") or ""))

            self._render_shifts()
            self._render_regs()
            self._render_approvals()
            self._update_log_pill_counts()
            self._set_log_filter(self.log_filter)

        run_async(_fetch, _done, self)

    def _toggle_shift_expand(self, shift_id: str) -> None:
        if shift_id in self._expanded_shifts:
            self._expanded_shifts.remove(shift_id)
        else:
            self._expanded_shifts.add(shift_id)
        self._render_shifts()

    def _expand_all_shifts(self) -> None:
        self._expanded_shifts = {s["id"] for s in self.cur_shifts}
        self._render_shifts()

    def _collapse_all_shifts(self) -> None:
        self._expanded_shifts.clear()
        self._render_shifts()

    def _render_shifts(self) -> None:
        while self.sh_lay.count():
            item = self.sh_lay.takeAt(0)
            if item.widget():
                item.widget().deleteLater()

        if not self.cur_shifts:
            self.sh_lay.addWidget(
                EmptyStateWidget(
                    "Chưa có ca trực nào",
                    "Bấm '+ Thêm ca' để tạo lịch ca tình nguyện và phân nhóm công việc.",
                    icon_name="calendar-check",
                )
            )
            self.sh_lay.addStretch()
            return

        for sh in self.cur_shifts:
            sh_id = sh["id"]
            expanded = sh_id in self._expanded_shifts
            regs = sh.get("registrations") or []
            groups = sh.get("groups") or []
            cap_val = sh.get("capacity")
            is_full = bool(cap_val and len(regs) >= int(cap_val))
            pct_txt = f" ({int(round(len(regs) * 100 / int(cap_val)))}%)" if cap_val else ""

            card, lay = make_card(12)
            top = QHBoxLayout()
            top.setSpacing(7)

            btn_toggle = QPushButton(
                f"Ca {sh.get('sessionLabel')} • {sh.get('dayOfWeek') or ''} ({fmt_date(sh.get('shiftDate'))}) — {sh.get('timeRange') or '—'}"
            )
            btn_toggle.setIcon(svg_icon("chevron-down" if expanded else "chevron-right", color="#1E3A5F", size=15))
            btn_toggle.setCursor(Qt.CursorShape.PointingHandCursor)
            btn_toggle.setStyleSheet(
                "QPushButton { text-align: left; border: none; background: transparent; font-size: 13.5px; font-weight: 700; color: #0F172A; padding: 2px 4px; }"
                "QPushButton:hover { color: #1E3A5F; }"
            )
            btn_toggle.clicked.connect(lambda _=False, sid=sh_id: self._toggle_shift_expand(sid))
            top.addWidget(btn_toggle, 1)

            cap_str = "∞" if cap_val is None else str(cap_val)
            top.addWidget(make_badge(f"{len(regs)}/{cap_str} SV{pct_txt}", "#FFF1F2" if is_full else "#E0F2FE", "#BE123C" if is_full else "#1E3A5F"))
            if is_full:
                top.addWidget(make_badge("Đã đầy", "#FFE4E6", "#BE123C"))
            if self._can_manage:
                top.addWidget(make_btn("Sửa ca", "TableBtn", lambda _=False, s=sh: self._edit_shift_dialog(s)))
                top.addWidget(make_btn("+ Nhóm", "TableSuccessBtn", lambda _=False, sid=sh_id: self._group_dialog(sid, None)))
                top.addWidget(make_btn("Excel ca", "TableBtn", lambda _=False, sid=sh_id: self._export_shifts(sid)))
                top.addWidget(make_btn("Xóa ca", "TableDangerBtn", lambda _=False, sid=sh_id: self._delete_shift(sid)))
            lay.addLayout(top)

            if expanded:
                # Inline Add Student Bar inside shift card (managers only)
                if self._can_manage:
                    inline_bar = QFrame()
                    inline_bar.setStyleSheet("background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px;")
                    ib_row = QHBoxLayout(inline_bar)
                    ib_row.setContentsMargins(10, 7, 10, 7)
                    ib_row.setSpacing(8)
                    in_mssv = QLineEdit()
                    in_mssv.setPlaceholderText("Nhập MSSV bổ sung nhanh vào ca này...")
                    cb_grp = QComboBox()
                    cb_grp.addItem("Chưa phân nhóm", None)
                    for g in groups:
                        cb_grp.addItem(g["name"], g["id"])
                    cb_grp.setMinimumWidth(160)
                    btn_add_inline = make_btn("Bổ sung SV", "PrimaryBtn", icon_name="plus")

                    def _do_inline(sid=sh_id, fld=in_mssv, cb=cb_grp):
                        if sip.isdeleted(fld) or sip.isdeleted(cb):
                            return
                        mssv = fld.text().strip()
                        if not mssv:
                            show_toast(self, "Vui lòng nhập MSSV", "warning")
                            return
                        self._add_student_inline(sid, mssv, cb.currentData(), fld)

                    btn_add_inline.clicked.connect(lambda _=False, fn=_do_inline: fn())
                    in_mssv.returnPressed.connect(lambda fn=_do_inline: fn())
                    ib_row.addWidget(in_mssv, 1)
                    ib_row.addWidget(cb_grp)
                    ib_row.addWidget(btn_add_inline)
                    lay.addWidget(inline_bar)

                sections = [(g["id"], g) for g in groups] + [(None, None)]
                for gid, gobj in sections:
                    members = [m for m in regs if m.get("groupId") == gid]
                    if gid is None and not members:
                        continue
                    gcard, glay = make_card(10, soft=True)
                    gh = QHBoxLayout()
                    gh.setSpacing(6)
                    gname = gobj["name"] if gobj else "Chưa phân nhóm"
                    gmax_val = gobj.get("maxPerShift") if gobj else None
                    gfull = bool(gmax_val and len(members) >= int(gmax_val))
                    gpct = f" ({int(round(len(members) * 100 / int(gmax_val)))}%)" if gmax_val else ""
                    gmax = "" if gmax_val is None else f"/{gmax_val}"

                    gh.addWidget(QLabel(f"<b>{gname}</b>"))
                    gh.addWidget(
                        make_badge(
                            f"{len(members)}{gmax} SV{gpct}",
                            "#FFF1F2" if gfull else ("#ECFDF5" if gobj else "#FEF3C7"),
                            "#BE123C" if gfull else ("#047857" if gobj else "#B45309"),
                        )
                    )
                    if gfull:
                        gh.addWidget(make_badge("Đã đầy", "#FFE4E6", "#BE123C"))
                    if gobj and gobj.get("volunteerDays") is not None:
                        gh.addWidget(make_badge(f"{float(gobj['volunteerDays']):g} ngày TN", "#E0F2FE", "#0369A1"))
                    gh.addStretch()
                    if gobj and self._can_manage:
                        gh.addWidget(make_btn("Sửa", "TableBtn", lambda _=False, sid=sh_id, g=gobj: self._group_dialog(sid, g)))
                        gh.addWidget(make_btn("Xóa", "TableDangerBtn", lambda _=False, sid=sh_id, g=gobj: self._delete_group(sid, g)))
                    glay.addLayout(gh)

                    if not members:
                        empty_m = QLabel("Chưa có sinh viên trong nhóm này.")
                        empty_m.setObjectName("Muted")
                        glay.addWidget(empty_m)
                    else:
                        # 2-Column Member Grid inside each group card
                        mgrid = QGridLayout()
                        mgrid.setSpacing(7)
                        for midx, m in enumerate(members):
                            stu = m.get("student") or {}
                            mcard = QFrame()
                            mcard.setStyleSheet("background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 8px;")
                            mrow = QHBoxLayout(mcard)
                            mrow.setContentsMargins(9, 6, 8, 6)
                            mrow.setSpacing(6)

                            ml = QVBoxLayout()
                            ml.setSpacing(1)
                            ml1 = QLabel(f"<b>{stu.get('fullName', '')}</b>")
                            ml1.setStyleSheet("font-size: 12px; color: #0F172A;")
                            ml2 = QLabel(f"{stu.get('studentNo', '')} • {stu.get('department') or '—'}")
                            ml2.setStyleSheet("font-size: 11px; color: #64748B;")
                            ml.addWidget(ml1)
                            ml.addWidget(ml2)
                            mrow.addLayout(ml, 1)

                            if self._can_manage:
                                if groups:
                                    cb = QComboBox()
                                    cb.setMaximumWidth(145)
                                    cb.addItem("Chưa phân nhóm", None)
                                    sel = 0
                                    for gi, gitem in enumerate(groups):
                                        cb.addItem(gitem["name"], gitem["id"])
                                        if gitem["id"] == gid:
                                            sel = gi + 1
                                    cb.setCurrentIndex(sel)
                                    cb.currentIndexChanged.connect(
                                        lambda _idx, c=cb, sid=sh_id, rid=m["id"]: self._move_student_group(sid, rid, c.currentData())
                                    )
                                    mrow.addWidget(cb)

                                btn_rm = make_btn("", "TableDangerBtn", lambda _=False, sid=sh_id, rid=m["id"]: self._remove_from_shift(sid, rid), icon_name="trash-2")
                                btn_rm.setToolTip("Xóa khỏi ca")
                                mrow.addWidget(btn_rm)
                            mgrid.addWidget(mcard, midx // 2, midx % 2)
                        mgrid.setColumnStretch(0, 1)
                        mgrid.setColumnStretch(1, 1)
                        glay.addLayout(mgrid)
                    lay.addWidget(gcard)

            self.sh_lay.addWidget(card)
        self.sh_lay.addStretch()

    def _add_student_inline(self, shift_id: str, student_no: str, group_id, field: QLineEdit) -> None:
        aid = self.cur_activity["id"]
        body = {"studentNo": student_no, "groupId": group_id}

        def _done(res):
            if res.ok:
                if not sip.isdeleted(field):
                    field.clear()
                show_toast(self, res.message, "success")
                self._open_detail(aid)
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/activities/shifts/{shift_id}/registrations", body), _done, self)

    def _render_regs(self) -> None:
        self.tbl_regs.setRowCount(len(self.cur_regs))
        for i, r in enumerate(self.cur_regs):
            stu = r.get("student") or {}
            self.tbl_regs.setItem(i, 0, QTableWidgetItem(str(i + 1)))
            self.tbl_regs.setItem(i, 1, QTableWidgetItem(str(stu.get("studentNo") or "")))
            self.tbl_regs.setItem(i, 2, QTableWidgetItem(str(stu.get("fullName") or "")))
            self.tbl_regs.setItem(i, 3, QTableWidgetItem(str(stu.get("department") or "—")))
            self.tbl_regs.setItem(i, 4, QTableWidgetItem(str(stu.get("cohort") or "—")))
            self.tbl_regs.setItem(i, 5, QTableWidgetItem(fmt_datetime(r.get("registrationTime"))))

    def _render_approvals(self) -> None:
        aid = self.cur_activity["id"] if self.cur_activity else ""
        self.tbl_apps.setRowCount(len(self.cur_approvals))
        for i, a in enumerate(self.cur_approvals):
            st = str(a.get("approvalStatus") or "PENDING")
            eligible = bool(a.get("eligible"))
            self.tbl_apps.setItem(i, 0, QTableWidgetItem(str(a.get("studentNo") or "")))
            self.tbl_apps.setItem(i, 1, QTableWidgetItem(str(a.get("fullName") or "")))
            self.tbl_apps.setItem(
                i,
                2,
                QTableWidgetItem(
                    f"Vào {'✓' if a.get('hasCheckIn') else '✗'} • Ra {'✓' if a.get('hasCheckOut') else '✗'} ({a.get('completedSessions', 0)} buổi)"
                ),
            )

            days_val = float(a.get("approvedDays") if st == "APPROVED" else (a.get("suggestedDays") or 0))
            sp_days = QDoubleSpinBox()
            sp_days.setRange(0.0, 30.0)
            sp_days.setSingleStep(0.5)
            sp_days.setDecimals(2)
            sp_days.setValue(days_val)
            sp_days.setEnabled(eligible and self._can_manage)
            sp_days.setFixedWidth(98)
            self.tbl_apps.setCellWidget(i, 3, wrap_cell_widget(sp_days))

            sbg, sfg = (
                ("#ECFDF5", "#047857")
                if st == "APPROVED"
                else ("#FFF1F2", "#BE123C")
                if st in ("REJECTED", "REVOKED")
                else ("#FEF3C7", "#B45309")
            )
            self.tbl_apps.setCellWidget(i, 4, wrap_cell_widget(make_badge(vn_label(st), sbg, sfg)))

            btns: list[QWidget] = []
            if self._can_manage:
                if eligible:
                    btns.append(
                        make_btn(
                            "Duyệt",
                            "TableSuccessBtn",
                            lambda _=False, sid=a["studentId"], spin=sp_days: self._approve_single(aid, sid, spin.value()),
                        )
                    )
                if st == "APPROVED" and a.get("approvalId"):
                    btns.append(
                        make_btn(
                            "Thu hồi",
                            "TableDangerBtn",
                            lambda _=False, app_id=a["approvalId"]: self._revoke_approval(aid, app_id),
                        )
                    )
                elif st != "REJECTED":
                    btns.append(
                        make_btn(
                            "Từ chối",
                            "TableDangerBtn",
                            lambda _=False, sid=a["studentId"], nm=str(a.get("fullName") or ""): self._reject_single(aid, sid, nm),
                        )
                    )

            if btns:
                self.tbl_apps.setCellWidget(i, 5, wrap_cell_widget(*btns, spacing=5))
            else:
                lbl_ro = "Chỉ xem" if not self._can_manage else "Chưa đủ Vào & Ra"
                self.tbl_apps.setCellWidget(i, 5, wrap_cell_widget(make_badge(lbl_ro, "#F1F5F9", "#64748B")))

    def _approve_single(self, aid: str, student_id: str, days: float) -> None:
        def _done(res):
            if res.ok:
                show_toast(self, f"Đã duyệt +{days:g} ngày tình nguyện", "success")
                self._open_detail(aid)
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/activities/{aid}/approve", {"studentId": student_id, "approvedDays": days}), _done, self)

    def _reject_single(self, aid: str, student_id: str, full_name: str) -> None:
        reason, ok = QInputDialog.getText(
            self,
            "Từ chối xét duyệt",
            f"Nhập lý do từ chối cho sinh viên {full_name} (tùy chọn):",
        )
        if not ok:
            return

        def _done(res):
            if res.ok:
                show_toast(self, f"Đã từ chối xét duyệt sinh viên {full_name}", "warning")
                self._open_detail(aid)
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/activities/{aid}/reject", {"studentId": student_id, "reason": reason.strip() or None}), _done, self)

    def _revoke_approval(self, aid: str, approval_id: str) -> None:
        reason, ok = QInputDialog.getText(self, "Thu hồi kết quả duyệt", "Nhập lý do thu hồi (tùy chọn):")
        if not ok:
            return

        def _done(res):
            if res.ok:
                show_toast(self, res.message, "warning")
                self._open_detail(aid)
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.post(f"/approvals/{approval_id}/revoke", {"reason": reason.strip() or "Admin thu hồi kết quả"}), _done, self)

    def _update_log_pill_counts(self) -> None:
        c_all = len(self.cur_logs)
        c_reg = sum(1 for l in self.cur_logs if str(l.get("action") or "") in ("REGISTER", "ADMIN_ADD"))
        c_can = sum(1 for l in self.cur_logs if str(l.get("action") or "") in ("CANCEL", "ADMIN_REMOVE"))
        c_chg = sum(1 for l in self.cur_logs if str(l.get("action") or "") == "CHANGE_GROUP")
        self.log_pills["ALL"].setText(f"Tất cả ({c_all})")
        self.log_pills["REGISTER"].setText(f"Đăng ký / Bổ sung ({c_reg})")
        self.log_pills["CANCEL"].setText(f"Hủy / Xóa ({c_can})")
        self.log_pills["CHANGE_GROUP"].setText(f"Chuyển nhóm ({c_chg})")

    def _set_log_filter(self, key: str) -> None:
        self.log_filter = key
        for k, b in self.log_pills.items():
            b.setProperty("active", k == key)
            b.style().unpolish(b)
            b.style().polish(b)
        self._render_logs()

    def _render_logs(self) -> None:
        q = strip_vn_accents(self.in_log_search.text().strip())
        rows = []
        for l in self.cur_logs:
            act = str(l.get("action") or "")
            if self.log_filter == "REGISTER" and act not in ("REGISTER", "ADMIN_ADD"):
                continue
            if self.log_filter == "CANCEL" and act not in ("CANCEL", "ADMIN_REMOVE"):
                continue
            if self.log_filter == "CHANGE_GROUP" and act != "CHANGE_GROUP":
                continue
            stu = l.get("student") or {}
            adm = l.get("admin") or {}
            hay = strip_vn_accents(
                f"{stu.get('fullName', '')} {stu.get('studentNo', '')} {l.get('shiftLabel', '')} "
                f"{l.get('fromGroup', '')} {l.get('toGroup', '')} {adm.get('fullName', '')} {adm.get('username', '')}"
            )
            if q and q not in hay:
                continue
            rows.append(l)

        self.tbl_logs.setVisible(len(rows) > 0)
        self.empty_logs.setVisible(len(rows) == 0)
        self.tbl_logs.setRowCount(len(rows))
        for i, l in enumerate(rows):
            stu = l.get("student") or {}
            adm = l.get("admin") or {}
            act = str(l.get("action") or "")
            lbl, bg, fg = {
                "REGISTER": ("Đăng ký", "#ECFDF5", "#047857"),
                "ADMIN_ADD": ("Bổ sung", "#E0F2FE", "#1E3A5F"),
                "CANCEL": ("Hủy đăng ký", "#FFF1F2", "#BE123C"),
                "ADMIN_REMOVE": ("Xóa khỏi ca", "#FFF1F2", "#BE123C"),
                "CHANGE_GROUP": ("Chuyển nhóm", "#FEF3C7", "#B45309"),
            }.get(act, (act, "#F1F5F9", "#475569"))

            self.tbl_logs.setItem(i, 0, QTableWidgetItem(fmt_datetime(l.get("createdAt"))))
            self.tbl_logs.setCellWidget(i, 1, wrap_cell_widget(make_badge(lbl, bg, fg)))
            self.tbl_logs.setItem(i, 2, QTableWidgetItem(f"{stu.get('fullName', '—')} ({stu.get('studentNo', '—')})"))
            grp_txt = (
                f"{l.get('fromGroup') or 'Chưa phân nhóm'} → {l.get('toGroup') or 'Chưa phân nhóm'}"
                if act == "CHANGE_GROUP"
                else (l.get("toGroup") or l.get("fromGroup") or "")
            )
            detail_txt = f"{l.get('shiftLabel') or ''}{(' • ' + grp_txt) if grp_txt else ''}".strip(" •")
            self.tbl_logs.setItem(i, 3, QTableWidgetItem(detail_txt or "—"))
            actor = (
                f"Quản trị: {adm.get('fullName') or adm.get('username') or 'Admin'}"
                if l.get("actorType") == "ADMIN"
                else "Sinh viên tự thực hiện"
            )
            self.tbl_logs.setItem(i, 4, QTableWidgetItem(actor))

    def _save_overview(self) -> None:
        if not self.cur_activity:
            return
        name = self.ed_name.text().strip()
        if not name:
            show_toast(self, "Tên hoạt động không được để trống", "warning")
            return
        aid = self.cur_activity["id"]
        body = {
            "name": name,
            "activityDate": self.ed_date.iso_date(),
            "volunteerDays": float(self.ed_days.value()),
            "location": self.ed_loc.text().strip() or None,
            "organizer": self.ed_org.text().strip() or None,
            "capacity": int(self.ed_cap.value()) if self.ed_cap.value() > 0 else None,
            "status": self.ed_status.currentData(),
            "requireRegistration": self.ed_req_reg.isChecked(),
            "description": self.ed_desc.toPlainText().strip() or None,
        }

        def _done(r):
            if r.ok:
                show_toast(self, "Đã lưu thay đổi hoạt động", "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/activities/{aid}", body), _done, self)

    def _copy_link(self) -> None:
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        path = f"/shift-register/{aid}" if self.cur_shifts else f"/register/{aid}"
        url = f"{self.api.server_url}{path}"
        QApplication.clipboard().setText(url)
        show_toast(self, f"Đã sao chép liên kết: {url}", "success")

    def _delete_activity(self) -> None:
        if not self.cur_activity:
            return
        if (
            QMessageBox.question(
                self,
                "Xóa hoạt động",
                f"Xóa vĩnh viễn hoạt động '{self.cur_activity.get('name')}'?",
            )
            != QMessageBox.StandardButton.Yes
        ):
            return
        aid = self.cur_activity["id"]

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.stack.setCurrentIndex(0)
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/activities/{aid}?force=true"), _done, self)

    def _create_activity_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Tạo hoạt động tình nguyện mới", 580, 620)
        sc = QScrollArea()
        sc.setWidgetResizable(True)
        inner = QWidget()
        ilay = QVBoxLayout(inner)
        ilay.setContentsMargins(2, 2, 6, 2)
        ilay.setSpacing(12)

        f = QFormLayout()
        f.setSpacing(9)
        in_name = QLineEdit()
        in_name.setPlaceholderText("VD: Hỗ trợ Kỳ thi Đánh giá năng lực 2026")
        in_loc = QLineEdit()
        in_loc.setPlaceholderText("VD: 280 An Dương Vương")
        in_org = QLineEdit()
        in_org.setPlaceholderText("VD: Đoàn Trường / Hội Sinh viên")
        sp_days = QDoubleSpinBox()
        sp_days.setRange(0.0, 30.0)
        sp_days.setSingleStep(0.5)
        sp_days.setValue(1.0)
        sp_days.setSuffix(" ngày")

        sp_cap = QSpinBox()
        sp_cap.setRange(0, 100000)
        sp_cap.setSpecialValueText("Không giới hạn")

        cb_status = QComboBox()
        for code in _ACTIVITY_STATUSES:
            cb_status.addItem(vn_label(code), code)
        cb_status.setCurrentIndex(cb_status.findData("REGISTRATION_OPEN"))

        cb_req_reg = QCheckBox("Yêu cầu sinh viên đăng ký trước")
        in_desc = QPlainTextEdit()
        in_desc.setMaximumHeight(90)

        f.addRow("Tên hoạt động *:", in_name)
        f.addRow("Địa điểm:", in_loc)
        f.addRow("Đơn vị tổ chức:", in_org)
        f.addRow("Ngày TN / buổi:", sp_days)
        f.addRow("Chỉ tiêu toàn đợt:", sp_cap)
        f.addRow("Trạng thái:", cb_status)
        f.addRow("", cb_req_reg)
        f.addRow("Mô tả:", in_desc)
        ilay.addLayout(f)

        # Auto-shift generation section
        sh_card, sh_lay = make_card(12, soft=True)
        cb_auto = QCheckBox("Tự động tạo lịch ca tình nguyện theo khoảng ngày")
        cb_auto.setStyleSheet("font-weight: 700;")
        cb_auto.setChecked(True)
        sh_lay.addWidget(cb_auto)

        sh_box = QWidget()
        sbl = QFormLayout(sh_box)
        sbl.setContentsMargins(0, 4, 0, 0)
        sbl.setSpacing(8)

        de_start = QDateEdit(QDate.currentDate())
        de_start.setCalendarPopup(True)
        de_start.setDisplayFormat("dd/MM/yyyy")
        de_end = QDateEdit(QDate.currentDate().addDays(3))
        de_end.setCalendarPopup(True)
        de_end.setDisplayFormat("dd/MM/yyyy")

        day_row_w = QWidget()
        day_row = QHBoxLayout(day_row_w)
        day_row.setContentsMargins(0, 0, 0, 0)
        day_row.setSpacing(5)
        day_pills: list[tuple[int, QPushButton]] = []
        for js_day, lbl in [(1, "T2"), (2, "T3"), (3, "T4"), (4, "T5"), (5, "T6"), (6, "T7"), (0, "CN")]:
            b = QPushButton(lbl)
            b.setObjectName("PillBtn")
            b.setCheckable(True)
            b.setChecked(True)
            b.setProperty("active", True)
            b.setCursor(Qt.CursorShape.PointingHandCursor)

            def _sync_pill(checked: bool, btn=b):
                btn.setProperty("active", checked)
                btn.style().unpolish(btn)
                btn.style().polish(btn)

            b.toggled.connect(_sync_pill)
            day_pills.append((js_day, b))
            day_row.addWidget(b)
        day_row.addStretch()

        sess_row_w = QWidget()
        sess_row = QHBoxLayout(sess_row_w)
        sess_row.setContentsMargins(0, 0, 0, 0)
        sess_row.setSpacing(14)
        cb_sang = QCheckBox("Sáng (07:30 - 11:30)")
        cb_sang.setChecked(True)
        cb_chieu = QCheckBox("Chiều (13:30 - 17:00)")
        cb_chieu.setChecked(True)
        cb_toi = QCheckBox("Tối (18:00 - 21:00)")
        sess_row.addWidget(cb_sang)
        sess_row.addWidget(cb_chieu)
        sess_row.addWidget(cb_toi)
        sess_row.addStretch()

        sp_sh_cap = QSpinBox()
        sp_sh_cap.setRange(0, 5000)
        sp_sh_cap.setValue(20)
        sp_sh_cap.setSpecialValueText("Không giới hạn")

        sbl.addRow("Từ ngày:", de_start)
        sbl.addRow("Đến ngày:", de_end)
        sbl.addRow("Các thứ:", day_row_w)
        sbl.addRow("Buổi trong ngày:", sess_row_w)
        sbl.addRow("Chỉ tiêu mỗi ca:", sp_sh_cap)

        cb_auto.toggled.connect(sh_box.setVisible)
        sh_lay.addWidget(sh_box)
        ilay.addWidget(sh_card)
        ilay.addStretch()

        sc.setWidget(inner)
        lay.addWidget(sc, 1)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Tạo hoạt động", "PrimaryBtn", icon_name="plus")

        def _ok():
            if not in_name.text().strip():
                show_toast(dlg, "Vui lòng nhập tên hoạt động", "warning")
                return
            if cb_auto.isChecked() and de_end.date() < de_start.date():
                show_toast(dlg, "Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body: dict = {
                "name": in_name.text().strip(),
                "location": in_loc.text().strip() or None,
                "organizer": in_org.text().strip() or None,
                "volunteerDays": float(sp_days.value()),
                "capacity": int(sp_cap.value()) if sp_cap.value() > 0 else None,
                "status": cb_status.currentData(),
                "requireRegistration": cb_req_reg.isChecked(),
                "description": in_desc.toPlainText().strip() or None,
            }
            if cb_auto.isChecked():
                sess_list = []
                if cb_sang.isChecked():
                    sess_list.append("Sáng")
                if cb_chieu.isChecked():
                    sess_list.append("Chiều")
                if cb_toi.isChecked():
                    sess_list.append("Tối")
                body["startDate"] = de_start.date().toString("yyyy-MM-dd")
                body["endDate"] = de_end.date().toString("yyyy-MM-dd")
                body["daysOfWeek"] = [d for d, b in day_pills if b.isChecked()]
                body["sessionsPerDay"] = sess_list
                body["shiftCapacity"] = int(sp_sh_cap.value()) if sp_sh_cap.value() > 0 else None
            else:
                body["activityDate"] = de_start.date().toString("yyyy-MM-dd")

            def _done(r):
                if r.ok:
                    cnt = r.data.get("createdShiftsCount", 0)
                    msg = f"Đã tạo hoạt động ({cnt} ca trực)" if cnt else "Đã tạo hoạt động mới"
                    show_toast(self, msg, "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/activities", body), _done, self)

    def _add_shift_dialog(self) -> None:
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        dlg, lay = make_dialog(self, "Thêm ca tình nguyện", 430)
        f = QFormLayout()
        f.setSpacing(9)

        de_date = QDateEdit(QDate.currentDate())
        de_date.setCalendarPopup(True)
        de_date.setDisplayFormat("dd/MM/yyyy")

        cb_sess = QComboBox()
        cb_sess.addItems(["Sáng", "Chiều", "Tối"])
        in_time = QLineEdit(_SESSION_TIME_MAP["Sáng"])
        cb_sess.currentTextChanged.connect(lambda t: in_time.setText(_SESSION_TIME_MAP.get(t, in_time.text())))

        sp_cap = QSpinBox()
        sp_cap.setRange(0, 5000)
        sp_cap.setValue(20)
        sp_cap.setSpecialValueText("Không giới hạn")

        f.addRow("Ngày trực *:", de_date)
        f.addRow("Buổi:", cb_sess)
        f.addRow("Khung giờ:", in_time)
        f.addRow("Chỉ tiêu SV:", sp_cap)
        lay.addLayout(f)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Thêm ca", "PrimaryBtn", dlg.accept, icon_name="plus"))
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "shiftDate": de_date.date().toString("yyyy-MM-dd"),
                "sessionLabel": cb_sess.currentText(),
                "timeRange": in_time.text().strip(),
                "capacity": int(sp_cap.value()) if sp_cap.value() > 0 else None,
            }

            def _done(r):
                if r.ok:
                    show_toast(self, "Đã thêm ca trực mới", "success")
                    self._open_detail(aid)
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post(f"/activities/{aid}/shifts", body), _done, self)

    def _edit_shift_dialog(self, sh: dict) -> None:
        aid = self.cur_activity["id"]
        dlg, lay = make_dialog(self, "Sửa giờ & chỉ tiêu ca", 410)
        f = QFormLayout()
        f.setSpacing(9)
        in_time = QLineEdit(str(sh.get("timeRange") or ""))
        sp_cap = QSpinBox()
        sp_cap.setRange(0, 5000)
        sp_cap.setSpecialValueText("Không giới hạn")
        sp_cap.setValue(int(sh["capacity"]) if sh.get("capacity") else 0)
        f.addRow("Khung giờ:", in_time)
        f.addRow("Chỉ tiêu SV:", sp_cap)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu", "PrimaryBtn", dlg.accept, icon_name="check-circle"))
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "timeRange": in_time.text().strip(),
                "capacity": int(sp_cap.value()) if sp_cap.value() > 0 else None,
            }

            def _done(r):
                if r.ok:
                    show_toast(self, r.message, "success")
                    self._open_detail(aid)
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.patch(f"/activities/shifts/{sh['id']}", body), _done, self)

    def _delete_shift(self, shift_id: str) -> None:
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa ca trực", "Xóa ca trực này và toàn bộ đăng ký trong ca?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}"), _done, self)

    def _group_dialog(self, shift_id: str, existing: dict | None) -> None:
        aid = self.cur_activity["id"]
        dlg, lay = make_dialog(self, "Sửa nhóm công việc" if existing else "Thêm nhóm công việc", 450)
        f = QFormLayout()
        f.setSpacing(9)

        in_name = QLineEdit(str(existing.get("name") or "") if existing else "")
        in_desc = QLineEdit(str(existing.get("description") or "") if existing else "")

        sp_cap = QSpinBox()
        sp_cap.setRange(0, 5000)
        sp_cap.setSpecialValueText("Không giới hạn")
        if existing and existing.get("maxPerShift") is not None:
            sp_cap.setValue(int(existing["maxPerShift"]))

        has_custom_days = bool(existing and existing.get("volunteerDays") is not None)
        days_w = QWidget()
        dl_row = QHBoxLayout(days_w)
        dl_row.setContentsMargins(0, 0, 0, 0)
        cb_custom_days = QCheckBox("Số ngày TN riêng")
        cb_custom_days.setChecked(has_custom_days)
        sp_days = QDoubleSpinBox()
        sp_days.setRange(0.0, 30.0)
        sp_days.setSingleStep(0.5)
        sp_days.setDecimals(2)
        sp_days.setSuffix(" ngày")
        sp_days.setValue(float(existing["volunteerDays"]) if has_custom_days else float((self.cur_activity or {}).get("volunteerDays") or 1.0))
        sp_days.setEnabled(has_custom_days)
        cb_custom_days.toggled.connect(sp_days.setEnabled)
        dl_row.addWidget(cb_custom_days)
        dl_row.addWidget(sp_days, 1)

        f.addRow("Tên nhóm *:", in_name)
        f.addRow("Mô tả:", in_desc)
        f.addRow("Chỉ tiêu SV:", sp_cap)
        f.addRow("Ngày TN:", days_w)
        lay.addLayout(f)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Lưu nhóm", "PrimaryBtn", icon_name="check-circle")

        def _ok():
            if not in_name.text().strip():
                show_toast(dlg, "Vui lòng nhập tên nhóm công việc", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "name": in_name.text().strip(),
                "description": in_desc.text().strip() or None,
                "maxPerShift": int(sp_cap.value()) if sp_cap.value() > 0 else None,
                "volunteerDays": float(sp_days.value()) if cb_custom_days.isChecked() else None,
            }
            fn = (
                (lambda: self.api.patch(f"/activities/shifts/{shift_id}/groups/{existing['id']}", body))
                if existing
                else (lambda: self.api.post(f"/activities/shifts/{shift_id}/groups", body))
            )

            def _done(r):
                if r.ok:
                    show_toast(self, "Đã lưu nhóm công việc", "success")
                    self._open_detail(aid)
                else:
                    show_toast(self, r.message, "error")

            run_async(fn, _done, self)

    def _delete_group(self, shift_id: str, g: dict) -> None:
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa nhóm", f"Xóa nhóm '{g['name']}'?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}/groups/{g['id']}"), _done, self)

    def _move_student_group(self, shift_id: str, reg_id: str, group_id) -> None:
        aid = self.cur_activity["id"]

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")
                self._open_detail(aid)

        run_async(
            lambda: self.api.patch(f"/activities/shifts/{shift_id}/registrations/{reg_id}/group", {"groupId": group_id}),
            _done,
            self,
        )

    def _remove_from_shift(self, shift_id: str, reg_id: str) -> None:
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa khỏi ca", "Xóa sinh viên này khỏi ca trực?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}/registrations/{reg_id}"), _done, self)

    def _add_registration(self) -> None:
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        raw = self.in_add_reg.text().strip()
        if not raw:
            return
        nos = [x.strip() for x in raw.replace(";", ",").split(",") if x.strip()]
        self.in_add_reg.clear()

        def _done(r):
            if r.ok:
                added = int(r.data.get("added", 0))
                skipped = int(r.data.get("skipped", 0))
                nf = r.data.get("notFound") or []
                parts = [f"Đã thêm {added} SV"]
                if skipped:
                    parts.append(f"bỏ qua {skipped}")
                if nf:
                    parts.append(f"không tìm thấy: {', '.join(nf)}")
                show_toast(self, " • ".join(parts), "success" if added > 0 else "warning")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post(f"/activities/{aid}/registrations", {"studentNos": nos}), _done, self)

    def _approve_bulk(self) -> None:
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        ids = [a["studentId"] for a in self.cur_approvals if a.get("eligible") and a.get("approvalStatus") != "APPROVED"]
        if not ids:
            show_toast(self, "Không có sinh viên đủ điều kiện chờ duyệt", "info")
            return

        def _done(r):
            if r.ok:
                cnt = int(r.data.get("approvedCount", len(ids)))
                skip = int(r.data.get("skippedIneligible", 0))
                msg = f"Đã duyệt {cnt} sinh viên" + (f" (bỏ qua {skip} chưa đủ điều kiện)" if skip else "")
                show_toast(self, msg, "success")
                self._open_detail(aid)
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post(f"/activities/{aid}/approve-bulk", {"studentIds": ids}), _done, self)

    def _export_shifts(self, shift_id: str | None) -> None:
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        base = sanitize_filename(str(self.cur_activity.get("name") or ""), "danh-sach-ca")
        default_fn = f"{base}-ca-truc.xlsx"
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel ca tình nguyện", default_fn, "Excel (*.xlsx)")
        if not path:
            return
        q = f"?shiftId={shift_id}" if shift_id else ""
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể xuất tệp Excel ca tình nguyện", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã xuất Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes(f"/activities/{aid}/shifts/export{q}"), _done, self)
