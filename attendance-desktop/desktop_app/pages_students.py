"""Students directory, Student Detail modal (3x4 photo + RFID + 4-tab history), and RFID History page."""

from __future__ import annotations

from urllib.parse import quote

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtGui import QPainter, QPainterPath, QPixmap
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
    QScrollArea,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import (
    VN_ETHNICITIES,
    ApiClient,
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
    page_header,
    show_toast,
    style_table,
    wrap_cell_widget,
)


def _rounded_center_crop(pm: QPixmap, target_w: int, target_h: int, radius: int = 10) -> QPixmap:
    if pm.isNull():
        return pm
    scaled = pm.scaled(
        target_w,
        target_h,
        Qt.AspectRatioMode.KeepAspectRatioByExpanding,
        Qt.TransformationMode.SmoothTransformation,
    )
    x = max(0, (scaled.width() - target_w) // 2)
    y = max(0, (scaled.height() - target_h) // 2)
    cropped = scaled.copy(x, y, target_w, target_h)

    out = QPixmap(target_w, target_h)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    path = QPainterPath()
    path.addRoundedRect(0.0, 0.0, float(target_w), float(target_h), float(radius), float(radius))
    painter.setClipPath(path)
    painter.drawPixmap(0, 0, cropped)
    painter.end()
    return out


class _ClickablePhotoLabel(QLabel):
    clicked = pyqtSignal()

    def mouseReleaseEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.pos()):
            self.clicked.emit()
        super().mouseReleaseEvent(event)


class QuickRfidDialog(QDialog):
    """Quick bind / replace / remove RFID card dialog directly from Students table."""

    def __init__(self, api: ApiClient, student: dict, register_nfc_cb=None, parent=None):
        super().__init__(parent)
        self.api = api
        self.student = student
        self.student_no = str(student.get("studentNo") or "")
        self.register_nfc_cb = register_nfc_cb
        self.changed = False

        self.setWindowTitle(f"Quản lý thẻ RFID — {self.student_no}")
        self.setMinimumWidth(460)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 18, 20, 18)
        lay.setSpacing(12)

        info_card, ilay = make_card(12, soft=True)
        lbl_name = QLabel(f"<b>{student.get('fullName') or ''}</b>")
        lbl_meta = QLabel(f"MSSV: {self.student_no} • {student.get('department') or '—'}")
        lbl_meta.setObjectName("Muted")
        cur_rfid = str(student.get("rfid") or "")
        self.lbl_cur = QLabel(
            f"Thẻ hiện tại: <b>{cur_rfid}</b>" if cur_rfid else "Trạng thái: <i>Chưa gắn thẻ RFID</i>"
        )
        ilay.addWidget(lbl_name)
        ilay.addWidget(lbl_meta)
        ilay.addWidget(self.lbl_cur)
        lay.addWidget(info_card)

        form = QFormLayout()
        self.in_uid = QLineEdit(cur_rfid)
        self.in_uid.setPlaceholderText("Chạm thẻ lên đầu đọc ACR1252 hoặc nhập UID hex...")
        self.in_reason = QLineEdit()
        self.in_reason.setPlaceholderText("VD: Cấp mới / Đổi thẻ bị mất (tùy chọn)")
        form.addRow("Mã thẻ RFID:", self.in_uid)
        form.addRow("Lý do:", self.in_reason)
        lay.addLayout(form)

        hint = QLabel("Mẹo: Khi hộp thoại này đang mở, chạm thẻ lên đầu đọc ACR1252 sẽ tự điền UID.")
        hint.setObjectName("Muted")
        hint.setWordWrap(True)
        lay.addWidget(hint)

        btn_row = QHBoxLayout()
        self.btn_remove = make_btn("Gỡ thẻ", "DangerBtn", self._remove_rfid, icon_name="trash-2")
        self.btn_remove.setEnabled(bool(cur_rfid))
        btn_row.addWidget(self.btn_remove)
        btn_row.addStretch()
        btn_row.addWidget(make_btn("Đóng", "OutlineBtn", self.reject))
        self.btn_save = make_btn("Lưu / Thay thẻ", "PrimaryBtn", self._save_rfid, icon_name="credit-card")
        btn_row.addWidget(self.btn_save)
        lay.addLayout(btn_row)

        if self.register_nfc_cb:
            self.register_nfc_cb(self._on_nfc_uid)

    def _release_nfc(self) -> None:
        if self.register_nfc_cb:
            self.register_nfc_cb(None)

    def done(self, result: int) -> None:
        self._release_nfc()
        super().done(result)

    def closeEvent(self, event) -> None:
        self._release_nfc()
        super().closeEvent(event)

    def _on_nfc_uid(self, uid: str) -> None:
        self.in_uid.setText(uid)
        show_toast(self, f"Đã đọc UID thẻ: {uid}", "info")

    def _save_rfid(self) -> None:
        uid = self.in_uid.text().strip()
        if not uid:
            show_toast(self, "Vui lòng chạm thẻ hoặc nhập UID RFID", "warning")
            return
        enc = quote(self.student_no, safe="")
        payload: dict = {"rfid": uid}
        if self.in_reason.text().strip():
            payload["reason"] = self.in_reason.text().strip()
        self.btn_save.setEnabled(False)

        def _done(res):
            self.btn_save.setEnabled(True)
            if res.ok:
                self.changed = True
                show_toast(self.parentWidget() or self, res.message, "success")
                self.accept()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.patch(f"/students/{enc}/rfid", payload), _done, self)

    def _remove_rfid(self) -> None:
        if (
            QMessageBox.question(
                self,
                "Xác nhận gỡ thẻ RFID",
                f"Bạn chắc chắn muốn gỡ thẻ RFID khỏi sinh viên {self.student_no}?",
            )
            != QMessageBox.StandardButton.Yes
        ):
            return
        enc = quote(self.student_no, safe="")
        self.btn_remove.setEnabled(False)

        def _done(res):
            self.btn_remove.setEnabled(True)
            if res.ok:
                self.changed = True
                show_toast(self.parentWidget() or self, res.message, "success")
                self.accept()
            else:
                show_toast(self, res.message, "error")

        run_async(lambda: self.api.delete(f"/students/{enc}/rfid"), _done, self)


