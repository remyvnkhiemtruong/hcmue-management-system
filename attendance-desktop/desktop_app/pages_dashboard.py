from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QProgressBar,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)

from .api import ApiClient, fmt_datetime, run_async, vn_label
from .theme import make_badge, make_btn, make_card, make_kpi_card, page_header


class DashboardPage(QWidget):
    def __init__(self, api: ApiClient, navigate_cb):
        super().__init__()
        self.api = api
        self.navigate_cb = navigate_cb
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        self.inner = QWidget()
        self.lay = QVBoxLayout(self.inner)
        self.lay.setContentsMargins(20, 16, 20, 20)
        self.lay.setSpacing(14)
        scroll.setWidget(self.inner)
        root.addWidget(scroll)

        self.refresh()

    def _clear(self):
        while self.lay.count():
            item = self.lay.takeAt(0)
            w = item.widget()
            if w:
                w.deleteLater()

    def refresh(self):
        self._clear()
        self.lay.addWidget(
            page_header(
                "Tổng quan hệ thống",
                "Trường Đại học Sư phạm Thành phố Hồ Chí Minh",
                [make_btn("Làm mới", "OutlineBtn", self.refresh)],
            )
        )
        loading = QLabel("Đang tải dữ liệu tổng quan...")
        loading.setObjectName("Muted")
        self.lay.addWidget(loading)
        self.lay.addStretch()

        def _fetch():
            return self.api.get("/dashboard/stats")

        def _done(res):
            self._clear()
            self.lay.addWidget(
                page_header(
                    "Tổng quan hệ thống",
                    "Trường Đại học Sư phạm Thành phố Hồ Chí Minh",
                    [make_btn("Làm mới", "OutlineBtn", self.refresh)],
                )
            )
            if not res.ok:
                err_card, el = make_card()
                lbl = QLabel(res.message)
                lbl.setStyleSheet("color: #BE123C; font-weight: 600;")
                el.addWidget(lbl)
                self.lay.addWidget(err_card)
                self.lay.addStretch()
                return

            s = res.data.get("stats") or {}
            total_sv = int(s.get("totalStudents", 0))
            with_rfid = int(s.get("studentsWithRfid", 0))
            pct = int(round(with_rfid * 100 / total_sv)) if total_sv else 0

            kpi_grid = QGridLayout()
            kpi_grid.setSpacing(12)
            kpi_grid.addWidget(make_kpi_card("Tổng sinh viên", f"{total_sv:,}", "Toàn trường", "#1E3A5F"), 0, 0)
            kpi_grid.addWidget(make_kpi_card("Đã gắn thẻ RFID", f"{with_rfid:,}", f"{pct}% tổng số sinh viên", "#047857"), 0, 1)
            kpi_grid.addWidget(
                make_kpi_card("Buổi điểm danh", f"{int(s.get('totalSessions', 0)):,}", f"{int(s.get('activeSessions', 0))} buổi đang mở", "#0284C7"),
                0,
                2,
            )
            kpi_grid.addWidget(
                make_kpi_card("Hoạt động tình nguyện", f"{int(s.get('totalActivities', 0)):,}", f"{int(s.get('openRegActivities', 0))} đang mở đăng ký", "#B45309"),
                0,
                3,
            )
            kpi_wrap = QWidget()
            kpi_wrap.setLayout(kpi_grid)
            self.lay.addWidget(kpi_wrap)

            # Two-column middle row: Department coverage + Recent Sessions
            mid_row = QHBoxLayout()
            mid_row.setSpacing(14)

            dept_card, dept_lay = make_card()
            d_title = QLabel("Phân bố sinh viên & thẻ theo đơn vị")
            d_title.setObjectName("SectionTitle")
            dept_lay.addWidget(d_title)
            depts = (res.data.get("charts") or {}).get("rfidByDepartment") or []
            max_total = max((int(d.get("total", 1)) for d in depts), default=1)
            for d in depts[:10]:
                r = QHBoxLayout()
                name = QLabel(str(d.get("department") or "Khác"))
                name.setStyleSheet("font-weight: 600; font-size: 12px;")
                cnt = QLabel(f"{int(d.get('withRfid', 0)):,} / {int(d.get('total', 0)):,} SV")
                cnt.setObjectName("Muted")
                r.addWidget(name, 1)
                r.addWidget(cnt)
                dept_lay.addLayout(r)
                pb = QProgressBar()
                pb.setMaximum(max(1, max_total))
                pb.setValue(int(d.get("total", 0)))
                pb.setTextVisible(False)
                pb.setFixedHeight(7)
                pb.setStyleSheet("QProgressBar{background:#E2E8F0;border-radius:3px;} QProgressBar::chunk{background:#1E3A5F;border-radius:3px;}")
                dept_lay.addWidget(pb)
            dept_lay.addStretch()

            sess_card, sess_lay = make_card()
            sh = QHBoxLayout()
            st = QLabel("Buổi điểm danh gần đây")
            st.setObjectName("SectionTitle")
            sh.addWidget(st, 1)
            sh.addWidget(make_btn("Mở điểm danh →", "OutlineBtn", lambda: self.navigate_cb("ATTENDANCE")))
            sess_lay.addLayout(sh)
            recent_sessions = res.data.get("recentSessions") or []
            for rs in recent_sessions:
                row = QHBoxLayout()
                nm = QLabel(str(rs.get("name") or ""))
                nm.setStyleSheet("font-weight: 600; font-size: 12.5px;")
                nm.setWordWrap(True)
                cnt_val = (rs.get("_count") or {}).get("attendanceRecords", 0)
                st_code = str(rs.get("status") or "")
                row.addWidget(nm, 1)
                row.addWidget(make_badge(f"{cnt_val} lượt", "#E0F2FE", "#1E3A5F"))
                row.addWidget(
                    make_badge(
                        vn_label(st_code),
                        "#DCFCE7" if st_code == "OPEN" else "#F1F5F9",
                        "#047857" if st_code == "OPEN" else "#475569",
                    )
                )
                sess_lay.addLayout(row)

            # Recent RFID updates inside right card
            rf_title = QLabel("Cập nhật thẻ gần đây")
            rf_title.setObjectName("SectionTitle")
            rf_title.setStyleSheet("margin-top: 10px;")
            sess_lay.addWidget(rf_title)
            for u in (res.data.get("recentRfidUpdates") or [])[:5]:
                stu = u.get("student") or {}
                lbl = QLabel(f"• {stu.get('fullName', '—')} — {vn_label(u.get('updateType'))} ({fmt_datetime(u.get('createdAt'))})")
                lbl.setObjectName("Muted")
                sess_lay.addWidget(lbl)
            sess_lay.addStretch()

            mid_row.addWidget(dept_card, 1)
            mid_row.addWidget(sess_card, 1)
            mid_wrap = QWidget()
            mid_wrap.setLayout(mid_row)
            self.lay.addWidget(mid_wrap)
            self.lay.addStretch()

        run_async(_fetch, _done, self)
