from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDialog,
    QFileDialog,
    QFormLayout,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QScrollArea,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_date, fmt_datetime, run_async, vn_label
from .theme import make_badge, make_btn, make_card, make_kpi_card, page_header


class VolunteerPortalPage(QWidget):
    """Exact native mirror of Web VolunteerPortalPage (Đang mở đăng ký + Lịch tôi đã đăng ký)."""

    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(
            page_header(
                "Hoạt động & Lịch ca tình nguyện",
                "Trường Đại học Sư phạm Thành phố Hồ Chí Minh",
                [make_btn("Làm mới", "OutlineBtn", self.refresh)],
            )
        )

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Open activities (2-col grid matching web)
        sc1 = QScrollArea()
        sc1.setWidgetResizable(True)
        self.open_wrap = QWidget()
        self.open_grid = QGridLayout(self.open_wrap)
        self.open_grid.setSpacing(12)
        sc1.setWidget(self.open_wrap)
        self.tabs.addTab(sc1, "Đang mở đăng ký")

        # Tab 1: My registered shifts & activities
        sc2 = QScrollArea()
        sc2.setWidgetResizable(True)
        self.my_wrap = QWidget()
        self.my_lay = QVBoxLayout(self.my_wrap)
        self.my_lay.setSpacing(12)
        sc2.setWidget(self.my_wrap)
        self.tabs.addTab(sc2, "Lịch tôi đã đăng ký")

        self.refresh()

    def refresh(self):
        def _fetch():
            return (self.api.get("/activities/public/list"), self.api.post("/activities/public/my-registrations"))

        def _done(pair):
            r_open, r_my = pair
            self._render_open(r_open.data.get("data") or [] if r_open.ok else [])
            self._render_my(r_my.data if r_my.ok else None)

        run_async(_fetch, _done, self)

    def _render_open(self, acts: list[dict]):
        self.tabs.setTabText(0, f"Đang mở đăng ký ({len(acts)})")
        while self.open_grid.count():
            it = self.open_grid.takeAt(0)
            if it.widget():
                it.widget().deleteLater()
        if not acts:
            c, cl = make_card()
            cl.addWidget(QLabel("Hiện chưa có đợt tình nguyện nào đang mở đăng ký."))
            self.open_grid.addWidget(c, 0, 0)
            return
        for idx, a in enumerate(acts):
            c, cl = make_card(16)
            top = QHBoxLayout()
            t = QLabel(str(a.get("name") or ""))
            t.setObjectName("SectionTitle")
            t.setWordWrap(True)
            top.addWidget(t, 1)
            top.addWidget(make_badge("Đang mở đăng ký", "#DCFCE7", "#047857"))
            cl.addLayout(top)
            meta = QLabel(
                f"{fmt_date(a.get('activityDate'))} • {a.get('location') or '—'} • "
                f"{a.get('registeredCount', 0)} SV • {a.get('shiftCount', 0)} ca"
            )
            meta.setObjectName("Muted")
            cl.addWidget(meta)
            desc = str(a.get("description") or "").strip()
            if desc:
                d_lbl = QLabel(desc[:260] + ("..." if len(desc) > 260 else ""))
                d_lbl.setWordWrap(True)
                cl.addWidget(d_lbl)
            btn_row = QHBoxLayout()
            btn_row.addStretch()
            if int(a.get("shiftCount", 0)) > 0:
                btn_row.addWidget(make_btn("Đăng ký & chọn lịch →", "PrimaryBtn", lambda _=False, item=a: self._open_shift_reg(item)))
            else:
                btn_row.addWidget(make_btn("Đăng ký ngay →", "PrimaryBtn", lambda _=False, aid=a["id"]: self._reg_direct(aid)))
            cl.addLayout(btn_row)
            self.open_grid.addWidget(c, idx // 2, idx % 2)

    def _reg_direct(self, aid: str):
        run_async(
            lambda: self.api.post(f"/activities/public/{aid}/register"),
            lambda r: (QMessageBox.information(self, "Đăng ký", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self.refresh()),
            self,
        )

    def _open_shift_reg(self, act: dict):
        aid = act["id"]

        def _done(res):
            if not res.ok:
                QMessageBox.warning(self, "Lỗi", res.message)
                return
            shifts = res.data.get("shifts") or []
            dlg = QDialog(self)
            dlg.setWindowTitle(f"Đăng ký ca — {act.get('name', '')}")
            dlg.resize(620, 520)
            v = QVBoxLayout(dlg)
            sc = QScrollArea()
            sc.setWidgetResizable(True)
            box = QWidget()
            bl = QVBoxLayout(box)
            checks: list[tuple[str, QCheckBox, QComboBox | None]] = []
            for s in shifts:
                scard, sl = make_card(10, soft=True)
                cap = s.get("capacity")
                full = bool(cap and s.get("registeredCount", 0) >= cap)
                cb = QCheckBox(
                    f"{s.get('dayOfWeek', '')} ({fmt_date(s.get('shiftDate'))}) • Ca {s.get('sessionLabel')} "
                    f"({s.get('timeRange') or '—'}) — {s.get('registeredCount', 0)}{f'/{cap}' if cap else ''} SV"
                )
                cb.setEnabled(not full)
                sl.addWidget(cb)
                groups = s.get("groups") or []
                gcounts = s.get("groupCounts") or {}
                combo = None
                if groups and not full:
                    combo = QComboBox()
                    combo.addItem("-- Chọn nhóm công việc --", "")
                    for g in groups:
                        gc = int(gcounts.get(g["id"], 0))
                        gmax = "∞" if g.get("maxPerShift") is None else str(g["maxPerShift"])
                        gdays = f" • {float(g['volunteerDays']):g} ngày TN" if g.get("volunteerDays") is not None else ""
                        combo.addItem(f"{g['name']} ({gc}/{gmax}{gdays})", g["id"])
                    sl.addWidget(combo)
                checks.append((s["id"], cb, combo))
                bl.addWidget(scard)
            bl.addStretch()
            sc.setWidget(box)
            v.addWidget(sc, 1)
            brow = QHBoxLayout()
            brow.addStretch()
            brow.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
            brow.addWidget(make_btn("Xác nhận đăng ký", "PrimaryBtn", dlg.accept))
            v.addLayout(brow)
            if dlg.exec() == QDialog.DialogCode.Accepted:
                sids = []
                sgroups = {}
                for sid, cb, combo in checks:
                    if cb.isChecked():
                        sids.append(sid)
                        if combo and combo.currentData():
                            sgroups[sid] = combo.currentData()
                if not sids:
                    QMessageBox.warning(self, "Chưa chọn ca", "Vui lòng chọn ít nhất 1 ca")
                    return
                run_async(
                    lambda: self.api.post(f"/activities/public/{aid}/shifts/register", {"shiftIds": sids, "shiftGroups": sgroups}),
                    lambda r: (QMessageBox.information(self, "Đăng ký ca", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self.refresh()),
                    self,
                )

        run_async(lambda: self.api.get(f"/activities/public/{aid}/shifts"), _done, self)

    def _render_my(self, data: dict | None):
        while self.my_lay.count():
            it = self.my_lay.takeAt(0)
            if it.widget():
                it.widget().deleteLater()
        if not data:
            c, cl = make_card()
            cl.addWidget(QLabel("Chưa có dữ liệu lịch đã đăng ký."))
            self.my_lay.addWidget(c)
            self.my_lay.addStretch()
            return

        stu = data.get("student") or {}
        shifts = data.get("shiftRegistrations") or []
        acts = data.get("registrations") or []

        sum_card, sum_lay = make_card(12)
        srow = QHBoxLayout()
        srow.addWidget(QLabel(f"<b>{stu.get('fullName', '')}</b> • {stu.get('studentNo', '')} • {stu.get('department') or ''}"), 1)
        srow.addWidget(make_badge(f"{len(shifts)} ca đã đăng ký", "#E0F2FE", "#1E3A5F"))
        srow.addWidget(make_badge(f"{len(acts)} hoạt động", "#DCFCE7", "#047857"))
        sum_lay.addLayout(srow)
        self.my_lay.addWidget(sum_card)

        cols = QHBoxLayout()
        cols.setSpacing(12)

        left_card, llay = make_card(14)
        lt = QLabel(f"CA TÌNH NGUYỆN ĐÃ ĐĂNG KÝ ({len(shifts)})")
        lt.setObjectName("SectionTitle")
        llay.addWidget(lt)
        grid = QGridLayout()
        grid.setSpacing(10)
        for idx, s in enumerate(shifts):
            sc, sl = make_card(12, soft=True)
            top = QHBoxLayout()
            nm = QLabel(f"<b>{s.get('activityName', '')}</b>")
            nm.setWordWrap(True)
            top.addWidget(nm, 1)
            att = s.get("attendanceStatus")
            lbl, bg, fg = (
                ("Có mặt", "#DCFCE7", "#047857") if att == "PRESENT"
                else ("Vắng", "#FFE4E6", "#BE123C") if att == "ABSENT"
                else ("Chưa diễn ra", "#E2E8F0", "#475569")
            )
            top.addWidget(make_badge(lbl, bg, fg))
            sl.addLayout(top)
            sl.addWidget(QLabel(f"{s.get('dayOfWeek', '')} ({fmt_date(s.get('shiftDate'))}) • Ca {s.get('sessionLabel')} ({s.get('timeRange') or '—'})"))
            if s.get("groupName"):
                sl.addWidget(make_badge(str(s["groupName"]), "#DCFCE7", "#047857"))
            foot = QHBoxLayout()
            foot.addWidget(QLabel(f"<b>{s.get('volunteerDaysPerShift', 0)} ngày TN / buổi</b>"), 1)
            if s.get("canCancel"):
                foot.addWidget(
                    make_btn(
                        "Hủy ca",
                        "DangerBtn",
                        lambda _=False, rid=s["id"]: run_async(
                            lambda: self.api.post("/activities/public/shifts/cancel", {"registrationId": rid}),
                            lambda _: self.refresh(),
                            self,
                        ),
                    )
                )
            sl.addLayout(foot)
            grid.addWidget(sc, idx // 2, idx % 2)
        llay.addLayout(grid)
        llay.addStretch()

        right_card, rlay = make_card(14)
        rt = QLabel(f"HOẠT ĐỘNG ĐÃ ĐĂNG KÝ ({len(acts)})")
        rt.setObjectName("SectionTitle")
        rlay.addWidget(rt)
        for r in acts:
            a = r.get("activity") or {}
            ac, al = make_card(10, soft=True)
            ar = QHBoxLayout()
            ar.addWidget(QLabel(f"<b>{a.get('name', '')}</b><br><span style='color:#64748B;font-size:11px'>Đăng ký lúc {fmt_datetime(r.get('registrationTime'))}</span>"), 1)
            ar.addWidget(make_badge(vn_label(r.get("status")), "#DCFCE7", "#047857"))
            al.addLayout(ar)
            rlay.addWidget(ac)
        rlay.addStretch()

        cols.addWidget(left_card, 7)
        cols.addWidget(right_card, 5)
        w = QWidget()
        w.setLayout(cols)
        self.my_lay.addWidget(w)
        self.my_lay.addStretch()


class VolunteerLookupPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(page_header("Tra cứu ngày tình nguyện", "Hiển thị trực tiếp kết quả ngày tình nguyện của tài khoản đang đăng nhập"))

        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        self.in_from = QLineEdit()
        self.in_from.setPlaceholderText("Từ ngày (YYYY-MM-DD, tùy chọn)")
        self.in_to = QLineEdit()
        self.in_to.setPlaceholderText("Đến ngày (YYYY-MM-DD, tùy chọn)")
        frow.addWidget(QLabel("Từ ngày:"))
        frow.addWidget(self.in_from, 1)
        frow.addWidget(QLabel("Đến ngày:"))
        frow.addWidget(self.in_to, 1)
        frow.addWidget(make_btn("Tra cứu", "PrimaryBtn", self.refresh))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        self.kpi = make_kpi_card("Tổng số ngày tình nguyện", "0 ngày", "0 hoạt động", "#1E3A5F")
        lay.addWidget(self.kpi)

        tcard, tlay = make_card(12)
        self.tbl = QTableWidget(0, 3)
        self.tbl.setHorizontalHeaderLabels(["Hoạt động tình nguyện", "Ngày tổ chức", "Số ngày TN"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        tlay.addWidget(self.tbl, 1)
        lay.addWidget(tcard, 1)
        self.refresh()

    def refresh(self):
        body = {}
        if self.in_from.text().strip():
            body["fromDate"] = self.in_from.text().strip()
        if self.in_to.text().strip():
            body["toDate"] = self.in_to.text().strip()

        def _done(res):
            if not res.ok:
                QMessageBox.warning(self, "Thông báo", res.message)
                return
            recs = res.data.get("records") or []
            total = res.data.get("totalVolunteerDays", 0)
            self.kpi._value_label.setText(f"{total} ngày ({len(recs)} hoạt động)")  # type: ignore[attr-defined]
            self.tbl.setRowCount(len(recs))
            for i, r in enumerate(recs):
                self.tbl.setRowHeight(i, 34)
                self.tbl.setItem(i, 0, QTableWidgetItem(str(r.get("activityName") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(fmt_date(r.get("activityDate"))))
                self.tbl.setItem(i, 2, QTableWidgetItem(f"+{r.get('volunteerDays', 0)}"))

        run_async(lambda: self.api.post("/volunteer/lookup", body), _done, self)


class VolunteerResultsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.page = 1
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(
            page_header(
                "Kết quả & Ngày tình nguyện",
                "Tra cứu, ghi nhận bổ sung và xuất báo cáo ngày tình nguyện toàn trường",
                [
                    make_btn("+ Cộng ngày thủ công", "PrimaryBtn", self._add_dialog),
                    make_btn("Xuất Excel", "OutlineBtn", self._export_excel),
                ],
            )
        )
        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm theo MSSV, họ tên, tên hoạt động...")
        self.in_search.returnPressed.connect(lambda: (setattr(self, "page", 1), self.refresh()))
        frow.addWidget(self.in_search, 1)
        frow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", lambda: (setattr(self, "page", 1), self.refresh())))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        tcard, tlay = make_card(12)
        self.tbl = QTableWidget(0, 6)
        self.tbl.setHorizontalHeaderLabels(["MSSV", "Họ và tên", "Đơn vị", "Hoạt động", "Ngày TN", "Thao tác"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        tlay.addWidget(self.tbl, 1)
        lay.addWidget(tcard, 1)
        self.refresh()

    def refresh(self):
        params = {"page": self.page, "limit": 40, "search": self.in_search.text().strip()}

        def _done(res):
            if not res.ok:
                return
            rows = res.data.get("data") or []
            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                self.tbl.setRowHeight(i, 36)
                self.tbl.setItem(i, 0, QTableWidgetItem(str(stu.get("studentNo") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(stu.get("fullName") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(stu.get("department") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(f"{r.get('activityName', '')} ({fmt_date(r.get('activityDate'))})"))
                self.tbl.setItem(i, 4, QTableWidgetItem(f"+{r.get('volunteerDays', 0)}"))
                self.tbl.setCellWidget(i, 5, make_btn("Xóa", "DangerBtn", lambda _=False, rid=r["id"]: self._delete(rid)))

        run_async(lambda: self.api.get("/volunteer/records", params), _done, self)

    def _delete(self, rid: str):
        if QMessageBox.question(self, "Xóa kết quả", "Xác nhận xóa bản ghi ngày tình nguyện này?") != QMessageBox.StandardButton.Yes:
            return
        run_async(lambda: self.api.delete(f"/volunteer/records/{rid}"), lambda _: self.refresh(), self)

    def _add_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Cộng ngày tình nguyện thủ công")
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        in_no, in_act, in_days, in_date = QLineEdit(), QLineEdit(), QLineEdit("1"), QLineEdit()
        in_date.setPlaceholderText("YYYY-MM-DD")
        f.addRow("MSSV *:", in_no)
        f.addRow("Tên hoạt động *:", in_act)
        f.addRow("Số ngày TN:", in_days)
        f.addRow("Ngày tổ chức:", in_date)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "studentNo": in_no.text().strip(),
                "activityName": in_act.text().strip(),
                "volunteerDays": float(in_days.text().strip() or 1),
                "activityDate": in_date.text().strip() or None,
            }
            run_async(lambda: self.api.post("/volunteer/records", body), lambda r: (QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self.refresh()), self)

    def _export_excel(self):
        path, _ = QFileDialog.getSaveFileName(self, "Xuất báo cáo ngày tình nguyện", "ket-qua-tinh-nguyen.xlsx", "Excel (*.xlsx)")
        if not path:
            return
        run_async(
            lambda: self.api.get_bytes("/volunteer/export"),
            lambda b: (open(path, "wb").write(b) if b else None, QMessageBox.information(self, "Thành công", f"Đã lưu: {path}") if b else QMessageBox.warning(self, "Lỗi", "Không thể xuất Excel")),
            self,
        )