class StudentDetailDialog(QDialog):
    def __init__(
        self,
        api: ApiClient,
        student_no: str,
        departments: list[str] | None = None,
        register_nfc_cb=None,
        parent=None,
    ):
        super().__init__(parent)
        self.api = api
        self.student_no = student_no
        self.departments = departments or []
        self.register_nfc_cb = register_nfc_cb
        self._full_photo_pm: QPixmap | None = None
        self.changed = False

        self.setWindowTitle(f"Hồ sơ sinh viên — {student_no}")
        self.resize(860, 660)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 14, 18, 16)
        lay.setSpacing(10)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        # Header Card with center-cropped rounded 3x4 photo + zoom + reload
        head_card, head_lay = make_card(14)
        top_row = QHBoxLayout()
        top_row.setSpacing(14)

        photo_col = QVBoxLayout()
        photo_col.setSpacing(4)
        self.photo_lbl = _ClickablePhotoLabel("Ảnh 3×4")
        self.photo_lbl.setFixedSize(90, 120)
        self.photo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.photo_lbl.setCursor(Qt.CursorShape.PointingHandCursor)
        self.photo_lbl.setToolTip("Nhấp để phóng to ảnh thẻ 3×4")
        self.photo_lbl.setStyleSheet(
            "background: #F1F5F9; border: 1px solid #CBD5E1; border-radius: 10px; color: #64748B; font-size: 11px;"
        )
        self.photo_lbl.clicked.connect(self._open_photo_zoom)
        photo_col.addWidget(self.photo_lbl)

        btn_reload_photo = make_btn("Tải lại ảnh", "TableBtn", self._load_photo, icon_name="refresh-cw")
        btn_reload_photo.setFixedWidth(90)
        photo_col.addWidget(btn_reload_photo)
        top_row.addLayout(photo_col)

        info_col = QVBoxLayout()
        info_col.setSpacing(5)
        self.lbl_name = QLabel("Đang tải hồ sơ...")
        self.lbl_name.setObjectName("PageTitle")
        self.lbl_meta = QLabel("")
        self.lbl_meta.setObjectName("Muted")
        self.badge_row = QHBoxLayout()
        self.badge_row.setSpacing(6)
        self.badge_rfid = make_badge("Chưa gắn thẻ RFID", "#F1F5F9", "#475569")
        self.badge_vol = make_badge("0 ngày TN", "#ECFDF5", "#047857")
        self.badge_row.addWidget(self.badge_rfid)
        self.badge_row.addWidget(self.badge_vol)
        self.badge_row.addStretch()

        info_col.addWidget(self.lbl_name)
        info_col.addWidget(self.lbl_meta)
        info_col.addLayout(self.badge_row)
        info_col.addStretch()
        top_row.addLayout(info_col, 1)
        head_lay.addLayout(top_row)
        lay.addWidget(head_card)

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Profile & RFID
        tab_scroll = QScrollArea()
        tab_scroll.setWidgetResizable(True)
        tab_info = QWidget()
        ti_lay = QVBoxLayout(tab_info)
        ti_lay.setContentsMargins(4, 10, 4, 8)
        ti_lay.setSpacing(12)

        form_row = QHBoxLayout()
        form_row.setSpacing(18)
        f1 = QFormLayout()
        f1.setSpacing(8)
        f2 = QFormLayout()
        f2.setSpacing(8)

        self.in_fullName = QLineEdit()
        self.cb_dept = QComboBox()
        self.cb_dept.setEditable(True)
        self.cb_dept.addItem("")
        for d in self.departments:
            self.cb_dept.addItem(d)

        self.in_cohort = QLineEdit()
        self.in_dob = NullableDateEdit("Có ngày sinh")
        self.cb_gender = QComboBox()
        self.cb_gender.addItems(["", "Nam", "Nữ", "Khác"])
        self.cb_ethnicity = QComboBox()
        self.cb_ethnicity.setEditable(True)
        self.cb_ethnicity.addItem("")
        self.cb_ethnicity.addItems(VN_ETHNICITIES)

        self.in_cccd = QLineEdit()
        self.in_phone = QLineEdit()
        self.in_qrBarcode = QLineEdit()
        self.in_qrBarcode.setReadOnly(True)
        self.in_cardNumber = QLineEdit()
        self.in_cardNumber.setReadOnly(True)
        self.in_cardIssued = QLineEdit()
        self.in_cardIssued.setReadOnly(True)
        self.in_rfidUpdated = QLineEdit()
        self.in_rfidUpdated.setReadOnly(True)

        f1.addRow("Họ và tên *:", self.in_fullName)
        f1.addRow("Đơn vị:", self.cb_dept)
        f1.addRow("Khóa:", self.in_cohort)
        f1.addRow("Ngày sinh:", self.in_dob)
        f1.addRow("Giới tính:", self.cb_gender)
        f1.addRow("Dân tộc:", self.cb_ethnicity)

        f2.addRow("CCCD:", self.in_cccd)
        f2.addRow("Số điện thoại:", self.in_phone)
        f2.addRow("Mã QR thẻ:", self.in_qrBarcode)
        f2.addRow("Số thẻ:", self.in_cardNumber)
        f2.addRow("Ngày cấp thẻ:", self.in_cardIssued)
        f2.addRow("Cập nhật RFID lúc:", self.in_rfidUpdated)

        form_row.addLayout(f1, 1)
        form_row.addLayout(f2, 1)
        ti_lay.addLayout(form_row)

        # RFID Control Strip
        rfid_card, rfid_lay = make_card(12, soft=True)
        rf_row = QHBoxLayout()
        rf_row.setSpacing(8)
        self.in_rfid = QLineEdit()
        self.in_rfid.setPlaceholderText("Chạm thẻ lên đầu đọc ACR1252 hoặc nhập UID hex...")
        rf_row.addWidget(QLabel("<b>Mã thẻ RFID:</b>"))
        rf_row.addWidget(self.in_rfid, 1)
        self.btn_save_rfid = make_btn("Lưu / Thay thẻ", "PrimaryBtn", self._save_rfid, icon_name="credit-card")
        self.btn_rem_rfid = make_btn("Gỡ thẻ", "DangerBtn", self._remove_rfid, icon_name="trash-2")
        rf_row.addWidget(self.btn_save_rfid)
        rf_row.addWidget(self.btn_rem_rfid)
        rfid_lay.addLayout(rf_row)
        ti_lay.addWidget(rfid_card)

        btn_bar = QHBoxLayout()
        btn_bar.addStretch()
        self.btn_save_info = make_btn("Lưu thông tin sinh viên", "PrimaryBtn", self._save_info, icon_name="check-circle")
        btn_bar.addWidget(self.btn_save_info)
        btn_bar.addWidget(make_btn("Đóng", "OutlineBtn", self.accept))
        ti_lay.addLayout(btn_bar)
        ti_lay.addStretch()

        can_edit = bool(self.api.session and self.api.session.is_real_admin and self.api.session.can_manage_attendance)
        for w in (
            self.in_fullName,
            self.cb_dept,
            self.in_cohort,
            self.in_dob,
            self.cb_gender,
            self.cb_ethnicity,
            self.in_cccd,
            self.in_phone,
            self.in_rfid,
            self.btn_save_info,
            self.btn_save_rfid,
            self.btn_rem_rfid,
        ):
            w.setEnabled(can_edit)

        tab_scroll.setWidget(tab_info)
        self.tabs.addTab(tab_scroll, "Thông tin & Thẻ")

        # Tab 1: Volunteer history (read-only)
        self.tbl_vol = QTableWidget(0, 5)
        self.tbl_vol.setHorizontalHeaderLabels(["Hoạt động tình nguyện", "Ngày tổ chức", "Số ngày TN", "Nguồn", "Trạng thái"])
        style_table(self.tbl_vol, 40)
        self.tbl_vol.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_vol, "Ngày tình nguyện (0)")

        # Tab 2: Attendance history (read-only)
        self.tbl_att = QTableWidget(0, 4)
        self.tbl_att.setHorizontalHeaderLabels(["Buổi điểm danh", "Lượt", "Thời gian", "Hình thức"])
        style_table(self.tbl_att, 40)
        self.tbl_att.horizontalHeader().setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_att, "Lịch sử điểm danh (0)")

        # Tab 3: Card history (read-only)
        self.tbl_rf = QTableWidget(0, 6)
        self.tbl_rf.setHorizontalHeaderLabels(["Thời gian", "Loại", "Thẻ cũ", "Thẻ mới", "Nguồn / Người thực hiện", "Trạng thái"])
        style_table(self.tbl_rf, 40)
        self.tbl_rf.horizontalHeader().setSectionResizeMode(4, QHeaderView.ResizeMode.Stretch)
        self.tabs.addTab(self.tbl_rf, "Lịch sử thẻ (0)")

        if self.register_nfc_cb and can_edit:
            self.register_nfc_cb(self._on_nfc_uid)

        self._load_all()
        self._load_photo()

    def _release_nfc(self) -> None:
        if self.register_nfc_cb:
            self.register_nfc_cb(None)

    def done(self, result: int) -> None:
        self._release_nfc()
        super().done(result)

    def closeEvent(self, event) -> None:
        self._release_nfc()
        super().closeEvent(event)

    def _on_nfc_uid(self, uid: str) -> None:
        self.in_rfid.setText(uid)
        show_toast(self, f"Đã đọc thẻ RFID: {uid}", "info")

    def _load_photo(self) -> None:
        enc = quote(self.student_no, safe="")
        self.photo_lbl.setText("Đang tải...")

        def _done(photo_bytes):
            if photo_bytes:
                pm = QPixmap()
                if pm.loadFromData(photo_bytes):
                    self._full_photo_pm = pm
                    self.photo_lbl.setPixmap(_rounded_center_crop(pm, 90, 120, 10))
                    self.photo_lbl.setStyleSheet("background: transparent; border: 1px solid #CBD5E1; border-radius: 10px;")
                    return
            self._full_photo_pm = None
            self.photo_lbl.setPixmap(QPixmap())
            self.photo_lbl.setText("Chưa có ảnh")
            self.photo_lbl.setStyleSheet(
                "background: #F1F5F9; border: 1px solid #CBD5E1; border-radius: 10px; color: #64748B; font-size: 11px;"
            )

        run_async(lambda: self.api.get_bytes(f"/students/photo/{enc}"), _done, self)

    def _open_photo_zoom(self) -> None:
        if not self._full_photo_pm or self._full_photo_pm.isNull():
            show_toast(self, "Sinh viên chưa có ảnh thẻ 3×4 trên hệ thống", "info")
            return
        dlg, lay = make_dialog(self, f"Ảnh thẻ 3×4 — {self.student_no}", 380, 480)
        lbl = QLabel()
        lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl.setPixmap(
            self._full_photo_pm.scaled(
                330, 410, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation
            )
        )
        lay.addWidget(lbl, 1)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Đóng", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        dlg.exec()

    def _load_all(self) -> None:
        self.loading_bar.start()
        enc = quote(self.student_no, safe="")

        def _fetch():
            return (
                self.api.get(f"/students/{enc}"),
                self.api.get(f"/students/{enc}/volunteer"),
                self.api.get(f"/students/{enc}/attendance"),
                self.api.get(f"/students/{enc}/rfid-history"),
            )

        def _done(bundle):
            self.loading_bar.stop()
            r, vol, att, rf = bundle
            if not r.ok:
                show_toast(self, r.message, "error")
                return

            st = r.data.get("data") or {}
            self.lbl_name.setText(str(st.get("fullName") or ""))
            self.lbl_meta.setText(
                f"MSSV: {st.get('studentNo', '')} • {st.get('department') or 'Chưa phân đơn vị'} • Khóa {st.get('cohort') or '—'}"
            )
            rfid_val = str(st.get("rfid") or "")
            if rfid_val:
                self.badge_rfid.setText(f"RFID: {rfid_val}")
                self.badge_rfid.setStyleSheet(
                    "background-color: #E0F2FE; color: #1E3A5F; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
                )
            else:
                self.badge_rfid.setText("Chưa gắn thẻ RFID")
                self.badge_rfid.setStyleSheet(
                    "background-color: #F1F5F9; color: #475569; border-radius: 10px; padding: 2px 9px; font-size: 11px; font-weight: 600;"
                )
            self.badge_vol.setText(f"Tổng ngày TN: {st.get('totalVolunteerDays', 0)}")
            self.btn_rem_rfid.setEnabled(
                bool(rfid_val) and bool(self.api.session and self.api.session.is_real_admin and self.api.session.can_manage_attendance)
            )

            self.in_fullName.setText(str(st.get("fullName") or ""))
            dept = str(st.get("department") or "")
            if dept and self.cb_dept.findText(dept) < 0:
                self.cb_dept.addItem(dept)
            self.cb_dept.setCurrentText(dept)
            self.in_cohort.setText(str(st.get("cohort") or ""))
            self.in_dob.set_vn_dob(st.get("dob"))
            self.cb_gender.setCurrentText(str(st.get("gender") or ""))
            eth = str(st.get("ethnicity") or "")
            if eth and self.cb_ethnicity.findText(eth) < 0:
                self.cb_ethnicity.addItem(eth)
            self.cb_ethnicity.setCurrentText(eth)

            self.in_cccd.setText(str(st.get("cccd") or ""))
            self.in_phone.setText(str(st.get("phone") or ""))
            self.in_qrBarcode.setText(str(st.get("qrBarcode") or "—"))
            self.in_cardNumber.setText(str(st.get("cardNumber") or "—"))
            self.in_cardIssued.setText(str(st.get("cardIssuedDate") or "—"))
            self.in_rfidUpdated.setText(fmt_datetime(st.get("rfidUpdatedAt")))
            self.in_rfid.setText(rfid_val)

            # Tab 1: Volunteer
            vols = vol.data.get("data") or [] if vol.ok else []
            self.tabs.setTabText(1, f"Ngày tình nguyện ({len(vols)})")
            self.tbl_vol.setRowCount(len(vols))
            for i, v in enumerate(vols):
                self.tbl_vol.setItem(i, 0, QTableWidgetItem(str(v.get("activityName") or "")))
                self.tbl_vol.setItem(i, 1, QTableWidgetItem(fmt_date(v.get("activityDate"))))
                self.tbl_vol.setCellWidget(
                    i, 2, wrap_cell_widget(make_badge(f"+{v.get('volunteerDays', 0)} ngày", "#ECFDF5", "#047857"))
                )
                self.tbl_vol.setItem(i, 3, QTableWidgetItem(vn_label(v.get("source"))))
                vst = str(v.get("status") or "APPROVED")
                self.tbl_vol.setCellWidget(
                    i,
                    4,
                    wrap_cell_widget(
                        make_badge(
                            vn_label(vst),
                            "#ECFDF5" if vst == "APPROVED" else "#FFF1F2",
                            "#047857" if vst == "APPROVED" else "#BE123C",
                        )
                    ),
                )

            # Tab 2: Attendance
            atts = att.data.get("data") or [] if att.ok else []
            self.tabs.setTabText(2, f"Lịch sử điểm danh ({len(atts)})")
            self.tbl_att.setRowCount(len(atts))
            for i, a in enumerate(atts):
                sess = a.get("session") or {}
                rd = a.get("round") or {}
                self.tbl_att.setItem(i, 0, QTableWidgetItem(str(sess.get("name") or "")))
                self.tbl_att.setItem(i, 1, QTableWidgetItem(str(rd.get("roundName") or "—")))
                self.tbl_att.setItem(i, 2, QTableWidgetItem(fmt_datetime(a.get("attendanceTime"))))
                sc = str(a.get("scanType") or "")
                bg, fg = ("#ECFDF5", "#047857") if sc == "NFC" else ("#E0F2FE", "#0369A1") if sc == "QR" else ("#F1F5F9", "#475569")
                self.tbl_att.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(sc), bg, fg)))

            # Tab 3: Card History
            rfs = rf.data.get("data") or [] if rf.ok else []
            self.tabs.setTabText(3, f"Lịch sử thẻ ({len(rfs)})")
            self.tbl_rf.setRowCount(len(rfs))
            for i, x in enumerate(rfs):
                adm = x.get("admin") or {}
                dev = x.get("device") or {}
                actor = adm.get("fullName") or dev.get("name") or vn_label(x.get("source"))
                self.tbl_rf.setItem(i, 0, QTableWidgetItem(fmt_datetime(x.get("createdAt"))))
                self.tbl_rf.setCellWidget(i, 1, wrap_cell_widget(make_badge(vn_label(x.get("updateType")), "#E0F2FE", "#1E3A5F")))
                self.tbl_rf.setItem(i, 2, QTableWidgetItem(str(x.get("oldRfid") or "—")))
                self.tbl_rf.setItem(i, 3, QTableWidgetItem(str(x.get("newRfid") or "—")))
                self.tbl_rf.setItem(i, 4, QTableWidgetItem(str(actor or "—")))
                rst = str(x.get("status") or "SUCCESS")
                self.tbl_rf.setCellWidget(
                    i,
                    5,
                    wrap_cell_widget(
                        make_badge(
                            vn_label(rst),
                            "#ECFDF5" if rst == "SUCCESS" else "#FFF1F2",
                            "#047857" if rst == "SUCCESS" else "#BE123C",
                        )
                    ),
                )

        run_async(_fetch, _done, self)

    def _save_info(self) -> None:
        name = self.in_fullName.text().strip()
        if not name:
            show_toast(self, "Họ và tên không được để trống", "warning")
            return
        enc = quote(self.student_no, safe="")
        payload = {
            "fullName": name,
            "department": self.cb_dept.currentText().strip() or None,
            "cohort": self.in_cohort.text().strip() or None,
            "dob": self.in_dob.vn_dob_text(),
            "gender": self.cb_gender.currentText().strip() or None,
            "ethnicity": self.cb_ethnicity.currentText().strip() or None,
            "cccd": self.in_cccd.text().strip() or None,
            "phone": self.in_phone.text().strip() or None,
        }
        self.btn_save_info.setEnabled(False)

        def _done(r):
            self.btn_save_info.setEnabled(True)
            if r.ok:
                self.changed = True
                show_toast(self, "Đã cập nhật hồ sơ sinh viên", "success")
                self._load_all()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/students/{enc}", payload), _done, self)

    def _save_rfid(self) -> None:
        uid = self.in_rfid.text().strip()
        if not uid:
            show_toast(self, "Vui lòng chạm thẻ hoặc nhập UID RFID", "warning")
            return
        enc = quote(self.student_no, safe="")
        self.btn_save_rfid.setEnabled(False)

        def _done(r):
            self.btn_save_rfid.setEnabled(True)
            if r.ok:
                self.changed = True
                show_toast(self, r.message, "success")
                self._load_all()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.patch(f"/students/{enc}/rfid", {"rfid": uid}), _done, self)

    def _remove_rfid(self) -> None:
        if (
            QMessageBox.question(
                self,
                "Xác nhận gỡ thẻ RFID",
                f"Xác nhận gỡ liên kết thẻ RFID khỏi sinh viên {self.student_no}?",
            )
            != QMessageBox.StandardButton.Yes
        ):
            return
        enc = quote(self.student_no, safe="")
        self.btn_rem_rfid.setEnabled(False)

        def _done(r):
            self.btn_rem_rfid.setEnabled(True)
            if r.ok:
                self.changed = True
                show_toast(self, r.message, "success")
                self._load_all()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/students/{enc}/rfid"), _done, self)


