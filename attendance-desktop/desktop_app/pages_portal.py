"""Volunteer Portal (Student Shift Registration), Volunteer Lookup (Navy Hero Banner), and Volunteer Results."""

from __future__ import annotations

import html
import os
import re
from collections import OrderedDict

from PyQt6.QtCore import QDate, Qt
from PyQt6.QtGui import QStandardItemModel
from PyQt6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDateEdit,
    QDialog,
    QDoubleSpinBox,
    QFileDialog,
    QFormLayout,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from .api import (
    ApiClient,
    fmt_date,
    fmt_datetime,
    run_async,
    save_bytes_file,
    strip_vn_accents,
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
    make_kpi_card,
    page_header,
    show_toast,
    style_table,
    wrap_cell_widget,
)

_URL_RE = re.compile(r"(https?://[^\s<>\"']+)")


def _linkify_html(raw: str) -> str:
    escaped = html.escape(raw or "")
    linked = _URL_RE.sub(r'<a href="\1" style="color:#1E3A5F;text-decoration:underline;">\1</a>', escaped)
    return linked.replace("\n", "<br>")


def _shift_sort_key(s: dict) -> tuple[str, int, str]:
    d = str(s.get("shiftDate") or "")[:10]
    lbl = strip_vn_accents(str(s.get("sessionLabel") or ""))
    order = 0 if "sang" in lbl else 1 if "chieu" in lbl else 2 if "toi" in lbl else 3
    return (d, order, str(s.get("timeRange") or ""))


def _clean_group_label(name: str) -> str:
    s = str(name or "").strip()
    if not s:
        return ""
    if s.lower().startswith("nhóm"):
        return s
    return f"Nhóm: {s}"


class _ExpandableDescription(QWidget):
    def __init__(self, text: str, preview_len: int = 210, parent=None):
        super().__init__(parent)
        self._full = text.strip()
        self._preview_len = preview_len
        self._expanded = False

        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(3)

        self.lbl = QLabel()
        self.lbl.setWordWrap(True)
        self.lbl.setTextFormat(Qt.TextFormat.RichText)
        self.lbl.setOpenExternalLinks(True)
        self.lbl.setStyleSheet("color: #334155; font-size: 12.5px;")
        lay.addWidget(self.lbl)

        self.btn_toggle = QPushButton("Xem thêm")
        self.btn_toggle.setCursor(Qt.CursorShape.PointingHandCursor)
        self.btn_toggle.setStyleSheet(
            "QPushButton { border: none; background: transparent; color: #1E3A5F; font-size: 11.5px; font-weight: 600; text-align: left; padding: 0; }"
            "QPushButton:hover { text-decoration: underline; }"
        )
        self.btn_toggle.clicked.connect(self._toggle)
        lay.addWidget(self.btn_toggle, 0, Qt.AlignmentFlag.AlignLeft)

        self._render()

    def _toggle(self) -> None:
        self._expanded = not self._expanded
        self._render()

    def _render(self) -> None:
        needs_cut = len(self._full) > self._preview_len
        self.btn_toggle.setVisible(needs_cut)
        if not needs_cut or self._expanded:
            self.lbl.setText(_linkify_html(self._full))
            self.btn_toggle.setText("Thu gọn")
        else:
            self.lbl.setText(_linkify_html(self._full[: self._preview_len].rstrip() + "…"))
            self.btn_toggle.setText("Xem thêm")


