package vn.edu.hcmue.attendance

import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject

class RoomsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout
    private var catalog = listOf<JSONObject>()

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(box)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val rCat = host.api.get("/rooms/catalog")
            val rList = host.api.get("/rooms")
            host.api.onUi {
                swipe.isRefreshing = false
                val catArr = rCat.json.optJSONArray("data") ?: JSONArray()
                catalog = (0 until catArr.length()).map { catArr.getJSONObject(it) }
                box.removeAllViews()

                val top = UiKit.hRow(ctx)
                top.addView(UiKit.titleText(ctx, "Đăng ký mượn phòng", 16f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                top.addView(UiKit.primaryBtn(ctx, "+ Đăng ký phòng") { showBookDialog() })
                box.addView(top)
                box.addView(UiKit.spacer(ctx, 10))

                val arr = rList.json.optJSONArray("data") ?: JSONArray()
                if (arr.length() == 0) {
                    val empty = UiKit.card(ctx)
                    empty.addView(UiKit.mutedText(ctx, "Chưa có phiếu đăng ký mượn phòng nào."))
                    box.addView(empty)
                    return@onUi
                }
                val isManager = host.api.session?.canManageRooms == true
                for (i in 0 until arr.length()) {
                    val b = arr.getJSONObject(i)
                    val c = UiKit.card(ctx, 12)
                    val st = b.optString("status")
                    val (bg, fg) = when (st) {
                        "APPROVED" -> UiKit.EMERALD_BG to UiKit.EMERALD
                        "REJECTED" -> UiKit.ROSE_BG to UiKit.ROSE
                        else -> UiKit.AMBER_BG to UiKit.AMBER
                    }
                    val row = UiKit.hRow(ctx)
                    row.addView(UiKit.titleText(ctx, "${b.optString("roomName")} — ${b.optString("campus")}", 13.5f, UiKit.NAVY).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    row.addView(UiKit.badge(ctx, UiKit.vnStatus(st), bg, fg))
                    c.addView(row)
                    c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(b.optString("bookingDate"))} • ${b.optString("startTime")} – ${b.optString("endTime")}"))
                    c.addView(UiKit.bodyText(ctx, "Mục đích: ${b.optString("purpose")}", 12.5f))
                    c.addView(UiKit.mutedText(ctx, "Người đăng ký: ${b.optString("requester")} (${b.optString("unitName").ifBlank { b.optString("studentNo") }})"))

                    if (isManager) {
                        c.addView(UiKit.spacer(ctx, 6))
                        val actRow = UiKit.hRow(ctx)
                        if (st != "APPROVED") {
                            actRow.addView(UiKit.outlineBtn(ctx, "Duyệt", UiKit.EMERALD, UiKit.EMERALD) {
                                updateStatus(b.optString("id"), "APPROVED")
                            }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) } })
                        }
                        if (st != "REJECTED") {
                            actRow.addView(UiKit.outlineBtn(ctx, "Từ chối", UiKit.AMBER, UiKit.AMBER) {
                                updateStatus(b.optString("id"), "REJECTED")
                            }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) } })
                        }
                        actRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                            UiKit.confirm(ctx, "Xóa phiếu mượn phòng", "Xác nhận xóa phiếu này?") {
                                host.api.runAsync {
                                    val r = host.api.delete("/rooms/${b.optString("id")}")
                                    host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) load() }
                                }
                            }
                        })
                        c.addView(actRow)
                    }
                    box.addView(c)
                }
            }
        }
    }

    private fun updateStatus(id: String, status: String) {
        host.api.runAsync {
            val r = host.api.patch("/rooms/$id/status", JSONObject().put("status", status))
            host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) load() }
        }
    }

    private fun showBookDialog() {
        val campusIn = UiKit.input(ctx, "Cơ sở (VD: An Dương Vương)", catalog.firstOrNull()?.optString("name") ?: "An Dương Vương")
        val roomIn = UiKit.input(ctx, "Phòng (VD: Hội trường B)")
        val dateIn = UiKit.input(ctx, "Ngày mượn (YYYY-MM-DD)")
        val startIn = UiKit.input(ctx, "Giờ bắt đầu (VD: 07:30)", "07:30")
        val endIn = UiKit.input(ctx, "Giờ kết thúc (VD: 11:30)", "11:30")
        val unitIn = UiKit.input(ctx, "Đơn vị / Khoa", host.api.session?.department ?: "")
        val reqIn = UiKit.input(ctx, "Người đăng ký", host.api.session?.fullName ?: "")
        val purposeIn = UiKit.input(ctx, "Mục đích sử dụng *")

        val scroll = ScrollView(ctx)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 18)
            setPadding(p, UiKit.dp(ctx, 10), p, 0)
            if (catalog.isNotEmpty()) {
                addView(UiKit.outlineBtn(ctx, "Chọn nhanh từ danh mục phòng") {
                    val options = mutableListOf<Pair<String, String>>()
                    for (cp in catalog) {
                        val cpName = cp.optString("name")
                        val rooms = cp.optJSONArray("rooms") ?: JSONArray()
                        for (ri in 0 until rooms.length()) {
                            options.add(cpName to rooms.getJSONObject(ri).optString("name"))
                        }
                    }
                    if (options.isNotEmpty()) {
                        AlertDialog.Builder(ctx)
                            .setTitle("Chọn phòng")
                            .setItems(options.map { "${it.second} (${it.first})" }.toTypedArray()) { _, idx ->
                                campusIn.setText(options[idx].first)
                                roomIn.setText(options[idx].second)
                            }
                            .show()
                    }
                })
                addView(UiKit.spacer(ctx, 8))
            }
            addView(campusIn); addView(roomIn); addView(dateIn); addView(startIn); addView(endIn)
            addView(unitIn); addView(reqIn); addView(purposeIn)
        }
        scroll.addView(form)

        AlertDialog.Builder(ctx)
            .setTitle("Phiếu đăng ký mượn phòng")
            .setView(scroll)
            .setPositiveButton("Gửi đăng ký") { _, _ ->
                val body = JSONObject()
                    .put("campus", campusIn.text.toString().trim())
                    .put("roomName", roomIn.text.toString().trim())
                    .put("bookingDate", dateIn.text.toString().trim())
                    .put("startTime", startIn.text.toString().trim())
                    .put("endTime", endIn.text.toString().trim())
                    .put("unitName", unitIn.text.toString().trim())
                    .put("requester", reqIn.text.toString().trim())
                    .put("studentNo", host.api.session?.username ?: "")
                    .put("purpose", purposeIn.text.toString().trim())
                host.api.runAsync {
                    val r = host.api.post("/rooms", body)
                    host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) load() }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}

class DevicesScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(box)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/devices")
            host.api.onUi {
                swipe.isRefreshing = false
                box.removeAllViews()
                box.addView(UiKit.titleText(ctx, "Quản lý thiết bị", 16.5f))
                box.addView(UiKit.spacer(ctx, 10))
                if (!res.ok) {
                    box.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                if (arr.length() == 0) {
                    box.addView(UiKit.mutedText(ctx, "Chưa có thiết bị nào được ghép nối."))
                    return@onUi
                }
                for (i in 0 until arr.length()) {
                    val d = arr.getJSONObject(i)
                    val c = UiKit.card(ctx, 12)
                    val top = UiKit.hRow(ctx)
                    top.addView(UiKit.titleText(ctx, d.optString("deviceName"), 14f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    val active = d.optBoolean("isActive", true)
                    top.addView(UiKit.badge(ctx, if (active) "Hoạt động" else "Tạm khóa", if (active) UiKit.EMERALD_BG else UiKit.SLATE_100, if (active) UiKit.EMERALD else UiKit.SLATE_500))
                    c.addView(top)
                    c.addView(UiKit.mutedText(ctx, "Loại: ${d.optString("deviceType")} • Lần cuối: ${UiKit.formatDateTimeVN(d.optString("lastSeen"))}"))
                    c.addView(UiKit.spacer(ctx, 6))
                    c.addView(UiKit.dangerBtn(ctx, "Xóa thiết bị") {
                        UiKit.confirm(ctx, "Xóa thiết bị", "Xóa thiết bị \"${d.optString("deviceName")}\"?") {
                            host.api.runAsync {
                                val r = host.api.delete("/devices/${d.optString("id")}")
                                host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) load() }
                            }
                        }
                    })
                    box.addView(c)
                }
            }
        }
    }
}

class AuditLogsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(box)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/audit-logs?limit=100")
            host.api.onUi {
                swipe.isRefreshing = false
                box.removeAllViews()
                box.addView(UiKit.titleText(ctx, "Nhật ký hệ thống", 16.5f))
                box.addView(UiKit.spacer(ctx, 10))
                if (!res.ok) {
                    box.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val l = arr.getJSONObject(i)
                    val adm = l.optJSONObject("admin")
                    val c = UiKit.card(ctx, 11)
                    val top = UiKit.hRow(ctx)
                    top.addView(UiKit.badge(ctx, l.optString("action"), UiKit.SKY_BG, UiKit.NAVY))
                    top.addView(UiKit.mutedText(ctx, "  ${UiKit.formatDateTimeVN(l.optString("createdAt"))}"))
                    c.addView(top)
                    c.addView(UiKit.spacer(ctx, 4))
                    c.addView(UiKit.bodyText(ctx, "Người thực hiện: ${adm?.optString("fullName") ?: adm?.optString("username") ?: "Hệ thống"} • Đối tượng: ${l.optString("targetType")}", 12.5f))
                    box.addView(c)
                }
            }
        }
    }
}

class AccountsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout
    private var tab = "ADMINS" // ADMINS | STUDENTS

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(box)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = if (tab == "ADMINS") host.api.get("/auth/admins") else host.api.get("/auth/student-accounts?limit=50")
            host.api.onUi {
                swipe.isRefreshing = false
                box.removeAllViews()
                val tabRow = UiKit.hRow(ctx)
                val b1 = if (tab == "ADMINS") UiKit.primaryBtn(ctx, "Quản trị viên") { tab = "ADMINS"; load() }
                else UiKit.outlineBtn(ctx, "Quản trị viên") { tab = "ADMINS"; load() }
                val b2 = if (tab == "STUDENTS") UiKit.primaryBtn(ctx, "Sinh viên phân quyền") { tab = "STUDENTS"; load() }
                else UiKit.outlineBtn(ctx, "Sinh viên phân quyền") { tab = "STUDENTS"; load() }
                b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
                b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                tabRow.addView(b1); tabRow.addView(b2)
                box.addView(tabRow)
                box.addView(UiKit.spacer(ctx, 10))

                if (!res.ok) {
                    box.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val u = arr.getJSONObject(i)
                    val c = UiKit.card(ctx, 12)
                    c.addView(UiKit.titleText(ctx, u.optString("fullName").ifBlank { u.optString("username") }, 14f))
                    c.addView(UiKit.mutedText(ctx, "${u.optString("username").ifBlank { u.optString("studentNo") }} • ${u.optString("role", "SINH_VIEN")}"))
                    if (tab == "STUDENTS") {
                        c.addView(UiKit.spacer(ctx, 6))
                        val row = UiKit.hRow(ctx)
                        row.addView(UiKit.outlineBtn(ctx, "Phân quyền") { showPermissionsDialog(u) }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
                        })
                        row.addView(UiKit.outlineBtn(ctx, "Đặt lại MK") {
                            UiKit.confirm(ctx, "Đặt lại mật khẩu", "Đặt lại mật khẩu về MSSV cho ${u.optString("fullName")}?") {
                                host.api.runAsync {
                                    val r = host.api.post("/auth/student-accounts/${u.optString("id")}/reset-password")
                                    host.api.onUi { UiKit.toast(ctx, r.message) }
                                }
                            }
                        })
                        c.addView(row)
                    }
                    box.addView(c)
                }
            }
        }
    }

    private fun showPermissionsDialog(u: JSONObject) {
        val perms = u.optJSONObject("permissions") ?: JSONObject()
        val cbAtt = CheckBox(ctx).apply { text = "Quản lý điểm danh"; isChecked = perms.optBoolean("canManageAttendance") }
        val cbVol = CheckBox(ctx).apply { text = "Quản lý tình nguyện"; isChecked = perms.optBoolean("canManageVolunteer") }
        val cbCreate = CheckBox(ctx).apply { text = "Tạo hoạt động mới"; isChecked = perms.optBoolean("canCreateActivity") }
        val cbRooms = CheckBox(ctx).apply { text = "Quản lý mượn phòng"; isChecked = perms.optBoolean("canManageRooms") }
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 18)
            setPadding(p, UiKit.dp(ctx, 10), p, 0)
            addView(cbAtt); addView(cbVol); addView(cbCreate); addView(cbRooms)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Phân quyền: ${u.optString("fullName")}")
            .setView(form)
            .setPositiveButton("Lưu quyền") { _, _ ->
                val pObj = JSONObject()
                    .put("canManageAttendance", cbAtt.isChecked)
                    .put("canManageVolunteer", cbVol.isChecked)
                    .put("canCreateActivity", cbCreate.isChecked)
                    .put("canManageRooms", cbRooms.isChecked)
                host.api.runAsync {
                    val r = host.api.patch("/auth/student-accounts/${u.optString("id")}/permissions", JSONObject().put("permissions", pObj))
                    host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) load() }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}

class SettingsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity

    override fun buildView(): View {
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }

        // Account info card
        val sess = host.api.session
        val accCard = UiKit.card(ctx)
        accCard.addView(UiKit.titleText(ctx, "Tài khoản đang đăng nhập", 15f))
        accCard.addView(UiKit.spacer(ctx, 6))
        accCard.addView(UiKit.bodyText(ctx, "Họ tên: ${sess?.fullName ?: "—"}"))
        accCard.addView(UiKit.mutedText(ctx, "Tài khoản: ${sess?.username ?: "—"} • Vai trò: ${sess?.role ?: "—"}"))
        accCard.addView(UiKit.mutedText(ctx, "Máy chủ: ${host.api.serverUrl} • Phiên bản: v${ApiClient.APP_VERSION}"))
        accCard.addView(UiKit.spacer(ctx, 10))
        accCard.addView(UiKit.dangerBtn(ctx, "Đăng xuất") {
            host.api.runAsync {
                host.api.logout()
                host.api.onUi { host.onLoggedOut() }
            }
        })
        box.addView(accCard)

        // Change password card
        val pwCard = UiKit.card(ctx)
        pwCard.addView(UiKit.titleText(ctx, "Đổi mật khẩu", 15f))
        pwCard.addView(UiKit.spacer(ctx, 8))
        val curIn = UiKit.input(ctx, "Mật khẩu hiện tại", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val newIn = UiKit.input(ctx, "Mật khẩu mới (tối thiểu 6 ký tự)", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        pwCard.addView(curIn); pwCard.addView(newIn)
        pwCard.addView(UiKit.primaryBtn(ctx, "Cập nhật mật khẩu") {
            val path = if (sess?.isStudent == true && !sess.isDelegatedStudent) "/auth/student/change-password" else "/auth/change-password"
            val body = JSONObject()
                .put("currentPassword", curIn.text.toString())
                .put("newPassword", newIn.text.toString())
            host.api.runAsync {
                val r = host.api.post(path, body)
                host.api.onUi {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) { curIn.setText(""); newIn.setText("") }
                }
            }
        })
        box.addView(pwCard)

        // System settings (Super Admin only)
        if (sess?.isSuperAdmin == true) {
            val sysCard = UiKit.card(ctx)
            sysCard.addView(UiKit.titleText(ctx, "Cài đặt hệ thống", 15f))
            sysCard.addView(UiKit.spacer(ctx, 8))
            val cbLookup = CheckBox(ctx).apply {
                text = "Cho phép sinh viên tra cứu ngày tình nguyện"
                isChecked = host.api.volunteerLookupEnabled
            }
            sysCard.addView(cbLookup)
            sysCard.addView(UiKit.spacer(ctx, 8))
            sysCard.addView(UiKit.primaryBtn(ctx, "Lưu cài đặt") {
                host.api.runAsync {
                    val r = host.api.put(
                        "/settings",
                        JSONObject().put("VOLUNTEER_LOOKUP_ENABLED", if (cbLookup.isChecked) "true" else "false")
                    )
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) host.api.volunteerLookupEnabled = cbLookup.isChecked
                    }
                }
            })
            box.addView(sysCard)
        }

        scroll.addView(box)
        return scroll
    }
}
