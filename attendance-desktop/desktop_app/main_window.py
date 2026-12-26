"""Main Application Window — v2.3.0 Attendance-Only, 100% Light-Mode Shell, Login & Clean Lifecycle."""

from __future__ import annotations

import html
import os
import weakref
from typing import Callable, Optional

from PyQt6 import sip
from PyQt6.QtCore import QPoint, QSize, Qt, QThreadPool, QTimer, pyqtSignal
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
    QMenu,
    QPushButton,
    QScrollArea,
    QSizePolicy,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from . import APP_VERSION
from .api import UNAUTHORIZED_ATTENDANCE_MSG, ApiClient, ApiResult, UserSession, resource_path, run_async
from .hardware import NfcReaderWorker, retire_thread
from .icons import svg_icon, svg_label
from .pages_attendance import AttendancePage
from .pages_conference import ConferencePage
from .theme import LoadingBar, apply_light_theme, confirm_dialog, make_badge, make_btn, show_toast

WINDOW_TITLE = "Điểm danh HCMUE — Trường ĐH Sư phạm TP.HCM"


def _load_logo_pixmap(height_px: int) -> Optional[QPixmap]:
    logo_png = resource_path(os.path.join("assets", "logo_hcmue.png"))
    if not os.path.exists(logo_png):
        return None
    pm = QPixmap(logo_png)
    if pm.isNull():
        return None
    scaled = pm.scaledToHeight(height_px * 2, Qt.TransformationMode.SmoothTransformation)
    scaled.setDevicePixelRatio(2.0)
    return scaled


def _attach_password_eye(field: QLineEdit) -> QAction:
    """Add trailing eye / eye-off toggle action with proper Vietnamese tooltip."""
    state = {"visible": False}
    act = QAction(svg_icon("eye", color="#94A3B8", size=15), "Hiện mật khẩu", field)
    act.setToolTip("Hiện mật khẩu")
    field.addAction(act, QLineEdit.ActionPosition.TrailingPosition)

    def _toggle() -> None:
        state["visible"] = not state["visible"]
        on = state["visible"]
        field.setEchoMode(QLineEdit.EchoMode.Normal if on else QLineEdit.EchoMode.Password)
        act.setIcon(svg_icon("eye-off" if on else "eye", color="#64748B", size=15))
        tip = "Ẩn mật khẩu" if on else "Hiện mật khẩu"
        act.setText(tip)
        act.setToolTip(tip)

    act.triggered.connect(_toggle)
    return act


def _role_badge_text(sess: UserSession) -> str:
    if sess.is_super_admin:
        return "Quản trị viên"
    if sess.is_delegated or sess.is_student:
        return f"SV • {sess.username}"
    if sess.position:
        return sess.position
    return f"@{sess.username}"


