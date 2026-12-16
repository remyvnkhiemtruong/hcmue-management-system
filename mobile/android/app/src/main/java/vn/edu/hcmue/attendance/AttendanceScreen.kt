package vn.edu.hcmue.attendance

import android.net.Uri
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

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
    private var tabSummaryBtn: Button? = null
    private var tabLogsBtn: Button? = null
    private var filterRowView: LinearLayout? = null
    private val filterBtns = mutableMapOf<String, Button>()

    private var activeTab = "SUMMARY" // SUMMARY | LOGS
    private var filterMode = "ALL" // ALL | COMPLETE | MISSING
    private var searchQuery = ""
    private var summaryRows = listOf<JSONObject>()
    private var rawRecords = listOf<JSONObject>()
    private var summaryStats: JSONObject? = null
    private var currentPage = 1

    private var lastScanKey = ""
    private var lastScanTime = 0L
    private var bindDialogShowing = false
    @Volatile
    private var destroyed = false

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
                submitScan("nfc", uid, selectedRoundId)
            }
        }

        loadSessions()
        return swipe
    }

    override fun onDestroy() {
        destroyed = true
        host.setNfcHandler(null)
        KeepAliveService.stop(ctx)
        try {
            ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Exception) {
        }
    }

    private fun syncKeepAlive() {
        if (destroyed) return
        val isOpen = selectedSession?.optStr("status") == "OPEN"
        if (isOpen) {
            KeepAliveService.start(ctx)
            try {
                ctx.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } catch (_: Exception) {
            }
        } else {
            KeepAliveService.stop(ctx)
            try {
                ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } catch (_: Exception) {
            }
        }
    }

    private fun isSingleRoundSession(s: JSONObject?): Boolean {
        if (s == null) return false
        val t = s.optStr("sessionType").uppercase()
        if (t == "SINGLE_ROUND" || t == "FREE") return true
        if (t == "CHECK_IN_OUT") return false
        val rounds = s.optJSONArray("rounds")
        return rounds != null && rounds.length() <= 1
    }

    private fun loadSessions() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/attendance/sessions")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                sessions.clear()
                for (i in 0 until arr.length()) sessions.add(arr.getJSONObject(i))
                if (selectedSession != null) {
                    val curId = selectedSession!!.optStr("id")
                    selectedSession = sessions.firstOrNull { it.optStr("id") == curId } ?: sessions.firstOrNull()
                } else {
                    selectedSession = sessions.firstOrNull { it.optStr("status") == "OPEN" } ?: sessions.firstOrNull()
                }
                syncDefaultRound()
                syncKeepAlive()
                render()
                if (selectedSession != null) loadSessionDetail()
            }
        }
    }

    private fun syncDefaultRound() {
        val s = selectedSession ?: run { selectedRoundId = null; return }
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() == 0) {
            selectedRoundId = null
            return
        }
        val valid = (0 until rounds.length()).any { rounds.getJSONObject(it).optStr("id") == selectedRoundId }
        if (!valid) {
            val openIdx = (0 until rounds.length()).firstOrNull { rounds.getJSONObject(it).optStr("status") == "OPEN" } ?: 0
            selectedRoundId = rounds.getJSONObject(openIdx).optStr("id")
        }
    }

    private fun findRoundIdByType(type: String): String? {
        val rounds = selectedSession?.optJSONArray("rounds") ?: return null
        for (i in 0 until rounds.length()) {
            val r = rounds.getJSONObject(i)
            val rt = r.optStr("roundType").uppercase()
            val num = r.optInt("roundNumber", 0)
            if (type == "CHECK_IN" && (rt == "CHECK_IN" || (rt.isEmpty() && num == 1))) return r.optStr("id")
            if (type == "CHECK_OUT" && (rt == "CHECK_OUT" || (rt.isEmpty() && num == 2))) return r.optStr("id")
        }
        return null
    }

    private fun currentRoundLabel(): String {
        val rounds = selectedSession?.optJSONArray("rounds") ?: return ""
        for (i in 0 until rounds.length()) {
            val r = rounds.getJSONObject(i)
            if (r.optStr("id") == selectedRoundId) {
                return r.optStr("roundName").ifBlank {
                    when (r.optStr("roundType").uppercase()) {
                        "CHECK_OUT" -> "Điểm danh Ra (Check-out)"
                        "CHECK_IN" -> "Điểm danh Vào (Check-in)"
                        else -> "Điểm danh (1 lượt)"
                    }
                }
            }
        }
        return ""
    }

    private fun render() {
        rootList.removeAllViews()
        filterBtns.clear()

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

        val sId = s.optStr("id")
        val sName = s.optStr("name")
        val sStatus = s.optStr("status")
        val sType = s.optStr("sessionType")
        val actId = s.optStr("activityId")
        val isSingle = isSingleRoundSession(s)

        sessionCard.addView(UiKit.titleText(ctx, sName, 14.5f, UiKit.ACCENT_TEXT))
        val loc = s.optStr("location")
        if (loc.isNotBlank()) {
            sessionCard.addView(UiKit.mutedText(ctx, "Địa điểm: $loc", 12f))
        }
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
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    UiKit.toast(ctx, r.message)
                    if (r.ok) loadSessions()
                }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 5) }
        })
        btnRow.addView(UiKit.outlineBtn(ctx, "Excel") {
            UiKit.downloadAndShareExcel(host, "/attendance/sessions/$sId/export", "$sName.xlsx")
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                if (host.api.session?.isRealAdmin == true) marginEnd = UiKit.dp(ctx, 5)
            }
        })
        if (host.api.session?.isRealAdmin == true) {
            btnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
                UiKit.confirm(ctx, "Xóa buổi điểm danh", "Xóa hoặc lưu trữ buổi \"$sName\"?") {
                    host.api.runAsync {
                        val r = host.api.delete("/attendance/sessions/$sId")
                        host.runOnUiAlive {
                            if (destroyed) return@runOnUiAlive
                            UiKit.toast(ctx, r.message)
                            if (r.ok) {
                                selectedSession = null
                                loadSessions()
                            }
                        }
                    }
                }
            })
        }
        sessionCard.addView(btnRow)

        val sess = host.api.session
        if (actId.isNotBlank() && sess != null && sess.isRealAdmin && sess.canManageVolunteer) {
            sessionCard.addView(UiKit.spacer(ctx, 8))
            sessionCard.addView(UiKit.primaryBtn(ctx, "✓ Duyệt & cộng ngày TN (Đủ Vào & Ra)") {
                UiKit.confirm(
                    ctx,
                    "Duyệt ngày tình nguyện",
                    "Duyệt và cộng ngày tình nguyện cho tất cả sinh viên đã điểm danh đủ Đầu ca & Cuối ca trong buổi này?"
                ) {
                    host.api.runAsync {
                        val r = host.api.post("/attendance/sessions/$sId/approve-completed")
                        host.runOnUiAlive {
                            if (destroyed) return@runOnUiAlive
                            UiKit.toast(ctx, r.message)
                            if (r.ok) loadSessionDetail()
                        }
                    }
                }
            }.apply {
                background = UiKit.roundedBg(UiKit.EMERALD_SOLID, 10, ctx)
                setTextColor(UiKit.WHITE)
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
        }
        rootList.addView(sessionCard)

        // KPI Cards (adaptive for 1-round vs 2-round)
        val kc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        kpiContainer = kc
        rootList.addView(kc)
        renderKpis()

        // Round Cards with Selection + Lock/Unlock
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() > 0) {
            val roundCard = UiKit.card(ctx)
            roundCard.addView(UiKit.titleText(ctx, if (rounds.length() > 1) "Lượt điểm danh (chọn & khóa/mở)" else "Trạng thái lượt điểm danh", 13.5f))
            roundCard.addView(UiKit.spacer(ctx, 8))
            for (i in 0 until rounds.length()) {
                val r = rounds.getJSONObject(i)
                val rId = r.optStr("id")
                val rStatus = r.optStr("status", "OPEN")
                val rOpen = rStatus == "OPEN"
                val rLabel = r.optStr("roundName").ifBlank {
                    when (r.optStr("roundType").uppercase()) {
                        "CHECK_OUT" -> "Điểm danh cuối ca (Check-out)"
                        "CHECK_IN" -> "Điểm danh đầu ca (Check-in)"
                        else -> "Điểm danh (1 lượt)"
                    }
                }
                val active = rId == selectedRoundId
                val rBox = LinearLayout(ctx).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = android.view.Gravity.CENTER_VERTICAL
                    background = UiKit.roundedBg(
                        if (active) UiKit.SKY_BG else UiKit.BG,
                        10,
                        ctx,
                        if (active) UiKit.SKY else UiKit.SLATE_200,
                        if (active) 2 else 1
                    )
                    setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        if (i < rounds.length() - 1) bottomMargin = UiKit.dp(ctx, 6)
                    }
                    setOnClickListener {
                        if (selectedRoundId != rId) {
                            selectedRoundId = rId
                            render()
                        }
                    }
                }
                val left = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }
                left.addView(UiKit.titleText(ctx, "${if (active) "● " else ""}$rLabel", 12.5f, if (active) UiKit.ACCENT_TEXT else UiKit.SLATE_900))
                left.addView(UiKit.mutedText(ctx, if (rOpen) "Đang mở quét" else "Đã khóa lượt", 11f))
                rBox.addView(left)
                val lockBtn = if (rOpen) {
                    UiKit.outlineBtn(ctx, "Khóa", UiKit.AMBER, UiKit.AMBER) { toggleRoundLock(rId, false) }
                } else {
                    UiKit.outlineBtn(ctx, "Mở", UiKit.EMERALD, UiKit.EMERALD) { toggleRoundLock(rId, true) }
                }
                lockBtn.textSize = 11.5f
                rBox.addView(lockBtn)
                roundCard.addView(rBox)
            }
            rootList.addView(roundCard)
        }

        // Scan Card
        val scanCard = UiKit.card(ctx)
        scanCard.addView(UiKit.titleText(ctx, "Quét điểm danh (NFC • QR • MSSV)", 14f))
        scanCard.addView(UiKit.mutedText(ctx, "Chạm thẻ NFC vào mặt lưng điện thoại, quét Camera QR liên tục hoặc nhập MSSV."))
        scanCard.addView(UiKit.spacer(ctx, 8))
        val mssvInput = UiKit.input(ctx, "Nhập MSSV (VD: 52.01.104.040)...")
        scanCard.addView(mssvInput)
        val scanBtnRow = UiKit.hRow(ctx)
        scanBtnRow.addView(UiKit.primaryBtn(ctx, "Xác nhận MSSV") {
            val v = mssvInput.text.toString().trim()
            if (v.isEmpty()) UiKit.toast(ctx, "Vui lòng nhập MSSV")
            else {
                submitScan("student-no", v, selectedRoundId)
                mssvInput.setText("")
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        })
        scanBtnRow.addView(UiKit.outlineBtn(ctx, "Quét QR liên tục", UiKit.SKY, UiKit.SKY) {
            host.launchContinuousQrScanner(sId, selectedRoundId, sName, currentRoundLabel()) { count ->
                if (count > 0) {
                    UiKit.toast(ctx, "Đã điểm danh $count lượt qua QR")
                    loadSessionDetail()
                }
            }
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

        // Summary / Raw Logs Card
        val listCard = UiKit.card(ctx)
        val tabRow = UiKit.hRow(ctx)
        val t1 = UiKit.primaryBtn(ctx, "Tổng hợp (${summaryRows.size})") {
            activeTab = "SUMMARY"
            currentPage = 1
            updateTabAndFilterStyles()
            renderSummaryRows()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        }
        val t2 = UiKit.outlineBtn(ctx, "Lượt quét (${rawRecords.size})") {
            activeTab = "LOGS"
            currentPage = 1
            updateTabAndFilterStyles()
            renderSummaryRows()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        tabSummaryBtn = t1
        tabLogsBtn = t2
        tabRow.addView(t1)
        tabRow.addView(t2)
        listCard.addView(tabRow)
        listCard.addView(UiKit.spacer(ctx, 8))

        val searchBox = UiKit.input(ctx, "Tìm nhanh MSSV / Họ tên / Đơn vị...", searchQuery)
        searchBox.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                searchQuery = e?.toString().orEmpty()
                currentPage = 1
                renderSummaryRows()
            }
        })
        listCard.addView(searchBox)

        val fRow = UiKit.hRow(ctx)
        filterRowView = fRow
        if (!isSingle) {
            listOf("ALL" to "Tất cả", "COMPLETE" to "Đủ Vào/Ra", "MISSING" to "Thiếu Ra").forEachIndexed { idx, (k, lbl) ->
                val b = UiKit.outlineBtn(ctx, lbl) {
                    filterMode = k
                    currentPage = 1
                    updateTabAndFilterStyles()
                    renderSummaryRows()
                }.apply {
                    textSize = 11.5f
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                        if (idx < 2) marginEnd = UiKit.dp(ctx, 4)
                    }
                }
                filterBtns[k] = b
                fRow.addView(b)
            }
            listCard.addView(fRow)
            listCard.addView(UiKit.spacer(ctx, 8))
        }

        val sc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        summaryContainer = sc
        listCard.addView(sc)
        rootList.addView(listCard)

        updateTabAndFilterStyles()
        renderSummaryRows()
    }

    private fun stylePillButton(btn: Button, active: Boolean) {
        if (active) {
            btn.background = UiKit.roundedBg(if (UiKit.darkMode) UiKit.SKY else UiKit.NAVY, 10, ctx)
            btn.setTextColor(UiKit.WHITE)
        } else {
            btn.background = UiKit.roundedBg(UiKit.SURFACE, 10, ctx, UiKit.SLATE_200, 1)
            btn.setTextColor(UiKit.ACCENT_TEXT)
        }
    }

    private fun updateTabAndFilterStyles() {
        tabSummaryBtn?.let {
            it.text = "Tổng hợp (${summaryRows.size})"
            stylePillButton(it, activeTab == "SUMMARY")
        }
        tabLogsBtn?.let {
            it.text = "Lượt quét (${rawRecords.size})"
            stylePillButton(it, activeTab == "LOGS")
        }
        val showFilters = activeTab == "SUMMARY" && !isSingleRoundSession(selectedSession)
        filterRowView?.visibility = if (showFilters) View.VISIBLE else View.GONE
        val completeCount = summaryRows.count { it.optStr("status") == "COMPLETED" }
        val missingCount = summaryRows.count { it.optStr("status") == "MISSING_CHECK_OUT" }
        filterBtns["ALL"]?.let {
            it.text = "Tất cả (${summaryRows.size})"
            stylePillButton(it, filterMode == "ALL")
        }
        filterBtns["COMPLETE"]?.let {
            it.text = "Đủ ($completeCount)"
            stylePillButton(it, filterMode == "COMPLETE")
        }
        filterBtns["MISSING"]?.let {
            it.text = "Thiếu Ra ($missingCount)"
            stylePillButton(it, filterMode == "MISSING")
        }
    }

    private fun toggleRoundLock(roundId: String, open: Boolean) {
        val action = if (open) "open" else "close"
        host.api.runAsync {
            val r = host.api.post("/attendance/rounds/$roundId/$action")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                UiKit.toast(ctx, if (r.ok) (if (open) "Đã mở lượt điểm danh" else "Đã khóa lượt điểm danh") else r.message)
                if (r.ok) loadSessions()
            }
        }
    }

    private fun renderKpis() {
        val kc = kpiContainer ?: return
        kc.removeAllViews()
        val st = summaryStats ?: return
        val isSingle = isSingleRoundSession(selectedSession) || st.optStr("sessionMode") == "SINGLE_ROUND"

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

        if (isSingle) {
            kpiPair(
                "SV đã điểm danh", st.optInt("completedCount", st.optInt("totalStudents", 0)), UiKit.EMERALD,
                "Tổng lượt quét", rawRecords.size, UiKit.ACCENT_TEXT
            )
        } else {
            val inCnt = st.optInt("checkedInCount", 0)
            val outCnt = st.optInt("checkedOutCount", 0)
            val doneCnt = st.optInt("completedCount", 0)
            val missCnt = st.optInt("missingCheckOutCount", 0)
            kpiPair("Đầu ca (Vào)", inCnt, UiKit.SLATE_900, "Cuối ca (Ra)", outCnt, UiKit.SLATE_900)
            kpiPair("Đủ Đầu & Cuối ca", doneCnt, UiKit.EMERALD, "Chưa điểm danh ra", missCnt, UiKit.AMBER)
        }
    }

    private fun submitScan(mode: String, value: String, roundIdOverride: String?) {
        val s = selectedSession ?: return
        val sessionId = s.optStr("id")
        val targetRoundId = roundIdOverride ?: selectedRoundId
        val debounceKey = "$mode:$sessionId:${targetRoundId.orEmpty()}:${value.trim().uppercase()}"
        val now = System.currentTimeMillis()
        if (debounceKey == lastScanKey && now - lastScanTime < 2500L) {
            return
        }
        lastScanKey = debounceKey
        lastScanTime = now

        val payload = JSONObject()
            .put("sessionId", sessionId)
            .put("platform", "ANDROID")
            .put("requestId", UUID.randomUUID().toString())
        if (!targetRoundId.isNullOrBlank()) payload.put("roundId", targetRoundId)
        when (mode) {
            "nfc" -> payload.put("uid", value)
            "qr" -> payload.put("qr", value)
            else -> payload.put("studentNo", value)
        }
        host.api.runAsync {
            val res = host.api.post("/scan/$mode", payload)
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                val student = res.json.optJSONObject("student")
                val stuText = if (student != null) {
                    val dept = student.optStr("department")
                    "${student.optStr("fullName")} (${student.optStr("studentNo")})${if (dept.isNotBlank()) " • $dept" else ""}"
                } else ""
                val attStatus = res.json.optJSONObject("attendance")?.optStr("status").orEmpty().uppercase()
                val topStatus = res.json.optStr("status").uppercase()
                val isDuplicate = attStatus == "DUPLICATE" || topStatus == "DUPLICATE"
                val isRfidUpdated = res.json.optBoolean("rfidUpdated", false) ||
                    topStatus in setOf("RFID_REGISTERED", "RFID_REPLACED")

                when {
                    isDuplicate -> {
                        host.vibrate(false)
                        lastScanBanner?.apply {
                            text = "⚠ ${res.message}${if (stuText.isNotEmpty()) "\n$stuText" else ""}"
                            setTextColor(UiKit.AMBER)
                            background = UiKit.roundedBg(UiKit.AMBER_BG, 10, ctx)
                        }
                    }
                    res.ok -> {
                        host.vibrate(true)
                        val rfidNote = if (isRfidUpdated) "\nThẻ RFID: ${UiKit.vnStatus(topStatus)}" else ""
                        lastScanBanner?.apply {
                            text = "✓ ${res.message}${if (stuText.isNotEmpty()) "\n$stuText" else ""}$rfidNote"
                            setTextColor(UiKit.EMERALD)
                            background = UiKit.roundedBg(UiKit.EMERALD_BG, 10, ctx)
                        }
                        loadSessionDetail()
                    }
                    else -> {
                        host.vibrate(false)
                        lastScanBanner?.apply {
                            text = "✗ ${res.message}${if (stuText.isNotEmpty()) "\n$stuText" else ""}"
                            setTextColor(UiKit.ROSE)
                            background = UiKit.roundedBg(UiKit.ROSE_BG, 10, ctx)
                        }
                        if (
                            mode == "nfc" &&
                            res.code == 404 &&
                            topStatus == "NOT_FOUND" &&
                            host.api.session?.canManageStudents == true
                        ) {
                            promptBindNfcCard(value)
                        }
                    }
                }
            }
        }
    }

    private fun promptBindNfcCard(uid: String) {
        if (bindDialogShowing) return
        bindDialogShowing = true
        val input = UiKit.input(ctx, "Nhập MSSV để gán thẻ $uid")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 8), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Thẻ NFC ($uid) chưa gắn với sinh viên nào. Nhập MSSV để gán thẻ và điểm danh luôn:"))
            addView(UiKit.spacer(ctx, 8))
            addView(input)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Gán thẻ NFC mới")
            .setView(box)
            .setPositiveButton("Gán & Điểm danh") { _, _ ->
                val mssv = input.text.toString().trim()
                if (mssv.isNotEmpty()) {
                    val enc = Uri.encode(mssv)
                    host.api.runAsync {
                        val bindRes = host.api.patch("/students/$enc/rfid", JSONObject().put("rfid", uid))
                        host.runOnUiAlive {
                            if (destroyed) return@runOnUiAlive
                            UiKit.toast(ctx, bindRes.message)
                            if (bindRes.ok) {
                                lastScanKey = ""
                                submitScan("nfc", uid, selectedRoundId)
                            }
                        }
                    }
                }
            }
            .setNegativeButton("Đóng", null)
            .create()
        dlg.setOnDismissListener { bindDialogShowing = false }
        dlg.show()
    }

    private fun loadSessionDetail() {
        val s = selectedSession ?: return
        val sId = s.optStr("id")
        host.api.runAsync {
            val rSum = host.api.get("/attendance/sessions/$sId/summary")
            val rRec = host.api.get("/attendance/sessions/$sId/records?limit=200")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                if (rSum.ok) {
                    summaryStats = rSum.json.optJSONObject("stats")
                    val arr = rSum.json.optJSONArray("data") ?: JSONArray()
                    summaryRows = (0 until arr.length()).map { arr.getJSONObject(it) }
                }
                if (rRec.ok) {
                    val arr = rRec.json.optJSONArray("data") ?: JSONArray()
                    rawRecords = (0 until arr.length()).map { arr.getJSONObject(it) }
                }
                updateTabAndFilterStyles()
                renderKpis()
                renderSummaryRows()
            }
        }
    }

    private fun deleteRecord(recordId: String, label: String) {
        UiKit.confirm(ctx, "Xóa lượt điểm danh", "Xóa bản ghi điểm danh của $label?") {
            host.api.runAsync {
                val r = host.api.delete("/attendance/records/$recordId")
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    UiKit.toast(ctx, r.message)
                    if (r.ok) loadSessionDetail()
                }
            }
        }
    }

    private fun deleteSummaryRowChoice(fullName: String, checkInId: String, checkOutId: String) {
        if (checkInId.isNotBlank() && checkOutId.isNotBlank()) {
            val options = arrayOf(
                "Xóa lượt Ra (Check-out)",
                "Xóa lượt Vào (Check-in)",
                "Xóa cả Vào & Ra"
            )
            UiKit.dialogBuilder(ctx)
                .setTitle("Xóa điểm danh: $fullName")
                .setItems(options) { _, idx ->
                    when (idx) {
                        0 -> deleteRecord(checkOutId, "$fullName (lượt Ra)")
                        1 -> deleteRecord(checkInId, "$fullName (lượt Vào)")
                        2 -> {
                            UiKit.confirm(ctx, "Xóa cả Vào & Ra", "Xóa toàn bộ lượt điểm danh Vào & Ra của $fullName?") {
                                host.api.runAsync {
                                    val r1 = host.api.delete("/attendance/records/$checkOutId")
                                    val r2 = host.api.delete("/attendance/records/$checkInId")
                                    host.runOnUiAlive {
                                        if (destroyed) return@runOnUiAlive
                                        UiKit.toast(ctx, if (r1.ok && r2.ok) "Đã xóa cả Vào & Ra" else r1.message)
                                        loadSessionDetail()
                                    }
                                }
                            }
                        }
                    }
                }
                .setNegativeButton("Hủy", null)
                .show()
        } else {
            val id = checkOutId.ifBlank { checkInId }
            if (id.isNotBlank()) deleteRecord(id, fullName)
        }
    }

    private fun renderPager(sc: LinearLayout, totalPages: Int) {
        if (totalPages <= 1) return
        val navRow = UiKit.hRow(ctx)
        navRow.addView(UiKit.outlineBtn(ctx, "← Trước") {
            if (currentPage > 1) {
                currentPage--
                renderSummaryRows()
            }
        })
        navRow.addView(UiKit.mutedText(ctx, "$currentPage / $totalPages").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            textAlignment = View.TEXT_ALIGNMENT_CENTER
        })
        navRow.addView(UiKit.outlineBtn(ctx, "Sau →") {
            if (currentPage < totalPages) {
                currentPage++
                renderSummaryRows()
            }
        })
        sc.addView(navRow)
    }

    private fun renderSummaryRows() {
        val sc = summaryContainer ?: return
        sc.removeAllViews()
        val q = searchQuery.trim().lowercase()
        val pageSize = 15

        if (activeTab == "LOGS") {
            val filtered = rawRecords.filter { r ->
                val stu = r.optJSONObject("student")
                val nm = stu?.optStr("fullName").orEmpty().lowercase()
                val no = stu?.optStr("studentNo").orEmpty().lowercase()
                q.isEmpty() || nm.contains(q) || no.contains(q)
            }
            if (filtered.isEmpty()) {
                sc.addView(UiKit.mutedText(ctx, "Chưa có lượt quét nào."))
                return
            }
            val totalPages = maxOf(1, (filtered.size + pageSize - 1) / pageSize)
            if (currentPage > totalPages) currentPage = totalPages
            val start = (currentPage - 1) * pageSize
            val pageItems = filtered.subList(start, minOf(filtered.size, start + pageSize))

            sc.addView(UiKit.mutedText(ctx, "Hiển thị ${start + 1}–${start + pageItems.size} / ${filtered.size} lượt quét"))
            sc.addView(UiKit.spacer(ctx, 6))

            for ((idx, r) in pageItems.withIndex()) {
                val stu = r.optJSONObject("student")
                val rd = r.optJSONObject("round")
                val box = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                    setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
                }
                val top = UiKit.hRow(ctx)
                top.addView(UiKit.titleText(ctx, "${start + idx + 1}. ${stu?.optStr("fullName") ?: "—"}", 13f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                if (host.api.session?.isRealAdmin == true) {
                    top.addView(UiKit.dangerBtn(ctx, "Xóa") {
                        deleteRecord(r.optStr("id"), stu?.optStr("fullName") ?: "")
                    })
                }
                box.addView(top)
                box.addView(
                    UiKit.mutedText(
                        ctx,
                        "${stu?.optStr("studentNo") ?: "—"} • ${rd?.optStr("roundName") ?: ""} • ${UiKit.formatDateTimeVN(r.optStr("attendanceTime"))} • ${UiKit.vnStatus(r.optStr("scanType"))}",
                        11.5f
                    )
                )
                sc.addView(box)
            }
            renderPager(sc, totalPages)
            return
        }

        val isSingle = isSingleRoundSession(selectedSession)
        val sessionOpen = selectedSession?.optStr("status") == "OPEN"
        val checkInRoundId = findRoundIdByType("CHECK_IN")
        val checkOutRoundId = findRoundIdByType("CHECK_OUT")

        val filtered = summaryRows.filter { row ->
            val st = row.optStr("status")
            val matchFilter = if (isSingle) true else when (filterMode) {
                "COMPLETE" -> st == "COMPLETED"
                "MISSING" -> st == "MISSING_CHECK_OUT"
                else -> true
            }
            val fullName = row.optStr("fullName")
            val studentNo = row.optStr("studentNo")
            val dept = row.optStr("department")
            matchFilter && (q.isEmpty() || fullName.lowercase().contains(q) || studentNo.lowercase().contains(q) || dept.lowercase().contains(q))
        }

        if (filtered.isEmpty()) {
            sc.addView(UiKit.mutedText(ctx, "Chưa có sinh viên nào phù hợp."))
            return
        }

        val totalPages = maxOf(1, (filtered.size + pageSize - 1) / pageSize)
        if (currentPage > totalPages) currentPage = totalPages
        val start = (currentPage - 1) * pageSize
        val pageItems = filtered.subList(start, minOf(filtered.size, start + pageSize))

        sc.addView(UiKit.mutedText(ctx, "Hiển thị ${start + 1}–${start + pageItems.size} / ${filtered.size} sinh viên"))
        sc.addView(UiKit.spacer(ctx, 6))

        for ((idx, row) in pageItems.withIndex()) {
            val fullName = row.optStr("fullName")
            val studentNo = row.optStr("studentNo")
            val inTime = UiKit.formatTimeVN(row.optStr("checkInTime"))
            val outTime = UiKit.formatTimeVN(row.optStr("checkOutTime"))
            val dur = if (row.isNull("durationMinutes")) "" else " (${row.optInt("durationMinutes")}p)"
            val complete = row.optStr("status") == "COMPLETED"
            val inId = row.optStr("checkInRecordId")
            val outId = row.optStr("checkOutRecordId")

            val itemBox = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
            }
            // Line 1: Index + Name + Status Badge
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "${start + idx + 1}. $fullName", 13f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val badgeText = when {
                isSingle -> "Đã điểm danh"
                complete -> "Đủ Vào & Ra$dur"
                inId.isNotBlank() -> "Thiếu Ra"
                else -> "Thiếu Vào"
            }
            top.addView(
                UiKit.badge(
                    ctx,
                    badgeText,
                    if (isSingle || complete) UiKit.EMERALD_BG else UiKit.AMBER_BG,
                    if (isSingle || complete) UiKit.EMERALD else UiKit.AMBER
                )
            )
            itemBox.addView(top)

            // Line 2: MSSV + Timestamps + Quick Actions
            val bot = UiKit.hRow(ctx)
            val timeSummary = if (isSingle) "$studentNo • Lúc $inTime" else "$studentNo • Vào $inTime | Ra $outTime"
            bot.addView(UiKit.mutedText(ctx, timeSummary, 11.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            if (!isSingle && sessionOpen && inId.isNotBlank() && outId.isBlank() && !checkOutRoundId.isNullOrBlank()) {
                bot.addView(UiKit.outlineBtn(ctx, "Ra", UiKit.EMERALD, UiKit.EMERALD) {
                    submitScan("student-no", studentNo, checkOutRoundId)
                }.apply {
                    textSize = 11f
                    setPadding(UiKit.dp(ctx, 9), UiKit.dp(ctx, 4), UiKit.dp(ctx, 9), UiKit.dp(ctx, 4))
                    minHeight = UiKit.dp(ctx, 30)
                    minimumHeight = UiKit.dp(ctx, 30)
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 4) }
                })
            } else if (!isSingle && sessionOpen && inId.isBlank() && !checkInRoundId.isNullOrBlank()) {
                bot.addView(UiKit.outlineBtn(ctx, "Vào", UiKit.SKY, UiKit.SKY) {
                    submitScan("student-no", studentNo, checkInRoundId)
                }.apply {
                    textSize = 11f
                    setPadding(UiKit.dp(ctx, 9), UiKit.dp(ctx, 4), UiKit.dp(ctx, 9), UiKit.dp(ctx, 4))
                    minHeight = UiKit.dp(ctx, 30)
                    minimumHeight = UiKit.dp(ctx, 30)
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 4) }
                })
            }
            if (host.api.session?.isRealAdmin == true && (inId.isNotBlank() || outId.isNotBlank())) {
                bot.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    deleteSummaryRowChoice(fullName, inId, outId)
                }.apply {
                    textSize = 11f
                    setPadding(UiKit.dp(ctx, 9), UiKit.dp(ctx, 4), UiKit.dp(ctx, 9), UiKit.dp(ctx, 4))
                    minHeight = UiKit.dp(ctx, 30)
                    minimumHeight = UiKit.dp(ctx, 30)
                })
            }
            itemBox.addView(bot)
            sc.addView(itemBox)
        }

        renderPager(sc, totalPages)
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
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Chọn buổi điểm danh (${sessions.size})")
            .setView(wrapper)
            .setNegativeButton("Đóng", null)
            .create()

        fun populate(q: String) {
            listLayout.removeAllViews()
            val norm = q.trim().lowercase()
            val matches = sessions.filter { norm.isEmpty() || it.optStr("name").lowercase().contains(norm) }
            if (matches.isEmpty()) {
                listLayout.addView(UiKit.mutedText(ctx, "Không tìm thấy buổi phù hợp."))
                return
            }
            matches.forEach { item ->
                val cnt = item.optJSONObject("_count")?.optInt("attendanceRecords", 0) ?: 0
                val b = UiKit.outlineBtn(ctx, "${item.optStr("name")} • ${UiKit.vnStatus(item.optStr("status"))} ($cnt)") {
                    selectedSession = item
                    currentPage = 1
                    syncDefaultRound()
                    syncKeepAlive()
                    dlg.dismiss()
                    render()
                    loadSessionDetail()
                }
                b.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = UiKit.dp(ctx, 6)
                }
                listLayout.addView(b)
            }
        }
        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) { populate(e?.toString().orEmpty()) }
        })
        populate("")
        dlg.show()
    }

    private fun showCreateSessionDialog() {
        val nameIn = UiKit.input(ctx, "Tên buổi điểm danh *")
        val locIn = UiKit.input(ctx, "Địa điểm (tùy chọn)")
        val twoRound = UiKit.checkBox(ctx, "Chế độ 2 lượt (Đầu ca & Cuối ca)", true)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
            addView(locIn)
            addView(twoRound)
        }
        UiKit.dialogBuilder(ctx)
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
                    host.runOnUiAlive {
                        if (destroyed) return@runOnUiAlive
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
