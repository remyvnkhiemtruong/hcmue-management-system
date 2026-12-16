package vn.edu.hcmue.attendance

import android.app.DatePickerDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.FileProvider
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

fun JSONObject.optStr(key: String, fallback: String = ""): String =
    if (isNull(key)) fallback else optString(key, fallback)

object UiKit {
    @Volatile
    var darkMode: Boolean = false

    val NAVY = Color.parseColor("#1E3A5F")
    val NAVY_DARK = Color.parseColor("#152B47")
    val SKY = Color.parseColor("#0284C7")
    val EMERALD_SOLID = Color.parseColor("#047857")
    val ON_NAVY_SUBTEXT = Color.parseColor("#BAE6FD")
    val SKY_BG get() = if (darkMode) Color.parseColor("#0C4A6E") else Color.parseColor("#E0F2FE")
    val EMERALD get() = if (darkMode) Color.parseColor("#6EE7B7") else Color.parseColor("#047857")
    val EMERALD_BG get() = if (darkMode) Color.parseColor("#064E3B") else Color.parseColor("#DCFCE7")
    val ROSE get() = if (darkMode) Color.parseColor("#FDA4AF") else Color.parseColor("#BE123C")
    val ROSE_BG get() = if (darkMode) Color.parseColor("#4C0519") else Color.parseColor("#FFE4E6")
    val AMBER get() = if (darkMode) Color.parseColor("#FCD34D") else Color.parseColor("#B45309")
    val AMBER_BG get() = if (darkMode) Color.parseColor("#451A03") else Color.parseColor("#FEF3C7")

    val SLATE_900 get() = if (darkMode) Color.parseColor("#F8FAFC") else Color.parseColor("#0F172A")
    val SLATE_700 get() = if (darkMode) Color.parseColor("#CBD5E1") else Color.parseColor("#334155")
    val SLATE_500 get() = if (darkMode) Color.parseColor("#94A3B8") else Color.parseColor("#64748B")
    val SLATE_200 get() = if (darkMode) Color.parseColor("#334155") else Color.parseColor("#E2E8F0")
    val SLATE_100 get() = if (darkMode) Color.parseColor("#1E293B") else Color.parseColor("#F1F5F9")
    val BG get() = if (darkMode) Color.parseColor("#020617") else Color.parseColor("#F8FAFC")
    val SURFACE get() = if (darkMode) Color.parseColor("#0F172A") else Color.WHITE
    val WHITE = Color.WHITE
    val ACCENT_TEXT get() = if (darkMode) Color.parseColor("#38BDF8") else NAVY

    private val vnTz = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")

    val VN_ETHNICITIES: List<String> = listOf(
        "Kinh", "Tày", "Thái", "Hoa", "Khơ-me", "Mường", "Nùng", "Hmông", "Dao", "Gia-rai",
        "Ngái", "Ê-đê", "Ba-na", "Xơ-đăng", "Sán Chay", "Cơ-ho", "Chăm", "Sán Dìu", "Hrê", "Mnông",
        "Ra-glai", "Xtiêng", "Bru-Vân Kiều", "Thổ", "Giáy", "Cơ-tu", "Gié-Triêng", "Mạ", "Khơ-mú", "Co",
        "Tà-ôi", "Chơ-ro", "Kháng", "Xinh-mun", "Hà Nhì", "Chu-ru", "Lào", "La Chí", "La Ha", "Phù Lá",
        "La Hủ", "Lự", "Lô Lô", "Chứt", "Mảng", "Pà Thẻn", "Cơ Lao", "Cống", "Bố Y", "Si La",
        "Pu Péo", "Brâu", "Ơ Đu", "Rơ-măm", "Người nước ngoài", "Khác"
    )

