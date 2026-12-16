package vn.edu.hcmue.attendance

import android.content.Intent
import android.view.View
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class AttendanceScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootList: LinearLayout

    private var sessions = mutableListOf<JSONObject>()
    private var selectedSession: JSONObject? = null
    private var selectedRoundId: String? = null
    private var lastScanBanner: TextView? = null
    private var summaryContainer: LinearLayout? = null
    private var kpiContainer: LinearLayout? = null
    private var activeTab = "SUMMARY" // SUMMARY | LOGS
    private var filterMode = "ALL" // ALL | COMPLETE | MISSING
    private var searchQuery = ""
    private var summaryRows = listOf<JSONObject>()
    private var rawRecords = listOf<JSONObject>()
    private var summaryStats: JSONObject? = null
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
                for (i in 0 until arr.length()) sessions.add(arr.getJSONObject(i))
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
        val s = selectedSession ?: run { selectedRoundId = null; return }
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() == 0) { selectedRoundId = null; return }
        val valid = (0 until rounds.length()).any { rounds.getJSONObject(it).optString("id") == selectedRoundId }
        if (!valid) selectedRoundId = rounds.getJSONObject(0).optString("id")
    }

    private fun render() {
        rootList.removeAllViews()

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

        val sId = s.optString("id")
        val sName = s.optString("name")
        val sStatus = s.optString("status")
        val sType = s.optString("sessionType")
        sessionCard.addView(UiKit.titleText(ctx, sName, 14.5f, UiKit.ACCENT_TEXT))
        sessionCard.addView(UiKit.spacer(ctx, 4))
        val metaRow = UiKit.hRow(ctx)
        metaRow.addView(UiKit.badge(ctx, UiKit.vnStatus(sType), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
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
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 5) }
        })
        btnRow.addView(UiKit.outlineBtn(ctx, if (sStatus == "OPEN") "Đóng" else "Mở lại") {
            val act = if (sStatus == "OPEN") "close" else "reopen"
            host.api.runAsync {
                val r = host.api.post("/attendance/sessions/$sId/$act")
                host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) loadSessions() }
            }
        }.apply { layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) } })
        btnRow.addView(UiKit.outlineBtn(ctx, "Excel") { exportExcel(sId, sName) }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
        })
        btnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
            UiKit.confirm(ctx, "Xóa buổi điểm danh", "Xóa vĩnh viễn buổi \"$sName\"?") {
                host.api.runAsync {
                    val r = host.api.delete("/attendance/sessions/$sId")
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) { selectedSession = null; loadSessions() }
                    }
                }
            }
        })
        sessionCard.addView(btnRow)
        rootList.addView(sessionCard)

        // 4 KPI Cards (matching Web AttendanceDetailPage)
        val kc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        kpiContainer = kc
        rootList.addView(kc)
        renderKpis()

        // Round Selector
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() > 1) {
            val roundCard = UiKit.card(ctx)
            roundCard.addView(UiKit.titleText(ctx, "Chọn lượt đang quét", 13.5f))
            roundCard.addView(UiKit.spacer(ctx, 8))
            val rRow = UiKit.hRow(ctx)
            for (i in 0 until rounds.length()) {
                val r = rounds.getJSONObject(i)
                val rId = r.optString("id")
                val rLabel = if (r.optString("roundType") == "CHECK_OUT") "Điểm danh Ra (Check-out)" else "Điểm danh Vào (Check-in)"
                val active = rId == selectedRoundId
                val btn = if (active) UiKit.primaryBtn(ctx, "✓ $rLabel") { selectedRoundId = rId; render() }
                else UiKit.outlineBtn(ctx, rLabel) { selectedRoundId = rId; render() }
                btn.textSize = 11.5f
                btn.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (i == 0) marginEnd = UiKit.dp(ctx, 6)
                }
                rRow.addView(btn)
            }
            roundCard.addView(rRow)
            rootList.addView(roundCard)
        }

        // Scan Card
        val scanCard = UiKit.card(ctx)
        scanCard.addView(UiKit.titleText(ctx, "Quét điểm danh (NFC • QR • MSSV)", 14f))
        scanCard.addView(UiKit.mutedText(ctx, "Chạm thẻ NFC vào mặt lưng điện thoại, quét Camera QR hoặc nhập MSSV."))
        scanCard.addView(UiKit.spacer(ctx, 8))
        val mssvInput = UiKit.input(ctx, "Nhập MSSV (VD: 52.01.104.040)...")
        scanCard.addView(mssvInput)
        val scanBtnRow = UiKit.hRow(ctx)
        scanBtnRow.addView(UiKit.primaryBtn(ctx, "Xác nhận MSSV") {
            val v = mssvInput.text.toString().trim()
            if (v.isEmpty()) UiKit.toast(ctx, "Vui lòng nhập MSSV")
            else { submitScan("student-no", v); mssvInput.setText("") }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) } })
        scanBtnRow.addView(UiKit.outlineBtn(ctx, "Quét Camera QR", UiKit.SKY, UiKit.SKY) {
            host.launchQrScanner { qr -> submitScan("qr", qr) }
        }.apply { layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f) })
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

        // Summary / Raw Logs Card
        val listCard = UiKit.card(ctx)
        val tabRow = UiKit.hRow(ctx)
        val t1 = if (activeTab == "SUMMARY") UiKit.primaryBtn(ctx, "Tổng hợp (${summaryRows.size})") { activeTab = "SUMMARY"; renderSummaryRows() }
        else UiKit.outlineBtn(ctx, "Tổng hợp (${summaryRows.size})") { activeTab = "SUMMARY"; renderSummaryRows() }
        val t2 = if (activeTab == "LOGS") UiKit.primaryBtn(ctx, "Lượt quét (${rawRecords.size})") { activeTab = "LOGS"; renderSummaryRows() }
        else UiKit.outlineBtn(ctx, "Lượt quét (${rawRecords.size})") { activeTab = "LOGS"; renderSummaryRows() }
        t1.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        t2.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        tabRow.addView(t1); tabRow.addView(t2)
        listCard.addView(tabRow)
        listCard.addView(UiKit.spacer(ctx, 8))

        val searchBox = UiKit.input(ctx, "Tìm MSSV / Họ tên trong buổi...", searchQuery)
        listCard.addView(searchBox)
        val filterRow = UiKit.hRow(ctx)
        listOf("ALL" to "Tất cả", "COMPLETE" to "Đủ Vào/Ra", "MISSING" to "Thiếu Ra").forEachIndexed { idx, (k, lbl) ->
            val b = if (filterMode == k) UiKit.primaryBtn(ctx, lbl) { filterMode = k; currentPage = 1; searchQuery = searchBox.text.toString(); renderSummaryRows() }
            else UiKit.outlineBtn(ctx, lbl) { filterMode = k; currentPage = 1; searchQuery = searchBox.text.toString(); renderSummaryRows() }
            b.textSize = 11.5f
            b.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                if (idx < 2) marginEnd = UiKit.dp(ctx, 4)
            }
            filterRow.addView(b)
        }
        listCard.addView(filterRow)
        listCard.addView(UiKit.spacer(ctx, 6))
        listCard.addView(UiKit.outlineBtn(ctx, "Áp dụng tìm kiếm") {
            searchQuery = searchBox.text.toString(); currentPage = 1; renderSummaryRows()
        })
        listCard.addView(UiKit.spacer(ctx, 8))

        val sc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        summaryContainer = sc
        listCard.addView(sc)
        rootList.addView(listCard)
        renderSummaryRows()
    }

    private fun renderKpis() {
        val kc = kpiContainer ?: return
        kc.removeAllViews()
        val st = summaryStats ?: return
        val inCnt = st.optInt("checkedInCount", 0)
        val outCnt = st.optInt("checkedOutCount", 0)
        val doneCnt = st.optInt("completedCount", 0)
        val missCnt = st.optInt("missingCheckOutCount", 0)

        fun kpiPair(t1: String, v1: Int, c1: Int, t2: String, v2: Int, c2: Int) {
            val r = UiKit.hRow(ctx)
            fun box(t: String, v: Int, col: Int) = UiKit.card(ctx, 10).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, 6); bottomMargin = UiKit.dp(ctx, 8)
                }
                addView(UiKit.mutedText(ctx, t, 11f))
                addView(UiKit.titleText(ctx, v.toString(), 18f, col))
            }
            r.addView(box(t1, v1, c1))
            r.addView(box(t2, v2, c2).apply { (layoutParams as LinearLayout.LayoutParams).marginEnd = 0 })
            kc.addView(r)
        }
        kpiPair("Đầu ca (Vào)", inCnt, UiKit.SLATE_900, "Cuối ca (Ra)", outCnt, UiKit.SLATE_900)
        kpiPair("Đủ Đầu & Cuối ca", doneCnt, UiKit.EMERALD, "Chưa điểm danh ra", missCnt, UiKit.AMBER)
    }

    private fun exportExcel(sessionId: String, sessionName: String) {
        UiKit.toast(ctx, "Đang tải tệp Excel...")
        host.api.runAsync {
            val bytes = host.api.getBytes("/attendance/sessions/$sessionId/export")
            host.api.onUi {
                if (bytes == null || bytes.isEmpty()) {
                    UiKit.toast(ctx, "Không thể xuất tệp Excel")
                    return@onUi
                }
                try {
                    val safe = sessionName.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(40).ifBlank { "diem-danh" }
                    val file = File(ctx.cacheDir, "$safe.xlsx")
                    file.writeBytes(bytes)
                    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", file)
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    ctx.startActivity(Intent.createChooser(intent, "Chia sẻ / Mở tệp Excel"))
                } catch (e: Exception) {
                    UiKit.toast(ctx, e.message ?: "Lỗi lưu tệp Excel")
                }
            }
        }
    }

    private fun submitScan(mode: String, value: String) {
        val s = selectedSession ?: return
        val sessionId = s.optString("id")
        val payload = JSONObject().put("sessionId", sessionId)
        if (!selectedRoundId.isNullOrBlank()) payload.put("roundId", selectedRoundId)
        when (mode) {
            "nfc" -> { payload.put("uid", value); payload.put("source", "ANDROID_NFC") }
            "qr" -> { payload.put("qr", value); payload.put("source", "ANDROID_QR") }
            else -> { payload.put("studentNo", value); payload.put("source", "ANDROID_MANUAL") }
        }
        host.api.runAsync {
            val res = host.api.post("/scan/$mode", payload)
            host.api.onUi {
                val student = res.json.optJSONObject("student")
                val stuText = if (student != null) "${student.optString("fullName")} (${student.optString("studentNo")})" else ""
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
                    if (mode == "nfc" && res.code == 404) promptBindNfcCard(value)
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
            addView(UiKit.spacer(ctx, 8)); addView(input)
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
        val sId = s.optString("id")
        host.api.runAsync {
            val rSum = host.api.get("/attendance/sessions/$sId/summary")
            val rRec = host.api.get("/attendance/sessions/$sId/records?limit=150")
            host.api.onUi {
                if (rSum.ok) {
                    summaryStats = rSum.json.optJSONObject("stats")
                    val arr = rSum.json.optJSONArray("data") ?: JSONArray()
                    summaryRows = (0 until arr.length()).map { arr.getJSONObject(it) }
                }
                if (rRec.ok) {
                    val arr = rRec.json.optJSONArray("data") ?: JSONArray()
                    rawRecords = (0 until arr.length()).map { arr.getJSONObject(it) }
                }
                renderKpis()
                renderSummaryRows()
            }
        }
    }

    private fun deleteRecord(recordId: String, label: String) {
        UiKit.confirm(ctx, "Xóa lượt điểm danh", "Xóa bản ghi điểm danh của $label?") {
            host.api.runAsync {
                val r = host.api.delete("/attendance/records/$recordId")
                host.api.onUi { UiKit.toast(ctx, r.message); if (r.ok) loadSessionDetail() }
            }
        }
    }

    private fun renderSummaryRows() {
        val sc = summaryContainer ?: return
        sc.removeAllViews()
        val q = searchQuery.trim().lowercase()

        if (activeTab == "LOGS") {
            val filtered = rawRecords.filter { r ->
                val stu = r.optJSONObject("student")
                val nm = stu?.optString("fullName").orEmpty().lowercase()
                val no = stu?.optString("studentNo").orEmpty().lowercase()
                q.isEmpty() || nm.contains(q) || no.contains(q)
            }
            if (filtered.isEmpty()) {
                sc.addView(UiKit.mutedText(ctx, "Chưa có lượt quét nào."))
                return
            }
            for (r in filtered.take(50)) {
                val stu = r.optJSONObject("student")
                val rd = r.optJSONObject("round")
                val box = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                    setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
                }
                val top = UiKit.hRow(ctx)
                top.addView(UiKit.titleText(ctx, stu?.optString("fullName") ?: "—", 13.5f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                top.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    deleteRecord(r.optString("id"), stu?.optString("fullName") ?: "")
                })
                box.addView(top)
                box.addView(UiKit.mutedText(ctx, "${stu?.optString("studentNo") ?: "—"} • ${rd?.optString("roundName") ?: ""} • ${UiKit.formatDateTimeVN(r.optString("attendanceTime"))}"))
                sc.addView(box)
            }
            return
        }

        val filtered = summaryRows.filter { row ->
            val st = row.optString("status")
            val matchFilter = when (filterMode) {
                "COMPLETE" -> st == "COMPLETED"
                "MISSING" -> st == "MISSING_CHECK_OUT"
                else -> true
            }
            val fullName = row.optString("fullName")
            val studentNo = row.optString("studentNo")
            matchFilter && (q.isEmpty() || fullName.lowercase().contains(q) || studentNo.lowercase().contains(q))
        }

        if (filtered.isEmpty()) {
            sc.addView(UiKit.mutedText(ctx, "Chưa có sinh viên nào phù hợp."))
            return
        }

        val pageSize = 12
        val totalPages = maxOf(1, (filtered.size + pageSize - 1) / pageSize)
        if (currentPage > totalPages) currentPage = totalPages
        val start = (currentPage - 1) * pageSize
        val pageItems = filtered.subList(start, minOf(filtered.size, start + pageSize))

        sc.addView(UiKit.mutedText(ctx, "Hiển thị ${start + 1}–${start + pageItems.size} / ${filtered.size} sinh viên"))
        sc.addView(UiKit.spacer(ctx, 6))

        for ((idx, row) in pageItems.withIndex()) {
            val fullName = row.optString("fullName")
            val studentNo = row.optString("studentNo")
            val dept = row.optString("department")
            val inTime = UiKit.formatTimeVN(row.optString("checkInTime"))
            val outTime = UiKit.formatTimeVN(row.optString("checkOutTime"))
            val dur = if (row.isNull("durationMinutes")) "" else " (${row.optInt("durationMinutes")}p)"
            val complete = row.optString("status") == "COMPLETED"
            val delId = row.optString("checkOutRecordId").ifBlank { row.optString("checkInRecordId") }

            val itemBox = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
            }
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "${start + idx + 1}. $fullName", 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(
                UiKit.badge(
                    ctx,
                    if (complete) "Đủ Vào & Ra$dur" else "Thiếu Ra",
                    if (complete) UiKit.EMERALD_BG else UiKit.AMBER_BG,
                    if (complete) UiKit.EMERALD else UiKit.AMBER
                )
            )
            itemBox.addView(top)
            itemBox.addView(UiKit.mutedText(ctx, "$studentNo • $dept"))
            val bot = UiKit.hRow(ctx)
            bot.addView(UiKit.mutedText(ctx, "Vào: $inTime  |  Ra: $outTime").apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            if (delId.isNotBlank()) {
                bot.addView(UiKit.dangerBtn(ctx, "Xóa") { deleteRecord(delId, fullName) })
            }
            itemBox.addView(bot)
            sc.addView(itemBox)
        }

        if (totalPages > 1) {
            val navRow = UiKit.hRow(ctx)
            navRow.addView(UiKit.outlineBtn(ctx, "← Trước") { if (currentPage > 1) { currentPage--; renderSummaryRows() } })
            navRow.addView(UiKit.mutedText(ctx, "$currentPage / $totalPages").apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                textAlignment = View.TEXT_ALIGNMENT_CENTER
            })
            navRow.addView(UiKit.outlineBtn(ctx, "Sau →") { if (currentPage < totalPages) { currentPage++; renderSummaryRows() } })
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
        val dlg = AlertDialog.Builder(ctx).setTitle("Chọn buổi điểm danh").setView(wrapper).setNegativeButton("Đóng", null).create()
        fun populate(q: String) {
            listLayout.removeAllViews()
            val norm = q.trim().lowercase()
            sessions.filter { norm.isEmpty() || it.optString("name").lowercase().contains(norm) }.forEach { item ->
                val b = UiKit.outlineBtn(ctx, "${item.optString("name")} (${UiKit.vnStatus(item.optString("status"))})") {
                    selectedSession = item; syncDefaultRound(); dlg.dismiss(); render(); loadSessionDetail()
                }
                b.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
                listLayout.addView(b)
            }
        }
        populate("")
        wrapper.addView(UiKit.outlineBtn(ctx, "Tìm buổi") { populate(search.text.toString()) }, 1)
        dlg.show()
    }

    private fun showCreateSessionDialog() {
        val nameIn = UiKit.input(ctx, "Tên buổi điểm danh")
        val locIn = UiKit.input(ctx, "Địa điểm (tùy chọn)")
        val twoRound = CheckBox(ctx).apply { text = "Chế độ 2 lượt (Đầu ca & Cuối ca)"; isChecked = true }
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn); addView(locIn); addView(twoRound)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Tạo buổi điểm danh mới")
            .setView(box)
            .setPositiveButton("Tạo buổi") { _, _ ->
                val nm = nameIn.text.toString().trim()
                if (nm.isEmpty()) { UiKit.toast(ctx, "Vui lòng nhập tên buổi"); return@setPositiveButton }
                val body = JSONObject()
                    .put("name", nm)
                    .put("location", locIn.text.toString().trim())
                    .put("sessionType", if (twoRound.isChecked) "CHECK_IN_OUT" else "SINGLE_ROUND")
                host.api.runAsync {
                    val res = host.api.post("/attendance/sessions", body)
                    host.api.onUi {
                        UiKit.toast(ctx, res.message)
                        if (res.ok) { selectedSession = res.json.optJSONObject("data"); loadSessions() }
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}