class _UserMenuButton(QPushButton):
    """QPushButton whose sizeHint tracks its inner QHBoxLayout so labels & pills never clip."""

    def __init__(self, parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.setObjectName("UserMenuBtn")
        self.setAutoDefault(False)
        self.setDefault(False)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setSizePolicy(QSizePolicy.Policy.Maximum, QSizePolicy.Policy.Fixed)
        self.setFixedHeight(38)

    def sizeHint(self) -> QSize:
        lay = self.layout()
        if lay is not None:
            sh = lay.sizeHint()
            return QSize(max(sh.width() + 4, 120), 38)
        return super().sizeHint()

    def minimumSizeHint(self) -> QSize:
        return self.sizeHint()


class FirstLoginPasswordDialog(QDialog):
    """Blocking modal shown when account still uses its default password (mustChangePassword=True)."""

    def __init__(self, api: ApiClient, sess: UserSession, parent=None):
        super().__init__(parent)
        self.api = api
        self.sess = sess
        self.wants_logout = False
        self.changed_ok = False
        self._force_closed = False
        self._min_len = 8

        self.setWindowTitle("Yêu cầu đổi mật khẩu lần đầu")
        self.setModal(True)
        self.setMinimumWidth(450)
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
            f"Bạn đang dùng mật khẩu mặc định. Vui lòng đổi sang mật khẩu mới "
            f"(tối thiểu {self._min_len} ký tự) để tiếp tục điểm danh."
        )
        b_lbl.setWordWrap(True)
        b_lbl.setStyleSheet("color: #92400E; font-size: 12px;")
        bl.addWidget(b_lbl)
        lay.addWidget(banner)

        f = QFormLayout()
        f.setSpacing(9)
        self.in_cur = QLineEdit()
        self.in_cur.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_cur.setPlaceholderText("Mật khẩu mặc định / hiện tại")
        _attach_password_eye(self.in_cur)

        self.in_new = QLineEdit()
        self.in_new.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new.setPlaceholderText(f"Tối thiểu {self._min_len} ký tự")
        _attach_password_eye(self.in_new)

        self.in_confirm = QLineEdit()
        self.in_confirm.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_confirm.setPlaceholderText("Nhập lại mật khẩu mới")
        _attach_password_eye(self.in_confirm)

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
        self.btn_logout = make_btn("Đăng xuất", "DangerBtn", self._choose_logout, icon_name="log-out")
        row.addWidget(self.btn_logout)
        row.addStretch()
        self.btn_save = make_btn("Đổi mật khẩu & Tiếp tục", "PrimaryBtn", self._submit, icon_name="key")
        row.addWidget(self.btn_save)
        lay.addLayout(row)

        self.in_cur.returnPressed.connect(self.in_new.setFocus)
        self.in_new.returnPressed.connect(self.in_confirm.setFocus)
        self.in_confirm.returnPressed.connect(self._submit)
        QTimer.singleShot(0, self.in_cur.setFocus)

    def force_dismiss(self) -> None:
        self._force_closed = True
        super().reject()

    def reject(self) -> None:
        if self.wants_logout or self.changed_ok or self._force_closed:
            super().reject()

    def _choose_logout(self) -> None:
        self.wants_logout = True
        super().reject()

    def _show_err(self, msg: str) -> None:
        self.lbl_err.setText(msg)
        self.err_box.show()

    def _submit(self) -> None:
        if not self.btn_save.isEnabled():
            return
        cur = self.in_cur.text()
        new_pw = self.in_new.text()
        confirm = self.in_confirm.text()
        if not cur or not new_pw or not confirm:
            self._show_err("Vui lòng nhập đầy đủ các trường mật khẩu.")
            return
        if len(new_pw.strip()) < self._min_len:
            self._show_err(f"Mật khẩu mới phải có ít nhất {self._min_len} ký tự.")
            return
        if new_pw != confirm:
            self._show_err("Mật khẩu xác nhận không khớp.")
            return
        if new_pw.strip() == cur.strip():
            self._show_err("Mật khẩu mới phải khác mật khẩu hiện tại.")
            return
        self.err_box.hide()
        self.btn_save.setEnabled(False)
        self.btn_save.setText("Đang cập nhật...")

        def _done(r) -> None:
            if sip.isdeleted(self):
                return
            self.btn_save.setEnabled(True)
            self.btn_save.setText("Đổi mật khẩu & Tiếp tục")
            if isinstance(r, ApiResult) and r.ok:
                self.sess.must_change_password = False
                self.changed_ok = True
                self.accept()
            else:
                msg = r.message if isinstance(r, ApiResult) else "Không thể đổi mật khẩu. Vui lòng thử lại."
                self._show_err(msg)

        run_async(lambda: self.api.change_password(cur, new_pw), _done, self, api=self.api)


class ChangePasswordDialog(QDialog):
    """Voluntary password change modal triggered from the top-bar user menu."""

    def __init__(self, api: ApiClient, parent=None):
        super().__init__(parent)
        self.api = api
        self._min_len = 8

        self.setWindowTitle("Đổi mật khẩu")
        self.setModal(True)
        self.setMinimumWidth(430)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(22, 20, 22, 20)
        lay.setSpacing(12)

        sub = QLabel("Nhập mật khẩu hiện tại và mật khẩu mới (tối thiểu 8 ký tự).")
        sub.setObjectName("Muted")
        sub.setWordWrap(True)
        lay.addWidget(sub)

        f = QFormLayout()
        f.setSpacing(9)
        self.in_cur = QLineEdit()
        self.in_cur.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_cur.setPlaceholderText("Nhập mật khẩu hiện tại")
        _attach_password_eye(self.in_cur)

        self.in_new = QLineEdit()
        self.in_new.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_new.setPlaceholderText("Mật khẩu mới (tối thiểu 8 ký tự)")
        _attach_password_eye(self.in_new)

        self.in_confirm = QLineEdit()
        self.in_confirm.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_confirm.setPlaceholderText("Nhập lại mật khẩu mới")
        _attach_password_eye(self.in_confirm)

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
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", self.reject))
        self.btn_save = make_btn("Lưu mật khẩu mới", "PrimaryBtn", self._submit, icon_name="key")
        row.addWidget(self.btn_save)
        lay.addLayout(row)

        self.in_cur.returnPressed.connect(self.in_new.setFocus)
        self.in_new.returnPressed.connect(self.in_confirm.setFocus)
        self.in_confirm.returnPressed.connect(self._submit)
        QTimer.singleShot(0, self.in_cur.setFocus)

    def _show_err(self, msg: str) -> None:
        self.lbl_err.setText(msg)
        self.err_box.show()

    def _submit(self) -> None:
        if not self.btn_save.isEnabled():
            return
        cur = self.in_cur.text()
        new_pw = self.in_new.text()
        confirm = self.in_confirm.text()
        if not cur or not new_pw or not confirm:
            self._show_err("Vui lòng nhập đầy đủ các trường mật khẩu.")
            return
        if len(new_pw.strip()) < self._min_len:
            self._show_err(f"Mật khẩu mới phải có ít nhất {self._min_len} ký tự.")
            return
        if new_pw != confirm:
            self._show_err("Mật khẩu xác nhận không khớp.")
            return
        if new_pw.strip() == cur.strip():
            self._show_err("Mật khẩu mới phải khác mật khẩu hiện tại.")
            return
        self.err_box.hide()
        self.btn_save.setEnabled(False)
        self.btn_save.setText("Đang lưu...")

        def _done(r) -> None:
            if sip.isdeleted(self):
                return
            self.btn_save.setEnabled(True)
            self.btn_save.setText("Lưu mật khẩu mới")
            if isinstance(r, ApiResult) and r.ok:
                self.accept()
            else:
                msg = r.message if isinstance(r, ApiResult) else "Không thể đổi mật khẩu. Vui lòng thử lại."
                self._show_err(msg)

        run_async(lambda: self.api.change_password(cur, new_pw), _done, self, api=self.api)


