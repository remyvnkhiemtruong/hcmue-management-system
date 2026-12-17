"""100% Light-Mode Only Design System, QSS, Global Light Titlebar, Vietnamese Dialogs, and Floating Toasts."""

from __future__ import annotations

import ctypes
import os
import sys
from typing import Callable, Optional

from PyQt6 import sip
from PyQt6.QtCore import QEvent, QObject, QSize, Qt, QTimer
from PyQt6.QtGui import QColor, QIcon, QPalette
from PyQt6.QtWidgets import (
    QAbstractItemView,
    QApplication,
    QDialog,
    QFrame,
    QGraphicsDropShadowEffect,
    QHBoxLayout,
    QLabel,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QSizePolicy,
    QTableWidget,
    QVBoxLayout,
    QWidget,
)

from .api import resource_path
from .icons import svg_icon, svg_label

# Brand & Neutral Light Tokens (Tailwind Slate + HCMUE Navy)
BG_PAGE = "#F8FAFC"
BG_SURFACE = "#FFFFFF"
BG_SUBTLE = "#F1F5F9"
BORDER = "#E2E8F0"
BORDER_STRONG = "#CBD5E1"
TEXT_PRIMARY = "#0F172A"
TEXT_SECONDARY = "#334155"
TEXT_MUTED = "#64748B"
NAVY = "#1E3A5F"
NAVY_HOVER = "#162D4A"
NAVY_SOFT = "#E0F2FE"

_dwm_fn = None
if sys.platform == "win32":
    try:
        from ctypes import wintypes

        _dwm_fn = ctypes.windll.dwmapi.DwmSetWindowAttribute
        _dwm_fn.argtypes = [wintypes.HWND, wintypes.DWORD, wintypes.LPCVOID, wintypes.DWORD]
        _dwm_fn.restype = ctypes.c_long
    except Exception:
        _dwm_fn = None


def force_light_titlebar(widget: QWidget) -> None:
    """Force Windows 10/11 Light title bar on any top-level window/dialog regardless of OS dark mode."""
    if _dwm_fn is None or sip.isdeleted(widget) or not widget.isWindow():
        return
    try:
        hwnd = int(widget.winId())
        if not hwnd:
            return
        light_val = ctypes.c_int(0)
        res = _dwm_fn(hwnd, 20, ctypes.byref(light_val), ctypes.sizeof(light_val))
        if res != 0:
            _dwm_fn(hwnd, 19, ctypes.byref(light_val), ctypes.sizeof(light_val))
    except Exception:
        pass


class _LightTitleBarFilter(QObject):
    """App-level filter ensuring every QDialog, QMessageBox, and QProgressDialog gets a Light title bar."""

    def eventFilter(self, obj, event):
        if event.type() == QEvent.Type.Show and isinstance(obj, QWidget) and obj.isWindow():
            force_light_titlebar(obj)
        return False


