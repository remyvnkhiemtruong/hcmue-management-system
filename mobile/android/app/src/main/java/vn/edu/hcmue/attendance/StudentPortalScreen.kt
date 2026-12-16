package vn.edu.hcmue.attendance

import android.text.method.LinkMovementMethod
import android.text.util.Linkify
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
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
    private val expandedDescIds = mutableSetOf<String>()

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

    private val isStudentAccount: Boolean
        get() = host.api.session?.isStudent == true

    private fun load() {
        swipe.isRefreshing = true
        val studentMode = isStudentAccount
        host.api.runAsync {
            val rOpen = host.api.get("/activities/public/list")
            val rMy = if (studentMode) host.api.post("/activities/public/my-registrations") else null
            host.runOnUiAlive {
                swipe.isRefreshing = false
                val arr = rOpen.json.optJSONArray("data") ?: JSONArray()
                openActivities = (0 until arr.length()).map { arr.getJSONObject(it) }
                myData = if (rMy != null && rMy.ok) rMy.json else null
                if (!studentMode) activeTab = "ONGOING"
                render()
            }
        }
    }

    private fun render() {
        rootBox.removeAllViews()
        if (isStudentAccount) {
            val myShiftCount = myData?.optJSONArray("shiftRegistrations")?.length() ?: 0
            val tabRow = UiKit.hRow(ctx)
            val b1 = if (activeTab == "ONGOING") {
                UiKit.primaryBtn(ctx, "Đang mở (${openActivities.size})") { activeTab = "ONGOING"; render() }
            } else {
                UiKit.outlineBtn(ctx, "Đang mở (${openActivities.size})") { activeTab = "ONGOING"; render() }
            }
            val b2 = if (activeTab == "MY_REG") {
                UiKit.primaryBtn(ctx, "Lịch đã ĐK ($myShiftCount)") { activeTab = "MY_REG"; render() }
            } else {
                UiKit.outlineBtn(ctx, "Lịch đã ĐK ($myShiftCount)") { activeTab = "MY_REG"; render() }
            }
            b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
            b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            tabRow.addView(b1); tabRow.addView(b2)
            rootBox.addView(tabRow)
            rootBox.addView(UiKit.spacer(ctx, 10))
        } else {
            val info = UiKit.card(ctx, 12)
            info.addView(UiKit.titleText(ctx, "Hoạt động đang mở đăng ký (${openActivities.size})", 15f))
            info.addView(UiKit.mutedText(ctx, "Chế độ chỉ xem dành cho cán bộ — chỉ tài khoản sinh viên mới có thể đăng ký tham gia trực tiếp.", 12f))
            rootBox.addView(info)
        }

        if (activeTab == "ONGOING" || !isStudentAccount) renderOngoing() else renderMyRegistrations()
    }

    private fun renderOngoing() {
        if (openActivities.isEmpty()) {
            val c = UiKit.card(ctx)
            c.addView(UiKit.mutedText(ctx, "Hiện chưa có hoạt động nào đang mở đăng ký."))
            rootBox.addView(c)
            return
        }
        for (a in openActivities) {
            val actId = a.optStr("id")
            val actName = a.optStr("name")
            val c = UiKit.card(ctx)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, actName, 14.5f, UiKit.ACCENT_TEXT).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.badge(ctx, "Đang mở", UiKit.EMERALD_BG, UiKit.EMERALD))
            c.addView(top)
            c.addView(UiKit.spacer(ctx, 4))
            val loc = a.optStr("location").ifBlank { "—" }
            c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(a.optStr("activityDate"))} • $loc"))
            val shiftCount = a.optInt("shiftCount", 0)
            val days = a.optDouble("volunteerDays", 0.0)
            val capStr = if (a.isNull("capacity")) "" else "/${a.optInt("capacity")}"
            c.addView(UiKit.mutedText(ctx, "${a.optInt("registeredCount", 0)}$capStr SV đăng ký • $shiftCount ca${if (days > 0) " • $days ngày TN/buổi" else ""}"))

            val desc = a.optStr("description").trim()
            if (desc.isNotBlank()) {
                val isLong = desc.length > 180 || desc.lines().size > 3
                val expanded = actId in expandedDescIds
                c.addView(UiKit.spacer(ctx, 6))
                val descTv = UiKit.bodyText(
                    ctx,
                    if (isLong && !expanded) desc.take(180) + "..." else desc,
                    12.5f
                ).apply {
                    autoLinkMask = Linkify.WEB_URLS
                    linksClickable = true
                    setLinkTextColor(UiKit.ACCENT_TEXT)
                    movementMethod = LinkMovementMethod.getInstance()
                }
                Linkify.addLinks(descTv, Linkify.WEB_URLS)
                c.addView(descTv)
                if (isLong) {
                    val toggleTv = UiKit.titleText(
                        ctx,
                        if (expanded) "Thu gọn nội dung ▴" else "Xem chi tiết thông báo ▾",
                        12f,
                        UiKit.ACCENT_TEXT
                    ).apply {
                        setPadding(0, UiKit.dp(ctx, 4), 0, UiKit.dp(ctx, 2))
                        setOnClickListener {
                            if (expanded) expandedDescIds.remove(actId) else expandedDescIds.add(actId)
                            render()
                        }
                    }
                    c.addView(toggleTv)
                }
            }
            if (isStudentAccount) {
                c.addView(UiKit.spacer(ctx, 8))
                c.addView(UiKit.primaryBtn(ctx, if (shiftCount > 0) "Đăng ký & chọn ca →" else "Đăng ký ngay →") {
                    if (shiftCount > 0) openShiftRegistrationDialog(actId, actName)
                    else registerDirectActivity(actId)
                })
            } else {
                c.addView(UiKit.spacer(ctx, 6))
                c.addView(UiKit.mutedText(ctx, "Chỉ tài khoản sinh viên mới có thể đăng ký tham gia.", 11.5f))
            }
            rootBox.addView(c)
        }
    }

    private fun registerDirectActivity(actId: String) {
        host.api.runAsync {
            val r = host.api.post("/activities/public/$actId/register")
            host.runOnUiAlive {
                UiKit.toast(ctx, r.message)
                if (r.ok) load()
            }
        }
    }

    private fun openShiftRegistrationDialog(actId: String, actName: String) {
        host.api.runAsync {
            val r = host.api.get("/activities/public/$actId/shifts")
            host.runOnUiAlive {
                if (!r.ok) {
                    UiKit.toast(ctx, r.message)
                    return@runOnUiAlive
                }
                val shiftsArr = r.json.optJSONArray("shifts") ?: JSONArray()
                val sortedShifts = UiKit.sortShifts((0 until shiftsArr.length()).map { shiftsArr.getJSONObject(it) })
                if (sortedShifts.isEmpty()) {
                    UiKit.toast(ctx, "Hoạt động này chưa có ca trực nào")
                    return@runOnUiAlive
                }

                val selectedShiftIds = mutableSetOf<String>()
                val chosenGroups = mutableMapOf<String, String>()
                val shiftsRequiringGroup = mutableSetOf<String>()

                val scroll = ScrollView(ctx)
                val box = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    val p = UiKit.dp(ctx, 16)
                    setPadding(p, p, p, p)
                }

                for (sh in sortedShifts) {
                    val shId = sh.optStr("id")
                    val cap = if (sh.isNull("capacity")) 0 else sh.optInt("capacity", 0)
                    val regCnt = sh.optInt("registeredCount", 0)
                    val groups = sh.optJSONArray("groups") ?: JSONArray()
                    val groupCounts = sh.optJSONObject("groupCounts")
                    val myReg = sh.optJSONObject("myRegistration")
                    val allGroupsFull = groups.length() > 0 && (0 until groups.length()).all { gi ->
                        val g = groups.getJSONObject(gi)
                        val gMax = if (g.isNull("maxPerShift")) 0 else g.optInt("maxPerShift", 0)
                        val gc = groupCounts?.optInt(g.optStr("id"), 0) ?: 0
                        gMax > 0 && gc >= gMax
                    }
                    val full = (cap > 0 && regCnt >= cap) || allGroupsFull
                    val alreadyRegistered = myReg != null
                    val disabled = alreadyRegistered || full
                    if (groups.length() > 0 && !disabled) shiftsRequiringGroup.add(shId)

                    val shCard = UiKit.card(ctx, 10)
                    val statusTag = when {
                        alreadyRegistered -> " [ĐÃ ĐĂNG KÝ]"
                        full -> " [HẾT CHỖ]"
                        else -> ""
                    }
                    val label = "${sh.optStr("dayOfWeek")} (${UiKit.formatDateVN(sh.optStr("shiftDate"))}) • Ca ${sh.optStr("sessionLabel")} (${sh.optStr("timeRange").ifBlank { "—" }}) — $regCnt${if (cap > 0) "/$cap" else ""} SV$statusTag"
                    val cb = UiKit.checkBox(ctx, label, alreadyRegistered).apply {
                        isEnabled = !disabled
                        if (alreadyRegistered) setTextColor(UiKit.EMERALD)
                        else if (full) setTextColor(UiKit.SLATE_500)
                        setOnCheckedChangeListener { _, checked ->
                            if (!disabled) {
                                if (checked) selectedShiftIds.add(shId) else selectedShiftIds.remove(shId)
                            }
                        }
                    }
                    shCard.addView(cb)

                    if (alreadyRegistered) {
                        val myGrpName = myReg?.optStr("groupName").orEmpty().trim()
                        val myNote = if (myGrpName.isNotBlank()) {
                            val clean = if (myGrpName.startsWith("Nhóm", ignoreCase = true)) myGrpName else "Nhóm: $myGrpName"
                            "Đã đăng ký • $clean"
                        } else {
                            "Đã đăng ký ca này"
                        }
                        shCard.addView(UiKit.mutedText(ctx, myNote, 11.5f).apply { setTextColor(UiKit.EMERALD) })
                    } else if (groups.length() > 0 && !full) {
                        lateinit var grpBtn: Button
                        grpBtn = UiKit.outlineBtn(ctx, "Chọn nhóm công việc *") {
                            val itemsMeta = (0 until groups.length()).map { gi ->
                                val g = groups.getJSONObject(gi)
                                val gId = g.optStr("id")
                                val gc = groupCounts?.optInt(gId, 0) ?: 0
                                val gMax = if (g.isNull("maxPerShift")) 0 else g.optInt("maxPerShift", 0)
                                val gFull = gMax > 0 && gc >= gMax
                                val gMaxStr = if (gMax <= 0) "∞" else gMax.toString()
                                val gDays = if (!g.isNull("volunteerDays")) " • ${g.optDouble("volunteerDays")} ngày TN" else ""
                                val lbl = "${g.optStr("name")} ($gc/$gMaxStr$gDays)${if (gFull) " [ĐÃ ĐỦ]" else ""}"
                                Triple(g, gFull, lbl)
                            }
                            UiKit.dialogBuilder(ctx)
                                .setTitle("Chọn nhóm công việc")
                                .setItems(itemsMeta.map { it.third }.toTypedArray()) { _, which ->
                                    val (g, gFull, _) = itemsMeta[which]
                                    if (gFull) {
                                        UiKit.toast(ctx, "Nhóm \"${g.optStr("name")}\" đã đủ chỉ tiêu, vui lòng chọn nhóm khác")
                                        return@setItems
                                    }
                                    chosenGroups[shId] = g.optStr("id")
                                    grpBtn.text = "Nhóm: ${g.optStr("name")}"
                                    cb.isChecked = true
                                    selectedShiftIds.add(shId)
                                }
                                .show()
                        }
                        grpBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                            topMargin = UiKit.dp(ctx, 4)
                        }
                        shCard.addView(grpBtn)
                    }
                    box.addView(shCard)
                }
                scroll.addView(box)

                val dlg = UiKit.dialogBuilder(ctx)
                    .setTitle(actName)
                    .setView(scroll)
                    .setPositiveButton("Xác nhận đăng ký", null)
                    .setNegativeButton("Đóng", null)
                    .create()
                dlg.show()

                dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                    if (selectedShiftIds.isEmpty()) {
                        UiKit.toast(ctx, "Vui lòng chọn ít nhất 1 ca")
                        return@setOnClickListener
                    }
                    val missingGroup = selectedShiftIds.any { it in shiftsRequiringGroup && chosenGroups[it].isNullOrBlank() }
                    if (missingGroup) {
                        UiKit.toast(ctx, "Vui lòng chọn nhóm công việc cho các ca đã chọn")
                        return@setOnClickListener
                    }
                    val sgObj = JSONObject()
                    for ((k, v) in chosenGroups) sgObj.put(k, v)
                    val body = JSONObject()
                        .put("shiftIds", JSONArray(selectedShiftIds.toList()))
                        .put("shiftGroups", sgObj)
                    host.api.runAsync {
                        val regRes = host.api.post("/activities/public/$actId/shifts/register", body)
                        host.runOnUiAlive {
                            UiKit.toast(ctx, regRes.message)
                            if (regRes.ok) {
                                dlg.dismiss()
                                activeTab = "MY_REG"
                                load()
                            }
                        }
                    }
                }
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
        val shiftsArr = data.optJSONArray("shiftRegistrations") ?: JSONArray()
        val sortedShifts = UiKit.sortShifts((0 until shiftsArr.length()).map { shiftsArr.getJSONObject(it) })
        val acts = data.optJSONArray("registrations") ?: JSONArray()

        rootBox.addView(UiKit.titleText(ctx, "Ca tình nguyện đã đăng ký (${sortedShifts.size})", 14.5f))
        rootBox.addView(UiKit.spacer(ctx, 8))

        if (sortedShifts.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Bạn chưa đăng ký ca tình nguyện nào."))
            rootBox.addView(empty)
        }

        for (s in sortedShifts) {
            val c = UiKit.card(ctx, 12)
            val actId = s.optStr("activityId")
            val actName = s.optStr("activityName")
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, actName, 13.5f, UiKit.ACCENT_TEXT).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val attSt = s.optStr("attendanceStatus")
            val (aLbl, aBg, aFg) = when (attSt) {
                "PRESENT" -> Triple("Có mặt", UiKit.EMERALD_BG, UiKit.EMERALD)
                "ABSENT" -> Triple("Vắng", UiKit.ROSE_BG, UiKit.ROSE)
                else -> Triple("Chưa diễn ra", UiKit.SLATE_100, UiKit.SLATE_700)
            }
            top.addView(UiKit.badge(ctx, aLbl, aBg, aFg))
            c.addView(top)
            c.addView(UiKit.spacer(ctx, 4))
            c.addView(
                UiKit.bodyText(
                    ctx,
                    "${s.optStr("dayOfWeek")} (${UiKit.formatDateVN(s.optStr("shiftDate"))}) • Ca ${s.optStr("sessionLabel")} (${s.optStr("timeRange").ifBlank { "—" }})",
                    12.5f
                )
            )
            val grpId = s.optStr("groupId")
            val grpName = s.optStr("groupName").trim()
            if (grpName.isNotBlank()) {
                val formattedGroup = if (grpName.startsWith("Nhóm", ignoreCase = true)) grpName else "Nhóm: $grpName"
                c.addView(UiKit.spacer(ctx, 4))
                c.addView(UiKit.badge(ctx, formattedGroup, UiKit.EMERALD_BG, UiKit.EMERALD).apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                })
            }
            c.addView(UiKit.spacer(ctx, 3))
            c.addView(UiKit.mutedText(ctx, "${s.optDouble("volunteerDaysPerShift", 0.0)} ngày TN / buổi"))

            val availGroups = s.optJSONArray("availableGroups") ?: JSONArray()
            val canCancel = s.optBoolean("canCancel", false)
            val btnRow = UiKit.hRow(ctx)
            if (grpId.isBlank() && availGroups.length() > 0) {
                btnRow.addView(UiKit.outlineBtn(ctx, "Chọn nhóm", UiKit.AMBER, UiKit.AMBER) {
                    val labels = (0 until availGroups.length()).map { gi ->
                        val g = availGroups.getJSONObject(gi)
                        val gDays = if (!g.isNull("volunteerDays")) " • ${g.optDouble("volunteerDays")} ngày TN" else ""
                        val gMax = if (!g.isNull("maxPerShift")) " (Tối đa ${g.optInt("maxPerShift")} SV)" else ""
                        "${g.optStr("name")}$gDays$gMax"
                    }.toTypedArray()
                    UiKit.dialogBuilder(ctx)
                        .setTitle("Chọn nhóm công việc")
                        .setItems(labels) { _, idx ->
                            val gid = availGroups.getJSONObject(idx).optStr("id")
                            host.api.runAsync {
                                val r = host.api.patch(
                                    "/activities/public/shifts/select-group",
                                    JSONObject().put("registrationId", s.optStr("id")).put("groupId", gid)
                                )
                                host.runOnUiAlive {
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
            if (canCancel && actId.isNotBlank()) {
                btnRow.addView(UiKit.outlineBtn(ctx, "Đổi ca") {
                    openShiftRegistrationDialog(actId, actName)
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginEnd = UiKit.dp(ctx, 6)
                    }
                })
            }
            if (canCancel) {
                btnRow.addView(UiKit.dangerBtn(ctx, "Hủy ca") {
                    UiKit.confirm(ctx, "Hủy ca tình nguyện", "Bạn chắc chắn muốn hủy Ca ${s.optStr("sessionLabel")} (${UiKit.formatDateVN(s.optStr("shiftDate"))})?") {
                        host.api.runAsync {
                            val r = host.api.post("/activities/public/shifts/cancel", JSONObject().put("registrationId", s.optStr("id")))
                            host.runOnUiAlive {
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
                c.addView(UiKit.titleText(ctx, a.optStr("name"), 13.5f))
                c.addView(UiKit.mutedText(ctx, "Đăng ký lúc ${UiKit.formatDateTimeVN(r.optStr("registrationTime"))} • ${UiKit.vnStatus(r.optStr("status"))}"))
                rootBox.addView(c)
            }
        }
    }
}

class VolunteerLookupScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var filterCard: LinearLayout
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

        filterCard = UiKit.card(ctx)
        rebuildFilterCard()
        root.addView(filterCard)

        resultBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(resultBox)

        scroll.addView(root)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun rebuildFilterCard() {
        filterCard.removeAllViews()
        filterCard.addView(UiKit.titleText(ctx, "Tra cứu ngày tình nguyện", 16f))
        filterCard.addView(UiKit.mutedText(ctx, "Chọn khoảng thời gian (tùy chọn) để lọc danh sách ngày tình nguyện đã duyệt."))
        filterCard.addView(UiKit.spacer(ctx, 8))
        filterCard.addView(UiKit.datePickerField(ctx, "Từ ngày", fromDate, allowClear = true) { fromDate = it })
        filterCard.addView(UiKit.datePickerField(ctx, "Đến ngày", toDate, allowClear = true) { toDate = it })
        val btnRow = UiKit.hRow(ctx)
        btnRow.addView(UiKit.primaryBtn(ctx, "Tra cứu") { load() }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        btnRow.addView(UiKit.outlineBtn(ctx, "Xóa lọc") {
            fromDate = ""
            toDate = ""
            rebuildFilterCard()
            load()
        })
        filterCard.addView(btnRow)
    }

    private fun load() {
        if (host.api.session?.isStudent != true) {
            swipe.isRefreshing = false
            resultBox.removeAllViews()
            val c = UiKit.card(ctx)
            c.addView(UiKit.mutedText(ctx, "Chức năng tra cứu ngày tình nguyện cá nhân dành cho tài khoản sinh viên."))
            resultBox.addView(c)
            return
        }
        swipe.isRefreshing = true
        val body = JSONObject()
        if (fromDate.isNotBlank()) body.put("fromDate", fromDate)
        if (toDate.isNotBlank()) body.put("toDate", toDate)
        host.api.runAsync {
            val res = host.api.post("/volunteer/lookup", body)
            host.runOnUiAlive {
                swipe.isRefreshing = false
                resultBox.removeAllViews()
                if (!res.ok) {
                    val c = UiKit.card(ctx)
                    c.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    resultBox.addView(c)
                    return@runOnUiAlive
                }
                val stu = res.json.optJSONObject("student")
                val records = res.json.optJSONArray("records") ?: JSONArray()
                val totalDays = res.json.optDouble("totalVolunteerDays", res.json.optDouble("totalDays", 0.0))

                val summary = UiKit.card(ctx)
                summary.background = UiKit.roundedBg(UiKit.NAVY, 14, ctx)
                summary.addView(UiKit.titleText(ctx, stu?.optStr("fullName").orEmpty().ifBlank { host.api.session?.fullName ?: "" }, 16f, UiKit.WHITE))
                summary.addView(
                    UiKit.bodyText(
                        ctx,
                        "MSSV: ${stu?.optStr("studentNo").orEmpty().ifBlank { host.api.session?.username ?: "" }}",
                        12.5f,
                        UiKit.ON_NAVY_SUBTEXT
                    )
                )
                summary.addView(UiKit.spacer(ctx, 8))
                summary.addView(UiKit.titleText(ctx, "$totalDays ngày tình nguyện (${records.length()} hoạt động)", 18f, UiKit.WHITE))
                resultBox.addView(summary)

                if (records.length() == 0) {
                    val empty = UiKit.card(ctx)
                    empty.addView(UiKit.mutedText(ctx, "Chưa có bản ghi ngày tình nguyện nào trong khoảng thời gian đã chọn."))
                    resultBox.addView(empty)
                    return@runOnUiAlive
                }

                for (i in 0 until records.length()) {
                    val r = records.getJSONObject(i)
                    val c = UiKit.card(ctx, 12)
                    val row = UiKit.hRow(ctx)
                    row.addView(UiKit.titleText(ctx, r.optStr("activityName", "—"), 13.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    row.addView(UiKit.badge(ctx, "+${r.optDouble("volunteerDays", 0.0)} ngày", UiKit.EMERALD_BG, UiKit.EMERALD))
                    c.addView(row)
                    c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(r.optStr("activityDate"))} • ${UiKit.vnStatus(r.optStr("source"))}"))
                    resultBox.addView(c)
                }
            }
        }
    }
}
