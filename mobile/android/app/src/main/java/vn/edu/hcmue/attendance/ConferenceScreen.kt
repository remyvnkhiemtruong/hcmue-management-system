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
import java.util.concurrent.atomic.AtomicLong

private data class ConfParticipantRow(
    val id: String,
    val personId: String,
    val code: String,
    val fullName: String,
    val department: String,
    val position: String,
    val cohort: String,
    val isStaff: Boolean,
    val seatCode: String,
    val checkedInAt: String,
    val searchKey: String,
)

private data class ConfBannerState(
    val title: String,
    val subtitle: String,
    val seatCode: String = "",
    val tone: String = "NEUTRAL", // NEUTRAL | LOADING | EMERALD | AMBER | ROSE
    val walkInPersonId: String = "",
    val walkInLabel: String = "",
)

class ConferenceScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.ctx
    private val uiHandler = Handler(Looper.getMainLooper())

    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootList: LinearLayout

    private var conferences = mutableListOf<JSONObject>()
    private var selectedConf: JSONObject? = null
    private var participants = listOf<ConfParticipantRow>()
    private var lastLoadError: String? = null

    private var filterMode = "ALL" // ALL | CHECKED | PENDING | STAFF | STUDENT
    private var searchQuery = ""
    private var currentPage = 1

    private var nfcStatusChip: TextView? = null
    private var bannerBox: LinearLayout? = null
    private var bannerTitleTv: TextView? = null
    private var bannerSubTv: TextView? = null
    private var bannerSeatTv: TextView? = null
    private var bannerWalkInBtn: Button? = null
    private var kpiContainer: LinearLayout? = null
    private var listContainer: LinearLayout? = null
    private val filterBtns = mutableMapOf<String, Button>()

    private var bannerState = ConfBannerState(
        title = "Sẵn sàng điểm danh Hội nghị",
        subtitle = "Chạm thẻ NFC, quét mã QR liên tục hoặc nhập MSSV / Mã CB (áp dụng chung SV & Cán bộ).",
    )

    private val listSeq = AtomicLong(0)
    private val detailSeq = AtomicLong(0)
    private val scanSeq = AtomicLong(0)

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

    private fun isStaffType(pt: String?): Boolean {
        val u = pt.orEmpty().uppercase(Locale.ROOT)
        return u == "CAN_BO" || u == "GIANG_VIEN_CBNV"
    }

    override fun buildView(): View {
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
        swipe.setOnRefreshListener { loadConferences() }

        host.setNfcHandler { uid ->
            if (destroyed) return@setNfcHandler
            if (bindDialogShowing) {
                host.toast("Đang mở hộp thoại gán thẻ — vui lòng hoàn tất trước khi quét tiếp")
                return@setNfcHandler
            }
            if (selectedConf == null) {
                host.toast("Vui lòng chọn Hội nghị trước khi chạm thẻ NFC")
            } else {
                submitScan("nfc", uid)
            }
        }

        loadConferences()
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
        if (count > 0) host.toast("Đã điểm danh $count đại biểu qua mã QR")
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
        val snap = activeDialogs.toList()
        activeDialogs.clear()
        for (d in snap) {
            try {
                if (d.isShowing) d.dismiss()
            } catch (_: Exception) {
            }
        }
        bindDialogShowing = false
    }

    private fun syncKeepAlive() {
        if (destroyed) return
        val isOpen = selectedConf?.optStr("status") == "OPEN"
        val isStarted = ctx.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)
        val isResumed = ctx.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
        if (isOpen && isStarted) KeepAliveService.start(ctx)
        else if (!isOpen) KeepAliveService.stop(ctx)
        try {
            if (isOpen && isResumed) ctx.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else ctx.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (_: Exception) {
        }
    }

    private fun scheduleDetailRefresh(immediate: Boolean = false) {
        if (destroyed || selectedConf == null) return
        detailRefreshRunnable?.let { uiHandler.removeCallbacks(it) }
        if (immediate) {
            detailRefreshRunnable = null
            loadParticipants()
        } else {
            val r = Runnable {
                detailRefreshRunnable = null
                if (!destroyed && selectedConf != null) loadParticipants()
            }
            detailRefreshRunnable = r
            uiHandler.postDelayed(r, 1100L)
        }
    }

    private fun loadConferences() {
        val seq = listSeq.incrementAndGet()
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/conferences")
            val parsed = if (res.ok) {
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                (0 until arr.length()).map { arr.getJSONObject(it) }
            } else emptyList()
            host.runOnUiAlive {
                if (destroyed || seq != listSeq.get()) return@runOnUiAlive
                swipe.isRefreshing = false
                if (!res.ok) {
                    lastLoadError = res.message
                    host.toast(res.message)
                    if (conferences.isEmpty()) render()
                    return@runOnUiAlive
                }
                lastLoadError = null
                val prevId = selectedConf?.optStr("id")?.ifBlank { null }
                conferences.clear()
                conferences.addAll(parsed)
                val preferredId = prevId ?: host.api.lastSelectedConferenceId
                selectedConf = if (!preferredId.isNullOrBlank()) {
                    conferences.firstOrNull { it.optStr("id") == preferredId }
                        ?: conferences.firstOrNull { it.optStr("status") == "OPEN" }
                        ?: conferences.firstOrNull()
                } else {
                    conferences.firstOrNull { it.optStr("status") == "OPEN" } ?: conferences.firstOrNull()
                }
                val newId = selectedConf?.optStr("id")?.ifBlank { null }
                host.api.lastSelectedConferenceId = newId
                if (newId != prevId) {
                    participants = emptyList()
                    currentPage = 1
                    bannerState = ConfBannerState(
                        title = "Sẵn sàng điểm danh Hội nghị",
                        subtitle = "Chạm thẻ NFC, quét mã QR liên tục hoặc nhập MSSV / Mã CB."
                    )
                }
                syncKeepAlive()
                render()
                if (selectedConf != null) loadParticipants()
            }
        }
    }

    private fun loadParticipants() {
        val c = selectedConf ?: return
        val cid = c.optStr("id")
        val seq = detailSeq.incrementAndGet()
        host.api.runAsync {
            val res = host.api.get("/conferences/${Uri.encode(cid)}/participants")
            val rows = if (res.ok) {
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                ArrayList<ConfParticipantRow>(arr.length()).apply {
                    for (i in 0 until arr.length()) {
                        val p = arr.getJSONObject(i)
                        val st = p.optJSONObject("student")
                        val staff = isStaffType(st?.optStr("personType"))
                        val code = p.optStr("employeeCodeSnapshot").ifBlank { st?.optStr("studentNo").orEmpty() }
                        val name = p.optStr("fullNameSnapshot").ifBlank { st?.optStr("fullName").orEmpty() }
                        val dept = p.optStr("departmentSnapshot").ifBlank { st?.optStr("department").orEmpty() }
                        val pos = p.optStr("positionSnapshot").ifBlank {
                            if (staff) st?.optStr("position").orEmpty() else st?.optStr("cohort").orEmpty()
                        }
                        val seat = p.optStr("seatCode")
                        add(
                            ConfParticipantRow(
                                id = p.optStr("id"),
                                personId = st?.optStr("id").orEmpty(),
                                code = code,
                                fullName = name,
                                department = dept,
                                position = pos,
                                cohort = st?.optStr("cohort").orEmpty(),
                                isStaff = staff,
                                seatCode = seat,
                                checkedInAt = p.optStr("checkedInAt"),
                                searchKey = UiKit.foldVietnamese("$code $name $dept $pos $seat"),
                            )
                        )
                    }
                }
            } else null

            host.runOnUiAlive {
                if (destroyed || seq != detailSeq.get()) return@runOnUiAlive
                if (rows != null) {
                    participants = rows
                    renderKpis()
                    updateFilterStyles()
                    renderParticipantRows()
                }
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
                chip.isClickable = false
                chip.setOnClickListener(null)
            }
            NfcStatus.DISABLED -> {
                chip.text = "NFC tắt • Bật"
                chip.setTextColor(UiKit.AMBER)
                chip.background = UiKit.roundedBg(UiKit.AMBER_BG, 99, ctx, UiKit.AMBER, 1)
                chip.isClickable = true
                chip.setOnClickListener { host.openNfcSettings() }
            }
            NfcStatus.UNSUPPORTED -> {
                chip.text = "Không có NFC"
                chip.setTextColor(UiKit.SLATE_500)
                chip.background = UiKit.roundedBg(UiKit.SLATE_100, 99, ctx)
                chip.isClickable = false
                chip.setOnClickListener(null)
            }
        }
    }

    private fun applyBannerState() {
        val box = bannerBox ?: return
        val titleTv = bannerTitleTv ?: return
        val subTv = bannerSubTv ?: return
        val seatTv = bannerSeatTv ?: return
        val walkBtn = bannerWalkInBtn ?: return

        val (bg, border, titleCol) = when (bannerState.tone) {
            "EMERALD" -> Triple(UiKit.EMERALD_BG, UiKit.EMERALD, UiKit.EMERALD)
            "AMBER" -> Triple(UiKit.AMBER_BG, UiKit.AMBER, UiKit.AMBER)
            "ROSE" -> Triple(UiKit.ROSE_BG, UiKit.ROSE, UiKit.ROSE)
            "LOADING" -> Triple(UiKit.SKY_BG, UiKit.SKY_BORDER, UiKit.SKY_TEXT)
            else -> Triple(UiKit.SLATE_100, UiKit.SLATE_200, UiKit.SLATE_900)
        }
        box.background = UiKit.roundedBg(bg, 12, ctx, border, if (bannerState.tone == "NEUTRAL") 1 else 2)
        titleTv.text = bannerState.title
        titleTv.setTextColor(titleCol)
        subTv.text = bannerState.subtitle
        subTv.setTextColor(UiKit.SLATE_700)
        subTv.visibility = if (bannerState.subtitle.isNotBlank()) View.VISIBLE else View.GONE

        if (bannerState.seatCode.isNotBlank()) {
            seatTv.text = "VỊ TRÍ GHẾ: ${bannerState.seatCode}"
            seatTv.visibility = View.VISIBLE
        } else {
            seatTv.visibility = View.GONE
        }

        val canWalkIn = bannerState.walkInPersonId.isNotBlank() && selectedConf?.optStr("status") == "OPEN"
        walkBtn.visibility = if (canWalkIn) View.VISIBLE else View.GONE
    }

    private fun render() {
        rootList.removeAllViews()
        filterBtns.clear()

        if (conferences.isEmpty() && !lastLoadError.isNullOrBlank()) {
            val errCard = UiKit.card(ctx, 18)
            errCard.addView(UiKit.titleText(ctx, "Không thể tải danh sách Hội nghị", 15.5f, UiKit.ROSE))
            errCard.addView(UiKit.spacer(ctx, 6))
            errCard.addView(UiKit.bodyText(ctx, lastLoadError!!, 13f))
            errCard.addView(UiKit.spacer(ctx, 12))
            errCard.addView(UiKit.primaryBtn(ctx, "Thử lại") { loadConferences() })
            rootList.addView(errCard)
            return
        }

        val c = selectedConf
        if (c == null) {
            val emptyCard = UiKit.card(ctx, 18)
            emptyCard.addView(UiKit.titleText(ctx, "Hội nghị", 16f))
            emptyCard.addView(UiKit.spacer(ctx, 6))
            emptyCard.addView(UiKit.mutedText(ctx, "Chưa có Hội nghị nào. Hãy tạo Hội nghị trên hệ thống Web rồi kéo xuống để làm mới."))
            rootList.addView(emptyCard)
            return
        }

        val cid = c.optStr("id")
        val cName = c.optStr("name")
        val cCode = c.optStr("code")
        val cStatus = c.optStr("status")

        // 1. Conference Header Card
        val hdrCard = UiKit.card(ctx, 12)
        val hdrRow = UiKit.hRow(ctx)
        hdrRow.addView(UiKit.titleText(ctx, cName, 15f, UiKit.ACCENT_TEXT).apply {
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 8)
            }
        })
        hdrRow.addView(UiKit.outlineBtn(ctx, "Chọn (${conferences.size})") { showConferencePicker() }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 4)
            }
        })
        val rippleRes = UiKit.rippleBorderlessRes(ctx)
        hdrRow.addView(TextView(ctx).apply {
            text = "⋯"
            textSize = 22f
            gravity = Gravity.CENTER
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.ACCENT_TEXT)
            if (rippleRes != 0) setBackgroundResource(rippleRes)
            layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 44), UiKit.dp(ctx, 44))
            setOnClickListener { anchor -> showConferenceMenu(anchor, c) }
        })
        hdrCard.addView(hdrRow)

        val metaParts = listOf(
            if (cCode.isNotBlank()) "Mã: $cCode" else "",
            c.optStr("location").takeIf { it.isNotBlank() }?.let { "Địa điểm: $it" }.orEmpty(),
            c.optStr("eventDate").takeIf { it.isNotBlank() }?.let { UiKit.formatDateVN(it) }.orEmpty()
        ).filter { it.isNotBlank() }
        if (metaParts.isNotEmpty()) {
            hdrCard.addView(UiKit.mutedText(ctx, metaParts.joinToString(" • "), 12f).apply {
                setPadding(0, UiKit.dp(ctx, 2), 0, 0)
            })
        }
        hdrCard.addView(UiKit.spacer(ctx, 6))

        val bRow = UiKit.hRow(ctx)
        bRow.addView(
            UiKit.badge(
                ctx,
                UiKit.vnStatus(cStatus),
                if (cStatus == "OPEN") UiKit.EMERALD_BG else UiKit.SLATE_100,
                if (cStatus == "OPEN") UiKit.EMERALD else UiKit.SLATE_700
            )
        )
        bRow.addView(View(ctx).apply { layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 6), 1) })
        bRow.addView(UiKit.badge(ctx, "Chung SV & Cán bộ", UiKit.SKY_BG, UiKit.ACCENT_TEXT))
        hdrCard.addView(bRow)
        rootList.addView(hdrCard)

        // 2. Hero Scan Card
        val scanCard = UiKit.card(ctx, 14)
        val scanHeader = UiKit.hRow(ctx)
        scanHeader.addView(UiKit.titleText(ctx, "Quét điểm danh Hội nghị", 14.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        val chip = UiKit.badge(ctx, "NFC sẵn sàng", UiKit.EMERALD_BG, UiKit.EMERALD)
        nfcStatusChip = chip
        updateNfcStatusChip()
        scanHeader.addView(chip)
        scanCard.addView(scanHeader)
        scanCard.addView(UiKit.spacer(ctx, 8))

        val bBox = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 12), UiKit.dp(ctx, 10), UiKit.dp(ctx, 12), UiKit.dp(ctx, 10))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(ctx, 10) }
        }
        val bTitle = UiKit.titleText(ctx, "", 16.5f)
        val bSub = UiKit.bodyText(ctx, "", 13f).apply { setPadding(0, UiKit.dp(ctx, 3), 0, 0) }
        val bSeat = TextView(ctx).apply {
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.WHITE)
            gravity = Gravity.CENTER
            background = UiKit.roundedBg(UiKit.NAVY, 10, ctx)
            setPadding(UiKit.dp(ctx, 12), UiKit.dp(ctx, 7), UiKit.dp(ctx, 12), UiKit.dp(ctx, 7))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = UiKit.dp(ctx, 8) }
            visibility = View.GONE
        }
        val walkBtn = UiKit.primaryBtn(ctx, "+ Thêm vào Hội nghị & Điểm danh ngay") {
            addWalkInAndCheckIn()
        }.apply {
            background = UiKit.roundedBg(UiKit.EMERALD_SOLID, 10, ctx)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = UiKit.dp(ctx, 8) }
            visibility = View.GONE
        }
        bBox.addView(bTitle)
        bBox.addView(bSub)
        bBox.addView(bSeat)
        bBox.addView(walkBtn)
        bannerBox = bBox
        bannerTitleTv = bTitle
        bannerSubTv = bSub
        bannerSeatTv = bSeat
        bannerWalkInBtn = walkBtn
        applyBannerState()
        scanCard.addView(bBox)

        // Primary Continuous QR Button
        scanCard.addView(UiKit.primaryBtn(ctx, "Quét mã QR liên tục (Hội nghị)") {
            host.launchConferenceQrScanner(cid, cName) { count -> onQrScannerResult(count) }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(ctx, 10) }
        })

        // Unified single input row (MSSV / Mã CB / QR / NFC)
        val inputRow = UiKit.hRow(ctx)
        val codeInput = UiKit.input(ctx, "Nhập MSSV / Mã CB / QR...").apply {
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_DONE
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 8)
            }
        }
        fun doManualSubmit() {
            val v = codeInput.text.toString().trim()
            if (v.isEmpty()) host.toast("Vui lòng nhập MSSV hoặc Mã cán bộ")
            else {
                submitScan("auto", v)
                codeInput.setText("")
            }
        }
        codeInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                doManualSubmit()
                true
            } else false
        }
        inputRow.addView(codeInput)
        inputRow.addView(UiKit.outlineBtn(ctx, "Xác nhận", UiKit.SKY_TEXT, UiKit.SKY) { doManualSubmit() }.apply {
            minHeight = UiKit.dp(ctx, 48)
            minimumHeight = UiKit.dp(ctx, 48)
        })
        scanCard.addView(inputRow)
        rootList.addView(scanCard)

        // 3. KPIs
        val kc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        kpiContainer = kc
        rootList.addView(kc)
        renderKpis()

        // 4. Participants List Card
        val listCard = UiKit.card(ctx, 12)
        val searchBox = UiKit.input(ctx, "Tìm Mã / Họ tên / Đơn vị / Ghế...", searchQuery).apply { setSingleLine(true) }
        searchBox.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(e: Editable?) {
                val txt = e?.toString().orEmpty()
                searchDebounceRunnable?.let { uiHandler.removeCallbacks(it) }
                val r = Runnable {
                    searchQuery = txt
                    currentPage = 1
                    renderParticipantRows()
                }
                searchDebounceRunnable = r
                uiHandler.postDelayed(r, 220L)
            }
        })
        listCard.addView(searchBox)
        listCard.addView(UiKit.spacer(ctx, 8))

        val fRow1 = UiKit.hRow(ctx)
        val fRow2 = UiKit.hRow(ctx).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                topMargin = UiKit.dp(ctx, 6)
            }
        }
        listOf("ALL" to "Tất cả", "CHECKED" to "Đã ĐD", "PENDING" to "Chưa ĐD").forEachIndexed { idx, (k, label) ->
            val b = UiKit.outlineBtn(ctx, label) {
                filterMode = k
                currentPage = 1
                updateFilterStyles()
                renderParticipantRows()
            }.apply {
                textSize = 12f
                minHeight = UiKit.dp(ctx, 38)
                minimumHeight = UiKit.dp(ctx, 38)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (idx < 2) marginEnd = UiKit.dp(ctx, 6)
                }
            }
            filterBtns[k] = b
            fRow1.addView(b)
        }
        listOf("STAFF" to "Cán bộ / GV", "STUDENT" to "Sinh viên").forEachIndexed { idx, (k, label) ->
            val b = UiKit.outlineBtn(ctx, label) {
                filterMode = k
                currentPage = 1
                updateFilterStyles()
                renderParticipantRows()
            }.apply {
                textSize = 12f
                minHeight = UiKit.dp(ctx, 38)
                minimumHeight = UiKit.dp(ctx, 38)
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    if (idx == 0) marginEnd = UiKit.dp(ctx, 6)
                }
            }
            filterBtns[k] = b
            fRow2.addView(b)
        }
        listCard.addView(fRow1)
        listCard.addView(fRow2)
        listCard.addView(UiKit.spacer(ctx, 8))

        val lc = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        listContainer = lc
        listCard.addView(lc)
        rootList.addView(listCard)

        updateFilterStyles()
        renderParticipantRows()
    }

    private fun renderKpis() {
        val kc = kpiContainer ?: return
        kc.removeAllViews()
        val total = participants.size
        val checked = participants.count { it.checkedInAt.isNotBlank() }
        val staffRows = participants.filter { it.isStaff }
        val stuRows = participants.filter { !it.isStaff }
        val staffIn = staffRows.count { it.checkedInAt.isNotBlank() }
        val stuIn = stuRows.count { it.checkedInAt.isNotBlank() }

        fun pairRow(t1: String, v1: String, c1: Int, t2: String, v2: String, c2: Int) {
            val r = LinearLayout(ctx).apply {
                orientation = LinearLayout.HORIZONTAL
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = UiKit.dp(ctx, 8)
                }
            }
            fun box(t: String, v: String, col: Int, endDp: Int) = UiKit.card(ctx, 10).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, endDp)
                    bottomMargin = 0
                }
                addView(UiKit.mutedText(ctx, t, 11.5f))
                addView(UiKit.titleText(ctx, v, 17.5f, col))
            }
            r.addView(box(t1, v1, c1, 8))
            r.addView(box(t2, v2, c2, 0))
            kc.addView(r)
        }
        pairRow("Đã điểm danh", "$checked / $total", UiKit.EMERALD, "Chưa điểm danh", "${total - checked}", UiKit.AMBER)
        pairRow("Cán bộ / GV", "$staffIn / ${staffRows.size}", UiKit.ACCENT_TEXT, "Sinh viên", "$stuIn / ${stuRows.size}", UiKit.SKY_TEXT)
    }

    private fun updateFilterStyles() {
        val total = participants.size
        val checked = participants.count { it.checkedInAt.isNotBlank() }
        val staffCnt = participants.count { it.isStaff }
        val stuCnt = total - staffCnt
        val labels = mapOf(
            "ALL" to "Tất cả ($total)",
            "CHECKED" to "Đã ĐD ($checked)",
            "PENDING" to "Chưa ĐD (${total - checked})",
            "STAFF" to "Cán bộ ($staffCnt)",
            "STUDENT" to "Sinh viên ($stuCnt)",
        )
        for ((k, btn) in filterBtns) {
            btn.text = labels[k] ?: k
            val active = filterMode == k
            btn.background = UiKit.roundedBg(if (active) UiKit.PRIMARY_FILL else UiKit.SURFACE, 10, ctx, if (active) UiKit.PRIMARY_FILL else UiKit.SLATE_200, 1)
            btn.setTextColor(if (active) UiKit.WHITE else UiKit.SLATE_700)
        }
    }

    private fun renderParticipantRows() {
        val lc = listContainer ?: return
        lc.removeAllViews()
        val q = UiKit.foldVietnamese(searchQuery.trim())
        val filtered = participants.filter { p ->
            val okFilter = when (filterMode) {
                "CHECKED" -> p.checkedInAt.isNotBlank()
                "PENDING" -> p.checkedInAt.isBlank()
                "STAFF" -> p.isStaff
                "STUDENT" -> !p.isStaff
                else -> true
            }
            okFilter && (q.isEmpty() || p.searchKey.contains(q))
        }

        if (filtered.isEmpty()) {
            lc.addView(UiKit.mutedText(ctx, "Không có đại biểu phù hợp.").apply {
                gravity = Gravity.CENTER
                setPadding(0, UiKit.dp(ctx, 14), 0, UiKit.dp(ctx, 14))
            })
            return
        }

        val perPage = 25
        val totalPages = maxOf(1, (filtered.size + perPage - 1) / perPage)
        currentPage = currentPage.coerceIn(1, totalPages)
        val slice = filtered.subList((currentPage - 1) * perPage, minOf(filtered.size, currentPage * perPage))
        val isOpen = selectedConf?.optStr("status") == "OPEN"

        for (p in slice) {
            val row = LinearLayout(ctx).apply {
                orientation = LinearLayout.VERTICAL
                background = UiKit.roundedBg(UiKit.BG, 10, ctx, UiKit.SLATE_200, 1)
                setPadding(UiKit.dp(ctx, 10), UiKit.dp(ctx, 9), UiKit.dp(ctx, 10), UiKit.dp(ctx, 9))
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    bottomMargin = UiKit.dp(ctx, 7)
                }
            }
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, p.fullName, 14f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            if (p.seatCode.isNotBlank()) {
                top.addView(UiKit.badge(ctx, "Ghế ${p.seatCode}", UiKit.SKY_BG, UiKit.ACCENT_TEXT).apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        marginEnd = UiKit.dp(ctx, 5)
                    }
                })
            }
            top.addView(
                UiKit.badge(
                    ctx,
                    if (p.checkedInAt.isNotBlank()) "✓ ${UiKit.formatTimeVN(p.checkedInAt)}" else "Chưa ĐD",
                    if (p.checkedInAt.isNotBlank()) UiKit.EMERALD_BG else UiKit.SLATE_100,
                    if (p.checkedInAt.isNotBlank()) UiKit.EMERALD else UiKit.SLATE_500
                )
            )
            row.addView(top)

            val roleTag = if (p.isStaff) "Cán bộ" else "Sinh viên"
            val subText = listOf(roleTag, p.code, p.department).filter { it.isNotBlank() }.joinToString(" • ")
            row.addView(UiKit.mutedText(ctx, subText, 12f).apply { setPadding(0, UiKit.dp(ctx, 2), 0, UiKit.dp(ctx, 6)) })

            val actions = UiKit.hRow(ctx, Gravity.END)
            actions.addView(UiKit.outlineBtn(ctx, if (p.seatCode.isNotBlank()) "Đổi ghế" else "Gán ghế") {
                promptEditSeat(p)
            }.apply {
                textSize = 12f
                minHeight = UiKit.dp(ctx, 36)
                minimumHeight = UiKit.dp(ctx, 36)
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
            if (p.checkedInAt.isNotBlank()) {
                actions.addView(UiKit.outlineBtn(ctx, "Hủy ĐD", UiKit.ROSE, UiKit.ROSE) {
                    val d = UiKit.confirm(ctx, "Hủy điểm danh", "Hủy trạng thái điểm danh của ${p.fullName}?") {
                        cancelCheckIn(p)
                    }
                    trackDialog(d)
                }.apply {
                    textSize = 12f
                    minHeight = UiKit.dp(ctx, 36)
                    minimumHeight = UiKit.dp(ctx, 36)
                })
            } else if (isOpen) {
                actions.addView(UiKit.outlineBtn(ctx, "✓ Điểm danh", UiKit.EMERALD, UiKit.EMERALD) {
                    manualCheckIn(p)
                }.apply {
                    textSize = 12f
                    minHeight = UiKit.dp(ctx, 36)
                    minimumHeight = UiKit.dp(ctx, 36)
                })
            }
            row.addView(actions)
            lc.addView(row)
        }

        if (totalPages > 1) {
            val nav = UiKit.hRow(ctx)
            nav.addView(UiKit.outlineBtn(ctx, "← Trước") {
                if (currentPage > 1) {
                    currentPage--
                    renderParticipantRows()
                }
            }.apply { isEnabled = currentPage > 1; alpha = if (isEnabled) 1f else 0.45f })
            nav.addView(UiKit.mutedText(ctx, "$currentPage / $totalPages").apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                textAlignment = View.TEXT_ALIGNMENT_CENTER
            })
            nav.addView(UiKit.outlineBtn(ctx, "Sau →") {
                if (currentPage < totalPages) {
                    currentPage++
                    renderParticipantRows()
                }
            }.apply { isEnabled = currentPage < totalPages; alpha = if (isEnabled) 1f else 0.45f })
            lc.addView(nav)
        }
    }

    private fun submitScan(mode: String, value: String) {
        val c = selectedConf ?: return
        val cid = c.optStr("id")
        val debounceKey = "$mode:$cid:${value.trim().uppercase(Locale.ROOT)}"
        val now = SystemClock.elapsedRealtime()
        synchronized(scanCooldownLock) {
            val prev = recentScans[debounceKey]
            if (prev != null && now - prev < 2500L) return
            if (!inFlightKeys.add(debounceKey)) return
            recentScans[debounceKey] = now
        }

        val mySeq = scanSeq.incrementAndGet()
        bannerState = ConfBannerState("⏳ Đang tra cứu...", "Đang xác thực dữ liệu điểm danh Hội nghị...", "", "LOADING")
        applyBannerState()

        val encId = Uri.encode(cid)
        val endpoint = if (mode == "nfc") "/conferences/$encId/scan/nfc" else "/conferences/$encId/scan/auto"
        val payload = JSONObject().put("platform", "ANDROID").put("requestId", UUID.randomUUID().toString())
        if (mode == "nfc") payload.put("uid", value) else payload.put("input", value)

        host.api.runScanAsync {
            try {
                val res = host.api.post(endpoint, payload)
                if (res.code == 0) synchronized(scanCooldownLock) { recentScans.remove(debounceKey) }
                host.runOnUiAlive {
                    if (destroyed || mySeq != scanSeq.get() || selectedConf?.optStr("id") != cid) return@runOnUiAlive
                    if (res.code == 0) {
                        host.vibrate(false)
                        bannerState = ConfBannerState("Mất kết nối mạng", res.message, "", "ROSE")
                        applyBannerState()
                        return@runOnUiAlive
                    }
                    val body = res.json
                    val status = body.optStr("status").uppercase(Locale.ROOT)
                    val p = body.optJSONObject("participant")
                    val pName = p?.optStr("fullName").orEmpty()
                    val pCode = p?.optStr("personCode").orEmpty()
                    val pDept = p?.optStr("department").orEmpty()
                    val pSeat = p?.optStr("seatCode").orEmpty()
                    val pId = p?.optStr("personId").orEmpty()
                    val staff = isStaffType(p?.optStr("personType").orEmpty().ifBlank { body.optStr("personType") })
                    val roleTag = if (pName.isNotBlank()) (if (staff) " [Cán bộ]" else " [Sinh viên]") else ""
                    val meta = listOf(pCode, pDept, res.message).filter { it.isNotBlank() }.joinToString(" • ")

                    when {
                        res.ok && status == "RECORDED" -> {
                            host.vibrate(true)
                            bannerState = ConfBannerState("✓ $pName$roleTag", meta, pSeat, "EMERALD")
                            applyBannerState()
                            scheduleDetailRefresh()
                        }
                        status == "DUPLICATE" -> {
                            host.vibrate(false)
                            bannerState = ConfBannerState("⚠ $pName$roleTag", meta, pSeat, "AMBER")
                            applyBannerState()
                        }
                        status == "PERSON_NOT_REGISTERED_FOR_CONFERENCE" -> {
                            host.vibrate(false)
                            bannerState = ConfBannerState(
                                title = "⚠ ${pName.ifBlank { "Chưa có trong Hội nghị" }}$roleTag",
                                subtitle = meta,
                                seatCode = "",
                                tone = "AMBER",
                                walkInPersonId = pId,
                                walkInLabel = "$pName$roleTag",
                            )
                            applyBannerState()
                        }
                        else -> {
                            host.vibrate(false)
                            bannerState = ConfBannerState("✗ ${res.message.ifBlank { "Không thể điểm danh" }}", listOf(pName, pCode, pDept).filter { it.isNotBlank() }.joinToString(" • "), "", "ROSE")
                            applyBannerState()
                            if (mode == "nfc" && status == "NOT_FOUND" && host.api.session?.canManageStudents == true) {
                                promptBindNfcCard(value)
                            }
                        }
                    }
                }
            } finally {
                inFlightKeys.remove(debounceKey)
            }
        }
    }

    private fun addWalkInAndCheckIn() {
        val cid = selectedConf?.optStr("id")?.ifBlank { null } ?: return
        val personId = bannerState.walkInPersonId.ifBlank { return }
        val label = bannerState.walkInLabel
        bannerWalkInBtn?.isEnabled = false
        val body = JSONObject().put("studentIds", JSONArray().put(personId)).put("autoCheckIn", true)
        host.api.runAsync {
            val res = host.api.post("/conferences/${Uri.encode(cid)}/participants", body)
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                bannerWalkInBtn?.isEnabled = true
                if (res.ok) {
                    host.vibrate(true)
                    bannerState = ConfBannerState("✓ $label", "Đã bổ sung vào Hội nghị & Điểm danh thành công!", "", "EMERALD")
                    applyBannerState()
                    scheduleDetailRefresh(immediate = true)
                } else {
                    host.toast(res.message)
                }
            }
        }
    }

    private fun manualCheckIn(p: ConfParticipantRow) {
        val cid = selectedConf?.optStr("id") ?: return
        host.api.runAsync {
            val res = host.api.post("/conferences/${Uri.encode(cid)}/participants/${Uri.encode(p.id)}/check-in")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                if (res.ok) {
                    host.vibrate(true)
                    host.toast("Đã điểm danh ${p.fullName}")
                    loadParticipants()
                } else host.toast(res.message)
            }
        }
    }

    private fun cancelCheckIn(p: ConfParticipantRow) {
        val cid = selectedConf?.optStr("id") ?: return
        host.api.runAsync {
            val res = host.api.delete("/conferences/${Uri.encode(cid)}/participants/${Uri.encode(p.id)}/check-in")
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                host.toast(res.message)
                if (res.ok) loadParticipants()
            }
        }
    }

    private fun promptEditSeat(p: ConfParticipantRow) {
        val cid = selectedConf?.optStr("id") ?: return
        val input = UiKit.input(ctx, "Mã ghế (VD: A01, để trống = xóa)", p.seatCode).apply { setSingleLine(true) }
        val wrap = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 8), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "${p.fullName} (${p.code})"))
            addView(UiKit.spacer(ctx, 8))
            addView(input)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Cập nhật vị trí ngồi")
            .setView(wrap)
            .setPositiveButton("Lưu") { _, _ ->
                val seat = input.text.toString().trim().uppercase(Locale.ROOT)
                val body = JSONObject().put("seatCode", if (seat.isEmpty()) JSONObject.NULL else seat)
                host.api.runAsync {
                    val res = host.api.patch("/conferences/${Uri.encode(cid)}/participants/${Uri.encode(p.id)}/seat", body)
                    host.runOnUiAlive {
                        if (destroyed) return@runOnUiAlive
                        if (res.ok) {
                            host.toast("Đã cập nhật ghế: ${seat.ifBlank { "Chưa gán" }}")
                            loadParticipants()
                        } else host.toast(res.message)
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .create()
        trackDialog(dlg)
        dlg.show()
    }

    private fun promptBindNfcCard(uid: String) {
        if (bindDialogShowing) return
        bindDialogShowing = true
        val input = UiKit.input(ctx, "Nhập MSSV hoặc Mã CB để gán thẻ $uid").apply { setSingleLine(true) }
        val wrap = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 8), UiKit.dp(ctx, 18), 0)
            addView(UiKit.mutedText(ctx, "Thẻ NFC ($uid) chưa gắn với hồ sơ nào. Nhập MSSV hoặc Mã cán bộ để gán:"))
            addView(UiKit.spacer(ctx, 8))
            addView(input)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Gán thẻ NFC mới")
            .setView(wrap)
            .setPositiveButton("Gán & Điểm danh") { _, _ ->
                val code = input.text.toString().trim()
                if (code.isNotEmpty()) {
                    host.api.runAsync {
                        val r = host.api.patch("/students/${Uri.encode(code)}/rfid", JSONObject().put("rfid", uid))
                        host.runOnUiAlive {
                            if (destroyed) return@runOnUiAlive
                            host.toast(r.message)
                            if (r.ok) {
                                synchronized(scanCooldownLock) { recentScans.clear() }
                                submitScan("nfc", uid)
                            }
                        }
                    }
                }
            }
            .setNegativeButton("Đóng", null)
            .create()
        trackDialog(dlg) { bindDialogShowing = false }
        dlg.show()
    }

    private fun showConferencePicker() {
        val search = UiKit.input(ctx, "Tìm mã hoặc tên Hội nghị...").apply { setSingleLine(true) }
        val listLayout = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        val scroll = ScrollView(ctx).apply { addView(listLayout) }
        val wrap = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 16), UiKit.dp(ctx, 10), UiKit.dp(ctx, 16), UiKit.dp(ctx, 10))
            addView(search)
            addView(scroll)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Chọn Hội nghị (${conferences.size})")
            .setView(wrap)
            .setNegativeButton("Đóng", null)
            .create()
        trackDialog(dlg)

        fun populate(q: String) {
            listLayout.removeAllViews()
            val norm = UiKit.foldVietnamese(q.trim())
            val matches = conferences.filter {
                norm.isEmpty() || UiKit.foldVietnamese("${it.optStr("code")} ${it.optStr("name")} ${it.optStr("location")}").contains(norm)
            }
            if (matches.isEmpty()) {
                listLayout.addView(UiKit.mutedText(ctx, "Không có Hội nghị phù hợp."))
                return
            }
            matches.take(50).forEach { item ->
                val id = item.optStr("id")
                val label = "[${item.optStr("code")}] ${item.optStr("name")} (${UiKit.vnStatus(item.optStr("status"))})"
                val b = UiKit.outlineBtn(ctx, label) {
                    selectedConf = item
                    host.api.lastSelectedConferenceId = id
                    participants = emptyList()
                    currentPage = 1
                    bannerState = ConfBannerState("Sẵn sàng điểm danh Hội nghị", "Chạm thẻ NFC, quét mã QR liên tục hoặc nhập MSSV / Mã CB.")
                    syncKeepAlive()
                    dlg.dismiss()
                    render()
                    loadParticipants()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = UiKit.dp(ctx, 6)
                    }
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

    private fun showConferenceMenu(anchor: View, c: JSONObject) {
        try { activePopup?.dismiss() } catch (_: Exception) {}
        val cid = c.optStr("id")
        val isOpen = c.optStr("status") == "OPEN"
        val popup = PopupMenu(ctx, anchor)
        activePopup = popup
        popup.menu.add(0, 1, 0, "Xuất & chia sẻ Excel (.xlsx)")
        if (host.api.session?.isRealAdmin == true) {
            popup.menu.add(0, 2, 1, if (isOpen) "Đóng Hội nghị" else "Mở Hội nghị")
        }
        popup.menu.add(0, 3, 2, "Làm mới danh sách")
        popup.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> {
                    UiKit.downloadAndShareExcel(
                        host,
                        "/conferences/${Uri.encode(cid)}/export.xlsx",
                        "hoi_nghi_${c.optStr("code").ifBlank { cid }}",
                        isStillValid = { !destroyed }
                    )
                    true
                }
                2 -> {
                    val nextSt = if (isOpen) "CLOSED" else "OPEN"
                    host.api.runAsync {
                        val r = host.api.patch("/conferences/${Uri.encode(cid)}/status", JSONObject().put("status", nextSt))
                        host.runOnUiAlive {
                            if (destroyed) return@runOnUiAlive
                            host.toast(if (r.ok) "Đã cập nhật trạng thái Hội nghị" else r.message)
                            if (r.ok) loadConferences()
                        }
                    }
                    true
                }
                3 -> {
                    loadConferences()
                    true
                }
                else -> false
            }
        }
        popup.show()
    }
}
