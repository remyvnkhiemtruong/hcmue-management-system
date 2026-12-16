from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import QFrame, QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget


def build_qss(dark: bool = False) -> str:
    if dark:
        bg = "#020617"
        surface = "#0F172A"
        surface_alt = "#1E293B"
        border = "#1E293B"
        border_strong = "#334155"
        text = "#F8FAFC"
        text_muted = "#94A3B8"
        navy = "#1E3A5F"
        navy_hover = "#274C7C"
        accent_soft = "#0C4A6E"
        accent_text = "#38BDF8"
    else:
        bg = "#F8FAFC"
        surface = "#FFFFFF"
        surface_alt = "#F1F5F9"
        border = "#E2E8F0"
        border_strong = "#CBD5E1"
        text = "#0F172A"
        text_muted = "#64748B"
        navy = "#1E3A5F"
        navy_hover = "#162D4A"
        accent_soft = "#E0F2FE"
        accent_text = "#1E3A5F"

    return f"""
    QMainWindow, QDialog {{
        background-color: {bg};
        color: {text};
        font-family: "Segoe UI", "Inter", sans-serif;
        font-size: 13px;
    }}
    QWidget {{
        color: {text};
        font-family: "Segoe UI", "Inter", sans-serif;
    }}
    QFrame#Sidebar {{
        background-color: {surface};
        border-right: 1px solid {border};
    }}
    QFrame#TopBar {{
        background-color: {surface};
        border-bottom: 1px solid {border};
    }}
    QFrame#Card {{
        background-color: {surface};
        border: 1px solid {border};
        border-radius: 14px;
    }}
    QFrame#SoftCard {{
        background-color: {surface_alt};
        border: 1px solid {border};
        border-radius: 10px;
    }}
    QLabel#PageTitle {{
        font-size: 18px;
        font-weight: 700;
        color: {text};
    }}
    QLabel#SectionTitle {{
        font-size: 14px;
        font-weight: 700;
        color: {text};
    }}
    QLabel#Muted {{
        color: {text_muted};
        font-size: 12px;
    }}
    QLabel#NavGroup {{
        color: {text_muted};
        font-size: 10px;
        font-weight: 700;
        padding: 10px 12px 4px 12px;
    }}
    QPushButton#NavItem {{
        text-align: left;
        padding: 9px 12px;
        border-radius: 9px;
        border: none;
        background: transparent;
        color: {text};
        font-size: 13px;
        font-weight: 500;
    }}
    QPushButton#NavItem:hover {{
        background-color: {surface_alt};
    }}
    QPushButton#NavItem[active="true"] {{
        background-color: {navy};
        color: #FFFFFF;
        font-weight: 700;
    }}
    QPushButton#PrimaryBtn {{
        background-color: {navy};
        color: #FFFFFF;
        border: none;
        border-radius: 9px;
        padding: 8px 16px;
        font-weight: 600;
        font-size: 12.5px;
    }}
    QPushButton#PrimaryBtn:hover {{
        background-color: {navy_hover};
    }}
    QPushButton#PrimaryBtn:disabled {{
        opacity: 0.5;
        background-color: {border_strong};
    }}
    QPushButton#OutlineBtn {{
        background-color: {surface};
        color: {text};
        border: 1px solid {border_strong};
        border-radius: 9px;
        padding: 7px 14px;
        font-weight: 600;
        font-size: 12.5px;
    }}
    QPushButton#OutlineBtn:hover {{
        background-color: {surface_alt};
    }}
    QPushButton#DangerBtn {{
        background-color: {"#4C0519" if dark else "#FFF1F2"};
        color: {"#FDA4AF" if dark else "#BE123C"};
        border: 1px solid {"#881337" if dark else "#FECDD3"};
        border-radius: 9px;
        padding: 7px 12px;
        font-weight: 600;
        font-size: 12px;
    }}
    QPushButton#DangerBtn:hover {{
        background-color: #BE123C;
        color: #FFFFFF;
    }}
    QPushButton#SuccessBtn {{
        background-color: {"#064E3B" if dark else "#ECFDF5"};
        color: {"#6EE7B7" if dark else "#047857"};
        border: 1px solid {"#065F46" if dark else "#A7F3D0"};
        border-radius: 9px;
        padding: 7px 12px;
        font-weight: 600;
        font-size: 12px;
    }}
    QPushButton#PillBtn {{
        background-color: {surface_alt};
        color: {text};
        border: 1px solid {border};
        border-radius: 14px;
        padding: 5px 12px;
        font-weight: 600;
        font-size: 12px;
    }}
    QPushButton#PillBtn[active="true"] {{
        background-color: {navy};
        color: #FFFFFF;
        border-color: {navy};
    }}
    QLineEdit, QComboBox, QTextEdit, QPlainTextEdit, QDateEdit, QSpinBox, QDoubleSpinBox {{
        background-color: {surface_alt};
        color: {text};
        border: 1px solid {border_strong};
        border-radius: 9px;
        padding: 7px 10px;
        font-size: 13px;
    }}
    QLineEdit:focus, QComboBox:focus, QTextEdit:focus {{
        border: 1.5px solid {navy};
        background-color: {surface};
    }}
    QTableWidget {{
        background-color: {surface};
        alternate-background-color: {surface_alt};
        gridline-color: {border};
        border: 1px solid {border};
        border-radius: 10px;
        selection-background-color: {accent_soft};
        selection-color: {accent_text};
    }}
    QHeaderView::section {{
        background-color: {surface_alt};
        color: {text_muted};
        font-weight: 700;
        font-size: 11.5px;
        padding: 8px 10px;
        border: none;
        border-bottom: 1px solid {border};
    }}
    QTabWidget::pane {{
        border: none;
        background: transparent;
    }}
    QTabBar::tab {{
        background: transparent;
        color: {text_muted};
        padding: 9px 16px;
        font-weight: 600;
        font-size: 12.5px;
        border-bottom: 2px solid transparent;
    }}
    QTabBar::tab:selected {{
        color: {accent_text};
        border-bottom: 2px solid {accent_text};
    }}
    QScrollArea {{
        border: none;
        background: transparent;
    }}
    QScrollBar:vertical {{
        width: 8px;
        background: transparent;
    }}
    QScrollBar::handle:vertical {{
        background: {border_strong};
        border-radius: 4px;
        min-height: 28px;
    }}
    """


