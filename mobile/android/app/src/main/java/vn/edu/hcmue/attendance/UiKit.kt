package vn.edu.hcmue.attendance

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.widget.AppCompatEditText
import androidx.core.content.FileProvider
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import com.google.android.material.checkbox.MaterialCheckBox
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject
import java.io.File
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.atomic.AtomicBoolean

fun JSONObject.optStr(key: String, fallback: String = ""): String =
    if (isNull(key)) fallback else optString(key, fallback)

object UiKit {
    @Volatile
    var darkMode: Boolean = false

    val NAVY = Color.parseColor("#1E3A5F")
    val SKY = Color.parseColor("#0284C7")
    val PRIMARY_FILL get() = if (darkMode) Color.parseColor("#0369A1") else NAVY
    val SKY_TEXT get() = if (darkMode) Color.parseColor("#38BDF8") else Color.parseColor("#0369A1")
    val EMERALD_SOLID = Color.parseColor("#047857")
    val ON_NAVY_SUBTEXT = Color.parseColor("#BAE6FD")
    val SKY_BG get() = if (darkMode) Color.parseColor("#082F49") else Color.parseColor("#E0F2FE")
    val SKY_BORDER get() = if (darkMode) Color.parseColor("#0284C7") else Color.parseColor("#7DD3FC")
    val EMERALD get() = if (darkMode) Color.parseColor("#6EE7B7") else Color.parseColor("#047857")
    val EMERALD_BG get() = if (darkMode) Color.parseColor("#064E3B") else Color.parseColor("#DCFCE7")
    val ROSE get() = if (darkMode) Color.parseColor("#FDA4AF") else Color.parseColor("#BE123C")
    val ROSE_BG get() = if (darkMode) Color.parseColor("#4C0519") else Color.parseColor("#FFE4E6")
    val AMBER get() = if (darkMode) Color.parseColor("#FCD34D") else Color.parseColor("#B45309")
    val AMBER_BG get() = if (darkMode) Color.parseColor("#451A03") else Color.parseColor("#FEF3C7")

    val SLATE_900 get() = if (darkMode) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A")
    val SLATE_700 get() = if (darkMode) Color.parseColor("#CBD5E1") else Color.parseColor("#334155")
    val SLATE_500 get() = if (darkMode) Color.parseColor("#94A3B8") else Color.parseColor("#475569")
    val SLATE_200 get() = if (darkMode) Color.parseColor("#334155") else Color.parseColor("#E2E8F0")
    val SLATE_100 get() = if (darkMode) Color.parseColor("#1E293B") else Color.parseColor("#F1F5F9")
    val BG get() = if (darkMode) Color.parseColor("#020617") else Color.parseColor("#F8FAFC")
    val SURFACE get() = if (darkMode) Color.parseColor("#0F172A") else Color.WHITE
    val WHITE = Color.WHITE
    val ACCENT_TEXT get() = if (darkMode) Color.parseColor("#38BDF8") else NAVY

    private val vnTz = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")
    private val utcTz = TimeZone.getTimeZone("UTC")
    private val VN_DATE_REGEX = Regex("^\\d{2}/\\d{2}/\\d{4}$")
    private val DIACRITICS_REGEX = Regex("\\p{InCombiningDiacriticalMarks}+")
    private val SAFE_FILENAME_REGEX = Regex("[^a-zA-Z0-9._-]+")
    private val exportInFlight = AtomicBoolean(false)

