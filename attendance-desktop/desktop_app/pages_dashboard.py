"""Dashboard page — 7 KPI cards matching Web + Dept RFID coverage + Recent Sessions & Card Updates."""

from __future__ import annotations

from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QProgressBar,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_datetime, run_async, vn_label
from .theme import (
    EmptyStateWidget,
    LoadingBar,
    make_badge,
    make_btn,
    make_card,
    make_kpi_card,
    page_header,
)


class DashboardPage(QWidget):
    def __init__(self, api: ApiClient, navigate_cb):
        super().__init__()
        self.api = api
        self.navigate_cb = navigate_cb

        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)

        self.loading_bar = LoadingBar()
        root.addWidget(self.loading_bar)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        self.inner = QWidget()
        self.lay = QVBoxLayout(self.inner)
        self.lay.setContentsMargins(22, 16, 22, 22)
        self.lay.setSpacing(14)
        scroll.setWidget(self.inner)
        root.addWidget(scroll, 1)

        self._build_shell_header()

    def _clear(self) -> None:
        while self.lay.count():
            item = self.lay.takeAt(0)
            w = item.widget()
            if w is not None:
                w.deleteLater()

    def _build_shell_header(self) -> None:
        self.lay.addWidget(
            page_header(
                "Tổng quan hệ thống",
                "Trường Đại học Sư phạm Thành phố Hồ Chí Minh",
                [make_btn("Làm mới", "OutlineBtn", self.refresh, icon_name="refresh-cw")],
            )
        )

    def refresh(self) -> None:
        self.loading_bar.start()

        def _done(res):
            self.loading_bar.stop()
            self._clear()
            self._build_shell_header()

            if not res.ok:
                err_card, el = make_card(24)
                el.addWidget(
                    EmptyStateWidget(
                        "Không thể tải dữ liệu tổng quan",
                        res.message,
                        icon_name="alert-circle",
                        action_label="Thử lại",
                        on_action=self.refresh,
                    )
                )
                self.lay.addWidget(err_card)
                self.lay.addStretch()
                return

            s = res.data.get("stats") or {}
            total_sv = int(s.get("totalStudents", 0))
            with_rfid = int(s.get("studentsWithRfid", 0))
            without_rfid = int(s.get("studentsWithoutRfid", max(0, total_sv - with_rfid)))
            pct = f"{(with_rfid * 100.0 / total_sv):.1f}%" if total_sv > 0 else "0%"

            kpi_specs = [
                (
                    "Tổng sinh viên",
                    f"{total_sv:,}",
                    f"Chưa có RFID: {without_rfid:,}",
                    "#0F172A",
                    "users",
                    "STUDENTS",
                ),
                (
                    "Đã có thẻ RFID",
                    f"{with_rfid:,}",
                    f"Tỷ lệ {pct}",
                    "#047857",
                    "credit-card",
                    "STUDENTS",
                ),
                (
                    "RFID cập nhật hôm nay",
                    f"{int(s.get('rfidRegisteredToday', 0))} mới / {int(s.get('rfidReplacedToday', 0))} thay thế",
                    "Cập nhật qua hệ thống",
                    "#1E3A5F",
                    "refresh-cw",
                    "RFID_HISTORY",
                ),
                (
                    "Tổng lượt quét",
                    f"{int(s.get('totalScans', 0)):,}",
                    f"NFC: {int(s.get('nfcScans', 0)):,} • Mã QR: {int(s.get('qrScans', 0)):,}",
                    "#0284C7",
                    "scan-line",
                    "AUDIT_LOGS",
                ),
                (
                    "Buổi điểm danh",
                    f"{int(s.get('activeSessions', 0))} đang mở",
                    f"Tổng {int(s.get('totalSessions', 0)):,} buổi",
                    "#1E3A5F",
                    "calendar-check",
                    "ATTENDANCE",
                ),
                (
                    "Hoạt động tình nguyện",
                    f"{int(s.get('totalActivities', 0)):,}",
                    f"Chờ duyệt: {int(s.get('pendingApprovals', 0)):,}",
                    "#B45309",
                    "heart-handshake",
                    "ACTIVITIES",
                ),
                (
                    "Thiết bị đang kết nối",
                    f"{int(s.get('onlineDevices', 0)):,}",
                    "Hoạt động trong 5 phút qua",
                    "#047857",
                    "cpu",
                    "DEVICES",
                ),
            ]

            kpi_grid = QGridLayout()
            kpi_grid.setSpacing(12)
            for idx, (lbl, val, sub, color, icon_name, target_key) in enumerate(kpi_specs):
                card = make_kpi_card(
                    lbl,
                    val,
                    sub,
                    value_color=color,
                    icon_name=icon_name,
                    on_click=lambda key=target_key: self.navigate_cb(key),
                )
                kpi_grid.addWidget(card, idx // 4, idx % 4)
            for col in range(4):
                kpi_grid.setColumnStretch(col, 1)
            kpi_wrap = QWidget()
            kpi_wrap.setLayout(kpi_grid)
            self.lay.addWidget(kpi_wrap)

            # Row 2: Recent RFID Updates + Recent Sessions (exact 2-column match to Web)
            rec_row = QHBoxLayout()
            rec_row.setSpacing(14)

            rfid_card, rfid_lay = make_card(16)
            rf_hdr = QHBoxLayout()
            rf_t = QLabel("Cập nhật RFID gần đây")
            rf_t.setObjectName("SectionTitle")
            rf_hdr.addWidget(rf_t, 1)
            rf_hdr.addWidget(
                make_btn("Xem tất cả", "TableBtn", lambda: self.navigate_cb("RFID_HISTORY"))
            )
            rfid_lay.addLayout(rf_hdr)

            recent_rfid = res.data.get("recentRfidUpdates") or []
            if not recent_rfid:
                rfid_lay.addWidget(
                    EmptyStateWidget("Chưa có lịch sử cập nhật RFID", "", icon_name="credit-card")
                )
            else:
                for u in recent_rfid[:8]:
                    stu = u.get("student") or {}
                    sno = u.get("studentNo") or stu.get("studentNo") or "—"
                    row_f = QFrame()
                    row_f.setStyleSheet("border: none; border-bottom: 1px solid #F1F5F9;")
                    rl = QHBoxLayout(row_f)
                    rl.setContentsMargins(0, 6, 0, 6)
                    rl.setSpacing(8)

                    left_col = QVBoxLayout()
                    left_col.setSpacing(2)
                    l1 = QLabel(f"<b>{stu.get('fullName') or '—'}</b> <span style='color:#64748B'>({sno})</span>")
                    l1.setTextFormat(Qt.TextFormat.RichText)
                    old_r = u.get("oldRfid")
                    new_r = u.get("newRfid")
                    uid_txt = f"{old_r} → {new_r or 'Đã gỡ'}" if old_r else f"Mới: {new_r or '—'}"
                    l2 = QLabel(f"{uid_txt} • {fmt_datetime(u.get('createdAt'))}")
                    l2.setStyleSheet("color: #64748B; font-size: 11px;")
                    left_col.addWidget(l1)
                    left_col.addWidget(l2)
                    rl.addLayout(left_col, 1)

                    ut = str(u.get("updateType") or "")
                    bg, fg = (
                        ("#ECFDF5", "#047857")
                        if "REGISTER" in ut or "UPDATE" in ut
                        else ("#FEF3C7", "#B45309")
                        if "REPLACE" in ut
                        else ("#FFF1F2", "#BE123C")
                        if "REMOVE" in ut
                        else ("#F1F5F9", "#475569")
                    )
                    rl.addWidget(make_badge(vn_label(ut), bg, fg))
                    rfid_lay.addWidget(row_f)
            rfid_lay.addStretch()

            sess_card, sess_lay = make_card(16)
            sh = QHBoxLayout()
            st = QLabel("Buổi điểm danh gần đây")
            st.setObjectName("SectionTitle")
            sh.addWidget(st, 1)
            sh.addWidget(
                make_btn("Mở điểm danh →", "TableBtn", lambda: self.navigate_cb("ATTENDANCE"))
            )
            sess_lay.addLayout(sh)

            recent_sessions = res.data.get("recentSessions") or []
            if not recent_sessions:
                sess_lay.addWidget(
                    EmptyStateWidget(
                        "Chưa có buổi điểm danh nào",
                        "Tạo buổi điểm danh mới để bắt đầu quét thẻ NFC hoặc mã QR.",
                        icon_name="calendar-check",
                    )
                )
            else:
                for rs in recent_sessions[:6]:
                    row_f = QFrame()
                    row_f.setStyleSheet("border: none; border-bottom: 1px solid #F1F5F9;")
                    rl = QHBoxLayout(row_f)
                    rl.setContentsMargins(0, 7, 0, 7)
                    rl.setSpacing(8)

                    lcol = QVBoxLayout()
                    lcol.setSpacing(2)
                    nm = QLabel(str(rs.get("name") or ""))
                    nm.setStyleSheet("font-weight: 600; font-size: 12.5px; color: #0F172A;")
                    nm.setWordWrap(True)
                    dt_lbl = QLabel(fmt_datetime(rs.get("createdAt")))
                    dt_lbl.setStyleSheet("color: #64748B; font-size: 11px;")
                    lcol.addWidget(nm)
                    lcol.addWidget(dt_lbl)
                    rl.addLayout(lcol, 1)

                    cnt_val = (rs.get("_count") or {}).get("attendanceRecords", 0)
                    st_code = str(rs.get("status") or "")
                    rl.addWidget(make_badge(f"{cnt_val} lượt", "#E0F2FE", "#1E3A5F"))
                    rl.addWidget(
                        make_badge(
                            vn_label(st_code),
                            "#ECFDF5" if st_code == "OPEN" else "#F1F5F9",
                            "#047857" if st_code == "OPEN" else "#475569",
                        )
                    )
                    sess_lay.addWidget(row_f)
            sess_lay.addStretch()

            rec_row.addWidget(rfid_card, 1)
            rec_row.addWidget(sess_card, 1)
            rec_wrap = QWidget()
            rec_wrap.setLayout(rec_row)
            self.lay.addWidget(rec_wrap)

            # Row 3: Department RFID Coverage Bars
            dept_card, dept_lay = make_card(16)
            dh = QHBoxLayout()
            d_title = QLabel("Phân bố sinh viên & tỷ lệ gắn thẻ RFID theo đơn vị")
            d_title.setObjectName("SectionTitle")
            dh.addWidget(d_title, 1)
            dept_lay.addLayout(dh)

            depts = (res.data.get("charts") or {}).get("rfidByDepartment") or []
            if not depts:
                dept_lay.addWidget(EmptyStateWidget("Chưa có dữ liệu đơn vị", "", icon_name="building-2"))
            else:
                dgrid = QGridLayout()
                dgrid.setHorizontalSpacing(22)
                dgrid.setVerticalSpacing(10)
                for idx, d in enumerate(depts[:10]):
                    box = QWidget()
                    bl = QVBoxLayout(box)
                    bl.setContentsMargins(0, 0, 0, 0)
                    bl.setSpacing(4)
                    tot = max(1, int(d.get("total", 0)))
                    wr = int(d.get("withRfid", 0))
                    ratio = int(round(wr * 100 / tot))

                    r = QHBoxLayout()
                    name = QLabel(str(d.get("department") or "Khác"))
                    name.setStyleSheet("font-weight: 600; font-size: 12px; color: #0F172A;")
                    cnt = QLabel(f"{wr:,} / {int(d.get('total', 0)):,} SV ({ratio}%)")
                    cnt.setStyleSheet("color: #64748B; font-size: 11.5px;")
                    r.addWidget(name, 1)
                    r.addWidget(cnt)
                    bl.addLayout(r)

                    pb = QProgressBar()
                    pb.setMaximum(tot)
                    pb.setValue(wr)
                    pb.setTextVisible(False)
                    pb.setFixedHeight(7)
                    pb.setStyleSheet(
                        "QProgressBar { background: #E2E8F0; border: none; border-radius: 3px; }"
                        "QProgressBar::chunk { background: #1E3A5F; border-radius: 3px; }"
                    )
                    bl.addWidget(pb)
                    dgrid.addWidget(box, idx // 2, idx % 2)
                dgrid.setColumnStretch(0, 1)
                dgrid.setColumnStretch(1, 1)
                dept_lay.addLayout(dgrid)

            self.lay.addWidget(dept_card)
            self.lay.addStretch()

        run_async(lambda: self.api.get("/dashboard/stats"), _done, self)
