package vn.edu.hcmue.attendance

import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject

class ActivitiesScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootBox: LinearLayout

    private var activities = listOf<JSONObject>()
    private var listSearch = ""
    private var listStatusFilter = ""
    private var selectedActivityId: String? = null

    // Detail View with 5 native tabs: OVERVIEW | SHIFTS | REGISTRATIONS | APPROVALS | LOGS
    private var detailTab = "OVERVIEW"
    private var curActivity: JSONObject? = null
    private var curShifts = listOf<JSONObject>()
    private var curRegs = listOf<JSONObject>()
    private var curApprovals = listOf<JSONObject>()
    private var curLogs = listOf<JSONObject>()

    // Logs tab filter state
    private var logFilter = "ALL" // ALL | ADD | REMOVE | CHANGE
    private var logSearch = ""

    private val canWrite: Boolean
        get() = host.api.session?.let { it.isRealAdmin && it.canManageVolunteer } == true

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
        swipe.setOnRefreshListener {
            if (selectedActivityId != null) loadDetail(selectedActivityId!!) else loadList()
        }
        loadList()
        return swipe
    }

    override fun onBackPressed(): Boolean {
        if (selectedActivityId != null) {
            loadList()
            return true
        }
        return false
    }

    private fun loadList() {
        selectedActivityId = null
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/activities")
            host.runOnUiAlive {
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                activities = (0 until arr.length()).map { arr.getJSONObject(it) }
                renderList()
            }
        }
    }

    private fun renderList() {
        rootBox.removeAllViews()
        val header = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Hoạt động tình nguyện (${activities.size})", 16f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (host.api.session?.canCreateActivity == true) {
            top.addView(UiKit.primaryBtn(ctx, "+ Tạo mới") { showCreateActivityDialog() })
        }
        header.addView(top)
        header.addView(UiKit.spacer(ctx, 8))

        val searchIn = UiKit.input(ctx, "Tìm tên hoạt động, địa điểm...", listSearch)
        header.addView(searchIn)

        val statuses = listOf(
            "" to "Tất cả trạng thái",
            "REGISTRATION_OPEN" to UiKit.vnStatus("REGISTRATION_OPEN"),
            "REGISTRATION_CLOSED" to UiKit.vnStatus("REGISTRATION_CLOSED"),
            "IN_PROGRESS" to UiKit.vnStatus("IN_PROGRESS"),
            "PENDING_APPROVAL" to UiKit.vnStatus("PENDING_APPROVAL"),
            "COMPLETED" to UiKit.vnStatus("COMPLETED"),
            "DRAFT" to UiKit.vnStatus("DRAFT"),
            "CANCELLED" to UiKit.vnStatus("CANCELLED"),
            "ARCHIVED" to UiKit.vnStatus("ARCHIVED"),
        )
        val fRow = UiKit.hRow(ctx)
        val statusBtn = UiKit.outlineBtn(
            ctx,
            if (listStatusFilter.isBlank()) "Trạng thái: Tất cả" else UiKit.vnStatus(listStatusFilter)
        ) {
            UiKit.dialogBuilder(ctx)
                .setTitle("Lọc theo trạng thái")
                .setItems(statuses.map { it.second }.toTypedArray()) { _, idx ->
                    listStatusFilter = statuses[idx].first
                    renderList()
                }
                .show()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        }
        fRow.addView(statusBtn)
        if (listSearch.isNotBlank() || listStatusFilter.isNotBlank()) {
            fRow.addView(UiKit.dangerBtn(ctx, "Xóa lọc") {
                listSearch = ""
                listStatusFilter = ""
                renderList()
            })
        }
        header.addView(fRow)
        rootBox.addView(header)

        val itemsBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        rootBox.addView(itemsBox)

        fun renderFilteredItems() {
            itemsBox.removeAllViews()
            val q = listSearch.trim().lowercase()
            val filtered = activities.filter { a ->
                val stMatch = listStatusFilter.isBlank() || a.optStr("status") == listStatusFilter
                val qMatch = q.isEmpty() ||
                    a.optStr("name").lowercase().contains(q) ||
                    a.optStr("location").lowercase().contains(q) ||
                    a.optStr("organizer").lowercase().contains(q)
                stMatch && qMatch
            }
            if (filtered.isEmpty()) {
                val empty = UiKit.card(ctx)
                empty.addView(UiKit.mutedText(ctx, "Chưa có hoạt động tình nguyện nào phù hợp."))
                itemsBox.addView(empty)
                return
            }
            for (a in filtered) {
                val c = UiKit.card(ctx)
                val row = UiKit.hRow(ctx)
                row.addView(UiKit.titleText(ctx, a.optStr("name", "—"), 14.5f, UiKit.ACCENT_TEXT).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                val st = a.optStr("status")
                val (bg, fg) = when (st) {
                    "REGISTRATION_OPEN", "IN_PROGRESS", "COMPLETED" -> UiKit.EMERALD_BG to UiKit.EMERALD
                    "PENDING_APPROVAL" -> UiKit.AMBER_BG to UiKit.AMBER
                    "CANCELLED" -> UiKit.ROSE_BG to UiKit.ROSE
                    else -> UiKit.SLATE_100 to UiKit.SLATE_700
                }
                row.addView(UiKit.badge(ctx, UiKit.vnStatus(st), bg, fg))
                c.addView(row)
                c.addView(UiKit.spacer(ctx, 4))
                val cnt = a.optJSONObject("_count")
                val loc = a.optStr("location").ifBlank { "—" }
                val org = a.optStr("organizer")
                c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(a.optStr("activityDate"))} • $loc${if (org.isNotBlank()) " • $org" else ""}"))
                c.addView(
                    UiKit.mutedText(
                        ctx,
                        "${a.optDouble("volunteerDays", 0.0)} ngày TN / buổi • ${cnt?.optInt("registrations", 0) ?: 0} đăng ký • ${cnt?.optInt("sessions", 0) ?: 0} buổi ĐD"
                    )
                )
                c.setOnClickListener {
                    detailTab = "OVERVIEW"
                    loadDetail(a.optStr("id"))
                }
                itemsBox.addView(c)
            }
        }

        searchIn.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                listSearch = e?.toString().orEmpty()
                renderFilteredItems()
            }
        })
        renderFilteredItems()
    }

    private fun loadDetail(actId: String) {
        selectedActivityId = actId
        swipe.isRefreshing = true
        val canViewLogs = host.api.session?.isRealAdmin == true
        host.api.runAsync {
            val rAct = host.api.get("/activities/$actId")
            val rSh = host.api.get("/activities/$actId/shifts")
            val rReg = host.api.get("/activities/$actId/registrations")
            val rApp = host.api.get("/activities/$actId/approvals")
            val rLog = if (canViewLogs) host.api.get("/activities/$actId/logs") else null
            host.runOnUiAlive {
                swipe.isRefreshing = false
                if (!rAct.ok) {
                    UiKit.toast(ctx, rAct.message)
                    loadList()
                    return@runOnUiAlive
                }
                curActivity = rAct.json.optJSONObject("data")
                curShifts = UiKit.sortShifts(toList(rSh.json.optJSONArray("data")))
                curRegs = toList(rReg.json.optJSONArray("data"))
                curApprovals = toList(rApp.json.optJSONArray("data"))
                curLogs = if (rLog != null && rLog.ok) toList(rLog.json.optJSONArray("data")) else emptyList()
                if (!canViewLogs && detailTab == "LOGS") detailTab = "OVERVIEW"
                renderDetail()
            }
        }
    }

    private fun toList(arr: JSONArray?): List<JSONObject> {
        if (arr == null) return emptyList()
        return (0 until arr.length()).map { arr.getJSONObject(it) }
    }

    private fun renderDetail() {
        val a = curActivity ?: return
        val actId = a.optStr("id")
        val actName = a.optStr("name")
        rootBox.removeAllViews()

        val backRow = UiKit.hRow(ctx)
        backRow.addView(UiKit.outlineBtn(ctx, "← Danh sách") { loadList() }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        backRow.addView(UiKit.outlineBtn(ctx, "Sao chép link ĐK", UiKit.SKY, UiKit.SKY) {
            val linkPath = if (curShifts.isNotEmpty()) "/shift-register/$actId" else "/register/$actId"
            UiKit.copyToClipboard(ctx, "Link đăng ký", "${host.api.serverUrl}$linkPath")
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        if (canWrite) {
            backRow.addView(UiKit.outlineBtn(ctx, "Excel") {
                UiKit.downloadAndShareExcel(host, "/activities/$actId/shifts/export", "ca-$actName.xlsx")
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
            backRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                UiKit.confirm(ctx, "Xóa hoạt động", "Xóa vĩnh viễn \"$actName\"?") {
                    host.api.runAsync {
                        val r = host.api.delete("/activities/$actId?force=true")
                        host.runOnUiAlive {
                            UiKit.toast(ctx, r.message)
                            if (r.ok) loadList()
                        }
                    }
                }
            })
        }
        rootBox.addView(backRow)
        rootBox.addView(UiKit.spacer(ctx, 8))

        val head = UiKit.card(ctx)
        val hRow = UiKit.hRow(ctx)
        hRow.addView(UiKit.titleText(ctx, actName, 16f, UiKit.ACCENT_TEXT).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        hRow.addView(UiKit.badge(ctx, UiKit.vnStatus(a.optStr("status")), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
        head.addView(hRow)
        val org = a.optStr("organizer")
        head.addView(
            UiKit.mutedText(
                ctx,
                "${UiKit.formatDateVN(a.optStr("activityDate"))} • ${a.optStr("location").ifBlank { "—" }} • ${a.optDouble("volunteerDays", 0.0)} ngày TN${if (org.isNotBlank()) " • $org" else ""}"
            )
        )
        rootBox.addView(head)

        // 5-Tab Bar wrapped in HorizontalScrollView
        val tabScroll = HorizontalScrollView(ctx).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = UiKit.dp(ctx, 10)
            }
        }
        val tabBar = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
        val tabs = buildList {
            add("OVERVIEW" to "Chi tiết")
            add("SHIFTS" to "Ca (${curShifts.size})")
            add("REGISTRATIONS" to "Đăng ký (${curRegs.size})")
            add("APPROVALS" to "Xét duyệt (${curApprovals.size})")
            if (host.api.session?.isRealAdmin == true) {
                add("LOGS" to "Nhật ký (${curLogs.size})")
            }
        }
        for ((k, lbl) in tabs) {
            val b = if (detailTab == k) {
                UiKit.primaryBtn(ctx, lbl) { detailTab = k; renderDetail() }
            } else {
                UiKit.outlineBtn(ctx, lbl) { detailTab = k; renderDetail() }
            }
            b.textSize = 12f
            b.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
            tabBar.addView(b)
        }
        tabScroll.addView(tabBar)
        rootBox.addView(tabScroll)

        when (detailTab) {
            "OVERVIEW" -> renderOverviewTab(a)
            "SHIFTS" -> renderShiftsTab(actId)
            "REGISTRATIONS" -> renderRegsTab(actId)
            "APPROVALS" -> renderApprovalsTab(actId)
            "LOGS" -> renderLogsTab()
        }
    }

    private fun renderOverviewTab(a: JSONObject) {
        val actId = a.optStr("id")
        val editable = canWrite
        val c = UiKit.card(ctx)
        val nameIn = UiKit.input(ctx, "Tên hoạt động", a.optStr("name")).apply { isEnabled = editable }
        val orgIn = UiKit.input(ctx, "Đơn vị tổ chức", a.optStr("organizer")).apply { isEnabled = editable }
        val locIn = UiKit.input(ctx, "Địa điểm", a.optStr("location")).apply { isEnabled = editable }
        var pickedActDate = UiKit.normalizeToIsoDate(a.optStr("activityDate"))
        val daysIn = UiKit.input(
            ctx,
            "Số ngày TN / buổi",
            a.optDouble("volunteerDays", 1.0).toString(),
            InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        ).apply { isEnabled = editable }
        val capIn = UiKit.input(
            ctx,
            "Chỉ tiêu tối đa",
            if (a.isNull("capacity")) "" else a.optInt("capacity").toString(),
            InputType.TYPE_CLASS_NUMBER
        ).apply { isEnabled = editable }
        val descIn = UiKit.input(ctx, "Mô tả", a.optStr("description")).apply {
            isEnabled = editable
            minLines = 3
        }
        val reqRegCb = UiKit.checkBox(ctx, "Bắt buộc đăng ký trước khi điểm danh", a.optBoolean("requireRegistration", false)).apply {
            isEnabled = editable
        }

        val statuses = listOf(
            "DRAFT",
            "REGISTRATION_OPEN",
            "REGISTRATION_CLOSED",
            "IN_PROGRESS",
            "PENDING_APPROVAL",
            "COMPLETED"
        )
        var curSt = a.optStr("status", "REGISTRATION_OPEN")

        c.addView(UiKit.mutedText(ctx, "Tên hoạt động")); c.addView(nameIn)
        c.addView(UiKit.mutedText(ctx, "Đơn vị tổ chức")); c.addView(orgIn)
        c.addView(UiKit.mutedText(ctx, "Địa điểm")); c.addView(locIn)
        if (editable) {
            c.addView(UiKit.datePickerField(ctx, "Ngày tổ chức", pickedActDate, allowClear = true) { pickedActDate = it })
        } else {
            c.addView(UiKit.bodyText(ctx, "Ngày tổ chức: ${UiKit.formatDateVN(a.optStr("activityDate"))}"))
            c.addView(UiKit.spacer(ctx, 6))
        }
        c.addView(UiKit.mutedText(ctx, "Số ngày TN / buổi")); c.addView(daysIn)
        c.addView(UiKit.mutedText(ctx, "Số lượng tối đa")); c.addView(capIn)
        c.addView(UiKit.mutedText(ctx, "Mô tả")); c.addView(descIn)
        c.addView(reqRegCb)
        c.addView(UiKit.spacer(ctx, 6))

        lateinit var stBtn: Button
        stBtn = UiKit.outlineBtn(ctx, "Trạng thái: ${UiKit.vnStatus(curSt)}") {
            if (!editable) return@outlineBtn
            val labels = statuses.map { UiKit.vnStatus(it) }.toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn trạng thái hoạt động")
                .setItems(labels) { _, which ->
                    curSt = statuses[which]
                    stBtn.text = "Trạng thái: ${UiKit.vnStatus(curSt)}"
                }
                .show()
        }
        stBtn.isEnabled = editable
        stBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        c.addView(stBtn)

        if (editable) {
            c.addView(UiKit.spacer(ctx, 10))
            c.addView(UiKit.primaryBtn(ctx, "Lưu thay đổi") {
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) {
                    UiKit.toast(ctx, "Tên hoạt động không được để trống")
                    return@primaryBtn
                }
                val body = JSONObject()
                    .put("name", nm)
                    .put("organizer", orgIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("location", locIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("activityDate", pickedActDate.ifEmpty { JSONObject.NULL })
                    .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: 0.0)
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                    .put("description", descIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("requireRegistration", reqRegCb.isChecked)
                    .put("status", curSt)
                host.api.runAsync {
                    val r = host.api.patch("/activities/$actId", body)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
        }
        rootBox.addView(c)
    }

    private fun renderShiftsTab(actId: String) {
        val addCard = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Lịch ca & Nhóm (${curShifts.size})", 14.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (canWrite) {
            top.addView(UiKit.outlineBtn(ctx, "Excel") {
                UiKit.downloadAndShareExcel(host, "/activities/$actId/shifts/export", "danh-sach-ca.xlsx")
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
            })
            top.addView(UiKit.primaryBtn(ctx, "+ Thêm ca") { showAddShiftDialog(actId) })
        }
        addCard.addView(top)
        rootBox.addView(addCard)

        if (curShifts.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Hoạt động này chưa có ca tình nguyện nào."))
            rootBox.addView(empty)
            return
        }

        for (sh in curShifts) {
            val shId = sh.optStr("id")
            val c = UiKit.card(ctx)
            val regs = toList(sh.optJSONArray("registrations"))
            val groups = toList(sh.optJSONArray("groups"))
            val capVal = if (sh.isNull("capacity")) 0 else sh.optInt("capacity", 0)
            val capStr = if (capVal <= 0) "∞" else capVal.toString()
            val fillPct = if (capVal > 0) (regs.size * 100 / capVal) else -1

            val sTop = UiKit.hRow(ctx)
            sTop.addView(
                UiKit.titleText(
                    ctx,
                    "Ca ${sh.optStr("sessionLabel")} • ${sh.optStr("dayOfWeek")} (${UiKit.formatDateVN(sh.optStr("shiftDate"))})",
                    13.5f,
                    UiKit.ACCENT_TEXT
                ).apply { layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f) }
            )
            if (fillPct >= 0) {
                sTop.addView(
                    UiKit.badge(
                        ctx,
                        "$fillPct%",
                        if (fillPct >= 100) UiKit.ROSE_BG else UiKit.EMERALD_BG,
                        if (fillPct >= 100) UiKit.ROSE else UiKit.EMERALD
                    )
                )
            }
            c.addView(sTop)
            c.addView(UiKit.mutedText(ctx, "${sh.optStr("timeRange").ifBlank { "—" }} • ${regs.size}/$capStr SV • ${groups.size} nhóm"))

            if (canWrite) {
                c.addView(UiKit.spacer(ctx, 6))
                val shScroll = HorizontalScrollView(ctx).apply { isHorizontalScrollBarEnabled = false }
                val shBtnRow = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
                shBtnRow.addView(UiKit.outlineBtn(ctx, "Sửa ca") { showEditShiftDialog(actId, sh) }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                })
                shBtnRow.addView(UiKit.outlineBtn(ctx, "+ Nhóm") { showGroupDialog(actId, shId, null) }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                })
                shBtnRow.addView(UiKit.outlineBtn(ctx, "+ SV") { showAddStudentToShiftDialog(actId, shId, groups) }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                })
                shBtnRow.addView(UiKit.outlineBtn(ctx, "Excel") {
                    UiKit.downloadAndShareExcel(
                        host,
                        "/activities/$actId/shifts/export?shiftId=$shId",
                        "ca-${sh.optStr("sessionLabel")}-${sh.optStr("shiftDate").take(10)}.xlsx"
                    )
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                })
                shBtnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    UiKit.confirm(ctx, "Xóa ca trực", "Xóa ca này và danh sách trong ca?") {
                        host.api.runAsync {
                            val r = host.api.delete("/activities/shifts/$shId")
                            host.runOnUiAlive {
                                UiKit.toast(ctx, r.message)
                                if (r.ok) loadDetail(actId)
                            }
                        }
                    }
                })
                shScroll.addView(shBtnRow)
                c.addView(shScroll)
            }
            c.addView(UiKit.divider(ctx))

            // Render each group + Unassigned (using optStr("groupId").isEmpty()!)
            val sections = groups.map { it.optStr("id") to it } + listOf("" to null)
            for ((gId, gObj) in sections) {
                val members = if (gId.isEmpty()) {
                    regs.filter { it.optStr("groupId").isEmpty() }
                } else {
                    regs.filter { it.optStr("groupId") == gId }
                }
                if (gId.isEmpty() && members.isEmpty()) continue

                val gHeader = UiKit.hRow(ctx)
                val gName = gObj?.optStr("name") ?: "Chưa phân nhóm"
                val gMaxVal = if (gObj == null || gObj.isNull("maxPerShift")) 0 else gObj.optInt("maxPerShift", 0)
                val gCap = if (gMaxVal <= 0) "" else "/$gMaxVal"
                val gPct = if (gMaxVal > 0) " (${members.size * 100 / gMaxVal}%)" else ""
                val gDays = if (gObj != null && !gObj.isNull("volunteerDays")) " • ${gObj.optDouble("volunteerDays")} ngày TN" else ""
                gHeader.addView(UiKit.titleText(ctx, "$gName (${members.size}$gCap SV$gPct$gDays)", 13f, UiKit.EMERALD).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                if (gObj != null && canWrite) {
                    gHeader.addView(UiKit.outlineBtn(ctx, "Sửa") { showGroupDialog(actId, shId, gObj) }.apply {
                        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 4) }
                    })
                    gHeader.addView(UiKit.dangerBtn(ctx, "Xóa") {
                        UiKit.confirm(ctx, "Xóa nhóm", "Xóa nhóm \"$gName\"? Thành viên sẽ về Chưa phân nhóm.") {
                            host.api.runAsync {
                                val r = host.api.delete("/activities/shifts/$shId/groups/$gId")
                                host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                            }
                        }
                    })
                }
                c.addView(gHeader)

                val gDesc = gObj?.optStr("description").orEmpty()
                if (gDesc.isNotBlank()) {
                    c.addView(UiKit.mutedText(ctx, gDesc, 11.5f))
                }

                for (m in members) {
                    val stu = m.optJSONObject("student") ?: continue
                    val regId = m.optStr("id")
                    val mRow = UiKit.hRow(ctx)
                    mRow.setPadding(0, UiKit.dp(ctx, 4), 0, UiKit.dp(ctx, 4))
                    mRow.addView(UiKit.bodyText(ctx, "${stu.optStr("fullName")} (${stu.optStr("studentNo")})", 12.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    if (canWrite) {
                        mRow.addView(UiKit.outlineBtn(ctx, "Đổi nhóm") {
                            val names = (listOf("Chưa phân nhóm") + groups.map { it.optStr("name") }).toTypedArray()
                            val ids = listOf<String?>(null) + groups.map { it.optStr("id") }
                            UiKit.dialogBuilder(ctx)
                                .setTitle("Chuyển nhóm cho ${stu.optStr("fullName")}")
                                .setItems(names) { _, idx ->
                                    host.api.runAsync {
                                        val r = host.api.patch(
                                            "/activities/shifts/$shId/registrations/$regId/group",
                                            JSONObject().put("groupId", ids[idx] ?: JSONObject.NULL)
                                        )
                                        host.runOnUiAlive {
                                            UiKit.toast(ctx, r.message)
                                            if (r.ok) loadDetail(actId)
                                        }
                                    }
                                }
                                .show()
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 4) }
                        })
                        mRow.addView(UiKit.dangerBtn(ctx, "×") {
                            UiKit.confirm(ctx, "Xóa khỏi ca", "Xóa ${stu.optStr("fullName")} khỏi ca này?") {
                                host.api.runAsync {
                                    val r = host.api.delete("/activities/shifts/$shId/registrations/$regId")
                                    host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                                }
                            }
                        })
                    }
                    c.addView(mRow)
                }
                c.addView(UiKit.spacer(ctx, 6))
            }
            rootBox.addView(c)
        }
    }

    private fun showEditShiftDialog(actId: String, sh: JSONObject) {
        val shId = sh.optStr("id")
        val timeIn = UiKit.input(ctx, "Khung giờ (VD: 07:30 - 11:30)", sh.optStr("timeRange"))
        val capIn = UiKit.input(
            ctx,
            "Chỉ tiêu SV (trống = không giới hạn)",
            if (sh.isNull("capacity")) "" else sh.optInt("capacity").toString(),
            InputType.TYPE_CLASS_NUMBER
        )
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(timeIn); addView(capIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Sửa giờ & chỉ tiêu ca")
            .setView(box)
            .setPositiveButton("Lưu ca") { _, _ ->
                val body = JSONObject()
                    .put("timeRange", timeIn.text.toString().trim())
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.patch("/activities/shifts/$shId", body)
                    host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showAddShiftDialog(actId: String) {
        var pickedDate = UiKit.todayIsoVN()
        var pickedSession = "Sáng"
        val sessionDefaults = mapOf(
            "Sáng" to "07:30 - 11:30",
            "Chiều" to "13:30 - 17:00",
            "Tối" to "18:00 - 21:00"
        )
        val timeIn = UiKit.input(ctx, "Khung giờ", sessionDefaults[pickedSession]!!)
        val capIn = UiKit.input(ctx, "Chỉ tiêu SV (để trống = không giới hạn)", "20", InputType.TYPE_CLASS_NUMBER)

        lateinit var sessBtn: Button
        sessBtn = UiKit.outlineBtn(ctx, "Buổi: $pickedSession") {
            val opts = arrayOf("Sáng", "Chiều", "Tối")
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn buổi trực")
                .setItems(opts) { _, idx ->
                    pickedSession = opts[idx]
                    sessBtn.text = "Buổi: $pickedSession"
                    timeIn.setText(sessionDefaults[pickedSession] ?: "")
                }
                .show()
        }
        sessBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = UiKit.dp(ctx, 8)
        }

        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(UiKit.datePickerField(ctx, "Ngày trực", pickedDate) { pickedDate = it })
            addView(sessBtn)
            addView(timeIn)
            addView(capIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Thêm ca tình nguyện")
            .setView(box)
            .setPositiveButton("Thêm ca") { _, _ ->
                if (pickedDate.isBlank()) {
                    UiKit.toast(ctx, "Vui lòng chọn ngày trực")
                    return@setPositiveButton
                }
                val body = JSONObject()
                    .put("shiftDate", pickedDate)
                    .put("sessionLabel", pickedSession)
                    .put("timeRange", timeIn.text.toString().trim())
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.post("/activities/$actId/shifts", body)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showGroupDialog(actId: String, shiftId: String, existing: JSONObject?) {
        val nameIn = UiKit.input(ctx, "Tên nhóm *", existing?.optStr("name") ?: "")
        val descIn = UiKit.input(ctx, "Mô tả công việc", existing?.optStr("description") ?: "")
        val capIn = UiKit.input(
            ctx,
            "Chỉ tiêu SV (để trống = không giới hạn)",
            if (existing == null || existing.isNull("maxPerShift")) "" else existing.optInt("maxPerShift").toString(),
            InputType.TYPE_CLASS_NUMBER
        )
        val daysIn = UiKit.input(
            ctx,
            "Số ngày TN riêng (để trống = theo hoạt động)",
            if (existing == null || existing.isNull("volunteerDays")) "" else existing.optDouble("volunteerDays").toString(),
            InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        )
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn); addView(descIn); addView(capIn); addView(daysIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle(if (existing == null) "Thêm nhóm công việc" else "Sửa nhóm công việc")
            .setView(box)
            .setPositiveButton("Lưu nhóm") { _, _ ->
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) {
                    UiKit.toast(ctx, "Vui lòng nhập tên nhóm")
                    return@setPositiveButton
                }
                val body = JSONObject()
                    .put("name", nm)
                    .put("description", descIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("maxPerShift", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                    .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = if (existing == null) {
                        host.api.post("/activities/shifts/$shiftId/groups", body)
                    } else {
                        host.api.patch("/activities/shifts/$shiftId/groups/${existing.optStr("id")}", body)
                    }
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showAddStudentToShiftDialog(actId: String, shiftId: String, groups: List<JSONObject>) {
        val mssvIn = UiKit.input(ctx, "Nhập MSSV cần bổ sung")
        var chosenGroupId: String? = null
        lateinit var grpBtn: Button
        grpBtn = UiKit.outlineBtn(ctx, "Nhóm: Chưa phân nhóm") {
            val names = (listOf("Chưa phân nhóm") + groups.map { it.optStr("name") }).toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn nhóm")
                .setItems(names) { _, idx ->
                    chosenGroupId = if (idx == 0) null else groups[idx - 1].optStr("id")
                    grpBtn.text = "Nhóm: ${names[idx]}"
                }
                .show()
        }
        grpBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn)
            if (groups.isNotEmpty()) addView(grpBtn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Bổ sung sinh viên vào ca")
            .setView(box)
            .setPositiveButton("Bổ sung") { _, _ ->
                val v = mssvIn.text.toString().trim()
                if (v.isEmpty()) {
                    UiKit.toast(ctx, "Vui lòng nhập MSSV")
                    return@setPositiveButton
                }
                val body = JSONObject()
                    .put("studentNo", v)
                    .put("groupId", chosenGroupId ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.post("/activities/shifts/$shiftId/registrations", body)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun renderRegsTab(actId: String) {
        if (canWrite) {
            val c = UiKit.card(ctx)
            val mssvIn = UiKit.input(ctx, "Nhập MSSV để thêm đăng ký...")
            c.addView(mssvIn)
            c.addView(UiKit.primaryBtn(ctx, "+ Thêm vào danh sách đăng ký") {
                val v = mssvIn.text.toString().trim()
                if (v.isEmpty()) return@primaryBtn
                host.api.runAsync {
                    val r = host.api.post("/activities/$actId/registrations", JSONObject().put("studentNo", v))
                    host.runOnUiAlive {
                        if (!r.ok) {
                            UiKit.toast(ctx, r.message)
                            return@runOnUiAlive
                        }
                        val added = r.json.optInt("added", 0)
                        val notFoundArr = r.json.optJSONArray("notFound")
                        val skipped = r.json.optInt("skipped", 0)
                        when {
                            added > 0 -> {
                                mssvIn.setText("")
                                UiKit.toast(ctx, "Đã thêm $added sinh viên")
                                loadDetail(actId)
                            }
                            notFoundArr != null && notFoundArr.length() > 0 -> {
                                UiKit.toast(ctx, "Không tìm thấy MSSV trong hệ thống")
                            }
                            skipped > 0 -> {
                                UiKit.toast(ctx, "Sinh viên đã đăng ký hoặc hoạt động đã đủ chỉ tiêu")
                            }
                            else -> {
                                UiKit.toast(ctx, "Không có sinh viên nào được thêm")
                            }
                        }
                    }
                }
            })
            rootBox.addView(c)
        }

        if (curRegs.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Chưa có sinh viên nào đăng ký hoạt động này."))
            rootBox.addView(empty)
            return
        }

        for ((idx, r) in curRegs.withIndex()) {
            val stu = r.optJSONObject("student") ?: continue
            val item = UiKit.card(ctx, 11)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "${idx + 1}. ${stu.optStr("fullName")}", 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.badge(ctx, UiKit.vnStatus(r.optStr("status")), UiKit.EMERALD_BG, UiKit.EMERALD))
            item.addView(top)
            item.addView(
                UiKit.mutedText(
                    ctx,
                    "${stu.optStr("studentNo")} • ${stu.optStr("department").ifBlank { "—" }} • ${UiKit.formatDateTimeVN(r.optStr("registrationTime"))}"
                )
            )
            rootBox.addView(item)
        }
    }

    private fun renderApprovalsTab(actId: String) {
        val topCard = UiKit.card(ctx)
        topCard.addView(UiKit.mutedText(ctx, "Chỉ sinh viên đủ điểm danh Vào & Ra trong cùng buổi mới đủ điều kiện cộng ngày TN."))
        if (canWrite) {
            topCard.addView(UiKit.spacer(ctx, 8))
            topCard.addView(UiKit.primaryBtn(ctx, "Duyệt tất cả đủ điều kiện") {
                val ids = curApprovals
                    .filter { it.optBoolean("eligible") && it.optStr("approvalStatus") != "APPROVED" }
                    .map { it.optStr("studentId") }
                if (ids.isEmpty()) {
                    UiKit.toast(ctx, "Không có sinh viên đủ điều kiện chờ duyệt")
                    return@primaryBtn
                }
                UiKit.confirm(ctx, "Duyệt hàng loạt", "Duyệt và cộng ngày tình nguyện cho ${ids.size} sinh viên đủ điều kiện?") {
                    host.api.runAsync {
                        val r = host.api.post("/activities/$actId/approve-bulk", JSONObject().put("studentIds", JSONArray(ids)))
                        host.runOnUiAlive {
                            if (r.ok) {
                                val approvedCnt = r.json.optInt("approvedCount", 0)
                                val skipped = r.json.optInt("skippedIneligible", 0)
                                val msg = if (skipped > 0) "Đã duyệt $approvedCnt SV (bỏ qua $skipped chưa đủ ĐK)" else "Đã duyệt thành công $approvedCnt sinh viên"
                                UiKit.toast(ctx, msg)
                                loadDetail(actId)
                            } else {
                                UiKit.toast(ctx, r.message)
                            }
                        }
                    }
                }
            })
        }
        rootBox.addView(topCard)

        if (curApprovals.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Chưa có sinh viên nào trong danh sách xét duyệt."))
            rootBox.addView(empty)
            return
        }

        for (ap in curApprovals) {
            val item = UiKit.card(ctx, 12)
            val apStatus = ap.optStr("approvalStatus", "PENDING")
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, ap.optStr("fullName", "—"), 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val days = if (apStatus == "APPROVED") ap.optDouble("approvedDays", 0.0) else ap.optDouble("suggestedDays", 0.0)
            row.addView(
                UiKit.badge(
                    ctx,
                    "$days ngày TN",
                    when (apStatus) {
                        "APPROVED" -> UiKit.EMERALD_BG
                        "REJECTED" -> UiKit.ROSE_BG
                        else -> UiKit.SKY_BG
                    },
                    when (apStatus) {
                        "APPROVED" -> UiKit.EMERALD
                        "REJECTED" -> UiKit.ROSE
                        else -> UiKit.ACCENT_TEXT
                    }
                )
            )
            item.addView(row)
            item.addView(
                UiKit.mutedText(
                    ctx,
                    "${ap.optStr("studentNo")} • Vào: ${if (ap.optBoolean("hasCheckIn")) "✓" else "✗"} • Ra: ${if (ap.optBoolean("hasCheckOut")) "✓" else "✗"} • ${UiKit.vnStatus(apStatus)}"
                )
            )
            val reason = ap.optStr("reason")
            if (reason.isNotBlank()) {
                item.addView(UiKit.mutedText(ctx, "Lý do: $reason", 11.5f))
            }

            if (canWrite) {
                val actRow = UiKit.hRow(ctx)
                if (ap.optBoolean("eligible")) {
                    actRow.addView(
                        UiKit.outlineBtn(
                            ctx,
                            if (apStatus == "APPROVED") "Sửa ngày duyệt" else "Duyệt & Cộng ngày",
                            UiKit.EMERALD,
                            UiKit.EMERALD
                        ) {
                            showApproveStudentDialog(actId, ap)
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                                marginEnd = UiKit.dp(ctx, 6)
                            }
                        }
                    )
                }
                if (apStatus != "REJECTED") {
                    actRow.addView(UiKit.dangerBtn(ctx, "Từ chối") {
                        showRejectStudentDialog(actId, ap)
                    })
                }
                if (actRow.childCount > 0) {
                    item.addView(UiKit.spacer(ctx, 6))
                    item.addView(actRow)
                }
            }
            rootBox.addView(item)
        }
    }

    private fun showApproveStudentDialog(actId: String, ap: JSONObject) {
        val defDays = if (ap.optStr("approvalStatus") == "APPROVED") ap.optDouble("approvedDays", 0.0) else ap.optDouble("suggestedDays", 0.0)
        val daysIn = UiKit.input(
            ctx,
            "Số ngày tình nguyện được duyệt",
            defDays.toString(),
            InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        )
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "${ap.optStr("fullName")} (${ap.optStr("studentNo")}) • Đề xuất: ${ap.optDouble("suggestedDays", 0.0)} ngày"))
            addView(UiKit.spacer(ctx, 8))
            addView(daysIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Duyệt & Cộng ngày tình nguyện")
            .setView(box)
            .setPositiveButton("Xác nhận duyệt") { _, _ ->
                val customDays = daysIn.text.toString().trim().toDoubleOrNull()
                val body = JSONObject().put("studentId", ap.optStr("studentId"))
                if (customDays != null && customDays >= 0.0) body.put("approvedDays", customDays)
                host.api.runAsync {
                    val r = host.api.post("/activities/$actId/approve", body)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showRejectStudentDialog(actId: String, ap: JSONObject) {
        val reasonIn = UiKit.input(ctx, "Nhập lý do từ chối (tùy chọn)...")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Từ chối xét duyệt cho ${ap.optStr("fullName")} (${ap.optStr("studentNo")}):"))
            addView(UiKit.spacer(ctx, 8))
            addView(reasonIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Từ chối xét duyệt")
            .setView(box)
            .setPositiveButton("Từ chối") { _, _ ->
                val body = JSONObject()
                    .put("studentId", ap.optStr("studentId"))
                    .put("reason", reasonIn.text.toString().trim())
                host.api.runAsync {
                    val r = host.api.post("/activities/$actId/reject", body)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun renderLogsTab() {
        val filterCard = UiKit.card(ctx, 12)
        val searchIn = UiKit.input(ctx, "Tìm MSSV, họ tên, ca trực, nhóm...", logSearch)
        filterCard.addView(searchIn)

        val pillScroll = HorizontalScrollView(ctx).apply { isHorizontalScrollBarEnabled = false }
        val pillRow = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
        val pills = listOf(
            "ALL" to "Tất cả",
            "ADD" to "Đăng ký / Bổ sung",
            "REMOVE" to "Hủy / Xóa",
            "CHANGE" to "Chuyển nhóm",
        )
        val pillButtons = mutableMapOf<String, Button>()
        val itemsBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }

        fun stylePills() {
            for ((k, b) in pillButtons) {
                if (logFilter == k) {
                    b.background = UiKit.roundedBg(if (UiKit.darkMode) UiKit.SKY else UiKit.NAVY, 10, ctx)
                    b.setTextColor(UiKit.WHITE)
                } else {
                    b.background = UiKit.roundedBg(UiKit.SURFACE, 10, ctx, UiKit.SLATE_200, 1)
                    b.setTextColor(UiKit.ACCENT_TEXT)
                }
            }
        }

        fun renderLogItems() {
            itemsBox.removeAllViews()
            val q = logSearch.trim().lowercase()
            val filtered = curLogs.filter { l ->
                val act = l.optStr("action")
                val matchCat = when (logFilter) {
                    "ADD" -> act == "REGISTER" || act == "ADMIN_ADD"
                    "REMOVE" -> act == "CANCEL" || act == "ADMIN_REMOVE"
                    "CHANGE" -> act == "CHANGE_GROUP"
                    else -> true
                }
                val stu = l.optJSONObject("student")
                val adm = l.optJSONObject("admin")
                val hay = listOf(
                    stu?.optStr("fullName").orEmpty(),
                    stu?.optStr("studentNo").orEmpty(),
                    l.optStr("shiftLabel"),
                    l.optStr("fromGroup"),
                    l.optStr("toGroup"),
                    adm?.optStr("fullName").orEmpty()
                ).joinToString(" ").lowercase()
                matchCat && (q.isEmpty() || hay.contains(q))
            }

            if (filtered.isEmpty()) {
                val empty = UiKit.card(ctx)
                empty.addView(UiKit.mutedText(ctx, "Không có nhật ký nào phù hợp."))
                itemsBox.addView(empty)
                return
            }

            for (l in filtered) {
                val c = UiKit.card(ctx, 12)
                val stu = l.optJSONObject("student")
                val adm = l.optJSONObject("admin")
                val act = l.optStr("action")
                val (lbl, bg, fg) = when (act) {
                    "REGISTER" -> Triple("Đăng ký", UiKit.EMERALD_BG, UiKit.EMERALD)
                    "ADMIN_ADD" -> Triple("Bổ sung", UiKit.SKY_BG, UiKit.ACCENT_TEXT)
                    "CANCEL" -> Triple("Hủy đăng ký", UiKit.ROSE_BG, UiKit.ROSE)
                    "ADMIN_REMOVE" -> Triple("Xóa khỏi ca", UiKit.ROSE_BG, UiKit.ROSE)
                    "CHANGE_GROUP" -> Triple("Chuyển nhóm", UiKit.AMBER_BG, UiKit.AMBER)
                    else -> Triple(UiKit.vnStatus(act), UiKit.SLATE_100, UiKit.SLATE_700)
                }
                val top = UiKit.hRow(ctx)
                top.addView(UiKit.titleText(ctx, stu?.optStr("fullName").orEmpty().ifBlank { "—" }, 13.5f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                top.addView(UiKit.badge(ctx, lbl, bg, fg))
                c.addView(top)
                c.addView(UiKit.mutedText(ctx, "${stu?.optStr("studentNo").orEmpty().ifBlank { "—" }} • ${UiKit.formatDateTimeVN(l.optStr("createdAt"))}"))
                val shLbl = l.optStr("shiftLabel")
                if (shLbl.isNotBlank()) c.addView(UiKit.bodyText(ctx, shLbl, 12.5f))
                if (act == "CHANGE_GROUP") {
                    c.addView(UiKit.mutedText(ctx, "${l.optStr("fromGroup").ifBlank { "Chưa phân nhóm" }} → ${l.optStr("toGroup").ifBlank { "Chưa phân nhóm" }}"))
                } else {
                    val g = l.optStr("toGroup").ifBlank { l.optStr("fromGroup") }
                    if (g.isNotBlank()) c.addView(UiKit.mutedText(ctx, "Nhóm: $g"))
                }
                val actor = if (l.optStr("actorType") == "ADMIN") "Quản trị: ${adm?.optStr("fullName").orEmpty().ifBlank { "Admin" }}" else "Sinh viên tự thực hiện"
                c.addView(UiKit.mutedText(ctx, actor, 11.5f))
                itemsBox.addView(c)
            }
        }

        for ((k, lbl) in pills) {
            val b = UiKit.outlineBtn(ctx, lbl) {
                logFilter = k
                stylePills()
                renderLogItems()
            }.apply {
                textSize = 11.5f
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            }
            pillButtons[k] = b
            pillRow.addView(b)
        }
        pillScroll.addView(pillRow)
        filterCard.addView(pillScroll)
        rootBox.addView(filterCard)
        rootBox.addView(itemsBox)

        searchIn.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                logSearch = e?.toString().orEmpty()
                renderLogItems()
            }
        })
        stylePills()
        renderLogItems()
    }

    private fun showCreateActivityDialog() {
        val nameIn = UiKit.input(ctx, "Tên hoạt động *")
        val orgIn = UiKit.input(ctx, "Đơn vị tổ chức", host.api.session?.department ?: "")
        val locIn = UiKit.input(ctx, "Địa điểm")
        val daysIn = UiKit.input(ctx, "Số ngày TN / buổi", "1", InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val capIn = UiKit.input(ctx, "Chỉ tiêu tối đa toàn HĐ (trống = ∞)", "", InputType.TYPE_CLASS_NUMBER)
        val descIn = UiKit.input(ctx, "Mô tả hoạt động")
        val reqRegCb = UiKit.checkBox(ctx, "Bắt buộc đăng ký trước khi điểm danh", false)

        val statusOptions = listOf("REGISTRATION_OPEN", "DRAFT", "IN_PROGRESS", "REGISTRATION_CLOSED")
        var pickedStatus = "REGISTRATION_OPEN"
        lateinit var statusBtn: Button
        statusBtn = UiKit.outlineBtn(ctx, "Trạng thái: ${UiKit.vnStatus(pickedStatus)}") {
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn trạng thái ban đầu")
                .setItems(statusOptions.map { UiKit.vnStatus(it) }.toTypedArray()) { _, idx ->
                    pickedStatus = statusOptions[idx]
                    statusBtn.text = "Trạng thái: ${UiKit.vnStatus(pickedStatus)}"
                }
                .show()
        }
        statusBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = UiKit.dp(ctx, 8)
        }

        // Auto-shift schedule generator
        var startDateIso = UiKit.todayIsoVN()
        var endDateIso = ""
        val selectedDays = mutableSetOf(1, 2, 3, 4, 5, 6) // Mon–Sat default
        val dayLabels = listOf(0 to "CN", 1 to "T2", 2 to "T3", 3 to "T4", 4 to "T5", 5 to "T6", 6 to "T7")
        val dayRow = HorizontalScrollView(ctx).apply { isHorizontalScrollBarEnabled = false }
        val dayInner = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
        for ((dNum, dLbl) in dayLabels) {
            lateinit var b: Button
            fun styleDay() {
                val active = dNum in selectedDays
                b.background = UiKit.roundedBg(if (active) (if (UiKit.darkMode) UiKit.SKY else UiKit.NAVY) else UiKit.SURFACE, 8, ctx, UiKit.SLATE_200, 1)
                b.setTextColor(if (active) UiKit.WHITE else UiKit.SLATE_700)
            }
            b = UiKit.outlineBtn(ctx, dLbl) {
                if (dNum in selectedDays) selectedDays.remove(dNum) else selectedDays.add(dNum)
                styleDay()
            }.apply {
                textSize = 11.5f
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 6), UiKit.dp(ctx, 10), UiKit.dp(ctx, 6))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 5)
                }
            }
            styleDay()
            dayInner.addView(b)
        }
        dayRow.addView(dayInner)

        val cbMorning = UiKit.checkBox(ctx, "Ca Sáng (07:30 - 11:30)", false)
        val cbAfternoon = UiKit.checkBox(ctx, "Ca Chiều (13:30 - 17:00)", false)
        val cbEvening = UiKit.checkBox(ctx, "Ca Tối (18:00 - 21:00)", false)
        val shiftCapIn = UiKit.input(ctx, "Chỉ tiêu SV mỗi ca (trống = không giới hạn)", "", InputType.TYPE_CLASS_NUMBER)

        val scroll = ScrollView(ctx)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
            addView(orgIn)
            addView(locIn)
            addView(daysIn)
            addView(capIn)
            addView(statusBtn)
            addView(reqRegCb)
            addView(descIn)
            addView(UiKit.divider(ctx))
            addView(UiKit.titleText(ctx, "Tạo lịch ca tự động (tùy chọn)", 13.5f))
            addView(UiKit.mutedText(ctx, "Chọn khoảng ngày và buổi (Sáng/Chiều/Tối) để hệ thống tự sinh danh sách ca trực.", 11.5f))
            addView(UiKit.spacer(ctx, 6))
            addView(UiKit.datePickerField(ctx, "Từ ngày", startDateIso, allowClear = true) { startDateIso = it })
            addView(UiKit.datePickerField(ctx, "Đến ngày", endDateIso, allowClear = true) { endDateIso = it })
            addView(UiKit.mutedText(ctx, "Các thứ trong tuần:", 11.5f))
            addView(UiKit.spacer(ctx, 4))
            addView(dayRow)
            addView(UiKit.spacer(ctx, 6))
            addView(cbMorning)
            addView(cbAfternoon)
            addView(cbEvening)
            addView(shiftCapIn)
        }
        scroll.addView(box)

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Tạo hoạt động tình nguyện")
            .setView(scroll)
            .setPositiveButton("Tạo mới", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()

        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val nm = nameIn.text.toString().trim()
            if (nm.isEmpty()) {
                UiKit.toast(ctx, "Vui lòng nhập tên hoạt động")
                return@setOnClickListener
            }
            val sessionsPerDay = mutableListOf<String>()
            if (cbMorning.isChecked) sessionsPerDay.add("Sáng")
            if (cbAfternoon.isChecked) sessionsPerDay.add("Chiều")
            if (cbEvening.isChecked) sessionsPerDay.add("Tối")

            val body = JSONObject()
                .put("name", nm)
                .put("organizer", orgIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("location", locIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("activityDate", startDateIso.ifEmpty { JSONObject.NULL })
                .put("startDate", startDateIso.ifEmpty { JSONObject.NULL })
                .put("endDate", endDateIso.ifEmpty { startDateIso.ifEmpty { JSONObject.NULL } })
                .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: 1.0)
                .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                .put("description", descIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("requireRegistration", reqRegCb.isChecked)
                .put("status", pickedStatus)
            if (sessionsPerDay.isNotEmpty()) {
                body.put("sessionsPerDay", JSONArray(sessionsPerDay))
                body.put("daysOfWeek", JSONArray(selectedDays.sorted()))
                body.put("shiftCapacity", shiftCapIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
            }
            host.api.runAsync {
                val r = host.api.post("/activities", body)
                host.runOnUiAlive {
                    if (r.ok) {
                        val sc = r.json.optInt("createdShiftsCount", 0)
                        val msg = if (sc > 0) "Đã tạo hoạt động và $sc ca trực tự động" else "Đã tạo hoạt động tình nguyện"
                        UiKit.toast(ctx, msg)
                        dlg.dismiss()
                        loadList()
                    } else {
                        UiKit.toast(ctx, r.message)
                    }
                }
            }
        }
    }
}
