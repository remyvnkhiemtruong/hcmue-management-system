package vn.edu.hcmue.attendance

import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject

class AttendanceScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootList: LinearLayout

    private var sessions = mutableListOf<JSONObject>()
    private var selectedSession: JSONObject? = null
    private var selectedRoundId: String? = null
    private var lastScanBanner: TextView? = null
    private var summaryContainer: LinearLayout? = null
    private var filterMode = "ALL" // ALL | COMPLETE | MISSING
    private var searchQuery = ""
    private var summaryRows = listOf<JSONObject>()
    private var currentPage = 1

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        rootList = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(rootList)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { loadSessions() }

        host.setNfcHandler { uid ->
            if (selectedSession == null) {
                UiKit.toast(ctx, "Vui lòng chọn buổi điểm danh trước khi chạm thẻ NFC")
            } else {
                submitScan("nfc", uid)
            }
        }

        loadSessions()
        return swipe
    }

    override fun onDestroy() {
        host.setNfcHandler(null)
    }

    private fun loadSessions() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/attendance/sessions")
            host.api.onUi {
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                sessions.clear()
                for (i in 0 until arr.length()) {
                    sessions.add(arr.getJSONObject(i))
                }
                if (selectedSession != null) {
                    val curId = selectedSession!!.optString("id")
                    selectedSession = sessions.firstOrNull { it.optString("id") == curId } ?: sessions.firstOrNull()
                } else {
                    selectedSession = sessions.firstOrNull { it.optString("status") == "OPEN" } ?: sessions.firstOrNull()
                }
                syncDefaultRound()
                render()
                if (selectedSession != null) loadSessionDetail()
            }
        }
    }

    private fun syncDefaultRound() {
        val s = selectedSession ?: run {
            selectedRoundId = null
            return
        }
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() == 0) {
            selectedRoundId = null
            return
        }
        val existingValid = (0 until rounds.length()).any { rounds.getJSONObject(it).optString("id") == selectedRoundId }
        if (!existingValid) {
            selectedRoundId = rounds.getJSONObject(0).optString("id")
        }
    }

    private fun render() {
        rootList.removeAllViews()

        // Top actions: Pick session + Create session
        val sessionCard = UiKit.card(ctx)
        val topRow = UiKit.hRow(ctx)
        topRow.addView(UiKit.titleText(ctx, "Buổi điểm danh", 15f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        topRow.addView(UiKit.primaryBtn(ctx, "+ Tạo buổi") { showCreateSessionDialog() })
        sessionCard.addView(topRow)
        sessionCard.addView(UiKit.spacer(ctx, 8))

        val s = selectedSession
        if (s == null) {
            sessionCard.addView(UiKit.mutedText(ctx, "Chưa có buổi điểm danh nào. Bấm '+ Tạo buổi' để bắt đầu."))
            rootList.addView(sessionCard)
            return
        }

        val sName = s.optString("name")
        val sStatus = s.optString("status")
        val sType = s.optString("sessionType")
        sessionCard.addView(UiKit.titleText(ctx, sName, 14.5f, UiKit.NAVY))
        sessionCard.addView(UiKit.spacer(ctx, 4))
        val metaRow = UiKit.hRow(ctx)
        metaRow.addView(UiKit.badge(ctx, UiKit.vnStatus(sType), UiKit.SKY_BG, UiKit.NAVY))
        metaRow.addView(View(ctx).apply { layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 6), 1) })
        metaRow.addView(
            UiKit.badge(
                ctx,
                UiKit.vnStatus(sStatus),
                if (sStatus == "OPEN") UiKit.EMERALD_BG else UiKit.SLATE_100,
                if (sStatus == "OPEN") UiKit.EMERALD else UiKit.SLATE_700
            )
        )
        sessionCard.addView(metaRow)
        sessionCard.addView(UiKit.spacer(ctx, 8))

        val btnRow = UiKit.hRow(ctx)
        btnRow.addView(UiKit.outlineBtn(ctx, "Chọn buổi (${sessions.size})") { showSessionPicker() }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        val toggleLabel = if (sStatus == "OPEN") "Đóng buổi" else "Mở lại"
        btnRow.addView(UiKit.outlineBtn(ctx, toggleLabel) {
            val action = if (sStatus == "OPEN") "close" else "reopen"
            host.api.runAsync {
                val res = host.api.post("/attendance/sessions/${s.optString("id")}/$action")
                host.api.onUi {
                    UiKit.toast(ctx, res.message)
                    if (res.ok) loadSessions()
                }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        btnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
            UiKit.confirm(ctx, "Xóa buổi điểm danh", "Xóa vĩnh viễn buổi \"$sName\" và toàn bộ lượt quét?") {
                host.api.runAsync {
                    val res = host.api.delete("/attendance/sessions/${s.optString("id")}")
                    host.api.onUi {
                        UiKit.toast(ctx, res.message)
                        if (res.ok) {
                            selectedSession = null
                            loadSessions()
                        }
                    }
                }
            }
        })
        sessionCard.addView(btnRow)
        rootList.addView(sessionCard)

        // Round Selector (for CHECK_IN_OUT)
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() > 1) {
            val roundCard = UiKit.card(ctx)
            roundCard.addView(UiKit.titleText(ctx, "Chọn lượt đang quét", 13.5f))
            roundCard.addView(UiKit.spacer(ctx, 8))
            val rRow = UiKit.hRow(ctx)
            for (i in 0 until rounds.length()) {
                val r = rounds.getJSONObject(i)
                val rId = r.optString("id")
                val rLabel = if (r.optString("roundType") == "CHECK_OUT") "Cuối ca (Ra)" else "Đầu ca (Vào)"
                val active = rId == selectedRoundId
                val btn = if (active) {
                    UiKit.primaryBtn(ctx, "✓ $rLabel") {
                        selectedRoundId = rId
                        render()
                    }
                } else {
                    UiKit.outlineBtn(ctx, rLabel) {
                        selectedRoundId = rId
                        render()
                    }
                }
                btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (i == 0) marginEnd = UiKit.dp(ctx, 6)
                }
                rRow.addView(btn)
            }
            roundCard.addView(rRow)
            rootList.addView(roundCard)
        }

        // Scan Card (NFC + QR Camera + Manual MSSV)
        val scanCard = UiKit.card(ctx)
        scanCard.addView(UiKit.titleText(ctx, "Quét điểm danh (NFC • QR • MSSV)", 14f))
        scanCard.addView(UiKit.mutedText(ctx, "Chạm thẻ NFC sinh viên vào mặt lưng điện thoại, hoặc bấm Quét QR / nhập MSSV."))
        scanCard.addView(UiKit.spacer(ctx, 8))

        val mssvInput = UiKit.input(ctx, "Nhập MSSV (VD: 52.01.104.040)...")
        scanCard.addView(mssvInput)

        val scanBtnRow = UiKit.hRow(ctx)
        scanBtnRow.addView(UiKit.primaryBtn(ctx, "Điểm danh MSSV") {
            val v = mssvInput.text.toString().trim()
            if (v.isEmpty()) {
                UiKit.toast(ctx, "Vui lòng nhập MSSV")
            } else {
                submitScan("student-no", v)
                mssvInput.setText("")
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        scanBtnRow.addView(UiKit.outlineBtn(ctx, "Quét Camera QR", UiKit.SKY, UiKit.SKY) {
            host.launchQrScanner { qr -> submitScan("qr", qr) }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        scanCard.addView(scanBtnRow)

        scanCard.addView(UiKit.spacer(ctx, 8))
        val banner = TextView(ctx).apply {
            text = "Sẵn sàng quét thẻ NFC / mã QR / MSSV"
            textSize = 13f
            setTextColor(UiKit.SLATE_700)
            background = UiKit.roundedBg(UiKit.SLATE_100, 10, ctx)
            setPadding(UiKit.dp(ctx, 12), UiKit.dp(ctx, 10), UiKit.dp(ctx, 12), UiKit.dp(ctx, 10))
        }
        lastScanBanner = banner
        scanCard.addView(banner)
        rootList.addView(scanCard)

        // Summary List Container
        val listCard = UiKit.card(ctx)
        listCard.addView(UiKit.titleText(ctx, "Danh sách đã điểm danh", 14.5f))
        listCard.addView(UiKit.spacer(ctx, 8))

        val searchBox = UiKit.input(ctx, "Tìm MSSV / Họ tên trong buổi...", searchQuery)
        listCard.addView(searchBox)
        val filterRow = UiKit.hRow(ctx)
        listOf("ALL" to "Tất cả", "COMPLETE" to "Đủ Vào/Ra", "MISSING" to "Thiếu Ra").forEachIndexed { idx, (k, lbl) ->
            val b = if (filterMode == k) {
                UiKit.primaryBtn(ctx, lbl) {
                    filterMode = k; currentPage = 1; searchQuery = searchBox.text.toString(); renderSummaryRows()
                }
            } else {
                UiKit.outlineBtn(ctx, lbl) {
                    filterMode = k; currentPage = 1; searchQuery = searchBox.text.toString(); renderSummaryRows()
                }
            }
            b.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                if (idx < 2) marginEnd = UiKit.dp(ctx, 4)
            }
            filterRow.addView(b)
        }
        listCard.addView(filterRow)
        listCard.addView(UiKit.spacer(ctx, 6))
        listCard.addView(UiKit.outlineBtn(ctx, "Lọc theo từ khóa") {
            searchQuery = searchBox.text.toString()
            currentPage = 1
            renderSummaryRows()
        })
        listCard.addView(UiKit.spacer(ctx, 8))

        val sc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        summaryContainer = sc
        listCard.addView(sc)
        rootList.addView(listCard)
        renderSummaryRows()
    }

    private fun submitScan(mode: String, value: String) {
        val s = selectedSession ?: return
        val sessionId = s.optString("id")
        val payload = JSONObject().put("sessionId", sessionId)
        if (!selectedRoundId.isNullOrBlank()) payload.put("roundId", selectedRoundId)
        when (mode) {
            "nfc" -> {
                payload.put("uid", value)
                payload.put("source", "ANDROID_NFC")
            }
            "qr" -> {
                payload.put("qr", value)
                payload.put("source", "ANDROID_QR")
            }
            else -> {
                payload.put("studentNo", value)
                payload.put("source", "ANDROID_MANUAL")
            }
        }
        host.api.runAsync {
            val res = host.api.post("/scan/$mode", payload)
            host.api.onUi {
                val student = res.json.optJSONObject("student")
                val stuText = if (student != null) {
                    "${student.optString("fullName")} (${student.optString("studentNo")})"
                } else ""
                if (res.ok) {
                    host.vibrate(true)
                    lastScanBanner?.apply {
                        text = "✓ ${res.message}${if (stuText.isNotEmpty()) "\n$stuText" else ""}"
                        setTextColor(UiKit.EMERALD)
                        background = UiKit.roundedBg(UiKit.EMERALD_BG, 10, ctx)
                    }
                    loadSessionDetail()
                } else {
                    host.vibrate(false)
                    lastScanBanner?.apply {
                        text = "✗ ${res.message}"
                        setTextColor(UiKit.ROSE)
                        background = UiKit.roundedBg(UiKit.ROSE_BG, 10, ctx)
                    }
                    if (mode == "nfc" && res.code == 404) {
                        promptBindNfcCard(value)
                    }
                }
            }
        }
    }

    private fun promptBindNfcCard(uid: String) {
        val input = UiKit.input(ctx, "Nhập MSSV để gán thẻ $uid")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 8), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Thẻ NFC ($uid) chưa gắn với sinh viên nào. Nhập MSSV để gán thẻ và điểm danh luôn:"))
            addView(UiKit.spacer(ctx, 8))
            addView(input)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Gán thẻ NFC mới")
            .setView(box)
            .setPositiveButton("Gán & Điểm danh") { _, _ ->
                val mssv = input.text.toString().trim()
                if (mssv.isNotEmpty()) {
                    host.api.runAsync {
                        val bindRes = host.api.patch("/students/$mssv/rfid", JSONObject().put("rfid", uid))
                        host.api.onUi {
                            UiKit.toast(ctx, bindRes.message)
                            if (bindRes.ok) submitScan("nfc", uid)
                        }
                    }
                }
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun loadSessionDetail() {
        val s = selectedSession ?: return
        host.api.runAsync {
            val res = host.api.get("/attendance/sessions/${s.optString("id")}/summary")
            host.api.onUi {
                if (!res.ok) return@onUi
                val arr = res.json.optJSONArray("data") ?: res.json.optJSONArray("summary") ?: JSONArray()
                val list = mutableListOf<JSONObject>()
                for (i in 0 until arr.length()) list.add(arr.getJSONObject(i))
                summaryRows = list
                renderSummaryRows()
            }
        }
    }

    private fun renderSummaryRows() {
        val sc = summaryContainer ?: return
        sc.removeAllViews()
        val q = searchQuery.trim().lowercase()
        val filtered = summaryRows.filter { row ->
            val st = row.optString("status")
            val matchFilter = when (filterMode) {
                "COMPLETE" -> st == "COMPLETE" || st == "CHECKED_IN_AND_OUT" || row.optString("checkOutTime").isNotBlank()
                "MISSING" -> row.optString("checkInTime").isNotBlank() && row.optString("checkOutTime").isBlank()
                else -> true
            }
            val stu = row.optJSONObject("student")
            val fullName = stu?.optString("fullName") ?: row.optString("fullName")
            val studentNo = stu?.optString("studentNo") ?: row.optString("studentNo")
            matchFilter && (q.isEmpty() || fullName.lowercase().contains(q) || studentNo.lowercase().contains(q))
        }

        if (filtered.isEmpty()) {
            sc.addView(UiKit.mutedText(ctx, "Chưa có sinh viên nào phù hợp."))
            return
        }

        val pageSize = 15
        val totalPages = maxOf(1, (filtered.size + pageSize - 1) / pageSize)
        if (currentPage > totalPages) currentPage = totalPages
        val start = (currentPage - 1) * pageSize
        val pageItems = filtered.subList(start, minOf(filtered.size, start + pageSize))

        sc.addView(UiKit.mutedText(ctx, "Hiển thị ${start + 1}–${start + pageItems.size} / ${filtered.size} sinh viên"))
        sc.addView(UiKit.spacer(ctx, 6))

        for ((idx, row) in pageItems.withIndex()) {
            val stu = row.optJSONObject("student")
            val fullName = stu?.optString("fullName") ?: row.optString("fullName")
            val studentNo = stu?.optString("studentNo") ?: row.optString("studentNo")
            val dept = stu?.optString("department") ?: row.optString("department")
            val inTime = UiKit.formatTimeVN(row.optString("checkInTime").ifBlank { row.optString("attendanceTime") })
            val outTime = UiKit.formatTimeVN(row.optString("checkOutTime"))
            val complete = row.optString("checkOutTime").isNotBlank()

            val itemBox = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = UiKit.dp(ctx, 6) }
            }
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "${start + idx + 1}. $fullName", 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(
                UiKit.badge(
                    ctx,
                    if (complete) "Đủ Vào & Ra" else "Đã Vào",
                    if (complete) UiKit.EMERALD_BG else UiKit.AMBER_BG,
                    if (complete) UiKit.EMERALD else UiKit.AMBER
                )
            )
            itemBox.addView(top)
            itemBox.addView(UiKit.mutedText(ctx, "$studentNo • $dept"))
            itemBox.addView(UiKit.mutedText(ctx, "Vào: $inTime  |  Ra: $outTime"))
            sc.addView(itemBox)
        }

        if (totalPages > 1) {
            val navRow = UiKit.hRow(ctx)
            navRow.addView(UiKit.outlineBtn(ctx, "← Trước") {
                if (currentPage > 1) { currentPage--; renderSummaryRows() }
            })
            navRow.addView(UiKit.mutedText(ctx, "  Trang $currentPage / $totalPages  ").apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                textAlignment = View.TEXT_ALIGNMENT_CENTER
            })
            navRow.addView(UiKit.outlineBtn(ctx, "Sau →") {
                if (currentPage < totalPages) { currentPage++; renderSummaryRows() }
            })
            sc.addView(navRow)
        }
    }

    private fun showSessionPicker() {
        val search = UiKit.input(ctx, "Tìm tên buổi điểm danh...")
        val listLayout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(ctx).apply { addView(listLayout) }
        val wrapper = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 16), UiKit.dp(ctx, 10), UiKit.dp(ctx, 16), UiKit.dp(ctx, 10))
            addView(search)
            addView(scroll)
        }
        val dlg = AlertDialog.Builder(ctx)
            .setTitle("Chọn buổi điểm danh")
            .setView(wrapper)
            .setNegativeButton("Đóng", null)
            .create()

        fun populate(q: String) {
            listLayout.removeAllViews()
            val norm = q.trim().lowercase()
            sessions.filter { norm.isEmpty() || it.optString("name").lowercase().contains(norm) }.forEach { item ->
                val b = UiKit.outlineBtn(
                    ctx,
                    "${item.optString("name")} (${UiKit.vnStatus(item.optString("status"))})"
                ) {
                    selectedSession = item
                    syncDefaultRound()
                    dlg.dismiss()
                    render()
                    loadSessionDetail()
                }
                b.layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = UiKit.dp(ctx, 6) }
                listLayout.addView(b)
            }
        }
        populate("")
        search.setOnEditorActionListener { _, _, _ -> populate(search.text.toString()); true }
        val filterBtn = UiKit.outlineBtn(ctx, "Tìm") { populate(search.text.toString()) }
        wrapper.addView(filterBtn, 1)
        dlg.show()
    }

    private fun showCreateSessionDialog() {
        val nameIn = UiKit.input(ctx, "Tên buổi điểm danh (VD: Khám sức khỏe 18/12)")
        val locIn = UiKit.input(ctx, "Địa điểm (tùy chọn)")
        val twoRound = CheckBox(ctx).apply {
            text = "Chế độ 2 lượt (Đầu ca & Cuối ca)"
            isChecked = true
        }
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
            addView(locIn)
            addView(twoRound)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Tạo buổi điểm danh mới")
            .setView(box)
            .setPositiveButton("Tạo buổi") { _, _ ->
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) {
                    UiKit.toast(ctx, "Vui lòng nhập tên buổi")
                    return@setPositiveButton
                }
                val body = JSONObject()
                    .put("name", nm)
                    .put("location", locIn.text.toString().trim())
                    .put("sessionType", if (twoRound.isChecked) "CHECK_IN_OUT" else "SINGLE_ROUND")
                host.api.runAsync {
                    val res = host.api.post("/attendance/sessions", body)
                    host.api.onUi {
                        UiKit.toast(ctx, res.message)
                        if (res.ok) {
                            selectedSession = res.json.optJSONObject("data")
                            loadSessions()
                        }
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}
