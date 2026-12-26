package vn.edu.hcmue.attendance

import android.graphics.Typeface
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.Editable
import android.text.TextUtils
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.PopupMenu
import androidx.lifecycle.Lifecycle
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.util.Collections
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

private data class SummaryRow(
    val fullName: String,
    val studentNo: String,
    val department: String,
    val checkInTime: String,
    val checkOutTime: String,
    val durationMinutes: Int?,
    val status: String,
    val checkInRecordId: String,
    val checkOutRecordId: String,
    val approvedVolunteer: Boolean,
    val searchKey: String,
)

private data class RawRecordRow(
    val id: String,
    val fullName: String,
    val studentNo: String,
    val roundName: String,
    val attendanceTime: String,
    val scanType: String,
)

private data class BannerState(
    val title: String,
    val subtitle: String,
    val tone: String, // NEUTRAL | LOADING | EMERALD | SKY | AMBER | ROSE
)

private data class BannerColors(val bg: Int, val border: Int, val titleCol: Int, val subCol: Int)

private data class RoundRowHolder(
    val roundId: String,
    val roundLabel: String,
    val isOpen: Boolean,
    val container: LinearLayout,
    val titleTv: TextView,
    val statusTv: TextView,
)

class AttendanceScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.ctx
    private val uiHandler = Handler(Looper.getMainLooper())

    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootList: LinearLayout

    private var sessions = mutableListOf<JSONObject>()
    private var selectedSession: JSONObject? = null
    private var selectedRoundId: String? = null
    private var lastLoadError: String? = null

    private var nfcStatusChip: TextView? = null
    private var bannerBox: LinearLayout? = null
    private var bannerTitleTv: TextView? = null
    private var bannerStatusTv: TextView? = null
    private var summaryContainer: LinearLayout? = null
    private var kpiContainer: LinearLayout? = null
    private var tabSummaryBtn: Button? = null
    private var tabLogsBtn: Button? = null
    private var filterRowView: LinearLayout? = null
    private var approveVolBtn: Button? = null
    private val filterBtns = mutableMapOf<String, Button>()
    private val roundHolders = mutableListOf<RoundRowHolder>()

    private var activeTab = "SUMMARY" // SUMMARY | LOGS
    private var filterMode = "ALL" // ALL | COMPLETE | MISSING
    private var searchQuery = ""
    private var summaryRows = listOf<SummaryRow>()
    private var rawRecords = listOf<RawRecordRow>()
    private var rawRecordsTotal = 0
    private var summaryStats: JSONObject? = null
    private var currentPage = 1
    private var logsPage = 1
    private var logsTotalPages = 1
    private var logsLoading = false

    private var bannerState = BannerState(
        title = "Sẵn sàng điểm danh",
        subtitle = "Chạm thẻ NFC, quét mã QR liên tục hoặc nhập MSSV.",
        tone = "NEUTRAL"
    )

    private val sessionsSeq = AtomicLong(0)
    private val detailSeq = AtomicLong(0)
    private val logsSeq = AtomicLong(0)
    private val scanSeq = AtomicLong(0)
    private val approvingVolunteer = AtomicBoolean(false)

    private val scanCooldownLock = Any()
    private val recentScans = object : LinkedHashMap<String, Long>(64, 0.75f, false) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Long>?): Boolean = size > 64
    }
    private val inFlightKeys = Collections.synchronizedSet(mutableSetOf<String>())

    private val activeDialogs = mutableListOf<AlertDialog>()
    private var activePopup: PopupMenu? = null
    @Volatile
    private var bindDialogShowing = false
    @Volatile
    private var destroyed = false

    private var searchDebounceRunnable: Runnable? = null
    private var detailRefreshRunnable: Runnable? = null

    override fun buildView(): View {
        activeTab = host.api.lastActiveTab

        swipe = SwipeRefreshLayout(ctx)
        UiKit.styleSwipeRefresh(swipe)
        val scroll = ScrollView(ctx).apply {
            setBackgroundColor(UiKit.BG)
            clipToPadding = false
        }
        rootList = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(rootList)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { loadSessions() }

        host.setNfcHandler { uid ->
            if (destroyed) return@setNfcHandler
            if (bindDialogShowing) {
                host.toast("Đang mở hộp thoại gán thẻ — vui lòng hoàn tất hoặc đóng trước khi quét thẻ khác")
                return@setNfcHandler
            }
            if (selectedSession == null) {
                host.toast("Vui lòng chọn buổi điểm danh trước khi chạm thẻ NFC")
            } else {
                submitScan("nfc", uid, selectedRoundId, showToastOnResult = false)
            }
        }

        loadSessions()
        return swipe
    }

    override fun onResume() {
        if (destroyed) return
        updateNfcStatusChip()
        syncKeepAlive()
    }

    override fun onPause() {
        try {
            ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Exception) {
        }
    }

    override fun onNfcStatusChanged() {
        if (destroyed) return
        updateNfcStatusChip()
    }

    override fun onQrScannerResult(count: Int) {
        if (destroyed) return
        if (count > 0) {
            host.toast("Đã điểm danh $count lượt qua mã QR")
        }
        scheduleDetailRefresh(immediate = true)
    }

    override fun onDestroy() {
        destroyed = true
        uiHandler.removeCallbacksAndMessages(null)
        dismissTrackedDialogs()
        host.setNfcHandler(null)
        if (!ctx.isChangingConfigurations) {
            KeepAliveService.stop(ctx)
        }
        try {
            ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Exception) {
        }
    }

    private fun trackDialog(dlg: AlertDialog, extraDismiss: (() -> Unit)? = null) {
        activeDialogs.add(dlg)
        dlg.setOnDismissListener {
            activeDialogs.remove(dlg)
            extraDismiss?.invoke()
        }
    }

    private fun dismissTrackedDialogs() {
        try {
            activePopup?.dismiss()
        } catch (_: Exception) {
        }
        activePopup = null
        val snapshot = activeDialogs.toList()
        activeDialogs.clear()
        for (d in snapshot) {
            try {
                if (d.isShowing) d.dismiss()
            } catch (_: Exception) {
            }
        }
        bindDialogShowing = false
    }

    private fun syncKeepAlive() {
        if (destroyed) return
        val isOpen = selectedSession?.optStr("status") == "OPEN"
        val isStarted = ctx.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        val isResumed = ctx.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
        if (isOpen && isStarted) {
            KeepAliveService.start(ctx)
        } else if (!isOpen) {
            KeepAliveService.stop(ctx)
        }
        try {
            if (isOpen && isResumed) {
                ctx.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        } catch (_: Exception) {
        }
    }

    private fun isSingleRoundSession(s: JSONObject?): Boolean {
        if (s == null) return false
        val t = s.optStr("sessionType").uppercase(Locale.ROOT)
        if (t == "SINGLE_ROUND" || t == "FREE") return true
        if (t == "CHECK_IN_OUT") return false
        val rounds = s.optJSONArray("rounds")
        return rounds != null && rounds.length() <= 1
    }

    private fun resetSessionDetailState() {
        detailSeq.incrementAndGet()
        logsSeq.incrementAndGet()
        scanSeq.incrementAndGet()
        detailRefreshRunnable?.let { uiHandler.removeCallbacks(it) }
        detailRefreshRunnable = null
        summaryRows = emptyList()
        rawRecords = emptyList()
        rawRecordsTotal = 0
        summaryStats = null
        currentPage = 1
        logsPage = 1
        logsTotalPages = 1
        logsLoading = false
        bannerState = BannerState(
            title = "Sẵn sàng điểm danh",
            subtitle = "Chạm thẻ NFC, quét mã QR liên tục hoặc nhập MSSV.",
            tone = "NEUTRAL"
        )
    }

    private fun scheduleDetailRefresh(immediate: Boolean = false) {
        if (destroyed || selectedSession == null) return
        detailRefreshRunnable?.let { uiHandler.removeCallbacks(it) }
        if (immediate) {
            detailRefreshRunnable = null
            loadSessionDetail()
        } else {
            val r = Runnable {
                detailRefreshRunnable = null
                if (!destroyed && selectedSession != null) {
                    loadSessionDetail()
                }
            }
            detailRefreshRunnable = r
            uiHandler.postDelayed(r, 1200L)
        }
    }

    private fun loadSessions() {
        val seq = sessionsSeq.incrementAndGet()
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/attendance/sessions")
            val parsed = if (res.ok) {
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                (0 until arr.length()).map { arr.getJSONObject(it) }
            } else emptyList()
            host.runOnUiAlive {
                if (destroyed || seq != sessionsSeq.get()) return@runOnUiAlive
                swipe.isRefreshing = false
                if (!res.ok) {
                    lastLoadError = res.message
                    host.toast(res.message)
                    if (sessions.isEmpty()) render()
                    return@runOnUiAlive
                }
                lastLoadError = null
                val prevId = selectedSession?.optStr("id")?.ifBlank { null }
                sessions.clear()
                sessions.addAll(parsed)
                val preferredId = prevId ?: host.api.lastSelectedSessionId
                selectedSession = if (!preferredId.isNullOrBlank()) {
                    sessions.firstOrNull { it.optStr("id") == preferredId }
                        ?: sessions.firstOrNull { it.optStr("status") == "OPEN" }
                        ?: sessions.firstOrNull()
                } else {
                    sessions.firstOrNull { it.optStr("status") == "OPEN" } ?: sessions.firstOrNull()
                }
                val newId = selectedSession?.optStr("id")?.ifBlank { null }
                host.api.lastSelectedSessionId = newId
                if (newId != prevId) {
                    resetSessionDetailState()
                }
                syncDefaultRound()
                syncKeepAlive()
                render()
                if (selectedSession != null) loadSessionDetail()
            }
        }
    }

    private fun syncDefaultRound() {
        val s = selectedSession ?: run {
            selectedRoundId = null
            host.api.lastSelectedRoundId = null
            return
        }
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() == 0) {
            selectedRoundId = null
            host.api.lastSelectedRoundId = null
            return
        }
        val candidate = selectedRoundId ?: host.api.lastSelectedRoundId
        val valid = !candidate.isNullOrBlank() &&
            (0 until rounds.length()).any { rounds.getJSONObject(it).optStr("id") == candidate }
        if (valid) {
            selectedRoundId = candidate
        } else {
            val openIdx = (0 until rounds.length()).firstOrNull { rounds.getJSONObject(it).optStr("status") == "OPEN" } ?: 0
            selectedRoundId = rounds.getJSONObject(openIdx).optStr("id")
        }
        host.api.lastSelectedRoundId = selectedRoundId
    }

    private fun findRoundByType(type: String): JSONObject? {
        val rounds = selectedSession?.optJSONArray("rounds") ?: return null
        for (i in 0 until rounds.length()) {
            val r = rounds.getJSONObject(i)
            val rt = r.optStr("roundType").uppercase(Locale.ROOT)
            val num = r.optInt("roundNumber", 0)
            if (type == "CHECK_IN" && (rt == "CHECK_IN" || ((rt.isEmpty() || rt == "STANDARD") && num == 1))) return r
            if (type == "CHECK_OUT" && (rt == "CHECK_OUT" || ((rt.isEmpty() || rt == "STANDARD") && num == 2))) return r
        }
        return null
    }

    private fun isRoundOpen(roundId: String?): Boolean {
        val rounds = selectedSession?.optJSONArray("rounds") ?: return true
        if (rounds.length() == 0) return true
        if (roundId.isNullOrBlank()) return (0 until rounds.length()).any { rounds.getJSONObject(it).optStr("status") == "OPEN" }
        for (i in 0 until rounds.length()) {
            val r = rounds.getJSONObject(i)
            if (r.optStr("id") == roundId) return r.optStr("status", "OPEN") == "OPEN"
        }
        return true
    }

    private fun currentRoundLabel(): String {
        val rounds = selectedSession?.optJSONArray("rounds") ?: return ""
        for (i in 0 until rounds.length()) {
            val r = rounds.getJSONObject(i)
            if (r.optStr("id") == selectedRoundId) {
                return formatRoundLabel(r)
            }
        }
        return ""
    }

    private fun formatRoundLabel(r: JSONObject): String {
        return r.optStr("roundName").ifBlank {
            when (r.optStr("roundType").uppercase(Locale.ROOT)) {
                "CHECK_OUT" -> "Cuối ca (Ra)"
                "CHECK_IN" -> "Đầu ca (Vào)"
                else -> "Điểm danh (1 lượt)"
            }
        }
    }

    private fun updateNfcStatusChip() {
        val chip = nfcStatusChip ?: return
        chip.gravity = Gravity.CENTER
        when (host.nfcStatus()) {
            NfcStatus.READY -> {
                chip.text = "NFC sẵn sàng"
                chip.setTextColor(UiKit.EMERALD)
                chip.background = UiKit.roundedBg(UiKit.EMERALD_BG, 99, ctx)
                chip.minHeight = 0
                chip.isClickable = false
                chip.setOnClickListener(null)
            }
            NfcStatus.DISABLED -> {
                chip.text = "NFC tắt • Bật"
                chip.setTextColor(UiKit.AMBER)
                chip.background = UiKit.roundedBg(UiKit.AMBER_BG, 99, ctx, UiKit.AMBER, 1)
                chip.minHeight = UiKit.dp(ctx, 40)
                chip.isClickable = true
                chip.setOnClickListener { host.openNfcSettings() }
            }
            NfcStatus.UNSUPPORTED -> {
                chip.text = "Không có NFC"
                chip.setTextColor(UiKit.SLATE_500)
                chip.background = UiKit.roundedBg(UiKit.SLATE_100, 99, ctx)
                chip.minHeight = 0
                chip.isClickable = false
                chip.setOnClickListener(null)
            }
        }
    }

    private fun applyBannerState() {
        val box = bannerBox ?: return
        val titleTv = bannerTitleTv ?: return
        val statusTv = bannerStatusTv ?: return
        val (bg, border, titleCol, subCol) = when (bannerState.tone) {
            "EMERALD" -> BannerColors(UiKit.EMERALD_BG, UiKit.EMERALD, UiKit.EMERALD, UiKit.SLATE_900)
            "SKY" -> BannerColors(UiKit.SKY_BG, UiKit.SKY, UiKit.SKY_TEXT, UiKit.SLATE_900)
            "AMBER" -> BannerColors(UiKit.AMBER_BG, UiKit.AMBER, UiKit.AMBER, UiKit.SLATE_900)
            "ROSE" -> BannerColors(UiKit.ROSE_BG, UiKit.ROSE, UiKit.ROSE, UiKit.SLATE_900)
            "LOADING" -> BannerColors(UiKit.SKY_BG, UiKit.SKY_BORDER, UiKit.SKY_TEXT, UiKit.SLATE_700)
            else -> BannerColors(UiKit.SLATE_100, UiKit.SLATE_200, UiKit.SLATE_900, UiKit.SLATE_700)
        }
        box.background = UiKit.roundedBg(bg, 12, ctx, border, if (bannerState.tone == "NEUTRAL") 1 else 2)
        titleTv.text = bannerState.title
        titleTv.setTextColor(titleCol)
        statusTv.text = bannerState.subtitle
        statusTv.setTextColor(subCol)
        statusTv.visibility = if (bannerState.subtitle.isNotBlank()) View.VISIBLE else View.GONE
    }

    private fun updateRoundSelectorUi() {
        for (h in roundHolders) {
            val active = h.roundId == selectedRoundId
            h.container.background = UiKit.roundedBg(
                if (active) UiKit.SKY_BG else UiKit.BG,
                10,
                ctx,
                if (active) UiKit.SKY else UiKit.SLATE_200,
                if (active) 2 else 1
            )
            h.titleTv.text = "${if (active) "● " else ""}${h.roundLabel}"
            h.titleTv.setTextColor(if (active) UiKit.ACCENT_TEXT else UiKit.SLATE_900)
            h.statusTv.text = if (h.isOpen) "Đang mở quét" else "Đã khóa lượt"
        }
    }

    private fun render() {
        rootList.removeAllViews()
        filterBtns.clear()
        roundHolders.clear()
        approveVolBtn = null

        // Offline / Cold-start Error Card with Retry
        if (sessions.isEmpty() && !lastLoadError.isNullOrBlank()) {
            val errCard = UiKit.card(ctx, 18)
            errCard.addView(UiKit.titleText(ctx, "Không thể tải danh sách buổi điểm danh", 15.5f, UiKit.ROSE))
            errCard.addView(UiKit.spacer(ctx, 6))
            errCard.addView(UiKit.bodyText(ctx, lastLoadError!!, 13f))
            errCard.addView(UiKit.spacer(ctx, 12))
            errCard.addView(UiKit.primaryBtn(ctx, "Thử lại") { loadSessions() }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
            rootList.addView(errCard)
            return
        }

        val s = selectedSession
        if (s == null) {
            val emptyCard = UiKit.card(ctx, 18)
            emptyCard.addView(UiKit.titleText(ctx, "Buổi điểm danh", 16f))
            emptyCard.addView(UiKit.spacer(ctx, 6))
            emptyCard.addView(UiKit.mutedText(ctx, "Chưa có buổi điểm danh nào. Bấm nút bên dưới để tạo buổi mới."))
            emptyCard.addView(UiKit.spacer(ctx, 12))
            emptyCard.addView(UiKit.primaryBtn(ctx, "+ Tạo buổi điểm danh") { showCreateSessionDialog() }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
            rootList.addView(emptyCard)
            return
        }

        val sId = s.optStr("id")
        val sName = s.optStr("name")
        val sStatus = s.optStr("status")
        val sType = s.optStr("sessionType")
        val actId = s.optStr("activityId")
        val actName = s.optJSONObject("activity")?.optStr("name").orEmpty()
        val isSingle = isSingleRoundSession(s)
        val sess = host.api.session

        // 1. COMPACT SESSION HEADER STRIP
        val sessionCard = UiKit.card(ctx, 12)
        val headerRow = UiKit.hRow(ctx)
        headerRow.addView(UiKit.titleText(ctx, sName, 15f, UiKit.ACCENT_TEXT).apply {
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 8)
            }
        })
        headerRow.addView(UiKit.outlineBtn(ctx, "Chọn (${sessions.size})") { showSessionPicker() }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 4)
            }
        })
        val rippleRes = UiKit.rippleBorderlessRes(ctx)
        val moreBtn = TextView(ctx).apply {
            text = "⋯"
            textSize = 22f
            gravity = Gravity.CENTER
            contentDescription = "Tùy chọn buổi điểm danh"
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.ACCENT_TEXT)
            if (rippleRes != 0) setBackgroundResource(rippleRes)
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 44), UiKit.dp(ctx, 44))
            setOnClickListener { anchor -> showSessionOverflowMenu(anchor, s) }
        }
        headerRow.addView(moreBtn)
        sessionCard.addView(headerRow)

        val metaParts = listOf(
            if (actName.isNotBlank()) "Hoạt động: $actName" else "",
            s.optStr("location").takeIf { it.isNotBlank() }?.let { "Địa điểm: $it" }.orEmpty()
        ).filter { it.isNotBlank() }
        if (metaParts.isNotEmpty()) {
            sessionCard.addView(UiKit.mutedText(ctx, metaParts.joinToString(" • "), 12f).apply {
                setPadding(0, UiKit.dp(ctx, 2), 0, 0)
            })
        }
        sessionCard.addView(UiKit.spacer(ctx, 6))

        val badgeRow = UiKit.hRow(ctx)
        badgeRow.addView(UiKit.badge(ctx, UiKit.vnStatus(sType), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
        badgeRow.addView(View(ctx).apply { layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 6), 1) })
        badgeRow.addView(
            UiKit.badge(
                ctx,
                UiKit.vnStatus(sStatus),
                if (sStatus == "OPEN") UiKit.EMERALD_BG else UiKit.SLATE_100,
                if (sStatus == "OPEN") UiKit.EMERALD else UiKit.SLATE_700
            )
        )
        if (s.optBoolean("requireRegistration", false)) {
            badgeRow.addView(View(ctx).apply { layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 6), 1) })
            badgeRow.addView(UiKit.badge(ctx, "Cần đăng ký", UiKit.AMBER_BG, UiKit.AMBER))
        }
        sessionCard.addView(badgeRow)

        if (actId.isNotBlank() && sess != null && sess.isRealAdmin && sess.canManageVolunteer) {
            sessionCard.addView(UiKit.spacer(ctx, 8))
            val volBtn = UiKit.primaryBtn(ctx, "✓ Duyệt & cộng ngày tình nguyện") {
                promptApproveVolunteer(sId)
            }.apply {
                background = UiKit.roundedBg(UiKit.EMERALD_SOLID, 10, ctx)
                setTextColor(UiKit.WHITE)
                isEnabled = !approvingVolunteer.get()
                alpha = if (isEnabled) 1f else 0.6f
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            }
            approveVolBtn = volBtn
            sessionCard.addView(volBtn)
        }
        rootList.addView(sessionCard)

        // 2. COMPACT ROUND SELECTOR STRIP (in-place updates on tap!)
        val rounds = s.optJSONArray("rounds") ?: JSONArray()
        if (rounds.length() > 0) {
            val roundCard = UiKit.card(ctx, 12)
            roundCard.addView(
                UiKit.titleText(
                    ctx,
                    if (rounds.length() > 1) "Lượt điểm danh (chạm để chọn)" else "Lượt điểm danh",
                    13.5f
                )
            )
            roundCard.addView(UiKit.spacer(ctx, 6))
            for (i in 0 until rounds.length()) {
                val r = rounds.getJSONObject(i)
                val rId = r.optStr("id")
                val rOpen = r.optStr("status", "OPEN") == "OPEN"
                val rLabel = formatRoundLabel(r)
                val rBox = LinearLayout(ctx).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                    setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 8), UiKit.dp(ctx, 8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        if (i < rounds.length() - 1) bottomMargin = UiKit.dp(ctx, 6)
                    }
                    setOnClickListener {
                        if (selectedRoundId != rId) {
                            selectedRoundId = rId
                            host.api.lastSelectedRoundId = rId
                            updateRoundSelectorUi()
                        }
                    }
                }
                val left = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = UiKit.dp(ctx, 8)
                    }
                }
                val rTitleTv = UiKit.titleText(ctx, rLabel, 13f)
                val rStatusTv = UiKit.mutedText(ctx, if (rOpen) "Đang mở quét" else "Đã khóa lượt", 11.5f)
                left.addView(rTitleTv)
                left.addView(rStatusTv)
                rBox.addView(left)

                val lockBtn = if (rOpen) {
                    UiKit.outlineBtn(ctx, "Khóa", UiKit.AMBER, UiKit.AMBER) {
                        val confirmDlg = UiKit.confirm(
                            ctx,
                            "Khóa lượt điểm danh",
                            "Khóa lượt \"$rLabel\"? Sinh viên sẽ không thể điểm danh vào lượt này cho đến khi mở lại."
                        ) {
                            toggleRoundLock(rId, false)
                        }
                        trackDialog(confirmDlg)
                    }
                } else {
                    UiKit.outlineBtn(ctx, "Mở", UiKit.EMERALD, UiKit.EMERALD) {
                        toggleRoundLock(rId, true)
                    }
                }
                rBox.addView(lockBtn)
                roundCard.addView(rBox)
                roundHolders.add(RoundRowHolder(rId, rLabel, rOpen, rBox, rTitleTv, rStatusTv))
            }
            updateRoundSelectorUi()
            rootList.addView(roundCard)
        }

        // 3. HERO SCAN CARD (ABOVE THE FOLD!)
        val scanCard = UiKit.card(ctx, 14)
        val scanHeader = UiKit.hRow(ctx)
        scanHeader.addView(UiKit.titleText(ctx, "Quét điểm danh", 14.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        val chip = UiKit.badge(ctx, "NFC sẵn sàng", UiKit.EMERALD_BG, UiKit.EMERALD)
        nfcStatusChip = chip
        updateNfcStatusChip()
        scanHeader.addView(chip)
        scanCard.addView(scanHeader)
        scanCard.addView(UiKit.spacer(ctx, 8))

        // Structured 2-tier live scan result banner (MATCH_PARENT width)
        val bBox = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 12), UiKit.dp(ctx, 10), UiKit.dp(ctx, 12), UiKit.dp(ctx, 10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(ctx, 10) }
        }
        val bTitle = UiKit.titleText(ctx, "", 17f)
        val bSub = UiKit.bodyText(ctx, "", 13f).apply {
            setPadding(0, UiKit.dp(ctx, 3), 0, 0)
        }
        bBox.addView(bTitle)
        bBox.addView(bSub)
        bannerBox = bBox
        bannerTitleTv = bTitle
        bannerStatusTv = bSub
        applyBannerState()
        scanCard.addView(bBox)

        // Full-width 48dp primary QR button
        scanCard.addView(UiKit.primaryBtn(ctx, "Quét mã QR liên tục") {
            host.launchContinuousQrScanner(sId, selectedRoundId, sName, currentRoundLabel()) { count ->
                onQrScannerResult(count)
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(ctx, 10) }
        })

        // Inline unified MSSV / Staff Code / QR / NFC input row
        val mssvRow = UiKit.hRow(ctx)
        val mssvInput = UiKit.input(ctx, "Nhập MSSV / Mã CB / QR...").apply {
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_DONE
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 8)
            }
        }
        fun submitManualMssv() {
            val v = mssvInput.text.toString().trim()
            if (v.isEmpty()) {
                host.toast("Vui lòng nhập MSSV / Mã CB")
            } else {
                submitScan("auto", v, selectedRoundId, showToastOnResult = false)
                mssvInput.setText("")
            }
        }
        mssvInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                submitManualMssv()
                true
            } else {
                false
            }
        }
        mssvRow.addView(mssvInput)
        mssvRow.addView(UiKit.outlineBtn(ctx, "Xác nhận", UiKit.SKY_TEXT, UiKit.SKY) {
            submitManualMssv()
        }.apply {
            minHeight = UiKit.dp(ctx, 48)
            minimumHeight = UiKit.dp(ctx, 48)
        })
        scanCard.addView(mssvRow)
        rootList.addView(scanCard)

        // 4. COMPACT KPI STRIP
        val kc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        kpiContainer = kc
        rootList.addView(kc)
        renderKpis()

        // 5. SUMMARY / RAW LOGS CARD
        val listCard = UiKit.card(ctx, 12)
        val tabRow = UiKit.hRow(ctx)
        val t1 = UiKit.outlineBtn(ctx, "Tổng hợp (${summaryRows.size})") {
            if (activeTab != "SUMMARY") {
                activeTab = "SUMMARY"
                host.api.lastActiveTab = activeTab
                currentPage = 1
                updateTabAndFilterStyles()
                renderSummaryRows()
            }
        }.apply {
            textSize = 13f
            minHeight = UiKit.dp(ctx, 44)
            minimumHeight = UiKit.dp(ctx, 44)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 8)
            }
        }
        val t2 = UiKit.outlineBtn(ctx, "Lượt quét ($rawRecordsTotal)") {
            if (activeTab != "LOGS") {
                activeTab = "LOGS"
                host.api.lastActiveTab = activeTab
                logsPage = 1
                updateTabAndFilterStyles()
                loadLogsPage(1, searchQuery)
            }
        }.apply {
            textSize = 13f
            minHeight = UiKit.dp(ctx, 44)
            minimumHeight = UiKit.dp(ctx, 44)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        tabSummaryBtn = t1
        tabLogsBtn = t2
        tabRow.addView(t1)
        tabRow.addView(t2)
        listCard.addView(tabRow)
        listCard.addView(UiKit.spacer(ctx, 8))

        val searchBox = UiKit.input(ctx, "Tìm nhanh MSSV / Họ tên / Đơn vị...", searchQuery).apply {
            setSingleLine(true)
        }
        searchBox.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                val nextQ = e?.toString().orEmpty()
                searchDebounceRunnable?.let { uiHandler.removeCallbacks(it) }
                val r = Runnable {
                    if (destroyed) return@Runnable
                    searchQuery = nextQ
                    if (activeTab == "LOGS") {
                        logsPage = 1
                        loadLogsPage(1, searchQuery)
                    } else {
                        currentPage = 1
                        renderSummaryRows()
                    }
                }
                searchDebounceRunnable = r
                uiHandler.postDelayed(r, 200L)
            }
        })
        listCard.addView(searchBox)

        val fRow = UiKit.hRow(ctx)
        filterRowView = fRow
        if (!isSingle) {
            listOf("ALL" to "Tất cả", "COMPLETE" to "Đủ", "MISSING" to "Thiếu").forEachIndexed { idx, (k, lbl) ->
                val b = UiKit.outlineBtn(ctx, lbl) {
                    filterMode = k
                    currentPage = 1
                    updateTabAndFilterStyles()
                    renderSummaryRows()
                }.apply {
                    textSize = 12f
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                        if (idx < 2) marginEnd = UiKit.dp(ctx, 6)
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

    private fun showSessionOverflowMenu(anchor: View, s: JSONObject) {
        try {
            activePopup?.dismiss()
        } catch (_: Exception) {
        }
        val sId = s.optStr("id")
        val sName = s.optStr("name")
        val sStatus = s.optStr("status")
        val actId = s.optStr("activityId")
        val sess = host.api.session

        val popup = PopupMenu(ctx, anchor)
        activePopup = popup
        popup.menu.add(0, 1, 0, "+ Tạo buổi điểm danh mới")
        popup.menu.add(0, 2, 1, "Chỉnh sửa buổi")
        popup.menu.add(0, 3, 2, if (sStatus == "OPEN") "Đóng buổi điểm danh" else "Mở lại buổi điểm danh")
        popup.menu.add(0, 4, 3, "Xuất tệp Excel")
        if (actId.isNotBlank() && sess != null && sess.isRealAdmin && sess.canManageVolunteer) {
            popup.menu.add(0, 5, 4, "Duyệt ngày tình nguyện")
        }
        if (sess?.isRealAdmin == true) {
            popup.menu.add(0, 6, 5, "Xóa buổi điểm danh")
        }
        popup.setOnDismissListener {
            if (activePopup === popup) activePopup = null
        }
        popup.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> {
                    showCreateSessionDialog()
                    true
                }
                2 -> {
                    showEditSessionDialog(s)
                    true
                }
                3 -> {
                    if (sStatus == "OPEN") {
                        val dlg = UiKit.confirm(
                            ctx,
                            "Đóng buổi điểm danh",
                            "Đóng buổi \"$sName\"? Mọi thiết bị sẽ ngừng nhận lượt quét mới cho đến khi mở lại."
                        ) {
                            toggleSessionStatus(sId, close = true)
                        }
                        trackDialog(dlg)
                    } else {
                        toggleSessionStatus(sId, close = false)
                    }
                    true
                }
                4 -> {
                    UiKit.downloadAndShareExcel(
                        host,
                        "/attendance/sessions/${Uri.encode(sId)}/export",
                        "$sName.xlsx",
                        isStillValid = { !destroyed }
                    )
                    true
                }
                5 -> {
                    promptApproveVolunteer(sId)
                    true
                }
                6 -> {
                    val dlg = UiKit.confirm(ctx, "Xóa buổi điểm danh", "Xóa hoặc lưu trữ buổi \"$sName\"?") {
                        host.api.runAsync {
                            val r = host.api.delete("/attendance/sessions/${Uri.encode(sId)}")
                            host.runOnUiAlive {
                                if (destroyed) return@runOnUiAlive
                                host.toast(r.message)
                                if (r.ok) {
                                    selectedSession = null
                                    host.api.lastSelectedSessionId = null
                                    host.api.lastSelectedRoundId = null
                                    resetSessionDetailState()
                                    loadSessions()
                                }
                            }
                        }
                    }
                    trackDialog(dlg)
                    true
                }
                else -> false
            }
        }
        popup.show()
    }

    private fun toggleSessionStatus(sId: String, close: Boolean) {
        val act = if (close) "close" else "reopen"
        host.api.runAsync {
            val r = host.api.post("/attendance/sessions/${Uri.encode(sId)}/$act")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                if (r.ok) {
                    host.toast(if (close) "Đã đóng buổi điểm danh" else "Đã mở lại buổi điểm danh")
                    loadSessions()
                } else {
                    host.toast(r.message)
                }
            }
        }
    }

    private fun promptApproveVolunteer(sId: String) {
        if (approvingVolunteer.get()) {
            host.toast("Đang xử lý duyệt ngày tình nguyện...")
            return
        }
        val dlg = UiKit.confirm(
            ctx,
            "Duyệt ngày tình nguyện",
            "Duyệt và cộng ngày tình nguyện cho tất cả sinh viên đã điểm danh đủ Đầu ca (Vào) và Cuối ca (Ra) trong buổi này?"
        ) {
            if (!approvingVolunteer.compareAndSet(false, true)) return@confirm
            approveVolBtn?.isEnabled = false
            approveVolBtn?.alpha = 0.6f
            approveVolBtn?.text = "Đang duyệt ngày tình nguyện..."
            host.api.runAsync {
                val r = host.api.post("/attendance/sessions/${Uri.encode(sId)}/approve-completed")
                host.runOnUiAlive {
                    approvingVolunteer.set(false)
                    if (destroyed) return@runOnUiAlive
                    approveVolBtn?.isEnabled = true
                    approveVolBtn?.alpha = 1f
                    approveVolBtn?.text = "✓ Duyệt & cộng ngày tình nguyện"
                    host.toast(r.message)
                    if (r.ok) loadSessionDetail()
                }
            }
        }
        trackDialog(dlg)
    }

    private fun stylePillButton(btn: Button, active: Boolean) {
        if (active) {
            btn.background = UiKit.roundedBg(UiKit.PRIMARY_FILL, 10, ctx)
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
            it.text = "Lượt quét ($rawRecordsTotal)"
            stylePillButton(it, activeTab == "LOGS")
        }
        val showFilters = activeTab == "SUMMARY" && !isSingleRoundSession(selectedSession)
        filterRowView?.visibility = if (showFilters) View.VISIBLE else View.GONE
        val completeCount = summaryRows.count { it.status == "COMPLETED" }
        val missingCount = summaryRows.count { it.status == "MISSING_CHECK_OUT" || it.status == "MISSING_CHECK_IN" }
        filterBtns["ALL"]?.let {
            it.text = "Tất cả (${summaryRows.size})"
            stylePillButton(it, filterMode == "ALL")
        }
        filterBtns["COMPLETE"]?.let {
            it.text = "Đủ ($completeCount)"
            stylePillButton(it, filterMode == "COMPLETE")
        }
        filterBtns["MISSING"]?.let {
            it.text = "Thiếu ($missingCount)"
            stylePillButton(it, filterMode == "MISSING")
        }
    }

    private fun toggleRoundLock(roundId: String, open: Boolean) {
        val action = if (open) "open" else "close"
        host.api.runAsync {
            val r = host.api.post("/attendance/rounds/${Uri.encode(roundId)}/$action")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                host.toast(if (r.ok) (if (open) "Đã mở lượt điểm danh" else "Đã khóa lượt điểm danh") else r.message)
                if (r.ok) {
                    if (!open && selectedRoundId == roundId) {
                        val rounds = selectedSession?.optJSONArray("rounds")
                        if (rounds != null) {
                            for (i in 0 until rounds.length()) {
                                val rd = rounds.getJSONObject(i)
                                val otherId = rd.optStr("id")
                                if (otherId != roundId && rd.optStr("status") == "OPEN") {
                                    selectedRoundId = otherId
                                    host.api.lastSelectedRoundId = otherId
                                    break
                                }
                            }
                        }
                    }
                    loadSessions()
                }
            }
        }
    }

    private fun renderKpis() {
        val kc = kpiContainer ?: return
        kc.removeAllViews()
        val st = summaryStats ?: return
        val isSingle = isSingleRoundSession(selectedSession) || st.optStr("sessionMode") == "SINGLE_ROUND"

        fun kpiPair(t1: String, v1: Int, c1: Int, t2: String, v2: Int, c2: Int) {
            val r = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = UiKit.dp(ctx, 8) }
            }
            fun box(t: String, v: Int, col: Int, endMarginDp: Int) = UiKit.card(ctx, 10).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, endMarginDp)
                    bottomMargin = 0
                }
                addView(UiKit.mutedText(ctx, t, 11.5f))
                addView(UiKit.titleText(ctx, v.toString(), 18f, col))
            }
            r.addView(box(t1, v1, c1, 8))
            r.addView(box(t2, v2, c2, 0))
            kc.addView(r)
        }

        if (isSingle) {
            kpiPair(
                "SV đã điểm danh", st.optInt("completedCount", st.optInt("totalStudents", 0)), UiKit.EMERALD,
                "Tổng lượt quét", rawRecordsTotal, UiKit.ACCENT_TEXT
            )
        } else {
            val inCnt = st.optInt("checkedInCount", 0)
            val outCnt = st.optInt("checkedOutCount", 0)
            val doneCnt = st.optInt("completedCount", 0)
            val missInCnt = if (st.has("missingCheckInCount")) {
                st.optInt("missingCheckInCount", 0)
            } else {
                summaryRows.count { it.status == "MISSING_CHECK_IN" }
            }
            val missCnt = st.optInt("missingCheckOutCount", 0) + missInCnt
            kpiPair("Đầu ca (Vào)", inCnt, UiKit.SLATE_900, "Cuối ca (Ra)", outCnt, UiKit.SLATE_900)
            kpiPair("Đủ Đầu & Cuối ca", doneCnt, UiKit.EMERALD, "Thiếu Vào / Ra", missCnt, UiKit.AMBER)
        }
    }

    private fun setBanner(title: String, subtitle: String, tone: String) {
        bannerState = BannerState(title, subtitle, tone)
        applyBannerState()
    }

    private fun submitScan(
        mode: String,
        value: String,
        roundIdOverride: String?,
        showToastOnResult: Boolean
    ) {
        val s = selectedSession ?: return
        val sessionId = s.optStr("id")
        val targetRoundId = roundIdOverride ?: selectedRoundId
        val debounceKey = "$mode:$sessionId:${targetRoundId.orEmpty()}:${value.trim().uppercase(Locale.ROOT)}"
        val now = SystemClock.elapsedRealtime()
        synchronized(scanCooldownLock) {
            val prev = recentScans[debounceKey]
            if (prev != null && now - prev < 2500L) {
                return
            }
            if (!inFlightKeys.add(debounceKey)) {
                return
            }
            recentScans[debounceKey] = now
        }

        val myScanSeq = scanSeq.incrementAndGet()
        setBanner("⏳ Đang tra cứu...", "Đang gửi dữ liệu điểm danh lên máy chủ", "LOADING")

        val payload = JSONObject()
            .put("sessionId", sessionId)
            .put("platform", "ANDROID")
            .put("requestId", UUID.randomUUID().toString())
        if (!targetRoundId.isNullOrBlank()) payload.put("roundId", targetRoundId)
        when (mode) {
            "auto" -> payload.put("input", value)
            "nfc" -> payload.put("uid", value)
            "qr" -> payload.put("qr", value)
            else -> payload.put("studentNo", value)
        }

        host.api.runScanAsync {
            try {
                val res = host.api.post("/scan/$mode", payload)
                if (res.code == 0) {
                    synchronized(scanCooldownLock) { recentScans.remove(debounceKey) }
                }
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    val isLatestScan = (myScanSeq == scanSeq.get())
                    val sameSession = (selectedSession?.optStr("id") == sessionId)
                    val isFresh = isLatestScan && sameSession

                    if (res.code == 0) {
                        if (isFresh) {
                            host.vibrate(false)
                            setBanner("Mất kết nối mạng", res.message, "ROSE")
                        }
                        if (showToastOnResult && sameSession) host.toast(res.message)
                        return@runOnUiAlive
                    }

                    val student = res.json.optJSONObject("student")
                    val rawFullName = student?.optStr("fullName").orEmpty()
                    val pType = student?.optStr("personType").orEmpty().uppercase(Locale.ROOT)
                    val fullName = if (rawFullName.isNotBlank() && (pType == "CAN_BO" || pType == "GIANG_VIEN_CBNV")) "$rawFullName [Cán bộ]" else rawFullName
                    val studentNo = student?.optStr("studentNo").orEmpty()
                    val dept = student?.optStr("department").orEmpty()
                    val stuMeta = listOf(studentNo, dept).filter { it.isNotBlank() }.joinToString(" • ")

                    val attObj = res.json.optJSONObject("attendance")
                    val attStatus = attObj?.optStr("status").orEmpty().uppercase(Locale.ROOT)
                    val topStatus = res.json.optStr("status").uppercase(Locale.ROOT)
                    val rfidUpdated = res.json.optBoolean("rfidUpdated", false)

                    val accepted = res.ok &&
                        (attStatus == "RECORDED" || attStatus == "MANUAL") &&
                        topStatus in setOf("SUCCESS", "RFID_REGISTERED", "RFID_REPLACED")

                    val effectiveStatus = when {
                        accepted && topStatus == "RFID_REGISTERED" -> "RFID_REGISTERED"
                        accepted && topStatus == "RFID_REPLACED" -> "RFID_REPLACED"
                        accepted -> "SUCCESS"
                        attStatus in setOf(
                            "DUPLICATE", "MISSING_CHECK_IN", "ROUND_CLOSED", "ROUND_NOT_FOUND",
                            "SESSION_CLOSED", "SESSION_NOT_FOUND", "NOT_REGISTERED", "NOT_FOUND"
                        ) -> attStatus
                        topStatus in setOf(
                            "DUPLICATE", "MISSING_CHECK_IN", "ROUND_CLOSED", "ROUND_NOT_FOUND",
                            "SESSION_CLOSED", "SESSION_NOT_FOUND", "NOT_REGISTERED",
                            "NOT_FOUND", "STUDENT_NOT_IN_DB", "RFID_CONFLICT", "INVALID_UID"
                        ) -> topStatus
                        else -> "ERROR"
                    }

                    val detailMsg = if (rfidUpdated && res.message.isNotBlank()) {
                        res.message
                    } else {
                        attObj?.optStr("message")?.ifBlank { null } ?: res.message
                    }

                    val (tone, headline, defaultTitle) = when (effectiveStatus) {
                        "RFID_REGISTERED" -> Triple("EMERALD", "✓ ĐIỂM DANH THÀNH CÔNG • ĐÃ BỔ SUNG THẺ NFC", "Đã ghi nhận")
                        "RFID_REPLACED" -> Triple("SKY", "✓ ĐIỂM DANH THÀNH CÔNG • ĐÃ THAY THẾ THẺ NFC", "Đã ghi nhận")
                        "SUCCESS" -> Triple("EMERALD", "✓ ĐIỂM DANH THÀNH CÔNG", "Đã ghi nhận")
                        "DUPLICATE" -> Triple("AMBER", "⚠ ĐÃ ĐIỂM DANH TRƯỚC ĐÓ", "Đã điểm danh")
                        "MISSING_CHECK_IN" -> Triple("ROSE", "✗ CHƯA ĐIỂM DANH ĐẦU CA", "Chưa điểm danh đầu ca")
                        "ROUND_CLOSED" -> Triple("ROSE", "✗ LƯỢT ĐIỂM DANH ĐÃ ĐÓNG", "Lượt đã khóa")
                        "ROUND_NOT_FOUND" -> Triple("ROSE", "✗ KHÔNG TÌM THẤY LƯỢT ĐIỂM DANH", "Không tìm thấy lượt")
                        "SESSION_CLOSED" -> Triple("ROSE", "✗ BUỔI ĐIỂM DANH ĐÃ ĐÓNG", "Buổi đã kết thúc")
                        "SESSION_NOT_FOUND" -> Triple("ROSE", "✗ KHÔNG TÌM THẤY BUỔI ĐIỂM DANH", "Không tìm thấy buổi")
                        "NOT_REGISTERED" -> Triple("ROSE", "✗ CHƯA ĐĂNG KÝ HOẠT ĐỘNG", "Chưa đăng ký hoạt động")
                        "NOT_FOUND", "STUDENT_NOT_IN_DB" -> Triple("ROSE", "✗ KHÔNG TÌM THẤY THẺ / SINH VIÊN", "Không tìm thấy sinh viên")
                        "RFID_CONFLICT" -> Triple("ROSE", "✗ THẺ NFC BỊ TRÙNG LẶP", "Xung đột thẻ NFC")
                        "INVALID_UID" -> Triple("ROSE", "✗ UID THẺ KHÔNG HỢP LỆ", "UID không hợp lệ")
                        else -> Triple("ROSE", "✗ KHÔNG THỂ ĐIỂM DANH", "Không thể điểm danh")
                    }

                    val titleLine = fullName.ifBlank { defaultTitle }
                    val subLine = listOf(headline, stuMeta, detailMsg)
                        .filter { it.isNotBlank() }
                        .joinToString("\n")
                    if (isFresh) {
                        host.vibrate(accepted)
                        setBanner(titleLine, subLine, tone)
                    }
                    if (showToastOnResult && sameSession) {
                        val toastMsg = if (fullName.isNotBlank()) "$fullName: $detailMsg" else detailMsg
                        host.toast(toastMsg)
                    }
                    if (accepted && sameSession) {
                        scheduleDetailRefresh(immediate = showToastOnResult)
                    } else if (
                        isFresh &&
                        !accepted &&
                        mode == "nfc" &&
                        res.code == 404 &&
                        effectiveStatus == "NOT_FOUND" &&
                        host.api.session?.canManageStudents == true
                    ) {
                        promptBindNfcCard(value)
                    }
                }
            } finally {
                inFlightKeys.remove(debounceKey)
            }
        }
    }

    private fun promptBindNfcCard(uid: String) {
        if (bindDialogShowing) return
        bindDialogShowing = true

        val input = UiKit.input(ctx, "Nhập MSSV hoặc Mã CB để gán thẻ $uid").apply {
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_DONE
        }
        val errTv = UiKit.mutedText(ctx, "", 12.5f).apply {
            setTextColor(UiKit.ROSE)
            visibility = View.GONE
        }
        val inner = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 8), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Thẻ NFC ($uid) chưa gắn với hồ sơ nào. Nhập MSSV hoặc Mã cán bộ để gán thẻ:"))
            addView(UiKit.spacer(ctx, 8))
            addView(input)
            addView(errTv)
        }
        val scrollBox = ScrollView(ctx).apply { addView(inner) }

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Gán thẻ NFC mới")
            .setView(scrollBox)
            .setPositiveButton("Gán & Điểm danh", null)
            .setNegativeButton("Đóng", null)
            .create()
        trackDialog(dlg) { bindDialogShowing = false }
        dlg.show()

        val posBtn = dlg.getButton(AlertDialog.BUTTON_POSITIVE)
        fun submitBind() {
            if (!posBtn.isEnabled) return
            val mssv = input.text.toString().trim()
            if (mssv.isEmpty()) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Vui lòng nhập mã số sinh viên"
                errTv.visibility = View.VISIBLE
                return
            }
            posBtn.isEnabled = false
            errTv.setTextColor(UiKit.SLATE_500)
            errTv.text = "Đang gán thẻ NFC..."
            errTv.visibility = View.VISIBLE
            val enc = Uri.encode(mssv)
            host.api.runAsync {
                val bindRes = host.api.patch("/students/$enc/rfid", JSONObject().put("rfid", uid))
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    if (bindRes.ok) {
                        bindDialogShowing = false
                        try {
                            if (dlg.isShowing) dlg.dismiss()
                        } catch (_: Exception) {
                        }
                        val sessionOpen = selectedSession?.optStr("status") == "OPEN"
                        val roundOpen = isRoundOpen(selectedRoundId)
                        if (sessionOpen && roundOpen) {
                            host.toast(bindRes.message)
                            synchronized(scanCooldownLock) { recentScans.clear() }
                            submitScan("nfc", uid, selectedRoundId, showToastOnResult = false)
                        } else {
                            host.toast("Đã gán thẻ thành công")
                        }
                    } else {
                        posBtn.isEnabled = true
                        errTv.setTextColor(UiKit.ROSE)
                        errTv.text = bindRes.message
                        errTv.visibility = View.VISIBLE
                    }
                }
            }
        }
        posBtn.setOnClickListener { submitBind() }
        input.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                submitBind()
                true
            } else {
                false
            }
        }
    }

    private fun parseSummaryRows(arr: JSONArray): List<SummaryRow> {
        val out = ArrayList<SummaryRow>(arr.length())
        for (i in 0 until arr.length()) {
            val row = arr.getJSONObject(i)
            val fullName = row.optStr("fullName")
            val studentNo = row.optStr("studentNo")
            val dept = row.optStr("department")
            out.add(
                SummaryRow(
                    fullName = fullName,
                    studentNo = studentNo,
                    department = dept,
                    checkInTime = UiKit.formatTimeVN(row.optStr("checkInTime")),
                    checkOutTime = UiKit.formatTimeVN(row.optStr("checkOutTime")),
                    durationMinutes = if (row.isNull("durationMinutes")) null else row.optInt("durationMinutes"),
                    status = row.optStr("status"),
                    checkInRecordId = row.optStr("checkInRecordId"),
                    checkOutRecordId = row.optStr("checkOutRecordId"),
                    approvedVolunteer = row.optBoolean("approvedVolunteer", false),
                    searchKey = UiKit.foldVietnamese("$fullName $studentNo $dept"),
                )
            )
        }
        return out
    }

    private fun parseRawRecords(arr: JSONArray): List<RawRecordRow> {
        val out = ArrayList<RawRecordRow>(arr.length())
        for (i in 0 until arr.length()) {
            val r = arr.getJSONObject(i)
            val stu = r.optJSONObject("student")
            val rd = r.optJSONObject("round")
            out.add(
                RawRecordRow(
                    id = r.optStr("id"),
                    fullName = stu?.optStr("fullName")?.ifBlank { "—" } ?: "—",
                    studentNo = stu?.optStr("studentNo").orEmpty(),
                    roundName = rd?.optStr("roundName").orEmpty(),
                    attendanceTime = UiKit.formatDateTimeVN(r.optStr("attendanceTime")),
                    scanType = UiKit.vnStatus(r.optStr("scanType")),
                )
            )
        }
        return out
    }

    private fun loadSessionDetail() {
        val s = selectedSession ?: return
        val sId = s.optStr("id")
        val encId = Uri.encode(sId)
        val seq = detailSeq.incrementAndGet()
        val lSeq = logsSeq.incrementAndGet()
        val reqLogsPage = logsPage
        val reqLogsSearch = if (activeTab == "LOGS") searchQuery.trim() else ""
        host.api.runAsync {
            val rSum = host.api.get("/attendance/sessions/$encId/summary")
            val qPart = if (reqLogsSearch.isNotBlank()) "&search=${Uri.encode(reqLogsSearch)}" else ""
            val rRec = host.api.get("/attendance/sessions/$encId/records?page=$reqLogsPage&limit=50$qPart")

            val parsedStats = if (rSum.ok) rSum.json.optJSONObject("stats") else null
            val parsedSummary = if (rSum.ok) parseSummaryRows(rSum.json.optJSONArray("data") ?: JSONArray()) else null
            val parsedRecs = if (rRec.ok) parseRawRecords(rRec.json.optJSONArray("data") ?: JSONArray()) else null
            val recPag = if (rRec.ok) rRec.json.optJSONObject("pagination") else null
            val recTotal = recPag?.optInt("total", parsedRecs?.size ?: 0) ?: (parsedRecs?.size ?: 0)
            val recTotalPages = maxOf(1, recPag?.optInt("totalPages", 1) ?: 1)

            host.runOnUiAlive {
                if (destroyed || seq != detailSeq.get()) return@runOnUiAlive
                if (parsedSummary != null) {
                    summaryStats = parsedStats
                    summaryRows = parsedSummary
                }
                var needRefetchLogs = false
                if (lSeq == logsSeq.get()) {
                    logsLoading = false
                }
                if (parsedRecs != null && lSeq == logsSeq.get()) {
                    if (reqLogsSearch.isBlank()) {
                        rawRecordsTotal = recTotal
                    }
                    logsTotalPages = recTotalPages
                    if (reqLogsPage > recTotalPages && recTotal > 0) {
                        logsPage = recTotalPages
                        needRefetchLogs = true
                    } else {
                        logsPage = reqLogsPage.coerceIn(1, recTotalPages)
                        rawRecords = parsedRecs
                    }
                }
                updateTabAndFilterStyles()
                renderKpis()
                if (needRefetchLogs) {
                    loadLogsPage(logsPage, reqLogsSearch)
                } else {
                    renderSummaryRows()
                }
            }
        }
    }

    private fun loadLogsPage(page: Int, query: String) {
        val s = selectedSession ?: return
        val encId = Uri.encode(s.optStr("id"))
        val seq = logsSeq.incrementAndGet()
        logsLoading = true
        renderSummaryRows()
        val qTrim = query.trim()
        val qPart = if (qTrim.isNotBlank()) "&search=${Uri.encode(qTrim)}" else ""
        host.api.runAsync {
            val rRec = host.api.get("/attendance/sessions/$encId/records?page=$page&limit=50$qPart")
            val parsedRecs = if (rRec.ok) parseRawRecords(rRec.json.optJSONArray("data") ?: JSONArray()) else null
            val recPag = if (rRec.ok) rRec.json.optJSONObject("pagination") else null
            val recTotal = recPag?.optInt("total", parsedRecs?.size ?: 0) ?: (parsedRecs?.size ?: 0)
            val recTotalPages = maxOf(1, recPag?.optInt("totalPages", 1) ?: 1)

            host.runOnUiAlive {
                if (destroyed || seq != logsSeq.get()) return@runOnUiAlive
                logsLoading = false
                if (!rRec.ok) {
                    host.toast(rRec.message)
                } else if (parsedRecs != null) {
                    if (qTrim.isBlank()) {
                        rawRecordsTotal = recTotal
                    }
                    logsTotalPages = recTotalPages
                    if (page > recTotalPages && recTotal > 0) {
                        logsPage = recTotalPages
                        updateTabAndFilterStyles()
                        loadLogsPage(recTotalPages, query)
                        return@runOnUiAlive
                    }
                    rawRecords = parsedRecs
                    logsPage = page.coerceIn(1, recTotalPages)
                    updateTabAndFilterStyles()
                }
                renderSummaryRows()
            }
        }
    }

    private fun deleteRecord(recordId: String, label: String) {
        val dlg = UiKit.confirm(ctx, "Xóa lượt điểm danh", "Xóa bản ghi điểm danh của $label?") {
            host.api.runAsync {
                val r = host.api.delete("/attendance/records/${Uri.encode(recordId)}")
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    host.toast(r.message)
                    if (r.ok) loadSessionDetail()
                }
            }
        }
        trackDialog(dlg)
    }

    private fun deleteSummaryRowChoice(fullName: String, checkInId: String, checkOutId: String) {
        if (checkInId.isNotBlank() && checkOutId.isNotBlank()) {
            val options = arrayOf(
                "Xóa lượt Cuối ca (Ra)",
                "Xóa lượt Đầu ca (Vào)",
                "Xóa cả Đầu ca & Cuối ca"
            )
            val dlg = UiKit.dialogBuilder(ctx)
                .setTitle("Xóa điểm danh: $fullName")
                .setItems(options) { _, idx ->
                    when (idx) {
                        0 -> deleteRecord(checkOutId, "$fullName (Cuối ca)")
                        1 -> deleteRecord(checkInId, "$fullName (Đầu ca)")
                        2 -> {
                            val confirmDlg = UiKit.confirm(
                                ctx,
                                "Xóa cả Đầu ca & Cuối ca",
                                "Xóa toàn bộ lượt điểm danh Đầu ca (Vào) và Cuối ca (Ra) của $fullName?"
                            ) {
                                host.api.runAsync {
                                    val r1 = host.api.delete("/attendance/records/${Uri.encode(checkOutId)}")
                                    val r2 = host.api.delete("/attendance/records/${Uri.encode(checkInId)}")
                                    host.runOnUiAlive {
                                        if (destroyed) return@runOnUiAlive
                                        val msg = when {
                                            r1.ok && r2.ok -> "Đã xóa cả Đầu ca & Cuối ca"
                                            r1.ok && !r2.ok -> "Đã xóa Cuối ca, nhưng chưa xóa được Đầu ca: ${r2.message}"
                                            !r1.ok && r2.ok -> "Đã xóa Đầu ca, nhưng chưa xóa được Cuối ca: ${r1.message}"
                                            else -> r1.message
                                        }
                                        host.toast(msg)
                                        loadSessionDetail()
                                    }
                                }
                            }
                            trackDialog(confirmDlg)
                        }
                    }
                }
                .setNegativeButton("Hủy", null)
                .create()
            trackDialog(dlg)
            dlg.show()
        } else {
            val id = checkOutId.ifBlank { checkInId }
            if (id.isNotBlank()) deleteRecord(id, fullName)
        }
    }

    private fun renderPager(sc: LinearLayout, page: Int, totalPages: Int, onChange: (Int) -> Unit) {
        if (totalPages <= 1) return
        val navRow = UiKit.hRow(ctx)
        navRow.addView(UiKit.outlineBtn(ctx, "← Trước") {
            if (page > 1) onChange(page - 1)
        }.apply {
            isEnabled = page > 1
            alpha = if (isEnabled) 1f else 0.45f
        })
        navRow.addView(UiKit.mutedText(ctx, "$page / $totalPages").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            textAlignment = View.TEXT_ALIGNMENT_CENTER
        })
        navRow.addView(UiKit.outlineBtn(ctx, "Sau →") {
            if (page < totalPages) onChange(page + 1)
        }.apply {
            isEnabled = page < totalPages
            alpha = if (isEnabled) 1f else 0.45f
        })
        sc.addView(navRow)
    }

    private fun renderSummaryRows() {
        val sc = summaryContainer ?: return
        sc.removeAllViews()
        val pageSize = 15

        if (activeTab == "LOGS") {
            if (logsLoading) {
                sc.addView(UiKit.mutedText(ctx, "Đang tải danh sách lượt quét..."))
                return
            }
            if (rawRecords.isEmpty()) {
                sc.addView(UiKit.mutedText(ctx, "Chưa có lượt quét nào phù hợp."))
                return
            }
            val startIdx = (logsPage - 1) * 50
            sc.addView(
                UiKit.mutedText(
                    ctx,
                    "Trang $logsPage / $logsTotalPages • Hiển thị ${rawRecords.size} lượt quét"
                )
            )
            sc.addView(UiKit.spacer(ctx, 6))

            for ((idx, r) in rawRecords.withIndex()) {
                val box = LinearLayout(ctx).apply {
                    orientation = LinearLayout.VERTICAL
                    background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                    setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = UiKit.dp(ctx, 6)
                    }
                }
                val top = UiKit.hRow(ctx)
                top.addView(UiKit.titleText(ctx, "${startIdx + idx + 1}. ${r.fullName}", 13.5f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = UiKit.dp(ctx, 6)
                    }
                })
                if (host.api.session?.isRealAdmin == true) {
                    top.addView(UiKit.dangerBtn(ctx, "Xóa") {
                        deleteRecord(r.id, r.fullName)
                    })
                }
                box.addView(top)
                val meta = listOf(r.studentNo, r.roundName, r.attendanceTime, r.scanType)
                    .filter { it.isNotBlank() && it != "—" }
                    .joinToString(" • ")
                box.addView(UiKit.mutedText(ctx, meta, 12f))
                sc.addView(box)
            }
            renderPager(sc, logsPage, logsTotalPages) { next ->
                logsPage = next
                loadLogsPage(next, searchQuery)
            }
            return
        }

        val qFold = UiKit.foldVietnamese(searchQuery.trim())
        val isSingle = isSingleRoundSession(selectedSession)
        val sessionOpen = selectedSession?.optStr("status") == "OPEN"
        val checkInRound = findRoundByType("CHECK_IN")
        val checkOutRound = findRoundByType("CHECK_OUT")

        val filtered = summaryRows.filter { row ->
            val matchFilter = if (isSingle) true else when (filterMode) {
                "COMPLETE" -> row.status == "COMPLETED"
                "MISSING" -> row.status == "MISSING_CHECK_OUT" || row.status == "MISSING_CHECK_IN"
                else -> true
            }
            matchFilter && (qFold.isEmpty() || row.searchKey.contains(qFold))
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
            val dur = row.durationMinutes?.let { " ($it phút)" } ?: ""
            val complete = row.status == "COMPLETED"

            val itemBox = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 8), UiKit.dp(ctx, 10), UiKit.dp(ctx, 8))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = UiKit.dp(ctx, 6)
                }
            }

            // Line 1: Index + Name + Status Badge
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, "${start + idx + 1}. ${row.fullName}", 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
            val badgeText = when {
                isSingle -> "Đã điểm danh"
                complete -> "Đủ Vào & Ra$dur"
                row.checkInRecordId.isNotBlank() -> "Thiếu Cuối ca"
                else -> "Thiếu Đầu ca"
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

            if (row.approvedVolunteer) {
                val volRow = UiKit.hRow(ctx).apply {
                    setPadding(0, UiKit.dp(ctx, 4), 0, 0)
                }
                volRow.addView(UiKit.badge(ctx, "✓ Đã duyệt ngày tình nguyện", UiKit.EMERALD_BG, UiKit.EMERALD))
                itemBox.addView(volRow)
            }

            // Line 2: MSSV + Timestamps + Quick Actions (44dp targets, 8dp spacing)
            val bot = UiKit.hRow(ctx).apply {
                setPadding(0, UiKit.dp(ctx, 4), 0, 0)
            }
            val timeSummary = if (isSingle) {
                "${row.studentNo} • Lúc ${row.checkInTime}"
            } else {
                "${row.studentNo} • Vào ${row.checkInTime} | Ra ${row.checkOutTime}"
            }
            bot.addView(UiKit.mutedText(ctx, timeSummary, 12f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })

            val checkOutId = checkOutRound?.optStr("id")
            val checkInId = checkInRound?.optStr("id")
            if (!isSingle && sessionOpen && row.checkInRecordId.isNotBlank() && row.checkOutRecordId.isBlank() && !checkOutId.isNullOrBlank()) {
                bot.addView(UiKit.outlineBtn(ctx, "Ra", UiKit.EMERALD, UiKit.EMERALD) {
                    if (checkOutRound.optStr("status", "OPEN") != "OPEN") {
                        host.toast("Lượt Cuối ca (Ra) hiện đang bị khóa")
                    } else {
                        submitScan("student-no", row.studentNo, checkOutId, showToastOnResult = true)
                    }
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginEnd = UiKit.dp(ctx, 8)
                    }
                })
            } else if (!isSingle && sessionOpen && row.checkInRecordId.isBlank() && !checkInId.isNullOrBlank()) {
                bot.addView(UiKit.outlineBtn(ctx, "Vào", UiKit.SKY_TEXT, UiKit.SKY) {
                    if (checkInRound.optStr("status", "OPEN") != "OPEN") {
                        host.toast("Lượt Đầu ca (Vào) hiện đang bị khóa")
                    } else {
                        submitScan("student-no", row.studentNo, checkInId, showToastOnResult = true)
                    }
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginEnd = UiKit.dp(ctx, 8)
                    }
                })
            }
            if (host.api.session?.isRealAdmin == true && (row.checkInRecordId.isNotBlank() || row.checkOutRecordId.isNotBlank())) {
                bot.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    deleteSummaryRowChoice(row.fullName, row.checkInRecordId, row.checkOutRecordId)
                })
            }
            itemBox.addView(bot)
            sc.addView(itemBox)
        }

        renderPager(sc, currentPage, totalPages) { next ->
            currentPage = next
            renderSummaryRows()
        }
    }

    private fun showSessionPicker() {
        val search = UiKit.input(ctx, "Tìm tên buổi điểm danh...").apply { setSingleLine(true) }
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
        var pickerDebounce: Runnable? = null
        trackDialog(dlg) { pickerDebounce?.let { uiHandler.removeCallbacks(it) } }
        fun populate(q: String) {
            listLayout.removeAllViews()
            val norm = UiKit.foldVietnamese(q.trim())
            val matches = sessions.filter { norm.isEmpty() || UiKit.foldVietnamese(it.optStr("name")).contains(norm) }
            if (matches.isEmpty()) {
                listLayout.addView(UiKit.mutedText(ctx, "Không tìm thấy buổi phù hợp."))
                return
            }
            val capped = matches.take(50)
            capped.forEach { item ->
                val cnt = item.optJSONObject("_count")?.optInt("attendanceRecords", 0) ?: 0
                val b = UiKit.outlineBtn(ctx, "${item.optStr("name")} • ${UiKit.vnStatus(item.optStr("status"))} ($cnt)") {
                    val prevId = selectedSession?.optStr("id")
                    val nextId = item.optStr("id")
                    selectedSession = item
                    host.api.lastSelectedSessionId = nextId.ifBlank { null }
                    if (nextId != prevId) {
                        selectedRoundId = null
                        host.api.lastSelectedRoundId = null
                        resetSessionDetailState()
                    }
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
            if (matches.size > 50) {
                listLayout.addView(UiKit.mutedText(ctx, "Hiển thị 50 / ${matches.size} buổi — nhập thêm từ khóa để lọc."))
            }
        }
        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                val txt = e?.toString().orEmpty()
                pickerDebounce?.let { uiHandler.removeCallbacks(it) }
                val r = Runnable { if (dlg.isShowing) populate(txt) }
                pickerDebounce = r
                uiHandler.postDelayed(r, 200L)
            }
        })
        populate("")
        dlg.show()
    }

    private fun showActivityPicker(
        activities: List<JSONObject>,
        onPicked: (id: String?, name: String?) -> Unit
    ) {
        val search = UiKit.input(ctx, "Tìm tên hoạt động tình nguyện...").apply { setSingleLine(true) }
        val listLayout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(ctx).apply { addView(listLayout) }
        val wrapper = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 16), UiKit.dp(ctx, 10), UiKit.dp(ctx, 16), UiKit.dp(ctx, 10))
            addView(search)
            addView(scroll)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Liên kết hoạt động tình nguyện")
            .setView(wrapper)
            .setNegativeButton("Đóng", null)
            .create()
        var pickerDebounce: Runnable? = null
        trackDialog(dlg) { pickerDebounce?.let { uiHandler.removeCallbacks(it) } }
        fun populate(q: String) {
            listLayout.removeAllViews()
            val noneBtn = UiKit.outlineBtn(ctx, "— Không liên kết hoạt động —", UiKit.SLATE_700, UiKit.SLATE_200) {
                onPicked(null, null)
                dlg.dismiss()
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = UiKit.dp(ctx, 6)
                }
            }
            listLayout.addView(noneBtn)

            val norm = UiKit.foldVietnamese(q.trim())
            val matches = activities.filter { norm.isEmpty() || UiKit.foldVietnamese(it.optStr("name")).contains(norm) }
            if (matches.isEmpty()) {
                listLayout.addView(UiKit.mutedText(ctx, "Không có hoạt động phù hợp."))
                return
            }
            val capped = matches.take(50)
            capped.forEach { act ->
                val aId = act.optStr("id")
                val aName = act.optStr("name")
                val b = UiKit.outlineBtn(ctx, aName) {
                    onPicked(aId, aName)
                    dlg.dismiss()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = UiKit.dp(ctx, 6)
                    }
                }
                listLayout.addView(b)
            }
            if (matches.size > 50) {
                listLayout.addView(UiKit.mutedText(ctx, "Hiển thị 50 / ${matches.size} hoạt động — nhập thêm để lọc."))
            }
        }
        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                val txt = e?.toString().orEmpty()
                pickerDebounce?.let { uiHandler.removeCallbacks(it) }
                val r = Runnable { if (dlg.isShowing) populate(txt) }
                pickerDebounce = r
                uiHandler.postDelayed(r, 200L)
            }
        })
        populate("")
        dlg.show()
    }

    private fun showCreateSessionDialog() {
        val sess = host.api.session
        val canLinkActivity = sess != null &&
            (sess.isSuperAdmin || sess.canManageVolunteer || sess.canCreateActivity)

        val nameIn = UiKit.input(ctx, "Tên buổi điểm danh *").apply { setSingleLine(true) }
        val locIn = UiKit.input(ctx, "Địa điểm (tùy chọn)").apply { setSingleLine(true) }
        val descIn = UiKit.input(ctx, "Ghi chú / mô tả (tùy chọn)")
        val twoRound = UiKit.checkBox(ctx, "Chế độ 2 lượt (Đầu ca & Cuối ca)", true)
        val reqReg = UiKit.checkBox(ctx, "Chỉ cho phép SV đã đăng ký hoạt động", false).apply {
            visibility = View.GONE
        }
        val errTv = UiKit.mutedText(ctx, "", 12.5f).apply {
            setTextColor(UiKit.ROSE)
            visibility = View.GONE
        }

        var selectedActivityId: String? = null
        var loadedActivities = listOf<JSONObject>()
        var actPickBtn: Button? = null

        val inner = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
            addView(locIn)
            addView(descIn)
        }

        if (canLinkActivity) {
            val pickBtn = UiKit.outlineBtn(ctx, "Hoạt động: Không liên kết (đang tải...)") {
                showActivityPicker(loadedActivities) { aId, aName ->
                    selectedActivityId = aId
                    if (aId != null && aName != null) {
                        actPickBtn?.text = "Hoạt động: $aName"
                        twoRound.isChecked = true
                        twoRound.isEnabled = false
                        reqReg.visibility = View.VISIBLE
                        if (nameIn.text.toString().isBlank()) {
                            nameIn.setText(aName)
                        }
                    } else {
                        actPickBtn?.text = "Hoạt động: Không liên kết (${loadedActivities.size} hoạt động)"
                        twoRound.isEnabled = true
                        reqReg.isChecked = false
                        reqReg.visibility = View.GONE
                    }
                }
            }.apply {
                isEnabled = false
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { bottomMargin = UiKit.dp(ctx, 8) }
            }
            actPickBtn = pickBtn
            inner.addView(pickBtn)

            host.api.runAsync {
                val r = host.api.get("/activities")
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    if (r.ok) {
                        val arr = r.json.optJSONArray("data") ?: JSONArray()
                        loadedActivities = (0 until arr.length()).map { arr.getJSONObject(it) }
                        pickBtn.isEnabled = true
                        pickBtn.text = "Hoạt động: Không liên kết (${loadedActivities.size} hoạt động)"
                    } else {
                        pickBtn.text = "Hoạt động: Không tải được danh sách"
                    }
                }
            }
        }

        inner.addView(twoRound)
        inner.addView(reqReg)
        inner.addView(errTv)

        val scrollBox = ScrollView(ctx).apply { addView(inner) }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Tạo buổi điểm danh mới")
            .setView(scrollBox)
            .setPositiveButton("Tạo buổi", null)
            .setNegativeButton("Hủy", null)
            .create()
        trackDialog(dlg)
        dlg.show()

        val posBtn = dlg.getButton(AlertDialog.BUTTON_POSITIVE)
        posBtn.setOnClickListener {
            val nm = nameIn.text.toString().trim()
            if (nm.isEmpty()) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Vui lòng nhập tên buổi điểm danh"
                errTv.visibility = View.VISIBLE
                return@setOnClickListener
            }
            posBtn.isEnabled = false
            errTv.setTextColor(UiKit.SLATE_500)
            errTv.text = "Đang tạo buổi điểm danh..."
            errTv.visibility = View.VISIBLE

            val body = JSONObject()
                .put("name", nm)
                .put("location", locIn.text.toString().trim())
                .put("description", descIn.text.toString().trim())
                .put("sessionType", if (selectedActivityId != null || twoRound.isChecked) "CHECK_IN_OUT" else "SINGLE_ROUND")
                .put("requireRegistration", selectedActivityId != null && reqReg.isChecked)
            if (!selectedActivityId.isNullOrBlank()) {
                body.put("activityId", selectedActivityId)
            }
            host.api.runAsync {
                val res = host.api.post("/attendance/sessions", body)
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    if (res.ok) {
                        try {
                            if (dlg.isShowing) dlg.dismiss()
                        } catch (_: Exception) {
                        }
                        host.toast("Đã tạo buổi điểm danh mới")
                        selectedSession = res.json.optJSONObject("data")
                        host.api.lastSelectedSessionId = selectedSession?.optStr("id")?.ifBlank { null }
                        selectedRoundId = null
                        host.api.lastSelectedRoundId = null
                        resetSessionDetailState()
                        loadSessions()
                    } else {
                        posBtn.isEnabled = true
                        errTv.setTextColor(UiKit.ROSE)
                        errTv.text = res.message
                        errTv.visibility = View.VISIBLE
                    }
                }
            }
        }
    }

    private fun showEditSessionDialog(s: JSONObject) {
        val sId = s.optStr("id")
        val hasActivity = s.optStr("activityId").isNotBlank()
        val nameIn = UiKit.input(ctx, "Tên buổi điểm danh *", s.optStr("name")).apply { setSingleLine(true) }
        val locIn = UiKit.input(ctx, "Địa điểm (tùy chọn)", s.optStr("location")).apply { setSingleLine(true) }
        val descIn = UiKit.input(ctx, "Ghi chú / mô tả (tùy chọn)", s.optStr("description"))
        val reqReg = UiKit.checkBox(
            ctx,
            "Chỉ cho phép SV đã đăng ký hoạt động",
            s.optBoolean("requireRegistration", false)
        )
        val errTv = UiKit.mutedText(ctx, "", 12.5f).apply {
            setTextColor(UiKit.ROSE)
            visibility = View.GONE
        }

        val inner = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(nameIn)
            addView(locIn)
            addView(descIn)
            if (hasActivity || s.optBoolean("requireRegistration", false)) {
                addView(reqReg)
            }
            addView(errTv)
        }
        val scrollBox = ScrollView(ctx).apply { addView(inner) }

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Chỉnh sửa buổi điểm danh")
            .setView(scrollBox)
            .setPositiveButton("Lưu thay đổi", null)
            .setNegativeButton("Hủy", null)
            .create()
        trackDialog(dlg)
        dlg.show()

        val posBtn = dlg.getButton(AlertDialog.BUTTON_POSITIVE)
        posBtn.setOnClickListener {
            val nm = nameIn.text.toString().trim()
            if (nm.isEmpty()) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Tên buổi điểm danh không được để trống"
                errTv.visibility = View.VISIBLE
                return@setOnClickListener
            }
            posBtn.isEnabled = false
            errTv.setTextColor(UiKit.SLATE_500)
            errTv.text = "Đang lưu thay đổi..."
            errTv.visibility = View.VISIBLE

            val body = JSONObject()
                .put("name", nm)
                .put("location", locIn.text.toString().trim())
                .put("description", descIn.text.toString().trim())
            if (hasActivity || s.optBoolean("requireRegistration", false)) {
                body.put("requireRegistration", reqReg.isChecked)
            }
            host.api.runAsync {
                val res = host.api.patch("/attendance/sessions/${Uri.encode(sId)}", body)
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    if (res.ok) {
                        try {
                            if (dlg.isShowing) dlg.dismiss()
                        } catch (_: Exception) {
                        }
                        host.toast("Đã cập nhật buổi điểm danh")
                        loadSessions()
                    } else {
                        posBtn.isEnabled = true
                        errTv.setTextColor(UiKit.ROSE)
                        errTv.text = res.message
                        errTv.visibility = View.VISIBLE
                    }
                }
            }
        }
    }
}