def build_light_qss() -> str:
    check_svg = resource_path(os.path.join("assets", "check_white.svg")).replace("\\", "/")
    check_img_css = f'image: url("{check_svg}");' if os.path.exists(check_svg) else ""
    chevron_svg = resource_path(os.path.join("assets", "chevron_down.svg")).replace("\\", "/")
    chevron_css = (
        f'image: url("{chevron_svg}"); width: 12px; height: 12px; border: none;'
        if os.path.exists(chevron_svg)
        else "width: 0px; height: 0px; border-left: 4px solid transparent; border-right: 4px solid transparent; border-top: 5px solid #64748B;"
    )
    return f"""
    QMainWindow, QDialog {{
        background-color: {BG_PAGE};
        color: {TEXT_PRIMARY};
        font-family: "Segoe UI", "Inter", "Helvetica Neue", Arial, sans-serif;
        font-size: 13px;
    }}
    QWidget {{
        color: {TEXT_PRIMARY};
        font-family: "Segoe UI", "Inter", "Helvetica Neue", Arial, sans-serif;
    }}
    QLabel {{
        background: transparent;
    }}

    /* Attendance Top Bar Chrome */
    QFrame#AppTopBar {{
        background-color: {BG_SURFACE};
        border-bottom: 1px solid {BORDER};
    }}
    QLabel#VersionPill {{
        background-color: {BG_SUBTLE};
        color: #475569;
        border: 1px solid {BORDER};
        border-radius: 10px;
        padding: 2px 9px;
        font-size: 11px;
        font-weight: 600;
    }}
    QPushButton#UserMenuBtn {{
        text-align: left;
        padding: 4px 10px 4px 6px;
        border-radius: 10px;
        border: 1px solid {BORDER};
        background-color: {BG_SURFACE};
        color: {TEXT_PRIMARY};
    }}
    QPushButton#UserMenuBtn:hover {{
        background-color: {BG_PAGE};
        border-color: {BORDER_STRONG};
    }}
    QPushButton#UserMenuBtn:pressed {{
        background-color: {BG_SUBTLE};
    }}
    QPushButton#UserMenuBtn:disabled {{
        background-color: {BG_SUBTLE};
        border-color: {BORDER};
        color: #64748B;
    }}

    /* Cards & Alerts */
    QFrame#Card {{
        background-color: {BG_SURFACE};
        border: 1px solid {BORDER};
        border-radius: 12px;
    }}
    QFrame#SoftCard {{
        background-color: {BG_PAGE};
        border: 1px solid {BORDER};
        border-radius: 10px;
    }}
    QFrame#LoginCard {{
        background-color: {BG_SURFACE};
        border: 1px solid {BORDER};
        border-radius: 14px;
    }}
    QFrame#AlertError {{
        background-color: #FFF1F2;
        border: 1px solid #FECDD3;
        border-radius: 9px;
    }}
    QFrame#AlertWarning {{
        background-color: #FFFBEB;
        border: 1px solid #FDE68A;
        border-radius: 9px;
    }}
    QFrame#AlertInfo {{
        background-color: #F0F9FF;
        border: 1px solid #BAE6FD;
        border-radius: 9px;
    }}

    /* Typography */
    QLabel#PageTitle {{
        font-size: 18px;
        font-weight: 700;
        color: {TEXT_PRIMARY};
    }}
    QLabel#SectionTitle {{
        font-size: 13px;
        font-weight: 700;
        color: {TEXT_PRIMARY};
    }}
    QLabel#Muted {{
        color: {TEXT_MUTED};
        font-size: 12px;
    }}

    /* Primary & Utility Buttons */
    QPushButton#PrimaryBtn {{
        background-color: {NAVY};
        color: #FFFFFF;
        border: 1px solid {NAVY};
        border-radius: 8px;
        padding: 7px 14px;
        font-weight: 600;
        font-size: 12px;
        min-height: 18px;
    }}
    QPushButton#PrimaryBtn:hover {{
        background-color: {NAVY_HOVER};
        border-color: {NAVY_HOVER};
    }}
    QPushButton#PrimaryBtn:pressed {{
        background-color: #10233B;
    }}
    QPushButton#PrimaryBtn:disabled {{
        background-color: #E2E8F0;
        border-color: #CBD5E1;
        color: #475569;
    }}

    QPushButton#OutlineBtn {{
        background-color: {BG_SURFACE};
        color: {TEXT_SECONDARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 8px;
        padding: 7px 12px;
        font-weight: 600;
        font-size: 12px;
        min-height: 18px;
    }}
    QPushButton#OutlineBtn:hover {{
        background-color: {BG_PAGE};
        border-color: #94A3B8;
        color: {TEXT_PRIMARY};
    }}
    QPushButton#OutlineBtn:disabled {{
        background-color: {BG_SUBTLE};
        border-color: {BORDER};
        color: #64748B;
    }}

    QPushButton#DangerBtn {{
        background-color: #FFF1F2;
        color: #BE123C;
        border: 1px solid #FECDD3;
        border-radius: 8px;
        padding: 7px 12px;
        font-weight: 600;
        font-size: 12px;
        min-height: 18px;
    }}
    QPushButton#DangerBtn:hover {{
        background-color: #E11D48;
        border-color: #E11D48;
        color: #FFFFFF;
    }}
    QPushButton#DangerBtn:disabled {{
        background-color: {BG_SUBTLE};
        border-color: {BORDER};
        color: #64748B;
    }}

    QPushButton#SuccessBtn {{
        background-color: #ECFDF5;
        color: #047857;
        border: 1px solid #A7F3D0;
        border-radius: 8px;
        padding: 7px 12px;
        font-weight: 600;
        font-size: 12px;
        min-height: 18px;
    }}
    QPushButton#SuccessBtn:hover {{
        background-color: #047857;
        border-color: #047857;
        color: #FFFFFF;
    }}
    QPushButton#SuccessBtn:disabled {{
        background-color: {BG_SUBTLE};
        border-color: {BORDER};
        color: #64748B;
    }}

    /* Compact Table Action Buttons */
    QPushButton#TableBtn {{
        background-color: {BG_SURFACE};
        color: {TEXT_SECONDARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 6px;
        padding: 3px 9px;
        font-weight: 600;
        font-size: 11px;
        min-height: 20px;
    }}
    QPushButton#TableBtn:hover {{
        background-color: {BG_SUBTLE};
        color: {TEXT_PRIMARY};
    }}
    QPushButton#TableBtn:disabled {{
        background-color: {BG_PAGE};
        color: #64748B;
        border-color: {BORDER};
    }}
    QPushButton#TableDangerBtn {{
        background-color: #FFF1F2;
        color: #BE123C;
        border: 1px solid #FECDD3;
        border-radius: 6px;
        padding: 3px 9px;
        font-weight: 600;
        font-size: 11px;
        min-height: 20px;
    }}
    QPushButton#TableDangerBtn:hover {{
        background-color: #E11D48;
        border-color: #E11D48;
        color: #FFFFFF;
    }}
    QPushButton#TableDangerBtn:disabled {{
        background-color: {BG_PAGE};
        color: #64748B;
        border-color: {BORDER};
    }}
    QPushButton#TableSuccessBtn {{
        background-color: #ECFDF5;
        color: #047857;
        border: 1px solid #A7F3D0;
        border-radius: 6px;
        padding: 3px 9px;
        font-weight: 600;
        font-size: 11px;
        min-height: 20px;
    }}
    QPushButton#TableSuccessBtn:hover {{
        background-color: #047857;
        border-color: #047857;
        color: #FFFFFF;
    }}
    QPushButton#TableSuccessBtn:disabled {{
        background-color: {BG_PAGE};
        color: #64748B;
        border-color: {BORDER};
    }}

    QPushButton#PillBtn {{
        background-color: {BG_SURFACE};
        color: {TEXT_SECONDARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 14px;
        padding: 5px 12px;
        font-weight: 600;
        font-size: 12px;
    }}
    QPushButton#PillBtn:hover {{
        background-color: {BG_SUBTLE};
        color: {TEXT_PRIMARY};
    }}
    QPushButton#PillBtn[active="true"] {{
        background-color: {NAVY};
        color: #FFFFFF;
        border-color: {NAVY};
    }}
    QPushButton#PillBtn:disabled {{
        background-color: {BG_SUBTLE};
        color: #64748B;
        border-color: {BORDER};
    }}

    /* Form Controls */
    QLineEdit, QPlainTextEdit, QComboBox {{
        background-color: {BG_SURFACE};
        color: {TEXT_PRIMARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 13px;
        min-height: 20px;
    }}
    QLineEdit:focus, QPlainTextEdit:focus, QComboBox:focus {{
        border: 2px solid {NAVY};
        background-color: {BG_SURFACE};
    }}
    QLineEdit:read-only {{
        background-color: {BG_PAGE};
        color: {TEXT_MUTED};
    }}
    QLineEdit:disabled, QPlainTextEdit:disabled, QComboBox:disabled {{
        background-color: {BG_SUBTLE};
        color: #64748B;
        border-color: {BORDER};
    }}

    /* ComboBox Dropdown & Popup */
    QComboBox {{
        padding-right: 6px;
    }}
    QComboBox::drop-down {{
        subcontrol-origin: border;
        subcontrol-position: top right;
        width: 24px;
        border-left: 1px solid {BORDER};
        border-top-right-radius: 8px;
        border-bottom-right-radius: 8px;
        background-color: {BG_PAGE};
    }}
    QComboBox::down-arrow {{
        {chevron_css}
    }}
    QComboBox QAbstractItemView {{
        background-color: {BG_SURFACE};
        color: {TEXT_PRIMARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 8px;
        padding: 4px;
        outline: none;
        selection-background-color: {NAVY_SOFT};
        selection-color: {NAVY};
    }}
    QComboBox QAbstractItemView::item {{
        padding: 6px 10px;
        border-radius: 5px;
        min-height: 22px;
    }}

    /* CheckBox */
    QCheckBox {{
        spacing: 7px;
        color: {TEXT_PRIMARY};
        font-size: 12px;
        background: transparent;
    }}
    QCheckBox::indicator {{
        width: 16px;
        height: 16px;
        border-radius: 4px;
        border: 1px solid {BORDER_STRONG};
        background-color: {BG_SURFACE};
    }}
    QCheckBox::indicator:hover {{
        border-color: {NAVY};
    }}
    QCheckBox::indicator:checked {{
        background-color: {NAVY};
        border-color: {NAVY};
        {check_img_css}
    }}
    QCheckBox::indicator:disabled {{
        background-color: {BG_SUBTLE};
        border-color: {BORDER};
    }}

    /* Tables */
    QTableWidget {{
        background-color: {BG_SURFACE};
        alternate-background-color: #FAFCFF;
        gridline-color: #F1F5F9;
        border: 1px solid {BORDER};
        border-radius: 10px;
        selection-background-color: #EFF6FF;
        selection-color: {TEXT_PRIMARY};
        outline: none;
    }}
    QTableWidget::item {{
        padding: 2px 6px;
        border-bottom: 1px solid #F1F5F9;
    }}
    QTableWidget::item:selected {{
        background-color: #EFF6FF;
        color: {TEXT_PRIMARY};
    }}
    QHeaderView::section {{
        background-color: {BG_PAGE};
        color: {TEXT_MUTED};
        font-weight: 700;
        font-size: 11px;
        padding: 8px 8px;
        border: none;
        border-bottom: 1px solid {BORDER};
        text-transform: uppercase;
    }}

    /* Tabs */
    QTabWidget::pane {{
        border: none;
        background: transparent;
    }}
    QTabBar {{
        border-bottom: 1px solid {BORDER};
    }}
    QTabBar::tab {{
        background: transparent;
        color: {TEXT_MUTED};
        padding: 8px 14px;
        font-weight: 600;
        font-size: 12px;
        border-bottom: 2px solid transparent;
    }}
    QTabBar::tab:hover {{
        color: {TEXT_PRIMARY};
    }}
    QTabBar::tab:selected {{
        color: {NAVY};
        border-bottom: 2px solid {NAVY};
    }}

    /* Menus, Tooltips, MessageBox */
    QMenu {{
        background-color: {BG_SURFACE};
        color: {TEXT_PRIMARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 10px;
        padding: 5px;
    }}
    QMenu::item {{
        padding: 7px 14px;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 500;
    }}
    QMenu::item:selected {{
        background-color: {BG_SUBTLE};
        color: {NAVY};
    }}
    QMenu::item:disabled {{
        color: #94A3B8;
        background: transparent;
    }}
    QMenu::separator {{
        height: 1px;
        background: {BORDER};
        margin: 4px 8px;
    }}
    QToolTip {{
        background-color: {TEXT_PRIMARY};
        color: #FFFFFF;
        border: none;
        border-radius: 6px;
        padding: 5px 9px;
        font-size: 11px;
    }}
    QMessageBox {{
        background-color: {BG_SURFACE};
    }}
    QMessageBox QLabel {{
        color: {TEXT_PRIMARY};
        font-size: 13px;
    }}
    QMessageBox QPushButton {{
        background-color: {BG_SURFACE};
        color: {TEXT_PRIMARY};
        border: 1px solid {BORDER_STRONG};
        border-radius: 7px;
        padding: 6px 14px;
        font-weight: 600;
        min-width: 76px;
    }}
    QMessageBox QPushButton:hover {{
        background-color: {BG_SUBTLE};
    }}

    /* High-specificity keyboard focus ring across all button variants */
    QPushButton:focus,
    QPushButton#PrimaryBtn:focus,
    QPushButton#OutlineBtn:focus,
    QPushButton#DangerBtn:focus,
    QPushButton#SuccessBtn:focus,
    QPushButton#UserMenuBtn:focus,
    QPushButton#PillBtn:focus,
    QPushButton#TableBtn:focus,
    QPushButton#TableDangerBtn:focus,
    QPushButton#TableSuccessBtn:focus,
    QMessageBox QPushButton:focus {{
        outline: none;
        border: 2px solid #2563EB;
    }}

    /* Scrollbars without stepper arrows */
    QScrollArea {{
        border: none;
        background: transparent;
    }}
    QScrollBar:vertical {{
        width: 8px;
        background: transparent;
        margin: 2px;
    }}
    QScrollBar::handle:vertical {{
        background: #CBD5E1;
        border-radius: 4px;
        min-height: 32px;
    }}
    QScrollBar::handle:vertical:hover {{
        background: #94A3B8;
    }}
    QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical,
    QScrollBar::add-page:vertical, QScrollBar::sub-page:vertical {{
        height: 0px;
        background: transparent;
    }}
    QScrollBar:horizontal {{
        height: 8px;
        background: transparent;
        margin: 2px;
    }}
    QScrollBar::handle:horizontal {{
        background: #CBD5E1;
        border-radius: 4px;
        min-width: 32px;
    }}
    QScrollBar::handle:horizontal:hover {{
        background: #94A3B8;
    }}
    QScrollBar::add-line:horizontal, QScrollBar::sub-line:horizontal,
    QScrollBar::add-page:horizontal, QScrollBar::sub-page:horizontal {{
        width: 0px;
        background: transparent;
    }}
    """


