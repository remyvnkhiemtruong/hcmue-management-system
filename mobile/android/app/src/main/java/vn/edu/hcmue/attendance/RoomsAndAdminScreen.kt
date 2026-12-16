package vn.edu.hcmue.attendance

import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

class RoomsScreen(private val host: AppHost) : FeatureScreen {
    companion object {
        private val TIME_SLOTS = listOf(
            "06g30 - 09g00",
            "09g00 - 11g30",
            "06g30 - 11g00",
            "12g30 - 15g00",
            "15g00 - 17g00",
            "12g30 - 17g00",
            "17g40 - 21g00",
            "06g30 - 17g00",
        )
    }

    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout

    private var activeTab = "BOOKINGS" // BOOKINGS | MANAGE
    private var catalog = listOf<JSONObject>()
    private var bookings = listOf<JSONObject>()
    private var bookingsError: String? = null

    private var filterFromDate = ""
    private var filterToDate = ""
    private var filterCampus = ""
    private var filterUnit = ""
    private var filterStudentNo = ""

    private val canManageRooms: Boolean
        get() = host.api.session?.canManageRooms == true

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
        val qs = buildString {
            val parts = mutableListOf<String>()
            if (filterFromDate.isNotBlank()) parts.add("fromDate=${URLEncoder.encode(filterFromDate, "UTF-8")}")
            if (filterToDate.isNotBlank()) parts.add("toDate=${URLEncoder.encode(filterToDate, "UTF-8")}")
            if (filterCampus.isNotBlank()) parts.add("campus=${URLEncoder.encode(filterCampus, "UTF-8")}")
            if (filterUnit.isNotBlank()) parts.add("unitName=${URLEncoder.encode(filterUnit, "UTF-8")}")
            if (filterStudentNo.isNotBlank()) parts.add("studentNo=${URLEncoder.encode(filterStudentNo, "UTF-8")}")
            if (parts.isNotEmpty()) append("?").append(parts.joinToString("&"))
        }
        host.api.runAsync {
            val rCat = host.api.get("/rooms/catalog")
            val rList = host.api.get("/rooms$qs")
            host.runOnUiAlive {
                swipe.isRefreshing = false
                if (rCat.ok) {
                    val catArr = rCat.json.optJSONArray("data") ?: JSONArray()
                    catalog = (0 until catArr.length()).map { catArr.getJSONObject(it) }
                }
                if (rList.ok) {
                    bookingsError = null
                    val arr = rList.json.optJSONArray("data") ?: JSONArray()
                    bookings = (0 until arr.length()).map { arr.getJSONObject(it) }
                } else {
                    bookingsError = rList.message
                    bookings = emptyList()
                }
                render()
            }
        }
    }

    private fun render() {
        box.removeAllViews()
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, if (canManageRooms) "Đăng ký & Quản lý phòng" else "Đăng ký mượn phòng", 15.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        top.addView(UiKit.primaryBtn(ctx, "+ Mượn phòng") { showBookDialog() })
        box.addView(top)
        box.addView(UiKit.spacer(ctx, 8))

        if (canManageRooms) {
            val tabRow = UiKit.hRow(ctx)
            val b1 = if (activeTab == "BOOKINGS") UiKit.primaryBtn(ctx, "Lịch mượn (${bookings.size})") { activeTab = "BOOKINGS"; render() }
            else UiKit.outlineBtn(ctx, "Lịch mượn (${bookings.size})") { activeTab = "BOOKINGS"; render() }
            val b2 = if (activeTab == "MANAGE") UiKit.primaryBtn(ctx, "Cơ sở & Phòng (${catalog.size})") { activeTab = "MANAGE"; render() }
            else UiKit.outlineBtn(ctx, "Cơ sở & Phòng (${catalog.size})") { activeTab = "MANAGE"; render() }
            b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
            b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            tabRow.addView(b1); tabRow.addView(b2)
            box.addView(tabRow)
            box.addView(UiKit.spacer(ctx, 10))
        }

        if (activeTab == "MANAGE" && canManageRooms) {
            renderManageCatalogTab()
        } else {
            renderBookingsTab()
        }
    }

    private fun renderBookingsTab() {
        // Filters Card
        val fCard = UiKit.card(ctx, 12)
        fCard.addView(UiKit.titleText(ctx, "Bộ lọc lịch mượn phòng", 13.5f))
        fCard.addView(UiKit.spacer(ctx, 6))
        fCard.addView(UiKit.datePickerField(ctx, "Từ ngày", filterFromDate, allowClear = true) { filterFromDate = it })
        fCard.addView(UiKit.datePickerField(ctx, "Đến ngày", filterToDate, allowClear = true) { filterToDate = it })

        val campusBtn = UiKit.outlineBtn(ctx, "Cơ sở: ${filterCampus.ifBlank { "Tất cả" }}") {
            val opts = (listOf("Tất cả cơ sở") + catalog.map { it.optStr("name") }).toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Lọc theo cơ sở")
                .setItems(opts) { _, idx ->
                    filterCampus = if (idx == 0) "" else catalog[idx - 1].optStr("name")
                    load()
                }
                .show()
        }
        campusBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = UiKit.dp(ctx, 8)
        }
        fCard.addView(campusBtn)

        val unitIn = UiKit.input(ctx, "Lọc theo đơn vị...", filterUnit)
        fCard.addView(unitIn)
        val mssvIn = if (host.api.session?.isRealAdmin == true) {
            UiKit.input(ctx, "Lọc theo MSSV / Mã CB...", filterStudentNo).also { fCard.addView(it) }
        } else null

        val fBtnRow = UiKit.hRow(ctx)
        fBtnRow.addView(UiKit.primaryBtn(ctx, "Áp dụng lọc") {
            filterUnit = unitIn.text.toString().trim()
            filterStudentNo = mssvIn?.text?.toString()?.trim().orEmpty()
            load()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        })
        fBtnRow.addView(UiKit.outlineBtn(ctx, "Xóa lọc") {
            filterFromDate = ""
            filterToDate = ""
            filterCampus = ""
            filterUnit = ""
            filterStudentNo = ""
            load()
        })
        fCard.addView(fBtnRow)
        box.addView(fCard)

        val err = bookingsError
        if (err != null) {
            val errCard = UiKit.card(ctx)
            errCard.addView(UiKit.bodyText(ctx, err, color = UiKit.ROSE))
            box.addView(errCard)
            return
        }

        if (bookings.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Chưa có phiếu đăng ký mượn phòng nào phù hợp."))
            box.addView(empty)
            return
        }

        val isManager = canManageRooms
        for (b in bookings) {
            val c = UiKit.card(ctx, 12)
            val st = b.optStr("status")
            val (bg, fg) = when (st) {
                "APPROVED" -> UiKit.EMERALD_BG to UiKit.EMERALD
                "REJECTED" -> UiKit.ROSE_BG to UiKit.ROSE
                else -> UiKit.AMBER_BG to UiKit.AMBER
            }
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, "${b.optStr("roomName")} — ${b.optStr("campus")}", 13.5f, UiKit.ACCENT_TEXT).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            row.addView(UiKit.badge(ctx, UiKit.vnStatus(st), bg, fg))
            c.addView(row)
            c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(b.optStr("bookingDate"))} • ${b.optStr("startTime")} – ${b.optStr("endTime")}"))
            c.addView(UiKit.bodyText(ctx, "Mục đích: ${b.optStr("purpose")}", 12.5f))
            val unitOrMssv = listOf(b.optStr("unitName"), b.optStr("studentNo")).filter { it.isNotBlank() }.joinToString(" • ")
            c.addView(UiKit.mutedText(ctx, "Người đăng ký: ${b.optStr("requester")}${if (unitOrMssv.isNotBlank()) " ($unitOrMssv)" else ""}"))

            if (isManager) {
                c.addView(UiKit.spacer(ctx, 6))
                val actRow = UiKit.hRow(ctx)
                if (st != "APPROVED") {
                    actRow.addView(UiKit.outlineBtn(ctx, "Duyệt", UiKit.EMERALD, UiKit.EMERALD) {
                        updateStatus(b.optStr("id"), "APPROVED")
                    }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) } })
                }
                if (st != "REJECTED") {
                    actRow.addView(UiKit.outlineBtn(ctx, "Từ chối", UiKit.AMBER, UiKit.AMBER) {
                        updateStatus(b.optStr("id"), "REJECTED")
                    }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) } })
                }
                actRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    UiKit.confirm(ctx, "Xóa phiếu mượn phòng", "Xác nhận xóa phiếu này?") {
                        host.api.runAsync {
                            val r = host.api.delete("/rooms/${b.optStr("id")}")
                            host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                        }
                    }
                })
                c.addView(actRow)
            }
            box.addView(c)
        }
    }

    private fun renderManageCatalogTab() {
        val addCard = UiKit.card(ctx, 12)
        addCard.addView(UiKit.titleText(ctx, "Quản lý Cơ sở & Phòng", 14.5f))
        addCard.addView(UiKit.spacer(ctx, 8))
        val btnRow = UiKit.hRow(ctx)
        btnRow.addView(UiKit.primaryBtn(ctx, "+ Thêm cơ sở") { showAddCampusDialog() }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        })
        btnRow.addView(UiKit.outlineBtn(ctx, "+ Thêm phòng", UiKit.EMERALD, UiKit.EMERALD) {
            if (catalog.isEmpty()) UiKit.toast(ctx, "Vui lòng tạo ít nhất 1 cơ sở trước")
            else showAddRoomDialog()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        addCard.addView(btnRow)
        box.addView(addCard)

        for (cp in catalog) {
            val cpId = cp.optStr("id")
            val cpName = cp.optStr("name")
            val cpAddr = cp.optStr("address")
            val rooms = cp.optJSONArray("rooms") ?: JSONArray()

            val c = UiKit.card(ctx, 12)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "$cpName (${rooms.length()} phòng)", 13.5f, UiKit.ACCENT_TEXT).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.dangerBtn(ctx, "Xóa") {
                UiKit.confirm(ctx, "Xóa cơ sở", "Xóa \"$cpName\" và toàn bộ phòng trực thuộc?") {
                    host.api.runAsync {
                        val r = host.api.delete("/rooms/campuses/$cpId")
                        host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                    }
                }
            })
            c.addView(top)
            if (cpAddr.isNotBlank()) c.addView(UiKit.mutedText(ctx, cpAddr, 11.5f))
            if (rooms.length() > 0) {
                c.addView(UiKit.divider(ctx))
                for (i in 0 until rooms.length()) {
                    val rm = rooms.getJSONObject(i)
                    val rmRow = UiKit.hRow(ctx)
                    rmRow.setPadding(0, UiKit.dp(ctx, 3), 0, UiKit.dp(ctx, 3))
                    rmRow.addView(UiKit.bodyText(ctx, "${rm.optStr("name")} • Sức chứa ${rm.optInt("capacity", 50)} người", 12.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    rmRow.addView(UiKit.dangerBtn(ctx, "×") {
                        UiKit.confirm(ctx, "Xóa phòng", "Xóa phòng \"${rm.optStr("name")}\"?") {
                            host.api.runAsync {
                                val r = host.api.delete("/rooms/catalog/${rm.optStr("id")}")
                                host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                            }
                        }
                    })
                    c.addView(rmRow)
                }
            }
            box.addView(c)
        }
    }

    private fun showAddCampusDialog() {
        val nameIn = UiKit.input(ctx, "Tên cơ sở / phân hiệu *")
        val addrIn = UiKit.input(ctx, "Địa chỉ (tùy chọn)")
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn); addView(addrIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Thêm cơ sở / phân hiệu")
            .setView(form)
            .setPositiveButton("Thêm") { _, _ ->
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) { UiKit.toast(ctx, "Vui lòng nhập tên cơ sở"); return@setPositiveButton }
                host.api.runAsync {
                    val r = host.api.post(
                        "/rooms/campuses",
                        JSONObject().put("name", nm).put("address", addrIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    )
                    host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showAddRoomDialog() {
        var pickedCampusIdx = 0
        lateinit var cpBtn: Button
        cpBtn = UiKit.outlineBtn(ctx, "Cơ sở: ${catalog[0].optStr("name")}") {
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn cơ sở")
                .setItems(catalog.map { it.optStr("name") }.toTypedArray()) { _, idx ->
                    pickedCampusIdx = idx
                    cpBtn.text = "Cơ sở: ${catalog[idx].optStr("name")}"
                }
                .show()
        }
        cpBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }
        val nameIn = UiKit.input(ctx, "Tên phòng * (VD: Hội trường B)")
        val capIn = UiKit.input(ctx, "Sức chứa (số người)", "50", InputType.TYPE_CLASS_NUMBER)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(cpBtn); addView(nameIn); addView(capIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Thêm phòng vào cơ sở")
            .setView(form)
            .setPositiveButton("Thêm phòng") { _, _ ->
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) { UiKit.toast(ctx, "Vui lòng nhập tên phòng"); return@setPositiveButton }
                val body = JSONObject()
                    .put("campusId", catalog[pickedCampusIdx].optStr("id"))
                    .put("name", nm)
                    .put("capacity", capIn.text.toString().toIntOrNull() ?: 50)
                host.api.runAsync {
                    val r = host.api.post("/rooms/catalog", body)
                    host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun updateStatus(id: String, status: String) {
        host.api.runAsync {
            val r = host.api.patch("/rooms/$id/status", JSONObject().put("status", status))
            host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
        }
    }

    private fun showBookDialog() {
        var pickedDate = UiKit.todayIsoVN()
        var pickedSlot = TIME_SLOTS[0]
        var pickedCampusIdx = 0
        val attendeeIn = UiKit.input(ctx, "Số lượng người tham dự", "30", InputType.TYPE_CLASS_NUMBER)
        val roomIn = UiKit.input(ctx, "Tên phòng *")
        val unitIn = UiKit.input(ctx, "Đơn vị / Khoa", host.api.session?.department ?: "")
        val reqIn = UiKit.input(ctx, "Người phụ trách *", host.api.session?.fullName ?: "")
        val phoneIn = UiKit.input(ctx, "Số điện thoại", host.api.session?.phone ?: "", InputType.TYPE_CLASS_PHONE)
        val mssvIn = UiKit.input(ctx, "MSSV / Mã cán bộ", host.api.session?.username ?: "")
        val purposeIn = UiKit.input(ctx, "Mục đích sử dụng *")

        fun eligibleRoomsForCurrent(): List<JSONObject> {
            val cp = catalog.getOrNull(pickedCampusIdx) ?: return emptyList()
            val arr = cp.optJSONArray("rooms") ?: return emptyList()
            val need = attendeeIn.text.toString().trim().toIntOrNull() ?: 0
            return (0 until arr.length()).map { arr.getJSONObject(it) }
                .filter { need <= 0 || it.optInt("capacity", 0) >= need }
        }

        lateinit var campusBtn: Button
        lateinit var roomPickBtn: Button

        fun syncRoomSelection() {
            val elig = eligibleRoomsForCurrent()
            if (elig.isNotEmpty()) {
                val curRoom = roomIn.text.toString().trim()
                if (elig.none { it.optStr("name") == curRoom }) {
                    roomIn.setText(elig[0].optStr("name"))
                }
                roomPickBtn.text = "Chọn phòng phù hợp (${elig.size} phòng)"
            } else {
                roomPickBtn.text = "Chọn phòng (chưa có phòng đủ sức chứa)"
            }
        }

        val initialCampusName = catalog.firstOrNull()?.optStr("name") ?: "Cơ sở An Dương Vương"
        campusBtn = UiKit.outlineBtn(ctx, "Cơ sở: $initialCampusName") {
            if (catalog.isEmpty()) return@outlineBtn
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn cơ sở / phân hiệu")
                .setItems(catalog.map { it.optStr("name") }.toTypedArray()) { _, idx ->
                    pickedCampusIdx = idx
                    campusBtn.text = "Cơ sở: ${catalog[idx].optStr("name")}"
                    syncRoomSelection()
                }
                .show()
        }
        campusBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }

        roomPickBtn = UiKit.outlineBtn(ctx, "Chọn phòng phù hợp") {
            val elig = eligibleRoomsForCurrent()
            if (elig.isEmpty()) {
                UiKit.toast(ctx, "Không có phòng nào đủ sức chứa tại cơ sở này — bạn có thể nhập tay tên phòng")
                return@outlineBtn
            }
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn phòng (lọc theo sức chứa)")
                .setItems(elig.map { "${it.optStr("name")} — Sức chứa ${it.optInt("capacity")} người" }.toTypedArray()) { _, idx ->
                    roomIn.setText(elig[idx].optStr("name"))
                }
                .show()
        }
        roomPickBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }

        attendeeIn.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) { syncRoomSelection() }
        })

        lateinit var slotBtn: Button
        slotBtn = UiKit.outlineBtn(ctx, "Khung giờ: $pickedSlot") {
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn khung giờ")
                .setItems(TIME_SLOTS.toTypedArray()) { _, idx ->
                    pickedSlot = TIME_SLOTS[idx]
                    slotBtn.text = "Khung giờ: $pickedSlot"
                }
                .show()
        }
        slotBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }

        syncRoomSelection()

        val scroll = ScrollView(ctx)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 18)
            setPadding(p, UiKit.dp(ctx, 10), p, 0)
            addView(UiKit.datePickerField(ctx, "Ngày sử dụng", pickedDate) { pickedDate = it })
            addView(slotBtn)
            addView(campusBtn)
            addView(attendeeIn)
            addView(roomPickBtn)
            addView(roomIn)
            addView(unitIn)
            addView(reqIn)
            addView(phoneIn)
            addView(mssvIn)
            addView(purposeIn)
        }
        scroll.addView(form)

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Phiếu đăng ký mượn phòng")
            .setView(scroll)
            .setPositiveButton("Gửi đăng ký", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()

        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val campusName = catalog.getOrNull(pickedCampusIdx)?.optStr("name") ?: initialCampusName
            val rmName = roomIn.text.toString().trim()
            val reqName = reqIn.text.toString().trim()
            val purp = purposeIn.text.toString().trim()
            if (pickedDate.isBlank() || rmName.isEmpty() || reqName.isEmpty() || purp.isEmpty()) {
                UiKit.toast(ctx, "Vui lòng nhập đầy đủ Ngày, Phòng, Người phụ trách và Mục đích")
                return@setOnClickListener
            }
            val slotParts = pickedSlot.split(" - ")
            val startTime = slotParts.getOrNull(0)?.trim().orEmpty().ifBlank { pickedSlot }
            val endTime = slotParts.getOrNull(1)?.trim().orEmpty().ifBlank { pickedSlot }
            val phoneVal = phoneIn.text.toString().trim()
            val attCnt = attendeeIn.text.toString().trim()

            val body = JSONObject()
                .put("campus", campusName)
                .put("roomName", rmName)
                .put("bookingDate", pickedDate)
                .put("startTime", startTime)
                .put("endTime", endTime)
                .put("unitName", unitIn.text.toString().trim())
                .put("requester", if (phoneVal.isNotBlank()) "$reqName ($phoneVal)" else reqName)
                .put("studentNo", mssvIn.text.toString().trim())
                .put("purpose", if (attCnt.isNotBlank()) "[$attCnt người] $purp" else purp)

            host.api.runAsync {
                val r = host.api.post("/rooms", body)
                host.runOnUiAlive {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) {
                        dlg.dismiss()
                        load()
                    }
                }
            }
        }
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
            host.runOnUiAlive {
                swipe.isRefreshing = false
                box.removeAllViews()

                val header = UiKit.card(ctx, 12)
                header.addView(UiKit.titleText(ctx, "Quản lý thiết bị quét", 16f))
                header.addView(UiKit.spacer(ctx, 8))
                val actRow = UiKit.hRow(ctx)
                actRow.addView(UiKit.primaryBtn(ctx, "+ Tạo mã ghép nối") { showGeneratePairingCodeDialog() }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
                })
                actRow.addView(UiKit.outlineBtn(ctx, "Ghép nối thiết bị") { showPairDeviceDialog() }.apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                header.addView(actRow)
                box.addView(header)

                if (!res.ok) {
                    val err = UiKit.card(ctx)
                    err.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    box.addView(err)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                if (arr.length() == 0) {
                    val empty = UiKit.card(ctx)
                    empty.addView(UiKit.mutedText(ctx, "Chưa có thiết bị nào được ghép nối."))
                    box.addView(empty)
                    return@runOnUiAlive
                }
                for (i in 0 until arr.length()) {
                    val d = arr.getJSONObject(i)
                    val devId = d.optStr("id")
                    val devName = d.optStr("name").ifBlank { d.optStr("deviceName", "Thiết bị quét") }
                    val active = d.optBoolean("isActive", true)
                    val canRfid = d.optBoolean("canUpdateRfid", true)
                    val scanCount = d.optJSONObject("_count")?.optInt("scanLogs", 0) ?: 0
                    val curSessName = d.optJSONObject("currentSession")?.optStr("name").orEmpty()

                    val c = UiKit.card(ctx, 12)
                    val top = UiKit.hRow(ctx)
                    top.addView(UiKit.titleText(ctx, devName, 14f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    top.addView(
                        UiKit.badge(
                            ctx,
                            if (active) "Hoạt động" else "Tạm khóa",
                            if (active) UiKit.EMERALD_BG else UiKit.SLATE_100,
                            if (active) UiKit.EMERALD else UiKit.SLATE_500
                        )
                    )
                    c.addView(top)
                    c.addView(
                        UiKit.mutedText(
                            ctx,
                            "${UiKit.vnStatus(d.optStr("deviceType"))} • ${UiKit.vnStatus(d.optStr("platform"))} • $scanCount lượt quét"
                        )
                    )
                    c.addView(UiKit.mutedText(ctx, "Hoạt động gần nhất: ${UiKit.formatDateTimeVN(d.optStr("lastSeen"))}"))
                    if (curSessName.isNotBlank()) {
                        c.addView(UiKit.mutedText(ctx, "Buổi đang gắn: $curSessName", 11.5f))
                    }
                    c.addView(UiKit.spacer(ctx, 6))
                    val btnRow = UiKit.hRow(ctx)
                    btnRow.addView(
                        UiKit.outlineBtn(
                            ctx,
                            if (active) "Khóa" else "Mở khóa",
                            if (active) UiKit.AMBER else UiKit.EMERALD,
                            if (active) UiKit.AMBER else UiKit.EMERALD
                        ) {
                            patchDevice(devId, JSONObject().put("isActive", !active))
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
                        }
                    )
                    btnRow.addView(
                        UiKit.outlineBtn(
                            ctx,
                            if (canRfid) "RFID: Bật" else "RFID: Tắt",
                            if (canRfid) UiKit.EMERALD else UiKit.SLATE_500,
                            if (canRfid) UiKit.EMERALD else UiKit.SLATE_200
                        ) {
                            patchDevice(devId, JSONObject().put("canUpdateRfid", !canRfid))
                        }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
                        }
                    )
                    btnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                        UiKit.confirm(ctx, "Xóa thiết bị", "Thu hồi và xóa thiết bị \"$devName\"?") {
                            host.api.runAsync {
                                val r = host.api.delete("/devices/$devId")
                                host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                            }
                        }
                    })
                    c.addView(btnRow)
                    box.addView(c)
                }
            }
        }
    }

    private fun patchDevice(devId: String, body: JSONObject) {
        host.api.runAsync {
            val r = host.api.patch("/devices/$devId", body)
            host.runOnUiAlive {
                UiKit.toast(ctx, if (r.ok) "Đã cập nhật thiết bị" else r.message)
                if (r.ok) load()
            }
        }
    }

    private fun showGeneratePairingCodeDialog() {
        val nameIn = UiKit.input(ctx, "Tên thiết bị dự kiến (tùy chọn)")
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Tạo mã ghép nối thiết bị")
            .setView(form)
            .setPositiveButton("Tạo mã") { _, _ ->
                val body = JSONObject().put("deviceName", nameIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                host.api.runAsync {
                    val r = host.api.post("/devices/pairing-code", body)
                    host.runOnUiAlive {
                        if (!r.ok) {
                            UiKit.toast(ctx, r.message)
                            return@runOnUiAlive
                        }
                        val code = r.json.optStr("code")
                        val exp = UiKit.formatDateTimeVN(r.json.optStr("expiresAt"))
                        UiKit.dialogBuilder(ctx)
                            .setTitle("Mã ghép nối: $code")
                            .setMessage("Hiệu lực đến: $exp\nNhập mã 6 ký tự này trên thiết bị cần ghép nối.")
                            .setPositiveButton("Sao chép mã") { _, _ -> UiKit.copyToClipboard(ctx, "Mã ghép nối", code) }
                            .setNegativeButton("Đóng", null)
                            .show()
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }

    private fun showPairDeviceDialog() {
        val codeIn = UiKit.input(ctx, "Mã ghép nối 6 ký tự *")
        val nameIn = UiKit.input(ctx, "Tên thiết bị", android.os.Build.MODEL ?: "Android HCMUE")
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(codeIn); addView(nameIn)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Ghép nối thiết bị này")
            .setView(form)
            .setPositiveButton("Ghép nối") { _, _ ->
                val code = codeIn.text.toString().trim().uppercase()
                if (code.length < 4) { UiKit.toast(ctx, "Vui lòng nhập mã ghép nối hợp lệ"); return@setPositiveButton }
                val body = JSONObject()
                    .put("code", code)
                    .put("name", nameIn.text.toString().trim().ifEmpty { "Android HCMUE" })
                    .put("deviceType", "MOBILE_HANDHELD")
                    .put("platform", "ANDROID")
                host.api.runAsync {
                    val r = host.api.post("/devices/pair", body)
                    host.runOnUiAlive {
                        if (r.ok) {
                            val tok = r.json.optStr("token")
                            if (tok.isNotBlank()) host.api.deviceToken = tok
                            UiKit.toast(ctx, "Ghép nối thành công: ${r.json.optStr("name")}")
                            load()
                        } else {
                            UiKit.toast(ctx, r.message)
                        }
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}

class AuditLogsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout
    private var tab = "SCAN" // SCAN | ADMIN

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

    private fun summarizeJson(obj: JSONObject?): String {
        if (obj == null) return ""
        val parts = mutableListOf<String>()
        val keys = obj.keys()
        while (keys.hasNext() && parts.size < 5) {
            val k = keys.next()
            if (obj.isNull(k)) continue
            val v = obj.opt(k)?.toString().orEmpty().trim()
            if (v.isBlank() || v == "null") continue
            parts.add("$k: ${v.take(40)}")
        }
        return parts.joinToString(" • ")
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = if (tab == "SCAN") host.api.get("/scan-logs?limit=100") else host.api.get("/audit-logs?limit=100")
            host.runOnUiAlive {
                swipe.isRefreshing = false
                box.removeAllViews()
                box.addView(UiKit.titleText(ctx, "Nhật ký hệ thống", 16.5f))
                box.addView(UiKit.spacer(ctx, 8))

                val tabRow = UiKit.hRow(ctx)
                val b1 = if (tab == "SCAN") UiKit.primaryBtn(ctx, "Lịch sử quét") { tab = "SCAN"; load() }
                else UiKit.outlineBtn(ctx, "Lịch sử quét") { tab = "SCAN"; load() }
                val b2 = if (tab == "ADMIN") UiKit.primaryBtn(ctx, "Nhật ký quản trị") { tab = "ADMIN"; load() }
                else UiKit.outlineBtn(ctx, "Nhật ký quản trị") { tab = "ADMIN"; load() }
                b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
                b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                tabRow.addView(b1); tabRow.addView(b2)
                box.addView(tabRow)
                box.addView(UiKit.spacer(ctx, 10))

                if (!res.ok) {
                    val err = UiKit.card(ctx)
                    err.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    box.addView(err)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                if (arr.length() == 0) {
                    val empty = UiKit.card(ctx)
                    empty.addView(UiKit.mutedText(ctx, "Chưa có bản ghi nhật ký nào."))
                    box.addView(empty)
                    return@runOnUiAlive
                }

                if (tab == "SCAN") {
                    for (i in 0 until arr.length()) {
                        val l = arr.getJSONObject(i)
                        val stu = l.optJSONObject("student")
                        val dev = l.optJSONObject("device")
                        val stCode = l.optStr("status")
                        val (bg, fg) = when (stCode.uppercase()) {
                            "SUCCESS", "RECORDED", "RFID_REGISTERED", "RFID_REPLACED" -> UiKit.EMERALD_BG to UiKit.EMERALD
                            "DUPLICATE" -> UiKit.AMBER_BG to UiKit.AMBER
                            else -> UiKit.ROSE_BG to UiKit.ROSE
                        }
                        val c = UiKit.card(ctx, 11)
                        val top = UiKit.hRow(ctx)
                        val who = if (stu != null) "${stu.optStr("fullName")} (${stu.optStr("studentNo")})"
                        else l.optStr("maskedIdentifier").ifBlank { "Không xác định" }
                        top.addView(UiKit.titleText(ctx, who, 13f).apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        })
                        top.addView(UiKit.badge(ctx, UiKit.vnStatus(stCode), bg, fg))
                        c.addView(top)
                        val meta = listOf(
                            UiKit.vnStatus(l.optStr("scanType")),
                            UiKit.vnStatus(l.optStr("platform")),
                            dev?.optStr("name").orEmpty(),
                            UiKit.formatDateTimeVN(l.optStr("createdAt"))
                        ).filter { it.isNotBlank() && it != "—" }.joinToString(" • ")
                        c.addView(UiKit.mutedText(ctx, meta, 11.5f))
                        val msg = l.optStr("message")
                        if (msg.isNotBlank()) c.addView(UiKit.bodyText(ctx, msg, 12f))
                        box.addView(c)
                    }
                } else {
                    for (i in 0 until arr.length()) {
                        val l = arr.getJSONObject(i)
                        val adm = l.optJSONObject("admin")
                        val c = UiKit.card(ctx, 11)
                        val top = UiKit.hRow(ctx)
                        top.addView(UiKit.badge(ctx, UiKit.vnStatus(l.optStr("action")), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
                        top.addView(UiKit.mutedText(ctx, "  ${UiKit.formatDateTimeVN(l.optStr("createdAt"))}", 11.5f))
                        c.addView(top)
                        c.addView(UiKit.spacer(ctx, 4))
                        val actor = adm?.optStr("fullName").orEmpty().ifBlank { adm?.optStr("username").orEmpty().ifBlank { "Hệ thống" } }
                        c.addView(UiKit.bodyText(ctx, "Người thực hiện: $actor • Đối tượng: ${UiKit.vnStatus(l.optStr("targetType"))}", 12.5f))
                        val detail = summarizeJson(l.optJSONObject("newValue"))
                        if (detail.isNotBlank()) {
                            c.addView(UiKit.mutedText(ctx, "Chi tiết: $detail", 11.5f))
                        }
                        box.addView(c)
                    }
                }
            }
        }
    }
}

class AccountsScreen(private val host: AppHost) : FeatureScreen {
    companion object {
        private val ADMIN_ROLES = listOf(
            "ADMIN" to "Quản trị viên cao nhất",
            "BAN_GIAM_HIEU" to "Ban Giám hiệu / Hội đồng Trường",
            "DOAN_THE" to "Đảng ủy / Đoàn thể",
            "PHONG_CHUC_NANG" to "Phòng chức năng",
            "KHOA_TO" to "Khoa, Tổ trực thuộc",
            "TRUONG_TRUNG_TAM_VIEN" to "Trường, Trung tâm, Viện",
            "PHAN_HIEU" to "Phân hiệu",
        )
    }

    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout
    private var tab = "ADMINS" // ADMINS | STUDENTS
    private var studentSearch = ""
    private var studentPage = 1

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
        val path = if (tab == "ADMINS") {
            "/auth/admins"
        } else {
            val q = URLEncoder.encode(studentSearch, "UTF-8")
            "/auth/student-accounts?page=$studentPage&limit=25&search=$q"
        }
        host.api.runAsync {
            val res = host.api.get(path)
            host.runOnUiAlive {
                swipe.isRefreshing = false
                box.removeAllViews()

                val tabRow = UiKit.hRow(ctx)
                val b1 = if (tab == "ADMINS") UiKit.primaryBtn(ctx, "Quản trị viên") { tab = "ADMINS"; load() }
                else UiKit.outlineBtn(ctx, "Quản trị viên") { tab = "ADMINS"; load() }
                val b2 = if (tab == "STUDENTS") UiKit.primaryBtn(ctx, "Sinh viên phân quyền") { tab = "STUDENTS"; studentPage = 1; load() }
                else UiKit.outlineBtn(ctx, "Sinh viên phân quyền") { tab = "STUDENTS"; studentPage = 1; load() }
                b1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
                b2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                tabRow.addView(b1); tabRow.addView(b2)
                box.addView(tabRow)
                box.addView(UiKit.spacer(ctx, 10))

                if (tab == "ADMINS") {
                    val addRow = UiKit.hRow(ctx)
                    addRow.addView(UiKit.titleText(ctx, "Tài khoản quản trị & cán bộ", 14.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    addRow.addView(UiKit.primaryBtn(ctx, "+ Tạo quản trị viên") { showCreateAdminDialog() })
                    box.addView(addRow)
                    box.addView(UiKit.spacer(ctx, 8))
                } else {
                    val sCard = UiKit.card(ctx, 12)
                    val sIn = UiKit.input(ctx, "Tìm MSSV, họ tên, đơn vị...", studentSearch)
                    sCard.addView(sIn)
                    val sRow = UiKit.hRow(ctx)
                    sRow.addView(UiKit.primaryBtn(ctx, "Tìm kiếm") {
                        studentSearch = sIn.text.toString().trim()
                        studentPage = 1
                        load()
                    }.apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
                    })
                    if (studentSearch.isNotBlank()) {
                        sRow.addView(UiKit.dangerBtn(ctx, "Xóa lọc") {
                            studentSearch = ""
                            studentPage = 1
                            load()
                        })
                    }
                    sCard.addView(sRow)
                    box.addView(sCard)
                }

                if (!res.ok) {
                    val err = UiKit.card(ctx)
                    err.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    box.addView(err)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val myId = host.api.session?.id

                if (tab == "ADMINS") {
                    for (i in 0 until arr.length()) {
                        val u = arr.getJSONObject(i)
                        val uId = u.optStr("id")
                        val uname = u.optStr("username")
                        val isRootAdmin = uname.equals("admin", ignoreCase = true)
                        val isSelf = uId == myId
                        val active = u.optBoolean("isActive", true)

                        val c = UiKit.card(ctx, 12)
                        val top = UiKit.hRow(ctx)
                        top.addView(UiKit.titleText(ctx, u.optStr("fullName").ifBlank { uname }, 14f).apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        })
                        top.addView(
                            UiKit.badge(
                                ctx,
                                if (active) "Hoạt động" else "Đã khóa",
                                if (active) UiKit.EMERALD_BG else UiKit.ROSE_BG,
                                if (active) UiKit.EMERALD else UiKit.ROSE
                            )
                        )
                        c.addView(top)
                        val dept = u.optStr("department")
                        val pos = u.optStr("position")
                        c.addView(
                            UiKit.mutedText(
                                ctx,
                                "@$uname • ${UiKit.vnStatus(u.optStr("role", "ADMIN"))}${if (dept.isNotBlank()) " • $dept" else ""}${if (pos.isNotBlank()) " ($pos)" else ""}"
                            )
                        )
                        val lastLogin = UiKit.formatDateTimeVN(u.optStr("lastLoginAt"))
                        if (lastLogin != "—") c.addView(UiKit.mutedText(ctx, "Đăng nhập gần nhất: $lastLogin", 11.5f))

                        c.addView(UiKit.spacer(ctx, 6))
                        val actRow = UiKit.hRow(ctx)
                        actRow.addView(UiKit.outlineBtn(ctx, "Đổi MK") { showResetAdminPasswordDialog(uId, uname) }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
                        })
                        if (!isRootAdmin && !isSelf) {
                            actRow.addView(
                                UiKit.outlineBtn(
                                    ctx,
                                    if (active) "Khóa" else "Mở khóa",
                                    if (active) UiKit.AMBER else UiKit.EMERALD,
                                    if (active) UiKit.AMBER else UiKit.EMERALD
                                ) {
                                    host.api.runAsync {
                                        val r = host.api.patch("/auth/admins/$uId", JSONObject().put("isActive", !active))
                                        host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                                    }
                                }.apply {
                                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
                                }
                            )
                            actRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                                UiKit.confirm(ctx, "Xóa quản trị viên", "Xóa vĩnh viễn tài khoản @$uname?") {
                                    host.api.runAsync {
                                        val r = host.api.delete("/auth/admins/$uId")
                                        host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                                    }
                                }
                            })
                        }
                        c.addView(actRow)
                        box.addView(c)
                    }
                } else {
                    val pg = res.json.optJSONObject("pagination")
                    val total = pg?.optInt("total", arr.length()) ?: arr.length()
                    val totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)
                    box.addView(UiKit.mutedText(ctx, "Tổng cộng: %,d sinh viên • Trang $studentPage / $totalPages".format(total)))
                    box.addView(UiKit.spacer(ctx, 8))

                    if (arr.length() == 0) {
                        val empty = UiKit.card(ctx)
                        empty.addView(UiKit.mutedText(ctx, "Không tìm thấy tài khoản sinh viên phù hợp."))
                        box.addView(empty)
                        return@runOnUiAlive
                    }

                    for (i in 0 until arr.length()) {
                        val u = arr.getJSONObject(i)
                        val uId = u.optStr("id")
                        val isActivated = u.optBoolean("isActivated", false)
                        val isLocked = u.optBoolean("isLocked", false)
                        val perms = u.optJSONObject("permissions")

                        val c = UiKit.card(ctx, 12)
                        val top = UiKit.hRow(ctx)
                        top.addView(UiKit.titleText(ctx, u.optStr("fullName").ifBlank { u.optStr("username") }, 14f).apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        })
                        if (isLocked) {
                            top.addView(UiKit.badge(ctx, "Đang khóa", UiKit.ROSE_BG, UiKit.ROSE))
                        } else {
                            top.addView(
                                UiKit.badge(
                                    ctx,
                                    if (isActivated) "Đã kích hoạt" else "Chưa đổi MK",
                                    if (isActivated) UiKit.EMERALD_BG else UiKit.SLATE_100,
                                    if (isActivated) UiKit.EMERALD else UiKit.SLATE_500
                                )
                            )
                        }
                        c.addView(top)
                        val dept = u.optStr("department")
                        val cohort = u.optStr("cohort")
                        c.addView(UiKit.mutedText(ctx, "${u.optStr("username")}${if (dept.isNotBlank()) " • $dept" else ""}${if (cohort.isNotBlank()) " • $cohort" else ""}"))

                        val activePerms = mutableListOf<String>()
                        if (perms?.optBoolean("canManageAttendance") == true) activePerms.add("Điểm danh")
                        if (perms?.optBoolean("canManageVolunteer") == true) activePerms.add("Tình nguyện")
                        if (perms?.optBoolean("canCreateActivity") == true) activePerms.add("Tạo HĐ")
                        if (perms?.optBoolean("canBookRoom") == true) activePerms.add("Mượn phòng")
                        if (activePerms.isNotEmpty()) {
                            c.addView(UiKit.bodyText(ctx, "Quyền: ${activePerms.joinToString(", ")}", 12f, UiKit.ACCENT_TEXT))
                        }

                        c.addView(UiKit.spacer(ctx, 6))
                        val row = UiKit.hRow(ctx)
                        row.addView(UiKit.outlineBtn(ctx, "Phân quyền") { showPermissionsDialog(u) }.apply {
                            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                        })
                        row.addView(
                            UiKit.outlineBtn(
                                ctx,
                                if (isLocked) "Mở khóa" else "Khóa",
                                if (isLocked) UiKit.EMERALD else UiKit.AMBER,
                                if (isLocked) UiKit.EMERALD else UiKit.AMBER
                            ) {
                                UiKit.confirm(ctx, if (isLocked) "Mở khóa tài khoản" else "Khóa tài khoản", "Xác nhận ${if (isLocked) "mở khóa" else "khóa"} tài khoản ${u.optStr("fullName")}?") {
                                    host.api.runAsync {
                                        val r = host.api.patch("/auth/student-accounts/$uId/lock", JSONObject().put("isLocked", !isLocked))
                                        host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                                    }
                                }
                            }.apply {
                                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
                            }
                        )
                        row.addView(UiKit.outlineBtn(ctx, "Đặt lại MK") {
                            UiKit.confirm(ctx, "Đặt lại mật khẩu", "Đặt lại mật khẩu về MSSV cho ${u.optStr("fullName")}?") {
                                host.api.runAsync {
                                    val r = host.api.post("/auth/student-accounts/$uId/reset-password")
                                    host.runOnUiAlive {
                                        UiKit.toast(ctx, r.message)
                                        if (r.ok) load()
                                    }
                                }
                            }
                        })
                        c.addView(row)
                        box.addView(c)
                    }

                    if (totalPages > 1) {
                        val pager = UiKit.hRow(ctx)
                        pager.addView(UiKit.outlineBtn(ctx, "← Trước") {
                            if (studentPage > 1) {
                                studentPage--
                                load()
                            }
                        })
                        pager.addView(UiKit.mutedText(ctx, "$studentPage / $totalPages").apply {
                            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                            textAlignment = View.TEXT_ALIGNMENT_CENTER
                        })
                        pager.addView(UiKit.outlineBtn(ctx, "Sau →") {
                            if (studentPage < totalPages) {
                                studentPage++
                                load()
                            }
                        })
                        box.addView(pager)
                    }
                }
            }
        }
    }

    private fun showCreateAdminDialog() {
        val userIn = UiKit.input(ctx, "Tên đăng nhập * (tối thiểu 3 ký tự)")
        val passIn = UiKit.input(ctx, "Mật khẩu * (tối thiểu 6 ký tự)", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val nameIn = UiKit.input(ctx, "Họ và tên *")
        val deptIn = UiKit.input(ctx, "Đơn vị / Khoa / Phòng")
        val posIn = UiKit.input(ctx, "Chức vụ (tùy chọn)")
        val emailIn = UiKit.input(ctx, "Email (tùy chọn)", "", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)

        var pickedRoleIdx = 3 // PHONG_CHUC_NANG
        lateinit var roleBtn: Button
        roleBtn = UiKit.outlineBtn(ctx, "Vai trò: ${ADMIN_ROLES[pickedRoleIdx].second}") {
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn vai trò quản trị")
                .setItems(ADMIN_ROLES.map { it.second }.toTypedArray()) { _, idx ->
                    pickedRoleIdx = idx
                    roleBtn.text = "Vai trò: ${ADMIN_ROLES[idx].second}"
                }
                .show()
        }
        roleBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }

        val cbAtt = UiKit.checkBox(ctx, "Quản lý điểm danh", true)
        val cbVol = UiKit.checkBox(ctx, "Quản lý tình nguyện", true)
        val cbCreate = UiKit.checkBox(ctx, "Tạo hoạt động mới", true)
        val cbBook = UiKit.checkBox(ctx, "Đăng ký mượn phòng", true)
        val cbRooms = UiKit.checkBox(ctx, "Quản lý duyệt & cơ sở phòng", false)

        val scroll = ScrollView(ctx)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(userIn); addView(passIn); addView(nameIn); addView(roleBtn)
            addView(deptIn); addView(posIn); addView(emailIn)
            addView(UiKit.divider(ctx))
            addView(UiKit.titleText(ctx, "Quyền hạn chi tiết", 13f))
            addView(cbAtt); addView(cbVol); addView(cbCreate); addView(cbBook); addView(cbRooms)
        }
        scroll.addView(form)

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Tạo tài khoản quản trị viên")
            .setView(scroll)
            .setPositiveButton("Tạo tài khoản", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()

        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val u = userIn.text.toString().trim()
            val p = passIn.text.toString()
            val fn = nameIn.text.toString().trim()
            if (u.length < 3 || p.length < 6 || fn.isEmpty()) {
                UiKit.toast(ctx, "Tên đăng nhập ≥3 ký tự, mật khẩu ≥6 ký tự và có họ tên")
                return@setOnClickListener
            }
            val permsObj = JSONObject()
                .put("canManageAttendance", cbAtt.isChecked)
                .put("canManageVolunteer", cbVol.isChecked)
                .put("canCreateActivity", cbCreate.isChecked)
                .put("canBookRoom", cbBook.isChecked)
                .put("canManageRooms", cbRooms.isChecked)
            val body = JSONObject()
                .put("username", u)
                .put("password", p)
                .put("role", ADMIN_ROLES[pickedRoleIdx].first)
                .put("fullName", fn)
                .put("department", deptIn.text.toString().trim())
                .put("position", posIn.text.toString().trim())
                .put("email", emailIn.text.toString().trim())
                .put("permissions", permsObj)
            host.api.runAsync {
                val r = host.api.post("/auth/admins", body)
                host.runOnUiAlive {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) {
                        dlg.dismiss()
                        load()
                    }
                }
            }
        }
    }

    private fun showResetAdminPasswordDialog(adminId: String, username: String) {
        val pwIn = UiKit.input(ctx, "Mật khẩu mới (tối thiểu 8 ký tự)", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(pwIn)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Đặt mật khẩu mới cho @$username")
            .setView(form)
            .setPositiveButton("Cập nhật", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()
        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val pw = pwIn.text.toString()
            if (pw.length < 8) {
                UiKit.toast(ctx, "Mật khẩu mới phải có ít nhất 8 ký tự")
                return@setOnClickListener
            }
            host.api.runAsync {
                val r = host.api.patch("/auth/admins/$adminId", JSONObject().put("newPassword", pw))
                host.runOnUiAlive {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) dlg.dismiss()
                }
            }
        }
    }

    private fun showPermissionsDialog(u: JSONObject) {
        val perms = u.optJSONObject("permissions") ?: JSONObject()
        val cbAtt = UiKit.checkBox(ctx, "Quản lý điểm danh", perms.optBoolean("canManageAttendance"))
        val cbVol = UiKit.checkBox(ctx, "Quản lý tình nguyện", perms.optBoolean("canManageVolunteer"))
        val cbCreate = UiKit.checkBox(ctx, "Tạo hoạt động mới", perms.optBoolean("canCreateActivity"))
        val cbBook = UiKit.checkBox(ctx, "Đăng ký mượn phòng", perms.optBoolean("canBookRoom"))
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 18)
            setPadding(p, UiKit.dp(ctx, 10), p, 0)
            addView(cbAtt); addView(cbVol); addView(cbCreate); addView(cbBook)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Phân quyền: ${u.optStr("fullName")}")
            .setView(form)
            .setPositiveButton("Lưu quyền") { _, _ ->
                val pObj = JSONObject()
                    .put("canManageAttendance", cbAtt.isChecked)
                    .put("canManageVolunteer", cbVol.isChecked)
                    .put("canCreateActivity", cbCreate.isChecked)
                    .put("canBookRoom", cbBook.isChecked)
                host.api.runAsync {
                    val r = host.api.patch("/auth/student-accounts/${u.optStr("id")}/permissions", JSONObject().put("permissions", pObj))
                    host.runOnUiAlive { UiKit.toast(ctx, r.message); if (r.ok) load() }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}

class SettingsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var box: LinearLayout

    private var sysSettings = mutableMapOf<String, String>()
    private var healthJson: JSONObject? = null
    private var healthOk = false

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
        swipe.setOnRefreshListener { loadAll() }
        render()
        loadAll()
        return swipe
    }

    private fun loadAll() {
        swipe.isRefreshing = true
        val isSuper = host.api.session?.isSuperAdmin == true
        host.api.runAsync {
            val hRes = host.api.get("/health")
            val sRes = if (isSuper) host.api.get("/settings") else null
            host.runOnUiAlive {
                swipe.isRefreshing = false
                healthOk = hRes.ok && hRes.json.optStr("status").equals("ok", ignoreCase = true)
                healthJson = if (hRes.ok) hRes.json else null
                if (sRes != null && sRes.ok) {
                    val d = sRes.json.optJSONObject("data")
                    if (d != null) {
                        sysSettings.clear()
                        val keys = d.keys()
                        while (keys.hasNext()) {
                            val k = keys.next()
                            sysSettings[k] = d.optStr(k)
                        }
                    }
                }
                render()
            }
        }
    }

    private fun render() {
        box.removeAllViews()
        val sess = host.api.session

        // Account info card
        val accCard = UiKit.card(ctx)
        accCard.addView(UiKit.titleText(ctx, "Tài khoản đang đăng nhập", 15f))
        accCard.addView(UiKit.spacer(ctx, 6))
        accCard.addView(UiKit.bodyText(ctx, "Họ tên: ${sess?.fullName ?: "—"}"))
        accCard.addView(UiKit.mutedText(ctx, "Tài khoản: @${sess?.username ?: "—"} • Vai trò: ${UiKit.vnStatus(sess?.role)}"))
        if (!sess?.department.isNullOrBlank()) accCard.addView(UiKit.mutedText(ctx, "Đơn vị: ${sess?.department}"))
        if (!sess?.position.isNullOrBlank()) accCard.addView(UiKit.mutedText(ctx, "Chức vụ: ${sess?.position}"))
        if (!sess?.email.isNullOrBlank()) accCard.addView(UiKit.mutedText(ctx, "Email: ${sess?.email}"))
        if (!sess?.phone.isNullOrBlank()) accCard.addView(UiKit.mutedText(ctx, "Điện thoại: ${sess?.phone}"))
        accCard.addView(UiKit.mutedText(ctx, "Máy chủ: ${host.api.serverUrl} • Phiên bản: v${host.api.appVersion}"))
        accCard.addView(UiKit.spacer(ctx, 10))

        val accBtnRow = UiKit.hRow(ctx)
        if (sess != null && (sess.isRealAdmin || sess.isDelegatedStudent)) {
            accBtnRow.addView(UiKit.outlineBtn(ctx, "Chỉnh sửa hồ sơ") { showEditProfileDialog(sess) }.apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
            })
        }
        accBtnRow.addView(UiKit.outlineBtn(ctx, "Kiểm tra cập nhật", UiKit.SKY, UiKit.SKY) {
            AppUpdater(host).checkForUpdate(silent = false)
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        accCard.addView(accBtnRow)
        accCard.addView(UiKit.spacer(ctx, 8))
        accCard.addView(UiKit.dangerBtn(ctx, "Đăng xuất") {
            host.api.runAsync {
                host.api.logout()
                host.runOnUiAlive { host.onLoggedOut() }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        })
        box.addView(accCard)

        // Change password card (8-char admin/delegated, 6-char pure student + confirm field)
        val isPureStudent = sess?.isStudent == true && !sess.isDelegatedStudent
        val minLen = if (isPureStudent) 6 else 8
        val pwCard = UiKit.card(ctx)
        pwCard.addView(UiKit.titleText(ctx, "Đổi mật khẩu", 15f))
        pwCard.addView(UiKit.spacer(ctx, 8))
        val curIn = UiKit.input(ctx, "Mật khẩu hiện tại", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val newIn = UiKit.input(ctx, "Mật khẩu mới (tối thiểu $minLen ký tự)", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val confIn = UiKit.input(ctx, "Xác nhận mật khẩu mới", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        pwCard.addView(curIn); pwCard.addView(newIn); pwCard.addView(confIn)
        pwCard.addView(UiKit.primaryBtn(ctx, "Cập nhật mật khẩu") {
            val cur = curIn.text.toString()
            val nw = newIn.text.toString()
            val cf = confIn.text.toString()
            if (cur.isBlank()) { UiKit.toast(ctx, "Vui lòng nhập mật khẩu hiện tại"); return@primaryBtn }
            if (nw.length < minLen) { UiKit.toast(ctx, "Mật khẩu mới phải có ít nhất $minLen ký tự"); return@primaryBtn }
            if (nw != cf) { UiKit.toast(ctx, "Xác nhận mật khẩu mới không khớp"); return@primaryBtn }
            val path = if (isPureStudent) "/auth/student/change-password" else "/auth/change-password"
            val body = JSONObject().put("currentPassword", cur).put("newPassword", nw)
            host.api.runAsync {
                val r = host.api.post(path, body)
                host.runOnUiAlive {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) {
                        curIn.setText(""); newIn.setText(""); confIn.setText("")
                    }
                }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        })
        box.addView(pwCard)

        // System settings (Super Admin only)
        if (sess?.isSuperAdmin == true) {
            val sysCard = UiKit.card(ctx)
            sysCard.addView(UiKit.titleText(ctx, "Cài đặt hệ thống", 15f))
            sysCard.addView(UiKit.spacer(ctx, 8))

            val lookupEnabled = (sysSettings["VOLUNTEER_LOOKUP_ENABLED"] ?: host.api.volunteerLookupEnabled.toString()).equals("true", ignoreCase = true)
            val soundEnabled = (sysSettings["SCAN_SOUND_ENABLED"] ?: "true").equals("true", ignoreCase = true)
            var defAttMode = sysSettings["DEFAULT_ATTENDANCE_MODE"].orEmpty().ifBlank { "CHECK_IN_OUT" }

            val cbLookup = UiKit.checkBox(ctx, "Cho phép sinh viên tra cứu ngày tình nguyện", lookupEnabled)
            val cbSound = UiKit.checkBox(ctx, "Phát âm thanh phản hồi khi quét NFC / QR", soundEnabled)
            sysCard.addView(cbLookup)
            sysCard.addView(cbSound)
            sysCard.addView(UiKit.spacer(ctx, 6))

            lateinit var modeBtn: Button
            modeBtn = UiKit.outlineBtn(ctx, "Chế độ điểm danh mặc định: ${UiKit.vnStatus(defAttMode)}") {
                val modes = listOf("CHECK_IN_OUT", "SINGLE_ROUND")
                UiKit.dialogBuilder(ctx)
                    .setTitle("Chế độ điểm danh mặc định")
                    .setItems(modes.map { UiKit.vnStatus(it) }.toTypedArray()) { _, idx ->
                        defAttMode = modes[idx]
                        modeBtn.text = "Chế độ điểm danh mặc định: ${UiKit.vnStatus(defAttMode)}"
                    }
                    .show()
            }
            modeBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }
            sysCard.addView(modeBtn)

            val debounceIn = UiKit.input(ctx, "Chống quét trùng (ms)", sysSettings["SCAN_DEBOUNCE_MS"].orEmpty().ifBlank { "3000" }, InputType.TYPE_CLASS_NUMBER)
            val displayMsIn = UiKit.input(ctx, "Thời gian hiển thị kết quả quét (ms)", sysSettings["RESULT_DISPLAY_MS"].orEmpty().ifBlank { "5000" }, InputType.TYPE_CLASS_NUMBER)
            val targetDaysIn = UiKit.input(ctx, "Ngưỡng mục tiêu ngày tình nguyện", sysSettings["VOLUNTEER_TARGET_DAYS"].orEmpty().ifBlank { "0" }, InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
            val retentionIn = UiKit.input(ctx, "Thời gian lưu giữ nhật ký (ngày)", sysSettings["LOG_RETENTION_DAYS"].orEmpty().ifBlank { "90" }, InputType.TYPE_CLASS_NUMBER)

            sysCard.addView(UiKit.mutedText(ctx, "Chống quét trùng (ms)")); sysCard.addView(debounceIn)
            sysCard.addView(UiKit.mutedText(ctx, "Thời gian hiển thị kết quả quét (ms)")); sysCard.addView(displayMsIn)
            sysCard.addView(UiKit.mutedText(ctx, "Ngưỡng mục tiêu ngày tình nguyện")); sysCard.addView(targetDaysIn)
            sysCard.addView(UiKit.mutedText(ctx, "Thời gian lưu giữ nhật ký (ngày)")); sysCard.addView(retentionIn)
            sysCard.addView(UiKit.spacer(ctx, 6))

            sysCard.addView(UiKit.primaryBtn(ctx, "Lưu cài đặt hệ thống") {
                val payload = JSONObject()
                    .put("VOLUNTEER_LOOKUP_ENABLED", if (cbLookup.isChecked) "true" else "false")
                    .put("SCAN_SOUND_ENABLED", if (cbSound.isChecked) "true" else "false")
                    .put("DEFAULT_ATTENDANCE_MODE", defAttMode)
                    .put("SCAN_DEBOUNCE_MS", debounceIn.text.toString().trim().ifEmpty { "3000" })
                    .put("RESULT_DISPLAY_MS", displayMsIn.text.toString().trim().ifEmpty { "5000" })
                    .put("VOLUNTEER_TARGET_DAYS", targetDaysIn.text.toString().trim().ifEmpty { "0" })
                    .put("LOG_RETENTION_DAYS", retentionIn.text.toString().trim().ifEmpty { "90" })
                host.api.runAsync {
                    val r = host.api.put("/settings", payload)
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) {
                            host.api.volunteerLookupEnabled = cbLookup.isChecked
                            loadAll()
                        }
                    }
                }
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
            box.addView(sysCard)
        }

        // Server Health Card
        val healthCard = UiKit.card(ctx)
        val hTop = UiKit.hRow(ctx)
        hTop.addView(UiKit.titleText(ctx, "Trạng thái máy chủ", 14.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        hTop.addView(
            UiKit.badge(
                ctx,
                if (healthOk) "Ổn định" else "Chưa kết nối",
                if (healthOk) UiKit.EMERALD_BG else UiKit.AMBER_BG,
                if (healthOk) UiKit.EMERALD else UiKit.AMBER
            )
        )
        healthCard.addView(hTop)
        healthCard.addView(UiKit.spacer(ctx, 6))
        val hj = healthJson
        if (hj != null) {
            healthCard.addView(UiKit.bodyText(ctx, hj.optStr("service", "HCMUE Management System"), 12.5f))
            healthCard.addView(UiKit.mutedText(ctx, "Múi giờ: ${hj.optStr("timezone", "Asia/Ho_Chi_Minh")} • Đồng bộ: ${UiKit.formatDateTimeVN(hj.optStr("timestamp"))}"))
        } else {
            healthCard.addView(UiKit.mutedText(ctx, "Đang kiểm tra kết nối máy chủ..."))
        }
        healthCard.addView(UiKit.spacer(ctx, 8))
        healthCard.addView(UiKit.outlineBtn(ctx, "Kiểm tra lại kết nối") { loadAll() })
        box.addView(healthCard)
    }

    private fun showEditProfileDialog(sess: UserSession) {
        val phoneIn = UiKit.input(ctx, "Số điện thoại", sess.phone, InputType.TYPE_CLASS_PHONE)

        if (sess.isDelegatedStudent) {
            val form = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
                addView(UiKit.bodyText(ctx, "Họ và tên: ${sess.fullName}", 13f))
                if (sess.department.isNotBlank()) addView(UiKit.mutedText(ctx, "Đơn vị: ${sess.department}"))
                if (sess.position.isNotBlank()) addView(UiKit.mutedText(ctx, "Chức vụ: ${sess.position}"))
                addView(UiKit.spacer(ctx, 8))
                addView(UiKit.mutedText(ctx, "Số điện thoại"))
                addView(phoneIn)
            }
            UiKit.dialogBuilder(ctx)
                .setTitle("Cập nhật số điện thoại")
                .setView(form)
                .setPositiveButton("Lưu") { _, _ ->
                    val body = JSONObject().put("phone", phoneIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    host.api.runAsync {
                        val r = host.api.patch("/auth/profile", body)
                        if (r.ok) host.api.restoreSession()
                        host.runOnUiAlive {
                            UiKit.toast(ctx, r.message)
                            if (r.ok) {
                                host.refreshSessionHeader()
                                render()
                            }
                        }
                    }
                }
                .setNegativeButton("Hủy", null)
                .show()
            return
        }

        val nameIn = UiKit.input(ctx, "Họ và tên *", sess.fullName)
        val staffCodeIn = UiKit.input(ctx, "Mã cán bộ", sess.staffCode)
        val posIn = UiKit.input(ctx, "Chức vụ", sess.position)
        val deptIn = UiKit.input(ctx, "Đơn vị / Khoa", sess.department)
        val emailIn = UiKit.input(ctx, "Email", sess.email, InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)

        val scroll = ScrollView(ctx)
        val form = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Họ và tên")); addView(nameIn)
            addView(UiKit.mutedText(ctx, "Mã cán bộ")); addView(staffCodeIn)
            addView(UiKit.mutedText(ctx, "Chức vụ")); addView(posIn)
            addView(UiKit.mutedText(ctx, "Đơn vị")); addView(deptIn)
            addView(UiKit.mutedText(ctx, "Email")); addView(emailIn)
            addView(UiKit.mutedText(ctx, "Số điện thoại")); addView(phoneIn)
        }
        scroll.addView(form)

        UiKit.dialogBuilder(ctx)
            .setTitle("Chỉnh sửa hồ sơ tài khoản")
            .setView(scroll)
            .setPositiveButton("Lưu hồ sơ") { _, _ ->
                val fn = nameIn.text.toString().trim()
                if (fn.isEmpty()) { UiKit.toast(ctx, "Họ và tên không được để trống"); return@setPositiveButton }
                val body = JSONObject()
                    .put("fullName", fn)
                    .put("staffCode", staffCodeIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("position", posIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("department", deptIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("email", emailIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("phone", phoneIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                host.api.runAsync {
                    val r = host.api.patch("/auth/profile", body)
                    if (r.ok) host.api.restoreSession()
                    host.runOnUiAlive {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) {
                            host.refreshSessionHeader()
                            render()
                        }
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}