class LoginPage(QWidget):
    """Scrollable centered 440px Attendance Login card with student first-login guide & permission gate."""

    login_succeeded = pyqtSignal(object)

    def __init__(self, api: ApiClient, notice: str = "", parent: Optional[QWidget] = None):
        super().__init__(parent)
        self.api = api
        self.setStyleSheet("background-color: #F8FAFC;")

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)

        canvas = QWidget()
        canvas.setStyleSheet("background-color: #F8FAFC;")
        outer = QVBoxLayout(canvas)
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
        lay.setContentsMargins(32, 28, 32, 24)
        lay.setSpacing(12)

        # Brand Header (2x DPR scaled by height to preserve aspect ratio)
        head = QVBoxLayout()
        head.setSpacing(4)
        logo_pm = _load_logo_pixmap(48)
        if logo_pm is not None:
            img = QLabel()
            img.setPixmap(logo_pm)
            img.setAlignment(Qt.AlignmentFlag.AlignCenter)
            head.addWidget(img)
            head.addSpacing(4)

        title = QLabel("Điểm danh HCMUE")
        title.setAlignment(Qt.AlignmentFlag.AlignCenter)
        title.setStyleSheet("font-size: 18px; font-weight: 800; color: #1E3A5F;")
        sub = QLabel("Trường Đại học Sư phạm TP.HCM")
        sub.setAlignment(Qt.AlignmentFlag.AlignCenter)
        sub.setStyleSheet("font-size: 12px; color: #64748B;")
        head.addWidget(title)
        head.addWidget(sub)
        lay.addLayout(head)

        # Rose Error Alert Box
        self.err_box = QFrame()
        self.err_box.setObjectName("AlertError")
        el = QHBoxLayout(self.err_box)
        el.setContentsMargins(11, 9, 11, 9)
        el.setSpacing(8)
        el.addWidget(svg_label("alert-circle", color="#BE123C", size=16), 0, Qt.AlignmentFlag.AlignTop)
        self.lbl_err = QLabel(notice)
        self.lbl_err.setWordWrap(True)
        self.lbl_err.setStyleSheet("color: #BE123C; font-size: 12px; font-weight: 600;")
        el.addWidget(self.lbl_err, 1)
        self.err_box.setVisible(bool(notice))
        lay.addWidget(self.err_box)

        # Username Field with leading Lucide `user` icon
        u_col = QVBoxLayout()
        u_col.setSpacing(5)
        u_lbl = QLabel("Tên đăng nhập / MSSV")
        u_lbl.setStyleSheet("font-size: 12px; font-weight: 600; color: #334155;")
        self.in_user = QLineEdit(self.api.saved_username)
        self.in_user.setPlaceholderText("Nhập tên đăng nhập hoặc MSSV")
        self.in_user.setMinimumHeight(38)
        self.in_user.addAction(svg_icon("user", color="#94A3B8", size=15), QLineEdit.ActionPosition.LeadingPosition)
        u_col.addWidget(u_lbl)
        u_col.addWidget(self.in_user)
        lay.addLayout(u_col)

        # Password Field with leading Lucide `lock` icon + trailing eye toggle
        p_col = QVBoxLayout()
        p_col.setSpacing(5)
        p_lbl = QLabel("Mật khẩu")
        p_lbl.setStyleSheet("font-size: 12px; font-weight: 600; color: #334155;")
        self.in_pass = QLineEdit()
        self.in_pass.setPlaceholderText("Nhập mật khẩu")
        self.in_pass.setMinimumHeight(38)
        self.in_pass.setEchoMode(QLineEdit.EchoMode.Password)
        self.in_pass.addAction(svg_icon("lock", color="#94A3B8", size=15), QLineEdit.ActionPosition.LeadingPosition)
        _attach_password_eye(self.in_pass)
        p_col.addWidget(p_lbl)
        p_col.addWidget(self.in_pass)
        lay.addLayout(p_col)

        # Primary Login Button
        self.btn_login = make_btn("Đăng nhập", "PrimaryBtn", self._do_login)
        self.btn_login.setDefault(True)
        self.btn_login.setMinimumHeight(40)
        lay.addSpacing(2)
        lay.addWidget(self.btn_login)

        # Compact Light-Sky Student First-Login Guide Box
        self.info_box = QFrame()
        self.info_box.setObjectName("AlertInfo")
        il = QHBoxLayout(self.info_box)
        il.setContentsMargins(12, 10, 12, 10)
        il.setSpacing(9)
        il.addWidget(svg_label("info", color="#0369A1", size=16), 0, Qt.AlignmentFlag.AlignTop)

        info_text = QLabel(
            "<div style='font-weight:700;color:#0C4A6E;margin-bottom:3px;'>Đối với sinh viên đăng nhập lần đầu</div>"
            "<div style='color:#0369A1;line-height:1.45;'>"
            "<b>Tên đăng nhập:</b> Mã số sinh viên<br>"
            "<b>Mật khẩu:</b> Mã số sinh viên"
            "</div>"
        )
        info_text.setTextFormat(Qt.TextFormat.RichText)
        info_text.setWordWrap(True)
        info_text.setStyleSheet("font-size: 12px;")
        il.addWidget(info_text, 1)
        lay.addWidget(self.info_box)

        sep = QFrame()
        sep.setFixedHeight(1)
        sep.setStyleSheet("background: #E2E8F0;")
        lay.addSpacing(2)
        lay.addWidget(sep)

        foot = QLabel(f"Điểm danh HCMUE v{APP_VERSION} • © Copyright 2026 by Truong Minh Khiem")
        foot.setAlignment(Qt.AlignmentFlag.AlignCenter)
        foot.setStyleSheet("color: #64748B; font-size: 11px;")
        lay.addWidget(foot)

        outer.addWidget(card)
        scroll.setWidget(canvas)
        root.addWidget(scroll)

        self.in_user.returnPressed.connect(self.in_pass.setFocus)
        self.in_pass.returnPressed.connect(self._do_login)

        focus_target = self.in_pass if self.api.saved_username else self.in_user
        QTimer.singleShot(0, focus_target.setFocus)

    def show_error(self, message: str) -> None:
        self.lbl_err.setText(message)
        self.err_box.show()

    def clear_error(self) -> None:
        self.lbl_err.setText("")
        self.err_box.hide()

    def _do_login(self) -> None:
        if not self.btn_login.isEnabled():
            return
        u = self.in_user.text().strip()
        p = self.in_pass.text()
        if not u or not p:
            self.show_error("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.")
            return
        self.clear_error()
        self.btn_login.setEnabled(False)
        self.btn_login.setText("Đang đăng nhập...")

        def _after(pair) -> None:
            if sip.isdeleted(self) or sip.isdeleted(self.btn_login):
                return
            self.btn_login.setEnabled(True)
            self.btn_login.setText("Đăng nhập")
            if isinstance(pair, tuple) and len(pair) == 2:
                sess, msg = pair
            else:
                sess = None
                msg = pair.message if isinstance(pair, ApiResult) else "Đăng nhập thất bại. Vui lòng thử lại."
            if not isinstance(sess, UserSession):
                self.show_error(str(msg or "Tên đăng nhập hoặc mật khẩu không đúng."))
                return
            if not sess.can_manage_attendance:
                self.api.revoke_and_clear_session()
                self.show_error(UNAUTHORIZED_ATTENDANCE_MSG)
                return
            self.login_succeeded.emit(sess)

        run_async(lambda: self.api.login_unified(u, p), _after, self, api=self.api, guard_auth=False)


class MainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.api = ApiClient()
        self.setWindowTitle(WINDOW_TITLE)
        self.setMinimumSize(960, 620)
        self._clamp_initial_geometry()

        ico = resource_path(os.path.join("assets", "logo_hcmue.ico"))
        if os.path.exists(ico):
            self.setWindowIcon(QIcon(ico))

        app = QApplication.instance()
        if isinstance(app, QApplication) and not app.styleSheet():
            apply_light_theme(app)

        self._closing = False
        self._handling_expiry = False

        self.nfc_worker: Optional[NfcReaderWorker] = None
        self.nfc_override_cb: Optional[Callable[[str], None]] = None
        self.last_nfc_status = "Đang khởi tạo..."
        self.last_nfc_connected = False

        self.attendance_page: Optional[AttendancePage] = None
        self.conference_page: Optional[ConferencePage] = None
        self.mode_stack: Optional[QStackedWidget] = None
        self.btn_mode_att: Optional[QPushButton] = None
        self.btn_mode_conf: Optional[QPushButton] = None
        self._conf_loaded_once = False
        self.user_menu: Optional[QMenu] = None
        self._user_menu_btn: Optional[_UserMenuButton] = None

        self.api.events.session_expired.connect(self._on_session_expired)

        self._show_loading()
        run_async(self.api.restore_session, self._on_restore_done, self, api=self.api, guard_auth=False)

        try:
            from auto_updater import schedule_auto_update

            schedule_auto_update(self, self.api, app_key="nfc", delay_ms=2200)
        except Exception:
            pass

    def _clamp_initial_geometry(self) -> None:
        screen = QGuiApplication.primaryScreen()
        if screen is not None:
            avail = screen.availableGeometry()
            w = min(1360, max(960, avail.width() - 40))
            h = min(840, max(620, avail.height() - 48))
            self.resize(w, h)
            x = avail.x() + max(0, (avail.width() - w) // 2)
            y = avail.y() + max(0, (avail.height() - h) // 2)
            self.move(x, y)
        else:
            self.resize(1280, 780)

    def bring_to_front(self) -> None:
        """Bring existing window to foreground (used by Single-Instance IPC)."""
        if self._closing or sip.isdeleted(self):
            return
        self.setWindowState((self.windowState() & ~Qt.WindowState.WindowMinimized) | Qt.WindowState.WindowActive)
        self.show()
        self.raise_()
        self.activateWindow()

    def _start_nfc_worker(self) -> None:
        if self._closing or sip.isdeleted(self):
            return
        if self.nfc_worker is not None and not sip.isdeleted(self.nfc_worker):
            if self.nfc_worker.isRunning():
                return
            self._stop_nfc_worker()
        worker = NfcReaderWorker(parent=None)
        worker.uid_scanned.connect(self._dispatch_nfc_uid)
        worker.status_changed.connect(self._dispatch_nfc_status)
        worker.connected_changed.connect(self._dispatch_nfc_connected)
        self.nfc_worker = worker
        worker.start()

    def _stop_nfc_worker(self) -> None:
        worker = self.nfc_worker
        self.nfc_worker = None
        if worker is None or sip.isdeleted(worker):
            return
        for sig in (worker.uid_scanned, worker.status_changed, worker.connected_changed):
            try:
                sig.disconnect()
            except Exception:
                pass
        retire_thread(worker, wait_ms=1200)

    def shutdown_on_quit(self) -> None:
        if self._closing:
            return
        self._closing = True
        try:
            self.api.events.session_expired.disconnect(self._on_session_expired)
        except Exception:
            pass
        QThreadPool.globalInstance().clear()
        self._teardown_shell()

    def closeEvent(self, event) -> None:
        self.shutdown_on_quit()
        super().closeEvent(event)

    def _teardown_shell(self) -> None:
        if self.attendance_page is not None and not sip.isdeleted(self.attendance_page):
            try:
                self.attendance_page.cleanup()
            except Exception:
                pass
        if self.conference_page is not None and not sip.isdeleted(self.conference_page):
            try:
                self.conference_page.cleanup()
            except Exception:
                pass
        self._stop_nfc_worker()
        if self.user_menu is not None and not sip.isdeleted(self.user_menu):
            try:
                self.user_menu.close()
                self.user_menu.deleteLater()
            except Exception:
                pass
        self.attendance_page = None
        self.conference_page = None
        self.mode_stack = None
        self.btn_mode_att = None
        self.btn_mode_conf = None
        self._conf_loaded_once = False
        self.user_menu = None
        self._user_menu_btn = None
        self.nfc_override_cb = None
        self.last_nfc_status = "Đang khởi tạo..."
        self.last_nfc_connected = False

    def _on_session_expired(self, message: str) -> None:
        if self._closing or sip.isdeleted(self) or self._handling_expiry:
            return
        self._handling_expiry = True
        try:
            self.api.clear_cookies()
            for w in list(QApplication.topLevelWidgets()):
                if w is self or sip.isdeleted(w) or not w.isVisible():
                    continue
                if w.property("hcmue_keep_on_expiry"):
                    continue
                if isinstance(w, QMenu):
                    w.close()
                elif isinstance(w, QDialog):
                    if hasattr(w, "force_dismiss"):
                        w.force_dismiss()  # type: ignore[attr-defined]
                    else:
                        w.reject()
            self_ref = weakref.ref(self)
            QTimer.singleShot(
                0,
                lambda r=self_ref, msg=message: (
                    (w := r()) is not None and not sip.isdeleted(w) and w._finish_session_expired(msg)
                ),
            )
        finally:
            self._handling_expiry = False

    def _finish_session_expired(self, message: str) -> None:
        if self._closing or sip.isdeleted(self):
            return
        self._teardown_shell()
        self._build_login_view(notice=message)

    def _show_loading(self) -> None:
        w = QWidget()
        w.setStyleSheet("background-color: #F8FAFC;")
        lay = QVBoxLayout(w)
        lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.setSpacing(12)

        logo_pm = _load_logo_pixmap(56)
        if logo_pm is not None:
            img = QLabel()
            img.setPixmap(logo_pm)
            img.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(img)

        lbl = QLabel("Điểm danh HCMUE")
        lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lbl.setStyleSheet("font-size: 18px; font-weight: 800; color: #1E3A5F;")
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

    def _on_restore_done(self, sess) -> None:
        if self._closing or sip.isdeleted(self):
            return
        if isinstance(sess, UserSession):
            if not sess.can_manage_attendance:
                self.api.revoke_and_clear_session()
                self._build_login_view(notice=UNAUTHORIZED_ATTENDANCE_MSG)
                return
            self._build_main_shell()
        elif self.api.session is None:
            self._build_login_view()

    def _build_login_view(self, notice: str = "") -> None:
        if self._closing or sip.isdeleted(self):
            return
        self._teardown_shell()
        page = LoginPage(self.api, notice=notice)
        page.login_succeeded.connect(lambda _sess: self._build_main_shell())
        self.setCentralWidget(page)

    def _build_main_shell(self) -> None:
        if self._closing or sip.isdeleted(self):
            return
        sess = self.api.session
        if sess is None or not sess.can_manage_attendance:
            self.api.revoke_and_clear_session()
            self._build_login_view(notice=UNAUTHORIZED_ATTENDANCE_MSG if sess is not None else "")
            return

        self._teardown_shell()

        shell = QWidget()
        root_v = QVBoxLayout(shell)
        root_v.setContentsMargins(0, 0, 0, 0)
        root_v.setSpacing(0)

        # Sleek 56px Attendance Top Bar
        topbar = QFrame()
        topbar.setObjectName("AppTopBar")
        topbar.setFixedHeight(56)
        tb_lay = QHBoxLayout(topbar)
        tb_lay.setContentsMargins(16, 0, 16, 0)
        tb_lay.setSpacing(10)

        # Left Brand: 2x DPR HCMUE Logo (proportional height) + Title + Version Pill
        logo_pm = _load_logo_pixmap(30)
        if logo_pm is not None:
            logo_lbl = QLabel()
            logo_lbl.setPixmap(logo_pm)
            logo_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
            tb_lay.addWidget(logo_lbl)

        brand_title = QLabel("Điểm danh HCMUE")
        brand_title.setStyleSheet("font-size: 15px; font-weight: 800; color: #1E3A5F;")
        tb_lay.addWidget(brand_title)

        ver_pill = QLabel(f"v{APP_VERSION}")
        ver_pill.setObjectName("VersionPill")
        tb_lay.addWidget(ver_pill)

        # Mode Switcher: Buổi điểm danh | Hội nghị
        nav_sep = QFrame()
        nav_sep.setFixedSize(1, 22)
        nav_sep.setStyleSheet("background-color: #E2E8F0;")
        tb_lay.addWidget(nav_sep)

        self.btn_mode_att = make_btn("Buổi điểm danh", "PillBtn", lambda: self._switch_mode(0), icon_name="calendar-check")
        self.btn_mode_conf = make_btn("Hội nghị", "PillBtn", lambda: self._switch_mode(1), icon_name="users")
        self.btn_mode_att.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.btn_mode_conf.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        tb_lay.addWidget(self.btn_mode_att)
        tb_lay.addWidget(self.btn_mode_conf)

        tb_lay.addStretch()

        # Right: Clean User Menu Button (#UserMenuBtn)
        user_btn = _UserMenuButton()
        ub_lay = QHBoxLayout(user_btn)
        ub_lay.setContentsMargins(6, 4, 10, 4)
        ub_lay.setSpacing(8)

        avatar = QFrame()
        avatar.setFixedSize(28, 28)
        avatar.setStyleSheet("background-color: #E0F2FE; border: none; border-radius: 14px;")
        avatar.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        av_lay = QVBoxLayout(avatar)
        av_lay.setContentsMargins(0, 0, 0, 0)
        av_lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        av_ico = svg_label("shield-check" if sess.is_real_admin else "user", color="#1E3A5F", size=14)
        av_ico.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        av_lay.addWidget(av_ico)
        ub_lay.addWidget(avatar)

        name_lbl = QLabel(sess.full_name)
        name_lbl.setStyleSheet("font-size: 12px; font-weight: 700; color: #0F172A;")
        name_lbl.setMaximumWidth(220)
        name_lbl.setToolTip(sess.full_name)
        name_lbl.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        ub_lay.addWidget(name_lbl)

        role_bg, role_fg = ("#E0F2FE", "#1E3A5F") if sess.is_real_admin else ("#F1F5F9", "#334155")
        role_badge = make_badge(_role_badge_text(sess), role_bg, role_fg)
        role_badge.setMaximumWidth(160)
        role_badge.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        ub_lay.addWidget(role_badge)

        chev_lbl = svg_label("chevron-down", color="#64748B", size=14)
        chev_lbl.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        ub_lay.addWidget(chev_lbl)

        self._user_menu_btn = user_btn
        self.user_menu = self._build_user_menu()
        user_btn.clicked.connect(self._open_user_menu)
        tb_lay.addWidget(user_btn)

        root_v.addWidget(topbar)

        # Body (100% width & height): Stacked AttendancePage & ConferencePage
        self.mode_stack = QStackedWidget()
        self.attendance_page = AttendancePage(self.api, self)
        self.attendance_page.on_nfc_status(self.last_nfc_status)
        self.attendance_page.on_nfc_connected(self.last_nfc_connected)
        self.conference_page = ConferencePage(self.api, self)
        self.conference_page.on_nfc_status(self.last_nfc_status)
        self.conference_page.on_nfc_connected(self.last_nfc_connected)
        self.mode_stack.addWidget(self.attendance_page)
        self.mode_stack.addWidget(self.conference_page)
        root_v.addWidget(self.mode_stack, 1)
        self._sync_mode_buttons(0)

        self.setCentralWidget(shell)

        if sess.must_change_password:
            gen = self.api.auth_generation
            self_ref = weakref.ref(self)
            QTimer.singleShot(
                150,
                lambda r=self_ref, g=gen: (
                    (w := r()) is not None and not sip.isdeleted(w) and w._enforce_first_login_password(g)
                ),
            )
        else:
            self._start_nfc_worker()
            self.attendance_page.refresh()

    def _build_user_menu(self) -> QMenu:
        menu = QMenu(self)
        act_pw = menu.addAction(svg_icon("key", color="#334155", size=14), "Đổi mật khẩu")
        act_pw.triggered.connect(self._open_change_password_dialog)

        act_upd = menu.addAction(svg_icon("refresh-cw", color="#334155", size=14), "Kiểm tra cập nhật")
        act_upd.triggered.connect(self._check_updates_manual)

        menu.addSeparator()

        act_out = menu.addAction(svg_icon("log-out", color="#BE123C", size=14), "Đăng xuất")
        act_out.triggered.connect(self._do_logout)
        return menu

    def _open_user_menu(self) -> None:
        if self.user_menu is None or self._user_menu_btn is None or sip.isdeleted(self._user_menu_btn):
            return
        btn = self._user_menu_btn
        menu_w = max(self.user_menu.sizeHint().width(), btn.width())
        self.user_menu.setMinimumWidth(menu_w)
        anchor = btn.mapToGlobal(QPoint(btn.width() - menu_w, btn.height() + 4))
        self.user_menu.exec(anchor)

    def _open_change_password_dialog(self) -> None:
        if self._closing or sip.isdeleted(self) or not self.api.session:
            return
        dlg = ChangePasswordDialog(self.api, self)
        try:
            accepted = dlg.exec() == QDialog.DialogCode.Accepted
        finally:
            dlg.deleteLater()
        if accepted and not self._closing and not sip.isdeleted(self) and self.api.session:
            show_toast(self, "Đã đổi mật khẩu thành công!", "success")

    def _check_updates_manual(self) -> None:
        if self._closing or sip.isdeleted(self):
            return
        try:
            from auto_updater import check_for_updates

            check_for_updates(self, self.api, silent=False)
        except Exception:
            show_toast(self, "Không thể khởi chạy trình kiểm tra cập nhật.", "error")

    def _enforce_first_login_password(self, expected_gen: Optional[int] = None) -> None:
        if self._closing or sip.isdeleted(self):
            return
        if expected_gen is not None and self.api.auth_generation != expected_gen:
            return
        sess = self.api.session
        if not sess or not sess.must_change_password:
            return
        dlg = FirstLoginPasswordDialog(self.api, sess, self)
        try:
            dlg.exec()
            wants_logout = dlg.wants_logout
            changed_ok = dlg.changed_ok
        finally:
            dlg.deleteLater()
        if self._closing or sip.isdeleted(self):
            return
        if expected_gen is not None and self.api.auth_generation != expected_gen:
            return
        if wants_logout:
            self.api.revoke_and_clear_session()
            self._build_login_view()
        elif changed_ok and self.api.session:
            self._start_nfc_worker()
            if self.attendance_page is not None and not sip.isdeleted(self.attendance_page):
                self.attendance_page.refresh()
            show_toast(self, "Đã đổi mật khẩu lần đầu thành công!", "success")

    def _sync_mode_buttons(self, idx: int) -> None:
        if self.btn_mode_att is not None and not sip.isdeleted(self.btn_mode_att):
            self.btn_mode_att.setProperty("active", idx == 0)
            self.btn_mode_att.style().unpolish(self.btn_mode_att)
            self.btn_mode_att.style().polish(self.btn_mode_att)
        if self.btn_mode_conf is not None and not sip.isdeleted(self.btn_mode_conf):
            self.btn_mode_conf.setProperty("active", idx == 1)
            self.btn_mode_conf.style().unpolish(self.btn_mode_conf)
            self.btn_mode_conf.style().polish(self.btn_mode_conf)

    def _switch_mode(self, idx: int) -> None:
        if self.mode_stack is None or sip.isdeleted(self.mode_stack):
            return
        self.mode_stack.setCurrentIndex(idx)
        self._sync_mode_buttons(idx)
        if idx == 1 and not self._conf_loaded_once and self.conference_page is not None:
            self._conf_loaded_once = True
            self.conference_page.refresh()

    def set_nfc_override(self, cb: Optional[Callable[[str], None]]) -> None:
        self.nfc_override_cb = cb

    def _dispatch_nfc_uid(self, uid: str) -> None:
        if self._closing or sip.isdeleted(self):
            return
        if self.nfc_override_cb:
            self.nfc_override_cb(uid)
            return
        if QApplication.activeModalWidget() is not None:
            return
        cur = self.mode_stack.currentWidget() if (self.mode_stack is not None and not sip.isdeleted(self.mode_stack)) else self.attendance_page
        if cur is not None and not sip.isdeleted(cur) and cur.isVisible() and hasattr(cur, "on_nfc_uid"):
            cur.on_nfc_uid(uid)  # type: ignore[attr-defined]

    def _dispatch_nfc_status(self, msg: str) -> None:
        if self._closing or sip.isdeleted(self):
            return
        self.last_nfc_status = msg
        for page in (self.attendance_page, self.conference_page):
            if page is not None and not sip.isdeleted(page):
                page.on_nfc_status(msg)

    def _dispatch_nfc_connected(self, connected: bool) -> None:
        if self._closing or sip.isdeleted(self):
            return
        self.last_nfc_connected = connected
        for page in (self.attendance_page, self.conference_page):
            if page is not None and not sip.isdeleted(page):
                page.on_nfc_connected(connected)

    def _do_logout(self) -> None:
        if self._closing or sip.isdeleted(self):
            return
        if not confirm_dialog(
            self,
            "Đăng xuất",
            "Bạn muốn đăng xuất khỏi ứng dụng Điểm danh HCMUE?",
            confirm_label="Đăng xuất",
            cancel_label="Hủy",
            destructive=True,
        ):
            return
        if self._closing or sip.isdeleted(self) or not self.api.session:
            return
        if self._user_menu_btn is not None and not sip.isdeleted(self._user_menu_btn):
            self._user_menu_btn.setEnabled(False)
        self.api.revoke_and_clear_session()
        self._build_login_view()