def apply_light_theme(app: QApplication) -> None:
    """Force 100% Light Mode across Qt Fusion, Qt6 ColorScheme, complete QPalette, Light titlebars, icon, and QSS."""
    app.setStyle("Fusion")

    if hasattr(app, "styleHints"):
        hints = app.styleHints()
        if hints is not None and hasattr(hints, "setColorScheme"):
            try:
                hints.setColorScheme(Qt.ColorScheme.Light)
            except Exception:
                pass

    pal = QPalette()
    bg_page = QColor(BG_PAGE)
    bg_surface = QColor(BG_SURFACE)
    bg_subtle = QColor(BG_SUBTLE)
    border_c = QColor(BORDER)
    border_strong = QColor(BORDER_STRONG)
    text_pri = QColor(TEXT_PRIMARY)
    text_muted = QColor(TEXT_MUTED)
    text_disabled = QColor("#94A3B8")
    navy = QColor(NAVY)
    white = QColor("#FFFFFF")
    has_accent = hasattr(QPalette.ColorRole, "Accent")

    for group in (QPalette.ColorGroup.Active, QPalette.ColorGroup.Inactive):
        pal.setColor(group, QPalette.ColorRole.Window, bg_page)
        pal.setColor(group, QPalette.ColorRole.WindowText, text_pri)
        pal.setColor(group, QPalette.ColorRole.Base, bg_surface)
        pal.setColor(group, QPalette.ColorRole.AlternateBase, bg_page)
        pal.setColor(group, QPalette.ColorRole.ToolTipBase, text_pri)
        pal.setColor(group, QPalette.ColorRole.ToolTipText, white)
        pal.setColor(group, QPalette.ColorRole.Text, text_pri)
        pal.setColor(group, QPalette.ColorRole.Button, bg_surface)
        pal.setColor(group, QPalette.ColorRole.ButtonText, text_pri)
        pal.setColor(group, QPalette.ColorRole.BrightText, white)
        pal.setColor(group, QPalette.ColorRole.Light, white)
        pal.setColor(group, QPalette.ColorRole.Midlight, bg_subtle)
        pal.setColor(group, QPalette.ColorRole.Mid, border_c)
        pal.setColor(group, QPalette.ColorRole.Dark, border_strong)
        pal.setColor(group, QPalette.ColorRole.Shadow, QColor("#94A3B8"))
        pal.setColor(group, QPalette.ColorRole.Highlight, navy)
        pal.setColor(group, QPalette.ColorRole.HighlightedText, white)
        pal.setColor(group, QPalette.ColorRole.Link, navy)
        pal.setColor(group, QPalette.ColorRole.LinkVisited, QColor("#1D4ED8"))
        pal.setColor(group, QPalette.ColorRole.PlaceholderText, text_muted)
        if has_accent:
            pal.setColor(group, QPalette.ColorRole.Accent, navy)

    dis = QPalette.ColorGroup.Disabled
    pal.setColor(dis, QPalette.ColorRole.Window, bg_page)
    pal.setColor(dis, QPalette.ColorRole.WindowText, text_disabled)
    pal.setColor(dis, QPalette.ColorRole.Base, bg_subtle)
    pal.setColor(dis, QPalette.ColorRole.AlternateBase, bg_page)
    pal.setColor(dis, QPalette.ColorRole.Text, text_disabled)
    pal.setColor(dis, QPalette.ColorRole.Button, bg_subtle)
    pal.setColor(dis, QPalette.ColorRole.ButtonText, text_muted)
    pal.setColor(dis, QPalette.ColorRole.Light, white)
    pal.setColor(dis, QPalette.ColorRole.Midlight, bg_subtle)
    pal.setColor(dis, QPalette.ColorRole.Mid, border_c)
    pal.setColor(dis, QPalette.ColorRole.Dark, border_strong)
    pal.setColor(dis, QPalette.ColorRole.Shadow, border_strong)
    pal.setColor(dis, QPalette.ColorRole.Highlight, border_strong)
    pal.setColor(dis, QPalette.ColorRole.HighlightedText, text_muted)
    pal.setColor(dis, QPalette.ColorRole.PlaceholderText, text_disabled)
    if has_accent:
        pal.setColor(dis, QPalette.ColorRole.Accent, border_strong)

    app.setPalette(pal)

    ico = resource_path(os.path.join("assets", "logo_hcmue.ico"))
    if os.path.exists(ico):
        app.setWindowIcon(QIcon(ico))

    app.setStyleSheet(build_light_qss())

    if not getattr(app, "_hcmue_light_titlebar_filter", None):
        flt = _LightTitleBarFilter(app)
        app.installEventFilter(flt)
        setattr(app, "_hcmue_light_titlebar_filter", flt)


