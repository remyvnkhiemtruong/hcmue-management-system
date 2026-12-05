#!/usr/bin/env python3
"""
Activities (CRUD + Bulk Approval), Volunteer Records (CRUD + Excel Import/Export),
and Full Multi-Campus Room Booking (strictly enforcing canManageRooms) pages.
© Copyright by Truong Minh Khiem
"""
from datetime import date

from PyQt6.QtCore import QDate, Qt
from PyQt6.QtGui import QFont
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDateEdit,
    QDialog,
    QFileDialog,
    QFormLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QSpinBox,
    QTabWidget,
    QTableWidgetItem,
    QTextEdit,
    QVBoxLayout,
    QWidget,
)

from core import HCMUE_UNITS, TIME_SLOTS, download_excel, make_table


class ActivitiesPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.rows: list[dict] = []
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Hoạt động tình nguyện")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn_new = QPushButton("+ Tạo hoạt động mới")
        btn_new.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:7px 14px;font-weight:bold;")
        btn_new.clicked.connect(self._create_dialog)
        btn_approve = QPushButton("Xét duyệt & Cộng ngày TN")
        btn_approve.clicked.connect(self._open_approvals_dialog)
        btn_del = QPushButton("Xóa hoạt động")
        btn_del.setStyleSheet("color:#dc2626;")
        btn_del.clicked.connect(self._delete_selected)
        btn_ref = QPushButton("Làm mới")
        btn_ref.clicked.connect(self.refresh)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(btn_new)
        hdr.addWidget(btn_approve)
        hdr.addWidget(btn_del)
        hdr.addWidget(btn_ref)
        lay.addLayout(hdr)

        self.table = make_table(["Tên hoạt động", "Ngày bắt đầu", "Số ngày TN", "Đơn vị tổ chức", "Trạng thái"])
        lay.addWidget(self.table, 1)

    def refresh(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/activities", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.rows = res.get("data", [])
            self.table.setRowCount(len(self.rows))
            for i, a in enumerate(self.rows):
                dt = str(a.get("activityDate") or "")[:10]
                for c, val in enumerate([a.get("name", ""), dt or "—", str(a.get("volunteerDays", 1)), a.get("organizer") or "—", a.get("status", "")]):
                    self.table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)

    def _create_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Tạo hoạt động tình nguyện mới")
        dlg.setMinimumWidth(460)
        form = QFormLayout(dlg)
        e_name, e_loc, e_org = QLineEdit(), QLineEdit(), QLineEdit()
        e_days = QLineEdit("1")
        d_start = QDateEdit(QDate.currentDate())
        d_start.setCalendarPopup(True)
        d_start.setDisplayFormat("yyyy-MM-dd")
        d_end = QDateEdit(QDate.currentDate())
        d_end.setCalendarPopup(True)
        d_end.setDisplayFormat("yyyy-MM-dd")
        chk_s, chk_c, chk_t = QCheckBox("Ca Sáng (tự mở 05:00)"), QCheckBox("Ca Chiều (tự mở 12:00)"), QCheckBox("Ca Tối (tự mở 17:00)")
        chk_s.setChecked(True)
        chk_c.setChecked(True)
        e_cap = QSpinBox()
        e_cap.setRange(1, 5000)
        e_cap.setValue(30)
        chk_req = QCheckBox("Yêu cầu sinh viên đăng ký trước")

        form.addRow("Tên hoạt động *:", e_name)
        form.addRow("Địa điểm:", e_loc)
        form.addRow("Đơn vị tổ chức:", e_org)
        form.addRow("Số ngày TN / buổi:", e_days)
        form.addRow("Từ ngày:", d_start)
        form.addRow("Đến ngày:", d_end)
        shift_row = QHBoxLayout()
        shift_row.addWidget(chk_s)
        shift_row.addWidget(chk_c)
        shift_row.addWidget(chk_t)
        form.addRow("Các ca:", shift_row)
        form.addRow("Chỉ tiêu / ca:", e_cap)
        form.addRow(chk_req)

        btn = QPushButton("Tạo hoạt động")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        form.addRow(btn)

        def submit():
            if not e_name.text().strip():
                QMessageBox.warning(dlg, "Thiếu thông tin", "Vui lòng nhập tên hoạt động.")
                return
            sessions = [lbl for chk, lbl in [(chk_s, "Sáng"), (chk_c, "Chiều"), (chk_t, "Tối")] if chk.isChecked()]
            btn.setEnabled(False)
            try:
                res = self.app.http.post(
                    f"{self.app.server_url}/api/activities",
                    json={
                        "name": e_name.text().strip(),
                        "location": e_loc.text().strip() or None,
                        "organizer": e_org.text().strip() or None,
                        "volunteerDays": float(e_days.text().replace(",", ".") or 1),
                        "startDate": d_start.date().toString("yyyy-MM-dd"),
                        "endDate": d_end.date().toString("yyyy-MM-dd"),
                        "daysOfWeek": [0, 1, 2, 3, 4, 5, 6],
                        "sessionsPerDay": sessions,
                        "shiftCapacity": e_cap.value(),
                        "requireRegistration": chk_req.isChecked(),
                        "requiredAttendanceRounds": 2,
                        "status": "REGISTRATION_OPEN",
                    },
                    timeout=15,
                )
                data = res.json()
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", data.get("message", "Không tạo được hoạt động"))
                    btn.setEnabled(True)
                    return
                QMessageBox.information(dlg, "Thành công", f"Đã tạo hoạt động ({data.get('createdShiftsCount', 0)} ca). Buổi điểm danh sẽ tự mở đúng ngày & khung giờ.")
                dlg.accept()
                self.refresh()
            except Exception as e:
                btn.setEnabled(True)
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(submit)
        dlg.exec()

    def _open_approvals_dialog(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            QMessageBox.information(self, "Chọn hoạt động", "Vui lòng chọn 1 hoạt động trong bảng.")
            return
        act = self.rows[row]
        dlg = QDialog(self)
        dlg.setWindowTitle(f"Xét duyệt — {act['name']}")
        dlg.resize(760, 480)
        lay = QVBoxLayout(dlg)
        tbl = make_table(["MSSV", "Họ và tên", "Số lượt điểm danh", "Đủ điều kiện", "Trạng thái duyệt"])
        lay.addWidget(tbl, 1)
        approvals_data: list[dict] = []

        def load_app():
            nonlocal approvals_data
            try:
                res = self.app.http.get(f"{self.app.server_url}/api/activities/{act['id']}/approvals", timeout=12).json()
                approvals_data = res.get("data", [])
                tbl.setRowCount(len(approvals_data))
                for i, a in enumerate(approvals_data):
                    for c, v in enumerate([a.get("studentNo", ""), a.get("fullName", ""), str(a.get("attendanceCount", 0)), "Đủ" if a.get("eligible") else "Chưa đủ", a.get("approvalStatus") or "PENDING"]):
                        tbl.setItem(i, c, QTableWidgetItem(v))
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn_bulk = QPushButton("Duyệt hàng loạt tất cả sinh viên đủ điều kiện")
        btn_bulk.setStyleSheet("background:#059669;color:white;border:none;border-radius:6px;padding:8px 16px;font-weight:bold;")

        def do_bulk():
            ids = [a["studentId"] for a in approvals_data if a.get("eligible") and a.get("approvalStatus") != "APPROVED"]
            if not ids:
                QMessageBox.information(dlg, "Thông báo", "Không có sinh viên đủ điều kiện chờ duyệt.")
                return
            try:
                res = self.app.http.post(f"{self.app.server_url}/api/activities/{act['id']}/approve-bulk", json={"studentIds": ids}, timeout=20)
                if res.ok:
                    QMessageBox.information(dlg, "Thành công", f"Đã duyệt & cộng ngày tình nguyện cho {len(ids)} sinh viên.")
                    load_app()
                else:
                    QMessageBox.critical(dlg, "Lỗi", res.json().get("message", "Duyệt thất bại"))
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn_bulk.clicked.connect(do_bulk)
        lay.addWidget(btn_bulk)
        load_app()
        dlg.exec()

    def _delete_selected(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            return
        act = self.rows[row]
        if QMessageBox.question(self, "Xác nhận", f"Xóa hoạt động '{act['name']}'?") != QMessageBox.StandardButton.Yes:
            return
        try:
            res = self.app.http.delete(f"{self.app.server_url}/api/activities/{act['id']}", timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Không xóa được hoạt động"))
            else:
                self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))


class VolunteerPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.page = 1
        self.rows: list[dict] = []

        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Kết quả & Ngày tình nguyện")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText("Tìm MSSV, Họ tên, Hoạt động...")
        self.search_input.returnPressed.connect(lambda: self.load_page(1))
        btn_find = QPushButton("Tìm")
        btn_find.clicked.connect(lambda: self.load_page(1))
        btn_add = QPushButton("+ Cộng ngày thủ công")
        btn_add.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:6px 12px;font-weight:bold;")
        btn_add.clicked.connect(self._add_record_dialog)
        btn_imp = QPushButton("Import Excel")
        btn_imp.clicked.connect(self._import_excel)
        btn_exp = QPushButton("Xuất Excel")
        btn_exp.clicked.connect(lambda: download_excel(self, self.app.http, f"{self.app.server_url}/api/volunteer/export", "ket-qua-tinh-nguyen-hcmue.xlsx"))
        btn_del = QPushButton("Xóa dòng chọn")
        btn_del.setStyleSheet("color:#dc2626;")
        btn_del.clicked.connect(self._delete_selected)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(self.search_input)
        hdr.addWidget(btn_find)
        hdr.addWidget(btn_add)
        hdr.addWidget(btn_imp)
        hdr.addWidget(btn_exp)
        hdr.addWidget(btn_del)
        lay.addLayout(hdr)

        self.table = make_table(["MSSV", "Họ và tên", "Đơn vị", "Hoạt động", "Ngày", "Số ngày TN"])
        lay.addWidget(self.table, 1)

        nav = QHBoxLayout()
        self.lbl_page = QLabel("Trang 1")
        btn_p = QPushButton("← Trang trước")
        btn_p.clicked.connect(lambda: self.load_page(max(1, self.page - 1)))
        btn_n = QPushButton("Trang sau →")
        btn_n.clicked.connect(lambda: self.load_page(self.page + 1))
        nav.addWidget(self.lbl_page)
        nav.addStretch()
        nav.addWidget(btn_p)
        nav.addWidget(btn_n)
        lay.addLayout(nav)

    def refresh(self):
        self.load_page(self.page)

    def load_page(self, p: int):
        self.page = p
        q = self.search_input.text().strip()

        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/volunteer/records", params={"page": p, "limit": 50, "search": q}, timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.rows = res.get("data", [])
            pg = res.get("pagination") or {}
            self.lbl_page.setText(f"Trang {pg.get('page', p)} / {pg.get('totalPages', 1)}  (Tổng: {pg.get('total', 0):,} lượt)")
            self.table.setRowCount(len(self.rows))
            for i, r in enumerate(self.rows):
                st = r.get("student") or {}
                dt = str(r.get("activityDate") or "")[:10]
                for c, val in enumerate([st.get("studentNo", ""), st.get("fullName", ""), st.get("department") or "—", r.get("activityName", ""), dt or "—", str(r.get("volunteerDays", 0))]):
                    self.table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)

    def _add_record_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Cộng ngày tình nguyện thủ công")
        dlg.setMinimumWidth(420)
        form = QFormLayout(dlg)
        e_mssv, e_act, e_days = QLineEdit(), QLineEdit(), QLineEdit("1")
        d_dt = QDateEdit(QDate.currentDate())
        d_dt.setCalendarPopup(True)
        d_dt.setDisplayFormat("yyyy-MM-dd")
        form.addRow("MSSV *:", e_mssv)
        form.addRow("Tên hoạt động *:", e_act)
        form.addRow("Số ngày TN *:", e_days)
        form.addRow("Ngày:", d_dt)
        btn = QPushButton("Lưu kết quả")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        form.addRow(btn)

        def submit():
            try:
                res = self.app.http.post(
                    f"{self.app.server_url}/api/volunteer/records",
                    json={"studentNo": e_mssv.text().strip(), "activityName": e_act.text().strip(), "volunteerDays": float(e_days.text().replace(",", ".")), "activityDate": d_dt.date().toString("yyyy-MM-dd")},
                    timeout=10,
                )
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", res.json().get("message", "Thất bại"))
                    return
                dlg.accept()
                self.load_page(1)
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(submit)
        dlg.exec()

    def _import_excel(self):
        path, _ = QFileDialog.getOpenFileName(self, "Chọn file Excel tình nguyện (.xlsx)", "", "Excel Files (*.xlsx)")
        if not path:
            return
        try:
            with open(path, "rb") as f:
                res = self.app.http.post(f"{self.app.server_url}/api/import/excel", files={"file": (path.split("/")[-1], f)}, data={"type": "volunteer"}, timeout=120)
            data = res.json()
            if not res.ok:
                QMessageBox.critical(self, "Lỗi Import", data.get("message", "Import thất bại"))
            else:
                QMessageBox.information(self, "Import thành công", f"Đã import dữ liệu từ file Excel.\n{data.get('message', '')}")
                self.load_page(1)
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_selected(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            return
        rec = self.rows[row]
        if QMessageBox.question(self, "Xác nhận", "Xóa bản ghi ngày tình nguyện này?") != QMessageBox.StandardButton.Yes:
            return
        try:
            self.app.http.delete(f"{self.app.server_url}/api/volunteer/records/{rec['id']}", timeout=10)
            self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))


class RoomsPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        is_student = bool(app.user.get("isDelegatedStudent")) or str(app.user.get("role", "")).upper() == "SINH_VIEN"
        self.can_manage = (not is_student) and bool(app.is_super or app.perms.get("canManageRooms"))
        self.campuses: list[dict] = []
        self.bookings: list[dict] = []

        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        t = QLabel("Đăng ký & Quản lý mượn phòng")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        lay.addWidget(t)

        self.tabs = QTabWidget()
        self.tabs.addTab(self._build_book_tab(), "Đăng ký mượn phòng")
        self.tabs.addTab(self._build_lookup_tab(), "Tra cứu lịch mượn")
        if self.can_manage:
            self.tabs.addTab(self._build_manage_tab(), "Quản lý Cơ sở & Phòng")
        lay.addWidget(self.tabs, 1)

    def _build_book_tab(self) -> QWidget:
        w = QWidget()
        form = QFormLayout(w)
        form.setContentsMargins(20, 20, 20, 20)
        form.setSpacing(10)

        self.b_date = QDateEdit(QDate.currentDate())
        self.b_date.setCalendarPopup(True)
        self.b_date.setDisplayFormat("yyyy-MM-dd")
        self.b_slot = QComboBox()
        self.b_slot.addItems(TIME_SLOTS)
        self.b_campus = QComboBox()
        self.b_campus.currentIndexChanged.connect(self._update_rooms_dropdown)
        self.b_count = QSpinBox()
        self.b_count.setRange(1, 2000)
        self.b_count.setValue(30)
        self.b_count.valueChanged.connect(self._update_rooms_dropdown)
        self.b_room = QComboBox()
        self.b_unit = QComboBox()
        self.b_unit.addItems(HCMUE_UNITS)
        self.b_req = QLineEdit(self.app.user.get("fullName", ""))
        self.b_phone = QLineEdit(self.app.user.get("phone") or "")
        self.b_mssv = QLineEdit(self.app.user.get("staffCode") or "")
        self.b_purpose = QTextEdit()
        self.b_purpose.setMaximumHeight(80)

        form.addRow("Ngày sử dụng *:", self.b_date)
        form.addRow("Khung giờ *:", self.b_slot)
        form.addRow("Cơ sở / Phân hiệu *:", self.b_campus)
        form.addRow("Số lượng người *:", self.b_count)
        form.addRow("Phòng *:", self.b_room)
        form.addRow("Đơn vị *:", self.b_unit)
        form.addRow("Người phụ trách *:", self.b_req)
        form.addRow("Số điện thoại *:", self.b_phone)
        form.addRow("MSSV / Mã cán bộ:", self.b_mssv)
        form.addRow("Mục đích sử dụng *:", self.b_purpose)

        btn = QPushButton("Gửi đăng ký mượn phòng")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:8px;padding:9px 18px;font-weight:bold;")
        btn.clicked.connect(self._submit_booking)
        form.addRow(btn)
        return w

    def _build_lookup_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        lay.setSpacing(10)

        bar = QHBoxLayout()
        btn_ref = QPushButton("Làm mới lịch")
        btn_ref.clicked.connect(self._load_bookings)
        bar.addWidget(btn_ref)
        if self.can_manage:
            btn_ok = QPushButton("Duyệt")
            btn_ok.setStyleSheet("background:#059669;color:white;border:none;border-radius:6px;padding:6px 14px;font-weight:bold;")
            btn_ok.clicked.connect(lambda: self._update_booking_status("APPROVED"))
            btn_rej = QPushButton("Từ chối")
            btn_rej.clicked.connect(lambda: self._update_booking_status("REJECTED"))
            btn_del = QPushButton("Xóa lịch")
            btn_del.setStyleSheet("color:#dc2626;")
            btn_del.clicked.connect(self._delete_booking)
            bar.addWidget(btn_ok)
            bar.addWidget(btn_rej)
            bar.addWidget(btn_del)
        bar.addStretch()
        lay.addLayout(bar)

        self.book_table = make_table(["Ngày", "Giờ", "Cơ sở", "Phòng", "Đơn vị", "Người phụ trách", "Mục đích", "Trạng thái"])
        lay.addWidget(self.book_table, 1)
        return w

    def _build_manage_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        lay.setSpacing(12)

        row_c = QHBoxLayout()
        self.m_cname = QLineEdit()
        self.m_cname.setPlaceholderText("Tên cơ sở / phân hiệu mới")
        self.m_caddr = QLineEdit()
        self.m_caddr.setPlaceholderText("Địa chỉ")
        btn_add_c = QPushButton("+ Thêm cơ sở")
        btn_add_c.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:6px 12px;font-weight:bold;")
        btn_add_c.clicked.connect(self._add_campus)
        row_c.addWidget(self.m_cname, 1)
        row_c.addWidget(self.m_caddr, 1)
        row_c.addWidget(btn_add_c)
        lay.addLayout(row_c)

        row_r = QHBoxLayout()
        self.m_rcampus = QComboBox()
        self.m_rname = QLineEdit()
        self.m_rname.setPlaceholderText("Tên phòng mới")
        self.m_rcap = QSpinBox()
        self.m_rcap.setRange(1, 2000)
        self.m_rcap.setValue(50)
        btn_add_r = QPushButton("+ Thêm phòng")
        btn_add_r.setStyleSheet("background:#059669;color:white;border:none;border-radius:6px;padding:6px 12px;font-weight:bold;")
        btn_add_r.clicked.connect(self._add_room)
        row_r.addWidget(self.m_rcampus, 1)
        row_r.addWidget(self.m_rname, 1)
        row_r.addWidget(self.m_rcap)
        row_r.addWidget(btn_add_r)
        lay.addLayout(row_r)

        self.cat_table = make_table(["Cơ sở / Phân hiệu", "Địa chỉ", "Số phòng", "Danh sách phòng"])
        lay.addWidget(self.cat_table, 1)
        return w

    def refresh(self):
        self._load_catalog()
        self._load_bookings()

    def _load_catalog(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/rooms/catalog", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.campuses = res.get("data", [])
            self.b_campus.blockSignals(True)
            self.b_campus.clear()
            for c in self.campuses:
                self.b_campus.addItem(c.get("name", ""), c.get("id"))
            self.b_campus.blockSignals(False)
            self._update_rooms_dropdown()

            if self.can_manage:
                self.m_rcampus.clear()
                self.cat_table.setRowCount(len(self.campuses))
                for i, c in enumerate(self.campuses):
                    self.m_rcampus.addItem(c.get("name", ""), c.get("id"))
                    rooms = c.get("rooms") or []
                    r_txt = ", ".join(f"{r['name']} ({r['capacity']})" for r in rooms) or "Chưa có phòng"
                    for col, v in enumerate([c.get("name", ""), c.get("address") or "—", str(len(rooms)), r_txt]):
                        self.cat_table.setItem(i, col, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)

    def _update_rooms_dropdown(self):
        cid = self.b_campus.currentData()
        cap = self.b_count.value()
        campus = next((c for c in self.campuses if c.get("id") == cid), None)
        rooms = [r for r in (campus.get("rooms") or []) if r.get("capacity", 0) >= cap] if campus else []
        self.b_room.clear()
        if not rooms:
            self.b_room.addItem("— Chưa có phòng phù hợp tại cơ sở này —", "")
        else:
            for r in rooms:
                self.b_room.addItem(f"{r['name']} — Sức chứa {r['capacity']} người", r["name"])

    def _submit_booking(self):
        room_val = self.b_room.currentData()
        if not room_val:
            QMessageBox.warning(self, "Thiếu phòng", "Cơ sở này chưa có phòng phù hợp trong danh mục.")
            return
        if not self.b_req.text().strip() or not self.b_purpose.toPlainText().strip():
            QMessageBox.warning(self, "Thiếu thông tin", "Vui lòng nhập đầy đủ Người phụ trách và Mục đích sử dụng.")
            return
        parts = self.b_slot.currentText().split(" - ")
        try:
            res = self.app.http.post(
                f"{self.app.server_url}/api/rooms",
                json={
                    "campus": self.b_campus.currentText(),
                    "roomName": room_val,
                    "bookingDate": self.b_date.date().toString("yyyy-MM-dd"),
                    "startTime": parts[0],
                    "endTime": parts[-1],
                    "unitName": self.b_unit.currentText(),
                    "requester": f"{self.b_req.text().strip()} ({self.b_phone.text().strip()})" if self.b_phone.text().strip() else self.b_req.text().strip(),
                    "studentNo": self.b_mssv.text().strip() or None,
                    "purpose": f"[{self.b_count.value()} người] {self.b_purpose.toPlainText().strip()}",
                },
                timeout=10,
            )
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Gửi đăng ký thất bại"))
                return
            QMessageBox.information(self, "Thành công", "Đã gửi đăng ký mượn phòng thành công!")
            self.b_purpose.clear()
            self._load_bookings()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _load_bookings(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/rooms", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.bookings = res.get("data", [])
            self.book_table.setRowCount(len(self.bookings))
            for i, b in enumerate(self.bookings):
                dt = str(b.get("bookingDate") or "")[:10]
                tm = f"{b.get('startTime', '')} - {b.get('endTime', '')}"
                vals = [dt, tm, b.get("campus", ""), b.get("roomName", ""), b.get("unitName") or "—", b.get("requester", ""), b.get("purpose", ""), b.get("status", "")]
                for c, v in enumerate(vals):
                    self.book_table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)

    def _update_booking_status(self, status: str):
        row = self.book_table.currentRow()
        if row < 0 or row >= len(self.bookings):
            return
        b = self.bookings[row]
        try:
            res = self.app.http.patch(f"{self.app.server_url}/api/rooms/{b['id']}/status", json={"status": status}, timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Cập nhật thất bại"))
            else:
                self._load_bookings()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_booking(self):
        row = self.book_table.currentRow()
        if row < 0 or row >= len(self.bookings):
            return
        b = self.bookings[row]
        if QMessageBox.question(self, "Xác nhận", "Xóa lịch mượn phòng này?") != QMessageBox.StandardButton.Yes:
            return
        try:
            self.app.http.delete(f"{self.app.server_url}/api/rooms/{b['id']}", timeout=10)
            self._load_bookings()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _add_campus(self):
        if not self.m_cname.text().strip():
            return
        try:
            res = self.app.http.post(f"{self.app.server_url}/api/rooms/campuses", json={"name": self.m_cname.text().strip(), "address": self.m_caddr.text().strip() or None}, timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thất bại"))
                return
            self.m_cname.clear()
            self.m_caddr.clear()
            self._load_catalog()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _add_room(self):
        cid = self.m_rcampus.currentData()
        if not cid or not self.m_rname.text().strip():
            return
        try:
            res = self.app.http.post(f"{self.app.server_url}/api/rooms/catalog", json={"campusId": cid, "name": self.m_rname.text().strip(), "capacity": self.m_rcap.value()}, timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thất bại"))
                return
            self.m_rname.clear()
            self._load_catalog()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))