class StudentsPage(QWidget):
    def __init__(self, api: ApiClient, register_nfc_cb=None):
        super().__init__()
        self.api = api
        self.register_nfc_cb = register_nfc_cb
        self.page = 1
        self.total_pages = 1
        self.rows: list[dict] = []
        self._departments: list[str] = []
        self._filters_loaded = False

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        right_btns = []
        if self.api.session and self.api.session.is_real_admin and self.api.session.can_manage_attendance:
            right_btns.append(make_btn("Thêm sinh viên", "PrimaryBtn", self._create_dialog, icon_name="plus"))
        if self.api.session and self.api.session.is_real_admin:
            right_btns.append(make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download"))
        lay.addWidget(
            page_header(
                "Danh sách sinh viên",
                "Tra cứu, chỉnh sửa hồ sơ 3×4 và quản lý thẻ NFC/RFID sinh viên",
                right_btns,
            )
        )

        # Multi-filter Bar (Department, Cohort, RFID status, Gender, Ethnicity + Clear)
        fcard, flay = make_card(12)
        frow1 = QHBoxLayout()
        frow1.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm theo MSSV, Họ tên, CCCD, SĐT, RFID...")
        self.in_search.returnPressed.connect(self._on_search)
        frow1.addWidget(self.in_search, 1)
        frow1.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self._on_search, icon_name="search"))
        frow1.addWidget(make_btn("Xóa lọc", "OutlineBtn", self._clear_filters, icon_name="x"))
        flay.addLayout(frow1)

        frow2 = QHBoxLayout()
        frow2.setSpacing(8)
        self.cb_dept = QComboBox()
        self.cb_dept.addItem("Tất cả đơn vị", "")
        self.cb_dept.currentIndexChanged.connect(self._on_search)

        self.cb_cohort = QComboBox()
        self.cb_cohort.addItem("Tất cả khóa", "")
        self.cb_cohort.currentIndexChanged.connect(self._on_search)

        self.cb_rfid = QComboBox()
        self.cb_rfid.addItem("Tất cả thẻ RFID", "")
        self.cb_rfid.addItem("Đã có RFID", "true")
        self.cb_rfid.addItem("Chưa có RFID", "false")
        self.cb_rfid.currentIndexChanged.connect(self._on_search)

        self.cb_gender = QComboBox()
        self.cb_gender.addItem("Tất cả giới tính", "")
        self.cb_gender.currentIndexChanged.connect(self._on_search)

        self.cb_ethnicity = QComboBox()
        self.cb_ethnicity.addItem("Tất cả dân tộc", "")
        self.cb_ethnicity.currentIndexChanged.connect(self._on_search)

        frow2.addWidget(self.cb_dept, 2)
        frow2.addWidget(self.cb_cohort, 1)
        frow2.addWidget(self.cb_rfid, 1)
        frow2.addWidget(self.cb_gender, 1)
        frow2.addWidget(self.cb_ethnicity, 1)
        flay.addLayout(frow2)
        lay.addWidget(fcard)

        # Table Card
        tcard, tlay = make_card(12)
        self.lbl_count = QLabel("Đang tải...")
        self.lbl_count.setObjectName("Muted")
        tlay.addWidget(self.lbl_count)

        self.tbl = QTableWidget(0, 8)
        self.tbl.setHorizontalHeaderLabels(
            ["MSSV", "Họ và tên", "Đơn vị", "Khóa", "Ngày sinh", "Ngày TN", "Thẻ RFID", "Thao tác"]
        )
        style_table(self.tbl, 44)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(7, QHeaderView.ResizeMode.Fixed)
        hdr.resizeSection(7, 168)
        self.tbl.cellDoubleClicked.connect(lambda r, _c: self._open_row(r))
        tlay.addWidget(self.tbl, 1)

        self.empty_widget = EmptyStateWidget(
            "Không tìm thấy sinh viên phù hợp",
            "Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc đang chọn.",
            icon_name="users",
            action_label="Xóa bộ lọc",
            on_action=self._clear_filters,
        )
        self.empty_widget.hide()
        tlay.addWidget(self.empty_widget)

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

    def search_direct(self, text: str) -> None:
        self.in_search.setText(text)
        self._on_search()

    def _clear_filters(self) -> None:
        self.in_search.clear()
        for cb in (self.cb_dept, self.cb_cohort, self.cb_rfid, self.cb_gender, self.cb_ethnicity):
            cb.blockSignals(True)
            cb.setCurrentIndex(0)
            cb.blockSignals(False)
        self.page = 1
        self.refresh()

    def _load_filters(self) -> None:
        def _done(res):
            if not res.ok:
                return
            self._filters_loaded = True
            d = res.data.get("data") if isinstance(res.data.get("data"), dict) else res.data

            def _fill(cb: QComboBox, first_label: str, items: list):
                cur = cb.currentData()
                cb.blockSignals(True)
                cb.clear()
                cb.addItem(first_label, "")
                for item in items:
                    if item:
                        cb.addItem(str(item), str(item))
                idx = cb.findData(cur)
                if idx >= 0:
                    cb.setCurrentIndex(idx)
                cb.blockSignals(False)

            self._departments = [str(x) for x in (d.get("departments") or []) if x]
            _fill(self.cb_dept, "Tất cả đơn vị", self._departments)
            _fill(self.cb_cohort, "Tất cả khóa", d.get("cohorts") or [])
            _fill(self.cb_gender, "Tất cả giới tính", d.get("genders") or ["Nam", "Nữ"])
            _fill(self.cb_ethnicity, "Tất cả dân tộc", d.get("ethnicities") or [])

        run_async(lambda: self.api.get("/students/filters"), _done, self)

    def _on_search(self) -> None:
        self.page = 1
        self.refresh()

    def _go_page(self, p: int) -> None:
        if 1 <= p <= self.total_pages:
            self.page = p
            self.refresh()

    def refresh(self) -> None:
        if not self._filters_loaded:
            self._load_filters()

        params: dict = {"page": self.page, "limit": 25}
        if self.in_search.text().strip():
            params["search"] = self.in_search.text().strip()
        if self.cb_dept.currentData():
            params["department"] = self.cb_dept.currentData()
        if self.cb_cohort.currentData():
            params["cohort"] = self.cb_cohort.currentData()
        if self.cb_rfid.currentData():
            params["hasRfid"] = self.cb_rfid.currentData()
        if self.cb_gender.currentData():
            params["gender"] = self.cb_gender.currentData()
        if self.cb_ethnicity.currentData():
            params["ethnicity"] = self.cb_ethnicity.currentData()

        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                self.lbl_count.setText(res.message)
                show_toast(self, res.message, "error")
                return
            self.rows = res.data.get("data") or []
            pg = res.data.get("pagination") or {}
            total = int(pg.get("total", len(self.rows)))
            self.total_pages = max(1, int(pg.get("totalPages", 1)))
            self.lbl_count.setText(
                f"Tổng cộng: {total:,} sinh viên • Nhấp đúp dòng hoặc bấm Chi tiết để xem ảnh 3×4 & sửa hồ sơ"
            )
            self.lbl_page.setText(f"Trang {self.page} / {self.total_pages}")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.total_pages)

            has_rows = len(self.rows) > 0
            self.tbl.setVisible(has_rows)
            self.empty_widget.setVisible(not has_rows)

            can_rfid = bool(self.api.session and self.api.session.is_real_admin and self.api.session.can_manage_attendance)
            self.tbl.setRowCount(len(self.rows))
            for i, st in enumerate(self.rows):
                sno = str(st.get("studentNo") or "")
                self.tbl.setItem(i, 0, QTableWidgetItem(sno))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(st.get("fullName") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(st.get("department") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(str(st.get("cohort") or "—")))
                self.tbl.setItem(i, 4, QTableWidgetItem(str(st.get("dob") or "—")))
                vdays = st.get("totalVolunteerDays", 0)
                self.tbl.setCellWidget(
                    i,
                    5,
                    wrap_cell_widget(make_badge(f"{vdays:g} ngày" if isinstance(vdays, (int, float)) else str(vdays), "#ECFDF5", "#047857")),
                )
                rfid = str(st.get("rfid") or "")
                rfid_badge = (
                    make_badge(rfid, "#E0F2FE", "#1E3A5F")
                    if rfid
                    else make_badge("Chưa gắn", "#F1F5F9", "#64748B")
                )
                self.tbl.setCellWidget(i, 6, wrap_cell_widget(rfid_badge))

                btns = [make_btn("Chi tiết", "TableBtn", lambda _=False, s=sno: self._open_detail(s))]
                if can_rfid:
                    btns.append(make_btn("Thẻ", "TableSuccessBtn", lambda _=False, row=st: self._open_quick_rfid(row)))
                self.tbl.setCellWidget(i, 7, wrap_cell_widget(*btns, spacing=5))

        run_async(lambda: self.api.get("/students", params), _done, self)

    def _open_row(self, row: int) -> None:
        if 0 <= row < len(self.rows):
            self._open_detail(str(self.rows[row].get("studentNo") or ""))

    def _open_detail(self, student_no: str) -> None:
        dlg = StudentDetailDialog(self.api, student_no, self._departments, self.register_nfc_cb, self)
        try:
            dlg.exec()
        finally:
            if self.register_nfc_cb:
                self.register_nfc_cb(None)
        if dlg.changed:
            self.refresh()

    def _open_quick_rfid(self, student: dict) -> None:
        dlg = QuickRfidDialog(self.api, student, self.register_nfc_cb, self)
        try:
            dlg.exec()
        finally:
            if self.register_nfc_cb:
                self.register_nfc_cb(None)
        if dlg.changed:
            self.refresh()

    def _create_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Thêm sinh viên mới", 520)
        form = QFormLayout()
        form.setSpacing(9)

        in_no = QLineEdit()
        in_no.setPlaceholderText("VD: 50.01.104.001")
        in_name = QLineEdit()
        in_name.setPlaceholderText("Họ và tên đầy đủ")
        cb_dept = QComboBox()
        cb_dept.setEditable(True)
        cb_dept.addItem("")
        cb_dept.addItems(self._departments)
        in_coh = QLineEdit()
        in_coh.setPlaceholderText("VD: 50")
        cb_gender = QComboBox()
        cb_gender.addItems(["", "Nam", "Nữ", "Khác"])
        cb_eth = QComboBox()
        cb_eth.setEditable(True)
        cb_eth.addItem("")
        cb_eth.addItems(VN_ETHNICITIES)
        in_dob = NullableDateEdit("Có ngày sinh")
        in_cccd = QLineEdit()
        in_phone = QLineEdit()
        in_rfid = QLineEdit()
        in_rfid.setPlaceholderText("Tùy chọn — chạm thẻ ACR1252 để điền tự động")

        form.addRow("MSSV *:", in_no)
        form.addRow("Họ và tên *:", in_name)
        form.addRow("Đơn vị:", cb_dept)
        form.addRow("Khóa:", in_coh)
        form.addRow("Giới tính:", cb_gender)
        form.addRow("Dân tộc:", cb_eth)
        form.addRow("Ngày sinh:", in_dob)
        form.addRow("CCCD:", in_cccd)
        form.addRow("Số điện thoại:", in_phone)
        form.addRow("Mã thẻ RFID:", in_rfid)
        lay.addLayout(form)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Tạo mới", "PrimaryBtn", icon_name="plus")

        def _validate_and_accept():
            if not in_no.text().strip() or not in_name.text().strip():
                show_toast(dlg, "Vui lòng nhập đầy đủ MSSV và Họ tên", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_validate_and_accept)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if self.register_nfc_cb:
            self.register_nfc_cb(lambda uid: in_rfid.setText(uid))
        try:
            accepted = dlg.exec() == QDialog.DialogCode.Accepted
        finally:
            if self.register_nfc_cb:
                self.register_nfc_cb(None)

        if accepted:
            body = {
                "studentNo": in_no.text().strip(),
                "fullName": in_name.text().strip(),
                "department": cb_dept.currentText().strip() or None,
                "cohort": in_coh.text().strip() or None,
                "gender": cb_gender.currentText().strip() or None,
                "ethnicity": cb_eth.currentText().strip() or None,
                "dob": in_dob.vn_dob_text(),
                "cccd": in_cccd.text().strip() or None,
                "phone": in_phone.text().strip() or None,
                "rfid": in_rfid.text().strip() or None,
            }

            def _after(r):
                if r.ok:
                    show_toast(self, r.message, "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/students", body), _after, self)

    def _export_excel(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Lưu danh sách sinh viên", "danh-sach-sinh-vien-hcmue.xlsx", "Excel (*.xlsx)"
        )
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể xuất tệp Excel sinh viên", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã xuất Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes("/students/export"), _done, self)


