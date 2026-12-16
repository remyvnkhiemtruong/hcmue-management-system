from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDialog,
    QFormLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_date, fmt_datetime, run_async, vn_label
from .theme import make_badge, make_btn, make_card, page_header


class RoomBookingPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.catalog: list[dict] = []
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(
            page_header(
                "Đăng ký mượn phòng",
                "Đăng ký sử dụng hội trường, phòng họp và duyệt lịch mượn phòng",
                [make_btn("+ Đăng ký mượn phòng", "PrimaryBtn", self._book_dialog), make_btn("Làm mới", "OutlineBtn", self.refresh)],
            )
        )
        tcard, tlay = make_card(12)
        self.tbl = QTableWidget(0, 7)
        self.tbl.setHorizontalHeaderLabels(["Phòng / Cơ sở", "Ngày & Giờ", "Người đăng ký", "Đơn vị", "Mục đích", "Trạng thái", "Thao tác"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.Stretch)
        tlay.addWidget(self.tbl, 1)
        lay.addWidget(tcard, 1)
        self.refresh()

    def refresh(self):
        def _fetch():
            return (self.api.get("/rooms/catalog"), self.api.get("/rooms"))

        def _done(pair):
            rc, rl = pair
            if rc.ok:
                self.catalog = rc.data.get("data") or []
            rows = rl.data.get("data") or [] if rl.ok else []
            is_mgr = bool(self.api.session and self.api.session.can_manage_rooms)
            self.tbl.setRowCount(len(rows))
            for i, b in enumerate(rows):
                self.tbl.setRowHeight(i, 38)
                self.tbl.setItem(i, 0, QTableWidgetItem(f"{b.get('roomName', '')} ({b.get('campus', '')})"))
                self.tbl.setItem(i, 1, QTableWidgetItem(f"{fmt_date(b.get('bookingDate'))} {b.get('startTime', '')}-{b.get('endTime', '')}"))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(b.get("requester") or "")))
                self.tbl.setItem(i, 3, QTableWidgetItem(str(b.get("unitName") or "—")))
                self.tbl.setItem(i, 4, QTableWidgetItem(str(b.get("purpose") or "")))
                st = str(b.get("status") or "PENDING")
                bg, fg = ("#DCFCE7", "#047857") if st == "APPROVED" else ("#FFE4E6", "#BE123C") if st == "REJECTED" else ("#FEF3C7", "#B45309")
                self.tbl.setCellWidget(i, 5, make_badge(vn_label(st), bg, fg))
                if is_mgr:
                    w = QWidget()
                    r = QHBoxLayout(w)
                    r.setContentsMargins(2, 2, 2, 2)
                    if st != "APPROVED":
                        r.addWidget(make_btn("Duyệt", "SuccessBtn", lambda _=False, bid=b["id"]: self._set_status(bid, "APPROVED")))
                    if st != "REJECTED":
                        r.addWidget(make_btn("Từ chối", "OutlineBtn", lambda _=False, bid=b["id"]: self._set_status(bid, "REJECTED")))
                    r.addWidget(make_btn("Xóa", "DangerBtn", lambda _=False, bid=b["id"]: self._delete(bid)))
                    self.tbl.setCellWidget(i, 6, w)

        run_async(_fetch, _done, self)

    def _set_status(self, bid: str, st: str):
        run_async(lambda: self.api.patch(f"/rooms/{bid}/status", {"status": st}), lambda _: self.refresh(), self)

    def _delete(self, bid: str):
        run_async(lambda: self.api.delete(f"/rooms/{bid}"), lambda _: self.refresh(), self)

    def _book_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Đăng ký mượn phòng")
        dlg.resize(460, 360)
        lay = QVBoxLayout(dlg)
        f = QFormLayout()
        cb_campus = QComboBox()
        cb_room = QComboBox()
        for cp in self.catalog:
            cb_campus.addItem(cp["name"], cp)

        def _sync_rooms():
            cb_room.clear()
            cp = cb_campus.currentData()
            if isinstance(cp, dict):
                for rm in cp.get("rooms") or []:
                    cb_room.addItem(rm["name"])

        cb_campus.currentIndexChanged.connect(lambda _: _sync_rooms())
        _sync_rooms()
        in_date = QLineEdit()
        in_date.setPlaceholderText("YYYY-MM-DD")
        in_start, in_end = QLineEdit("07:30"), QLineEdit("11:30")
        in_unit = QLineEdit(self.api.session.department if self.api.session else "")
        in_req = QLineEdit(self.api.session.full_name if self.api.session else "")
        in_purpose = QLineEdit()
        f.addRow("Cơ sở:", cb_campus)
        f.addRow("Phòng:", cb_room)
        f.addRow("Ngày mượn *:", in_date)
        f.addRow("Giờ bắt đầu:", in_start)
        f.addRow("Giờ kết thúc:", in_end)
        f.addRow("Đơn vị:", in_unit)
        f.addRow("Người đăng ký:", in_req)
        f.addRow("Mục đích *:", in_purpose)
        lay.addLayout(f)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Gửi phiếu", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "campus": cb_campus.currentText(),
                "roomName": cb_room.currentText(),
                "bookingDate": in_date.text().strip(),
                "startTime": in_start.text().strip(),
                "endTime": in_end.text().strip(),
                "unitName": in_unit.text().strip(),
                "requester": in_req.text().strip(),
                "studentNo": self.api.session.username if self.api.session else "",
                "purpose": in_purpose.text().strip(),
            }
            run_async(lambda: self.api.post("/rooms", body), lambda r: (QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message), self.refresh()), self)


class DevicesPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(page_header("Quản lý thiết bị", "Danh sách thiết bị quét NFC/QR đã kết nối hệ thống", [make_btn("Làm mới", "OutlineBtn", self.refresh)]))
        c, cl = make_card(12)
        self.tbl = QTableWidget(0, 5)
        self.tbl.setHorizontalHeaderLabels(["Tên thiết bị", "Loại", "Trạng thái", "Hoạt động cuối", "Thao tác"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        cl.addWidget(self.tbl, 1)
        lay.addWidget(c, 1)
        self.refresh()

    def refresh(self):
        def _done(res):
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl.setRowCount(len(rows))
            for i, d in enumerate(rows):
                self.tbl.setRowHeight(i, 36)
                self.tbl.setItem(i, 0, QTableWidgetItem(str(d.get("deviceName") or d.get("name") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(d.get("deviceType") or "")))
                act = bool(d.get("isActive", True))
                self.tbl.setCellWidget(i, 2, make_badge("Hoạt động" if act else "Khóa", "#DCFCE7" if act else "#F1F5F9", "#047857" if act else "#475569"))
                self.tbl.setItem(i, 3, QTableWidgetItem(fmt_datetime(d.get("lastSeen"))))
                self.tbl.setCellWidget(i, 4, make_btn("Xóa", "DangerBtn", lambda _=False, did=d["id"]: run_async(lambda: self.api.delete(f"/devices/{did}"), lambda _: self.refresh(), self)))

        run_async(lambda: self.api.get("/devices"), _done, self)


class AuditLogsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(page_header("Nhật ký hệ thống", "Ghi nhận toàn bộ thao tác quản trị và cập nhật dữ liệu", [make_btn("Làm mới", "OutlineBtn", self.refresh)]))
        c, cl = make_card(12)
        self.tbl = QTableWidget(0, 4)
        self.tbl.setHorizontalHeaderLabels(["Thời gian", "Hành động", "Người thực hiện", "Đối tượng"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        cl.addWidget(self.tbl, 1)
        lay.addWidget(c, 1)
        self.refresh()

    def refresh(self):
        def _done(res):
            rows = res.data.get("data") or [] if res.ok else []
            self.tbl.setRowCount(len(rows))
            for i, l in enumerate(rows):
                adm = l.get("admin") or {}
                self.tbl.setRowHeight(i, 34)
                self.tbl.setItem(i, 0, QTableWidgetItem(fmt_datetime(l.get("createdAt"))))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(l.get("action") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(adm.get("fullName") or adm.get("username") or "Hệ thống")))
                self.tbl.setItem(i, 3, QTableWidgetItem(f"{l.get('targetType', '')} ({l.get('targetId') or '—'})"))

        run_async(lambda: self.api.get("/audit-logs", {"limit": 150}), _done, self)


class AccountsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(page_header("Quản lý tài khoản & Phân quyền", "Quản trị viên và tài khoản sinh viên được cấp quyền", [make_btn("Làm mới", "OutlineBtn", self.refresh)]))

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Admins
        t0 = QWidget()
        t0l = QVBoxLayout(t0)
        self.tbl_admins = QTableWidget(0, 4)
        self.tbl_admins.setHorizontalHeaderLabels(["Tên đăng nhập", "Họ và tên", "Vai trò", "Đăng nhập cuối"])
        self.tbl_admins.setAlternatingRowColors(True)
        self.tbl_admins.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_admins.verticalHeader().setVisible(False)
        self.tbl_admins.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        t0l.addWidget(self.tbl_admins, 1)
        self.tabs.addTab(t0, "Quản trị viên")

        # Tab 1: Student accounts
        t1 = QWidget()
        t1l = QVBoxLayout(t1)
        srow = QHBoxLayout()
        self.in_stu_search = QLineEdit()
        self.in_stu_search.setPlaceholderText("Tìm MSSV / họ tên sinh viên để phân quyền...")
        self.in_stu_search.returnPressed.connect(self.refresh)
        srow.addWidget(self.in_stu_search, 1)
        srow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self.refresh))
        t1l.addLayout(srow)
        self.tbl_stus = QTableWidget(0, 5)
        self.tbl_stus.setHorizontalHeaderLabels(["MSSV", "Họ và tên", "Đơn vị", "Quyền đang cấp", "Thao tác"])
        self.tbl_stus.setAlternatingRowColors(True)
        self.tbl_stus.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl_stus.verticalHeader().setVisible(False)
        self.tbl_stus.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        t1l.addWidget(self.tbl_stus, 1)
        self.tabs.addTab(t1, "Sinh viên phân quyền")
        self.refresh()

    def refresh(self):
        q = self.in_stu_search.text().strip()

        def _fetch():
            return (self.api.get("/auth/admins"), self.api.get("/auth/student-accounts", {"limit": 60, "search": q}))

        def _done(pair):
            ra, rs = pair
            admins = ra.data.get("data") or [] if ra.ok else []
            self.tbl_admins.setRowCount(len(admins))
            for i, a in enumerate(admins):
                self.tbl_admins.setRowHeight(i, 34)
                self.tbl_admins.setItem(i, 0, QTableWidgetItem(str(a.get("username") or "")))
                self.tbl_admins.setItem(i, 1, QTableWidgetItem(str(a.get("fullName") or "")))
                self.tbl_admins.setItem(i, 2, QTableWidgetItem(str(a.get("role") or "")))
                self.tbl_admins.setItem(i, 3, QTableWidgetItem(fmt_datetime(a.get("lastLoginAt"))))

            stus = rs.data.get("data") or [] if rs.ok else []
            self.tbl_stus.setRowCount(len(stus))
            for i, s in enumerate(stus):
                self.tbl_stus.setRowHeight(i, 38)
                perms = s.get("permissions") or {}
                active_p = [k for k, v in perms.items() if v]
                self.tbl_stus.setItem(i, 0, QTableWidgetItem(str(s.get("studentNo") or "")))
                self.tbl_stus.setItem(i, 1, QTableWidgetItem(str(s.get("fullName") or "")))
                self.tbl_stus.setItem(i, 2, QTableWidgetItem(str(s.get("department") or "—")))
                self.tbl_stus.setItem(i, 3, QTableWidgetItem(", ".join(active_p) if active_p else "Sinh viên thường"))
                w = QWidget()
                r = QHBoxLayout(w)
                r.setContentsMargins(2, 2, 2, 2)
                r.addWidget(make_btn("Phân quyền", "OutlineBtn", lambda _=False, item=s: self._perm_dialog(item)))
                r.addWidget(
                    make_btn(
                        "Reset MK",
                        "DangerBtn",
                        lambda _=False, sid=s["id"]: run_async(
                            lambda: self.api.post(f"/auth/student-accounts/{sid}/reset-password"),
                            lambda res: QMessageBox.information(self, "Đặt lại mật khẩu", res.message),
                            self,
                        ),
                    )
                )
                self.tbl_stus.setCellWidget(i, 4, w)

        run_async(_fetch, _done, self)

    def _perm_dialog(self, s: dict):
        dlg = QDialog(self)
        dlg.setWindowTitle(f"Phân quyền — {s.get('fullName', '')}")
        lay = QVBoxLayout(dlg)
        perms = s.get("permissions") or {}
        cb_att = QCheckBox("Quản lý điểm danh (canManageAttendance)")
        cb_att.setChecked(bool(perms.get("canManageAttendance")))
        cb_vol = QCheckBox("Quản lý tình nguyện (canManageVolunteer)")
        cb_vol.setChecked(bool(perms.get("canManageVolunteer")))
        cb_cre = QCheckBox("Tạo hoạt động mới (canCreateActivity)")
        cb_cre.setChecked(bool(perms.get("canCreateActivity")))
        cb_rm = QCheckBox("Quản lý mượn phòng (canManageRooms)")
        cb_rm.setChecked(bool(perms.get("canManageRooms")))
        for c in (cb_att, cb_vol, cb_cre, cb_rm):
            lay.addWidget(c)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Lưu quyền", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "permissions": {
                    "canManageAttendance": cb_att.isChecked(),
                    "canManageVolunteer": cb_vol.isChecked(),
                    "canCreateActivity": cb_cre.isChecked(),
                    "canManageRooms": cb_rm.isChecked(),
                }
            }
            run_async(lambda: self.api.patch(f"/auth/student-accounts/{s['id']}/permissions", body), lambda _: self.refresh(), self)


class SettingsPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(14)
        lay.addWidget(page_header("Cài đặt & Tài khoản", "Đổi mật khẩu và cấu hình hệ thống"))

        # Change password
        pcard, play = make_card(16)
        pt = QLabel("Đổi mật khẩu tài khoản")
        pt.setObjectName("SectionTitle")
        play.addWidget(pt)
        pf = QFormLayout()
        self.in_cur = QLineEdit()
        self.in_cur.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new = QLineEdit()
        self.in_new.setEchoMode(QLineEdit.EchoMode.Password)
        pf.addRow("Mật khẩu hiện tại:", self.in_cur)
        pf.addRow("Mật khẩu mới:", self.in_new)
        play.addLayout(pf)
        prow = QHBoxLayout()
        prow.addStretch()
        prow.addWidget(make_btn("Cập nhật mật khẩu", "PrimaryBtn", self._change_pw))
        play.addLayout(prow)
        lay.addWidget(pcard)

        # System settings (super admin)
        if self.api.session and self.api.session.is_super_admin:
            scard, slay = make_card(16)
            st = QLabel("Cấu hình hệ thống")
            st.setObjectName("SectionTitle")
            slay.addWidget(st)
            self.cb_lookup = QCheckBox("Cho phép sinh viên tra cứu ngày tình nguyện")
            self.cb_lookup.setChecked(self.api.volunteer_lookup_enabled)
            slay.addWidget(self.cb_lookup)
            srow = QHBoxLayout()
            srow.addStretch()
            srow.addWidget(make_btn("Lưu cấu hình", "PrimaryBtn", self._save_settings))
            slay.addLayout(srow)
            lay.addWidget(scard)

        lay.addStretch()

    def _change_pw(self):
        sess = self.api.session
        path = "/auth/student/change-password" if (sess and sess.is_student and not sess.is_delegated) else "/auth/change-password"
        body = {"currentPassword": self.in_cur.text(), "newPassword": self.in_new.text()}
        run_async(
            lambda: self.api.post(path, body),
            lambda r: (
                QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                (self.in_cur.clear(), self.in_new.clear()) if r.ok else None,
            ),
            self,
        )

    def _save_settings(self):
        val = "true" if self.cb_lookup.isChecked() else "false"
        run_async(
            lambda: self.api.put("/settings", {"VOLUNTEER_LOOKUP_ENABLED": val}),
            lambda r: (
                setattr(self.api, "volunteer_lookup_enabled", self.cb_lookup.isChecked()) if r.ok else None,
                QMessageBox.information(self, "Cài đặt", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
            ),
            self,
        )
