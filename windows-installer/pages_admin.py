#!/usr/bin/env python3
"""
Admin Modules: Devices (Pair/Toggle/Delete), System Logs (Audit + Scan),
Accounts & Permissions (Admin CRUD + Student Permissions/Reset), and Settings & Profile.
© Copyright by Truong Minh Khiem
"""
from PyQt6.QtGui import QFont
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDialog,
    QFormLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QTabWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from core import PERM_DEFS, make_table


class DevicesPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.rows: list[dict] = []
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Quản lý thiết bị quét")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn_pair = QPushButton("+ Tạo mã ghép nối 6 ký tự")
        btn_pair.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:7px 14px;font-weight:bold;")
        btn_pair.clicked.connect(self._create_pair)
        btn_toggle = QPushButton("Khóa / Mở khóa")
        btn_toggle.clicked.connect(self._toggle_selected)
        btn_del = QPushButton("Xóa thiết bị")
        btn_del.setStyleSheet("color:#dc2626;")
        btn_del.clicked.connect(self._delete_selected)
        btn_ref = QPushButton("Làm mới")
        btn_ref.clicked.connect(self.refresh)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(btn_pair)
        hdr.addWidget(btn_toggle)
        hdr.addWidget(btn_del)
        hdr.addWidget(btn_ref)
        lay.addLayout(hdr)

        self.table = make_table(["Tên thiết bị", "Loại", "Nền tảng", "Trạng thái", "Lần hoạt động cuối"])
        lay.addWidget(self.table, 1)

    def refresh(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/devices", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.rows = res.get("data", [])
            self.table.setRowCount(len(self.rows))
            for i, d in enumerate(self.rows):
                ls = str(d.get("lastSeen") or "—")[:19].replace("T", " ")
                for c, v in enumerate([d.get("name", ""), d.get("deviceType", ""), d.get("platform") or "—", "Đang bật" if d.get("isActive") else "Đã khóa", ls]):
                    self.table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)

    def _create_pair(self):
        try:
            res = self.app.http.post(f"{self.app.server_url}/api/devices/pairing-code", json={}, timeout=10).json()
            code = res.get("code") or (res.get("data") or {}).get("code")
            QMessageBox.information(self, "Mã ghép nối thiết bị", f"Mã ghép nối 6 ký tự:\n\n{code}\n\nNhập mã này trên bản NFC Portable hoặc Android APK.")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _toggle_selected(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            return
        d = self.rows[row]
        try:
            self.app.http.patch(f"{self.app.server_url}/api/devices/{d['id']}", json={"isActive": not d.get("isActive")}, timeout=10)
            self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_selected(self):
        row = self.table.currentRow()
        if row < 0 or row >= len(self.rows):
            return
        d = self.rows[row]
        if QMessageBox.question(self, "Xác nhận", f"Xóa thiết bị '{d['name']}'?") != QMessageBox.StandardButton.Yes:
            return
        try:
            self.app.http.delete(f"{self.app.server_url}/api/devices/{d['id']}", timeout=10)
            self.refresh()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))


class LogsPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        hdr = QHBoxLayout()
        t = QLabel("Nhật ký hệ thống")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        btn = QPushButton("Làm mới")
        btn.clicked.connect(self.refresh)
        hdr.addWidget(t)
        hdr.addStretch()
        hdr.addWidget(btn)
        lay.addLayout(hdr)

        tabs = QTabWidget()
        self.audit_table = make_table(["Thời gian", "Hành động", "Đối tượng", "ID đối tượng"])
        self.scan_table = make_table(["Thời gian", "Loại quét", "Mã quét", "Trạng thái", "Thông báo"])
        tabs.addTab(self.audit_table, "Nhật ký quản trị (Audit Logs)")
        tabs.addTab(self.scan_table, "Nhật ký quét (Scan Logs)")
        lay.addWidget(tabs, 1)

    def refresh(self):
        def fetch():
            a = self.app.http.get(f"{self.app.server_url}/api/audit-logs", params={"limit": 80}, timeout=10).json()
            s = self.app.http.get(f"{self.app.server_url}/api/scan-logs", params={"limit": 80}, timeout=10).json()
            return a, s

        def done(res, err):
            if err or not res:
                return
            a, s = res
            arows = a.get("data", [])
            self.audit_table.setRowCount(len(arows))
            for i, r in enumerate(arows):
                dt = str(r.get("createdAt") or "")[:19].replace("T", " ")
                for c, v in enumerate([dt, r.get("action", ""), r.get("targetType", ""), r.get("targetId") or "—"]):
                    self.audit_table.setItem(i, c, QTableWidgetItem(v))
            srows = s.get("data", [])
            self.scan_table.setRowCount(len(srows))
            for i, r in enumerate(srows):
                dt = str(r.get("createdAt") or "")[:19].replace("T", " ")
                for c, v in enumerate([dt, r.get("scanType", ""), r.get("maskedIdentifier", ""), r.get("status", ""), r.get("message") or "—"]):
                    self.scan_table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)


