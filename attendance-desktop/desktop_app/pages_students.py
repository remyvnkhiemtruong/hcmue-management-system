from urllib.parse import quote

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QPixmap
from PyQt6.QtWidgets import (
    QComboBox,
    QDialog,
    QFileDialog,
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


class StudentDetailDialog(QDialog):
    def __init__(self, api: ApiClient, student_no: str, register_nfc_cb=None, parent=None):
        super().__init__(parent)
        self.api = api
        self.student_no = student_no
        self.register_nfc_cb = register_nfc_cb
        self.setWindowTitle(f"Hồ sơ sinh viên — {student_no}")
        self.resize(820, 620)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(12)

        # Header with 3x4 photo + basic info
        head_card, head_lay = make_card(14)
        top_row = QHBoxLayout()
        self.photo_lbl = QLabel("Ảnh 3×4")
        self.photo_lbl.setFixedSize(90, 120)
        self.photo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.photo_lbl.setStyleSheet("background:#F1F5F9;border:1px solid #CBD5E1;border-radius:10px;color:#64748B;")
        top_row.addWidget(self.photo_lbl)

        info_col = QVBoxLayout()
        self.lbl_name = QLabel("Đang tải...")
        self.lbl_name.setObjectName("PageTitle")
        self.lbl_meta = QLabel("")
        self.lbl_meta.setObjectName("Muted")
        self.lbl_rfid_status = QLabel("")
        info_col.addWidget(self.lbl_name)
        info_col.addWidget(self.lbl_meta)
        info_col.addWidget(self.lbl_rfid_status)
        info_col.addStretch()
        top_row.addLayout(info_col, 1)
        head_lay.addLayout(top_row)
        lay.addWidget(head_card)

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 1: Edit profile & RFID
        tab_info = QWidget()
        ti_lay = QVBoxLayout(tab_info)
        form_row = QHBoxLayout()
        f1 = QFormLayout()
        f2 = QFormLayout()

        self.in_fullName = QLineEdit()
        self.in_dept = QLineEdit()
        self.in_cohort = QLineEdit()
        self.in_dob = QLineEdit()
        self.in_dob.setPlaceholderText("dd/MM/yyyy")
        self.in_gender = QLineEdit()
        self.in_ethnicity = QLineEdit()
        self.in_cccd = QLineEdit()
        self.in_email = QLineEdit()
        self.in_phone = QLineEdit()
        self.in_cardNumber = QLineEdit()
        self.in_cardNumber.setReadOnly(True)
        self.in_cardIssued = QLineEdit()
        self.in_cardIssued.setReadOnly(True)

        f1.addRow("Họ và tên:", self.in_fullName)
        f1.addRow("Đơn vị:", self.in_dept)
        f1.addRow("Khóa:", self.in_cohort)
        f1.addRow("Ngày sinh:", self.in_dob)
        f1.addRow("Giới tính:", self.in_gender)
        f1.addRow("Dân tộc:", self.in_ethnicity)

        f2.addRow("CCCD:", self.in_cccd)
        f2.addRow("Email:", self.in_email)
        f2.addRow("Số điện thoại:", self.in_phone)
        f2.addRow("Số thẻ (khóa):", self.in_cardNumber)
        f2.addRow("Ngày cấp thẻ (khóa):", self.in_cardIssued)

        form_row.addLayout(f1, 1)
        form_row.addLayout(f2, 1)
        ti_lay.addLayout(form_row)

        # RFID row
        rfid_card, rfid_lay = make_card(12, soft=True)
        rf_row = QHBoxLayout()
        self.in_rfid = QLineEdit()
        self.in_rfid.setPlaceholderText("Chạm thẻ lên đầu đọc ACR1252 hoặc nhập UID...")
        rf_row.addWidget(QLabel("Mã thẻ RFID:"))
        rf_row.addWidget(self.in_rfid, 1)
        rf_row.addWidget(make_btn("Lưu / Thay thẻ", "PrimaryBtn", self._save_rfid))
        rf_row.addWidget(make_btn("Gỡ thẻ", "DangerBtn", self._remove_rfid))
        rfid_lay.addLayout(rf_row)
        ti_lay.addWidget(rfid_card)

        btn_bar = QHBoxLayout()
        btn_bar.addStretch()
        btn_bar.addWidget(make_btn("Lưu thông tin sinh viên", "PrimaryBtn", self._save_info))
        btn_bar.addWidget(make_btn("Đóng", "OutlineBtn", self.accept))
        ti_lay.addLayout(btn_bar)
        self.tabs.addTab(tab_info, "Thông tin & Thẻ")

        # Tab 2: Volunteer history
        self.tbl_vol = QTableWidget(0, 3)
        self.tbl_vol.setHorizontalHeaderLabels(["Hoạt động", "Ngày", "Số ngày TN"])
        self.tbl_vol.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_vol, "Ngày tình nguyện")

        # Tab 3: Attendance history
        self.tbl_att = QTableWidget(0, 3)
        self.tbl_att.setHorizontalHeaderLabels(["Buổi điểm danh", "Thời gian", "Hình thức"])
        self.tbl_att.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_att, "Lịch sử điểm danh")

        # Tab 4: Card update history
        self.tbl_rf = QTableWidget(0, 4)
        self.tbl_rf.setHorizontalHeaderLabels(["Thời gian", "Loại", "Thẻ cũ", "Thẻ mới"])
        self.tbl_rf.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_rf, "Lịch sử thẻ")

        if self.register_nfc_cb:
            self.register_nfc_cb(self._on_nfc_uid)

        self._load_all()

    def closeEvent(self, event):
        if self.register_nfc_cb:
            self.register_nfc_cb(None)
        super().closeEvent(event)

    def _on_nfc_uid(self, uid: str):
        self.in_rfid.setText(uid)

    def _load_all(self):
        enc = quote(self.student_no, safe="")

        def _fetch():
            r = self.api.get(f"/students/{enc}")
            photo = self.api.get_bytes(f"/students/photo/{enc}")
            vol = self.api.get(f"/students/{enc}/volunteer")
            att = self.api.get(f"/students/{enc}/attendance")
            rf = self.api.get(f"/students/{enc}/rfid-history")
            return (r, photo, vol, att, rf)

        def _done(bundle):
            r, photo, vol, att, rf = bundle
            if not r.ok:
                QMessageBox.warning(self, "Lỗi", r.message)
                return
            st = r.data.get("data") or {}
            self.lbl_name.setText(str(st.get("fullName") or ""))
            self.lbl_meta.setText(f"MSSV: {st.get('studentNo', '')} • {st.get('department') or '—'} • {st.get('cohort') or '—'}")
            rfid_val = str(st.get("rfid") or "")
            self.lbl_rfid_status.setText(f"Thẻ RFID: {rfid_val}" if rfid_val else "Chưa gắn thẻ RFID")

            self.in_fullName.setText(str(st.get("fullName") or ""))
            self.in_dept.setText(str(st.get("department") or ""))
            self.in_cohort.setText(str(st.get("cohort") or ""))
            self.in_dob.setText(str(st.get("dob") or ""))
            self.in_gender.setText(str(st.get("gender") or ""))
            self.in_ethnicity.setText(str(st.get("ethnicity") or ""))
            self.in_cccd.setText(str(st.get("cccd") or ""))
            self.in_email.setText(str(st.get("email") or ""))
            self.in_phone.setText(str(st.get("phone") or ""))
            self.in_cardNumber.setText(str(st.get("cardNumber") or ""))
            self.in_cardIssued.setText(str(st.get("cardIssuedDate") or ""))
            self.in_rfid.setText(rfid_val)

            if photo:
                pm = QPixmap()
                if pm.loadFromData(photo):
                    self.photo_lbl.setPixmap(
                        pm.scaled(90, 120, Qt.AspectRatioMode.KeepAspectRatioByExpanding, Qt.TransformationMode.SmoothTransformation)
                    )

            vols = vol.data.get("data") or [] if vol.ok else []
            self.tbl_vol.setRowCount(len(vols))
            for i, v in enumerate(vols):
                self.tbl_vol.setItem(i, 0, QTableWidgetItem(str(v.get("activityName") or "")))
                self.tbl_vol.setItem(i, 1, QTableWidgetItem(fmt_date(v.get("activityDate"))))
                self.tbl_vol.setItem(i, 2, QTableWidgetItem(f"+{v.get('volunteerDays', 0)}"))

            atts = att.data.get("data") or [] if att.ok else []
            self.tbl_att.setRowCount(len(atts))
            for i, a in enumerate(atts):
                sess = a.get("session") or {}
                self.tbl_att.setItem(i, 0, QTableWidgetItem(str(sess.get("name") or "")))
                self.tbl_att.setItem(i, 1, QTableWidgetItem(fmt_datetime(a.get("attendanceTime"))))
                self.tbl_att.setItem(i, 2, QTableWidgetItem(str(a.get("scanType") or "")))

            rfs = rf.data.get("data") or [] if rf.ok else []
            self.tbl_rf.setRowCount(len(rfs))
            for i, x in enumerate(rfs):
                self.tbl_rf.setItem(i, 0, QTableWidgetItem(fmt_datetime(x.get("createdAt"))))
                self.tbl_rf.setItem(i, 1, QTableWidgetItem(vn_label(x.get("updateType"))))
                self.tbl_rf.setItem(i, 2, QTableWidgetItem(str(x.get("oldRfid") or "—")))
                self.tbl_rf.setItem(i, 3, QTableWidgetItem(str(x.get("newRfid") or "—")))

        run_async(_fetch, _done, self)

    def _save_info(self):
        enc = quote(self.student_no, safe="")
        payload = {
            "fullName": self.in_fullName.text().strip(),
            "department": self.in_dept.text().strip() or None,
            "cohort": self.in_cohort.text().strip() or None,
            "dob": self.in_dob.text().strip() or None,
            "gender": self.in_gender.text().strip() or None,
            "ethnicity": self.in_ethnicity.text().strip() or None,
            "cccd": self.in_cccd.text().strip() or None,
            "email": self.in_email.text().strip() or None,
            "phone": self.in_phone.text().strip() or None,
        }
        run_async(
            lambda: self.api.patch(f"/students/{enc}", payload),
            lambda r: (
                QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                self._load_all() if r.ok else None,
            ),
            self,
        )

    def _save_rfid(self):
        uid = self.in_rfid.text().strip()
        if not uid:
            QMessageBox.warning(self, "Thiếu mã thẻ", "Vui lòng chạm thẻ hoặc nhập UID RFID")
            return
        enc = quote(self.student_no, safe="")
        run_async(
            lambda: self.api.patch(f"/students/{enc}/rfid", {"rfid": uid}),
            lambda r: (
                QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                self._load_all() if r.ok else None,
            ),
            self,
        )

    def _remove_rfid(self):
        enc = quote(self.student_no, safe="")
        run_async(
            lambda: self.api.delete(f"/students/{enc}/rfid"),
            lambda r: (
                QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                self._load_all() if r.ok else None,
            ),
            self,
        )