def make_card(pad: int = 16, soft: bool = False) -> tuple[QFrame, QVBoxLayout]:
    frame = QFrame()
    frame.setObjectName("SoftCard" if soft else "Card")
    lay = QVBoxLayout(frame)
    lay.setContentsMargins(pad, pad, pad, pad)
    lay.setSpacing(10)
    return frame, lay


def make_kpi_card(label: str, value: str, sub: str = "", value_color: str = "#1E3A5F") -> QFrame:
    card, lay = make_card(14)
    lay.setSpacing(4)
    lbl = QLabel(label)
    lbl.setObjectName("Muted")
    val = QLabel(value)
    val.setStyleSheet(f"font-size: 24px; font-weight: 800; color: {value_color};")
    lay.addWidget(lbl)
    lay.addWidget(val)
    if sub:
        sub_lbl = QLabel(sub)
        sub_lbl.setObjectName("Muted")
        lay.addWidget(sub_lbl)
    card._value_label = val  # type: ignore[attr-defined]
    return card


def make_badge(text: str, bg: str = "#E0F2FE", fg: str = "#1E3A5F") -> QLabel:
    lbl = QLabel(text)
    lbl.setStyleSheet(
        f"background-color: {bg}; color: {fg}; border-radius: 10px; "
        f"padding: 3px 9px; font-size: 11px; font-weight: 700;"
    )
    lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
    return lbl


def make_btn(label: str, kind: str = "PrimaryBtn", on_click=None) -> QPushButton:
    btn = QPushButton(label)
    btn.setObjectName(kind)
    btn.setCursor(Qt.CursorShape.PointingHandCursor)
    if on_click:
        btn.clicked.connect(on_click)
    return btn


def page_header(title: str, subtitle: str = "", right_widgets: list[QWidget] | None = None) -> QWidget:
    w = QWidget()
    row = QHBoxLayout(w)
    row.setContentsMargins(0, 0, 0, 4)
    left = QVBoxLayout()
    left.setSpacing(2)
    t = QLabel(title)
    t.setObjectName("PageTitle")
    left.addWidget(t)
    if subtitle:
        s = QLabel(subtitle)
        s.setObjectName("Muted")
        left.addWidget(s)
    row.addLayout(left, 1)
    if right_widgets:
        for rw in right_widgets:
            row.addWidget(rw)
    return w