def make_card(pad: int = 16, soft: bool = False) -> tuple[QFrame, QVBoxLayout]:
    frame = QFrame()
    frame.setObjectName("SoftCard" if soft else "Card")
    lay = QVBoxLayout(frame)
    lay.setContentsMargins(pad, pad, pad, pad)
    lay.setSpacing(10)
    return frame, lay


def make_kpi_card(
    label: str,
    value: str,
    sub: str = "",
    value_color: str = NAVY,
    icon_name: Optional[str] = None,
) -> QFrame:
    card = QFrame()
    card.setObjectName("Card")

    outer = QHBoxLayout(card)
    outer.setContentsMargins(14, 11, 14, 11)
    outer.setSpacing(10)

    col = QVBoxLayout()
    col.setSpacing(2)

    lbl = QLabel(label)
    lbl.setStyleSheet("color: #64748B; font-size: 12px; font-weight: 500;")
    val = QLabel(value)
    val.setStyleSheet(f"font-size: 20px; font-weight: 700; color: {value_color};")
    val.setWordWrap(True)
    sub_lbl = QLabel(sub)
    sub_lbl.setStyleSheet("color: #64748B; font-size: 11px;")
    sub_lbl.setVisible(bool(sub))

    col.addWidget(lbl)
    col.addWidget(val)
    col.addWidget(sub_lbl)
    col.addStretch()
    outer.addLayout(col, 1)

    if icon_name:
        tile = QFrame()
        tile.setFixedSize(34, 34)
        tile.setStyleSheet("background-color: #F1F5F9; border: none; border-radius: 9px;")
        tl = QVBoxLayout(tile)
        tl.setContentsMargins(0, 0, 0, 0)
        tl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        tl.addWidget(svg_label(icon_name, color="#475569", size=16))
        outer.addWidget(tile, 0, Qt.AlignmentFlag.AlignTop)

    card._title_label = lbl  # type: ignore[attr-defined]
    card._value_label = val  # type: ignore[attr-defined]
    card._sub_label = sub_lbl  # type: ignore[attr-defined]
    return card


