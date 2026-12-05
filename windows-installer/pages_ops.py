#!/usr/bin/env python3
"""
Dashboard, Full Attendance Management + Live Scan, Students (CRUD + RFID), and RFID History pages.
© Copyright by Truong Minh Khiem
"""
import platform
import uuid
from datetime import datetime
from typing import Any

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QColor, QFont
from PyQt6.QtWidgets import (
    QComboBox,
    QDialog,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QInputDialog,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QTabWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from core import download_excel, make_table, play_beep


class DashboardPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 20, 24, 20)
        lay.setSpacing(16)

        hdr = QHBoxLayout()
        t = QLabel("Tổng quan hệ thống")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn = QPushButton("Làm mới")
        btn.clicked.connect(self.refresh)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(btn)
        lay.addLayout(hdr)

        grid = QHBoxLayout()
        grid.setSpacing(12)
        self.kpis: dict[str, QLabel] = {}
        for k, label, color in [
            ("students", "Tổng sinh viên", "#1e3a5f"),
            ("rfid", "Đã có thẻ RFID", "#059669"),
            ("days", "Tổng ngày tình nguyện", "#0284c7"),
            ("activities", "Hoạt động", "#7c3aed"),
            ("sessions", "Buổi điểm danh mở", "#d97706"),
        ]:
            card = QFrame()
            card.setObjectName("kpiCard")
            card.setStyleSheet("#kpiCard { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; }")
            cl = QVBoxLayout(card)
            cl.setContentsMargins(16, 14, 16, 14)
            v = QLabel("—")
            v.setFont(QFont("Segoe UI", 20, QFont.Weight.Bold))
            v.setStyleSheet(f"color: {color}; border: none; background: transparent;")
            l = QLabel(label)
            l.setStyleSheet("color: #64748b; font-size: 11px; border: none; background: transparent;")
            cl.addWidget(v)
            cl.addWidget(l)
            grid.addWidget(card)
            self.kpis[k] = v
        lay.addLayout(grid)

        lbl_dept = QLabel("Thống kê ngày tình nguyện theo Đơn vị (Top 15)")
        lbl_dept.setFont(QFont("Segoe UI", 11, QFont.Weight.Bold))
        lay.addWidget(lbl_dept)

        self.dept_table = make_table(["Đơn vị / Khoa", "Số sinh viên tham gia", "Tổng ngày tình nguyện"])
        lay.addWidget(self.dept_table, 1)

    def refresh(self):
        def fetch():
            s = self.app.http.get(f"{self.app.server_url}/api/dashboard/stats", timeout=10).json()
            v = self.app.http.get(f"{self.app.server_url}/api/volunteer/statistics", timeout=10).json()
            return s, v

        def done(res, err):
            if err or not res:
                return
            s, v = res
            ov = s.get("summary") or s.get("data") or s
            self.kpis["students"].setText(f"{ov.get('totalStudents', 0):,}")
            self.kpis["rfid"].setText(f"{ov.get('studentsWithRfid', 0):,}")
            self.kpis["days"].setText(f"{ov.get('totalVolunteerDays', v.get('totalVolunteerDays', 0)):,}")
            self.kpis["activities"].setText(str(ov.get("totalActivities", 0)))
            self.kpis["sessions"].setText(str(ov.get("openSessions", 0)))

            depts = v.get("byDepartment", [])
            self.dept_table.setRowCount(len(depts))
            for i, d in enumerate(depts):
                for c, val in enumerate([d.get("department", ""), str(d.get("studentCount", 0)), str(d.get("totalDays", 0))]):
                    self.dept_table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)


class AttendanceManagerPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.open_sessions: list[dict] = []
        self.all_sessions: list[dict] = []
        self.count_ok = self.count_dup = self.count_err = 0

        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Quản lý & Điểm danh trực tiếp")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        self.lbl_open_badge = QLabel("Đang mở: 0 buổi")
        self.lbl_open_badge.setStyleSheet("color: #059669; font-weight: bold; font-size: 12px;")
        btn_new = QPushButton("+ Tạo buổi điểm danh")
        btn_new.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:7px 14px;font-weight:bold;")
        btn_new.clicked.connect(self._create_session_dialog)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(self.lbl_open_badge)
        hdr.addWidget(btn_new)
        lay.addLayout(hdr)

        self.tabs = QTabWidget()
        self.tabs.addTab(self._build_live_tab(), "Điểm danh trực tiếp (NFC / QR / MSSV)")
        self.tabs.addTab(self._build_manage_tab(), "Quản lý danh sách buổi điểm danh")
        lay.addWidget(self.tabs, 1)

    def _build_live_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        lay.setSpacing(12)

        top = QHBoxLayout()
        self.session_combo = QComboBox()
        self.session_combo.setMinimumHeight(38)
        self.session_combo.currentIndexChanged.connect(self._load_selected_session_records)
        btn_ref = QPushButton("Làm mới buổi")
        btn_ref.setMinimumHeight(38)
        btn_ref.clicked.connect(self.refresh_open_sessions)
        btn_exp = QPushButton("Xuất Excel buổi này")
        btn_exp.setMinimumHeight(38)
        btn_exp.clicked.connect(self._export_current_session)
        top.addWidget(QLabel("Buổi:"))
        top.addWidget(self.session_combo, 1)
        top.addWidget(btn_ref)
        top.addWidget(btn_exp)
        lay.addLayout(top)

        scan_row = QHBoxLayout()
        self.scan_input = QLineEdit()
        self.scan_input.setPlaceholderText("Quét mã QR USB hoặc nhập MSSV rồi nhấn Enter...")
        self.scan_input.setMinimumHeight(40)
        self.scan_input.returnPressed.connect(self._submit_manual_or_qr)
        btn_scan = QPushButton("Điểm danh")
        btn_scan.setMinimumHeight(40)
        btn_scan.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:8px;padding:0 18px;font-weight:bold;")
        btn_scan.clicked.connect(self._submit_manual_or_qr)
        scan_row.addWidget(self.scan_input, 1)
        scan_row.addWidget(btn_scan)
        lay.addLayout(scan_row)

        self.res_card = QFrame()
        self.res_card.setObjectName("resCard")
        self.res_card.setStyleSheet("#resCard { background: #ffffff; border: 1px solid #e2e8f0; border-left: 4px solid #94a3b8; border-radius: 10px; }")
        rl = QVBoxLayout(self.res_card)
        rl.setContentsMargins(16, 12, 16, 12)
        self.lbl_res_title = QLabel("Sẵn sàng quét thẻ NFC / mã QR USB / MSSV")
        self.lbl_res_title.setFont(QFont("Segoe UI", 12, QFont.Weight.Bold))
        self.lbl_res_title.setStyleSheet("border:none;background:transparent;")
        self.lbl_res_sub = QLabel("Thành công: 0  •  Trùng lượt: 0  •  Lỗi: 0")
        self.lbl_res_sub.setStyleSheet("color:#64748b;font-size:12px;border:none;background:transparent;")
        rl.addWidget(self.lbl_res_title)
        rl.addWidget(self.lbl_res_sub)
        lay.addWidget(self.res_card)

        self.live_table = make_table(["Thời gian", "Lượt", "Phương thức", "MSSV", "Họ và tên", "Trạng thái"])
        lay.addWidget(self.live_table, 1)

        btn_del_rec = QPushButton("Xóa dòng điểm danh đang chọn")
        btn_del_rec.clicked.connect(self._delete_selected_record)
        lay.addWidget(btn_del_rec, alignment=Qt.AlignmentFlag.AlignRight)
        return w

    def _build_manage_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        lay.setSpacing(10)

        bar = QHBoxLayout()
        btn_ref = QPushButton("Tải lại danh sách")
        btn_ref.clicked.connect(self.refresh_all_sessions)
        btn_open = QPushButton("Mở buổi")
        btn_open.clicked.connect(lambda: self._session_action("open"))
        btn_close = QPushButton("Đóng buổi")
        btn_close.clicked.connect(lambda: self._session_action("close"))
        btn_exp = QPushButton("Xuất Excel")
        btn_exp.clicked.connect(self._export_selected_managed_session)
        btn_del = QPushButton("Xóa buổi")
        btn_del.setStyleSheet("color:#dc2626;")
        btn_del.clicked.connect(self._delete_selected_session)
        bar.addWidget(btn_ref)
        bar.addWidget(btn_open)
        bar.addWidget(btn_close)
        bar.addWidget(btn_exp)
        bar.addStretch()
        bar.addWidget(btn_del)
        lay.addLayout(bar)

        self.sess_table = make_table(["Tên buổi điểm danh", "Địa điểm", "Trạng thái", "Số lượt quét", "Ngày tạo"])
        lay.addWidget(self.sess_table, 1)
        return w

    def refresh(self):
        self.refresh_open_sessions()
        self.refresh_all_sessions()

    def refresh_open_sessions(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/attendance/sessions?status=OPEN", timeout=8).json()

        def done(res, err):
            if err or not res:
                return
            self.open_sessions = res.get("data", [])
            now_str = datetime.now().strftime("%H:%M:%S")
            self.lbl_open_badge.setText(f"Đang mở: {len(self.open_sessions)} buổi ({now_str})")
            cur = self.session_combo.currentData()
            self.session_combo.blockSignals(True)
            self.session_combo.clear()
            self.session_combo.addItem("— Tự động theo buổi đang mở gần nhất —", None)
            restore = 0
            for idx, s in enumerate(self.open_sessions, 1):
                self.session_combo.addItem(s.get("name", ""), s.get("id"))
                if cur and s.get("id") == cur:
                    restore = idx
            self.session_combo.setCurrentIndex(restore)
            self.session_combo.blockSignals(False)
            self._load_selected_session_records()

        self.app.run_bg(fetch, done)

    def refresh_all_sessions(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/attendance/sessions", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.all_sessions = res.get("data", [])
            self.sess_table.setRowCount(len(self.all_sessions))
            for i, s in enumerate(self.all_sessions):
                cnt = (s.get("_count") or {}).get("attendanceRecords", 0)
                dt = str(s.get("createdAt") or "")[:19].replace("T", " ")
                for c, val in enumerate([s.get("name", ""), s.get("location") or "—", s.get("status", ""), str(cnt), dt]):
                    self.sess_table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)

    def _load_selected_session_records(self):
        sid = self.session_combo.currentData()
        if not sid and self.open_sessions:
            sid = self.open_sessions[0].get("id")
        if not sid:
            self.live_table.setRowCount(0)
            self._current_records = []
            return

        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/attendance/sessions/{sid}/records", params={"limit": 100}, timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            recs = res.get("data", [])
            self._current_records = recs
            self.live_table.setRowCount(len(recs))
            for i, r in enumerate(recs):
                st = r.get("student") or {}
                rd = r.get("round") or {}
                tm = str(r.get("attendanceTime") or "")[11:19]
                vals = [tm, rd.get("roundName", "Lượt 1"), r.get("scanType", ""), st.get("studentNo", ""), st.get("fullName", ""), r.get("status", "")]
                for c, val in enumerate(vals):
                    self.live_table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)

    def _submit_manual_or_qr(self):
        val = self.scan_input.text().strip()
        if not val:
            return
        self.scan_input.clear()
        clean = val.replace(".", "").replace(" ", "")
        mode = "MSSV" if (clean.isdigit() and 8 <= len(clean) <= 12) else "QR"
        self.trigger_scan(mode, val)

    def trigger_scan(self, mode: str, value: str):
        sid = self.session_combo.currentData()

        def do_post():
            payload: dict[str, Any] = {"platform": f"WIN_NATIVE_{platform.system().upper()}", "requestId": str(uuid.uuid4())}
            if sid:
                payload["sessionId"] = sid
            if mode == "NFC":
                ep, payload["uid"] = "/api/scan/nfc", value
            elif mode == "QR":
                ep, payload["qr"] = "/api/scan/qr", value
            else:
                ep, payload["studentNo"] = "/api/scan/student-no", value
            return self.app.http.post(f"{self.app.server_url}{ep}", json=payload, timeout=12).json()

        def done(data, err):
            if err or not isinstance(data, dict):
                data = {"success": False, "status": "ERROR", "message": err or "Lỗi kết nối"}
            status = str(data.get("status") or ("SUCCESS" if data.get("success") else "ERROR")).upper()
            msg = str(data.get("message") or "")
            st = data.get("student") or {}
            fn = st.get("fullName") or "—"
            sno = st.get("studentNo") or value
            is_dup = "DUPLICATE" in status
            is_ok = not is_dup and (status in ("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") or data.get("success") is True)
            if is_dup:
                self.count_dup += 1
                play_beep("warn")
                self.res_card.setStyleSheet("#resCard { background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 10px; }")
            elif is_ok:
                self.count_ok += 1
                play_beep("ok")
                self.res_card.setStyleSheet("#resCard { background: #f0fdf4; border: 1px solid #bbf7d0; border-left: 4px solid #22c55e; border-radius: 10px; }")
            else:
                self.count_err += 1
                play_beep("err")
                self.res_card.setStyleSheet("#resCard { background: #fef2f2; border: 1px solid #fecaca; border-left: 4px solid #ef4444; border-radius: 10px; }")
            self.lbl_res_title.setText(f"{status} — {fn} ({sno})")
            self.lbl_res_sub.setText(f"{msg}  |  Thành công: {self.count_ok} • Trùng: {self.count_dup} • Lỗi: {self.count_err}")
            self._load_selected_session_records()

        self.app.run_bg(do_post, done)

    def _create_session_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Tạo buổi điểm danh mới")
        dlg.setMinimumWidth(400)
        form = QFormLayout(dlg)
        edt_name = QLineEdit()
        edt_loc = QLineEdit()
        cmb_type = QComboBox()
        cmb_type.addItems(["FREE", "CHECK_IN_OUT"])
        form.addRow("Tên buổi *:", edt_name)
        form.addRow("Địa điểm:", edt_loc)
        form.addRow("Chế độ:", cmb_type)
        btn = QPushButton("Tạo buổi điểm danh")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        form.addRow(btn)

        def submit():
            if not edt_name.text().strip():
                QMessageBox.warning(dlg, "Thiếu thông tin", "Vui lòng nhập tên buổi điểm danh.")
                return
            try:
                res = self.app.http.post(
                    f"{self.app.server_url}/api/attendance/sessions",
                    json={"name": edt_name.text().strip(), "location": edt_loc.text().strip() or None, "sessionType": cmb_type.currentText()},
                    timeout=10,
                )
                data = res.json()
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", data.get("message", "Không tạo được buổi"))
                    return
                dlg.accept()
                self.refresh()
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(submit)
        dlg.exec()

    def _selected_managed_session(self):
        row = self.sess_table.currentRow()
        if row < 0 or row >= len(self.all_sessions):
            QMessageBox.information(self, "Chọn buổi", "Vui lòng chọn một buổi điểm danh trong bảng.")
            return None
        return self.all_sessions[row]

    def _session_action(self, action: str):
        s = self._selected_managed_session()
        if not s:
            return
        try:
            res = self.app.http.post(f"{self.app.server_url}/api/attendance/sessions/{s['id']}/{action}", json={}, timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thao tác thất bại"))
            else:
                self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_selected_session(self):
        s = self._selected_managed_session()
        if not s:
            return
        if QMessageBox.question(self, "Xác nhận", f"Xóa buổi điểm danh '{s['name']}'?") != QMessageBox.StandardButton.Yes:
            return
        try:
            res = self.app.http.delete(f"{self.app.server_url}/api/attendance/sessions/{s['id']}", timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Không xóa được buổi"))
            else:
                self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_selected_record(self):
        row = self.live_table.currentRow()
        recs = getattr(self, "_current_records", [])
        if row < 0 or row >= len(recs):
            return
        rec = recs[row]
        if QMessageBox.question(self, "Xác nhận", "Xóa lượt điểm danh này?") != QMessageBox.StandardButton.Yes:
            return
        try:
            self.app.http.delete(f"{self.app.server_url}/api/attendance/records/{rec['id']}", timeout=10)
            self._load_selected_session_records()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _export_current_session(self):
        sid = self.session_combo.currentData() or (self.open_sessions[0]["id"] if self.open_sessions else None)
        if not sid:
            QMessageBox.information(self, "Thông báo", "Chưa có buổi điểm danh nào đang mở.")
            return
        download_excel(self, self.app.http, f"{self.app.server_url}/api/attendance/sessions/{sid}/export", "diem-danh-hcmue.xlsx")

    def _export_selected_managed_session(self):
        s = self._selected_managed_session()
        if not s:
            return
        download_excel(self, self.app.http, f"{self.app.server_url}/api/attendance/sessions/{s['id']}/export", f"diem-danh-{s['id']}.xlsx")


class StudentsPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.page = 1
        self.rows: list[dict] = []

        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Danh sách sinh viên")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        self.search_input = QLineEdit()
        self.search_input.setPlaceholderText("Tìm MSSV, Họ tên, RFID...")
        self.search_input.returnPressed.connect(lambda: self.load_page(1))
        btn_find = QPushButton("Tìm")
        btn_find.clicked.connect(lambda: self.load_page(1))
        btn_add = QPushButton("+ Thêm sinh viên")
        btn_add.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:6px 12px;font-weight:bold;")
        btn_add.clicked.connect(self._add_student_dialog)
        btn_rfid = QPushButton("Gán/Đổi RFID")
        btn_rfid.clicked.connect(self._edit_rfid_dialog)
        btn_exp = QPushButton("Xuất Excel")
        btn_exp.clicked.connect(lambda: download_excel(self, self.app.http, f"{self.app.server_url}/api/students/export", "danh-sach-sinh-vien-hcmue.xlsx"))
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(self.search_input)
        hdr.addWidget(btn_find)
        hdr.addWidget(btn_add)
        hdr.addWidget(btn_rfid)
        hdr.addWidget(btn_exp)
        lay.addLayout(hdr)

        self.table = make_table(["MSSV", "Họ và tên", "Đơn vị / Khoa", "Khóa", "RFID", "Tổng ngày TN"])
        lay.addWidget(self.table, 1)

        nav = QHBoxLayout()
        self.lbl_page = QLabel("Trang 1")
        btn_prev = QPushButton("← Trang trước")
        btn_prev.clicked.connect(lambda: self.load_page(max(1, self.page - 1)))
        btn_next = QPushButton("Trang sau →")
        btn_next.clicked.connect(lambda: self.load_page(self.page + 1))
        nav.addWidget(self.lbl_page)
        nav.addStretch()
        nav.addWidget(btn_prev)
        nav.addWidget(btn_next)
        lay.addLayout(nav)

    def refresh(self):
        self.load_page(self.page)

    def load_page(self, p: int):
        self.page = p
        q = self.search_input.text().strip()

        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/students", params={"page": p, "limit": 50, "search": q}, timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.rows = res.get("data", [])
            pg = res.get("pagination") or {}
            self.lbl_page.setText(f"Trang {pg.get('page', p)} / {pg.get('totalPages', 1)}  (Tổng: {pg.get('total', 0):,} sinh viên)")
            self.table.setRowCount(len(self.rows))
            for i, s in enumerate(self.rows):
                vals = [s.get("studentNo", ""), s.get("fullName", ""), s.get("department") or "—", s.get("cohort") or "—", s.get("rfid") or "—", str(s.get("totalVolunteerDays", 0))]
                for c, val in enumerate(vals):
                    self.table.setItem(i, c, QTableWidgetItem(val))

        self.app.run_bg(fetch, done)

    def _add_student_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Thêm hồ sơ sinh viên")
        dlg.setMinimumWidth(380)
        form = QFormLayout(dlg)
        e_mssv, e_name, e_dept, e_cohort, e_rfid = QLineEdit(), QLineEdit(), QLineEdit(), QLineEdit(), QLineEdit()
        form.addRow("MSSV *:", e_mssv)
        form.addRow("Họ và tên *:", e_name)
        form.addRow("Khoa / Đơn vị:", e_dept)
        form.addRow("Khóa:", e_cohort)
        form.addRow("UID RFID:", e_rfid)
        btn = QPushButton("Lưu sinh viên")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        form.addRow(btn)

        def submit():
            try:
                res = self.app.http.post(
                    f"{self.app.server_url}/api/students",
                    json={"studentNo": e_mssv.text().strip(), "fullName": e_name.text().strip(), "department": e_dept.text().strip() or None, "cohort": e_cohort.text().strip() or None, "rfid": e_rfid.text().strip() or None},
                    timeout=10,
                )
                data = res.json()
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", data.get("message", "Không thêm được sinh viên"))
                    return
                dlg.accept()
                self.load_page(1)
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(submit)
        dlg.exec()

    def _edit_rfid_dialog(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            QMessageBox.information(self, "Chọn sinh viên", "Vui lòng chọn 1 sinh viên trong bảng.")
            return
        st = self.rows[row]
        uid, ok = QInputDialog.getText(self, "Cập nhật RFID", f"Nhập UID RFID mới cho {st['fullName']} ({st['studentNo']})\n(Để trống để xóa RFID):", text=st.get("rfid") or "")
        if not ok:
            return
        try:
            if uid.strip():
                res = self.app.http.patch(f"{self.app.server_url}/api/students/{st['studentNo']}/rfid", json={"rfid": uid.strip(), "reason": "Cập nhật từ Desktop App"}, timeout=10)
            else:
                res = self.app.http.delete(f"{self.app.server_url}/api/students/{st['studentNo']}/rfid", timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Cập nhật RFID thất bại"))
            else:
                self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))


class RfidHistoryPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)
        row = QHBoxLayout()
        t = QLabel("Lịch sử cập nhật RFID")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn_ref = QPushButton("Làm mới")
        btn_ref.clicked.connect(self.refresh)
        btn_exp = QPushButton("Xuất Excel")
        btn_exp.clicked.connect(lambda: download_excel(self, self.app.http, f"{self.app.server_url}/api/rfid/history/export", "lich-su-rfid-hcmue.xlsx"))
        row.addWidget(t)
        row.addStretch()
        row.addWidget(btn_ref)
        row.addWidget(btn_exp)
        lay.addLayout(row)
        self.table = make_table(["Thời gian", "MSSV", "RFID cũ", "RFID mới", "Loại cập nhật", "Nguồn"])
        lay.addWidget(self.table, 1)

    def refresh(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/rfid/history", params={"page": 1, "limit": 80}, timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            rows = res.get("data", [])
            self.table.setRowCount(len(rows))
            for i, r in enumerate(rows):
                dt = str(r.get("createdAt") or "")[:19].replace("T", " ")
                for c, v in enumerate([dt, r.get("studentNo", ""), r.get("oldRfid") or "—", r.get("newRfid") or "—", r.get("updateType", ""), r.get("source", "")]):
                    self.table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)