class StudentsPage(QWidget):
    def __init__(self, api: ApiClient, register_nfc_cb=None):
        super().__init__()
        self.api = api
        self.register_nfc_cb = register_nfc_cb
        self.page = 1
        self.total_pages = 1
        self.rows: list[dict] = []

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)

        right_btns = [
            make_btn("+ Thêm sinh viên", "PrimaryBtn", self._create_dialog),
            make_btn("Xuất Excel", "OutlineBtn", self._export_excel),
        ]
        lay.addWidget(page_header("Danh sách sinh viên", "Tra cứu, chỉnh sửa hồ sơ và quản lý thẻ NFC/RFID sinh viên", right_btns))

        # Filter bar
        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm theo MSSV, Họ tên, CCCD, RFID...")
        self.in_search.returnPressed.connect(self._on_search)
        self.cb_dept = QComboBox()
        self.cb_dept.addItem("Tất cả đơn vị", "")
        self.cb_dept.setMinimumWidth(200)
        self.cb_dept.currentIndexChanged.connect(self._on_search)
        frow.addWidget(self.in_search, 1)
        frow.addWidget(self.cb_dept)
        frow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self._on_search))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        # Table
        tcard, tlay = make_card(12)
        self.lbl_count = QLabel("Đang tải...")
        self.lbl_count.setObjectName("Muted")
        tlay.addWidget(self.lbl_count)

        self.tbl = QTableWidget(0, 7)
        self.tbl.setHorizontalHeaderLabels(["MSSV", "Họ và tên", "Đơn vị", "Khóa", "Ngày sinh", "Thẻ RFID", "Thao tác"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        self.tbl.cellDoubleClicked.connect(lambda r, _c: self._open_row(r))
        tlay.addWidget(self.tbl, 1)

        prow = QHBoxLayout()
        self.btn_prev = make_btn("← Trang trước", "OutlineBtn", lambda: self._go_page(self.page - 1))
        self.lbl_page = QLabel("Trang 1 / 1")
        self.lbl_page.setObjectName("Muted")
        self.btn_next = make_btn("Trang sau →", "OutlineBtn", lambda: self._go_page(self.page + 1))
        prow.addWidget(self.btn_prev)
        prow.addStretch()
        prow.addWidget(self.lbl_page)
        prow.addStretch()
        prow.addWidget(self.btn_next)
        tlay.addLayout(prow)
        lay.addWidget(tcard, 1)

        self._load_filters()
        self.refresh()

    def search_direct(self, text: str):
        self.in_search.setText(text)
        self._on_search()

    def _load_filters(self):
        def _done(res):
            if not res.ok:
                return
            depts = (res.data.get("data") or {}).get("departments") or res.data.get("departments") or []
            self.cb_dept.blockSignals(True)
            self.cb_dept.clear()
            self.cb_dept.addItem("Tất cả đơn vị", "")
            for d in depts:
                if d:
                    self.cb_dept.addItem(str(d), str(d))
            self.cb_dept.blockSignals(False)

        run_async(lambda: self.api.get("/students/filters"), _done, self)

    def _on_search(self):
        self.page = 1
        self.refresh()

    def _go_page(self, p: int):
        if 1 <= p <= self.total_pages:
            self.page = p
            self.refresh()

    def refresh(self):
        params = {"page": self.page, "limit": 25, "search": self.in_search.text().strip()}
        dept = self.cb_dept.currentData()
        if dept:
            params["department"] = dept

        def _done(res):
            if not res.ok:
                self.lbl_count.setText(res.message)
                return
            self.rows = res.data.get("data") or []
            pg = res.data.get("pagination") or {}
            total = int(pg.get("total", len(self.rows)))
            self.total_pages = max(1, int(pg.get("totalPages", 1)))
            self.lbl_count.setText(f"Tổng cộng: {total:,} sinh viên (nhấp đúp hoặc bấm Chi tiết để xem ảnh 3×4 & sửa)")
            self.lbl_page.setText(f"Trang {self.page} / {self.total_pages}")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.total_pages)

            self.tbl.setRowCount(len(self.rows))
            for i, st in enumerate(self.rows):
                self.tbl.setRowHeight(i, 36)
                self.tbl.setItem(i, 0, QTableWidgetItem(str(st.get("studentNo") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(st.get("fullName") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(st.get("department") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(str(st.get("cohort") or "—")))
                self.tbl.setItem(i, 4, QTableWidgetItem(str(st.get("dob") or "—")))
                rfid = str(st.get("rfid") or "")
                self.tbl.setItem(i, 5, QTableWidgetItem(rfid if rfid else "Chưa gắn"))
                btn = make_btn("Chi tiết", "OutlineBtn", lambda _=False, sno=str(st.get("studentNo") or ""): self._open_detail(sno))
                self.tbl.setCellWidget(i, 6, btn)

        run_async(lambda: self.api.get("/students", params), _done, self)

    def _open_row(self, row: int):
        if 0 <= row < len(self.rows):
            self._open_detail(str(self.rows[row].get("studentNo") or ""))

    def _open_detail(self, student_no: str):
        dlg = StudentDetailDialog(self.api, student_no, self.register_nfc_cb, self)
        dlg.exec()
        self.refresh()

    def _create_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Thêm sinh viên mới")
        dlg.resize(420, 260)
        lay = QVBoxLayout(dlg)
        form = QFormLayout()
        in_no, in_name, in_dept, in_coh = QLineEdit(), QLineEdit(), QLineEdit(), QLineEdit()
        form.addRow("MSSV *:", in_no)
        form.addRow("Họ và tên *:", in_name)
        form.addRow("Đơn vị:", in_dept)
        form.addRow("Khóa:", in_coh)
        lay.addLayout(form)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Tạo mới", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "studentNo": in_no.text().strip(),
                "fullName": in_name.text().strip(),
                "department": in_dept.text().strip() or None,
                "cohort": in_coh.text().strip() or None,
            }
            run_async(
                lambda: self.api.post("/students", body),
                lambda r: (
                    QMessageBox.information(self, "Thành công", r.message) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                    self.refresh() if r.ok else None,
                ),
                self,
            )

    def _export_excel(self):
        path, _ = QFileDialog.getSaveFileName(self, "Lưu danh sách sinh viên", "danh-sach-sinh-vien-hcmue.xlsx", "Excel (*.xlsx)")
        if not path:
            return
        run_async(
            lambda: self.api.get_bytes("/students/export"),
            lambda b: (
                open(path, "wb").write(b) if b else None,
                QMessageBox.information(self, "Xuất Excel", f"Đã lưu: {path}") if b else QMessageBox.warning(self, "Lỗi", "Không thể xuất Excel"),
            ),
            self,
        )


class RfidHistoryPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 16, 20, 16)
        lay.setSpacing(12)
        lay.addWidget(
            page_header(
                "Lịch sử cập nhật thẻ",
                "Theo dõi toàn bộ lượt gán mới, thay thế và gỡ thẻ NFC/RFID",
                [make_btn("Làm mới", "OutlineBtn", self.refresh)],
            )
        )
        card, clay = make_card(12)
        self.tbl = QTableWidget(0, 6)
        self.tbl.setHorizontalHeaderLabels(["Thời gian", "MSSV", "Họ và tên", "Loại cập nhật", "Thẻ cũ", "Thẻ mới"])
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        self.tbl.horizontalHeader().setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        clay.addWidget(self.tbl, 1)
        lay.addWidget(card, 1)
        self.refresh()

    def refresh(self):
        def _done(res):
            if not res.ok:
                return
            rows = res.data.get("data") or []
            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                self.tbl.setRowHeight(i, 34)
                self.tbl.setItem(i, 0, QTableWidgetItem(fmt_datetime(r.get("createdAt"))))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(stu.get("studentNo") or "—")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(stu.get("fullName") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(vn_label(r.get("updateType"))))
                self.tbl.setItem(i, 4, QTableWidgetItem(str(r.get("oldRfid") or "—")))
                self.tbl.setItem(i, 5, QTableWidgetItem(str(r.get("newRfid") or "—")))

        run_async(lambda: self.api.get("/rfid/history", {"limit": 150}), _done, self)
