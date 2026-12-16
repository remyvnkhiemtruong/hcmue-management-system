import os
from typing import Callable

from PyQt6.QtCore import Qt
from PyQt6.QtGui import QIcon, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from . import APP_VERSION
from .api import ApiClient, resource_path, run_async
from .hardware import NfcReaderWorker
from .pages_activities import ActivitiesPage
from .pages_admin import AccountsPage, AuditLogsPage, DevicesPage, RoomBookingPage, SettingsPage
from .pages_attendance import AttendancePage
from .pages_dashboard import DashboardPage
from .pages_portal import VolunteerLookupPage, VolunteerPortalPage, VolunteerResultsPage
from .pages_students import RfidHistoryPage, StudentsPage
from .theme import build_qss, make_btn, make_card


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.api = ApiClient()
        self.setWindowTitle(f"HCMUE — Quản lý Hoạt động Sinh viên (v{APP_VERSION})")
        self.resize(1340, 820)
        self.setMinimumSize(1024, 680)

        ico = resource_path(os.path.join("assets", "logo_hcmue.ico"))
        if os.path.exists(ico):
            self.setWindowIcon(QIcon(ico))

        self.nfc_worker = NfcReaderWorker(self)
        self.nfc_worker.uid_scanned.connect(self._dispatch_nfc_uid)
        self.nfc_worker.status_changed.connect(self._dispatch_nfc_status)
        self.nfc_override_cb: Callable[[str], None] | None = None
        self.last_nfc_status = "NFC ACR1252: Đang khởi tạo..."

        self.pages: dict[str, QWidget] = {}
        self.nav_buttons: dict[str, QPushButton] = {}
        self.current_key = ""

        self._apply_theme()
        self._show_loading()

        run_async(self.api.restore_session, self._on_restore_done, self)

    def closeEvent(self, event):
        if self.nfc_worker.isRunning():
            self.nfc_worker.stop()
            self.nfc_worker.wait(800)
        super().closeEvent(event)

    def _apply_theme(self):
        app = QApplication.instance()
        if app:
            app.setStyleSheet(build_qss(self.api.dark_mode))

    def _show_loading(self):
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl = QLabel("HCMUE — Quản lý Hoạt động Sinh viên\nĐang kiểm tra phiên đăng nhập...")
        lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl.setObjectName("PageTitle")
        lay.addWidget(lbl)
        self.setCentralWidget(w)

    def _on_restore_done(self, sess):
        if sess:
            self._build_main_shell()
        else:
            self._build_login_view()

    def _build_login_view(self):
        wrap = QWidget()
        outer = QVBoxLayout(wrap)
        outer.setAlignment(Qt.AlignmentFlag.AlignCenter)

        card, lay = make_card(28)
        card.setFixedWidth(430)

        # Logo + Brand
        logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_png):
            pm = QPixmap(logo_png).scaled(64, 64, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            img = QLabel()
            img.setPixmap(pm)
            img.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(img)

        t = QLabel("HCMUE")
        t.setAlignment(Qt.AlignmentFlag.AlignCenter)
        t.setStyleSheet("font-size: 22px; font-weight: 800; color: #1E3A5F;")
        sub = QLabel("Quản lý Hoạt động Sinh viên")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setObjectName("Muted")
        lay.addWidget(t)
        lay.addWidget(sub)

        in_user = QLineEdit(self.api.saved_username)
        in_user.setPlaceholderText("Tên đăng nhập / MSSV")
        in_pass = QLineEdit()
        in_pass.setPlaceholderText("Mật khẩu")
        in_pass.setEchoMode(QLineEdit.EchoMode.Password)
        lbl_err = QLabel("")
        lbl_err.setStyleSheet("color: #BE123C; font-size: 12px;")
        lbl_err.setWordWrap(True)

        btn_login = make_btn("Đăng nhập", "PrimaryBtn")

        def _do_login():
            u = in_user.text().strip()
            p = in_pass.text()
            if not u or not p:
                lbl_err.setText("Vui lòng nhập đầy đủ tài khoản và mật khẩu")
                return
            btn_login.setEnabled(False)
            lbl_err.setText("Đang xác thực...")

            def _after(pair):
                sess, msg = pair
                btn_login.setEnabled(True)
                if sess:
                    self._build_main_shell()
                else:
                    lbl_err.setText(msg)

            run_async(lambda: self.api.login_unified(u, p), _after, self)

        btn_login.clicked.connect(_do_login)
        in_pass.returnPressed.connect(_do_login)

        lay.addWidget(QLabel("Tài khoản / MSSV"))
        lay.addWidget(in_user)
        lay.addWidget(QLabel("Mật khẩu"))
        lay.addWidget(in_pass)
        lay.addWidget(lbl_err)
        lay.addWidget(btn_login)

        foot = QLabel(f"Phiên bản Desktop Native v{APP_VERSION} • © Copyright 2026 by Truong Minh Khiem")
        foot.setAlignment(Qt.AlignmentFlag.AlignCenter)
        foot.setObjectName("Muted")
        lay.addWidget(foot)

        outer.addWidget(card)
        self.setCentralWidget(wrap)

    def _build_main_shell(self):
        if not self.nfc_worker.isRunning():
            self.nfc_worker.start()

        sess = self.api.session
        assert sess is not None

        shell = QWidget()
        root_h = QHBoxLayout(shell)
        root_h.setContentsMargins(0, 0, 0, 0)
        root_h.setSpacing(0)

        # Left Sidebar (exact 240px width matching Web AdminLayout)
        sidebar = QFrame()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(242)
        sb_lay = QVBoxLayout(sidebar)
        sb_lay.setContentsMargins(10, 12, 10, 12)
        sb_lay.setSpacing(4)

        # Brand Header in Sidebar
        brand = QHBoxLayout()
        logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_png):
            pm = QPixmap(logo_png).scaled(34, 34, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            img = QLabel()
            img.setPixmap(pm)
            brand.addWidget(img)
        btxt = QVBoxLayout()
        btxt.setSpacing(0)
        bt1 = QLabel("HCMUE")
        bt1.setStyleSheet("font-size: 14px; font-weight: 800;")
        bt2 = QLabel("Quản lý Hoạt động Sinh viên")
        bt2.setObjectName("Muted")
        bt2.setStyleSheet("font-size: 10.5px;")
        btxt.addWidget(bt1)
        btxt.addWidget(bt2)
        brand.addLayout(btxt, 1)
        sb_lay.addLayout(brand)

        # Scrollable nav groups (exact match to web AdminLayout NAV_GROUPS)
        nav_scroll = QScrollArea()
        nav_scroll.setWidgetResizable(True)
        nav_inner = QWidget()
        nav_lay = QVBoxLayout(nav_inner)
        nav_lay.setContentsMargins(0, 6, 0, 6)
        nav_lay.setSpacing(2)

        self.nav_buttons.clear()
        nav_spec = [
            ("TỔNG QUAN", [("DASHBOARD", "Tổng quan", sess.is_super_admin)]),
            (
                "SINH VIÊN",
                [
                    ("STUDENTS", "Danh sách sinh viên", sess.can_view_students),
                    ("RFID_HISTORY", "Lịch sử cập nhật thẻ", sess.is_super_admin or (not sess.is_student and sess.can_attendance)),
                ],
            ),
            ("ĐIỂM DANH", [("ATTENDANCE", "Buổi điểm danh", sess.can_attendance)]),
            (
                "TÌNH NGUYỆN",
                [
                    ("ACTIVITIES", "Hoạt động tình nguyện", sess.can_create_activity),
                    ("VOLUNTEER_RESULTS", "Kết quả & Ngày tình nguyện", sess.can_volunteer),
                    ("PORTAL", "Cổng đăng ký tình nguyện", not sess.is_super_admin),
                    ("VOLUNTEER_LOOKUP", "Tra cứu ngày tình nguyện", (not sess.is_super_admin) and self.api.volunteer_lookup_enabled),
                ],
            ),
            ("TIỆN ÍCH", [("ROOMS", "Đăng ký mượn phòng", sess.can_rooms)]),
            (
                "QUẢN TRỊ",
                [
                    ("DEVICES", "Quản lý thiết bị", sess.is_super_admin),
                    ("AUDIT_LOGS", "Nhật ký hệ thống", sess.is_super_admin),
                    ("ACCOUNTS", "Quản lý tài khoản", sess.is_super_admin),
                    ("SETTINGS", "Cài đặt & Tài khoản", True),
                ],
            ),
        ]

        first_key = None
        for grp_name, items in nav_spec:
            vis = [(k, lbl) for k, lbl, ok in items if ok]
            if not vis:
                continue
            glbl = QLabel(grp_name)
            glbl.setObjectName("NavGroup")
            nav_lay.addWidget(glbl)
            for k, lbl in vis:
                if first_key is None:
                    first_key = k
                btn = QPushButton(lbl)
                btn.setObjectName("NavItem")
                btn.setCursor(Qt.CursorShape.PointingHandCursor)
                btn.clicked.connect(lambda _=False, key=k: self.navigate(key))
                self.nav_buttons[k] = btn
                nav_lay.addWidget(btn)

        nav_lay.addStretch()
        nav_scroll.setWidget(nav_inner)
        sb_lay.addWidget(nav_scroll, 1)

        # Logout button at bottom of sidebar (matching web!)
        sb_lay.addWidget(make_btn("Đăng xuất", "DangerBtn", self._do_logout))
        root_h.addWidget(sidebar)

        # Right column: Top Bar + Page Stack + Footer
        right_col = QWidget()
        rc_lay = QVBoxLayout(right_col)
        rc_lay.setContentsMargins(0, 0, 0, 0)
        rc_lay.setSpacing(0)

        topbar = QFrame()
        topbar.setObjectName("TopBar")
        topbar.setFixedHeight(56)
        tb_lay = QHBoxLayout(topbar)
        tb_lay.setContentsMargins(18, 8, 18, 8)
        tb_lay.setSpacing(10)

        if sess.can_view_students:
            self.in_global_search = QLineEdit()
            self.in_global_search.setPlaceholderText("Tìm sinh viên theo MSSV, Họ tên, CCCD, RFID...")
            self.in_global_search.setMaximumWidth(380)
            self.in_global_search.returnPressed.connect(self._global_search)
            tb_lay.addWidget(self.in_global_search)

        tb_lay.addStretch()
        if sess.can_attendance:
            tb_lay.addWidget(make_btn("Buổi điểm danh", "OutlineBtn", lambda: self.navigate("ATTENDANCE")))

        btn_theme = make_btn("☀ Sáng" if self.api.dark_mode else "☾ Tối", "OutlineBtn", self._toggle_theme)
        tb_lay.addWidget(btn_theme)

        user_lbl = QLabel(f"<b>{sess.full_name}</b><br><span style='color:#64748B;font-size:11px'>@{sess.username}</span>")
        tb_lay.addWidget(user_lbl)
        rc_lay.addWidget(topbar)

        self.stack = QStackedWidget()
        self.pages.clear()
        rc_lay.addWidget(self.stack, 1)

        footer = QLabel(f"© Copyright 2026 by Truong Minh Khiem • HCMUE Desktop Native v{APP_VERSION}")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setObjectName("Muted")
        footer.setStyleSheet("padding: 6px; border-top: 1px solid #E2E8F0;")
        rc_lay.addWidget(footer)

        root_h.addWidget(right_col, 1)
        self.setCentralWidget(shell)

        if first_key:
            self.navigate(first_key)

    def _toggle_theme(self):
        self.api.dark_mode = not self.api.dark_mode
        self.api.save_state()
        self._apply_theme()
        cur = self.current_key
        self._build_main_shell()
        if cur and cur in self.nav_buttons:
            self.navigate(cur)

    def _global_search(self):
        q = self.in_global_search.text().strip()
        if not q:
            return
        self.navigate("STUDENTS")
        pg = self.pages.get("STUDENTS")
        if isinstance(pg, StudentsPage):
            pg.search_direct(q)

    def _set_nfc_override(self, cb: Callable[[str], None] | None):
        self.nfc_override_cb = cb

    def _dispatch_nfc_uid(self, uid: str):
        if self.nfc_override_cb:
            self.nfc_override_cb(uid)
            return
        if self.current_key == "ATTENDANCE":
            pg = self.pages.get("ATTENDANCE")
            if isinstance(pg, AttendancePage):
                pg.on_nfc_uid(uid)

    def _dispatch_nfc_status(self, msg: str):
        self.last_nfc_status = msg
        pg = self.pages.get("ATTENDANCE")
        if isinstance(pg, AttendancePage):
            pg.on_nfc_status(msg)

    def _get_or_create_page(self, key: str) -> QWidget:
        if key in self.pages:
            return self.pages[key]
        if key == "DASHBOARD":
            w = DashboardPage(self.api, self.navigate)
        elif key == "STUDENTS":
            w = StudentsPage(self.api, self._set_nfc_override)
        elif key == "RFID_HISTORY":
            w = RfidHistoryPage(self.api)
        elif key == "ATTENDANCE":
            w = AttendancePage(self.api)
            w.on_nfc_status(self.last_nfc_status)
        elif key == "ACTIVITIES":
            w = ActivitiesPage(self.api)
        elif key == "VOLUNTEER_RESULTS":
            w = VolunteerResultsPage(self.api)
        elif key == "PORTAL":
            w = VolunteerPortalPage(self.api)
        elif key == "VOLUNTEER_LOOKUP":
            w = VolunteerLookupPage(self.api)
        elif key == "ROOMS":
            w = RoomBookingPage(self.api)
        elif key == "DEVICES":
            w = DevicesPage(self.api)
        elif key == "AUDIT_LOGS":
            w = AuditLogsPage(self.api)
        elif key == "ACCOUNTS":
            w = AccountsPage(self.api)
        else:
            w = SettingsPage(self.api)
        self.pages[key] = w
        self.stack.addWidget(w)
        return w

    def navigate(self, key: str):
        if key not in self.nav_buttons:
            return
        self.current_key = key
        for k, b in self.nav_buttons.items():
            b.setProperty("active", k == key)
            b.style().unpolish(b)
            b.style().polish(b)
        w = self._get_or_create_page(key)
        self.stack.setCurrentWidget(w)
        if hasattr(w, "refresh"):
            try:
                w.refresh()
            except Exception:
                pass

    def _do_logout(self):
        if QMessageBox.question(self, "Đăng xuất", "Bạn muốn đăng xuất khỏi ứng dụng?") != QMessageBox.StandardButton.Yes:
            return
        run_async(self.api.logout, lambda _: self._build_login_view(), self)
