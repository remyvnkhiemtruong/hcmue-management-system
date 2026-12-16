package vn.edu.hcmue.attendance

import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject

class ActivitiesScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootBox: LinearLayout
    private var activities = listOf<JSONObject>()
    private var selectedActivityId: String? = null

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

    private fun loadList() {
        selectedActivityId = null
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/activities")
            host.api.onUi {
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val list = mutableListOf<JSONObject>()
                for (i in 0 until arr.length()) list.add(arr.getJSONObject(i))
                activities = list
                renderList()
            }
        }
    }

    private fun renderList() {
        rootBox.removeAllViews()
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Hoạt động tình nguyện (${activities.size})", 16.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (host.api.session?.canCreateActivity == true) {
            top.addView(UiKit.primaryBtn(ctx, "+ Tạo mới") { showCreateActivityDialog() })
        }
        rootBox.addView(top)
        rootBox.addView(UiKit.spacer(ctx, 10))

        for (a in activities) {
            val c = UiKit.card(ctx)
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, a.optString("name"), 14.5f, UiKit.NAVY).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val st = a.optString("status")
            row.addView(
                UiKit.badge(
                    ctx,
                    UiKit.vnStatus(st),
                    if (st == "REGISTRATION_OPEN") UiKit.EMERALD_BG else UiKit.SLATE_100,
                    if (st == "REGISTRATION_OPEN") UiKit.EMERALD else UiKit.SLATE_700
                )
            )
            c.addView(row)
            c.addView(UiKit.spacer(ctx, 4))
            val cnt = a.optJSONObject("_count")
            c.addView(
                UiKit.mutedText(
                    ctx,
                    "${UiKit.formatDateVN(a.optString("activityDate"))} • ${a.optString("location").ifBlank { "—" }}"
                )
            )
            c.addView(
                UiKit.mutedText(
                    ctx,
                    "${a.optDouble("volunteerDays", 0.0)} ngày TN / buổi • ${cnt?.optInt("registrations", 0) ?: 0} đăng ký"
                )
            )
            c.setOnClickListener { loadDetail(a.optString("id")) }
            rootBox.addView(c)
        }
    }

    // Detail View with 5 native tabs: OVERVIEW | SHIFTS | REGISTRATIONS | APPROVALS | LOGS
    private var detailTab = "OVERVIEW"
    private var curActivity: JSONObject? = null
    private var curShifts = listOf<JSONObject>()
    private var curRegs = listOf<JSONObject>()
    private var curApprovals = listOf<JSONObject>()
    private var curLogs = listOf<JSONObject>()

    private fun loadDetail(actId: String) {
        selectedActivityId = actId
        swipe.isRefreshing = true
        host.api.runAsync {
            val rAct = host.api.get("/activities/$actId")
            val rSh = host.api.get("/activities/$actId/shifts")
            val rReg = host.api.get("/activities/$actId/registrations")
            val rApp = host.api.get("/activities/$actId/approvals")
            val rLog = host.api.get("/activities/$actId/logs")
            host.api.onUi {
                swipe.isRefreshing = false
                if (!rAct.ok) {
                    UiKit.toast(ctx, rAct.message)
                    loadList()
                    return@onUi
                }
                curActivity = rAct.json.optJSONObject("data")
                curShifts = toList(rSh.json.optJSONArray("data"))
                curRegs = toList(rReg.json.optJSONArray("data"))
                curApprovals = toList(rApp.json.optJSONArray("data"))
                curLogs = toList(rLog.json.optJSONArray("data"))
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
        val actId = a.optString("id")
        rootBox.removeAllViews()

        val backRow = UiKit.hRow(ctx)
        backRow.addView(UiKit.outlineBtn(ctx, "← Danh sách hoạt động") { loadList() }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        backRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
            UiKit.confirm(ctx, "Xóa hoạt động", "Xóa vĩnh viễn \"${a.optString("name")}\"?") {
                host.api.runAsync {
                    val r = host.api.delete("/activities/$actId?force=true")
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadList()
                    }
                }
            }
        })
        rootBox.addView(backRow)
        rootBox.addView(UiKit.spacer(ctx, 8))

        val head = UiKit.card(ctx)
        head.addView(UiKit.titleText(ctx, a.optString("name"), 16f, UiKit.NAVY))
        head.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(a.optString("activityDate"))} • ${a.optString("location").ifBlank { "—" }} • ${a.optDouble("volunteerDays", 0.0)} ngày TN"))
        rootBox.addView(head)

        // 5-Tab Bar
        val tabBar = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = UiKit.dp(ctx, 10)
            }
        }
        val tabs = listOf(
            "OVERVIEW" to "Chi tiết",
            "SHIFTS" to "Ca (${curShifts.size})",
            "REGISTRATIONS" to "ĐK (${curRegs.size})",
            "APPROVALS" to "Duyệt (${curApprovals.size})",
            "LOGS" to "Nhật ký (${curLogs.size})",
        )
        for ((k, lbl) in tabs) {
            val b = if (detailTab == k) {
                UiKit.primaryBtn(ctx, lbl) { detailTab = k; renderDetail() }
            } else {
                UiKit.outlineBtn(ctx, lbl) { detailTab = k; renderDetail() }
            }
            b.textSize = 11.5f
            b.setPadding(UiKit.dp(ctx, 6), UiKit.dp(ctx, 6), UiKit.dp(ctx, 6), UiKit.dp(ctx, 6))
            b.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 3)
            }
            tabBar.addView(b)
        }
        rootBox.addView(tabBar)

        when (detailTab) {
            "OVERVIEW" -> renderOverviewTab(a)
            "SHIFTS" -> renderShiftsTab(actId)
            "REGISTRATIONS" -> renderRegsTab(actId)
            "APPROVALS" -> renderApprovalsTab(actId)
            "LOGS" -> renderLogsTab()
        }
    }

    private fun renderOverviewTab(a: JSONObject) {
        val actId = a.optString("id")
        val c = UiKit.card(ctx)
        val nameIn = UiKit.input(ctx, "Tên hoạt động", a.optString("name"))
        val locIn = UiKit.input(ctx, "Địa điểm", a.optString("location"))
        val daysIn = UiKit.input(ctx, "Số ngày TN / buổi", a.optDouble("volunteerDays", 1.0).toString(), InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val capIn = UiKit.input(ctx, "Chỉ tiêu tối đa", if (a.isNull("capacity")) "" else a.optInt("capacity").toString(), InputType.TYPE_CLASS_NUMBER)
        val descIn = UiKit.input(ctx, "Mô tả", a.optString("description"))
        val statuses = listOf("REGISTRATION_OPEN", "CLOSED", "COMPLETED", "DRAFT")
        var curSt = a.optString("status", "REGISTRATION_OPEN")

        c.addView(UiKit.mutedText(ctx, "Tên hoạt động")); c.addView(nameIn)
        c.addView(UiKit.mutedText(ctx, "Địa điểm")); c.addView(locIn)
        c.addView(UiKit.mutedText(ctx, "Số ngày TN / buổi")); c.addView(daysIn)
        c.addView(UiKit.mutedText(ctx, "Số lượng tối đa")); c.addView(capIn)
        c.addView(UiKit.mutedText(ctx, "Mô tả")); c.addView(descIn)

        val stBtn = UiKit.outlineBtn(ctx, "Trạng thái: ${UiKit.vnStatus(curSt)}") {
            val labels = statuses.map { UiKit.vnStatus(it) }.toTypedArray()
            AlertDialog.Builder(ctx)
                .setTitle("Chọn trạng thái")
                .setItems(labels) { _, which ->
                    curSt = statuses[which]
                    a.put("status", curSt)
                    renderDetail()
                }
                .show()
        }
        c.addView(stBtn)
        c.addView(UiKit.spacer(ctx, 10))
        c.addView(UiKit.primaryBtn(ctx, "Lưu thay đổi") {
            val body = JSONObject()
                .put("name", nameIn.text.toString().trim())
                .put("location", locIn.text.toString().trim())
                .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: 0.0)
                .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                .put("description", descIn.text.toString().trim())
                .put("status", curSt)
            host.api.runAsync {
                val r = host.api.patch("/activities/$actId", body)
                host.api.onUi {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) loadDetail(actId)
                }
            }
        })
        rootBox.addView(c)
    }

    private fun renderShiftsTab(actId: String) {
        val addCard = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Lịch ca & Nhóm công việc", 14.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        top.addView(UiKit.primaryBtn(ctx, "+ Thêm ca") { showAddShiftDialog(actId) })
        addCard.addView(top)
        rootBox.addView(addCard)

        for (sh in curShifts) {
            val shId = sh.optString("id")
            val c = UiKit.card(ctx)
            val sTop = UiKit.hRow(ctx)
            sTop.addView(
                UiKit.titleText(
                    ctx,
                    "Ca ${sh.optString("sessionLabel")} • ${sh.optString("dayOfWeek")} (${UiKit.formatDateVN(sh.optString("shiftDate"))})",
                    13.5f,
                    UiKit.NAVY
                ).apply { layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f) }
            )
            c.addView(sTop)
            val regs = toList(sh.optJSONArray("registrations"))
            val groups = toList(sh.optJSONArray("groups"))
            val cap = if (sh.isNull("capacity")) "∞" else sh.optInt("capacity").toString()
            c.addView(UiKit.mutedText(ctx, "${sh.optString("timeRange").ifBlank { "—" }} • ${regs.size}/$cap SV • ${groups.size} nhóm"))
            c.addView(UiKit.spacer(ctx, 6))

            val shBtnRow = UiKit.hRow(ctx)
            shBtnRow.addView(UiKit.outlineBtn(ctx, "Sửa ca") { showEditShiftDialog(actId, sh) }.apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 4) }
            })
            shBtnRow.addView(UiKit.outlineBtn(ctx, "+ Nhóm") { showGroupDialog(actId, shId, null) }.apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 4) }
            })
            shBtnRow.addView(UiKit.outlineBtn(ctx, "+ SV") { showAddStudentToShiftDialog(actId, shId, groups) }.apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 4) }
            })
            shBtnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                UiKit.confirm(ctx, "Xóa ca trực", "Xóa ca này và danh sách trong ca?") {
                    host.api.runAsync {
                        val r = host.api.delete("/activities/shifts/$shId")
                        host.api.onUi {
                            UiKit.toast(ctx, r.message)
                            if (r.ok) loadDetail(actId)
                        }
                    }
                }
            })
            c.addView(shBtnRow)
            c.addView(UiKit.divider(ctx))

            // Render each group + Unassigned
            val sections = groups.map { it.optString("id") to it } + listOf("" to null)
            for ((gId, gObj) in sections) {
                val members = regs.filter { (it.optString("groupId")) == gId }
                if (gId.isEmpty() && members.isEmpty()) continue
                val gHeader = UiKit.hRow(ctx)
                val gName = gObj?.optString("name") ?: "Chưa phân nhóm"
                val gCap = if (gObj == null || gObj.isNull("maxPerShift")) "" else "/${gObj.optInt("maxPerShift")}"
                val gDays = if (gObj != null && !gObj.isNull("volunteerDays")) " • ${gObj.optDouble("volunteerDays")} ngày TN" else ""
                gHeader.addView(UiKit.titleText(ctx, "$gName (${members.size}$gCap SV$gDays)", 13f, UiKit.EMERALD).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                if (gObj != null) {
                    gHeader.addView(UiKit.outlineBtn(ctx, "Sửa") { showGroupDialog(actId, shId, gObj) }.apply {
                        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 4) }
                    })
                    gHeader.addView(UiKit.dangerBtn(ctx, "Xóa") {
                        UiKit.confirm(ctx, "Xóa nhóm", "Xóa nhóm \"$gName\"? Thành viên sẽ về Chưa phân nhóm.") {
                            host.api.runAsync {
                                val r = host.api.delete("/activities/shifts/$shId/groups/$gId")
                                host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                            }
                        }
                    })
                }
                c.addView(gHeader)
                for (m in members) {
                    val stu = m.optJSONObject("student") ?: continue
                    val regId = m.optString("id")
                    val mRow = UiKit.hRow(ctx)
                    mRow.setPadding(0, UiKit.dp(ctx, 4), 0, UiKit.dp(ctx, 4))
                    mRow.addView(UiKit.bodyText(ctx, "${stu.optString("fullName")} (${stu.optString("studentNo")})", 12.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    mRow.addView(UiKit.outlineBtn(ctx, "Đổi nhóm") {
                        val names = (listOf("Chưa phân nhóm") + groups.map { it.optString("name") }).toTypedArray()
                        val ids = listOf<String?>(null) + groups.map { it.optString("id") }
                        AlertDialog.Builder(ctx)
                            .setTitle("Chuyển nhóm cho ${stu.optString("fullName")}")
                            .setItems(names) { _, idx ->
                                host.api.runAsync {
                                    val r = host.api.patch(
                                        "/activities/shifts/$shId/registrations/$regId/group",
                                        JSONObject().put("groupId", ids[idx] ?: JSONObject.NULL)
                                    )
                                    host.api.onUi {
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
                        UiKit.confirm(ctx, "Xóa khỏi ca", "Xóa ${stu.optString("fullName")} khỏi ca này?") {
                            host.api.runAsync {
                                val r = host.api.delete("/activities/shifts/$shId/registrations/$regId")
                                host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                            }
                        }
                    })
                    c.addView(mRow)
                }
                c.addView(UiKit.spacer(ctx, 6))
            }
            rootBox.addView(c)
        }
    }

    private fun showEditShiftDialog(actId: String, sh: JSONObject) {
        val shId = sh.optString("id")
        val timeIn = UiKit.input(ctx, "Khung giờ (VD: 07:30 - 11:30)", sh.optString("timeRange"))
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
        AlertDialog.Builder(ctx)
            .setTitle("Sửa giờ & chỉ tiêu ca")
            .setView(box)
            .setPositiveButton("Lưu ca") { _, _ ->
                val body = JSONObject()
                    .put("timeRange", timeIn.text.toString().trim())
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.patch("/activities/shifts/$shId", body)
                    host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) loadDetail(actId) }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showAddShiftDialog(actId: String) {
        val dateIn = UiKit.input(ctx, "Ngày trực (YYYY-MM-DD, VD: 2026-12-18)")
        val labelIn = UiKit.input(ctx, "Buổi (Sáng / Chiều / Tối)", "Sáng")
        val timeIn = UiKit.input(ctx, "Khung giờ", "07:30 - 11:30")
        val capIn = UiKit.input(ctx, "Chỉ tiêu SV", "20", InputType.TYPE_CLASS_NUMBER)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(dateIn); addView(labelIn); addView(timeIn); addView(capIn)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Thêm ca tình nguyện")
            .setView(box)
            .setPositiveButton("Thêm ca") { _, _ ->
                val body = JSONObject()
                    .put("shiftDate", dateIn.text.toString().trim())
                    .put("sessionLabel", labelIn.text.toString().trim())
                    .put("timeRange", timeIn.text.toString().trim())
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.post("/activities/$actId/shifts", body)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showGroupDialog(actId: String, shiftId: String, existing: JSONObject?) {
        val nameIn = UiKit.input(ctx, "Tên nhóm *", existing?.optString("name") ?: "")
        val descIn = UiKit.input(ctx, "Mô tả", existing?.optString("description") ?: "")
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
        AlertDialog.Builder(ctx)
            .setTitle(if (existing == null) "Thêm nhóm công việc" else "Sửa nhóm công việc")
            .setView(box)
            .setPositiveButton("Lưu nhóm") { _, _ ->
                val body = JSONObject()
                    .put("name", nameIn.text.toString().trim())
                    .put("description", descIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("maxPerShift", capIn.text.toString().toIntOrNull() ?: JSONObject.NULL)
                    .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = if (existing == null) {
                        host.api.post("/activities/shifts/$shiftId/groups", body)
                    } else {
                        host.api.patch("/activities/shifts/$shiftId/groups/${existing.optString("id")}", body)
                    }
                    host.api.onUi {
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
        val grpBtn = UiKit.outlineBtn(ctx, "Nhóm: Chưa phân nhóm") {
            val names = (listOf("Chưa phân nhóm") + groups.map { it.optString("name") }).toTypedArray()
            AlertDialog.Builder(ctx)
                .setTitle("Chọn nhóm")
                .setItems(names) { _, idx ->
                    chosenGroupId = if (idx == 0) null else groups[idx - 1].optString("id")
                }
                .show()
        }
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn)
            if (groups.isNotEmpty()) addView(grpBtn)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Bổ sung sinh viên vào ca")
            .setView(box)
            .setPositiveButton("Bổ sung") { _, _ ->
                val body = JSONObject()
                    .put("studentNo", mssvIn.text.toString().trim())
                    .put("groupId", chosenGroupId ?: JSONObject.NULL)
                host.api.runAsync {
                    val r = host.api.post("/activities/shifts/$shiftId/registrations", body)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadDetail(actId)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun renderRegsTab(actId: String) {
        val c = UiKit.card(ctx)
        val mssvIn = UiKit.input(ctx, "Nhập MSSV để thêm đăng ký...")
        c.addView(mssvIn)
        c.addView(UiKit.primaryBtn(ctx, "+ Thêm vào danh sách đăng ký") {
            val v = mssvIn.text.toString().trim()
            if (v.isEmpty()) return@primaryBtn
            host.api.runAsync {
                val r = host.api.post("/activities/$actId/registrations", JSONObject().put("studentNo", v))
                host.api.onUi {
                    UiKit.toast(ctx, if (r.json.optInt("added", 0) > 0) "Đã thêm sinh viên" else r.message)
                    loadDetail(actId)
                }
            }
        })
        rootBox.addView(c)

        for ((idx, r) in curRegs.withIndex()) {
            val stu = r.optJSONObject("student") ?: continue
            val item = UiKit.card(ctx, 11)
            item.addView(UiKit.titleText(ctx, "${idx + 1}. ${stu.optString("fullName")}", 13.5f))
            item.addView(UiKit.mutedText(ctx, "${stu.optString("studentNo")} • ${stu.optString("department")} • ${UiKit.formatDateTimeVN(r.optString("registrationTime"))}"))
            rootBox.addView(item)
        }
    }

    private fun renderApprovalsTab(actId: String) {
        val topCard = UiKit.card(ctx)
        topCard.addView(UiKit.mutedText(ctx, "Chỉ sinh viên đủ Vào & Ra trong cùng buổi mới đủ điều kiện cộng ngày TN."))
        topCard.addView(UiKit.spacer(ctx, 8))
        topCard.addView(UiKit.primaryBtn(ctx, "Duyệt tất cả đủ điều kiện") {
            val ids = curApprovals
                .filter { it.optBoolean("eligible") && it.optString("approvalStatus") != "APPROVED" }
                .map { it.optString("studentId") }
            if (ids.isEmpty()) {
                UiKit.toast(ctx, "Không có sinh viên đủ điều kiện chờ duyệt")
                return@primaryBtn
            }
            host.api.runAsync {
                val r = host.api.post("/activities/$actId/approve-bulk", JSONObject().put("studentIds", JSONArray(ids)))
                host.api.onUi {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) loadDetail(actId)
                }
            }
        })
        rootBox.addView(topCard)

        for (ap in curApprovals) {
            val item = UiKit.card(ctx, 12)
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, ap.optString("fullName"), 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val days = if (ap.optString("approvalStatus") == "APPROVED") ap.optDouble("approvedDays") else ap.optDouble("suggestedDays")
            row.addView(UiKit.badge(ctx, "$days ngày TN", UiKit.SKY_BG, UiKit.NAVY))
            item.addView(row)
            item.addView(UiKit.mutedText(ctx, "${ap.optString("studentNo")} • Vào: ${if (ap.optBoolean("hasCheckIn")) "✓" else "✗"} • Ra: ${if (ap.optBoolean("hasCheckOut")) "✓" else "✗"} • ${UiKit.vnStatus(ap.optString("approvalStatus"))}"))
            if (ap.optBoolean("eligible")) {
                item.addView(UiKit.spacer(ctx, 6))
                item.addView(UiKit.outlineBtn(ctx, if (ap.optString("approvalStatus") == "APPROVED") "Cập nhật duyệt" else "Duyệt & Cộng ngày", UiKit.EMERALD, UiKit.EMERALD) {
                    host.api.runAsync {
                        val r = host.api.post("/activities/$actId/approve", JSONObject().put("studentId", ap.optString("studentId")))
                        host.api.onUi {
                            UiKit.toast(ctx, r.message)
                            if (r.ok) loadDetail(actId)
                        }
                    }
                })
            }
            rootBox.addView(item)
        }
    }

    private fun renderLogsTab() {
        if (curLogs.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Chưa có nhật ký đăng ký, hủy hoặc chuyển nhóm nào."))
            rootBox.addView(empty)
            return
        }
        for (l in curLogs) {
            val c = UiKit.card(ctx, 12)
            val stu = l.optJSONObject("student")
            val adm = l.optJSONObject("admin")
            val act = l.optString("action")
            val (lbl, bg, fg) = when (act) {
                "REGISTER" -> Triple("Đăng ký", UiKit.EMERALD_BG, UiKit.EMERALD)
                "ADMIN_ADD" -> Triple("Bổ sung", UiKit.SKY_BG, UiKit.NAVY)
                "CANCEL" -> Triple("Hủy đăng ký", UiKit.ROSE_BG, UiKit.ROSE)
                "ADMIN_REMOVE" -> Triple("Xóa khỏi ca", UiKit.ROSE_BG, UiKit.ROSE)
                "CHANGE_GROUP" -> Triple("Chuyển nhóm", UiKit.AMBER_BG, UiKit.AMBER)
                else -> Triple(act, UiKit.SLATE_100, UiKit.SLATE_700)
            }
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, stu?.optString("fullName") ?: "—", 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.badge(ctx, lbl, bg, fg))
            c.addView(top)
            c.addView(UiKit.mutedText(ctx, "${stu?.optString("studentNo") ?: "—"} • ${UiKit.formatDateTimeVN(l.optString("createdAt"))}"))
            val shLbl = l.optString("shiftLabel")
            if (shLbl.isNotBlank()) c.addView(UiKit.bodyText(ctx, shLbl, 12.5f))
            if (act == "CHANGE_GROUP") {
                c.addView(UiKit.mutedText(ctx, "${l.optString("fromGroup").ifBlank { "Chưa phân nhóm" }} → ${l.optString("toGroup").ifBlank { "Chưa phân nhóm" }}"))
            } else {
                val g = l.optString("toGroup").ifBlank { l.optString("fromGroup") }
                if (g.isNotBlank()) c.addView(UiKit.mutedText(ctx, "Nhóm: $g"))
            }
            val actor = if (l.optString("actorType") == "ADMIN") "Quản trị: ${adm?.optString("fullName") ?: "Admin"}" else "Sinh viên tự thực hiện"
            c.addView(UiKit.mutedText(ctx, actor, 11.5f))
            rootBox.addView(c)
        }
    }

    private fun showCreateActivityDialog() {
        val nameIn = UiKit.input(ctx, "Tên hoạt động *")
        val dateIn = UiKit.input(ctx, "Ngày tổ chức (YYYY-MM-DD)")
        val locIn = UiKit.input(ctx, "Địa điểm")
        val daysIn = UiKit.input(ctx, "Số ngày TN / buổi", "1", InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val descIn = UiKit.input(ctx, "Mô tả hoạt động")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn); addView(dateIn); addView(locIn); addView(daysIn); addView(descIn)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Tạo hoạt động tình nguyện")
            .setView(box)
            .setPositiveButton("Tạo mới") { _, _ ->
                val body = JSONObject()
                    .put("name", nameIn.text.toString().trim())
                    .put("activityDate", dateIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("location", locIn.text.toString().trim())
                    .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: 1.0)
                    .put("description", descIn.text.toString().trim())
                    .put("status", "REGISTRATION_OPEN")
                host.api.runAsync {
                    val r = host.api.post("/activities", body)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadList()
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}
