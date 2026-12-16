package vn.edu.hcmue.attendance

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

object UiKit {
    var darkMode: Boolean = false

    val NAVY = Color.parseColor("#1E3A5F")
    val NAVY_DARK = Color.parseColor("#152B47")
    val SKY = Color.parseColor("#0284C7")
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
            background = roundedBg(NAVY, 10, ctx)
            setPadding(dp(ctx, 14), dp(ctx, 9), dp(ctx, 14), dp(ctx, 9))
            minHeight = dp(ctx, 38)
            minimumHeight = dp(ctx, 38)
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
        AlertDialog.Builder(ctx)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("Xác nhận") { _, _ -> onYes() }
            .setNegativeButton("Hủy", null)
            .show()
    }

    fun formatDateVN(iso: String?): String {
        if (iso.isNullOrBlank()) return "—"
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
        if (iso.isNullOrBlank()) return "—"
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
        if (iso.isNullOrBlank()) return "—"
        return try {
            val clean = iso.trim()
            val fmtIn = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }
            val d = fmtIn.parse(clean.substring(0, minOf(clean.length, 19))) ?: return clean
            SimpleDateFormat("HH:mm:ss", Locale.US).apply { timeZone = vnTz }.format(d)
        } catch (_: Exception) {
            iso
        }
    }

    fun vnStatus(code: String?): String = when (code?.uppercase()) {
        "REGISTRATION_OPEN" -> "Đang mở đăng ký"
        "IN_PROGRESS" -> "Đang diễn ra"
        "OPEN" -> "Đang mở"
        "CLOSED" -> "Đã kết thúc"
        "COMPLETED" -> "Hoàn thành"
        "DRAFT" -> "Nháp"
        "CANCELLED" -> "Đã hủy"
        "ARCHIVED" -> "Lưu trữ"
        "REGISTERED" -> "Đã đăng ký"
        "APPROVED" -> "Đã duyệt"
        "PENDING" -> "Chờ duyệt"
        "REJECTED" -> "Từ chối"
        "REVOKED" -> "Đã thu hồi"
        "PRESENT" -> "Có mặt"
        "ABSENT" -> "Vắng"
        "UPCOMING" -> "Chưa diễn ra"
        "CHECK_IN_OUT" -> "Đầu ca & Cuối ca"
        "SINGLE_ROUND" -> "Điểm danh 1 lượt"
        "AUTO_REGISTER" -> "Tự động gán thẻ"
        "AUTO_REPLACE" -> "Tự động đổi thẻ"
        "ADMIN_UPDATE" -> "Quản trị cập nhật"
        "ADMIN_REPLACE" -> "Quản trị thay thẻ"
        "ADMIN_REMOVE" -> "Quản trị gỡ thẻ"
        else -> code ?: "—"
    }
}