def make_badge(text: str, bg: str = "#E0F2FE", fg: str = NAVY) -> QLabel:
    lbl = QLabel(text)
    lbl.setStyleSheet(
        f"background-color: {bg}; color: {fg}; border: none; border-radius: 10px; "
        f"padding: 2px 9px; font-size: 11px; font-weight: 600;"
    )
    lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
    lbl.setSizePolicy(QSizePolicy.Policy.Maximum, QSizePolicy.Policy.Fixed)
    return lbl


def make_btn(
    label: str,
    kind: str = "PrimaryBtn",
    on_click: Optional[Callable] = None,
    icon_name: Optional[str] = None,
) -> QPushButton:
    btn = QPushButton(label)
    btn.setObjectName(kind)
    btn.setAutoDefault(False)
    btn.setDefault(False)
    btn.setCursor(Qt.CursorShape.PointingHandCursor)
    if icon_name:
        col = (
            "#FFFFFF"
            if kind == "PrimaryBtn"
            else "#BE123C"
            if "Danger" in kind
            else "#047857"
            if "Success" in kind
            else "#475569"
        )
        btn.setIcon(svg_icon(icon_name, color=col, size=14))
        btn.setIconSize(QSize(14, 14))
    if on_click is not None:
        btn.clicked.connect(on_click)
    return btn