    fun dp(ctx: Context, value: Int): Int = (value * ctx.resources.displayMetrics.density).toInt()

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
            textSize = 11f
            setTextColor(textColor)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(bgColor, 99, ctx)
            setPadding(dp(ctx, 8), dp(ctx, 3), dp(ctx, 8), dp(ctx, 3))
        }
    }

    fun primaryBtn(ctx: Context, label: String, onClick: () -> Unit): Button {
        return Button(ctx).apply {
            text = label
            isAllCaps = false
            textSize = 13f
            setTextColor(WHITE)
            setTypeface(null, Typeface.BOLD)
            background = roundedBg(if (darkMode) SKY else NAVY, 10, ctx)
            setPadding(dp(ctx, 14), dp(ctx, 9), dp(ctx, 14), dp(ctx, 9))
            minHeight = dp(ctx, 38)
            minimumHeight = dp(ctx, 38)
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
            setPadding(dp(ctx, 11), dp(ctx, 7), dp(ctx, 11), dp(ctx, 7))
            minHeight = dp(ctx, 36)
            minimumHeight = dp(ctx, 36)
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
            setPadding(dp(ctx, 11), dp(ctx, 7), dp(ctx, 11), dp(ctx, 7))
            minHeight = dp(ctx, 36)
            minimumHeight = dp(ctx, 36)
            stateListAnimator = null
            setOnClickListener { onClick() }
        }
    }

    fun input(ctx: Context, hint: String, initial: String = "", inputType: Int = InputType.TYPE_CLASS_TEXT): EditText {
        return EditText(ctx).apply {
            this.hint = hint
            setText(initial)
            this.inputType = inputType
            textSize = 13.5f
            setTextColor(SLATE_900)
            setHintTextColor(SLATE_500)
            background = roundedBg(SLATE_100, 10, ctx, SLATE_200, 1)
            setPadding(dp(ctx, 12), dp(ctx, 9), dp(ctx, 12), dp(ctx, 9))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(ctx, 8)
            }
        }
    }

    fun checkBox(ctx: Context, label: String, checked: Boolean = false): CheckBox {
        return CheckBox(ctx).apply {
            text = label
            isChecked = checked
            textSize = 13f
            setTextColor(SLATE_900)
        }
    }

    fun dialogBuilder(ctx: Context): MaterialAlertDialogBuilder = MaterialAlertDialogBuilder(ctx)

    fun datePickerField(
        ctx: Context,
        label: String,
        initialIso: String = "",
        allowClear: Boolean = false,
        onPicked: (String) -> Unit
    ): LinearLayout {
        var currentIso = normalizeToIsoDate(initialIso)
        val row = LinearLayout(ctx).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = roundedBg(SLATE_100, 10, ctx, SLATE_200, 1)
            setPadding(dp(ctx, 12), dp(ctx, 9), dp(ctx, 10), dp(ctx, 9))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(ctx, 8)
            }
        }
        val tv = TextView(ctx).apply {
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val clearBtn = TextView(ctx).apply {
            text = "✕"
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setTextColor(SLATE_500)
            setPadding(dp(ctx, 8), dp(ctx, 2), dp(ctx, 4), dp(ctx, 2))
        }

        fun updateDisplay() {
            if (currentIso.isBlank()) {
                tv.text = "$label: Chọn ngày..."
                tv.setTextColor(SLATE_500)
                clearBtn.visibility = View.GONE
            } else {
                tv.text = "$label: ${formatDateVN(currentIso)}"
                tv.setTextColor(SLATE_900)
                clearBtn.visibility = if (allowClear) View.VISIBLE else View.GONE
            }
        }
        updateDisplay()

        val openPicker = View.OnClickListener {
            val cal = Calendar.getInstance(vnTz)
            if (currentIso.matches(Regex("^\\d{4}-\\d{2}-\\d{2}$"))) {
                val parts = currentIso.split("-")
                cal.set(parts[0].toInt(), parts[1].toInt() - 1, parts[2].toInt())
            }
            DatePickerDialog(
                ctx,
                { _, y, m, d ->
                    currentIso = "%04d-%02d-%02d".format(y, m + 1, d)
                    updateDisplay()
                    onPicked(currentIso)
                },
                cal.get(Calendar.YEAR),
                cal.get(Calendar.MONTH),
                cal.get(Calendar.DAY_OF_MONTH)
            ).show()
        }
        row.setOnClickListener(openPicker)
        tv.setOnClickListener(openPicker)
        clearBtn.setOnClickListener {
            currentIso = ""
            updateDisplay()
            onPicked("")
        }
        row.addView(tv)
        row.addView(clearBtn)
        return row
    }

    fun normalizeToIsoDate(raw: String?): String {
        if (raw.isNullOrBlank() || raw.trim().equals("null", ignoreCase = true)) return ""
        val s = raw.trim()
        val isoMatch = Regex("^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})").find(s)
        if (isoMatch != null) {
            return "%04d-%02d-%02d".format(
                isoMatch.groupValues[1].toInt(),
                isoMatch.groupValues[2].toInt(),
                isoMatch.groupValues[3].toInt()
            )
        }
        val vnMatch = Regex("^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4})$").find(s)
        if (vnMatch != null) {
            return "%04d-%02d-%02d".format(
                vnMatch.groupValues[3].toInt(),
                vnMatch.groupValues[2].toInt(),
                vnMatch.groupValues[1].toInt()
            )
        }
        return ""
    }

    fun isoToDobVN(iso: String): String {
        if (iso.isBlank()) return ""
        val m = Regex("^(\\d{4})-(\\d{2})-(\\d{2})$").find(iso.trim()) ?: return iso.trim()
        return "${m.groupValues[3]}/${m.groupValues[2]}/${m.groupValues[1]}"
    }

    fun todayIsoVN(): String {
        val cal = Calendar.getInstance(vnTz)
        return "%04d-%02d-%02d".format(
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        )
    }

    fun copyToClipboard(ctx: Context, label: String, text: String) {
        try {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText(label, text))
            toast(ctx, "Đã sao chép: $label")
        } catch (_: Exception) {
            toast(ctx, "Không thể sao chép vào bộ nhớ tạm")
        }
    }

    fun downloadAndShareExcel(host: AppHost, apiPath: String, fileName: String) {
        val ctx = host.activity
        toast(ctx, "Đang tải tệp Excel...")
        host.api.runAsync {
            val bytes = host.api.getBytes(apiPath)
            if (bytes == null || bytes.isEmpty()) {
                host.runOnUiAlive { toast(ctx, "Không thể xuất tệp Excel") }
                return@runAsync
            }
            val savedFile = try {
                val safeBase = fileName.removeSuffix(".xlsx")
                    .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    .take(48)
                    .ifBlank { "hcmue-export" }
                val dir = File(ctx.cacheDir, "exports").apply { mkdirs() }
                val file = File(dir, "$safeBase.xlsx")
                file.writeBytes(bytes)
                file
            } catch (_: Exception) {
                null
            }
            host.runOnUiAlive {
                if (savedFile == null) {
                    toast(ctx, "Lỗi lưu tệp Excel")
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
                } catch (e: Exception) {
                    toast(ctx, e.message ?: "Lỗi chia sẻ tệp Excel")
                }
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

    fun confirm(ctx: Context, title: String, message: String, onYes: () -> Unit) {
        dialogBuilder(ctx)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("Xác nhận") { _, _ -> onYes() }
            .setNegativeButton("Hủy", null)
            .show()
    }

    fun formatDateVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            if (clean.matches(Regex("^\\d{2}/\\d{2}/\\d{4}$"))) return clean
            val fmtIn = if (clean.contains("T")) {
                SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            } else {
                SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = vnTz }
            }
            val d = fmtIn.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            SimpleDateFormat("dd/MM/yyyy", Locale.US).apply { timeZone = vnTz }.format(d)
        } catch (_: Exception) {
            iso.take(10)
        }
    }

    fun formatDateTimeVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            val fmtIn = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            val d = fmtIn.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.US).apply { timeZone = vnTz }.format(d)
        } catch (_: Exception) {
            iso.take(16)
        }
    }

    fun formatTimeVN(iso: String?): String {
        if (iso.isNullOrBlank() || iso.trim().equals("null", ignoreCase = true)) return "—"
        return try {
            val clean = iso.trim()
            val fmtIn = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            val d = fmtIn.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            SimpleDateFormat("HH:mm:ss", Locale.US).apply { timeZone = vnTz }.format(d)
        } catch (_: Exception) {
            iso
        }
    }

    fun shiftSessionOrder(label: String?): Int {
        val s = (label ?: "").lowercase()
        return when {
            s.contains("sáng") || s.contains("sang") -> 0
            s.contains("chiều") || s.contains("chieu") -> 1
            s.contains("tối") || s.contains("toi") -> 2
            else -> 3
        }
    }

    fun sortShifts(shifts: List<JSONObject>): List<JSONObject> =
        shifts.sortedWith(
            compareBy<JSONObject> { it.optStr("shiftDate").take(10) }
                .thenBy { shiftSessionOrder(it.optStr("sessionLabel")) }
                .thenBy { it.optStr("timeRange") }
        )

    fun vnStatus(code: String?): String {
        if (code.isNullOrBlank() || code.trim().equals("null", ignoreCase = true)) return "—"
        return when (code.trim().uppercase()) {
            // Audit Actions & Targets
            "ATTENDANCE_RECORD_DELETE" -> "Xóa lượt điểm danh"
            "ATTENDANCE_RECORD" -> "Lượt điểm danh"
            "ATTENDANCE_SESSION" -> "Buổi điểm danh"
            "SESSION_CREATE" -> "Tạo buổi điểm danh"
            "SESSION_UPDATE" -> "Cập nhật buổi điểm danh"
            "SESSION_CLOSE" -> "Kết thúc buổi điểm danh"
            "SESSION_OPEN" -> "Mở buổi điểm danh"
            "SESSION_ARCHIVE" -> "Lưu trữ buổi điểm danh"
            "SESSION_DELETE" -> "Xóa buổi điểm danh"
            "SESSION_APPROVE_COMPLETED_VOLUNTEER" -> "Duyệt ngày TN buổi điểm danh"
            "STUDENT_PERMISSIONS_UPDATE" -> "Cập nhật phân quyền sinh viên"
            "STUDENT_ACCOUNT_LOCK" -> "Khóa tài khoản sinh viên"
            "STUDENT_ACCOUNT_UNLOCK" -> "Mở khóa tài khoản sinh viên"
            "STUDENT_PROFILE_UPDATE" -> "Cập nhật hồ sơ sinh viên"
            "STUDENT_PASSWORD_RESET" -> "Đặt lại mật khẩu sinh viên"
            "STUDENT_CREATE" -> "Thêm hồ sơ sinh viên"
            "STUDENT_UPDATE" -> "Cập nhật hồ sơ sinh viên"
            "QR_CCCD" -> "Mã QR CCCD"
            "ACTIVITY_CREATE" -> "Tạo hoạt động tình nguyện"
            "ACTIVITY_UPDATE" -> "Cập nhật hoạt động tình nguyện"
            "ACTIVITY_DELETE" -> "Xóa hoạt động tình nguyện"
            "ACTIVITY_ARCHIVE" -> "Lưu trữ hoạt động tình nguyện"
            "ACTIVITY_APPROVE" -> "Duyệt ngày tình nguyện"
            "ACTIVITY_APPROVE_BULK" -> "Duyệt hàng loạt ngày TN"
            "ACTIVITY_REJECT" -> "Từ chối xét duyệt hoạt động"
            "ACTIVITY_REGISTRATION_DELETE" -> "Xóa đăng ký hoạt động"
            "ACTIVITY_REGISTRATION" -> "Đăng ký hoạt động"
            "APPROVAL_REVOKE" -> "Thu hồi xét duyệt"
            "SHIFT_UPDATE" -> "Cập nhật ca trực"
            "SHIFT_DELETE" -> "Xóa ca trực"
            "GROUP_CREATE" -> "Tạo nhóm công việc"
            "GROUP_DELETE" -> "Xóa nhóm công việc"
            "SHIFT_REGISTRATION_CREATE" -> "Bổ sung SV vào ca"
            "SHIFT_REGISTRATION_DELETE" -> "Xóa SV khỏi ca"
            "VOLUNTEER_RECORD_CREATE" -> "Ghi nhận ngày tình nguyện"
            "VOLUNTEER_RECORD_DELETE" -> "Xóa kết quả tình nguyện"
            "DEVICE_PAIR" -> "Ghép nối thiết bị quét"
            "DEVICE_UPDATE" -> "Cập nhật thiết bị quét"
            "DEVICE_DELETE" -> "Xóa thiết bị quét"
            "SETTINGS_UPDATE" -> "Cập nhật cài đặt hệ thống"
            "SYSTEM_SETTINGS" -> "Cài đặt hệ thống"
            "ADMIN_LOGIN" -> "Đăng nhập"
            "ADMIN_LOGOUT" -> "Đăng xuất"
            "ADMIN_CREATE" -> "Tạo tài khoản quản trị"
            "ADMIN_DELETE" -> "Xóa tài khoản quản trị"
            "ADMIN_UPDATE_ACCOUNT" -> "Cập nhật tài khoản quản trị"
            "ADMIN_PROFILE_UPDATE" -> "Cập nhật hồ sơ quản trị"
            "ADMIN_CHANGE_PASSWORD" -> "Đổi mật khẩu quản trị"
            "ADMIN_RFID_UPDATE" -> "Quản trị cập nhật RFID"
            "RFID_UPDATE" -> "Cập nhật RFID"
            "RFID_REMOVE" -> "Gỡ thẻ RFID"
            // Target Types
            "STUDENT" -> "Sinh viên"
            "ACTIVITY" -> "Hoạt động tình nguyện"
            "ACTIVITY_APPROVAL" -> "Xét duyệt hoạt động"
            "ACTIVITY_SHIFT" -> "Ca tình nguyện"
            "ACTIVITY_GROUP" -> "Nhóm công việc"
            "ACTIVITY_SHIFT_REGISTRATION" -> "Đăng ký ca"
            "VOLUNTEER_RECORD" -> "Kết quả tình nguyện"
            "SESSION" -> "Buổi điểm danh"
            "DEVICE" -> "Thiết bị"
            "ADMIN" -> "Tài khoản quản trị"
            // RFID Update Types
            "AUTO_REGISTER" -> "Tự động bổ sung"
            "AUTO_REPLACE" -> "Tự động thay thế"
            "ADMIN_UPDATE" -> "Quản trị cập nhật"
            "ADMIN_REPLACE" -> "Quản trị thay thế"
            "ADMIN_REMOVE" -> "Quản trị gỡ thẻ"
            "ADMIN_RESTORE" -> "Khôi phục thẻ"
            "GOOGLE_SHEETS_IMPORT" -> "Đồng bộ Google Sheets"
            "EXCEL_IMPORT" -> "Nhập từ Excel"
            // Activity & Session Status
            "DRAFT" -> "Nháp"
            "REGISTRATION_OPEN" -> "Đang mở đăng ký"
            "REGISTRATION_CLOSED" -> "Đã đóng đăng ký"
            "IN_PROGRESS" -> "Đang diễn ra"
            "PENDING_APPROVAL" -> "Chờ xét duyệt"
            "COMPLETED" -> "Hoàn thành"
            "CANCELLED" -> "Đã hủy"
            "ARCHIVED" -> "Đã lưu trữ"
            "OPEN" -> "Đang mở"
            "PAUSED" -> "Tạm dừng"
            "CLOSED" -> "Đã kết thúc"
            "SINGLE_ROUND", "FREE" -> "Điểm danh 1 lượt"
            "CHECK_IN_OUT" -> "Đầu ca & Cuối ca"
            // Approval & Scan Status
            "PENDING" -> "Chờ duyệt"
            "APPROVED" -> "Đã duyệt"
            "REJECTED" -> "Từ chối"
            "REVOKED" -> "Đã thu hồi"
            "SUCCESS" -> "Thành công"
            "CONFLICT" -> "Xung đột"
            "RFID_REGISTERED" -> "Đã bổ sung thẻ"
            "RFID_REPLACED" -> "Đã thay thế thẻ"
            "RFID_CONFLICT" -> "Xung đột thẻ"
            "NOT_FOUND" -> "Không tìm thấy"
            "STUDENT_NOT_IN_DB" -> "Sinh viên chưa có trong hệ thống"
            "SESSION_NOT_FOUND" -> "Không tìm thấy buổi điểm danh"
            "INVALID_UID" -> "UID không hợp lệ"
            "RECORDED" -> "Đã điểm danh"
            "DUPLICATE" -> "Đã điểm danh trước đó"
            "MISSING_CHECK_IN" -> "Chưa điểm danh đầu ca"
            "ROUND_CLOSED" -> "Lượt điểm danh đã đóng"
            "SESSION_CLOSED" -> "Buổi điểm danh đã đóng"
            "NOT_REGISTERED" -> "Chưa đăng ký hoạt động"
            "MANUAL" -> "Nhập thủ công"
            "REGISTERED" -> "Đã đăng ký"
            "WAITLISTED" -> "Danh sách chờ"
            "PRESENT" -> "Có mặt"
            "ABSENT" -> "Vắng"
            "UPCOMING" -> "Chưa diễn ra"
            // Scan Types
            "NFC" -> "Thẻ NFC"
            "QR" -> "Mã QR"
            "STUDENT_NO" -> "Nhập MSSV"
            // Device Types & Platforms
            "WEB_KIOSK" -> "Trạm quét Web"
            "MOBILE_HANDHELD" -> "Điện thoại"
            "DESKTOP_APP" -> "Ứng dụng máy tính"
            "LOCAL_BRIDGE", "PC_BRIDGE" -> "Đầu đọc máy tính"
            "WEB" -> "Trình duyệt"
            "MOBILE_WEB" -> "Trình duyệt di động"
            "ANDROID" -> "Android"
            "WINDOWS" -> "Windows"
            "MACOS" -> "macOS"
            "LINUX" -> "Linux"
            // Sources
            "DATABASE" -> "Cơ sở dữ liệu"
            "VINAID_API" -> "Hệ thống VinaID"
            "ADMIN_PANEL" -> "Trang quản trị"
            "EXCEL_DATA", "EXCEL_SHEET2" -> "Dữ liệu Excel"
            "ACTIVITY_APPROVAL_SOURCE" -> "Xét duyệt hoạt động"
            "ADMIN_MANUAL" -> "Quản trị thêm"
            "QR_DIRECT", "QR_BASE64" -> "Mã QR"
            "QR_FIXED" -> "Mã QR cố định"
            // HCMUE Roles
            "SUPER_ADMIN", "QUAN_TRI" -> "Quản trị viên cao nhất"
            "BAN_GIAM_HIEU" -> "Ban Giám hiệu / Hội đồng Trường"
            "DOAN_THE" -> "Đảng ủy / Đoàn thể"
            "PHONG_CHUC_NANG" -> "Phòng chức năng"
            "KHOA_TO" -> "Khoa, Tổ trực thuộc"
            "TRUONG_TRUNG_TAM_VIEN" -> "Trường, Trung tâm, Viện"
            "PHAN_HIEU" -> "Phân hiệu"
            "NGHIEN_CUU_SINH" -> "Nghiên cứu sinh"
            "HOC_VIEN_CAO_HOC" -> "Học viên cao học"
            "SINH_VIEN" -> "Sinh viên"
            else -> code
        }
    }
}
