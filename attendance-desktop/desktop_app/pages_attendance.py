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
    QPushButton,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_datetime, fmt_time, run_async, vn_label
from .hardware import KawSerialWorker, list_com_ports, play_beep
from .theme import make_badge, make_btn, make_card, make_kpi_card, page_header


class AttendancePage(QWidget):
    """Exact 2-column native mirror of Web AttendanceDetailPage + ACR1252 NFC & KAW COM QR."""

    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self.sessions: list[dict] = []
        self.current_session: dict | None = None
        self.selected_round_id: str | None = None
        self.summary_rows: list[dict] = []
        self.raw_records: list[dict] = []
        self.filter_mode = "ALL"
        self.page = 1
        self.kaw_worker: KawSerialWorker | None = None

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 14)
        lay.setSpacing(12)

        # Header + Session Picker
        self.cb_session = QComboBox()
        self.cb_session.setMinimumWidth(340)
        self.cb_session.currentIndexChanged.connect(self._on_session_changed)

        self.btn_toggle_status = make_btn("Đóng buổi", "OutlineBtn", self._toggle_session_status)
        self.btn_del_session = make_btn("Xóa buổi", "DangerBtn", self._delete_session)
        header = page_header(
            "Buổi điểm danh",
            "Điểm danh Đầu ca / Cuối ca & 1 lượt — Hỗ trợ ACR1252 NFC, máy quét QR KAW (USB & COM) và MSSV",
            [
                self.cb_session,
                make_btn("+ Tạo buổi", "PrimaryBtn", self._create_session_dialog),
                self.btn_toggle_status,
                self.btn_del_session,
            ],
        )
        lay.addWidget(header)

        # 4 KPI Cards (exact match to web!)
        kpi_grid = QGridLayout()
        kpi_grid.setSpacing(10)
        self.kpi_in = make_kpi_card("Đầu ca (Vào)", "0", "", "#0F172A")
        self.kpi_out = make_kpi_card("Cuối ca (Ra)", "0", "", "#0F172A")
        self.kpi_done = make_kpi_card("Đủ Đầu & Cuối ca", "0", "", "#047857")
        self.kpi_miss = make_kpi_card("Chưa điểm danh ra", "0", "", "#D97706")
        kpi_grid.addWidget(self.kpi_in, 0, 0)
        kpi_grid.addWidget(self.kpi_out, 0, 1)
        kpi_grid.addWidget(self.kpi_done, 0, 2)
        kpi_grid.addWidget(self.kpi_miss, 0, 3)
        kpi_wrap = QWidget()
        kpi_wrap.setLayout(kpi_grid)
        lay.addWidget(kpi_wrap)

        # Main 2-column body (Left 360px Scan Controls | Right Stretch Summary Table)
        body = QHBoxLayout()
        body.setSpacing(14)

        left_col = QVBoxLayout()
        left_col.setSpacing(10)

        # Round Selector Card
        rcard, rlay = make_card(12)
        rt = QLabel("Chọn lượt đang quét")
        rt.setObjectName("SectionTitle")
        rlay.addWidget(rt)
        self.btn_round_in = make_btn("Điểm danh Vào (Check-in)", "PrimaryBtn", lambda: self._select_round(0))
        self.btn_round_out = make_btn("Điểm danh Ra (Check-out)", "OutlineBtn", lambda: self._select_round(1))
        rlay.addWidget(self.btn_round_in)
        rlay.addWidget(self.btn_round_out)
        left_col.addWidget(rcard)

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
        self.in_qr.setPlaceholderText("Quét mã QR (USB / KAW COM)...")
        self.in_qr.returnPressed.connect(lambda: self._submit_scan("qr", self.in_qr.text().strip(), self.in_qr))
        self.in_mssv = QLineEdit()
        self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 52.01.104.040)...")
        self.in_mssv.returnPressed.connect(lambda: self._submit_scan("student-no", self.in_mssv.text().strip(), self.in_mssv))

        for widget, title in [(self.in_nfc, "NFC / RFID"), (self.in_qr, "QR Code"), (self.in_mssv, "MSSV")]:
            w = QWidget()
            wl = QVBoxLayout(w)
            wl.setContentsMargins(0, 6, 0, 4)
            wl.addWidget(widget)
            self.mode_tabs.addTab(w, title)
        slay.addWidget(self.mode_tabs)

        slay.addWidget(make_btn("Xác nhận điểm danh", "PrimaryBtn", self._submit_active_tab))

        # Hardware status (ACR1252 + KAW COM)
        self.lbl_nfc_hw = QLabel("NFC ACR1252: Đang chờ đầu đọc...")
        self.lbl_nfc_hw.setObjectName("Muted")
        slay.addWidget(self.lbl_nfc_hw)

        com_row = QHBoxLayout()
        self.cb_com = QComboBox()
        self._reload_com_ports()
        self.btn_kaw = make_btn("Kết nối KAW COM", "OutlineBtn", self._toggle_kaw)
        com_row.addWidget(self.cb_com, 1)
        com_row.addWidget(self.btn_kaw)
        slay.addLayout(com_row)
        left_col.addWidget(scard)

        # Last Scan Result Banner
        res_card, res_lay = make_card(12)
        res_t = QLabel("Kết quả vừa quét")
        res_t.setObjectName("SectionTitle")
        res_lay.addWidget(res_t)
        self.lbl_last_scan = QLabel("Sẵn sàng quét thẻ NFC ACR1252, máy quét QR KAW hoặc nhập MSSV")
        self.lbl_last_scan.setWordWrap(True)
        self.lbl_last_scan.setStyleSheet("padding: 10px; border-radius: 10px; background: #F1F5F9; color: #334155;")
        res_lay.addWidget(self.lbl_last_scan)
        left_col.addWidget(res_card)
        left_col.addStretch()

        left_wrap = QWidget()
        left_wrap.setFixedWidth(360)
        left_wrap.setLayout(left_col)
        body.addWidget(left_wrap)

        # Right column: Tabs (Summary | Raw Scan Logs) + Filter + Search + Export Excel + Table
        right_card, r_lay = make_card(12)
        top_tools = QHBoxLayout()
        self.btn_tab_sum = make_btn("Tổng hợp Đầu / Cuối ca", "PillBtn", lambda: self._set_right_tab(0))
        self.btn_tab_sum.setProperty("active", True)
        self.btn_tab_raw = make_btn("Nhật ký lượt quét", "PillBtn", lambda: self._set_right_tab(1))
        self.in_table_search = QLineEdit()
        self.in_table_search.setPlaceholderText("Tìm MSSV / Họ tên...")
        self.in_table_search.setMaximumWidth(230)
        self.in_table_search.textChanged.connect(lambda _: self._render_table())
        top_tools.addWidget(self.btn_tab_sum)
        top_tools.addWidget(self.btn_tab_raw)
        top_tools.addStretch()
        top_tools.addWidget(self.in_table_search)
        top_tools.addWidget(make_btn("Xuất Excel", "OutlineBtn", self._export_excel))
        r_lay.addLayout(top_tools)

        pill_row = QHBoxLayout()
        self.pill_all = make_btn("Tất cả", "PillBtn", lambda: self._set_filter("ALL"))
        self.pill_done = make_btn("Đủ Đầu & Cuối ca", "PillBtn", lambda: self._set_filter("COMPLETE"))
        self.pill_miss = make_btn("Thiếu Cuối ca", "PillBtn", lambda: self._set_filter("MISSING"))
        for p in (self.pill_all, self.pill_done, self.pill_miss):
            pill_row.addWidget(p)
        pill_row.addStretch()
        r_lay.addLayout(pill_row)

        self.right_tab_idx = 0
        self.tbl = QTableWidget(0, 6)
        self.tbl.setAlternatingRowColors(True)
        self.tbl.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        self.tbl.verticalHeader().setVisible(False)
        r_lay.addWidget(self.tbl, 1)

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
        self.refresh()

    def on_nfc_status(self, text: str):
        self.lbl_nfc_hw.setText(text)

    def on_nfc_uid(self, uid: str):
        self.in_nfc.setText(uid)
        self._submit_scan("nfc", uid)

    def on_qr_data(self, qr: str):
        self.in_qr.setText(qr)
        self._submit_scan("qr", qr)

    def _reload_com_ports(self):
        self.cb_com.clear()
        ports = list_com_ports()
        if not ports:
            self.cb_com.addItem("Không có cổng COM", "")
        else:
            for p in ports:
                self.cb_com.addItem(p, p)

    def _toggle_kaw(self):
        if self.kaw_worker and self.kaw_worker.isRunning():
            self.kaw_worker.stop()
            self.kaw_worker.wait(500)
            self.kaw_worker = None
            self.btn_kaw.setText("Kết nối KAW COM")
            return
        self._reload_com_ports()
        port = self.cb_com.currentData()
        if not port:
            QMessageBox.information(self, "KAW COM", "Chưa tìm thấy cổng COM nào. Nếu máy KAW ở chế độ bàn phím USB, chọn tab QR Code và quét trực tiếp.")
            return
        self.kaw_worker = KawSerialWorker(port, 115200, self)
        self.kaw_worker.qr_scanned.connect(self.on_qr_data)
        self.kaw_worker.status_changed.connect(lambda m: self.lbl_nfc_hw.setText(m))
        self.kaw_worker.start()
        self.btn_kaw.setText("Ngắt KAW COM")

    def refresh(self):
        def _done(res):
            if not res.ok:
                return
            self.sessions = res.data.get("data") or []
            cur_id = self.current_session.get("id") if self.current_session else None
            self.cb_session.blockSignals(True)
            self.cb_session.clear()
            sel_idx = 0
            for idx, s in enumerate(self.sessions):
                self.cb_session.addItem(f"{s.get('name')} ({vn_label(s.get('status'))})", s.get("id"))
                if cur_id and s.get("id") == cur_id:
                    sel_idx = idx
            if not cur_id:
                for idx, s in enumerate(self.sessions):
                    if s.get("status") == "OPEN":
                        sel_idx = idx
                        break
            if self.sessions:
                self.cb_session.setCurrentIndex(sel_idx)
                self.current_session = self.sessions[sel_idx]
            else:
                self.current_session = None
            self.cb_session.blockSignals(False)
            self._sync_session_ui()
            self._load_session_data()

        run_async(lambda: self.api.get("/attendance/sessions"), _done, self)

    def _on_session_changed(self, idx: int):
        if 0 <= idx < len(self.sessions):
            self.current_session = self.sessions[idx]
            self.page = 1
            self._sync_session_ui()
            self._load_session_data()

    def _sync_session_ui(self):
        s = self.current_session
        if not s:
            return
        self.btn_toggle_status.setText("Đóng buổi" if s.get("status") == "OPEN" else "Mở lại buổi")
        rounds = s.get("rounds") or []
        if len(rounds) > 1:
            self.btn_round_in.setVisible(True)
            self.btn_round_out.setVisible(True)
            if not any(r.get("id") == self.selected_round_id for r in rounds):
                self.selected_round_id = rounds[0].get("id")
            is_first = self.selected_round_id == rounds[0].get("id")
            self.btn_round_in.setObjectName("PrimaryBtn" if is_first else "OutlineBtn")
            self.btn_round_out.setObjectName("OutlineBtn" if is_first else "PrimaryBtn")
            self.btn_round_in.style().unpolish(self.btn_round_in)
            self.btn_round_in.style().polish(self.btn_round_in)
            self.btn_round_out.style().unpolish(self.btn_round_out)
            self.btn_round_out.style().polish(self.btn_round_out)
        else:
            self.selected_round_id = rounds[0].get("id") if rounds else None
            self.btn_round_in.setVisible(True)
            self.btn_round_in.setText("Điểm danh 1 lượt")
            self.btn_round_out.setVisible(False)

    def _select_round(self, idx: int):
        s = self.current_session
        if not s:
            return
        rounds = s.get("rounds") or []
        if 0 <= idx < len(rounds):
            self.selected_round_id = rounds[idx].get("id")
            self._sync_session_ui()

    def _submit_active_tab(self):
        idx = self.mode_tabs.currentIndex()
        if idx == 0:
            self._submit_scan("nfc", self.in_nfc.text().strip(), self.in_nfc)
        elif idx == 1:
            self._submit_scan("qr", self.in_qr.text().strip(), self.in_qr)
        else:
            self._submit_scan("student-no", self.in_mssv.text().strip(), self.in_mssv)

    def _submit_scan(self, mode: str, value: str, clear_field: QLineEdit | None = None):
        if not value or not self.current_session:
            return
        if clear_field:
            clear_field.clear()
        payload = {"sessionId": self.current_session["id"]}
        if self.selected_round_id:
            payload["roundId"] = self.selected_round_id
        if mode == "nfc":
            payload["uid"] = value
            payload["source"] = "DESKTOP_NFC"
        elif mode == "qr":
            payload["qr"] = value
            payload["source"] = "DESKTOP_QR"
        else:
            payload["studentNo"] = value
            payload["source"] = "DESKTOP_MANUAL"

        def _done(res):
            stu = res.data.get("student") or {}
            st_line = f"\n{stu.get('fullName', '')} ({stu.get('studentNo', '')}) — {stu.get('department', '')}" if stu else ""
            if res.ok:
                play_beep(True)
                self.lbl_last_scan.setText(f"✓ {res.message}{st_line}")
                self.lbl_last_scan.setStyleSheet("padding:10px;border-radius:10px;background:#DCFCE7;color:#047857;font-weight:700;")
                self._load_session_data()
            else:
                play_beep(False)
                self.lbl_last_scan.setText(f"✗ {res.message}")
                self.lbl_last_scan.setStyleSheet("padding:10px;border-radius:10px;background:#FFE4E6;color:#BE123C;font-weight:700;")
                if mode == "nfc" and res.code == 404:
                    self._prompt_bind_card(value)

        run_async(lambda: self.api.post(f"/scan/{mode}", payload), _done, self)

    def _prompt_bind_card(self, uid: str):
        dlg = QDialog(self)
        dlg.setWindowTitle("Gán thẻ NFC mới")
        lay = QVBoxLayout(dlg)
        lay.addWidget(QLabel(f"Thẻ NFC ({uid}) chưa được gán cho sinh viên nào.\nNhập MSSV để gán thẻ và điểm danh ngay:"))
        in_no = QLineEdit()
        in_no.setPlaceholderText("VD: 52.01.104.040")
        lay.addWidget(in_no)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Đóng", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Gán & Điểm danh", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_no.text().strip():
            mssv = in_no.text().strip()
            run_async(
                lambda: self.api.patch(f"/students/{mssv}/rfid", {"rfid": uid}),
                lambda r: self._submit_scan("nfc", uid) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                self,
            )

    def _load_session_data(self):
        if not self.current_session:
            return
        sid = self.current_session["id"]

        def _fetch():
            return (
                self.api.get(f"/attendance/sessions/{sid}/summary"),
                self.api.get(f"/attendance/sessions/{sid}/records", {"limit": 200}),
            )

        def _done(pair):
            r_sum, r_raw = pair
            if r_sum.ok:
                st = r_sum.data.get("stats") or {}
                self.kpi_in._value_label.setText(str(st.get("checkedInCount", 0)))  # type: ignore[attr-defined]
                self.kpi_out._value_label.setText(str(st.get("checkedOutCount", 0)))  # type: ignore[attr-defined]
                self.kpi_done._value_label.setText(str(st.get("completedCount", 0)))  # type: ignore[attr-defined]
                self.kpi_miss._value_label.setText(str(st.get("missingCheckOutCount", 0)))  # type: ignore[attr-defined]
                self.summary_rows = r_sum.data.get("data") or []
            if r_raw.ok:
                self.raw_records = r_raw.data.get("data") or []
            self.btn_tab_sum.setText(f"Tổng hợp Đầu / Cuối ca ({len(self.summary_rows)})")
            self.btn_tab_raw.setText(f"Nhật ký lượt quét ({len(self.raw_records)})")
            self._render_table()

        run_async(_fetch, _done, self)

    def _set_right_tab(self, idx: int):
        self.right_tab_idx = idx
        self.page = 1
        self.btn_tab_sum.setProperty("active", idx == 0)
        self.btn_tab_raw.setProperty("active", idx == 1)
        for b in (self.btn_tab_sum, self.btn_tab_raw):
            b.style().unpolish(b)
            b.style().polish(b)
        self._render_table()

    def _set_filter(self, mode: str):
        self.filter_mode = mode
        self.page = 1
        self._update_pill_styles()
        self._render_table()

    def _update_pill_styles(self):
        for btn, k in ((self.pill_all, "ALL"), (self.pill_done, "COMPLETE"), (self.pill_miss, "MISSING")):
            btn.setProperty("active", self.filter_mode == k)
            btn.style().unpolish(btn)
            btn.style().polish(btn)

    def _set_page(self, p: int):
        self.page = max(1, p)
        self._render_table()

    def _render_table(self):
        q = self.in_table_search.text().strip().lower()
        if self.right_tab_idx == 1:
            rows = [
                r for r in self.raw_records
                if not q
                or q in str((r.get("student") or {}).get("fullName", "")).lower()
                or q in str((r.get("student") or {}).get("studentNo", "")).lower()
            ]
            self.tbl.setColumnCount(5)
            self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Lượt", "Thời gian", "Thao tác"])
            self.tbl.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
            page_size = 15
            total_pages = max(1, (len(rows) + page_size - 1) // page_size)
            self.page = min(self.page, total_pages)
            start = (self.page - 1) * page_size
            chunk = rows[start : start + page_size]
            self.lbl_page.setText(f"Trang {self.page} / {total_pages} ({len(rows)} lượt)")
            self.tbl.setRowCount(len(chunk))
            for i, r in enumerate(chunk):
                stu = r.get("student") or {}
                rd = r.get("round") or {}
                self.tbl.setRowHeight(i, 36)
                self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
                self.tbl.setItem(i, 1, QTableWidgetItem(f"{stu.get('fullName', '')} ({stu.get('studentNo', '')})"))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(rd.get("roundName") or "")))
                self.tbl.setItem(i, 3, QTableWidgetItem(fmt_datetime(r.get("attendanceTime"))))
                self.tbl.setCellWidget(i, 4, make_btn("Xóa", "DangerBtn", lambda _=False, rid=r.get("id"): self._delete_record(rid)))
            return

        rows = []
        for r in self.summary_rows:
            st = str(r.get("status") or "")
            if self.filter_mode == "COMPLETE" and st != "COMPLETED":
                continue
            if self.filter_mode == "MISSING" and st != "MISSING_CHECK_OUT":
                continue
            if q and q not in str(r.get("fullName", "")).lower() and q not in str(r.get("studentNo", "")).lower():
                continue
            rows.append(r)

        self.tbl.setColumnCount(6)
        self.tbl.setHorizontalHeaderLabels(["STT", "Sinh viên", "Đầu ca (Vào)", "Cuối ca (Ra)", "Trạng thái", "Thao tác"])
        self.tbl.horizontalHeader().setSectionResizeMode(1, QHeaderView.ResizeMode.Stretch)
        page_size = 12
        total_pages = max(1, (len(rows) + page_size - 1) // page_size)
        self.page = min(self.page, total_pages)
        start = (self.page - 1) * page_size
        chunk = rows[start : start + page_size]
        self.lbl_page.setText(f"Trang {self.page} / {total_pages} ({len(rows)} SV)")
        self.tbl.setRowCount(len(chunk))
        for i, r in enumerate(chunk):
            self.tbl.setRowHeight(i, 38)
            self.tbl.setItem(i, 0, QTableWidgetItem(str(start + i + 1)))
            self.tbl.setItem(i, 1, QTableWidgetItem(f"{r.get('fullName', '')} — {r.get('studentNo', '')} ({r.get('department') or ''})"))
            self.tbl.setItem(i, 2, QTableWidgetItem(fmt_time(r.get("checkInTime"))))
            self.tbl.setItem(i, 3, QTableWidgetItem(fmt_time(r.get("checkOutTime"))))
            done = r.get("status") == "COMPLETED"
            dur = f" ({r.get('durationMinutes')}p)" if r.get("durationMinutes") is not None else ""
            self.tbl.setCellWidget(
                i,
                4,
                make_badge(
                    f"Đủ Vào & Ra{dur}" if done else "Thiếu Ra",
                    "#DCFCE7" if done else "#FEF3C7",
                    "#047857" if done else "#B45309",
                ),
            )
            del_id = r.get("checkOutRecordId") or r.get("checkInRecordId")
            if del_id:
                self.tbl.setCellWidget(i, 5, make_btn("Xóa", "DangerBtn", lambda _=False, rid=del_id: self._delete_record(rid)))

    def _delete_record(self, rid: str):
        if QMessageBox.question(self, "Xóa lượt điểm danh", "Xác nhận xóa bản ghi điểm danh này?") != QMessageBox.StandardButton.Yes:
            return
        run_async(
            lambda: self.api.delete(f"/attendance/records/{rid}"),
            lambda r: self._load_session_data() if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
            self,
        )

    def _toggle_session_status(self):
        if not self.current_session:
            return
        sid = self.current_session["id"]
        act = "close" if self.current_session.get("status") == "OPEN" else "reopen"
        run_async(lambda: self.api.post(f"/attendance/sessions/{sid}/{act}"), lambda _: self.refresh(), self)

    def _delete_session(self):
        if not self.current_session:
            return
        if QMessageBox.question(self, "Xóa buổi điểm danh", f"Xóa vĩnh viễn buổi '{self.current_session.get('name')}'?") != QMessageBox.StandardButton.Yes:
            return
        sid = self.current_session["id"]
        run_async(
            lambda: self.api.delete(f"/attendance/sessions/{sid}"),
            lambda r: (setattr(self, "current_session", None), self.refresh()) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
            self,
        )

    def _create_session_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Tạo buổi điểm danh mới")
        dlg.resize(440, 210)
        lay = QVBoxLayout(dlg)
        form = QFormLayout()
        in_name = QLineEdit()
        in_loc = QLineEdit()
        cb_two = QCheckBox("Chế độ 2 lượt (Đầu ca & Cuối ca)")
        cb_two.setChecked(True)
        form.addRow("Tên buổi *:", in_name)
        form.addRow("Địa điểm:", in_loc)
        form.addRow("", cb_two)
        lay.addLayout(form)
        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        row.addWidget(make_btn("Tạo buổi", "PrimaryBtn", dlg.accept))
        lay.addLayout(row)
        if dlg.exec() == QDialog.DialogCode.Accepted and in_name.text().strip():
            body = {
                "name": in_name.text().strip(),
                "location": in_loc.text().strip() or None,
                "sessionType": "CHECK_IN_OUT" if cb_two.isChecked() else "SINGLE_ROUND",
            }
            run_async(
                lambda: self.api.post("/attendance/sessions", body),
                lambda r: (setattr(self, "current_session", r.data.get("data")), self.refresh()) if r.ok else QMessageBox.warning(self, "Lỗi", r.message),
                self,
            )

    def _export_excel(self):
        if not self.current_session:
            return
        sid = self.current_session["id"]
        path, _ = QFileDialog.getSaveFileName(self, "Xuất Excel điểm danh", "diem-danh.xlsx", "Excel (*.xlsx)")
        if not path:
            return
        run_async(
            lambda: self.api.get_bytes(f"/attendance/sessions/{sid}/export"),
            lambda b: (
                open(path, "wb").write(b) if b else None,
                QMessageBox.information(self, "Thành công", f"Đã lưu: {path}") if b else QMessageBox.warning(self, "Lỗi", "Không thể xuất Excel"),
            ),
            self,
        )