def wrap_cell_widget(
    *widgets: QWidget,
    align: Qt.AlignmentFlag = Qt.AlignmentFlag.AlignCenter,
    spacing: int = 4,
) -> QWidget:
    """Wrap badges or action buttons inside a table cell so they never stretch or clip."""
    container = QWidget()
    container.setStyleSheet("background: transparent;")
    lay = QHBoxLayout(container)
    lay.setContentsMargins(2, 2, 2, 2)
    lay.setSpacing(spacing)
    lay.setAlignment(align)
    for w in widgets:
        lay.addWidget(w)
    return container


def style_table(tbl: QTableWidget, row_height: int = 52) -> None:
    tbl.setAlternatingRowColors(True)
    tbl.setEditTriggers(QAbstractItemView.EditTrigger.NoEditTriggers)
    tbl.setSelectionBehavior(QAbstractItemView.SelectionBehavior.SelectRows)
    tbl.setSelectionMode(QAbstractItemView.SelectionMode.SingleSelection)
    tbl.setShowGrid(False)
    tbl.setFocusPolicy(Qt.FocusPolicy.NoFocus)
    tbl.verticalHeader().setVisible(False)
    tbl.verticalHeader().setDefaultSectionSize(row_height)
    tbl.horizontalHeader().setHighlightSections(False)
    tbl.horizontalHeader().setMinimumSectionSize(44)
    tbl.horizontalHeader().setDefaultAlignment(Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignVCenter)
    tbl.setHorizontalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)
    tbl.setVerticalScrollMode(QAbstractItemView.ScrollMode.ScrollPerPixel)