class AccountsPage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        self.admins: list[dict] = []
        self.students: list[dict] = []

        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(12)

        t = QLabel("Quản lý tài khoản & Phân quyền")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        lay.addWidget(t)

        tabs = QTabWidget()
        tabs.addTab(self._build_admin_tab(), "Tài khoản Cán bộ / Quản trị")
        tabs.addTab(self._build_student_tab(), "Phân quyền Tài khoản Sinh viên")
        lay.addWidget(tabs, 1)

    def _build_admin_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        bar = QHBoxLayout()
        btn_new = QPushButton("+ Tạo tài khoản Cán bộ/Admin")
        btn_new.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:7px 14px;font-weight:bold;")
        btn_new.clicked.connect(self._create_admin_dialog)
        btn_lock = QPushButton("Khóa / Mở khóa")
        btn_lock.clicked.connect(self._toggle_admin)
        btn_del = QPushButton("Xóa tài khoản")
        btn_del.setStyleSheet("color:#dc2626;")
        btn_del.clicked.connect(self._delete_admin)
        btn_ref = QPushButton("Làm mới")
        btn_ref.clicked.connect(self._load_admins)
        bar.addWidget(btn_new)
        bar.addWidget(btn_lock)
        bar.addWidget(btn_del)
        bar.addStretch()
        bar.addWidget(btn_ref)
        lay.addLayout(bar)
        self.admin_table = make_table(["Tên đăng nhập", "Họ và tên", "Vai trò", "Đơn vị", "Trạng thái"])
        lay.addWidget(self.admin_table, 1)
        return w

    def _build_student_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        bar = QHBoxLayout()
        self.st_q = QLineEdit()
        self.st_q.setPlaceholderText("Tìm sinh viên theo MSSV, Họ tên...")
        self.st_q.returnPressed.connect(self._load_students)
        btn_f = QPushButton("Tìm")
        btn_f.clicked.connect(self._load_students)
        btn_perm = QPushButton("Phân quyền sinh viên đang chọn")
        btn_perm.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:7px 14px;font-weight:bold;")
        btn_perm.clicked.connect(self._edit_student_perms)
        btn_rst = QPushButton("Reset mật khẩu về MSSV")
        btn_rst.clicked.connect(self._reset_student_pw)
        bar.addWidget(self.st_q, 1)
        bar.addWidget(btn_f)
        bar.addWidget(btn_perm)
        bar.addWidget(btn_rst)
        lay.addLayout(bar)
        self.st_table = make_table(["MSSV", "Họ và tên", "Đơn vị", "Khóa", "Quyền được cấp"])
        lay.addWidget(self.st_table, 1)
        return w

    def refresh(self):
        self._load_admins()
        self._load_students()

    def _load_admins(self):
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/auth/admins", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.admins = res.get("data", [])
            self.admin_table.setRowCount(len(self.admins))
            for i, a in enumerate(self.admins):
                for c, v in enumerate([a.get("username", ""), a.get("fullName", ""), a.get("role", ""), a.get("department") or "—", "Hoạt động" if a.get("isActive") else "Đã khóa"]):
                    self.admin_table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)

    def _load_students(self):
        q = self.st_q.text().strip()

        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/auth/student-accounts", params={"page": 1, "limit": 50, "search": q}, timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            self.students = res.get("data", [])
            self.st_table.setRowCount(len(self.students))
            for i, s in enumerate(self.students):
                p = s.get("permissions") or {}
                active = [k for k, v in p.items() if v is True]
                for c, v in enumerate([s.get("username", ""), s.get("fullName", ""), s.get("department") or "—", s.get("cohort") or "—", ", ".join(active) if active else "Mặc định"]):
                    self.st_table.setItem(i, c, QTableWidgetItem(v))

        self.app.run_bg(fetch, done)

    def _create_admin_dialog(self):
        dlg = QDialog(self)
        dlg.setWindowTitle("Tạo tài khoản Cán bộ / Quản trị")
        dlg.setMinimumWidth(420)
        form = QFormLayout(dlg)
        e_u, e_p, e_fn, e_dept = QLineEdit(), QLineEdit(), QLineEdit(), QLineEdit()
        e_p.setEchoMode(QLineEdit.EchoMode.Password)
        cmb_role = QComboBox()
        cmb_role.addItems(["PHONG_CHUC_NANG", "DOAN_THE", "KHOA_TO", "BAN_GIAM_HIEU", "ADMIN"])
        form.addRow("Tên đăng nhập *:", e_u)
        form.addRow("Mật khẩu *:", e_p)
        form.addRow("Họ và tên *:", e_fn)
        form.addRow("Vai trò:", cmb_role)
        form.addRow("Đơn vị:", e_dept)
        checks = {}
        for key, label in PERM_DEFS:
            chk = QCheckBox(label)
            checks[key] = chk
            form.addRow(chk)
        btn = QPushButton("Tạo tài khoản")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        form.addRow(btn)

        def submit():
            perms = {k: c.isChecked() for k, c in checks.items()}
            try:
                res = self.app.http.post(
                    f"{self.app.server_url}/api/auth/admins",
                    json={"username": e_u.text().strip(), "password": e_p.text(), "fullName": e_fn.text().strip(), "role": cmb_role.currentText(), "department": e_dept.text().strip() or None, "permissions": perms},
                    timeout=10,
                )
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", res.json().get("message", "Thất bại"))
                    return
                dlg.accept()
                self._load_admins()
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(submit)
        dlg.exec()

    def _toggle_admin(self):
        row = self.admin_table.currentRow()
        if row < 0 or row >= len(self.admins):
            return
        a = self.admins[row]
        try:
            res = self.app.http.patch(f"{self.app.server_url}/api/auth/admins/{a['id']}", json={"isActive": not a.get("isActive")}, timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thất bại"))
            else:
                self._load_admins()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _delete_admin(self):
        row = self.admin_table.currentRow()
        if row < 0 or row >= len(self.admins):
            return
        a = self.admins[row]
        if QMessageBox.question(self, "Xác nhận", f"Xóa tài khoản '{a['username']}'?") != QMessageBox.StandardButton.Yes:
            return
        try:
            res = self.app.http.delete(f"{self.app.server_url}/api/auth/admins/{a['id']}", timeout=10)
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thất bại"))
            else:
                self._load_admins()
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _edit_student_perms(self):
        row = self.st_table.currentRow()
        if row < 0 or row >= len(self.students):
            QMessageBox.information(self, "Chọn sinh viên", "Vui lòng chọn 1 sinh viên trong bảng.")
            return
        st = self.students[row]
        cur = st.get("permissions") or {}
        dlg = QDialog(self)
        dlg.setWindowTitle(f"Phân quyền — {st['fullName']} ({st['username']})")
        dlg.setMinimumWidth(400)
        lay = QVBoxLayout(dlg)
        checks = {}
        for key, label in PERM_DEFS:
            if key == "canManageRooms":
                continue
            chk = QCheckBox(label)
            chk.setChecked(bool(cur.get(key)))
            checks[key] = chk
            lay.addWidget(chk)
        btn = QPushButton("Lưu phân quyền")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px;font-weight:bold;")
        lay.addWidget(btn)

        def save():
            perms = {k: c.isChecked() for k, c in checks.items()}
            try:
                res = self.app.http.patch(f"{self.app.server_url}/api/auth/student-accounts/{st['id']}/permissions", json={"permissions": perms}, timeout=10)
                if not res.ok:
                    QMessageBox.critical(dlg, "Lỗi", res.json().get("message", "Thất bại"))
                    return
                dlg.accept()
                self._load_students()
            except Exception as e:
                QMessageBox.critical(dlg, "Lỗi", str(e))

        btn.clicked.connect(save)
        dlg.exec()

    def _reset_student_pw(self):
        row = self.st_table.currentRow()
        if row < 0 or row >= len(self.students):
            return
        st = self.students[row]
        try:
            res = self.app.http.post(f"{self.app.server_url}/api/auth/student-accounts/{st['id']}/reset-password", json={}, timeout=10)
            if res.ok:
                QMessageBox.information(self, "Thành công", f"Đã đặt lại mật khẩu của {st['username']} về mặc định (MSSV).")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))