class RfidHistoryPage(QWidget):
    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.page = 1
        self.total_pages = 1

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Lịch sử cập nhật thẻ",
                "Theo dõi toàn bộ lượt gán mới, thay thế, gỡ thẻ và xung đột NFC/RFID",
                [
                    make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download"),
                    make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw"),
                ],
            )
        )

        # Filter card
        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        frow.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm theo MSSV, Họ tên, mã thẻ cũ/mới...")
        self.in_search.returnPressed.connect(self._on_search)

        self.cb_type = QComboBox()
        self.cb_type.addItem("Tất cả loại cập nhật", "")
        for code in (
            "AUTO_REGISTER",
            "AUTO_REPLACE",
            "ADMIN_UPDATE",
            "ADMIN_REPLACE",
            "ADMIN_REMOVE",
            "ADMIN_RESTORE",
            "EXCEL_IMPORT",
            "GOOGLE_SHEETS_IMPORT",
        ):
            self.cb_type.addItem(vn_label(code), code)
        self.cb_type.currentIndexChanged.connect(self._on_search)

        self.cb_status = QComboBox()
        self.cb_status.addItem("Tất cả trạng thái", "")
        self.cb_status.addItem("Thành công", "SUCCESS")
        self.cb_status.addItem("Xung đột", "CONFLICT")
        self.cb_status.currentIndexChanged.connect(self._on_search)

        frow.addWidget(self.in_search, 1)
        frow.addWidget(self.cb_type)
        frow.addWidget(self.cb_status)
        frow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self._on_search, icon_name="search"))
        frow.addWidget(make_btn("Xóa lọc", "OutlineBtn", self._clear_filters, icon_name="x"))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        card, clay = make_card(12)
        self.lbl_count = QLabel("Đang tải...")
        self.lbl_count.setObjectName("Muted")
        clay.addWidget(self.lbl_count)

        self.tbl = QTableWidget(0, 8)
        self.tbl.setHorizontalHeaderLabels(
            ["Thời gian", "MSSV", "Họ và tên", "Loại cập nhật", "Thẻ cũ", "Thẻ mới", "Nguồn / Người thực hiện", "Trạng thái"]
        )
        style_table(self.tbl, 42)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(7, QHeaderView.ResizeMode.ResizeToContents)
        clay.addWidget(self.tbl, 1)

        self.empty_widget = EmptyStateWidget(
            "Chưa có lịch sử cập nhật thẻ phù hợp",
            "Thử thay đổi bộ lọc hoặc kiểm tra lại sau khi có lượt gán thẻ mới.",
            icon_name="history",
        )
        self.empty_widget.hide()
        clay.addWidget(self.empty_widget)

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
        clay.addLayout(prow)
        lay.addWidget(card, 1)

    def _on_search(self) -> None:
        self.page = 1
        self.refresh()

    def _clear_filters(self) -> None:
        self.in_search.clear()
        self.cb_type.blockSignals(True)
        self.cb_type.setCurrentIndex(0)
        self.cb_type.blockSignals(False)
        self.cb_status.blockSignals(True)
        self.cb_status.setCurrentIndex(0)
        self.cb_status.blockSignals(False)
        self.page = 1
        self.refresh()

    def _go_page(self, p: int) -> None:
        if 1 <= p <= self.total_pages:
            self.page = p
            self.refresh()

    def refresh(self) -> None:
        params: dict = {"page": self.page, "limit": 50}
        if self.in_search.text().strip():
            params["search"] = self.in_search.text().strip()
        if self.cb_type.currentData():
            params["updateType"] = self.cb_type.currentData()
        if self.cb_status.currentData():
            params["status"] = self.cb_status.currentData()

        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            rows = res.data.get("data") or []
            pg = res.data.get("pagination") or {}
            total = int(pg.get("total", len(rows)))
            self.total_pages = max(1, int(pg.get("totalPages", 1)))
            self.lbl_count.setText(f"Tổng cộng: {total:,} lượt cập nhật thẻ RFID")
            self.lbl_page.setText(f"Trang {self.page} / {self.total_pages}")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.total_pages)

            has_rows = len(rows) > 0
            self.tbl.setVisible(has_rows)
            self.empty_widget.setVisible(not has_rows)

            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                adm = r.get("admin") or {}
                dev = r.get("device") or {}
                sno = str(r.get("studentNo") or stu.get("studentNo") or "—")
                ut = str(r.get("updateType") or "")
                st = str(r.get("status") or "SUCCESS")

                self.tbl.setItem(i, 0, QTableWidgetItem(fmt_datetime(r.get("createdAt"))))
                self.tbl.setItem(i, 1, QTableWidgetItem(sno))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(stu.get("fullName") or "—")))

                ut_bg, ut_fg = (
                    ("#ECFDF5", "#047857")
                    if "REGISTER" in ut or "UPDATE" in ut
                    else ("#FEF3C7", "#B45309")
                    if "REPLACE" in ut
                    else ("#FFF1F2", "#BE123C")
                    if "REMOVE" in ut
                    else ("#E0F2FE", "#0369A1")
                )
                self.tbl.setCellWidget(i, 3, wrap_cell_widget(make_badge(vn_label(ut), ut_bg, ut_fg)))
                self.tbl.setItem(i, 4, QTableWidgetItem(str(r.get("oldRfid") or "—")))
                self.tbl.setItem(i, 5, QTableWidgetItem(str(r.get("newRfid") or "—")))

                actor_parts = [p for p in (adm.get("fullName"), dev.get("name"), vn_label(r.get("source")) if r.get("source") else "") if p and p != "—"]
                self.tbl.setItem(i, 6, QTableWidgetItem(" • ".join(dict.fromkeys(actor_parts)) or "—"))

                st_bg, st_fg = ("#ECFDF5", "#047857") if st == "SUCCESS" else ("#FFF1F2", "#BE123C")
                self.tbl.setCellWidget(i, 7, wrap_cell_widget(make_badge(vn_label(st), st_bg, st_fg)))

        run_async(lambda: self.api.get("/rfid/history", params), _done, self)

    def _export_excel(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Xuất lịch sử cập nhật thẻ", "lich-su-cap-nhat-rfid.xlsx", "Excel (*.xlsx)"
        )
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể xuất tệp Excel lịch sử thẻ", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã xuất Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes("/rfid/history/export"), _done, self)