class LoadingBar(QProgressBar):
    """Sleek 3px indeterminate progress indicator shown during async loads."""

    def __init__(self, parent=None):
        super().__init__(parent)
        self.setRange(0, 0)
        self.setTextVisible(False)
        self.setFixedHeight(3)
        self.setStyleSheet(
            "QProgressBar { background: #E2E8F0; border: none; border-radius: 1px; }"
            "QProgressBar::chunk { background: #1E3A5F; border-radius: 1px; }"
        )
        self.hide()

    def start(self) -> None:
        self.show()

    def stop(self) -> None:
        self.hide()


class EmptyStateWidget(QFrame):
    def __init__(
        self,
        title: str,
        subtitle: str = "",
        icon_name: str = "search",
        parent=None,
    ):
        super().__init__(parent)
        self.setStyleSheet("background: transparent; border: none;")
        lay = QVBoxLayout(self)
        lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.setContentsMargins(24, 28, 24, 28)
        lay.setSpacing(8)

        icon_box = QFrame()
        icon_box.setFixedSize(48, 48)
        icon_box.setStyleSheet("background: #F1F5F9; border-radius: 24px; border: 1px solid #E2E8F0;")
        il = QVBoxLayout(icon_box)
        il.setContentsMargins(0, 0, 0, 0)
        il.setAlignment(Qt.AlignmentFlag.AlignCenter)
        il.addWidget(svg_label(icon_name, color="#64748B", size=22))
        lay.addWidget(icon_box, 0, Qt.AlignmentFlag.AlignCenter)

        t = QLabel(title)
        t.setStyleSheet("font-size: 14px; font-weight: 600; color: #334155;")
        t.setAlignment(Qt.AlignmentFlag.AlignCenter)
        lay.addWidget(t)

        if subtitle:
            s = QLabel(subtitle)
            s.setObjectName("Muted")
            s.setWordWrap(True)
            s.setAlignment(Qt.AlignmentFlag.AlignCenter)
            lay.addWidget(s)


def make_dialog(
    parent: Optional[QWidget],
    title: str,
    width: int = 480,
) -> tuple[QDialog, QVBoxLayout]:
    dlg = QDialog(parent)
    dlg.setWindowTitle(title)
    dlg.setMinimumWidth(width)
    lay = QVBoxLayout(dlg)
    lay.setContentsMargins(20, 18, 20, 18)
    lay.setSpacing(12)
    return dlg, lay


def confirm_dialog(
    parent: Optional[QWidget],
    title: str,
    text: str,
    confirm_label: str = "Xác nhận",
    cancel_label: str = "Hủy",
    destructive: bool = False,
) -> bool:
    """Localized Vietnamese confirmation dialog (zero English Yes/No buttons)."""
    box = QMessageBox(parent)
    box.setWindowTitle(title)
    box.setText(text)
    box.setIcon(QMessageBox.Icon.Warning if destructive else QMessageBox.Icon.Question)
    btn_cancel = box.addButton(cancel_label, QMessageBox.ButtonRole.RejectRole)
    btn_confirm = box.addButton(
        confirm_label,
        QMessageBox.ButtonRole.DestructiveRole if destructive else QMessageBox.ButtonRole.AcceptRole,
    )
    box.setEscapeButton(btn_cancel)
    box.setDefaultButton(btn_cancel if destructive else btn_confirm)
    try:
        box.exec()
        return box.clickedButton() == btn_confirm
    finally:
        box.deleteLater()


def alert_dialog(
    parent: Optional[QWidget],
    title: str,
    text: str,
    kind: str = "info",
) -> None:
    """Localized Vietnamese alert dialog (explicit 'Đóng' button, zero English OK)."""
    box = QMessageBox(parent)
    box.setWindowTitle(title)
    box.setText(text)
    icon_map = {
        "warning": QMessageBox.Icon.Warning,
        "error": QMessageBox.Icon.Critical,
        "info": QMessageBox.Icon.Information,
    }
    box.setIcon(icon_map.get(kind, QMessageBox.Icon.Information))
    btn_close = box.addButton("Đóng", QMessageBox.ButtonRole.AcceptRole)
    box.setDefaultButton(btn_close)
    box.setEscapeButton(btn_close)
    try:
        box.exec()
    finally:
        box.deleteLater()