class VolunteerPortalPage(QWidget):
    """Exact native mirror of Web VolunteerPortalPage (Đang mở đăng ký + Lịch tôi đã đăng ký)."""

    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        lay.addWidget(
            page_header(
                "Hoạt động & Lịch ca tình nguyện",
                "Trường Đại học Sư phạm Thành phố Hồ Chí Minh",
                [make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw")],
            )
        )

        self.tabs = QTabWidget()
        lay.addWidget(self.tabs, 1)

        # Tab 0: Open activities (2-col grid)
        sc1 = QScrollArea()
        sc1.setWidgetResizable(True)
        self.open_wrap = QWidget()
        self.open_grid = QGridLayout(self.open_wrap)
        self.open_grid.setContentsMargins(0, 8, 4, 8)
        self.open_grid.setSpacing(12)
        sc1.setWidget(self.open_wrap)
        self.tabs.addTab(sc1, "Đang mở đăng ký")

        # Tab 1: My registered shifts & activities
        sc2 = QScrollArea()
        sc2.setWidgetResizable(True)
        self.my_wrap = QWidget()
        self.my_lay = QVBoxLayout(self.my_wrap)
        self.my_lay.setContentsMargins(0, 8, 4, 8)
        self.my_lay.setSpacing(12)
        sc2.setWidget(self.my_wrap)
        self.tabs.addTab(sc2, "Lịch tôi đã đăng ký")

    def refresh(self) -> None:
        self.loading_bar.start()

        def _fetch():
            r_open = self.api.get("/activities/public/list")
            r_my = (
                self.api.post("/activities/public/my-registrations")
                if (self.api.session and self.api.session.is_student)
                else None
            )
            return (r_open, r_my)

        def _done(pair):
            self.loading_bar.stop()
            r_open, r_my = pair
            self._render_open(r_open.data.get("data") or [] if r_open.ok else [])
            self._render_my(r_my.data if (r_my and r_my.ok) else None)

        run_async(_fetch, _done, self)

    def _render_open(self, acts: list[dict]) -> None:
        self.tabs.setTabText(0, f"Đang mở đăng ký ({len(acts)})")
        while self.open_grid.count():
            it = self.open_grid.takeAt(0)
            if it.widget():
                it.widget().deleteLater()

        if not acts:
            c, cl = make_card(24)
            cl.addWidget(
                EmptyStateWidget(
                    "Hiện chưa có đợt tình nguyện nào đang mở đăng ký",
                    "Vui lòng quay lại sau khi Đoàn - Hội mở đợt tình nguyện mới.",
                    icon_name="heart-handshake",
                )
            )
            self.open_grid.addWidget(c, 0, 0, 1, 2)
            return

        for idx, a in enumerate(acts):
            c, cl = make_card(16)
            top = QHBoxLayout()
            t = QLabel(str(a.get("name") or ""))
            t.setObjectName("SectionTitle")
            t.setWordWrap(True)
            top.addWidget(t, 1)
            top.addWidget(make_badge("Đang mở đăng ký", "#ECFDF5", "#047857"))
            cl.addLayout(top)

            meta = QLabel(
                f"{fmt_date(a.get('activityDate'))} • {a.get('location') or '—'} • "
                f"{a.get('volunteerDays', 0)} ngày TN • {a.get('registeredCount', 0)} SV • {a.get('shiftCount', 0)} ca"
            )
            meta.setObjectName("Muted")
            meta.setWordWrap(True)
            cl.addWidget(meta)

            desc = str(a.get("description") or "").strip()
            if desc:
                cl.addWidget(_ExpandableDescription(desc))

            cl.addStretch()
            btn_row = QHBoxLayout()
            btn_row.addStretch()
            is_student = bool(self.api.session and self.api.session.is_student)
            if is_student:
                if int(a.get("shiftCount", 0)) > 0:
                    btn_row.addWidget(
                        make_btn("Đăng ký & chọn lịch →", "PrimaryBtn", lambda _=False, item=a: self._open_shift_reg(item["id"], str(item.get("name") or "")))
                    )
                else:
                    btn_row.addWidget(
                        make_btn("Đăng ký ngay →", "PrimaryBtn", lambda _=False, aid=a["id"]: self._reg_direct(aid))
                    )
            else:
                btn_row.addWidget(make_badge("Chế độ xem cán bộ (chỉ SV đăng ký)", "#F1F5F9", "#475569"))
            cl.addLayout(btn_row)
            self.open_grid.addWidget(c, idx // 2, idx % 2)
        self.open_grid.setColumnStretch(0, 1)
        self.open_grid.setColumnStretch(1, 1)

    def _reg_direct(self, aid: str) -> None:
        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.post(f"/activities/public/{aid}/register"), _done, self)

    def _open_shift_reg(self, aid: str, act_name: str, replacing_reg_id: str | None = None) -> None:
        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            shifts = sorted(res.data.get("shifts") or [], key=_shift_sort_key)
            if not shifts:
                show_toast(self, "Hoạt động này chưa có ca trực nào.", "info")
                return

            title = f"Đổi ca — {act_name}" if replacing_reg_id else f"Đăng ký ca — {act_name}"
            dlg, v = make_dialog(self, title, 660, 560)
            if replacing_reg_id:
                info_f = QFrame()
                info_f.setObjectName("AlertInfo")
                il = QVBoxLayout(info_f)
                il.setContentsMargins(10, 8, 10, 8)
                il_lbl = QLabel("Chọn ca mới bạn muốn đăng ký. Ca cũ sẽ chỉ được hủy sau khi đăng ký ca mới thành công.")
                il_lbl.setWordWrap(True)
                il_lbl.setStyleSheet("color: #0369A1; font-size: 12px;")
                il.addWidget(il_lbl)
                v.addWidget(info_f)

            sc = QScrollArea()
            sc.setWidgetResizable(True)
            box = QWidget()
            bl = QVBoxLayout(box)
            bl.setContentsMargins(2, 2, 6, 2)
            bl.setSpacing(10)

            # Group chronologically by date
            by_date: OrderedDict[str, list[dict]] = OrderedDict()
            for s in shifts:
                dk = f"{s.get('dayOfWeek') or ''} — {fmt_date(s.get('shiftDate'))}".strip(" —")
                by_date.setdefault(dk, []).append(s)

            checks: list[tuple[dict, QCheckBox, QComboBox | None]] = []
            for date_label, day_shifts in by_date.items():
                dh = QLabel(date_label)
                dh.setStyleSheet("font-size: 13px; font-weight: 700; color: #1E3A5F; padding-top: 4px;")
                bl.addWidget(dh)

                for s in day_shifts:
                    scard, sl = make_card(10, soft=True)
                    cap = s.get("capacity")
                    reg_c = int(s.get("registeredCount", 0))
                    groups = s.get("groups") or []
                    gcounts = s.get("groupCounts") or {}
                    my_reg = s.get("myRegistration")
                    already_reg = bool(my_reg)
                    all_groups_full = bool(s.get("allGroupsFull")) or (
                        bool(groups)
                        and all(
                            g.get("maxPerShift") is not None and int(gcounts.get(g["id"], 0)) >= int(g["maxPerShift"])
                            for g in groups
                        )
                    )
                    full = bool(cap and reg_c >= int(cap)) or all_groups_full
                    status_tag = ""
                    if already_reg:
                        g_txt = f" — {_clean_group_label(my_reg.get('groupName', ''))}" if isinstance(my_reg, dict) and my_reg.get("groupName") else ""
                        status_tag = f"  [ĐÃ ĐĂNG KÝ{g_txt}]"
                    elif full:
                        status_tag = "  [ĐÃ ĐẦY]"

                    cb = QCheckBox(
                        f"Ca {s.get('sessionLabel')} ({s.get('timeRange') or '—'}) — "
                        f"{reg_c}{f'/{cap}' if cap else ''} SV{status_tag}"
                    )
                    cb.setStyleSheet("font-weight: 600;")
                    disabled = already_reg or full
                    cb.setEnabled(not disabled)
                    sl.addWidget(cb)

                    if already_reg:
                        my_grp = my_reg.get("groupName") if isinstance(my_reg, dict) else None
                        badge_txt = f"Đã đăng ký • {_clean_group_label(my_grp)}" if my_grp else "Đã đăng ký"
                        sl.addWidget(make_badge(badge_txt, "#ECFDF5", "#047857"))

                    combo: QComboBox | None = None
                    if groups and not disabled:
                        combo = QComboBox()
                        combo.addItem("-- Bắt buộc chọn nhóm công việc --", "")
                        model = combo.model()
                        for gi, g in enumerate(groups, start=1):
                            gc = int(gcounts.get(g["id"], 0))
                            gmax_val = g.get("maxPerShift")
                            gfull = bool(gmax_val is not None and gc >= int(gmax_val))
                            gmax = "∞" if gmax_val is None else str(gmax_val)
                            gdays = f" • {float(g['volunteerDays']):g} ngày TN" if g.get("volunteerDays") is not None else ""
                            suffix = " [ĐÃ ĐẦY]" if gfull else ""
                            combo.addItem(f"{g['name']} ({gc}/{gmax}{gdays}){suffix}", g["id"])
                            if gfull and isinstance(model, QStandardItemModel):
                                it = model.item(gi)
                                if it is not None:
                                    it.setEnabled(False)
                        combo.setEnabled(False)
                        cb.toggled.connect(combo.setEnabled)
                        sl.addWidget(combo)

                    checks.append((s, cb, combo))
                    bl.addWidget(scard)
            bl.addStretch()
            sc.setWidget(box)
            v.addWidget(sc, 1)

            brow = QHBoxLayout()
            brow.addStretch()
            brow.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
            btn_submit = make_btn("Xác nhận đăng ký", "PrimaryBtn", icon_name="check-circle")

            chosen_payload: dict = {}

            def _validate_and_accept():
                sids = []
                sgroups = {}
                for s_obj, cb, combo in checks:
                    if cb.isChecked():
                        sid = s_obj["id"]
                        groups = s_obj.get("groups") or []
                        if groups:
                            gid = combo.currentData() if combo else ""
                            if not gid:
                                show_toast(
                                    dlg,
                                    f"Vui lòng chọn nhóm công việc cho Ca {s_obj.get('sessionLabel')} ({fmt_date(s_obj.get('shiftDate'))})",
                                    "warning",
                                )
                                return
                            sgroups[sid] = gid
                        sids.append(sid)
                if not sids:
                    show_toast(dlg, "Vui lòng chọn ít nhất 1 ca tình nguyện", "warning")
                    return
                chosen_payload["shiftIds"] = sids
                chosen_payload["shiftGroups"] = sgroups
                dlg.accept()

            btn_submit.clicked.connect(_validate_and_accept)
            brow.addWidget(btn_submit)
            v.addLayout(brow)

            if dlg.exec() == QDialog.DialogCode.Accepted:
                def _run_reg():
                    r = self.api.post(f"/activities/public/{aid}/shifts/register", chosen_payload)
                    if r.ok and replacing_reg_id and (r.data.get("registeredShifts") or []):
                        self.api.post("/activities/public/shifts/cancel", {"registrationId": replacing_reg_id})
                    return r

                def _after_reg(r):
                    if not r.ok:
                        show_toast(self, r.message, "error")
                        return
                    reg_list = r.data.get("registeredShifts") or []
                    skip_list = r.data.get("skippedShifts") or []
                    if skip_list:
                        msg_lines = [r.message]
                        if reg_list:
                            msg_lines.append("\nĐã đăng ký:\n• " + "\n• ".join(reg_list))
                        msg_lines.append("\nBỏ qua:\n• " + "\n• ".join(skip_list))
                        QMessageBox.information(self, "Kết quả đăng ký ca", "\n".join(msg_lines))
                    else:
                        show_toast(self, r.message, "success")
                    self.refresh()

                run_async(_run_reg, _after_reg, self)

        run_async(lambda: self.api.get(f"/activities/public/{aid}/shifts"), _done, self)

    def _render_my(self, data: dict | None) -> None:
        while self.my_lay.count():
            it = self.my_lay.takeAt(0)
            if it.widget():
                it.widget().deleteLater()

        if not (self.api.session and self.api.session.is_student):
            self.tabs.setTabText(1, "Lịch tôi đã đăng ký")
            c, cl = make_card(24)
            cl.addWidget(
                EmptyStateWidget(
                    "Chế độ xem dành cho cán bộ",
                    "Tài khoản cán bộ / quản trị không đăng ký ca tình nguyện cá nhân. Chức năng quản lý đợt tình nguyện nằm tại mục Hoạt động tình nguyện.",
                    icon_name="info",
                )
            )
            self.my_lay.addWidget(c)
            self.my_lay.addStretch()
            return

        if not data:
            c, cl = make_card(24)
            cl.addWidget(
                EmptyStateWidget(
                    "Chưa có dữ liệu lịch đăng ký",
                    "Đăng ký các đợt tình nguyện đang mở ở tab đầu tiên.",
                    icon_name="calendar-check",
                )
            )
            self.my_lay.addWidget(c)
            self.my_lay.addStretch()
            return

        stu = data.get("student") or {}
        shifts = sorted(data.get("shiftRegistrations") or [], key=_shift_sort_key)
        acts = data.get("registrations") or []
        self.tabs.setTabText(1, f"Lịch tôi đã đăng ký ({len(shifts)} ca)")

        sum_card, sum_lay = make_card(12)
        srow = QHBoxLayout()
        srow.addWidget(
            QLabel(f"<b>{html.escape(str(stu.get('fullName') or ''))}</b> • {html.escape(str(stu.get('studentNo') or ''))} • {html.escape(str(stu.get('department') or '—'))}"),
            1,
        )
        srow.addWidget(make_badge(f"{len(shifts)} ca đã đăng ký", "#E0F2FE", "#1E3A5F"))
        srow.addWidget(make_badge(f"{len(acts)} hoạt động", "#ECFDF5", "#047857"))
        sum_lay.addLayout(srow)
        self.my_lay.addWidget(sum_card)

        cols = QHBoxLayout()
        cols.setSpacing(12)

        left_card, llay = make_card(14)
        lt = QLabel(f"CA TÌNH NGUYỆN ĐÃ ĐĂNG KÝ ({len(shifts)})")
        lt.setObjectName("SectionTitle")
        llay.addWidget(lt)
        if not shifts:
            llay.addWidget(EmptyStateWidget("Bạn chưa đăng ký ca trực nào", "", icon_name="calendar-check"))
        else:
            grid = QGridLayout()
            grid.setSpacing(10)
            for idx, s in enumerate(shifts):
                sc, sl = make_card(12, soft=True)
                top = QHBoxLayout()
                nm = QLabel(f"<b>{html.escape(str(s.get('activityName') or ''))}</b>")
                nm.setWordWrap(True)
                top.addWidget(nm, 1)
                att = s.get("attendanceStatus")
                lbl, bg, fg = (
                    ("Có mặt", "#ECFDF5", "#047857")
                    if att == "PRESENT"
                    else ("Vắng", "#FFF1F2", "#BE123C")
                    if att == "ABSENT"
                    else ("Chưa diễn ra", "#F1F5F9", "#475569")
                )
                top.addWidget(make_badge(lbl, bg, fg))
                sl.addLayout(top)

                sl.addWidget(
                    QLabel(
                        f"{s.get('dayOfWeek', '')} ({fmt_date(s.get('shiftDate'))}) • "
                        f"Ca {s.get('sessionLabel')} ({s.get('timeRange') or '—'})"
                    )
                )

                # Clean group badge + inline group switcher if availableGroups exist
                avail_groups = s.get("availableGroups") or []
                cur_gid = s.get("groupId")
                cur_gname = s.get("groupName")
                if cur_gname:
                    sl.addWidget(make_badge(_clean_group_label(cur_gname), "#ECFDF5", "#047857"))

                if avail_groups and s.get("canCancel"):
                    grow = QHBoxLayout()
                    grow.setSpacing(6)
                    grow.addWidget(QLabel("Đổi nhóm:"))
                    cb_g = QComboBox()
                    sel_idx = 0
                    for gi, g in enumerate(avail_groups):
                        gdays = f" ({float(g['volunteerDays']):g} ngày TN)" if g.get("volunteerDays") is not None else ""
                        cb_g.addItem(f"{g['name']}{gdays}", g["id"])
                        if g["id"] == cur_gid:
                            sel_idx = gi
                    cb_g.setCurrentIndex(sel_idx)
                    btn_save_g = make_btn(
                        "Lưu nhóm",
                        "TableBtn",
                        lambda _=False, rid=s["id"], c=cb_g: self._select_my_group(rid, c.currentData()),
                    )
                    grow.addWidget(cb_g, 1)
                    grow.addWidget(btn_save_g)
                    sl.addLayout(grow)

                foot = QHBoxLayout()
                foot.setSpacing(6)
                foot.addWidget(QLabel(f"<b>{s.get('volunteerDaysPerShift', 0)} ngày TN / buổi</b>"), 1)
                if s.get("canCancel"):
                    foot.addWidget(
                        make_btn(
                            "Đổi ca",
                            "TableBtn",
                            lambda _=False, item=s: self._open_shift_reg(
                                str(item.get("activityId") or ""),
                                str(item.get("activityName") or ""),
                                replacing_reg_id=item["id"],
                            ),
                        )
                    )
                    foot.addWidget(
                        make_btn(
                            "Hủy ca",
                            "TableDangerBtn",
                            lambda _=False, item=s: self._cancel_shift(item),
                        )
                    )
                sl.addLayout(foot)
                grid.addWidget(sc, idx // 2, idx % 2)
            grid.setColumnStretch(0, 1)
            grid.setColumnStretch(1, 1)
            llay.addLayout(grid)
        llay.addStretch()

        right_card, rlay = make_card(14)
        rt = QLabel(f"HOẠT ĐỘNG ĐÃ ĐĂNG KÝ ({len(acts)})")
        rt.setObjectName("SectionTitle")
        rlay.addWidget(rt)
        if not acts:
            rlay.addWidget(EmptyStateWidget("Chưa đăng ký hoạt động nào", "", icon_name="heart-handshake"))
        else:
            for r in acts:
                a = r.get("activity") or {}
                ac, al = make_card(10, soft=True)
                ar = QHBoxLayout()
                lbl_a = QLabel(
                    f"<b>{html.escape(str(a.get('name') or ''))}</b><br>"
                    f"<span style='color:#64748B;font-size:11px'>Đăng ký lúc {fmt_datetime(r.get('registrationTime'))}</span>"
                )
                lbl_a.setWordWrap(True)
                ar.addWidget(lbl_a, 1)
                ar.addWidget(make_badge(vn_label(r.get("status")), "#ECFDF5", "#047857"))
                al.addLayout(ar)
                rlay.addWidget(ac)
        rlay.addStretch()

        cols.addWidget(left_card, 7)
        cols.addWidget(right_card, 5)
        w = QWidget()
        w.setLayout(cols)
        self.my_lay.addWidget(w)
        self.my_lay.addStretch()

    def _select_my_group(self, registration_id: str, group_id: str) -> None:
        if not group_id:
            return

        def _done(res):
            if res.ok:
                show_toast(self, res.message, "success")
                self.refresh()
            else:
                show_toast(self, res.message, "error")

        run_async(
            lambda: self.api.patch("/activities/public/shifts/select-group", {"registrationId": registration_id, "groupId": group_id}),
            _done,
            self,
        )

    def _cancel_shift(self, shift_reg: dict) -> None:
        msg = (
            f"Bạn chắc chắn muốn hủy ca {shift_reg.get('sessionLabel')} "
            f"({fmt_date(shift_reg.get('shiftDate'))}) — {shift_reg.get('activityName')}?"
        )
        if QMessageBox.question(self, "Xác nhận hủy ca", msg) != QMessageBox.StandardButton.Yes:
            return

        def _done(res):
            if res.ok:
                show_toast(self, res.message, "success")
                self.refresh()
            else:
                show_toast(self, res.message, "error")

        run_async(
            lambda: self.api.post("/activities/public/shifts/cancel", {"registrationId": shift_reg["id"]}),
            _done,
            self,
        )


class VolunteerLookupPage(QWidget):
    """Volunteer Lookup with NullableDateEdit, Web Navy #1E3A5F Hero Banner, and Staff Lookup mode."""

    def __init__(self, api: ApiClient):
        super().__init__()
        self.api = api
        self._is_student_mode = bool(self.api.session and self.api.session.is_student)

        lay = QVBoxLayout(self)
        lay.setContentsMargins(20, 14, 20, 16)
        lay.setSpacing(12)

        self.loading_bar = LoadingBar()
        lay.addWidget(self.loading_bar)

        sub = (
            "Hiển thị trực tiếp kết quả ngày tình nguyện của tài khoản đang đăng nhập"
            if self._is_student_mode
            else "Chế độ cán bộ — Nhập MSSV kèm Họ và tên chính xác của sinh viên để tra cứu"
        )
        lay.addWidget(page_header("Tra cứu ngày tình nguyện", sub))

        # Filter / Lookup Card
        fcard, flay = make_card(12)
        if not self._is_student_mode:
            staff_row = QHBoxLayout()
            staff_row.setSpacing(10)
            self.in_mssv = QLineEdit()
            self.in_mssv.setPlaceholderText("Nhập MSSV (VD: 50.01.104.001)...")
            self.in_fullname = QLineEdit()
            self.in_fullname.setPlaceholderText("Nhập Họ và tên đầy đủ (xác minh)...")
            self.in_fullname.returnPressed.connect(self.refresh)
            staff_row.addWidget(QLabel("MSSV:"))
            staff_row.addWidget(self.in_mssv, 1)
            staff_row.addWidget(QLabel("Họ tên:"))
            staff_row.addWidget(self.in_fullname, 1)
            flay.addLayout(staff_row)
        else:
            self.in_mssv = None
            self.in_fullname = None

        frow = QHBoxLayout()
        frow.setSpacing(10)
        self.dt_from = NullableDateEdit("Từ ngày")
        self.dt_to = NullableDateEdit("Đến ngày")
        frow.addWidget(self.dt_from, 1)
        frow.addWidget(self.dt_to, 1)
        frow.addWidget(make_btn("Tra cứu", "PrimaryBtn", self.refresh, icon_name="search"))
        frow.addWidget(make_btn("Xóa ngày", "OutlineBtn", self._clear_dates, icon_name="x"))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        # Web Navy #1E3A5F Hero Summary Banner
        self.hero = QFrame()
        self.hero.setObjectName("NavyHero")
        h_row = QHBoxLayout(self.hero)
        h_row.setContentsMargins(22, 18, 22, 18)
        h_row.setSpacing(16)

        h_left = QVBoxLayout()
        h_left.setSpacing(3)
        h_eyebrow = QLabel("Hồ sơ sinh viên")
        h_eyebrow.setStyleSheet("color: #BAE6FD; font-size: 11.5px; font-weight: 600;")
        self.lbl_hero_name = QLabel(self.api.session.full_name if (self._is_student_mode and self.api.session) else "Chưa tra cứu")
        self.lbl_hero_name.setStyleSheet("color: #FFFFFF; font-size: 19px; font-weight: 700;")
        self.lbl_hero_meta = QLabel(
            f"MSSV: {self.api.session.username} • {self.api.session.department or '—'}"
            if (self._is_student_mode and self.api.session)
            else "Nhập MSSV và Họ tên ở trên rồi bấm Tra cứu"
        )
        self.lbl_hero_meta.setStyleSheet("color: #E0F2FE; font-size: 12px;")
        h_left.addWidget(h_eyebrow)
        h_left.addWidget(self.lbl_hero_name)
        h_left.addWidget(self.lbl_hero_meta)
        h_row.addLayout(h_left, 1)

        h_box = QFrame()
        h_box.setStyleSheet("background-color: rgba(255, 255, 255, 0.14); border: none; border-radius: 12px;")
        hb_lay = QVBoxLayout(h_box)
        hb_lay.setContentsMargins(20, 10, 20, 10)
        hb_lay.setSpacing(2)
        hb_lay.setAlignment(Qt.AlignmentFlag.AlignCenter)
        hb_t = QLabel("Tổng số ngày tình nguyện")
        hb_t.setStyleSheet("color: #E0F2FE; font-size: 11px;")
        hb_t.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.lbl_hero_days = QLabel("0")
        self.lbl_hero_days.setStyleSheet("color: #FFFFFF; font-size: 28px; font-weight: 800;")
        self.lbl_hero_days.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.lbl_hero_acts = QLabel("0 hoạt động")
        self.lbl_hero_acts.setStyleSheet("color: #BAE6FD; font-size: 11.5px; font-weight: 600;")
        self.lbl_hero_acts.setAlignment(Qt.AlignmentFlag.AlignCenter)
        hb_lay.addWidget(hb_t)
        hb_lay.addWidget(self.lbl_hero_days)
        hb_lay.addWidget(self.lbl_hero_acts)
        h_row.addWidget(h_box)
        lay.addWidget(self.hero)

        tcard, tlay = make_card(12)
        t_hdr = QLabel("Lịch sử hoạt động đã được công nhận")
        t_hdr.setObjectName("SectionTitle")
        tlay.addWidget(t_hdr)

        self.tbl = QTableWidget(0, 4)
        self.tbl.setHorizontalHeaderLabels(["Hoạt động tình nguyện", "Ngày tổ chức", "Nguồn", "Số ngày TN"])
        style_table(self.tbl, 42)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.ResizeToContents)
        tlay.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget(
            "Chưa có hoạt động tình nguyện nào được ghi nhận",
            "Thử mở rộng khoảng thời gian tìm kiếm hoặc tham gia các đợt tình nguyện mới.",
            icon_name="award",
        )
        self.empty.hide()
        tlay.addWidget(self.empty)
        lay.addWidget(tcard, 1)

    def _clear_dates(self) -> None:
        self.dt_from.clear()
        self.dt_to.clear()
        if self._is_student_mode or (self.in_mssv and self.in_mssv.text().strip()):
            self.refresh()

    def refresh(self) -> None:
        body: dict = {}
        if not self._is_student_mode:
            sno = self.in_mssv.text().strip() if self.in_mssv else ""
            fn = self.in_fullname.text().strip() if self.in_fullname else ""
            if not sno or not fn:
                return
            body["studentNo"] = sno
            body["fullName"] = fn

        if self.dt_from.iso_date():
            body["fromDate"] = self.dt_from.iso_date()
        if self.dt_to.iso_date():
            body["toDate"] = self.dt_to.iso_date()

        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            if not res.ok:
                show_toast(self, res.message, "error")
                return
            stu = res.data.get("student") or {}
            recs = res.data.get("records") or []
            total = res.data.get("totalVolunteerDays", 0)
            total_acts = res.data.get("totalActivities", len(recs))

            if stu:
                self.lbl_hero_name.setText(str(stu.get("fullName") or ""))
                self.lbl_hero_meta.setText(f"MSSV: {stu.get('studentNo', '')} • {stu.get('department') or '—'}")
            self.lbl_hero_days.setText(f"{total:g}" if isinstance(total, (int, float)) else str(total))
            self.lbl_hero_acts.setText(f"{total_acts} hoạt động")

            self.tbl.setVisible(len(recs) > 0)
            self.empty.setVisible(len(recs) == 0)
            self.tbl.setRowCount(len(recs))
            for i, r in enumerate(recs):
                self.tbl.setItem(i, 0, QTableWidgetItem(str(r.get("activityName") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(fmt_date(r.get("activityDate"))))
                self.tbl.setItem(i, 2, QTableWidgetItem(vn_label(r.get("source"))))
                self.tbl.setCellWidget(
                    i, 3, wrap_cell_widget(make_badge(f"+{r.get('volunteerDays', 0)} ngày", "#ECFDF5", "#047857"))
                )

        run_async(lambda: self.api.post("/volunteer/lookup", body), _done, self)


class VolunteerResultsPage(QWidget):
    """Volunteer Results & Statistics with KPI cards, pagination, status filter, manual add & Excel import/export."""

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

        self._is_real_admin = bool(self.api.session and self.api.session.is_real_admin)
        self._is_super_admin = bool(self.api.session and self.api.session.is_super_admin)

        header_btns: list[QWidget] = []
        if self._is_real_admin:
            header_btns.append(make_btn("Cộng ngày thủ công", "PrimaryBtn", self._add_dialog, icon_name="plus"))
        if self._is_super_admin:
            header_btns.append(make_btn("Nhập Excel", "OutlineBtn", self._import_excel_dialog, icon_name="upload"))
            header_btns.append(make_btn("Tải tệp mẫu", "OutlineBtn", self._download_template, icon_name="file-spreadsheet"))
        if self._is_real_admin:
            header_btns.append(make_btn("Xuất Excel", "OutlineBtn", self._export_excel, icon_name="download"))

        lay.addWidget(
            page_header(
                "Kết quả & Ngày tình nguyện",
                "Thống kê, tra cứu, ghi nhận bổ sung và nhập/xuất báo cáo ngày tình nguyện toàn trường",
                header_btns,
            )
        )

        # Statistics KPI Cards (/volunteer/statistics)
        kpi_grid = QGridLayout()
        kpi_grid.setSpacing(12)
        self.kpi_days = make_kpi_card("Tổng ngày tình nguyện", "0", "Đã được công nhận", "#1E3A5F", icon_name="award")
        self.kpi_recs = make_kpi_card("Tổng lượt ghi nhận", "0", "Bản ghi hợp lệ", "#047857", icon_name="check-circle")
        self.kpi_top = make_kpi_card("Đơn vị dẫn đầu", "—", "Theo tổng ngày TN", "#0284C7", icon_name="building-2")
        kpi_grid.addWidget(self.kpi_days, 0, 0)
        kpi_grid.addWidget(self.kpi_recs, 0, 1)
        kpi_grid.addWidget(self.kpi_top, 0, 2)
        kpi_wrap = QWidget()
        kpi_wrap.setLayout(kpi_grid)
        lay.addWidget(kpi_wrap)

        # Filter Bar
        fcard, flay = make_card(12)
        frow = QHBoxLayout()
        frow.setSpacing(8)
        self.in_search = QLineEdit()
        self.in_search.setPlaceholderText("Tìm theo MSSV, họ tên, tên hoạt động...")
        self.in_search.returnPressed.connect(self._on_search)

        self.cb_status = QComboBox()
        self.cb_status.addItem("Đã duyệt (APPROVED)", "APPROVED")
        self.cb_status.addItem("Đã thu hồi (REVOKED)", "REVOKED")
        self.cb_status.addItem("Tất cả trạng thái", "ALL")
        self.cb_status.currentIndexChanged.connect(self._on_search)

        frow.addWidget(self.in_search, 1)
        frow.addWidget(self.cb_status)
        frow.addWidget(make_btn("Tìm kiếm", "PrimaryBtn", self._on_search, icon_name="search"))
        flay.addLayout(frow)
        lay.addWidget(fcard)

        # Table Card
        tcard, tlay = make_card(12)
        self.lbl_count = QLabel("Đang tải...")
        self.lbl_count.setObjectName("Muted")
        tlay.addWidget(self.lbl_count)

        cols = 8 if self._is_real_admin else 7
        self.tbl = QTableWidget(0, cols)
        headers = ["MSSV", "Họ và tên", "Đơn vị", "Hoạt động", "Ngày TN", "Nguồn", "Trạng thái"]
        if self._is_real_admin:
            headers.append("Thao tác")
        self.tbl.setHorizontalHeaderLabels(headers)
        style_table(self.tbl, 42)
        hdr = self.tbl.horizontalHeader()
        hdr.setSectionResizeMode(0, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(1, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(2, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(3, QHeaderView.ResizeMode.Stretch)
        hdr.setSectionResizeMode(4, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(5, QHeaderView.ResizeMode.ResizeToContents)
        hdr.setSectionResizeMode(6, QHeaderView.ResizeMode.ResizeToContents)
        if self._is_real_admin:
            hdr.setSectionResizeMode(7, QHeaderView.ResizeMode.Fixed)
            hdr.resizeSection(7, 82)
        tlay.addWidget(self.tbl, 1)

        self.empty = EmptyStateWidget("Chưa có bản ghi kết quả tình nguyện phù hợp", "", icon_name="award")
        self.empty.hide()
        tlay.addWidget(self.empty)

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

    def _on_search(self) -> None:
        self.page = 1
        self.refresh()

    def _go_page(self, p: int) -> None:
        if 1 <= p <= self.total_pages:
            self.page = p
            self.refresh()

    def refresh(self) -> None:
        params: dict = {
            "page": self.page,
            "limit": 30,
            "status": self.cb_status.currentData() or "APPROVED",
        }
        if self.in_search.text().strip():
            params["search"] = self.in_search.text().strip()

        self.loading_bar.start()

        def _fetch():
            r_list = self.api.get("/volunteer/records", params)
            r_stats = self.api.get("/volunteer/statistics")
            return (r_list, r_stats)

        def _done(pair):
            self.loading_bar.stop()
            res, r_stats = pair
            if r_stats and r_stats.ok:
                td = r_stats.data.get("totalVolunteerDays", 0)
                tr = int(r_stats.data.get("totalRecords", 0))
                by_d = r_stats.data.get("byDepartment") or []
                self.kpi_days._value_label.setText(f"{td:,.2f}".rstrip("0").rstrip("."))  # type: ignore[attr-defined]
                self.kpi_recs._value_label.setText(f"{tr:,}")  # type: ignore[attr-defined]
                if by_d:
                    top = by_d[0]
                    self.kpi_top._value_label.setText(str(top.get("department") or "—"))  # type: ignore[attr-defined]
                    self.kpi_top._sub_label.setText(f"{top.get('totalDays', 0)} ngày • {top.get('studentCount', 0)} SV")  # type: ignore[attr-defined]
                    self.kpi_top._sub_label.setVisible(True)  # type: ignore[attr-defined]

            if not res.ok:
                show_toast(self, res.message, "error")
                return

            rows = res.data.get("data") or []
            pg = res.data.get("pagination") or {}
            total = int(pg.get("total", len(rows)))
            self.total_pages = max(1, int(pg.get("totalPages", 1)))
            self.lbl_count.setText(f"Tổng cộng: {total:,} bản ghi ngày tình nguyện")
            self.lbl_page.setText(f"Trang {self.page} / {self.total_pages}")
            self.btn_prev.setEnabled(self.page > 1)
            self.btn_next.setEnabled(self.page < self.total_pages)

            self.tbl.setVisible(len(rows) > 0)
            self.empty.setVisible(len(rows) == 0)
            self.tbl.setRowCount(len(rows))
            for i, r in enumerate(rows):
                stu = r.get("student") or {}
                st = str(r.get("status") or "APPROVED")
                self.tbl.setItem(i, 0, QTableWidgetItem(str(stu.get("studentNo") or "")))
                self.tbl.setItem(i, 1, QTableWidgetItem(str(stu.get("fullName") or "")))
                self.tbl.setItem(i, 2, QTableWidgetItem(str(stu.get("department") or "—")))
                self.tbl.setItem(i, 3, QTableWidgetItem(f"{r.get('activityName', '')} ({fmt_date(r.get('activityDate'))})"))
                self.tbl.setCellWidget(
                    i, 4, wrap_cell_widget(make_badge(f"+{r.get('volunteerDays', 0)}", "#ECFDF5", "#047857"))
                )
                self.tbl.setItem(i, 5, QTableWidgetItem(vn_label(r.get("source"))))
                self.tbl.setCellWidget(
                    i,
                    6,
                    wrap_cell_widget(
                        make_badge(
                            vn_label(st),
                            "#ECFDF5" if st == "APPROVED" else "#FFF1F2",
                            "#047857" if st == "APPROVED" else "#BE123C",
                        )
                    ),
                )
                if self._is_real_admin:
                    self.tbl.setCellWidget(
                        i,
                        7,
                        wrap_cell_widget(make_btn("Xóa", "TableDangerBtn", lambda _=False, rid=r["id"]: self._delete(rid))),
                    )

        run_async(_fetch, _done, self)

    def _delete(self, rid: str) -> None:
        if QMessageBox.question(self, "Xóa kết quả", "Xác nhận xóa bản ghi ngày tình nguyện này?") != QMessageBox.StandardButton.Yes:
            return

        def _done(r):
            if r.ok:
                show_toast(self, r.message, "success")
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(lambda: self.api.delete(f"/volunteer/records/{rid}"), _done, self)

    def _add_dialog(self) -> None:
        dlg, lay = make_dialog(self, "Cộng ngày tình nguyện thủ công", 440)
        f = QFormLayout()
        f.setSpacing(9)
        in_no = QLineEdit()
        in_no.setPlaceholderText("VD: 50.01.104.001")
        in_act = QLineEdit()
        in_act.setPlaceholderText("Tên hoạt động tình nguyện")
        sp_days = QDoubleSpinBox()
        sp_days.setRange(0.25, 365.0)
        sp_days.setSingleStep(0.5)
        sp_days.setDecimals(2)
        sp_days.setValue(1.0)
        sp_days.setSuffix(" ngày")
        de_date = QDateEdit(QDate.currentDate())
        de_date.setCalendarPopup(True)
        de_date.setDisplayFormat("dd/MM/yyyy")

        f.addRow("MSSV *:", in_no)
        f.addRow("Tên hoạt động *:", in_act)
        f.addRow("Số ngày TN *:", sp_days)
        f.addRow("Ngày tổ chức:", de_date)
        lay.addLayout(f)

        row = QHBoxLayout()
        row.addStretch()
        row.addWidget(make_btn("Hủy", "OutlineBtn", dlg.reject))
        btn_ok = make_btn("Lưu kết quả", "PrimaryBtn", icon_name="check-circle")

        def _ok():
            if not in_no.text().strip() or not in_act.text().strip():
                show_toast(dlg, "Vui lòng nhập đầy đủ MSSV và Tên hoạt động", "warning")
                return
            dlg.accept()

        btn_ok.clicked.connect(_ok)
        row.addWidget(btn_ok)
        lay.addLayout(row)

        if dlg.exec() == QDialog.DialogCode.Accepted:
            body = {
                "studentNo": in_no.text().strip(),
                "activityName": in_act.text().strip(),
                "volunteerDays": float(sp_days.value()),
                "activityDate": de_date.date().toString("yyyy-MM-dd"),
            }

            def _done(r):
                if r.ok:
                    show_toast(self, "Đã cộng ngày tình nguyện thành công", "success")
                    self.refresh()
                else:
                    show_toast(self, r.message, "error")

            run_async(lambda: self.api.post("/volunteer/records", body), _done, self)

    def _download_template(self) -> None:
        path, _ = QFileDialog.getSaveFileName(self, "Lưu tệp mẫu tình nguyện", "mau-import-tinh-nguyen.xlsx", "Excel (*.xlsx)")
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể tải tệp mẫu Excel", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã lưu tệp mẫu: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes("/import/template", {"type": "VOLUNTEER"}), _done, self)

    def _import_excel_dialog(self) -> None:
        path, _ = QFileDialog.getOpenFileName(self, "Chọn tệp Excel kết quả tình nguyện", "", "Excel (*.xlsx *.xls)")
        if not path:
            return
        if (
            QMessageBox.question(
                self,
                "Nhập kết quả tình nguyện từ Excel",
                f"Xác nhận nhập tệp:\n{os.path.basename(path)}\nvào dữ liệu kết quả tình nguyện?",
            )
            != QMessageBox.StandardButton.Yes
        ):
            return
        self.loading_bar.start()

        def _upload():
            with open(path, "rb") as fh:
                content = fh.read()
            files = {
                "file": (
                    os.path.basename(path),
                    content,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
            }
            return self.api.post("/import/excel", files=files, data={"type": "VOLUNTEER", "dryRun": "false"})

        def _done(r):
            self.loading_bar.stop()
            if r.ok:
                s = r.data.get("summary") or {}
                show_toast(
                    self,
                    f"Nhập xong: +{s.get('insertedRows', 0)} mới, {s.get('updatedRows', 0)} cập nhật, {s.get('failedRows', 0)} lỗi",
                    "success",
                )
                self.refresh()
            else:
                show_toast(self, r.message, "error")

        run_async(_upload, _done, self)

    def _export_excel(self) -> None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Xuất báo cáo ngày tình nguyện", "ket-qua-tinh-nguyen-hcmue.xlsx", "Excel (*.xlsx)"
        )
        if not path:
            return
        self.loading_bar.start()

        def _done(b):
            self.loading_bar.stop()
            if not b:
                show_toast(self, "Không thể xuất tệp Excel", "error")
                return
            try:
                save_bytes_file(path, b)
                show_toast(self, f"Đã xuất Excel: {path}", "success")
            except Exception as exc:
                show_toast(self, f"Lỗi lưu tệp: {exc}", "error")

        run_async(lambda: self.api.get_bytes("/volunteer/export"), _done, self)
