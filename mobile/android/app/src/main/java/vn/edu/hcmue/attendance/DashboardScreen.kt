package vn.edu.hcmue.attendance

import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout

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
            host.api.onUi {
                swipe.isRefreshing = false
                content.removeAllViews()
                if (!res.ok) {
                    val errCard = UiKit.card(ctx)
                    errCard.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    content.addView(errCard)
                    return@onUi
                }
                val d = res.json.optJSONObject("data") ?: res.json
                val totalStudents = d.optInt("totalStudents", 0)
                val rfidAssigned = d.optInt("rfidAssigned", d.optInt("studentsWithRfid", 0))
                val totalSessions = d.optInt("totalSessions", 0)
                val totalAttendance = d.optInt("totalAttendanceRecords", d.optInt("totalScans", 0))
                val totalActivities = d.optInt("totalActivities", 0)
                val totalVolDays = d.optDouble("totalVolunteerDays", 0.0)

                content.addView(UiKit.titleText(ctx, "Tổng quan hệ thống", 18f))
                content.addView(UiKit.mutedText(ctx, "Trường Đại học Sư phạm TP. Hồ Chí Minh"))
                content.addView(UiKit.spacer(ctx, 12))

                fun addKpiRow(aTitle: String, aVal: String, bTitle: String, bVal: String) {
                    val row = UiKit.hRow(ctx)
                    fun kpi(t: String, v: String): LinearLayout = UiKit.card(ctx, 12).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                            marginEnd = UiKit.dp(ctx, 6)
                            bottomMargin = UiKit.dp(ctx, 10)
                        }
                        addView(UiKit.mutedText(ctx, t, 11.5f))
                        addView(UiKit.spacer(ctx, 4))
                        addView(UiKit.titleText(ctx, v, 20f, UiKit.NAVY))
                    }
                    row.addView(kpi(aTitle, aVal))
                    row.addView(kpi(bTitle, bVal).apply {
                        (layoutParams as LinearLayout.LayoutParams).marginEnd = 0
                    })
                    content.addView(row)
                }

                addKpiRow("Tổng sinh viên", "%,d".format(totalStudents), "Đã gắn thẻ RFID", "%,d".format(rfidAssigned))
                addKpiRow("Buổi điểm danh", "%,d".format(totalSessions), "Lượt điểm danh", "%,d".format(totalAttendance))
                addKpiRow("Hoạt động TN", "%,d".format(totalActivities), "Tổng ngày TN", "%.1f".format(totalVolDays))

                val quickCard = UiKit.card(ctx)
                quickCard.addView(UiKit.titleText(ctx, "Thao tác nhanh", 14.5f))
                quickCard.addView(UiKit.spacer(ctx, 10))

                val actions = listOf(
                    "Quét điểm danh NFC / QR" to NavRoute.ATTENDANCE,
                    "Tra cứu & Quản lý sinh viên" to NavRoute.STUDENTS,
                    "Quản lý hoạt động tình nguyện" to NavRoute.ACTIVITIES,
                    "Kết quả & Ngày tình nguyện" to NavRoute.VOLUNTEER_RESULTS,
                    "Đăng ký mượn phòng" to NavRoute.ROOMS,
                )
                for ((label, route) in actions) {
                    val btn = UiKit.outlineBtn(ctx, label) { host.navigateTo(route) }
                    btn.layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = UiKit.dp(ctx, 8) }
                    quickCard.addView(btn)
                }
                content.addView(quickCard)
            }
        }
    }
}
