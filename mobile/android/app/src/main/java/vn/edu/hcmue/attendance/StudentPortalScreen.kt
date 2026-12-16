package vn.edu.hcmue.attendance

import android.view.View
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject

class StudentPortalScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootBox: LinearLayout
    private var activeTab = "ONGOING" // ONGOING | MY_REG
    private var openActivities = listOf<JSONObject>()
    private var myData: JSONObject? = null

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        rootBox = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(rootBox)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val rOpen = host.api.get("/activities/public/list")
            val rMy = host.api.post("/activities/public/my-registrations")
            host.api.onUi {
                swipe.isRefreshing = false
                val arr = rOpen.json.optJSONArray("data") ?: JSONArray()
                openActivities = (0 until arr.length()).map { arr.getJSONObject(it) }
                myData = if (rMy.ok) rMy.json else null
                render()
            }
        }
    }

    private fun render() {
        rootBox.removeAllViews()
        val tabRow = UiKit.hRow(ctx)
        val b1 = if (activeTab == "ONGOING") {
            UiKit.primaryBtn(ctx, "Đang mở (${openActivities.size})") { activeTab = "ONGOING"; render() }
        } else {
            UiKit.outlineBtn(ctx, "Đang mở (${openActivities.size})") { activeTab = "ONGOING"; render() }
        }
        val b2 = if (activeTab == "MY_REG") {
            UiKit.primaryBtn(ctx, "Lịch đã đăng ký") { activeTab = "MY_REG"; render() }
        } else {
            UiKit.outlineBtn(ctx, "Lịch đã đăng ký") { activeTab = "MY_REG"; render() }
        }
        b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        tabRow.addView(b1); tabRow.addView(b2)
        rootBox.addView(tabRow)
        rootBox.addView(UiKit.spacer(ctx, 10))

        if (activeTab == "ONGOING") renderOngoing() else renderMyRegistrations()
    }

    private fun renderOngoing() {
        if (openActivities.isEmpty()) {
            val c = UiKit.card(ctx)
            c.addView(UiKit.mutedText(ctx, "Hiện chưa có hoạt động nào đang mở đăng ký."))
            rootBox.addView(c)
            return
        }
        for (a in openActivities) {
            val c = UiKit.card(ctx)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, a.optString("name"), 14.5f, UiKit.NAVY).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.badge(ctx, "Đang mở", UiKit.EMERALD_BG, UiKit.EMERALD))
            c.addView(top)
            c.addView(UiKit.spacer(ctx, 4))
            c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(a.optString("activityDate"))} • ${a.optString("location").ifBlank { "—" }}"))
            val shiftCount = a.optInt("shiftCount", 0)
            val days = a.optDouble("volunteerDays", 0.0)
            c.addView(UiKit.mutedText(ctx, "${a.optInt("registeredCount", 0)} SV đăng ký • $shiftCount ca${if (days > 0) " • $days ngày TN/buổi" else ""}"))
            val desc = a.optString("description").trim()
            if (desc.isNotBlank()) {
                c.addView(UiKit.spacer(ctx, 6))
                c.addView(UiKit.bodyText(ctx, if (desc.length > 180) desc.take(180) + "..." else desc, 12.5f))
            }
            c.addView(UiKit.spacer(ctx, 8))
            c.addView(UiKit.primaryBtn(ctx, if (shiftCount > 0) "Đăng ký & chọn ca →" else "Đăng ký ngay →") {
                if (shiftCount > 0) openShiftRegistrationDialog(a.optString("id"), a.optString("name"))
                else registerDirectActivity(a.optString("id"))
            })
            rootBox.addView(c)
        }
    }

    private fun registerDirectActivity(actId: String) {
        host.api.runAsync {
            val r = host.api.post("/activities/public/$actId/register")
            host.api.onUi {
                UiKit.toast(ctx, r.message)
                if (r.ok) load()
            }
        }
    }

    private fun openShiftRegistrationDialog(actId: String, actName: String) {
        host.api.runAsync {
            val r = host.api.get("/activities/public/$actId/shifts")
            host.api.onUi {
                if (!r.ok) {
                    UiKit.toast(ctx, r.message)
                    return@onUi
                }
                val shiftsArr = r.json.optJSONArray("shifts") ?: JSONArray()
                val selectedShiftIds = mutableSetOf<String>()
                val chosenGroups = mutableMapOf<String, String>()

                val scroll = ScrollView(ctx)
                val box = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    val p = UiKit.dp(ctx, 16)
                    setPadding(p, p, p, p)
                }

                for (i in 0 until shiftsArr.length()) {
                    val sh = shiftsArr.getJSONObject(i)
                    val shId = sh.optString("id")
                    val cap = if (sh.isNull("capacity")) 0 else sh.optInt("capacity")
                    val regCnt = sh.optInt("registeredCount", 0)
                    val full = cap > 0 && regCnt >= cap
                    val groups = sh.optJSONArray("groups") ?: JSONArray()
                    val groupCounts = sh.optJSONObject("groupCounts")

                    val shCard = UiKit.card(ctx, 10)
                    val cb = CheckBox(ctx).apply {
                        text = "${sh.optString("dayOfWeek")} (${UiKit.formatDateVN(sh.optString("shiftDate"))}) • Ca ${sh.optString("sessionLabel")} (${sh.optString("timeRange")}) — $regCnt${if (cap > 0) "/$cap" else ""} SV"
                        isEnabled = !full
                        setOnCheckedChangeListener { _, checked ->
                            if (checked) selectedShiftIds.add(shId) else selectedShiftIds.remove(shId)
                        }
                    }
                    shCard.addView(cb)

                    if (groups.length() > 0 && !full) {
                        val grpBtn = UiKit.outlineBtn(ctx, "Chọn nhóm công việc...") {
                            val labels = (0 until groups.length()).map { gi ->
                                val g = groups.getJSONObject(gi)
                                val gc = groupCounts?.optInt(g.optString("id"), 0) ?: 0
                                val gMax = if (g.isNull("maxPerShift")) "∞" else g.optInt("maxPerShift").toString()
                                val gDays = if (!g.isNull("volunteerDays")) " • ${g.optDouble("volunteerDays")} ngày TN" else ""
                                "${g.optString("name")} ($gc/$gMax$gDays)"
                            }.toTypedArray()
                            AlertDialog.Builder(ctx)
                                .setTitle("Chọn nhóm")
                                .setItems(labels) { _, which ->
                                    val g = groups.getJSONObject(which)
                                    chosenGroups[shId] = g.optString("id")
                                    cb.isChecked = true
                                    selectedShiftIds.add(shId)
                                }
                                .show()
                        }
                        shCard.addView(grpBtn)
                    }
                    box.addView(shCard)
                }
                scroll.addView(box)

                AlertDialog.Builder(ctx)
                    .setTitle(actName)
                    .setView(scroll)
                    .setPositiveButton("Xác nhận đăng ký") { _, _ ->
                        if (selectedShiftIds.isEmpty()) {
                            UiKit.toast(ctx, "Vui lòng chọn ít nhất 1 ca")
                            return@setPositiveButton
                        }
                        val sgObj = JSONObject()
                        for ((k, v) in chosenGroups) sgObj.put(k, v)
                        val body = JSONObject()
                            .put("shiftIds", JSONArray(selectedShiftIds.toList()))
                            .put("shiftGroups", sgObj)
                        host.api.runAsync {
                            val regRes = host.api.post("/activities/public/$actId/shifts/register", body)
                            host.api.onUi {
                                UiKit.toast(ctx, regRes.message)
                                if (regRes.ok) {
                                    activeTab = "MY_REG"
                                    load()
                                }
                            }
                        }
                    }
                    .setNegativeButton("Đóng", null)
                    .show()
            }
        }
    }

    private fun renderMyRegistrations() {
        val data = myData
        if (data == null) {
            val c = UiKit.card(ctx)
            c.addView(UiKit.mutedText(ctx, "Không có dữ liệu đăng ký cho tài khoản hiện tại."))
            rootBox.addView(c)
            return
        }
        val shifts = data.optJSONArray("shiftRegistrations") ?: JSONArray()
        val acts = data.optJSONArray("registrations") ?: JSONArray()

        rootBox.addView(UiKit.titleText(ctx, "Ca tình nguyện đã đăng ký (${shifts.length()})", 14.5f))
        rootBox.addView(UiKit.spacer(ctx, 8))

        for (i in 0 until shifts.length()) {
            val s = shifts.getJSONObject(i)
            val c = UiKit.card(ctx, 12)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, s.optString("activityName"), 13.5f, UiKit.NAVY).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val attSt = s.optString("attendanceStatus")
            val (aLbl, aBg, aFg) = when (attSt) {
                "PRESENT" -> Triple("Có mặt", UiKit.EMERALD_BG, UiKit.EMERALD)
                "ABSENT" -> Triple("Vắng", UiKit.ROSE_BG, UiKit.ROSE)
                else -> Triple("Chưa diễn ra", UiKit.SLATE_100, UiKit.SLATE_700)
            }
            top.addView(UiKit.badge(ctx, aLbl, aBg, aFg))
            c.addView(top)
            c.addView(UiKit.spacer(ctx, 4))
            c.addView(UiKit.bodyText(ctx, "${s.optString("dayOfWeek")} (${UiKit.formatDateVN(s.optString("shiftDate"))}) • Ca ${s.optString("sessionLabel")} (${s.optString("timeRange")})", 12.5f))
            val grpName = s.optString("groupName")
            if (grpName.isNotBlank()) {
                c.addView(UiKit.mutedText(ctx, "Nhóm: $grpName"))
            }
            c.addView(UiKit.mutedText(ctx, "${s.optDouble("volunteerDaysPerShift", 0.0)} ngày TN / buổi"))

            val availGroups = s.optJSONArray("availableGroups") ?: JSONArray()
            val btnRow = UiKit.hRow(ctx)
            if (s.optString("groupId").isBlank() && availGroups.length() > 0) {
                btnRow.addView(UiKit.outlineBtn(ctx, "Chọn nhóm", UiKit.AMBER, UiKit.AMBER) {
                    val names = (0 until availGroups.length()).map { availGroups.getJSONObject(it).optString("name") }.toTypedArray()
                    AlertDialog.Builder(ctx)
                        .setTitle("Chọn nhóm công việc")
                        .setItems(names) { _, idx ->
                            val gid = availGroups.getJSONObject(idx).optString("id")
                            host.api.runAsync {
                                val r = host.api.patch(
                                    "/activities/public/shifts/select-group",
                                    JSONObject().put("registrationId", s.optString("id")).put("groupId", gid)
                                )
                                host.api.onUi {
                                    UiKit.toast(ctx, r.message)
                                    if (r.ok) load()
                                }
                            }
                        }
                        .show()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginEnd = UiKit.dp(ctx, 6)
                    }
                })
            }
            if (s.optBoolean("canCancel", false)) {
                btnRow.addView(UiKit.dangerBtn(ctx, "Hủy ca") {
                    UiKit.confirm(ctx, "Hủy ca tình nguyện", "Bạn chắc chắn muốn hủy ca này?") {
                        host.api.runAsync {
                            val r = host.api.post("/activities/public/shifts/cancel", JSONObject().put("registrationId", s.optString("id")))
                            host.api.onUi {
                                UiKit.toast(ctx, r.message)
                                if (r.ok) load()
                            }
                        }
                    }
                })
            }
            if (btnRow.childCount > 0) {
                c.addView(UiKit.spacer(ctx, 6))
                c.addView(btnRow)
            }
            rootBox.addView(c)
        }

        if (acts.length() > 0) {
            rootBox.addView(UiKit.spacer(ctx, 8))
            rootBox.addView(UiKit.titleText(ctx, "Hoạt động đã đăng ký (${acts.length()})", 14.5f))
            rootBox.addView(UiKit.spacer(ctx, 6))
            for (i in 0 until acts.length()) {
                val r = acts.getJSONObject(i)
                val a = r.optJSONObject("activity") ?: continue
                val c = UiKit.card(ctx, 11)
                c.addView(UiKit.titleText(ctx, a.optString("name"), 13.5f))
                c.addView(UiKit.mutedText(ctx, "Đăng ký lúc ${UiKit.formatDateTimeVN(r.optString("registrationTime"))} • ${UiKit.vnStatus(r.optString("status"))}"))
                rootBox.addView(c)
            }
        }
    }
}

class VolunteerLookupScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var resultBox: LinearLayout
    private var fromDate = ""
    private var toDate = ""

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }

        val filterCard = UiKit.card(ctx)
        filterCard.addView(UiKit.titleText(ctx, "Tra cứu ngày tình nguyện", 16f))
        filterCard.addView(UiKit.mutedText(ctx, "Lọc theo khoảng thời gian (tùy chọn, định dạng YYYY-MM-DD)"))
        filterCard.addView(UiKit.spacer(ctx, 8))
        val fromIn = UiKit.input(ctx, "Từ ngày (VD: 2026-01-01)")
        val toIn = UiKit.input(ctx, "Đến ngày (VD: 2026-12-31)")
        filterCard.addView(fromIn)
        filterCard.addView(toIn)
        filterCard.addView(UiKit.primaryBtn(ctx, "Tra cứu") {
            fromDate = fromIn.text.toString().trim()
            toDate = toIn.text.toString().trim()
            load()
        })
        root.addView(filterCard)

        resultBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(resultBox)

        scroll.addView(root)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        val body = JSONObject()
        if (fromDate.isNotBlank()) body.put("fromDate", fromDate)
        if (toDate.isNotBlank()) body.put("toDate", toDate)
        host.api.runAsync {
            val res = host.api.post("/volunteer/lookup", body)
            host.api.onUi {
                swipe.isRefreshing = false
                resultBox.removeAllViews()
                if (!res.ok) {
                    val c = UiKit.card(ctx)
                    c.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    resultBox.addView(c)
                    return@onUi
                }
                val stu = res.json.optJSONObject("student")
                val records = res.json.optJSONArray("records") ?: JSONArray()
                val totalDays = res.json.optDouble("totalVolunteerDays", res.json.optDouble("totalDays", 0.0))

                val summary = UiKit.card(ctx)
                summary.background = UiKit.roundedBg(UiKit.NAVY, 14, ctx)
                summary.addView(UiKit.titleText(ctx, stu?.optString("fullName") ?: host.api.session?.fullName ?: "", 16f, UiKit.WHITE))
                summary.addView(UiKit.bodyText(ctx, "MSSV: ${stu?.optString("studentNo") ?: host.api.session?.username ?: ""}", 12.5f, UiKit.SKY_BG))
                summary.addView(UiKit.spacer(ctx, 8))
                summary.addView(UiKit.titleText(ctx, "$totalDays ngày tình nguyện (${records.length()} hoạt động)", 18f, UiKit.WHITE))
                resultBox.addView(summary)

                for (i in 0 until records.length()) {
                    val r = records.getJSONObject(i)
                    val c = UiKit.card(ctx, 12)
                    val row = UiKit.hRow(ctx)
                    row.addView(UiKit.titleText(ctx, r.optString("activityName"), 13.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    row.addView(UiKit.badge(ctx, "+${r.optDouble("volunteerDays", 0.0)} ngày", UiKit.EMERALD_BG, UiKit.EMERALD))
                    c.addView(row)
                    c.addView(UiKit.mutedText(ctx, UiKit.formatDateVN(r.optString("activityDate"))))
                    resultBox.addView(c)
                }
            }
        }
    }
}
