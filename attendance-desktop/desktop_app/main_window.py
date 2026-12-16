"""Main Application Window — 100% Light-Mode Only Web-Matched Shell, Login, First-Login Password Modal & Clean Lifecycle."""

from __future__ import annotations

import ctypes
import html
import os
import sys
from typing import Callable, Optional

from PyQt6 import sip
from PyQt6.QtCore import QSize, Qt, QTimer
from PyQt6.QtGui import QAction, QColor, QGuiApplication, QIcon, QPixmap
from PyQt6.QtWidgets import (
    QApplication,
    QDialog,
    QFormLayout,
    QFrame,
    QGraphicsDropShadowEffect,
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
from .api import ApiClient, UserSession, resource_path, run_async
from .hardware import NfcReaderWorker
from .icons import svg_icon, svg_label, svg_nav_icon
from .pages_activities import ActivitiesPage
from .pages_admin import (
    AccountsPage,
    AuditLogsPage,
    DevicesPage,
    ImportPage,
    RoomBookingPage,
    SettingsPage,
)
from .pages_attendance import AttendancePage
from .pages_dashboard import DashboardPage
from .pages_portal import VolunteerLookupPage, VolunteerPortalPage, VolunteerResultsPage
from .pages_students import RfidHistoryPage, StudentsPage
from .theme import LoadingBar, apply_light_theme, make_btn, show_toast


class FirstLoginPasswordDialog(QDialog):
    """Blocking modal shown when account uses default password (mustChangePassword=True)."""

    def __init__(self, api: ApiClient, sess: UserSession, parent=None):
        super().__init__(parent)
        self.api = api
        self.sess = sess
        self.wants_logout = False
        self.changed_ok = False
        self._is_pure_student = sess.is_student and not sess.is_delegated
        self._min_len = 6 if self._is_pure_student else 8

        self.setWindowTitle("Yêu cầu đổi mật khẩu lần đầu")
        self.setModal(True)
        self.setMinimumWidth(440)
        self.setWindowFlag(Qt.WindowType.WindowCloseButtonHint, False)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(22, 20, 22, 20)
        lay.setSpacing(12)

        banner = QFrame()
        banner.setObjectName("AlertWarning")
        bl = QVBoxLayout(banner)
        bl.setContentsMargins(12, 10, 12, 10)
        b_lbl = QLabel(
            f"<b>Bảo mật tài khoản ({html.escape(sess.full_name)} — {html.escape(sess.username)})</b><br>"
            f"Bạn đang dùng mật khẩu mặc định. Vui lòng đổi sang mật khẩu mới (tối thiểu {self._min_len} ký tự) để tiếp tục."
        )
        b_lbl.setWordWrap(True)
        b_lbl.setStyleSheet("color: #92400E; font-size: 12.5px;")
        bl.addWidget(b_lbl)
        lay.addWidget(banner)

        f = QFormLayout()
        f.setSpacing(9)
        self.in_cur = QLineEdit()
        self.in_cur.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_cur.setPlaceholderText("Mật khẩu mặc định / hiện tại")
        self.in_new = QLineEdit()
        self.in_new.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new.setPlaceholderText(f"Tối thiểu {self._min_len} ký tự")
        self.in_confirm = QLineEdit()
        self.in_confirm.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_confirm.setPlaceholderText("Nhập lại mật khẩu mới")
        f.addRow("Mật khẩu hiện tại *:", self.in_cur)
        f.addRow("Mật khẩu mới *:", self.in_new)
        f.addRow("Xác nhận mật khẩu *:", self.in_confirm)
        lay.addLayout(f)

        self.err_box = QFrame()
        self.err_box.setObjectName("AlertError")
        el = QVBoxLayout(self.err_box)
        el.setContentsMargins(10, 8, 10, 8)
        self.lbl_err = QLabel("")
        self.lbl_err.setWordWrap(True)
        self.lbl_err.setStyleSheet("color: #BE123C; font-size: 12px; font-weight: 600;")
        el.addWidget(self.lbl_err)
        self.err_box.hide()
        lay.addWidget(self.err_box)

        row = QHBoxLayout()
        row.addWidget(make_btn("Đăng xuất", "DangerBtn", self._choose_logout, icon_name="log-out"))
        row.addStretch()
        self.btn_save = make_btn("Đổi mật khẩu & Tiếp tục", "PrimaryBtn", self._submit, icon_name="key")
        row.addWidget(self.btn_save)
        lay.addLayout(row)

    def reject(self) -> None:
        # Prevent Escape key dismissal unless explicitly logging out
        if self.wants_logout or self.changed_ok:
            super().reject()

    def _choose_logout(self) -> None:
        self.wants_logout = True
        super().reject()

    def _show_err(self, msg: str) -> None:
        self.lbl_err.setText(msg)
        self.err_box.show()

    def _submit(self) -> None:
        cur = self.in_cur.text()
        new_pw = self.in_new.text()
        confirm = self.in_confirm.text()
        if not cur or not new_pw or not confirm:
            self._show_err("Vui lòng nhập đầy đủ các trường mật khẩu.")
            return
        if len(new_pw) < self._min_len:
            self._show_err(f"Mật khẩu mới phải có ít nhất {self._min_len} ký tự.")
            return
        if new_pw != confirm:
            self._show_err("Mật khẩu xác nhận không khớp.")
            return
        self.err_box.hide()
        self.btn_save.setEnabled(False)
        self.btn_save.setText("Đang cập nhật...")

        endpoint = "/auth/student/change-password" if self._is_pure_student else "/auth/change-password"
        body = {"currentPassword": cur, "newPassword": new_pw}

        def _done(r):
            self.btn_save.setEnabled(True)
            self.btn_save.setText("Đổi mật khẩu & Tiếp tục")
            if r.ok:
                self.sess.must_change_password = False
                self.changed_ok = True
                self.accept()
            else:
                self._show_err(r.message)

        run_async(lambda: self.api.post(endpoint, body), _done, self)


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.api = ApiClient()
        self.setWindowTitle(f"HCMUE — Quản lý Hoạt động Sinh viên (v{APP_VERSION})")
        self.setMinimumSize(960, 600)
        self._clamp_initial_geometry()

        ico = resource_path(os.path.join("assets", "logo_hcmue.ico"))
        if os.path.exists(ico):
            self.setWindowIcon(QIcon(ico))

        # Ensure Light Theme even when MainWindow is instantiated directly in tests
        app = QApplication.instance()
        if isinstance(app, QApplication) and not app.styleSheet():
            apply_light_theme(app)

        self._dwm_applied = False
        self._handling_expiry = False

        self.nfc_worker = NfcReaderWorker(self)
        self.nfc_worker.uid_scanned.connect(self._dispatch_nfc_uid)
        self.nfc_worker.status_changed.connect(self._dispatch_nfc_status)
        self.nfc_override_cb: Optional[Callable[[str], None]] = None
        self.last_nfc_status = "NFC ACR1252: Đang khởi tạo..."

        self.pages: dict[str, QWidget] = {}
        self.nav_buttons: dict[str, QPushButton] = {}
        self.nav_icons: dict[str, str] = {}
        self.current_key = ""
        self._profile_text_lbl: Optional[QLabel] = None
        self._btn_logout: Optional[QPushButton] = None

        self.api.events.session_expired.connect(self._on_session_expired)

        self._show_loading()
        run_async(self.api.restore_session, self._on_restore_done, self, api=self.api, guard_auth=False)

        # Schedule non-blocking background update check once at startup
        try:
            from auto_updater import schedule_auto_update

            schedule_auto_update(self, self.api.server_url, app_key="nfc", delay_ms=2200)
        except Exception:
            pass

    def _clamp_initial_geometry(self) -> None:
        screen = QGuiApplication.primaryScreen()
        if screen is not None:
            avail = screen.availableGeometry()
            w = min(1360, max(960, avail.width() - 40))
            h = min(840, max(600, avail.height() - 48))
            self.resize(w, h)
            x = avail.x() + max(0, (avail.width() - w) // 2)
            y = avail.y() + max(0, (avail.height() - h) // 2)
            self.move(x, y)
        else:
            self.resize(1280, 780)

    def showEvent(self, event) -> None:
        super().showEvent(event)
        if not self._dwm_applied and sys.platform == "win32":
            self._dwm_applied = True
            try:
                hwnd = int(self.winId())
                dwmapi = ctypes.windll.dwmapi
                light_val = ctypes.c_int(0)
                # DWMWA_USE_IMMERSIVE_DARK_MODE = 20 (Win11 / Win10 20H1+), fallback 19
                res = dwmapi.DwmSetWindowAttribute(hwnd, 20, ctypes.byref(light_val), ctypes.sizeof(light_val))
                if res != 0:
                    dwmapi.DwmSetWindowAttribute(hwnd, 19, ctypes.byref(light_val), ctypes.sizeof(light_val))
            except Exception:
                pass

    def closeEvent(self, event) -> None:
        self._teardown_shell()
        super().closeEvent(event)

    def _teardown_shell(self) -> None:
        for pg in list(self.pages.values()):
            if not sip.isdeleted(pg) and hasattr(pg, "cleanup"):
                try:
                    pg.cleanup()  # type: ignore[attr-defined]
                except Exception:
                    pass
        if self.nfc_worker.isRunning():
            self.nfc_worker.stop()
            self.nfc_worker.wait(800)
        self.pages.clear()
        self.nav_buttons.clear()
        self.nav_icons.clear()
        self.nfc_override_cb = None
        self.current_key = ""
        self._profile_text_lbl = None
        self._btn_logout = None

    def _on_session_expired(self, message: str) -> None:
        if self._handling_expiry:
            return
        self._handling_expiry = True
        try:
            # Close any open modal dialogs cleanly so user returns to login cleanly
            for w in list(QApplication.topLevelWidgets()):
                if isinstance(w, QDialog) and w is not self and not sip.isdeleted(w) and w.isVisible():
                    w.reject()
            self.api.clear_cookies()
            self._teardown_shell()
            self._build_login_view(notice=message)
        finally:
            self._handling_expiry = False

    def _show_loading(self) -> None:
        w = QWidget()
        lay = QVBoxLayout(w)
        lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.setSpacing(12)

        logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_png):
            pm = QPixmap(logo_png).scaled(56, 56, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            img = QLabel()
            img.setPixmap(pm)
            img.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(img)

        lbl = QLabel("Hệ thống Quản lý Hoạt động Sinh viên")
        lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl.setObjectName("PageTitle")
        sub = QLabel("Đang kiểm tra phiên đăng nhập...")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setObjectName("Muted")
        bar = LoadingBar()
        bar.setFixedWidth(220)
        bar.start()

        lay.addWidget(lbl)
        lay.addWidget(sub)
        lay.addWidget(bar, 0, Qt.AlignmentFlag.AlignCenter)
        self.setCentralWidget(w)

    def _on_restore_done(self, sess: Optional[UserSession]) -> None:
        if sess:
            self._build_main_shell()
        elif self.api.session is None:
            self._build_login_view()

    def _build_login_view(self, notice: str = "") -> None:
        self._teardown_shell()

        wrap = QWidget()
        wrap.setStyleSheet("background-color: #F8FAFC;")
        outer = QVBoxLayout(wrap)
        outer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        outer.setContentsMargins(20, 20, 20, 20)

        card = QFrame()
        card.setObjectName("LoginCard")
        card.setFixedWidth(440)
        shadow = QGraphicsDropShadowEffect(card)
        shadow.setBlurRadius(28)
        shadow.setOffset(0, 8)
        shadow.setColor(QColor(15, 23, 42, 22))
        card.setGraphicsEffect(shadow)

        lay = QVBoxLayout(card)
        lay.setContentsMargins(32, 32, 32, 28)
        lay.setSpacing(14)

        # Brand Block (48x48 logo + exact Web title/subtitle)
        head = QVBoxLayout()
        head.setSpacing(4)
        logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_png):
            pm = QPixmap(logo_png).scaled(48, 48, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            img = QLabel()
            img.setPixmap(pm)
            img.setAlignment(Qt.AlignmentFlag.AlignCenter)
            head.addWidget(img)
            head.addSpacing(4)

        t = QLabel("Hệ thống Quản lý Hoạt động Sinh viên")
        t.setAlignment(Qt.AlignmentFlag.AlignCenter)
        t.setStyleSheet("font-size: 17px; font-weight: 700; color: #0F172A;")
        sub = QLabel("Trường Đại học Sư phạm TP.HCM")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setStyleSheet("font-size: 12px; color: #64748B;")
        head.addWidget(t)
        head.addWidget(sub)
        lay.addLayout(head)

        # Rose Error Alert Box (hidden unless real error or session expiry notice)
        err_box = QFrame()
        err_box.setObjectName("AlertError")
        el = QHBoxLayout(err_box)
        el.setContentsMargins(11, 9, 11, 9)
        el.setSpacing(8)
        el.addWidget(svg_label("alert-circle", color="#BE123C", size=16))
        lbl_err = QLabel(notice)
        lbl_err.setWordWrap(True)
        lbl_err.setStyleSheet("color: #BE123C; font-size: 12px; font-weight: 600;")
        el.addWidget(lbl_err, 1)
        err_box.setVisible(bool(notice))
        lay.addWidget(err_box)

        # Username Field with leading `user` icon
        u_col = QVBoxLayout()
        u_col.setSpacing(5)
        u_lbl = QLabel("Tên đăng nhập / MSSV")
        u_lbl.setStyleSheet("font-size: 12px; font-weight: 600; color: #334155;")
        in_user = QLineEdit(self.api.saved_username)
        in_user.setPlaceholderText("Nhập tên đăng nhập hoặc MSSV")
        in_user.setMinimumHeight(38)
        in_user.addAction(svg_icon("user", color="#94A3B8", size=15), QLineEdit.ActionPosition.LeadingPosition)
        u_col.addWidget(u_lbl)
        u_col.addWidget(in_user)
        lay.addLayout(u_col)

        # Password Field with leading `lock` icon + trailing `eye`/`eye-off` toggle
        p_col = QVBoxLayout()
        p_col.setSpacing(5)
        p_lbl = QLabel("Mật khẩu")
        p_lbl.setStyleSheet("font-size: 12px; font-weight: 600; color: #334155;")
        in_pass = QLineEdit()
        in_pass.setPlaceholderText("Nhập mật khẩu")
        in_pass.setMinimumHeight(38)
        in_pass.setEchoMode(QLineEdit.EchoMode.Password)
        in_pass.addAction(svg_icon("lock", color="#94A3B8", size=15), QLineEdit.ActionPosition.LeadingPosition)

        pw_visible = {"on": False}
        act_eye = QAction(svg_icon("eye", color="#94A3B8", size=15), "Hiện mật khẩu", in_pass)
        in_pass.addAction(act_eye, QLineEdit.ActionPosition.TrailingPosition)

        def _toggle_eye():
            pw_visible["on"] = not pw_visible["on"]
            in_pass.setEchoMode(QLineEdit.EchoMode.Normal if pw_visible["on"] else QLineEdit.EchoMode.Password)
            act_eye.setIcon(svg_icon("eye-off" if pw_visible["on"] else "eye", color="#64748B", size=15))

        act_eye.triggered.connect(_toggle_eye)
        p_col.addWidget(p_lbl)
        p_col.addWidget(in_pass)
        lay.addLayout(p_col)

        btn_login = make_btn("Đăng nhập", "PrimaryBtn")
        btn_login.setMinimumHeight(40)
        lay.addSpacing(2)
        lay.addWidget(btn_login)

        def _do_login():
            u = in_user.text().strip()
            p = in_pass.text()
            if not u or not p:
                lbl_err.setText("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.")
                err_box.show()
                return
            err_box.hide()
            btn_login.setEnabled(False)
            btn_login.setText("Đang đăng nhập...")

            def _after(pair):
                sess, msg = pair
                if sip.isdeleted(btn_login):
                    return
                btn_login.setEnabled(True)
                btn_login.setText("Đăng nhập")
                if sess:
                    self._build_main_shell()
                else:
                    lbl_err.setText(msg)
                    err_box.show()

            run_async(lambda: self.api.login_unified(u, p), _after, self, api=self.api, guard_auth=False)

        btn_login.clicked.connect(_do_login)
        in_user.returnPressed.connect(lambda: in_pass.setFocus())
        in_pass.returnPressed.connect(_do_login)

        sep = QFrame()
        sep.setFixedHeight(1)
        sep.setStyleSheet("background: #F1F5F9;")
        lay.addSpacing(4)
        lay.addWidget(sep)

        foot = QLabel(f"HCMUE Desktop Native v{APP_VERSION} • © Copyright 2026 by Truong Minh Khiem")
        foot.setAlignment(Qt.AlignmentFlag.AlignCenter)
        foot.setStyleSheet("color: #94A3B8; font-size: 11px;")
        lay.addWidget(foot)

        outer.addWidget(card)
        self.setCentralWidget(wrap)
        if self.api.saved_username:
            in_pass.setFocus()
        else:
            in_user.setFocus()

    def _update_profile_display(self, sess: UserSession) -> None:
        if self._profile_text_lbl is not None and not sip.isdeleted(self._profile_text_lbl):
            sub_txt = html.escape(sess.position) if sess.position else f"@{html.escape(sess.username)}"
            self._profile_text_lbl.setText(
                f"<div style='font-weight:700;font-size:12px;color:#0F172A'>{html.escape(sess.full_name)}</div>"
                f"<div style='font-size:11px;color:#64748B'>{sub_txt}</div>"
            )

    def _build_main_shell(self) -> None:
        self._teardown_shell()
        if not self.nfc_worker.isRunning():
            self.nfc_worker.start()

        sess = self.api.session
        assert sess is not None

        shell = QWidget()
        root_h = QHBoxLayout(shell)
        root_h.setContentsMargins(0, 0, 0, 0)
        root_h.setSpacing(0)

        # Left Sidebar: exact 240px width matching Web AdminLayout
        sidebar = QFrame()
        sidebar.setObjectName("Sidebar")
        sidebar.setFixedWidth(240)
        sb_lay = QVBoxLayout(sidebar)
        sb_lay.setContentsMargins(0, 0, 0, 0)
        sb_lay.setSpacing(0)

        # 56px Brand Header flush with 56px TopBar
        brand_frame = QFrame()
        brand_frame.setObjectName("SidebarBrand")
        brand_frame.setFixedHeight(56)
        brand = QHBoxLayout(brand_frame)
        brand.setContentsMargins(14, 0, 12, 0)
        brand.setSpacing(10)

        logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
        if os.path.exists(logo_png):
            pm = QPixmap(logo_png).scaled(32, 32, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
            img = QLabel()
            img.setPixmap(pm)
            brand.addWidget(img)
        btxt = QVBoxLayout()
        btxt.setSpacing(0)
        btxt.setAlignment(Qt.AlignmentFlag.AlignVCenter)
        bt1 = QLabel("HCMUE")
        bt1.setStyleSheet("font-size: 14px; font-weight: 800; color: #0F172A;")
        bt2 = QLabel("Quản lý Hoạt động Sinh viên")
        bt2.setStyleSheet("font-size: 10.5px; color: #64748B;")
        btxt.addWidget(bt1)
        btxt.addWidget(bt2)
        brand.addLayout(btxt, 1)
        sb_lay.addWidget(brand_frame)

        # Scrollable Nav Groups with crisp Lucide SVG icons
        nav_scroll = QScrollArea()
        nav_scroll.setWidgetResizable(True)
        nav_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        nav_inner = QWidget()
        nav_inner.setStyleSheet("background: transparent;")
        nav_lay = QVBoxLayout(nav_inner)
        nav_lay.setContentsMargins(10, 8, 10, 10)
        nav_lay.setSpacing(2)

        nav_spec = [
            ("TỔNG QUAN", [("DASHBOARD", "Tổng quan", "layout-dashboard", sess.is_super_admin)]),
            (
                "SINH VIÊN",
                [
                    ("STUDENTS", "Danh sách sinh viên", "users", sess.can_view_students),
                    (
                        "RFID_HISTORY",
                        "Lịch sử cập nhật thẻ",
                        "history",
                        sess.is_real_admin and sess.can_manage_attendance,
                    ),
                ],
            ),
            ("ĐIỂM DANH", [("ATTENDANCE", "Buổi điểm danh", "calendar-check", sess.can_attendance)]),
            (
                "TÌNH NGUYỆN",
                [
                    ("ACTIVITIES", "Hoạt động tình nguyện", "heart-handshake", sess.can_create_activity),
                    ("VOLUNTEER_RESULTS", "Kết quả & Ngày tình nguyện", "award", sess.can_volunteer),
                    ("PORTAL", "Cổng đăng ký tình nguyện", "check-square", not sess.is_super_admin),
                    (
                        "VOLUNTEER_LOOKUP",
                        "Tra cứu ngày tình nguyện",
                        "search",
                        (not sess.is_super_admin) and (sess.is_student or sess.can_volunteer) and self.api.volunteer_lookup_enabled,
                    ),
                ],
            ),
            ("TIỆN ÍCH", [("ROOMS", "Đăng ký mượn phòng", "building-2", sess.can_rooms)]),
            (
                "QUẢN TRỊ",
                [
                    ("IMPORT", "Nhập dữ liệu Excel", "upload", sess.is_super_admin),
                    ("DEVICES", "Quản lý thiết bị", "cpu", sess.is_super_admin),
                    ("AUDIT_LOGS", "Nhật ký hệ thống", "file-text", sess.is_super_admin),
                    ("ACCOUNTS", "Quản lý tài khoản", "shield-check", sess.is_super_admin),
                    ("SETTINGS", "Cài đặt & Tài khoản", "settings", True),
                ],
            ),
        ]

        first_key = None
        for grp_name, items in nav_spec:
            vis = [(k, lbl, ico_n) for k, lbl, ico_n, ok in items if ok]
            if not vis:
                continue
            glbl = QLabel(grp_name)
            glbl.setObjectName("NavGroup")
            nav_lay.addWidget(glbl)
            for k, lbl, ico_n in vis:
                if first_key is None:
                    first_key = k
                btn = QPushButton(f"  {lbl}")
                btn.setObjectName("NavItem")
                btn.setCursor(Qt.CursorShape.PointingHandCursor)
                btn.setIcon(svg_nav_icon(ico_n, active=False, size=16))
                btn.setIconSize(QSize(16, 16))
                btn.clicked.connect(lambda _=False, key=k: self.navigate(key))
                self.nav_buttons[k] = btn
                self.nav_icons[k] = ico_n
                nav_lay.addWidget(btn)

        nav_lay.addStretch()
        nav_scroll.setWidget(nav_inner)
        sb_lay.addWidget(nav_scroll, 1)

        # Sidebar Footer with Ghost Logout Button
        sb_footer = QFrame()
        sb_footer.setObjectName("SidebarFooter")
        sf_lay = QVBoxLayout(sb_footer)
        sf_lay.setContentsMargins(10, 10, 10, 10)
        btn_logout = QPushButton("  Đăng xuất")
        btn_logout.setObjectName("SidebarLogoutBtn")
        btn_logout.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_logout.setIcon(svg_icon("log-out", color="#E11D48", size=16))
        btn_logout.setIconSize(QSize(16, 16))
        btn_logout.clicked.connect(self._do_logout)
        self._btn_logout = btn_logout
        sf_lay.addWidget(btn_logout)
        sb_lay.addWidget(sb_footer)
        root_h.addWidget(sidebar)

        # Right Column: 56px TopBar + Page Stack + Footer
        right_col = QWidget()
        rc_lay = QVBoxLayout(right_col)
        rc_lay.setContentsMargins(0, 0, 0, 0)
        rc_lay.setSpacing(0)

        topbar = QFrame()
        topbar.setObjectName("TopBar")
        topbar.setFixedHeight(56)
        tb_lay = QHBoxLayout(topbar)
        tb_lay.setContentsMargins(18, 0, 18, 0)
        tb_lay.setSpacing(10)

        if sess.can_view_students:
            self.in_global_search = QLineEdit()
            self.in_global_search.setObjectName("SearchInput")
            self.in_global_search.setPlaceholderText("Tìm sinh viên theo MSSV, Họ tên, CCCD, RFID...")
            self.in_global_search.setMaximumWidth(400)
            self.in_global_search.setMinimumHeight(34)
            self.in_global_search.setClearButtonEnabled(True)
            self.in_global_search.addAction(
                svg_icon("search", color="#94A3B8", size=15),
                QLineEdit.ActionPosition.LeadingPosition,
            )
            self.in_global_search.returnPressed.connect(self._global_search)
            tb_lay.addWidget(self.in_global_search, 1)
        else:
            self.in_global_search = None

        tb_lay.addStretch()

        if sess.can_attendance:
            tb_lay.addWidget(
                make_btn("Buổi điểm danh", "OutlineBtn", lambda: self.navigate("ATTENDANCE"), icon_name="calendar-check")
            )

        # Vertical Divider before Profile Button
        vdiv = QFrame()
        vdiv.setFixedSize(1, 24)
        vdiv.setStyleSheet("background: #E2E8F0;")
        tb_lay.addWidget(vdiv)

        # Clickable Profile Button (navigates to SETTINGS/Profile)
        prof_btn = QPushButton()
        prof_btn.setObjectName("ProfileBtn")
        prof_btn.setCursor(Qt.CursorShape.PointingHandCursor)
        prof_btn.setToolTip("Cài đặt & Thông tin tài khoản")
        prof_btn.clicked.connect(lambda: self.navigate("SETTINGS"))
        pb_lay = QHBoxLayout(prof_btn)
        pb_lay.setContentsMargins(6, 4, 8, 4)
        pb_lay.setSpacing(8)

        avatar = QFrame()
        avatar.setFixedSize(30, 30)
        avatar.setStyleSheet("background-color: #E0F2FE; border: none; border-radius: 15px;")
        al = QVBoxLayout(avatar)
        al.setContentsMargins(0, 0, 0, 0)
        al.setAlignment(Qt.AlignmentFlag.AlignCenter)
        al.addWidget(svg_label("shield-check" if sess.is_real_admin else "user", color="#1E3A5F", size=15))
        pb_lay.addWidget(avatar)

        self._profile_text_lbl = QLabel()
        self._profile_text_lbl.setTextFormat(Qt.TextFormat.RichText)
        self._profile_text_lbl.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        self._update_profile_display(sess)
        pb_lay.addWidget(self._profile_text_lbl)
        tb_lay.addWidget(prof_btn)
        rc_lay.addWidget(topbar)

        self.stack = QStackedWidget()
        rc_lay.addWidget(self.stack, 1)

        footer_bar = QFrame()
        footer_bar.setObjectName("FooterBar")
        fl = QHBoxLayout(footer_bar)
        fl.setContentsMargins(16, 5, 16, 5)
        footer = QLabel(f"© Copyright 2026 by Truong Minh Khiem • HCMUE Desktop Native v{APP_VERSION}")
        footer.setAlignment(Qt.AlignmentFlag.AlignCenter)
        footer.setStyleSheet("color: #94A3B8; font-size: 11px;")
        fl.addWidget(footer)
        rc_lay.addWidget(footer_bar)

        root_h.addWidget(right_col, 1)
        self.setCentralWidget(shell)

        landing_key = first_key
        if sess.is_real_admin and not sess.is_super_admin:
            for preferred in ("ATTENDANCE", "ACTIVITIES", "STUDENTS", "VOLUNTEER_RESULTS", "ROOMS"):
                if preferred in self.nav_buttons:
                    landing_key = preferred
                    break
        if landing_key:
            self.navigate(landing_key)

        # First-login password change enforcement
        if sess.must_change_password:
            QTimer.singleShot(150, self._enforce_first_login_password)

    def _enforce_first_login_password(self) -> None:
        sess = self.api.session
        if not sess or not sess.must_change_password:
            return
        dlg = FirstLoginPasswordDialog(self.api, sess, self)
        dlg.exec()
        if dlg.wants_logout:
            run_async(self.api.logout, lambda _: self._build_login_view(), self, api=self.api, guard_auth=False)
        elif dlg.changed_ok:
            show_toast(self, "Đã đổi mật khẩu lần đầu thành công!", "success")

    def _global_search(self) -> None:
        if not self.in_global_search:
            return
        q = self.in_global_search.text().strip()
        if not q:
            return
        self.navigate("STUDENTS")
        pg = self.pages.get("STUDENTS")
        if isinstance(pg, StudentsPage):
            pg.search_direct(q)

    def _set_nfc_override(self, cb: Optional[Callable[[str], None]]) -> None:
        self.nfc_override_cb = cb

    def _dispatch_nfc_uid(self, uid: str) -> None:
        if self.nfc_override_cb:
            self.nfc_override_cb(uid)
            return
        if self.current_key == "ATTENDANCE":
            pg = self.pages.get("ATTENDANCE")
            if isinstance(pg, AttendancePage):
                pg.on_nfc_uid(uid)

    def _dispatch_nfc_status(self, msg: str) -> None:
        self.last_nfc_status = msg
        pg = self.pages.get("ATTENDANCE")
        if isinstance(pg, AttendancePage):
            pg.on_nfc_status(msg)

    def _get_or_create_page(self, key: str) -> QWidget:
        if key in self.pages:
            return self.pages[key]
        if key == "DASHBOARD":
            w: QWidget = DashboardPage(self.api, self.navigate)
        elif key == "STUDENTS":
            w = StudentsPage(self.api, self._set_nfc_override)
        elif key == "RFID_HISTORY":
            w = RfidHistoryPage(self.api)
        elif key == "ATTENDANCE":
            w = AttendancePage(self.api, self._set_nfc_override)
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
        elif key == "IMPORT":
            w = ImportPage(self.api)
        elif key == "DEVICES":
            w = DevicesPage(self.api)
        elif key == "AUDIT_LOGS":
            w = AuditLogsPage(self.api)
        elif key == "ACCOUNTS":
            w = AccountsPage(self.api)
        else:
            w = SettingsPage(self.api, on_profile_updated=self._update_profile_display)
        self.pages[key] = w
        self.stack.addWidget(w)
        return w

    def navigate(self, key: str) -> None:
        if key not in self.nav_buttons:
            return
        self.current_key = key
        for k, b in self.nav_buttons.items():
            is_act = k == key
            b.setProperty("active", is_act)
            ico_name = self.nav_icons.get(k)
            if ico_name:
                b.setIcon(svg_nav_icon(ico_name, active=is_act, size=16))
            b.style().unpolish(b)
            b.style().polish(b)
        w = self._get_or_create_page(key)
        self.stack.setCurrentWidget(w)
        if hasattr(w, "refresh"):
            try:
                w.refresh()  # type: ignore[attr-defined]
            except Exception:
                pass

    def _do_logout(self) -> None:
        if QMessageBox.question(self, "Đăng xuất", "Bạn muốn đăng xuất khỏi ứng dụng?") != QMessageBox.StandardButton.Yes:
            return
        if self._btn_logout is not None and not sip.isdeleted(self._btn_logout):
            self._btn_logout.setEnabled(False)
            self._btn_logout.setText("  Đang đăng xuất...")
        self._teardown_shell()
        run_async(self.api.logout, lambda _: self._build_login_view(), self, api=self.api, guard_auth=False)