class SettingsProfilePage(QWidget):
    def __init__(self, app):
        super().__init__()
        self.app = app
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 18, 24, 18)
        lay.setSpacing(14)

        t = QLabel("Hồ sơ cá nhân & Cài đặt hệ thống")
        t.setFont(QFont("Segoe UI", 15, QFont.Weight.Bold))
        lay.addWidget(t)

        tabs = QTabWidget()
        tabs.addTab(self._build_profile_tab(), "Thông tin tài khoản & Đổi mật khẩu")
        if app.is_super:
            tabs.addTab(self._build_settings_tab(), "Cài đặt hệ thống")
        lay.addWidget(tabs, 1)

    def _build_profile_tab(self) -> QWidget:
        w = QWidget()
        form = QFormLayout(w)
        form.setContentsMargins(20, 20, 20, 20)
        u = self.app.user
        is_st = bool(u.get("isDelegatedStudent"))
        self.p_name = QLineEdit(u.get("fullName", ""))
        self.p_code = QLineEdit(u.get("staffCode") or "")
        self.p_code.setReadOnly(is_st)
        self.p_pos = QLineEdit(u.get("position") or "")
        self.p_dept = QLineEdit(u.get("department") or "")
        self.p_email = QLineEdit(u.get("email") or "")
        self.p_email.setReadOnly(is_st)
        self.p_phone = QLineEdit(u.get("phone") or "")

        form.addRow("Họ và tên *:", self.p_name)
        form.addRow("Mã số sinh viên:" if is_st else "Mã cán bộ:", self.p_code)
        form.addRow("Chức vụ:", self.p_pos)
        form.addRow("Đơn vị / Khoa:", self.p_dept)
        form.addRow("Email:", self.p_email)
        form.addRow("Số điện thoại:", self.p_phone)

        btn_save = QPushButton("Lưu thông tin tài khoản")
        btn_save.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px 16px;font-weight:bold;")
        btn_save.clicked.connect(self._save_profile)
        form.addRow(btn_save)
        return w

    def _build_settings_tab(self) -> QWidget:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setContentsMargins(16, 16, 16, 16)
        self.set_table = make_table(["Khóa cài đặt", "Giá trị"])
        self.set_table.setEditTriggers(self.set_table.EditTrigger.DoubleClicked)
        lay.addWidget(self.set_table, 1)
        btn = QPushButton("Lưu thay đổi cài đặt")
        btn.setStyleSheet("background:#1e3a5f;color:white;border:none;border-radius:6px;padding:8px 16px;font-weight:bold;")
        btn.clicked.connect(self._save_settings)
        lay.addWidget(btn)
        return w

    def refresh(self):
        if not self.app.is_super:
            return
        def fetch():
            return self.app.http.get(f"{self.app.server_url}/api/settings", timeout=10).json()

        def done(res, err):
            if err or not res:
                return
            data = res.get("data") or {}
            items = list(data.items()) if isinstance(data, dict) else []
            self.set_table.setRowCount(len(items))
            for i, (k, v) in enumerate(items):
                self.set_table.setItem(i, 0, QTableWidgetItem(str(k)))
                self.set_table.setItem(i, 1, QTableWidgetItem(str(v)))

        self.app.run_bg(fetch, done)

    def _save_profile(self):
        try:
            res = self.app.http.patch(
                f"{self.app.server_url}/api/auth/profile",
                json={"fullName": self.p_name.text().strip(), "staffCode": self.p_code.text().strip() or None, "position": self.p_pos.text().strip() or None, "department": self.p_dept.text().strip() or None, "email": self.p_email.text().strip() or None, "phone": self.p_phone.text().strip() or None},
                timeout=10,
            )
            if not res.ok:
                QMessageBox.critical(self, "Lỗi", res.json().get("message", "Thất bại"))
            else:
                QMessageBox.information(self, "Thành công", "Đã cập nhật thông tin tài khoản.")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))

    def _save_settings(self):
        payload = {}
        for i in range(self.set_table.rowCount()):
            k = self.set_table.item(i, 0).text()
            v = self.set_table.item(i, 1).text()
            payload[k] = v
        try:
            res = self.app.http.put(f"{self.app.server_url}/api/settings", json=payload, timeout=10)
            if res.ok:
                QMessageBox.information(self, "Thành công", "Đã lưu cài đặt hệ thống.")
        except Exception as e:
            QMessageBox.critical(self, "Lỗi", str(e))
