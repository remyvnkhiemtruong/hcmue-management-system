package vn.edu.hcmue.attendance

import android.content.res.ColorStateList
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray

class DashboardScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var content: LinearLayout

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        content = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(content)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { loadStats() }
        loadStats()
        return swipe
    }

    private fun loadStats() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/dashboard/stats")
            host.runOnUiAlive {
                swipe.isRefreshing = false
                content.removeAllViews()
                if (!res.ok) {
                    val errCard = UiKit.card(ctx)
                    errCard.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    content.addView(errCard)
                    return@runOnUiAlive
                }
                val s = res.json.optJSONObject("stats") ?: res.json.optJSONObject("data") ?: res.json
                val totalStudents = s.optInt("totalStudents", 0)
                val withRfid = s.optInt("studentsWithRfid", 0)
                val pctRfid = if (totalStudents > 0) (withRfid * 100 / totalStudents) else 0
                val totalSessions = s.optInt("totalSessions", 0)
                val activeSessions = s.optInt("activeSessions", 0)
                val totalScans = s.optInt("totalScans", 0)
                val totalActivities = s.optInt("totalActivities", 0)
                val openActivities = s.optInt("openRegActivities", 0)
                val pendingApprovals = s.optInt("pendingApprovals", 0)

                content.addView(UiKit.titleText(ctx, "Tổng quan hệ thống", 18f))
                content.addView(UiKit.mutedText(ctx, "Trường Đại học Sư phạm Thành phố Hồ Chí Minh"))
                content.addView(UiKit.spacer(ctx, 10))

                fun addKpiRow(aTitle: String, aVal: String, aSub: String, bTitle: String, bVal: String, bSub: String) {
                    val row = UiKit.hRow(ctx)
                    fun kpi(t: String, v: String, sub: String): LinearLayout = UiKit.card(ctx, 12).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                            marginEnd = UiKit.dp(ctx, 6)
                            bottomMargin = UiKit.dp(ctx, 8)
                        }
                        addView(UiKit.mutedText(ctx, t, 11.5f))
                        addView(UiKit.spacer(ctx, 3))
                        addView(UiKit.titleText(ctx, v, 20f, UiKit.ACCENT_TEXT))
                        addView(UiKit.mutedText(ctx, sub, 11f))
                    }
                    row.addView(kpi(aTitle, aVal, aSub))
                    row.addView(kpi(bTitle, bVal, bSub).apply {
                        (layoutParams as LinearLayout.LayoutParams).marginEnd = 0
                    })
                    content.addView(row)
                }

                addKpiRow(
                    "Tổng sinh viên", "%,d".format(totalStudents), "Toàn trường",
                    "Đã gắn thẻ RFID", "%,d".format(withRfid), "$pctRfid% tổng số SV"
                )
                addKpiRow(
                    "Buổi điểm danh", "%,d".format(totalSessions), "$activeSessions buổi đang mở",
                    "Tổng lượt quét", "%,d".format(totalScans), "NFC: ${s.optInt("nfcScans")} • QR: ${s.optInt("qrScans")}"
                )
                addKpiRow(
                    "Hoạt động tình nguyện", "%,d".format(totalActivities), "$openActivities đang mở ĐK",
                    "Chờ xét duyệt", "%,d".format(pendingApprovals), "${s.optInt("onlineDevices")} thiết bị online"
                )

                // Department RFID Coverage Chart (progress = withRfid, secondaryProgress = total)
                val charts = res.json.optJSONObject("charts")
                val byDept = charts?.optJSONArray("rfidByDepartment") ?: JSONArray()
                if (byDept.length() > 0) {
                    val chartCard = UiKit.card(ctx)
                    chartCard.addView(UiKit.titleText(ctx, "Phân bố sinh viên & thẻ theo đơn vị", 14f))
                    chartCard.addView(UiKit.mutedText(ctx, "Xanh lá: đã gắn thẻ RFID • Xanh dương nhạt: tổng sinh viên", 11f))
                    chartCard.addView(UiKit.spacer(ctx, 8))
                    val maxTotal = (0 until byDept.length()).maxOfOrNull { byDept.getJSONObject(it).optInt("total", 1) } ?: 1
                    for (i in 0 until minOf(byDept.length(), 8)) {
                        val item = byDept.getJSONObject(i)
                        val dept = item.optStr("department", "Khác").ifBlank { "Khác" }
                        val tot = item.optInt("total", 0)
                        val rf = item.optInt("withRfid", 0)
                        val pct = if (tot > 0) (rf * 100 / tot) else 0
                        val r = UiKit.hRow(ctx)
                        r.addView(UiKit.bodyText(ctx, dept, 12f).apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        })
                        r.addView(UiKit.mutedText(ctx, "$rf / $tot ($pct%)", 11.5f))
                        chartCard.addView(r)
                        val pb = ProgressBar(ctx, null, android.R.attr.progressBarStyleHorizontal).apply {
                            max = maxOf(1, maxTotal)
                            progress = rf
                            secondaryProgress = tot
                            progressTintList = ColorStateList.valueOf(UiKit.EMERALD)
                            secondaryProgressTintList = ColorStateList.valueOf(UiKit.SKY)
                            progressBackgroundTintList = ColorStateList.valueOf(UiKit.SLATE_200)
                            layoutParams = LinearLayout.LayoutParams(
                                ViewGroup.LayoutParams.MATCH_PARENT,
                                UiKit.dp(ctx, 8)
                            ).apply { bottomMargin = UiKit.dp(ctx, 8) }
                        }
                        chartCard.addView(pb)
                    }
                    content.addView(chartCard)
                }

                // Recent Attendance Sessions
                val recentSessions = res.json.optJSONArray("recentSessions") ?: JSONArray()
                if (recentSessions.length() > 0) {
                    val sCard = UiKit.card(ctx)
                    val sHead = UiKit.hRow(ctx)
                    sHead.addView(UiKit.titleText(ctx, "Buổi điểm danh gần đây", 14f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    if (host.api.session?.canManageAttendance == true) {
                        sHead.addView(UiKit.outlineBtn(ctx, "Mở điểm danh →") { host.navigateTo(NavRoute.ATTENDANCE) })
                    }
                    sCard.addView(sHead)
                    sCard.addView(UiKit.spacer(ctx, 8))
                    for (i in 0 until recentSessions.length()) {
                        val rs = recentSessions.getJSONObject(i)
                        val cnt = rs.optJSONObject("_count")?.optInt("attendanceRecords", 0) ?: 0
                        val st = rs.optStr("status")
                        val row = UiKit.hRow(ctx)
                        row.setPadding(0, UiKit.dp(ctx, 4), 0, UiKit.dp(ctx, 4))
                        val col = LinearLayout(ctx).apply {
                            orientation = LinearLayout.VERTICAL
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        }
                        col.addView(UiKit.bodyText(ctx, rs.optStr("name", "—"), 12.5f))
                        col.addView(UiKit.mutedText(ctx, "${UiKit.vnStatus(st)} • ${UiKit.formatDateTimeVN(rs.optStr("createdAt"))}", 11f))
                        row.addView(col)
                        row.addView(UiKit.badge(ctx, "$cnt lượt", UiKit.SKY_BG, UiKit.ACCENT_TEXT))
                        sCard.addView(row)
                    }
                    content.addView(sCard)
                }

                // Recent Card Updates (RFID History)
                val recentRfid = res.json.optJSONArray("recentRfidUpdates") ?: JSONArray()
                if (recentRfid.length() > 0) {
                    val rCard = UiKit.card(ctx)
                    val rHead = UiKit.hRow(ctx)
                    rHead.addView(UiKit.titleText(ctx, "Cập nhật thẻ RFID gần đây", 14f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    val sess = host.api.session
                    if (sess != null && sess.isRealAdmin && (sess.isSuperAdmin || sess.canManageAttendance)) {
                        rHead.addView(UiKit.outlineBtn(ctx, "Lịch sử →") { host.navigateTo(NavRoute.RFID_HISTORY) })
                    }
                    rCard.addView(rHead)
                    rCard.addView(UiKit.spacer(ctx, 8))
                    for (i in 0 until recentRfid.length()) {
                        val item = recentRfid.getJSONObject(i)
                        val stu = item.optJSONObject("student")
                        val fullName = stu?.optStr("fullName").orEmpty().ifBlank { item.optStr("studentNo", "—") }
                        val mssv = item.optStr("studentNo")
                        val updType = item.optStr("updateType")
                        val oldUid = item.optStr("oldRfid").ifBlank { "—" }
                        val newUid = item.optStr("newRfid").ifBlank { "—" }
                        val row = UiKit.hRow(ctx)
                        row.setPadding(0, UiKit.dp(ctx, 4), 0, UiKit.dp(ctx, 4))
                        val col = LinearLayout(ctx).apply {
                            orientation = LinearLayout.VERTICAL
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        }
                        col.addView(UiKit.bodyText(ctx, "$fullName ($mssv)", 12.5f))
                        col.addView(UiKit.mutedText(ctx, "$oldUid → $newUid • ${UiKit.formatDateTimeVN(item.optStr("createdAt"))}", 11f))
                        row.addView(col)
                        row.addView(UiKit.badge(ctx, UiKit.vnStatus(updType), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
                        rCard.addView(row)
                    }
                    content.addView(rCard)
                }
            }
        }
    }
}