    private val isoUtcParser = object : ThreadLocal<SimpleDateFormat>() {
        override fun initialValue(): SimpleDateFormat =
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = utcTz }
    }
    private val isoDateParser = object : ThreadLocal<SimpleDateFormat>() {
        override fun initialValue(): SimpleDateFormat =
            SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = vnTz }
    }
    private val vnDateFmt = object : ThreadLocal<SimpleDateFormat>() {
        override fun initialValue(): SimpleDateFormat =
            SimpleDateFormat("dd/MM/yyyy", Locale.US).apply { timeZone = vnTz }
    }
    private val vnDateTimeFmt = object : ThreadLocal<SimpleDateFormat>() {
        override fun initialValue(): SimpleDateFormat =
            SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.US).apply { timeZone = vnTz }
    }
    private val vnTimeFmt = object : ThreadLocal<SimpleDateFormat>() {
        override fun initialValue(): SimpleDateFormat =
            SimpleDateFormat("HH:mm:ss", Locale.US).apply { timeZone = vnTz }
    }

    fun dp(ctx: Context, value: Int): Int = (value * ctx.resources.displayMetrics.density).toInt()

    fun rippleBorderlessRes(ctx: Context): Int {
        val tv = TypedValue()
        ctx.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, tv, true)
        return tv.resourceId
    }

    fun styleSwipeRefresh(swipe: SwipeRefreshLayout) {
        swipe.setProgressBackgroundColorSchemeColor(SURFACE)
        swipe.setColorSchemeColors(ACCENT_TEXT, EMERALD)
    }

    fun roundedBg(fill: Int, radiusDp: Int, ctx: Context, strokeColor: Int = 0, strokeWidthDp: Int = 0): GradientDrawable {
        return GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(ctx, radiusDp).toFloat()
            setColor(fill)
            if (strokeColor != 0 && strokeWidthDp > 0) {
                setStroke(dp(ctx, strokeWidthDp), strokeColor)
            }
        }
    }

    private fun inputFieldBackground(ctx: Context): StateListDrawable {
        return StateListDrawable().apply {
            addState(
                intArrayOf(android.R.attr.state_focused),
                roundedBg(SLATE_100, 10, ctx, SKY_TEXT, 2)
            )
            addState(
                intArrayOf(),
                roundedBg(SLATE_100, 10, ctx, SLATE_200, 1)
            )
        }
    }

    fun card(ctx: Context, padDp: Int = 14): LinearLayout {
        return LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBg(SURFACE, 14, ctx, SLATE_200, 1)
            setPadding(dp(ctx, padDp), dp(ctx, padDp), dp(ctx, padDp), dp(ctx, padDp))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(ctx, 10)
            }
        }
    }

    fun hRow(ctx: Context, gravity: Int = Gravity.CENTER_VERTICAL): LinearLayout {
        return LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            this.gravity = gravity
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
    }

    fun titleText(ctx: Context, text: String, sizeSp: Float = 16f, color: Int = SLATE_900): TextView {
        return TextView(ctx).apply {
            this.text = text
            textSize = sizeSp
            setTextColor(color)
            setTypeface(null, Typeface.BOLD)
        }
    }

    fun bodyText(ctx: Context, text: String, sizeSp: Float = 13f, color: Int = SLATE_700): TextView {
        return TextView(ctx).apply {
            this.text = text
            textSize = sizeSp
            setTextColor(color)
        }
    }

    fun mutedText(ctx: Context, text: String, sizeSp: Float = 12f): TextView {
        return bodyText(ctx, text, sizeSp, SLATE_500)
    }

    fun badge(ctx: Context, text: String, bgColor: Int, textColor: Int): TextView {
        return TextView(ctx).apply {
            this.text = text
            textSize = 11.5f
            setTextColor(textColor)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(bgColor, 99, ctx)
            setPadding(dp(ctx, 9), dp(ctx, 3), dp(ctx, 9), dp(ctx, 3))
        }
    }

    fun primaryBtn(ctx: Context, label: String, onClick: () -> Unit): Button {
        return Button(ctx).apply {
            text = label
            isAllCaps = false
            textSize = 13.5f
            setTextColor(WHITE)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(PRIMARY_FILL, 10, ctx)
            setPadding(dp(ctx, 14), dp(ctx, 10), dp(ctx, 14), dp(ctx, 10))
            minHeight = dp(ctx, 48)
            minimumHeight = dp(ctx, 48)
            minWidth = dp(ctx, 48)
            minimumWidth = dp(ctx, 48)
            stateListAnimator = null
            setOnClickListener { onClick() }
        }
    }

    fun outlineBtn(ctx: Context, label: String, textColor: Int = ACCENT_TEXT, borderColor: Int = SLATE_200, onClick: () -> Unit): Button {
        return Button(ctx).apply {
            text = label
            isAllCaps = false
            textSize = 12.5f
            setTextColor(textColor)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(SURFACE, 10, ctx, borderColor, 1)
            setPadding(dp(ctx, 12), dp(ctx, 8), dp(ctx, 12), dp(ctx, 8))
            minHeight = dp(ctx, 44)
            minimumHeight = dp(ctx, 44)
            minWidth = dp(ctx, 48)
            minimumWidth = dp(ctx, 48)
            stateListAnimator = null
            setOnClickListener { onClick() }
        }
    }

    fun dangerBtn(ctx: Context, label: String, onClick: () -> Unit): Button {
        return Button(ctx).apply {
            text = label
            isAllCaps = false
            textSize = 12.5f
            setTextColor(ROSE)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(ROSE_BG, 10, ctx)
            setPadding(dp(ctx, 12), dp(ctx, 8), dp(ctx, 12), dp(ctx, 8))
            minHeight = dp(ctx, 44)
            minimumHeight = dp(ctx, 44)
            minWidth = dp(ctx, 48)
            minimumWidth = dp(ctx, 48)
            stateListAnimator = null
            setOnClickListener { onClick() }
        }
    }

    fun input(ctx: Context, hint: String, initial: String = "", inputType: Int = InputType.TYPE_CLASS_TEXT): AppCompatEditText {
        return AppCompatEditText(ctx).apply {
            this.hint = hint
            setText(initial)
            this.inputType = inputType
            textSize = 14f
            setTextColor(SLATE_900)
            setHintTextColor(SLATE_500)
            background = inputFieldBackground(ctx)
            setPadding(dp(ctx, 12), dp(ctx, 10), dp(ctx, 12), dp(ctx, 10))
            minHeight = dp(ctx, 48)
            minimumHeight = dp(ctx, 48)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(ctx, 8)
            }
        }
    }

    fun passwordInput(ctx: Context, hint: String): Pair<LinearLayout, EditText> {
        var visible = false
        val unfocusedBg = roundedBg(SLATE_100, 10, ctx, SLATE_200, 1)
        val focusedBg = roundedBg(SLATE_100, 10, ctx, SKY_TEXT, 2)
        val wrapper = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = unfocusedBg
            minimumHeight = dp(ctx, 48)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(ctx, 8)
            }
        }
        val edit = AppCompatEditText(ctx).apply {
            this.hint = hint
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine(true)
            textSize = 14f
            setTextColor(SLATE_900)
            setHintTextColor(SLATE_500)
            background = null
            minHeight = dp(ctx, 48)
            minimumHeight = dp(ctx, 48)
            setPadding(dp(ctx, 12), dp(ctx, 10), dp(ctx, 6), dp(ctx, 10))
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            setOnFocusChangeListener { _, hasFocus ->
                wrapper.background = if (hasFocus) focusedBg else unfocusedBg
            }
        }
        val toggle = TextView(ctx).apply {
            text = "Hiện"
            textSize = 12.5f
            gravity = Gravity.CENTER
            setTypeface(null, Typeface.BOLD)
            setTextColor(SKY_TEXT)
            minWidth = dp(ctx, 48)
            minHeight = dp(ctx, 48)
            val ripple = rippleBorderlessRes(ctx)
            if (ripple != 0) setBackgroundResource(ripple)
            setPadding(dp(ctx, 10), 0, dp(ctx, 12), 0)
            setOnClickListener {
                visible = !visible
                val sel = edit.selectionEnd.coerceAtLeast(0)
                edit.inputType = if (visible) {
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                } else {
                    InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                }
                edit.setTypeface(Typeface.DEFAULT)
                edit.setSelection(sel.coerceAtMost(edit.text?.length ?: 0))
                text = if (visible) "Ẩn" else "Hiện"
            }
        }
        wrapper.addView(edit)
        wrapper.addView(toggle)
        return wrapper to edit
    }

    fun checkBox(ctx: Context, label: String, checked: Boolean = false): MaterialCheckBox {
        return MaterialCheckBox(ctx).apply {
            text = label
            isChecked = checked
            textSize = 13f
            setTextColor(SLATE_900)
            minHeight = dp(ctx, 44)
        }
    }

    fun dialogBuilder(ctx: Context): MaterialAlertDialogBuilder = MaterialAlertDialogBuilder(ctx)

    fun foldVietnamese(raw: String): String {
        if (raw.isEmpty()) return ""
        val decomposed = Normalizer.normalize(raw, Normalizer.Form.NFD)
        return DIACRITICS_REGEX.replace(decomposed, "")
            .replace('đ', 'd')
            .replace('Đ', 'd')
            .lowercase(Locale.ROOT)
    }

    fun toSafeAsciiFilename(raw: String): String {
        val base = raw.removeSuffix(".xlsx")
        val decomposed = Normalizer.normalize(base, Normalizer.Form.NFD)
        val ascii = DIACRITICS_REGEX.replace(decomposed, "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
        return SAFE_FILENAME_REGEX.replace(ascii, "_")
            .trim('_')
            .take(56)
            .ifBlank { "diem_danh_hcmue" }
    }

    fun downloadAndShareExcel(
        host: AppHost,
        apiPath: String,
        fileName: String,
        isStillValid: () -> Boolean = { true }
    ) {
        val ctx = host.ctx
        if (!exportInFlight.compareAndSet(false, true)) {
            toast(ctx, "Đang xuất tệp Excel...")
            return
        }
        val appCtx = ctx.applicationContext
        toast(ctx, "Đang tải tệp Excel...")
        host.api.runAsync {
            try {
                val (bytes, errMsg) = host.api.getBytesResult(apiPath)
                if (bytes == null || bytes.isEmpty()) {
                    host.runOnUiAlive {
                        if (isStillValid()) toast(ctx, errMsg.ifBlank { "Không thể xuất tệp Excel" })
                    }
                    return@runAsync
                }
                val savedFile = try {
                    val safeBase = toSafeAsciiFilename(fileName)
                    val dir = File(appCtx.cacheDir, "exports").apply { mkdirs() }
                    val file = File(dir, "$safeBase.xlsx")
                    file.writeBytes(bytes)
                    file
                } catch (_: Exception) {
                    null
                }
                host.runOnUiAlive {
                    if (!isStillValid()) return@runOnUiAlive
                    if (savedFile == null) {
                        toast(ctx, "Không thể lưu tệp Excel trên thiết bị")
                        return@runOnUiAlive
                    }
                    try {
                        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", savedFile)
                        val intent = Intent(Intent.ACTION_SEND).apply {
                            type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                            putExtra(Intent.EXTRA_STREAM, uri)
                            clipData = ClipData.newRawUri(savedFile.name, uri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        ctx.startActivity(Intent.createChooser(intent, "Chia sẻ / Mở tệp Excel"))
                    } catch (_: Exception) {
                        toast(ctx, "Không thể mở ứng dụng chia sẻ tệp Excel")
                    }
                }
            } finally {
                exportInFlight.set(false)
            }
        }
    }

    fun divider(ctx: Context): View {
        return View(ctx).apply {
            setBackgroundColor(SLATE_200)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(ctx, 1)
            ).apply {
                topMargin = dp(ctx, 8)
                bottomMargin = dp(ctx, 8)
            }
        }
    }

    fun spacer(ctx: Context, heightDp: Int = 8): View {
        return View(ctx).apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(ctx, heightDp))
        }
    }

    fun toast(ctx: Context, msg: String) {
        Toast.makeText(ctx, msg, Toast.LENGTH_SHORT).show()
    }

    fun confirm(ctx: Context, title: String, message: String, onYes: () -> Unit): AlertDialog {
        val dlg = dialogBuilder(ctx)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("Xác nhận") { _, _ -> onYes() }
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()
        return dlg
    }

    fun formatDateVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            if (VN_DATE_REGEX.matches(clean)) return clean
            val parser = if (clean.contains("T")) isoUtcParser.get() else isoDateParser.get()
            val d = parser?.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            vnDateFmt.get()?.format(d) ?: clean
        } catch (_: Exception) {
            iso.take(10)
        }
    }

    fun formatDateTimeVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            val d = isoUtcParser.get()?.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            vnDateTimeFmt.get()?.format(d) ?: clean
        } catch (_: Exception) {
            iso.take(16)
        }
    }

    fun formatTimeVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            val d = isoUtcParser.get()?.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            vnTimeFmt.get()?.format(d) ?: clean
        } catch (_: Exception) {
            iso
        }
    }

    fun vnStatus(code: String?): String {
        if (code.isNullOrBlank() || code.trim().equals("null", ignoreCase = true)) return "—"
        return when (code.trim().uppercase(Locale.ROOT)) {
            // Session & Round Status
            "OPEN" -> "Đang mở"
            "DRAFT" -> "Bản nháp"
            "PAUSED" -> "Tạm dừng"
            "CLOSED" -> "Đã kết thúc"
            "ARCHIVED" -> "Đã lưu trữ"
            "SINGLE_ROUND", "FREE" -> "Điểm danh 1 lượt"
            "CHECK_IN_OUT" -> "Đầu ca & Cuối ca"
            "MULTI_ROUND" -> "Nhiều lượt"
            "CHECK_IN" -> "Đầu ca (Vào)"
            "CHECK_OUT" -> "Cuối ca (Ra)"
            "STANDARD" -> "Lượt tiêu chuẩn"
            // Attendance & Scan Status
            "SUCCESS" -> "Thành công"
            "RECORDED" -> "Đã điểm danh"
            "COMPLETED" -> "Hoàn thành"
            "DUPLICATE" -> "Đã điểm danh trước đó"
            "MISSING_CHECK_IN" -> "Chưa điểm danh đầu ca"
            "MISSING_CHECK_OUT" -> "Thiếu điểm danh cuối ca"
            "ROUND_CLOSED" -> "Lượt điểm danh đã đóng"
            "ROUND_NOT_FOUND" -> "Không tìm thấy lượt điểm danh"
            "SESSION_CLOSED" -> "Buổi điểm danh đã đóng"
            "SESSION_NOT_FOUND" -> "Không tìm thấy buổi điểm danh"
            "NOT_REGISTERED" -> "Chưa đăng ký hoạt động"
            "NOT_FOUND" -> "Không tìm thấy"
            "STUDENT_NOT_IN_DB" -> "Sinh viên chưa có trong hệ thống"
            "INVALID_UID" -> "UID thẻ không hợp lệ"
            "RFID_REGISTERED" -> "Đã bổ sung thẻ NFC"
            "RFID_REPLACED" -> "Đã thay thế thẻ NFC"
            "RFID_CONFLICT" -> "Thẻ NFC bị trùng lặp"
            // Scan Methods
            "NFC", "RFID" -> "Thẻ NFC"
            "QR" -> "Mã QR"
            "QR_CCCD" -> "Mã QR CCCD"
            "MANUAL", "STUDENT_NO" -> "Nhập MSSV"
            else -> code
        }
    }
}
