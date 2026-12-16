from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QApplication,
    QComboBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPlainTextEdit,
    QScrollArea,
    QStackedWidget,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_date, fmt_datetime, run_async, vn_label
from .theme import make_badge, make_btn, make_card, page_header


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

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        self.stack = QStackedWidget()
        root.addWidget(self.stack)

        # Page 0: List
        self.list_page = QWidget()
        ll = QVBoxLayout(self.list_page)
        ll.setContentsMargins(20, 16, 20, 16)
        ll.setSpacing(12)
        ll.addWidget(
            page_header(
                "Hoạt động tình nguyện",
                "Quản lý đợt tình nguyện, lịch ca, phân nhóm công việc, xét duyệt và nhật ký",
                [
                    make_btn("+ Tạo hoạt động", "PrimaryBtn", self._create_activity_dialog),
                    make_btn("Làm mới", "OutlineBtn", self.refresh),
                ],
            )
        )
        tcard, tlay = make_card(12)
        self.tbl_list = QTableWidget(0, 6)
        self.tbl_list.setHorizontalHeaderLabels(["Tên hoạt động", "Ngày tổ chức", "Địa điểm", "Ngày TN", "Trạng thái", "Thao tác"])
        self.tbl_list.setAlternatingRowColors(True)
        self.tbl_list.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_list.verticalHeader().setVisible(False)
        self.tbl_list.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.tbl_list.cellDoubleClicked.connect(lambda r, _c: self._open_detail_row(r))
        tlay.addWidget(self.tbl_list, 1)
        ll.addWidget(tcard, 1)
        self.stack.addWidget(self.list_page)

        # Page 1: Detail (5 tabs identical to web!)
        self.detail_page = QWidget()
        dl = QVBoxLayout(self.detail_page)
        dl.setContentsMargins(20, 14, 20, 14)
        dl.setSpacing(10)

        top_bar = QHBoxLayout()
        top_bar.addWidget(make_btn("← Quay lại danh sách hoạt động", "OutlineBtn", lambda: (self.stack.setCurrentIndex(0), self.refresh())))
        top_bar.addStretch()
        top_bar.addWidget(make_btn("Sao chép liên kết đăng ký", "OutlineBtn", self._copy_link))
        top_bar.addWidget(make_btn("Xóa hoạt động", "DangerBtn", self._delete_activity))
        dl.addLayout(top_bar)

        hcard, hlay = make_card(14)
        self.lbl_det_name = QLabel("")
        self.lbl_det_name.setObjectName("PageTitle")
        self.lbl_det_meta = QLabel("")
        self.lbl_det_meta.setObjectName("Muted")
        hlay.addWidget(self.lbl_det_name)
        hlay.addWidget(self.lbl_det_meta)
        dl.addWidget(hcard)

        self.det_tabs = QTabWidget()
        dl.addWidget(self.det_tabs, 1)

        # Tab 0: Overview
        tab_ov = QWidget()
        ov_card, ov_lay = make_card(16)
        ov_wrap = QVBoxLayout(tab_ov)
        ov_wrap.setContentsMargins(0, 8, 0, 0)
        ov_wrap.addWidget(ov_card)
        f = QFormLayout()
        self.ed_name = QLineEdit()
        self.ed_date = QLineEdit()
        self.ed_date.setPlaceholderText("YYYY-MM-DD")
        self.ed_days = QLineEdit()
        self.ed_loc = QLineEdit()
        self.ed_org = QLineEdit()
        self.ed_cap = QLineEdit()
        self.ed_status = QComboBox()
        for code in ("REGISTRATION_OPEN", "IN_PROGRESS", "CLOSED", "COMPLETED", "DRAFT"):
            self.ed_status.addItem(vn_label(code), code)
        self.ed_desc = QPlainTextEdit()
        self.ed_desc.setMaximumHeight(120)
        f.addRow("Tên hoạt động:", self.ed_name)
        f.addRow("Ngày tổ chức:", self.ed_date)
        f.addRow("Số ngày TN / buổi:", self.ed_days)
        f.addRow("Địa điểm:", self.ed_loc)
        f.addRow("Đơn vị tổ chức:", self.ed_org)
        f.addRow("Số lượng tối đa:", self.ed_cap)
        f.addRow("Trạng thái:", self.ed_status)
        f.addRow("Mô tả chi tiết:", self.ed_desc)
        ov_lay.addLayout(f)
        ov_btn_row = QHBoxLayout()
        ov_btn_row.addStretch()
        ov_btn_row.addWidget(make_btn("Lưu thay đổi", "PrimaryBtn", self._save_overview))
        ov_lay.addLayout(ov_btn_row)
        ov_wrap.addStretch()
        self.det_tabs.addTab(tab_ov, "Thông tin chi tiết")

        # Tab 1: Shifts & Groups
        tab_sh = QWidget()
        sh_wrap = QVBoxLayout(tab_sh)
        sh_wrap.setContentsMargins(0, 8, 0, 0)
        sh_top = QHBoxLayout()
        sh_top.addWidget(QLabel("Quản lý lịch ca & phân nhóm (hỗ trợ số ngày TN riêng cho từng nhóm)"))
        sh_top.addStretch()
        sh_top.addWidget(make_btn("+ Thêm ca", "PrimaryBtn", self._add_shift_dialog))
        sh_top.addWidget(make_btn("Xuất Excel tất cả ca", "OutlineBtn", lambda: self._export_shifts(None)))
        sh_wrap.addLayout(sh_top)
        sh_scroll = QScrollArea()
        sh_scroll.setWidgetResizable(True)
        self.sh_container = QWidget()
        self.sh_lay = QVBoxLayout(self.sh_container)
        self.sh_lay.setSpacing(10)
        sh_scroll.setWidget(self.sh_container)
        sh_wrap.addWidget(sh_scroll, 1)
        self.det_tabs.addTab(tab_sh, "Lịch ca")

        # Tab 2: Registrations
        tab_reg = QWidget()
        reg_lay = QVBoxLayout(tab_reg)
        reg_lay.setContentsMargins(0, 8, 0, 0)
        add_reg_row = QHBoxLayout()
        self.in_add_reg = QLineEdit()
        self.in_add_reg.setPlaceholderText("Nhập MSSV cần bổ sung vào hoạt động...")
        add_reg_row.addWidget(self.in_add_reg, 1)
        add_reg_row.addWidget(make_btn("+ Thêm đăng ký", "PrimaryBtn", self._add_registration))
        reg_lay.addLayout(add_reg_row)
        self.tbl_regs = QTableWidget(0, 5)
        self.tbl_regs.setHorizontalHeaderLabels(["STT", "MSSV", "Họ và tên", "Đơn vị", "Thời gian đăng ký"])
        self.tbl_regs.setAlternatingRowColors(True)
        self.tbl_regs.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_regs.verticalHeader().setVisible(False)
        self.tbl_regs.horizontalHeader().setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        reg_lay.addWidget(self.tbl_regs, 1)
        self.det_tabs.addTab(tab_reg, "Danh sách đăng ký")

        # Tab 3: Approvals
        tab_app = QWidget()
        app_lay = QVBoxLayout(tab_app)
        app_lay.setContentsMargins(0, 8, 0, 0)
        app_top = QHBoxLayout()
        app_top.addWidget(QLabel("Chỉ sinh viên điểm danh đủ Đầu ca (Vào) và Cuối ca (Ra) mới được cộng ngày tình nguyện."))
        app_top.addStretch()
        app_top.addWidget(make_btn("Duyệt tất cả đủ điều kiện", "PrimaryBtn", self._approve_bulk))
        app_lay.addLayout(app_top)
        self.tbl_apps = QTableWidget(0, 6)
        self.tbl_apps.setHorizontalHeaderLabels(["MSSV", "Họ tên", "Điểm danh (Vào/Ra)", "Ngày TN", "Trạng thái", "Thao tác"])
        self.tbl_apps.setAlternatingRowColors(True)
        self.tbl_apps.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_apps.verticalHeader().setVisible(False)
        self.tbl_apps.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        app_lay.addWidget(self.tbl_apps, 1)
        self.det_tabs.addTab(tab_app, "Xét duyệt")

        # Tab 4: Activity Registration/Cancel/Group-Change Logs
        tab_log = QWidget()
        log_lay = QVBoxLayout(tab_log)
        log_lay.setContentsMargins(0, 8, 0, 0)
        log_tools = QHBoxLayout()
        self.log_pills: dict[str, object] = {}
        for k, lbl in [("ALL", "Tất cả"), ("REGISTER", "Đăng ký / Bổ sung"), ("CANCEL", "Hủy / Xóa"), ("CHANGE_GROUP", "Chuyển nhóm")]:
            b = make_btn(lbl, "PillBtn", lambda _=False, key=k: self._set_log_filter(key))
            self.log_pills[k] = b
            log_tools.addWidget(b)
        log_tools.addStretch()
        self.in_log_search = QLineEdit()
        self.in_log_search.setPlaceholderText("Tìm MSSV, họ tên, nhóm...")
        self.in_log_search.setMaximumWidth(240)
        self.in_log_search.textChanged.connect(lambda _: self._render_logs())
        log_tools.addWidget(self.in_log_search)
        log_lay.addLayout(log_tools)
        self.tbl_logs = QTableWidget(0, 5)
        self.tbl_logs.setHorizontalHeaderLabels(["Thời gian", "Hành động", "Sinh viên", "Ca & Nhóm", "Thực hiện bởi"])
        self.tbl_logs.setAlternatingRowColors(True)
        self.tbl_logs.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_logs.verticalHeader().setVisible(False)
        self.tbl_logs.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        log_lay.addWidget(self.tbl_logs, 1)
        self.det_tabs.addTab(tab_log, "Nhật ký")

        self.stack.addWidget(self.detail_page)
        self.refresh()

    def refresh(self):
        def _done(res):
            if not res.ok:
                return
            self.activities = res.data.get("data") or []
            self.tbl_list.setRowCount(len(self.activities))
            for i, a in enumerate(self.activities):
                self.tbl_list.setRowHeight(i, 38)
                self.tbl_list.setItem(i, 0, QTableWidgetItem(str(a.get("name") or "")))
                self.tbl_list.setItem(i, 1, QTableWidgetItem(fmt_date(a.get("activityDate"))))
                self.tbl_list.setItem(i, 2, QTableWidgetItem(str(a.get("location") or "—")))
                self.tbl_list.setItem(i, 3, QTableWidgetItem(f"{a.get('volunteerDays', 0)} ngày"))
                st = str(a.get("status") or "")
                self.tbl_list.setCellWidget(
                    i,
                    4,
                    make_badge(
                        vn_label(st),
                        "#DCFCE7" if st == "REGISTRATION_OPEN" else "#F1F5F9",
                        "#047857" if st == "REGISTRATION_OPEN" else "#475569",
                    ),
                )
                self.tbl_list.setCellWidget(
                    i,
                    5,
                    make_btn("Quản lý →", "OutlineBtn", lambda _=False, aid=a.get("id"): self._open_detail(aid)),
                )

        run_async(lambda: self.api.get("/activities"), _done, self)

    def _open_detail_row(self, row: int):
        if 0 <= row < len(self.activities):
            self._open_detail(self.activities[row]["id"])

    def _open_detail(self, act_id: str):
        self.stack.setCurrentIndex(1)

        def _fetch():
            return (
                self.api.get(f"/activities/{act_id}"),
                self.api.get(f"/activities/{act_id}/shifts"),
                self.api.get(f"/activities/{act_id}/registrations"),
                self.api.get(f"/activities/{act_id}/approvals"),
                self.api.get(f"/activities/{act_id}/logs"),
            )

        def _done(bundle):
            r_act, r_sh, r_reg, r_app, r_log = bundle
            if not r_act.ok:
                QMessageBox.warning(self, "Lỗi", r_act.message)
                self.stack.setCurrentIndex(0)
                return
            a = r_act.data.get("data") or {}
            self.cur_activity = a
            self.cur_shifts = r_sh.data.get("data") or [] if r_sh.ok else []
            self.cur_regs = r_reg.data.get("data") or [] if r_reg.ok else []
            self.cur_approvals = r_app.data.get("data") or [] if r_app.ok else []
            self.cur_logs = r_log.data.get("data") or [] if r_log.ok else []

            self.lbl_det_name.setText(str(a.get("name") or ""))
            self.lbl_det_meta.setText(
                f"{fmt_date(a.get('activityDate'))} • {a.get('location') or '—'} • "
                f"{a.get('volunteerDays', 0)} ngày TN/buổi • {len(self.cur_regs)} đăng ký • {len(self.cur_shifts)} ca"
            )
            self.det_tabs.setTabText(1, f"Lịch ca ({len(self.cur_shifts)})")
            self.det_tabs.setTabText(2, f"Danh sách đăng ký ({len(self.cur_regs)})")
            self.det_tabs.setTabText(3, f"Xét duyệt ({len(self.cur_approvals)})")
            self.det_tabs.setTabText(4, f"Nhật ký ({len(self.cur_logs)})")

            self.ed_name.setText(str(a.get("name") or ""))
            self.ed_date.setText(str(a.get("activityDate") or "")[:10])
            self.ed_days.setText(str(a.get("volunteerDays") if a.get("volunteerDays") is not None else 1))
            self.ed_loc.setText(str(a.get("location") or ""))
            self.ed_org.setText(str(a.get("organizer") or ""))
            self.ed_cap.setText("" if a.get("capacity") is None else str(a.get("capacity")))
            idx = self.ed_status.findData(a.get("status"))
            if idx >= 0:
                self.ed_status.setCurrentIndex(idx)
            self.ed_desc.setPlainText(str(a.get("description") or ""))

            self._render_shifts()
            self._render_regs()
            self._render_approvals()
            self._set_log_filter(self.log_filter)

        run_async(_fetch, _done, self)

    def _render_shifts(self):
        while self.sh_lay.count():
            item = self.sh_lay.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        aid = self.cur_activity["id"] if self.cur_activity else ""
        for sh in self.cur_shifts:
            sh_id = sh["id"]
            card, lay = make_card(14)
            regs = sh.get("registrations") or []
            groups = sh.get("groups") or []
            cap = "∞" if sh.get("capacity") is None else str(sh.get("capacity"))
            top = QHBoxLayout()
            t = QLabel(f"Ca {sh.get('sessionLabel')} • {sh.get('dayOfWeek') or ''} ({fmt_date(sh.get('shiftDate'))}) — {sh.get('timeRange') or '—'}")
            t.setObjectName("SectionTitle")
            top.addWidget(t, 1)
            top.addWidget(make_badge(f"{len(regs)}/{cap} SV", "#E0F2FE", "#1E3A5F"))
            top.addWidget(make_btn("Sửa ca", "OutlineBtn", lambda _=False, s=sh: self._edit_shift_dialog(s)))
            top.addWidget(make_btn("+ Nhóm", "PrimaryBtn", lambda _=False, sid=sh_id: self._group_dialog(sid, None)))
            top.addWidget(make_btn("+ Bổ sung SV", "OutlineBtn", lambda _=False, sid=sh_id, gs=groups: self._add_student_to_shift(sid, gs)))
            top.addWidget(make_btn("Excel ca", "OutlineBtn", lambda _=False, sid=sh_id: self._export_shifts(sid)))
            top.addWidget(make_btn("Xóa ca", "DangerBtn", lambda _=False, sid=sh_id: self._delete_shift(sid)))
            lay.addLayout(top)

            sections = [(g["id"], g) for g in groups] + [(None, None)]
            for gid, gobj in sections:
                members = [m for m in regs if m.get("groupId") == gid]
                if gid is None and not members:
                    continue
                gcard, glay = make_card(10, soft=True)
                gh = QHBoxLayout()
                gname = gobj["name"] if gobj else "Chưa phân nhóm"
                gmax = "" if (not gobj or gobj.get("maxPerShift") is None) else f"/{gobj['maxPerShift']}"
                gh.addWidget(QLabel(f"<b>{gname}</b>"))
                gh.addWidget(make_badge(f"{len(members)}{gmax} SV", "#DCFCE7" if gobj else "#FEF3C7", "#047857" if gobj else "#B45309"))
                if gobj and gobj.get("volunteerDays") is not None:
                    gh.addWidget(make_badge(f"{float(gobj['volunteerDays']):g} ngày TN", "#E0F2FE", "#0369A1"))
                gh.addStretch()
                if gobj:
                    gh.addWidget(make_btn("Sửa", "OutlineBtn", lambda _=False, sid=sh_id, g=gobj: self._group_dialog(sid, g)))
                    gh.addWidget(make_btn("Xóa", "DangerBtn", lambda _=False, sid=sh_id, g=gobj: self._delete_group(sid, g)))
                glay.addLayout(gh)

                for m in members:
                    stu = m.get("student") or {}
                    mrow = QHBoxLayout()
                    mrow.addWidget(QLabel(f"{stu.get('fullName', '')} ({stu.get('studentNo', '')})"), 1)
                    if groups:
                        cb = QComboBox()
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
                    mrow.addWidget(make_btn("Xóa khỏi ca", "DangerBtn", lambda _=False, sid=sh_id, rid=m["id"]: self._remove_from_shift(sid, rid)))
                    glay.addLayout(mrow)
                lay.addWidget(gcard)
            self.sh_lay.addWidget(card)
        self.sh_lay.addStretch()

    def _render_regs(self):
        self.tbl_regs.setRowCount(len(self.cur_regs))
        for i, r in enumerate(self.cur_regs):
            stu = r.get("student") or {}
            self.tbl_regs.setRowHeight(i, 34)
            self.tbl_regs.setItem(i, 0, QTableWidgetItem(str(i + 1)))
            self.tbl_regs.setItem(i, 1, QTableWidgetItem(str(stu.get("studentNo") or "")))
            self.tbl_regs.setItem(i, 2, QTableWidgetItem(str(stu.get("fullName") or "")))
            self.tbl_regs.setItem(i, 3, QTableWidgetItem(str(stu.get("department") or "—")))
            self.tbl_regs.setItem(i, 4, QTableWidgetItem(fmt_datetime(r.get("registrationTime"))))

    def _render_approvals(self):
        aid = self.cur_activity["id"] if self.cur_activity else ""
        self.tbl_apps.setRowCount(len(self.cur_approvals))
        for i, a in enumerate(self.cur_approvals):
            self.tbl_apps.setRowHeight(i, 38)
            self.tbl_apps.setItem(i, 0, QTableWidgetItem(str(a.get("studentNo") or "")))
            self.tbl_apps.setItem(i, 1, QTableWidgetItem(str(a.get("fullName") or "")))
            self.tbl_apps.setItem(
                i,
                2,
                QTableWidgetItem(f"Vào {'✓' if a.get('hasCheckIn') else '✗'} • Ra {'✓' if a.get('hasCheckOut') else '✗'} ({a.get('completedSessions', 0)} buổi)"),
            )
            days = a.get("approvedDays") if a.get("approvalStatus") == "APPROVED" else a.get("suggestedDays", 0)
            self.tbl_apps.setItem(i, 3, QTableWidgetItem(f"{days} ngày"))
            self.tbl_apps.setItem(i, 4, QTableWidgetItem(vn_label(a.get("approvalStatus"))))
            if a.get("eligible"):
                w = QWidget()
                r = QHBoxLayout(w)
                r.setContentsMargins(2, 2, 2, 2)
                r.addWidget(
                    make_btn(
                        "Duyệt",
                        "SuccessBtn",
                        lambda _=False, sid=a["studentId"]: run_async(
                            lambda: self.api.post(f"/activities/{aid}/approve", {"studentId": sid}),
                            lambda res: self._open_detail(aid) if res.ok else QMessageBox.warning(self, "Lỗi", res.message),
                            self,
                        ),
                    )
                )
                self.tbl_apps.setCellWidget(i, 5, w)
            else:
                self.tbl_apps.setItem(i, 5, QTableWidgetItem("Chưa đủ Vào & Ra"))

    def _set_log_filter(self, key: str):
        self.log_filter = key
        for k, b in self.log_pills.items():
            b.setProperty("active", k == key)
            b.style().unpolish(b)
            b.style().polish(b)
        self._render_logs()

    def _render_logs(self):
        q = self.in_log_search.text().strip().lower()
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
            hay = f"{stu.get('fullName', '')} {stu.get('studentNo', '')} {l.get('shiftLabel', '')} {l.get('fromGroup', '')} {l.get('toGroup', '')}".lower()
            if q and q not in hay:
                continue
            rows.append(l)

        self.tbl_logs.setRowCount(len(rows))
        for i, l in enumerate(rows):
            stu = l.get("student") or {}
            adm = l.get("admin") or {}
            act = str(l.get("action") or "")
            lbl, bg, fg = {
                "REGISTER": ("Đăng ký", "#DCFCE7", "#047857"),
                "ADMIN_ADD": ("Bổ sung", "#E0F2FE", "#1E3A5F"),
                "CANCEL": ("Hủy đăng ký", "#FFE4E6", "#BE123C"),
                "ADMIN_REMOVE": ("Xóa khỏi ca", "#FFE4E6", "#BE123C"),
                "CHANGE_GROUP": ("Chuyển nhóm", "#FEF3C7", "#B45309"),
            }.get(act, (act, "#F1F5F9", "#475569"))
            self.tbl_logs.setRowHeight(i, 36)
            self.tbl_logs.setItem(i, 0, QTableWidgetItem(fmt_datetime(l.get("createdAt"))))
            self.tbl_logs.setCellWidget(i, 1, make_badge(lbl, bg, fg))
            self.tbl_logs.setItem(i, 2, QTableWidgetItem(f"{stu.get('fullName', '—')} ({stu.get('studentNo', '—')})"))
            grp_txt = f"{l.get('fromGroup') or 'Chưa phân nhóm'} → {l.get('toGroup') or 'Chưa phân nhóm'}" if act == "CHANGE_GROUP" else (l.get("toGroup") or l.get("fromGroup") or "")
            detail_txt = f"{l.get('shiftLabel') or ''}{(' • ' + grp_txt) if grp_txt else ''}".strip(" •")
            self.tbl_logs.setItem(i, 3, QTableWidgetItem(detail_txt))
            actor = f"Quản trị: {adm.get('fullName') or adm.get('username') or 'Admin'}" if l.get("actorType") == "ADMIN" else "Sinh viên tự thực hiện"
            self.tbl_logs.setItem(i, 4, QTableWidgetItem(actor))

    def _save_overview(self):
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        body = {
            "name": self.ed_name.text().strip(),
            "activityDate": self.ed_date.text().strip() or None,
            "volunteerDays": float(self.ed_days.text().strip() or 0),
            "location": self.ed_loc.text().strip() or None,
            "organizer": self.ed_org.text().strip() or None,
            "capacity": int(self.ed_cap.text().strip()) if self.ed_cap.text().strip().isdigit() else None,
            "status": self.ed_status.currentData(),
            "description": self.ed_desc.toPlainText().strip() or None,
        }
        run_async(
            lambda: self.api.patch(f"/activities/{aid}", body),
            lambda r: (QMessageBox.information(self, "Đã lưu", "Đã cập nhật hoạt động") if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self._open_detail(aid) if r.ok else None),
            self,
        )

    def _copy_link(self):
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        path = f"/shift-register/{aid}" if self.cur_shifts else f"/register/{aid}"
        url = f"{self.api.server_url}{path}"
        QApplication.clipboard().setText(url)
        QMessageBox.information(self, "Đã sao chép", f"Đã sao chép liên kết:\n{url}")

    def _delete_activity(self):
        if not self.cur_activity:
            return
        if QMessageBox.question(self, "Xóa hoạt động", f"Xóa vĩnh viễn hoạt động '{self.cur_activity.get('name')}'?") != QMessageBox.StandardButton.Yes:
            return
        aid = self.cur_activity["id"]
        run_async(lambda: self.api.delete(f"/activities/{aid}?force=true"), lambda r: (self.stack.setCurrentIndex(0), self.refresh()) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _create_activity_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Tạo hoạt động tình nguyện")
        dlg.resize(460, 320)
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_name, in_date, in_loc, in_days = QLineEdit(), QLineEdit(), QLineEdit(), QLineEdit("1")
        in_date.setPlaceholderText("YYYY-MM-DD")
        in_desc = QPlainTextEdit()
        f.addRow("Tên hoạt động *:", in_name)
        f.addRow("Ngày tổ chức:", in_date)
        f.addRow("Địa điểm:", in_loc)
        f.addRow("Ngày TN / buổi:", in_days)
        f.addRow("Mô tả:", in_desc)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Tạo mới", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_name.text().strip():
            body = {
                "name": in_name.text().strip(),
                "activityDate": in_date.text().strip() or None,
                "location": in_loc.text().strip() or None,
                "volunteerDays": float(in_days.text().strip() or 1),
                "description": in_desc.toPlainText().strip() or None,
                "status": "REGISTRATION_OPEN",
            }
            run_async(lambda: self.api.post("/activities", body), lambda r: self.refresh() if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _add_shift_dialog(self):
        if not self.cur_activity:
            return
        aid = self.cur_activity["id"]
        dlg = QDialog(self)
        dlg.setWindowTitle("Thêm ca tình nguyện")
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_date, in_sess, in_time, in_cap = QLineEdit(), QComboBox(), QLineEdit("07:30 - 11:30"), QLineEdit("20")
        in_date.setPlaceholderText("YYYY-MM-DD")
        in_sess.addItems(["Sáng", "Chiều", "Tối"])
        f.addRow("Ngày trực *:", in_date)
        f.addRow("Buổi:", in_sess)
        f.addRow("Khung giờ:", in_time)
        f.addRow("Chỉ tiêu SV:", in_cap)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Thêm ca", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_date.text().strip():
            body = {
                "shiftDate": in_date.text().strip(),
                "sessionLabel": in_sess.currentText(),
                "timeRange": in_time.text().strip(),
                "capacity": int(in_cap.text().strip()) if in_cap.text().strip().isdigit() else None,
            }
            run_async(lambda: self.api.post(f"/activities/{aid}/shifts", body), lambda r: self._open_detail(aid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _edit_shift_dialog(self, sh: dict):
        aid = self.cur_activity["id"]
        dlg = QDialog(self)
        dlg.setWindowTitle("Sửa giờ & chỉ tiêu ca")
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_time = QLineEdit(str(sh.get("timeRange") or ""))
        in_cap = QLineEdit("" if sh.get("capacity") is None else str(sh.get("capacity")))
        f.addRow("Khung giờ:", in_time)
        f.addRow("Chỉ tiêu SV:", in_cap)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {"timeRange": in_time.text().strip(), "capacity": int(in_cap.text().strip()) if in_cap.text().strip().isdigit() else None}
            run_async(lambda: self.api.patch(f"/activities/shifts/{sh['id']}", body), lambda r: self._open_detail(aid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _delete_shift(self, shift_id: str):
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa ca", "Xóa ca trực này?") != QMessageBox.StandardButton.Yes:
            return
        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}"), lambda _: self._open_detail(aid), self)

    def _group_dialog(self, shift_id: str, existing: dict | None):
        aid = self.cur_activity["id"]
        dlg = QDialog(self)
        dlg.setWindowTitle("Sửa nhóm công việc" if existing else "Thêm nhóm công việc")
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_name = QLineEdit(str(existing.get("name") or "") if existing else "")
        in_desc = QLineEdit(str(existing.get("description") or "") if existing else "")
        in_cap = QLineEdit("" if not existing or existing.get("maxPerShift") is None else str(existing.get("maxPerShift")))
        in_days = QLineEdit("" if not existing or existing.get("volunteerDays") is None else str(float(existing.get("volunteerDays"))))
        in_days.setPlaceholderText("Để trống = theo hoạt động")
        f.addRow("Tên nhóm *:", in_name)
        f.addRow("Mô tả:", in_desc)
        f.addRow("Chỉ tiêu SV:", in_cap)
        f.addRow("Số ngày TN riêng:", in_days)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu nhóm", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_name.text().strip():
            d_txt = in_days.text().strip()
            body = {
                "name": in_name.text().strip(),
                "description": in_desc.text().strip() or None,
                "maxPerShift": int(in_cap.text().strip()) if in_cap.text().strip().isdigit() else None,
                "volunteerDays": float(d_txt) if d_txt else None,
            }
            fn = (
                (lambda: self.api.patch(f"/activities/shifts/{shift_id}/groups/{existing['id']}", body))
                if existing
                else (lambda: self.api.post(f"/activities/shifts/{shift_id}/groups", body))
            )
            run_async(fn, lambda r: self._open_detail(aid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _delete_group(self, shift_id: str, g: dict):
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa nhóm", f"Xóa nhóm '{g['name']}'?") != QMessageBox.StandardButton.Yes:
            return
        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}/groups/{g['id']}"), lambda _: self._open_detail(aid), self)

    def _add_student_to_shift(self, shift_id: str, groups: list[dict]):
        aid = self.cur_activity["id"]
        dlg = QDialog(self)
        dlg.setWindowTitle("Bổ sung sinh viên vào ca")
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_no = QLineEdit()
        cb = QComboBox()
        cb.addItem("Chưa phân nhóm", None)
        for g in groups:
            cb.addItem(g["name"], g["id"])
        f.addRow("MSSV *:", in_no)
        f.addRow("Nhóm:", cb)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Bổ sung", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_no.text().strip():
            body = {"studentNo": in_no.text().strip(), "groupId": cb.currentData()}
            run_async(lambda: self.api.post(f"/activities/shifts/{shift_id}/registrations", body), lambda r: self._open_detail(aid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _move_student_group(self, shift_id: str, reg_id: str, group_id):
        aid = self.cur_activity["id"]
        run_async(lambda: self.api.patch(f"/activities/shifts/{shift_id}/registrations/{reg_id}/group", {"groupId": group_id}), lambda r: self._open_detail(aid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self)

    def _remove_from_shift(self, shift_id: str, reg_id: str):
        aid = self.cur_activity["id"]
        if QMessageBox.question(self, "Xóa khỏi ca", "Xóa sinh viên này khỏi ca?") != QMessageBox.StandardButton.Yes:
            return
        run_async(lambda: self.api.delete(f"/activities/shifts/{shift_id}/registrations/{reg_id}"), lambda _: self._open_detail(aid), self)

    def _add_registration(self):
        aid = self.cur_activity["id"]
        mssv = self.in_add_reg.text().strip()
        if not mssv:
            return
        self.in_add_reg.clear()
        run_async(lambda: self.api.post(f"/activities/{aid}/registrations", {"studentNo": mssv}), lambda _: self._open_detail(aid), self)

    def _approve_bulk(self):
        aid = self.cur_activity["id"]
        ids = [a["studentId"] for a in self.cur_approvals if a.get("eligible") and a.get("approvalStatus") != "APPROVED"]
        if not ids:
            QMessageBox.information(self, "Thông báo", "Không có sinh viên đủ điều kiện chờ duyệt")
            return
        run_async(lambda: self.api.post(f"/activities/{aid}/approve-bulk", {"studentIds": ids}), lambda r: (QMessageBox.information(self, "Hoàn tất", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self._open_detail(aid)), self)

    def _export_shifts(self, shift_id: str | None):
        aid = self.cur_activity["id"]
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel ca tình nguyện", "danh-sach-ca-theo-nhom.xlsx", "Excel (*.xlsx)")
        if not path:
            return
        q = f"?shiftId={shift_id}" if shift_id else ""
        run_async(
            lambda: self.api.get_bytes(f"/activities/{aid}/shifts/export{q}"),
            lambda b: (open(path, "wb").write(b) if b else None, QMessageBox.information(self, "Thành công", f"Đã lưu: {path}") if b else QMessageBox.warning(self, "Lỗi", "Không thể xuất Excel")),
            self,
        )