# Floating Bottom-Right Toast Manager (never covers top bar or session action buttons)
class _ToastOverlay(QFrame):
    def __init__(self, parent: QWidget, message: str, kind: str = "success"):
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        palettes = {
            "success": ("#ECFDF5", "#A7F3D0", "#047857", "check-circle"),
            "error": ("#FFF1F2", "#FECDD3", "#BE123C", "alert-circle"),
            "warning": ("#FFFBEB", "#FDE68A", "#B45309", "alert-circle"),
            "info": ("#F0F9FF", "#BAE6FD", "#0369A1", "info"),
        }
        bg, border, fg, ico = palettes.get(kind, palettes["info"])
        self.setStyleSheet(
            f"QFrame {{ background-color: {bg}; border: 1px solid {border}; border-radius: 10px; }}"
        )
        shadow = QGraphicsDropShadowEffect(self)
        shadow.setBlurRadius(18)
        shadow.setOffset(0, 4)
        shadow.setColor(QColor(15, 23, 42, 35))
        self.setGraphicsEffect(shadow)

        row = QHBoxLayout(self)
        row.setContentsMargins(12, 9, 10, 9)
        row.setSpacing(8)
        row.addWidget(svg_label(ico, color=fg, size=16))

        lbl = QLabel(message)
        lbl.setWordWrap(True)
        lbl.setStyleSheet(f"color: {fg}; font-size: 12px; font-weight: 600; background: transparent; border: none;")
        lbl.setMaximumWidth(340)
        row.addWidget(lbl, 1)

        btn_x = QPushButton()
        btn_x.setAutoDefault(False)
        btn_x.setDefault(False)
        btn_x.setIcon(svg_icon("x", color=fg, size=13))
        btn_x.setIconSize(QSize(13, 13))
        btn_x.setFixedSize(22, 22)
        btn_x.setCursor(Qt.CursorShape.PointingHandCursor)
        btn_x.setStyleSheet("background: transparent; border: none; border-radius: 4px;")
        btn_x.clicked.connect(self.dismiss)
        row.addWidget(btn_x, 0, Qt.AlignmentFlag.AlignTop)

        self.adjustSize()
        self.setMinimumWidth(min(360, max(240, self.sizeHint().width())))

    def dismiss(self) -> None:
        parent = self.parentWidget()
        if parent is not None and not sip.isdeleted(parent):
            toasts = getattr(parent, "_hcmue_toasts", None)
            if isinstance(toasts, list) and self in toasts:
                toasts.remove(self)
                _reposition_toasts(parent)
        self.hide()
        self.deleteLater()


class _ToastResizeWatcher(QObject):
    def eventFilter(self, obj, event):
        if event.type() == QEvent.Type.Resize and isinstance(obj, QWidget):
            _reposition_toasts(obj)
        return False


def _reposition_toasts(host: QWidget) -> None:
    if sip.isdeleted(host):
        return
    toasts: list[_ToastOverlay] = [t for t in getattr(host, "_hcmue_toasts", []) if not sip.isdeleted(t)]
    setattr(host, "_hcmue_toasts", toasts)
    margin_r = 18
    bottom_y = host.height() - 18
    for t in reversed(toasts):
        t.adjustSize()
        w = min(t.sizeHint().width(), max(220, host.width() - 36))
        t.setFixedWidth(w)
        t.adjustSize()
        x = max(12, host.width() - t.width() - margin_r)
        y = max(12, bottom_y - t.height())
        t.move(x, y)
        t.raise_()
        bottom_y = y - 8


def show_toast(
    widget: Optional[QWidget],
    message: str,
    kind: str = "success",
    duration_ms: int = 3400,
) -> None:
    """Display a floating Sonner-style snackbar anchored at bottom-right of the host window."""
    if not message:
        return
    host: Optional[QWidget] = None
    if widget is not None and not sip.isdeleted(widget):
        host = widget.window()
    if host is None or sip.isdeleted(host):
        host = QApplication.activeWindow()
    if host is None or sip.isdeleted(host):
        return

    if not getattr(host, "_hcmue_toast_watcher", None):
        watcher = _ToastResizeWatcher(host)
        host.installEventFilter(watcher)
        setattr(host, "_hcmue_toast_watcher", watcher)

    toasts: list[_ToastOverlay] = [t for t in getattr(host, "_hcmue_toasts", []) if not sip.isdeleted(t)]
    while len(toasts) >= 4:
        oldest = toasts.pop(0)
        oldest.hide()
        oldest.deleteLater()

    toast = _ToastOverlay(host, message, kind)
    toasts.append(toast)
    setattr(host, "_hcmue_toasts", toasts)
    toast.show()
    _reposition_toasts(host)
    QTimer.singleShot(duration_ms, lambda t=toast: (not sip.isdeleted(t)) and t.dismiss())
