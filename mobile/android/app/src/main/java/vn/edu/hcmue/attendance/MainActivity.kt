package vn.edu.hcmue.attendance

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ArrayAdapter
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.ceil

data class RoundItem(
    val id: String,
    val roundNumber: Int,
    val roundName: String,
    val roundType: String,
    val status: String
)

data class SessionItem(
    val id: String,
    val name: String,
    val sessionType: String,
    val status: String,
    val createdAt: String,
    val recordCount: Int,
    val rounds: List<RoundItem>
)

data class SummaryItem(
    val studentNo: String,
    val fullName: String,
    val department: String,
    val checkInTime: String,
    val checkOutTime: String,
    val durationMinutes: Int?,
    val status: String
)

class MainActivity : AppCompatActivity(), NfcAdapter.ReaderCallback {

    private val defaultServer = "https://tinhnguyen.tmkhiem.id.vn"
    private val appVersion = "1.3.5"
    private val prefs by lazy { getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE) }
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val vnTz = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")

    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    private val httpClient: OkHttpClient by lazy {
        loadCookiesFromPrefs()
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .cookieJar(object : CookieJar {
                override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                    val existing = cookieStore[url.host]?.toMutableList() ?: mutableListOf()
                    for (c in cookies) {
                        existing.removeAll { it.name == c.name }
                        existing.add(c)
                    }
                    cookieStore[url.host] = existing
                    saveCookiesToPrefs()
                }
                override fun loadForRequest(url: HttpUrl): List<Cookie> {
                    return cookieStore[url.host] ?: emptyList()
                }
            })
            .build()
    }

    private fun saveCookiesToPrefs() {
        try {
            val root = JSONObject()
            for ((host, list) in cookieStore) {
                val arr = JSONArray()
                for (c in list) {
                    val o = JSONObject()
                    o.put("name", c.name)
                    o.put("value", c.value)
                    o.put("domain", c.domain)
                    o.put("path", c.path)
                    o.put("expiresAt", c.expiresAt)
                    o.put("secure", c.secure)
                    o.put("httpOnly", c.httpOnly)
                    arr.put(o)
                }
                root.put(host, arr)
            }
            prefs.edit().putString("saved_cookies", root.toString()).apply()
        } catch (_: Exception) {
        }
    }

    private fun loadCookiesFromPrefs() {
        try {
            val raw = prefs.getString("saved_cookies", null) ?: return
            val root = JSONObject(raw)
            val keys = root.keys()
            while (keys.hasNext()) {
                val host = keys.next()
                val arr = root.optJSONArray(host) ?: continue
                val list = mutableListOf<Cookie>()
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val b = Cookie.Builder()
                        .name(o.getString("name"))
                        .value(o.getString("value"))
                        .domain(o.optString("domain", host))
                        .path(o.optString("path", "/"))
                        .expiresAt(o.optLong("expiresAt", System.currentTimeMillis() + 30L * 86400_000L))
                    if (o.optBoolean("secure", false)) b.secure()
                    if (o.optBoolean("httpOnly", false)) b.httpOnly()
                    list.add(b.build())
                }
                if (list.isNotEmpty()) cookieStore[host] = list
            }
        } catch (_: Exception) {
        }
    }

    private var nfcAdapter: NfcAdapter? = null
    private var lastUid = ""
    private var lastUidRound = ""
    private var lastUidTime = 0L

    private var serverUrl = defaultServer
    private var deviceToken: String? = null
    private var isLoggedIn = false

    private val sessionsList = mutableListOf<SessionItem>()
    private var selectedSessionId: String? = null
    private var selectedRoundId: String? = null
    private var showingSummaryTab = true

    private val summaryItemsAll = mutableListOf<SummaryItem>()
    private var summaryIsSingle = false
    private var summaryStatusFilter = "ALL" // ALL | COMPLETED | MISSING_CHECK_OUT
    private var summarySearchQuery = ""
    private var summaryPage = 1
    private val summaryPageSize = 50

    private lateinit var lblAccount: TextView
    private lateinit var lblOpenCount: TextView
    private lateinit var lblNfcStatus: TextView
    private lateinit var lblSessionName: TextView
    private lateinit var lblSessionMeta: TextView
    private lateinit var btnPickSession: Button
    private lateinit var btnRoundIn: Button
    private lateinit var btnRoundOut: Button
    private lateinit var lblActiveRound: TextView
    private lateinit var inputCode: EditText
    private lateinit var resultCard: LinearLayout
    private lateinit var lblResultBadge: TextView
    private lateinit var lblResultName: TextView
    private lateinit var lblResultDetail: TextView
    private lateinit var lblStats: TextView
    private lateinit var btnTabSummary: Button
    private lateinit var btnTabHistory: Button
    private lateinit var summaryControlsBox: LinearLayout
    private lateinit var inputSearchStudent: EditText
    private lateinit var filterRow: LinearLayout
    private lateinit var btnFilterAll: Button
    private lateinit var btnFilterDone: Button
    private lateinit var btnFilterMiss: Button
    private lateinit var summaryContainer: LinearLayout
    private lateinit var paginationRow: LinearLayout
    private lateinit var btnPrevPage: Button
    private lateinit var lblPageInfo: TextView
    private lateinit var btnNextPage: Button
    private lateinit var historyContainer: LinearLayout

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (isLoggedIn) fetchSessions()
            uiHandler.postDelayed(this, 15_000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        serverUrl = prefs.getString("server_url", defaultServer) ?: defaultServer
        deviceToken = prefs.getString("device_token", null)
        nfcAdapter = NfcAdapter.getDefaultAdapter(this)

        setContentView(buildMainUi())
        updateNfcStatusLabel()
        checkForUpdate(manual = false)

        if (!deviceToken.isNullOrBlank()) {
            isLoggedIn = true
            lblAccount.text = "Thiết bị đã ghép nối • $serverUrl"
            KeepAliveService.start(this)
            fetchSessions()
        } else if (!prefs.getString("saved_cookies", null).isNullOrBlank()) {
            isLoggedIn = true
            val savedLabel = prefs.getString("account_label", "Phiên đã lưu") ?: "Phiên đã lưu"
            lblAccount.text = "$savedLabel • $serverUrl"
            KeepAliveService.start(this)
            fetchSessions()
        } else {
            showAuthDialog()
        }
    }

    override fun onResume() {
        super.onResume()
        updateNfcStatusLabel()
        nfcAdapter?.enableReaderMode(
            this,
            this,
            NfcAdapter.FLAG_READER_NFC_A or
                NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or
                NfcAdapter.FLAG_READER_NFC_V or
                NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS,
            null
        )
        uiHandler.post(pollRunnable)
    }

    override fun onPause() {
        super.onPause()
        nfcAdapter?.disableReaderMode(this)
        uiHandler.removeCallbacks(pollRunnable)
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun cardBg(fillHex: String, strokeHex: String, radiusDp: Int = 14, strokeDp: Int = 1): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(fillHex))
            setStroke(dp(strokeDp), Color.parseColor(strokeHex))
            cornerRadius = dp(radiusDp).toFloat()
        }
    }

    private fun stylePillButton(btn: Button, fillHex: String, strokeHex: String, textHex: String, radiusDp: Int = 10) {
        btn.isAllCaps = false
        btn.stateListAnimator = null
        btn.minHeight = 0
        btn.minimumHeight = 0
        btn.minWidth = 0
        btn.minimumWidth = 0
        btn.background = cardBg(fillHex, strokeHex, radiusDp)
        btn.setTextColor(Color.parseColor(textHex))
    }

    private fun normalizeVn(raw: String): String {
        val decomposed = Normalizer.normalize(raw, Normalizer.Form.NFD)
        return decomposed.replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
            .replace("đ", "d")
            .replace("Đ", "D")
            .lowercase(Locale.US)
            .trim()
    }

    private fun formatIsoVn(iso: String?, withDate: Boolean = false): String {
        if (iso.isNullOrBlank()) return "—"
        val patterns = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSSXXX",
            "yyyy-MM-dd'T'HH:mm:ssXXX"
        )
        for (p in patterns) {
            try {
                val parser = SimpleDateFormat(p, Locale.US)
                if (p.endsWith("'Z'")) parser.timeZone = TimeZone.getTimeZone("UTC")
                val dt = parser.parse(iso)
                if (dt != null) {
                    val outFmt = SimpleDateFormat(if (withDate) "dd/MM/yyyy HH:mm:ss" else "HH:mm:ss", Locale.US)
                    outFmt.timeZone = vnTz
                    return outFmt.format(dt)
                }
            } catch (_: Exception) {
            }
        }
        return if (iso.length >= 19) iso.substring(11, 19) else iso
    }

    private fun isSingleRound(sess: SessionItem?): Boolean {
        if (sess == null) return false
        return sess.sessionType.equals("SINGLE_ROUND", true) ||
            sess.sessionType.equals("FREE", true) ||
            sess.rounds.size <= 1
    }

    private fun isRoundCheckOut(r: RoundItem): Boolean {
        val rt = r.roundType.uppercase(Locale.US)
        if (rt == "CHECK_OUT") return true
        if (rt == "CHECK_IN" || rt == "SINGLE") return false
        val name = r.roundName.lowercase(Locale.getDefault())
        return r.roundNumber == 2 || name.contains("cuối ca") || name.contains("check-out") || name.contains("(ra)")
    }

    private fun currentSession(): SessionItem? = sessionsList.firstOrNull { it.id == selectedSessionId }

    private fun isNewerVersion(remote: String, local: String): Boolean {
        val r = remote.trim().removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
        val l = local.trim().removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
        val n = maxOf(r.size, l.size)
        for (i in 0 until n) {
            val rv = if (i < r.size) r[i] else 0
            val lv = if (i < l.size) l[i] else 0
            if (rv != lv) return rv > lv
        }
        return false
    }

    private fun checkForUpdate(manual: Boolean) {
        val base = serverUrl.trimEnd('/')
        ioExecutor.execute {
            try {
                val req = Request.Builder().url("$base/api/app-version").get().build()
                httpClient.newCall(req).execute().use { resp ->
                    val raw = resp.body?.string() ?: "{}"
                    if (!resp.isSuccessful) {
                        if (manual) {
                            uiHandler.post {
                                Toast.makeText(this, "Không thể kiểm tra cập nhật từ máy chủ.", Toast.LENGTH_SHORT).show()
                            }
                        }
                        return@execute
                    }
                    val obj = JSONObject(raw)
                    val latest = obj.optString("latestVersion", "")
                    val notes = obj.optString("releaseNotes", "")
                    val downloads = obj.optJSONObject("downloads")
                    val apkUrl = downloads?.optString("android", "")?.ifBlank { "$base/downloads/HCMUE-DiemDanh-Android.apk" }
                        ?: "$base/downloads/HCMUE-DiemDanh-Android.apk"
                    if (latest.isNotBlank() && isNewerVersion(latest, appVersion)) {
                        uiHandler.post {
                            AlertDialog.Builder(this)
                                .setTitle("Có phiên bản mới v$latest")
                                .setMessage("Phiên bản hiện tại: v$appVersion\n\n$notes")
                                .setPositiveButton("Cập nhật ngay") { _, _ ->
                                    downloadAndInstallApk(apkUrl, latest)
                                }
                                .setNegativeButton("Để sau", null)
                                .show()
                        }
                    } else if (manual) {
                        uiHandler.post {
                            Toast.makeText(this, "Ứng dụng đang ở phiên bản mới nhất (v$appVersion).", Toast.LENGTH_SHORT).show()
                        }
                    }
                    Unit
                }
            } catch (_: Exception) {
                if (manual) {
                    uiHandler.post {
                        Toast.makeText(this, "Lỗi kết nối khi kiểm tra cập nhật.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    private fun downloadAndInstallApk(apkUrl: String, version: String) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(12))
        }
        val lbl = TextView(this).apply {
            text = "Đang tải bản cập nhật v$version..."
            textSize = 14f
        }
        val bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            isIndeterminate = false
            max = 100
            progress = 0
        }
        box.addView(lbl)
        box.addView(bar)
        val dlg = AlertDialog.Builder(this)
            .setTitle("Cập nhật ứng dụng")
            .setView(box)
            .setCancelable(false)
            .show()

        ioExecutor.execute {
            try {
                val req = Request.Builder().url(apkUrl).get().build()
                httpClient.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) throw Exception("Máy chủ không phản hồi")
                    val body = resp.body ?: throw Exception("Không có tệp cài đặt")
                    val total = body.contentLength()
                    val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: cacheDir
                    val outFile = File(dir, "hcmue-update-$version.apk")
                    body.byteStream().use { input ->
                        FileOutputStream(outFile).use { output ->
                            val buf = ByteArray(16384)
                            var read: Int
                            var downloaded = 0L
                            while (input.read(buf).also { read = it } != -1) {
                                output.write(buf, 0, read)
                                downloaded += read
                                if (total > 0) {
                                    val pct = ((downloaded * 100) / total).toInt().coerceIn(0, 100)
                                    uiHandler.post {
                                        bar.progress = pct
                                        lbl.text = "Đang tải bản cập nhật v$version... $pct%"
                                    }
                                }
                            }
                        }
                    }
                    uiHandler.post {
                        dlg.dismiss()
                        try {
                            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", outFile)
                            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                                setDataAndType(uri, "application/vnd.android.package-archive")
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(installIntent)
                        } catch (_: Exception) {
                            Toast.makeText(this, "Không thể mở trình cài đặt. Đang chuyển sang trình duyệt...", Toast.LENGTH_LONG).show()
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(apkUrl)))
                        }
                    }
                }
            } catch (_: Exception) {
                uiHandler.post {
                    dlg.dismiss()
                    Toast.makeText(this, "Không thể tải bản cập nhật. Vui lòng thử lại sau.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun openQrScanner() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), 2001)
            return
        }
        val sess = currentSession()
        val round = sess?.rounds?.firstOrNull { it.id == selectedRoundId }
        val intent = Intent(this, QrScannerActivity::class.java).apply {
            putExtra("sessionId", selectedSessionId)
            putExtra("roundId", selectedRoundId)
            putExtra("sessionName", sess?.name ?: "Chưa chọn buổi")
            putExtra("roundName", round?.roundName ?: "")
        }
        startActivity(intent)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 2001 && grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            openQrScanner()
        } else if (requestCode == 2001) {
            Toast.makeText(this, "Cần cấp quyền Camera để quét mã QR.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun buildMainUi(): View {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F8FAFC"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(14), dp(14), dp(24))
        }

        // Header Card
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0", 14)
            elevation = dp(1).toFloat()
            setPadding(dp(16), dp(14), dp(16), dp(14))
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "HCMUE — Điểm danh NFC"
            textSize = 17f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val verBadge = TextView(this).apply {
            text = "v$appVersion"
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#1E3A5F"))
            background = cardBg("#EFF6FF", "#BFDBFE", 8)
            setPadding(dp(8), dp(3), dp(8), dp(3))
        }
        titleRow.addView(title)
        titleRow.addView(verBadge)
        header.addView(titleRow)

        lblAccount = TextView(this).apply {
            text = "Chưa đăng nhập"
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
            setPadding(0, dp(4), 0, dp(8))
        }
        header.addView(lblAccount)

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val btnUpdate = Button(this).apply {
            text = "Cập nhật"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#FFFFFF", "#CBD5E1", "#1E3A5F", 10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(36)
            ).apply { marginEnd = dp(8) }
            setOnClickListener { checkForUpdate(manual = true) }
        }
        val btnAuth = Button(this).apply {
            text = "Tài khoản"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#1E3A5F", "#1E3A5F", "#FFFFFF", 10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(36)
            )
            setOnClickListener { showAuthDialog() }
        }
        actionRow.addView(btnUpdate)
        actionRow.addView(btnAuth)
        header.addView(actionRow)

        lblNfcStatus = TextView(this).apply {
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setPadding(dp(10), dp(5), dp(10), dp(5))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        header.addView(lblNfcStatus)
        root.addView(header)

        // Session & Round Card
        val sessCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        lblOpenCount = TextView(this).apply {
            text = "Đang tải buổi điểm danh..."
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#059669"))
        }
        sessCard.addView(lblOpenCount)

        // Full non-truncated session name display
        val sessBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#F8FAFC", "#E2E8F0", 10)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
            setOnClickListener { showSessionPickerDialog() }
        }
        lblSessionName = TextView(this).apply {
            text = "— Chưa chọn buổi điểm danh —"
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
        }
        lblSessionMeta = TextView(this).apply {
            text = "Nhấn để chọn buổi điểm danh"
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
            setPadding(0, dp(4), 0, 0)
        }
        sessBox.addView(lblSessionName)
        sessBox.addView(lblSessionMeta)
        sessCard.addView(sessBox)

        val sessBtnRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }
        btnPickSession = Button(this).apply {
            text = "Chọn buổi điểm danh..."
            isAllCaps = false
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = cardBg("#1E3A5F", "#1E3A5F", 8)
            layoutParams = LinearLayout.LayoutParams(0, dp(40), 1f).apply { marginEnd = dp(6) }
            setOnClickListener { showSessionPickerDialog() }
        }
        val btnRefresh = Button(this).apply {
            text = "Làm mới"
            isAllCaps = false
            textSize = 12f
            setTextColor(Color.parseColor("#334155"))
            background = cardBg("#FFFFFF", "#CBD5E1", 8)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40))
            setPadding(dp(12), 0, dp(12), 0)
            setOnClickListener { fetchSessions() }
        }
        sessBtnRow.addView(btnPickSession)
        sessBtnRow.addView(btnRefresh)
        sessCard.addView(sessBtnRow)

        // Unified 2-mode Round Buttons
        val roundRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        btnRoundIn = Button(this).apply {
            text = "Đầu ca (Vào)"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            isAllCaps = false
            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginEnd = dp(6) }
            setOnClickListener { selectRoundKind(false) }
        }
        btnRoundOut = Button(this).apply {
            text = "Cuối ca (Ra)"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            isAllCaps = false
            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginStart = dp(6) }
            setOnClickListener { selectRoundKind(true) }
        }
        roundRow.addView(btnRoundIn)
        roundRow.addView(btnRoundOut)
        sessCard.addView(roundRow)

        lblActiveRound = TextView(this).apply {
            text = "Lượt đang chọn: —"
            textSize = 12f
            setTextColor(Color.parseColor("#475569"))
            setPadding(0, dp(6), 0, 0)
        }
        sessCard.addView(lblActiveRound)

        // Manual MSSV entry
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        inputCode = EditText(this).apply {
            hint = "Hoặc nhập MSSV..."
            textSize = 14f
            setSingleLine(true)
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS
            imeOptions = EditorInfo.IME_ACTION_DONE
            background = cardBg("#FFFFFF", "#CBD5E1", 10)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f)
            setOnEditorActionListener { _, actionId, _ ->
                if (actionId == EditorInfo.IME_ACTION_DONE) {
                    submitManualMssv()
                    true
                } else {
                    false
                }
            }
        }
        val btnScan = Button(this).apply {
            text = "Điểm danh"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#0F766E", "#0F766E", "#FFFFFF", 10)
            setPadding(dp(16), dp(10), dp(16), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(46)
            ).apply { marginStart = dp(8) }
            setOnClickListener { submitManualMssv() }
        }
        inputRow.addView(inputCode)
        inputRow.addView(btnScan)
        sessCard.addView(inputRow)

        val btnQrScan = Button(this).apply {
            text = "Quét mã QR liên tục (Thẻ SV & CCCD)"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#1E3A5F", "#1E3A5F", "#FFFFFF", 10)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(46)
            ).apply { topMargin = dp(8) }
            setOnClickListener { openQrScanner() }
        }
        sessCard.addView(btnQrScan)
        root.addView(sessCard)

        // Result Card
        resultCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        lblResultBadge = TextView(this).apply {
            text = "SẴN SÀNG QUÉT THẺ NFC"
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#64748B"))
        }
        lblResultName = TextView(this).apply {
            text = "Chạm thẻ sinh viên hoặc nhập MSSV"
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(0, dp(4), 0, dp(2))
        }
        lblResultDetail = TextView(this).apply {
            text = "Chọn buổi và lượt điểm danh trước khi chạm thẻ."
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        resultCard.addView(lblResultBadge)
        resultCard.addView(lblResultName)
        resultCard.addView(lblResultDetail)
        root.addView(resultCard)

        // Live Stats Bar
        lblStats = TextView(this).apply {
            text = "Chưa có dữ liệu điểm danh"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#1E3A5F"))
            background = cardBg("#EFF6FF", "#BFDBFE", 10)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = dp(12)
                bottomMargin = dp(8)
            }
        }
        root.addView(lblStats)

        // 2-Tab Switcher
        val tabRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(8) }
        }
        btnTabSummary = Button(this).apply {
            text = "Danh sách điểm danh"
            isAllCaps = false
            textSize = 12f
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginEnd = dp(4) }
            setOnClickListener { switchListTab(true) }
        }
        btnTabHistory = Button(this).apply {
            text = "Nhật ký quét"
            isAllCaps = false
            textSize = 12f
            layoutParams = LinearLayout.LayoutParams(0, dp(38), 1f).apply { marginStart = dp(4) }
            setOnClickListener { switchListTab(false) }
        }
        tabRow.addView(btnTabSummary)
        tabRow.addView(btnTabHistory)
        root.addView(tabRow)

        // Search + Status Filter + Paginated Summary Card
        summaryControlsBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }

        inputSearchStudent = EditText(this).apply {
            hint = "Tìm MSSV / Họ tên / Đơn vị..."
            textSize = 13f
            setSingleLine(true)
            background = cardBg("#F8FAFC", "#CBD5E1", 8)
            setPadding(dp(10), dp(8), dp(10), dp(8))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    summarySearchQuery = s?.toString() ?: ""
                    summaryPage = 1
                    renderSummaryPage()
                }
                override fun afterTextChanged(s: Editable?) {}
            })
        }
        summaryControlsBox.addView(inputSearchStudent)

        filterRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }
        btnFilterAll = Button(this).apply {
            text = "Tất cả"
            isAllCaps = false
            textSize = 11f
            layoutParams = LinearLayout.LayoutParams(0, dp(34), 1f).apply { marginEnd = dp(4) }
            setOnClickListener { setSummaryFilter("ALL") }
        }
        btnFilterDone = Button(this).apply {
            text = "Đủ Vào/Ra"
            isAllCaps = false
            textSize = 11f
            layoutParams = LinearLayout.LayoutParams(0, dp(34), 1f).apply { marginEnd = dp(4) }
            setOnClickListener { setSummaryFilter("COMPLETED") }
        }
        btnFilterMiss = Button(this).apply {
            text = "Thiếu ra"
            isAllCaps = false
            textSize = 11f
            layoutParams = LinearLayout.LayoutParams(0, dp(34), 1f)
            setOnClickListener { setSummaryFilter("MISSING_CHECK_OUT") }
        }
        filterRow.addView(btnFilterAll)
        filterRow.addView(btnFilterDone)
        filterRow.addView(btnFilterMiss)
        summaryControlsBox.addView(filterRow)

        summaryContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(8), 0, dp(4))
        }
        summaryControlsBox.addView(summaryContainer)

        // Pagination Bar (unified with Web & EXE)
        paginationRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(8), 0, dp(2))
        }
        btnPrevPage = Button(this).apply {
            text = "‹ Trước"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#FFFFFF", "#CBD5E1", "#1E3A5F", 10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40))
            setOnClickListener {
                if (summaryPage > 1) {
                    summaryPage--
                    renderSummaryPage()
                }
            }
        }
        lblPageInfo = TextView(this).apply {
            text = "Trang 1 / 1"
            textSize = 12f
            gravity = Gravity.CENTER
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#334155"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        btnNextPage = Button(this).apply {
            text = "Sau ›"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            stylePillButton(this, "#FFFFFF", "#CBD5E1", "#1E3A5F", 10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(40))
            setOnClickListener {
                summaryPage++
                renderSummaryPage()
            }
        }
        paginationRow.addView(btnPrevPage)
        paginationRow.addView(lblPageInfo)
        paginationRow.addView(btnNextPage)
        summaryControlsBox.addView(paginationRow)
        root.addView(summaryControlsBox)

        historyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(12), dp(10), dp(12), dp(10))
            visibility = View.GONE
        }
        root.addView(historyContainer)

        val footer = TextView(this).apply {
            text = "© Copyright 2026 by Truong Minh Khiem • v$appVersion"
            textSize = 11f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(18), 0, dp(8))
        }
        root.addView(footer)

        updateFilterButtons()
        syncRoundButtons()
        switchListTab(true)

        scroll.addView(root)
        return scroll
    }

    private fun setSummaryFilter(f: String) {
        summaryStatusFilter = f
        summaryPage = 1
        updateFilterButtons()
        renderSummaryPage()
    }

    private fun updateFilterButtons() {
        val pairs = listOf(
            btnFilterAll to "ALL",
            btnFilterDone to "COMPLETED",
            btnFilterMiss to "MISSING_CHECK_OUT"
        )
        for ((btn, key) in pairs) {
            if (summaryStatusFilter == key) {
                btn.background = cardBg("#1E3A5F", "#1E3A5F", 8)
                btn.setTextColor(Color.WHITE)
            } else {
                btn.background = cardBg("#F8FAFC", "#CBD5E1", 8)
                btn.setTextColor(Color.parseColor("#475569"))
            }
        }
    }

    private fun switchListTab(summary: Boolean) {
        showingSummaryTab = summary
        summaryControlsBox.visibility = if (summary) View.VISIBLE else View.GONE
        historyContainer.visibility = if (summary) View.GONE else View.VISIBLE
        if (summary) {
            btnTabSummary.background = cardBg("#1E3A5F", "#1E3A5F", 8)
            btnTabSummary.setTextColor(Color.WHITE)
            btnTabHistory.background = cardBg("#FFFFFF", "#CBD5E1", 8)
            btnTabHistory.setTextColor(Color.parseColor("#475569"))
        } else {
            btnTabHistory.background = cardBg("#1E3A5F", "#1E3A5F", 8)
            btnTabHistory.setTextColor(Color.WHITE)
            btnTabSummary.background = cardBg("#FFFFFF", "#CBD5E1", 8)
            btnTabSummary.setTextColor(Color.parseColor("#475569"))
        }
    }

    private fun showSessionPickerDialog() {
        if (sessionsList.isEmpty()) {
            Toast.makeText(this, "Chưa có buổi điểm danh nào", Toast.LENGTH_SHORT).show()
            return
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(8))
        }
        val searchBox = EditText(this).apply {
            hint = "Tìm nhanh theo tên buổi, ngày..."
            textSize = 14f
            setSingleLine(true)
            background = cardBg("#F8FAFC", "#CBD5E1", 8)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        val listView = ListView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(400)
            ).apply { topMargin = dp(10) }
        }
        box.addView(searchBox)
        box.addView(listView)

        var filtered = sessionsList.toList()
        fun formatRow(s: SessionItem): String {
            val mode = if (isSingleRound(s)) "1 lượt" else "Đầu / Cuối ca"
            val st = when (s.status) {
                "OPEN" -> "Đang mở"
                "PAUSED" -> "Tạm dừng"
                else -> "Đã kết thúc"
            }
            return "${s.name}\n[$mode] • [$st] • ${s.recordCount} lượt"
        }

        val adapter = ArrayAdapter(this, android.R.layout.simple_list_item_1, filtered.map { formatRow(it) }.toMutableList())
        listView.adapter = adapter

        searchBox.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                val q = normalizeVn(s?.toString() ?: "")
                filtered = if (q.isBlank()) sessionsList.toList() else sessionsList.filter { normalizeVn(it.name).contains(q) }
                adapter.clear()
                adapter.addAll(filtered.map { formatRow(it) })
                adapter.notifyDataSetChanged()
            }
            override fun afterTextChanged(s: Editable?) {}
        })

        val dlg = AlertDialog.Builder(this)
            .setTitle("Chọn buổi điểm danh (${sessionsList.size})")
            .setView(box)
            .setNegativeButton("Đóng", null)
            .create()

        listView.setOnItemClickListener { _, _, pos, _ ->
            val picked = filtered.getOrNull(pos) ?: return@setOnItemClickListener
            selectedSessionId = picked.id
            selectedRoundId = picked.rounds.firstOrNull { it.status == "OPEN" }?.id ?: picked.rounds.firstOrNull()?.id
            summaryPage = 1
            summaryStatusFilter = "ALL"
            summarySearchQuery = ""
            inputSearchStudent.setText("")
            updateFilterButtons()
            syncRoundButtons()
            fetchSessionSummary()
            dlg.dismiss()
        }
        dlg.show()
    }

    private fun selectRoundKind(wantOut: Boolean) {
        val sess = currentSession() ?: return
        val match = sess.rounds.firstOrNull { isRoundCheckOut(it) == wantOut } ?: return
        selectedRoundId = match.id
        syncRoundButtons()
    }

    private fun syncRoundButtons() {
        val sess = currentSession()
        if (sess == null) {
            lblSessionName.text = "— Chưa có buổi điểm danh —"
            lblSessionMeta.text = ""
            btnRoundIn.visibility = View.GONE
            btnRoundOut.visibility = View.GONE
            lblActiveRound.text = ""
            return
        }

        val single = isSingleRound(sess)
        val stTxt = when (sess.status) {
            "OPEN" -> "Đang mở"
            "PAUSED" -> "Tạm dừng"
            else -> "Đã kết thúc"
        }
        val modeTxt = if (single) "Điểm danh 1 lượt" else "Đầu ca & Cuối ca (2 lượt)"
        lblSessionName.text = sess.name
        lblSessionMeta.text = "$modeTxt  •  $stTxt  •  ${formatIsoVn(sess.createdAt, true)}"
        lblSessionMeta.setTextColor(Color.parseColor(if (sess.status == "OPEN") "#059669" else "#64748B"))

        btnRoundIn.visibility = View.VISIBLE
        if (single) {
            btnRoundIn.text = "Điểm danh (1 lượt)"
            btnRoundIn.background = cardBg("#1E3A5F", "#1E3A5F", 10)
            btnRoundIn.setTextColor(Color.WHITE)
            btnRoundOut.visibility = View.GONE
            lblActiveRound.text = "Chế độ: Điểm danh 1 lượt duy nhất"
            filterRow.visibility = View.GONE
            return
        }

        btnRoundIn.text = "Đầu ca (Vào)"
        btnRoundOut.visibility = View.VISIBLE
        filterRow.visibility = View.VISIBLE
        val active = sess.rounds.firstOrNull { it.id == selectedRoundId }
        val isOut = active != null && isRoundCheckOut(active)
        if (isOut) {
            btnRoundIn.text = "Đầu ca (Vào)"
            btnRoundOut.text = "✓ Cuối ca (Ra)"
            btnRoundIn.background = cardBg("#FFFFFF", "#CBD5E1", 10)
            btnRoundIn.setTextColor(Color.parseColor("#475569"))
            btnRoundOut.background = cardBg("#0F766E", "#0F766E", 10)
            btnRoundOut.setTextColor(Color.WHITE)
        } else {
            btnRoundIn.text = "✓ Đầu ca (Vào)"
            btnRoundOut.text = "Cuối ca (Ra)"
            btnRoundIn.background = cardBg("#1E3A5F", "#1E3A5F", 10)
            btnRoundIn.setTextColor(Color.WHITE)
            btnRoundOut.background = cardBg("#FFFFFF", "#CBD5E1", 10)
            btnRoundOut.setTextColor(Color.parseColor("#475569"))
        }
        lblActiveRound.text = if (active != null) "Đang quét: ${active.roundName}" else "Chưa chọn lượt điểm danh"
    }

    private fun updateNfcStatusLabel() {
        val adapter = nfcAdapter
        if (adapter == null) {
            lblNfcStatus.text = "● NFC: Thiết bị không hỗ trợ NFC"
            lblNfcStatus.setTextColor(Color.parseColor("#64748B"))
            lblNfcStatus.background = cardBg("#F1F5F9", "#CBD5E1", 99)
        } else if (!adapter.isEnabled) {
            lblNfcStatus.text = "● NFC: Đang tắt — hãy bật trong Cài đặt"
            lblNfcStatus.setTextColor(Color.parseColor("#B45309"))
            lblNfcStatus.background = cardBg("#FEF3C7", "#FCD34D", 99)
        } else {
            lblNfcStatus.text = "● NFC: Sẵn sàng quét thẻ sinh viên"
            lblNfcStatus.setTextColor(Color.parseColor("#047857"))
            lblNfcStatus.background = cardBg("#ECFDF5", "#A7F3D0", 99)
        }
    }

    private fun showAuthDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(14), dp(20), dp(8))
        }
        val edtServer = EditText(this).apply {
            hint = "Địa chỉ máy chủ"
            setText(serverUrl)
        }
        val edtUser = EditText(this).apply {
            hint = "Tên đăng nhập / MSSV được cấp quyền"
            setText(prefs.getString("last_username", "admin"))
        }
        val edtPass = EditText(this).apply {
            hint = "Mật khẩu"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val edtPair = EditText(this).apply {
            hint = "Hoặc nhập Mã ghép nối thiết bị (6 ký tự)"
        }
        box.addView(edtServer)
        box.addView(edtUser)
        box.addView(edtPass)
        box.addView(edtPair)

        AlertDialog.Builder(this)
            .setTitle("Đăng nhập — HCMUE Điểm danh")
            .setView(box)
            .setPositiveButton("Đăng nhập") { _, _ ->
                serverUrl = edtServer.text.toString().trim().trimEnd('/').ifBlank { defaultServer }
                prefs.edit().putString("server_url", serverUrl).apply()
                val pairCode = edtPair.text.toString().trim().uppercase(Locale.US)
                if (pairCode.isNotBlank()) {
                    pairDevice(pairCode)
                } else {
                    loginUser(edtUser.text.toString().trim(), edtPass.text.toString())
                }
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun hasAnyPermission(perms: JSONObject?): Boolean {
        if (perms == null) return false
        val keys = perms.keys()
        while (keys.hasNext()) {
            if (perms.optBoolean(keys.next(), false)) return true
        }
        return false
    }

    private fun loginUser(username: String, password: String) {
        ioExecutor.execute {
            try {
                val body = JSONObject().put("username", username).put("password", password).toString()
                val req = Request.Builder()
                    .url("$serverUrl/api/auth/login")
                    .post(body.toRequestBody(jsonType))
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    val data = JSONObject(res.body?.string() ?: "{}")
                    val isAdmin = data.optString("accountType") == "ADMIN"
                    val studentObj = data.optJSONObject("student")
                    val allowedStudent = hasAnyPermission(studentObj?.optJSONObject("permissions"))
                    uiHandler.post {
                        if (res.isSuccessful && data.optBoolean("success") && (isAdmin || allowedStudent)) {
                            isLoggedIn = true
                            deviceToken = null
                            prefs.edit().remove("device_token").putString("last_username", username).apply()
                            val name = data.optJSONObject("admin")?.optString("fullName")
                                ?: studentObj?.optString("fullName")
                                ?: username
                            prefs.edit().putString("account_label", name).apply()
                            KeepAliveService.start(this)
                            lblAccount.text = "$name ($username) • $serverUrl"
                            Toast.makeText(this, "Đăng nhập thành công", Toast.LENGTH_SHORT).show()
                            fetchSessions()
                        } else if (res.isSuccessful && data.optBoolean("success")) {
                            Toast.makeText(this, "Chỉ cán bộ hoặc sinh viên được cấp quyền mới được điểm danh", Toast.LENGTH_LONG).show()
                        } else {
                            Toast.makeText(this, data.optString("message", "Đăng nhập thất bại"), Toast.LENGTH_LONG).show()
                        }
                    }
                }
            } catch (e: Exception) {
                uiHandler.post { Toast.makeText(this, "Lỗi kết nối: ${e.message}", Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun pairDevice(code: String) {
        ioExecutor.execute {
            try {
                val body = JSONObject()
                    .put("code", code)
                    .put("name", "Android (${Build.MODEL})")
                    .put("deviceType", "MOBILE_ANDROID")
                    .put("platform", "ANDROID_${Build.VERSION.RELEASE}")
                    .toString()
                val req = Request.Builder()
                    .url("$serverUrl/api/devices/pair")
                    .post(body.toRequestBody(jsonType))
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    val data = JSONObject(res.body?.string() ?: "{}")
                    val token = data.optString("token", "")
                    uiHandler.post {
                        if (res.isSuccessful && token.isNotBlank()) {
                            deviceToken = token
                            isLoggedIn = true
                            prefs.edit().putString("device_token", token).apply()
                            KeepAliveService.start(this)
                            lblAccount.text = "Thiết bị: ${data.optString("name", Build.MODEL)} • $serverUrl"
                            Toast.makeText(this, "Ghép nối thành công", Toast.LENGTH_SHORT).show()
                            fetchSessions()
                        } else {
                            Toast.makeText(this, data.optString("message", "Ghép nối thất bại"), Toast.LENGTH_LONG).show()
                        }
                    }
                }
            } catch (e: Exception) {
                uiHandler.post { Toast.makeText(this, "Lỗi kết nối: ${e.message}", Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun fetchSessions() {
        ioExecutor.execute {
            try {
                val rb = Request.Builder().url("$serverUrl/api/attendance/sessions?status=OPEN")
                deviceToken?.let { rb.header("x-device-token", it) }
                httpClient.newCall(rb.build()).execute().use { res ->
                    if (!res.isSuccessful) return@use
                    val data = JSONObject(res.body?.string() ?: "{}")
                    val arr = data.optJSONArray("data") ?: return@use
                    val parsed = mutableListOf<SessionItem>()
                    for (i in 0 until arr.length()) {
                        val obj = arr.getJSONObject(i)
                        val rArr = obj.optJSONArray("rounds") ?: JSONArray()
                        val rounds = mutableListOf<RoundItem>()
                        for (j in 0 until rArr.length()) {
                            val r = rArr.getJSONObject(j)
                            rounds.add(
                                RoundItem(
                                    id = r.optString("id"),
                                    roundNumber = r.optInt("roundNumber", j + 1),
                                    roundName = r.optString("roundName", "Lượt ${j + 1}"),
                                    roundType = r.optString("roundType", "STANDARD"),
                                    status = r.optString("status", "OPEN")
                                )
                            )
                        }
                        val cnt = obj.optJSONObject("_count")?.optInt("attendanceRecords", 0) ?: 0
                        parsed.add(
                            SessionItem(
                                id = obj.optString("id"),
                                name = obj.optString("name"),
                                sessionType = obj.optString("sessionType", "CHECK_IN_OUT"),
                                status = obj.optString("status", "CLOSED"),
                                createdAt = obj.optString("createdAt", ""),
                                recordCount = cnt,
                                rounds = rounds
                            )
                        )
                    }
                    // Only show active (OPEN) sessions; finished sessions are hidden
                    parsed.retainAll { it.status == "OPEN" }
                    val openCount = parsed.count { it.status == "OPEN" }
                    val now = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                    uiHandler.post {
                        sessionsList.clear()
                        sessionsList.addAll(parsed)
                        lblOpenCount.text = "Đang mở: $openCount buổi (cập nhật $now)"
                        btnPickSession.text = "Chọn buổi điểm danh (${parsed.size})..."

                        if (parsed.isNotEmpty()) {
                            if (selectedSessionId == null || parsed.none { it.id == selectedSessionId }) {
                                val first = parsed.firstOrNull { it.status == "OPEN" } ?: parsed[0]
                                selectedSessionId = first.id
                                selectedRoundId = first.rounds.firstOrNull { it.status == "OPEN" }?.id
                                    ?: first.rounds.firstOrNull()?.id
                                summaryPage = 1
                            } else {
                                val cur = parsed.first { it.id == selectedSessionId }
                                if (cur.rounds.none { it.id == selectedRoundId }) {
                                    selectedRoundId = cur.rounds.firstOrNull { it.status == "OPEN" }?.id
                                        ?: cur.rounds.firstOrNull()?.id
                                }
                            }
                            syncRoundButtons()
                            fetchSessionSummary()
                        } else {
                            selectedSessionId = null
                            selectedRoundId = null
                            syncRoundButtons()
                        }
                    }
                    Unit
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun fetchSessionSummary() {
        val sid = selectedSessionId ?: return
        ioExecutor.execute {
            try {
                val rb = Request.Builder().url("$serverUrl/api/attendance/sessions/$sid/summary")
                deviceToken?.let { rb.header("x-device-token", it) }
                httpClient.newCall(rb.build()).execute().use { res ->
                    if (!res.isSuccessful) return@use
                    val json = JSONObject(res.body?.string() ?: "{}")
                    val st = json.optJSONObject("stats") ?: return@use
                    val arr = json.optJSONArray("data") ?: JSONArray()
                    val sessionMode = json.optString("sessionMode", st.optString("sessionMode", "CHECK_IN_OUT"))
                    val isSingleMode = sessionMode.equals("SINGLE_ROUND", true)
                    val cIn = st.optInt("checkedInCount", 0)
                    val cOut = st.optInt("checkedOutCount", 0)
                    val cDone = st.optInt("completedCount", 0)
                    val cMiss = st.optInt("missingCheckOutCount", 0)

                    val items = mutableListOf<SummaryItem>()
                    for (i in 0 until arr.length()) {
                        val r = arr.getJSONObject(i)
                        items.add(
                            SummaryItem(
                                studentNo = r.optString("studentNo"),
                                fullName = r.optString("fullName"),
                                department = r.optString("department", "").ifBlank { "—" },
                                checkInTime = r.optString("checkInTime", ""),
                                checkOutTime = r.optString("checkOutTime", ""),
                                durationMinutes = if (r.isNull("durationMinutes")) null else r.optInt("durationMinutes"),
                                status = r.optString("status", "")
                            )
                        )
                    }

                    uiHandler.post {
                        if (sid != selectedSessionId) return@post
                        summaryIsSingle = isSingleMode
                        summaryItemsAll.clear()
                        summaryItemsAll.addAll(items)

                        lblStats.text = if (isSingleMode) {
                            "Chế độ 1 lượt  •  Đã điểm danh: $cDone SV"
                        } else {
                            "Đầu ca: $cIn  •  Cuối ca: $cOut  •  Đủ Vào/Ra: $cDone  •  Thiếu ra: $cMiss"
                        }
                        btnTabSummary.text = if (isSingleMode) {
                            "Danh sách đã điểm danh (${items.size})"
                        } else {
                            "Tổng hợp Đầu / Cuối ca (${items.size})"
                        }
                        renderSummaryPage()
                    }
                    Unit
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun renderSummaryPage() {
        val q = normalizeVn(summarySearchQuery)
        val filtered = summaryItemsAll.filter { item ->
            val matchFilter = summaryIsSingle || summaryStatusFilter == "ALL" || item.status == summaryStatusFilter
            val matchSearch = q.isBlank() ||
                normalizeVn("${item.studentNo} ${item.fullName} ${item.department}").contains(q)
            matchFilter && matchSearch
        }

        val total = filtered.size
        val totalPages = ceil(total.toDouble() / summaryPageSize).toInt().coerceAtLeast(1)
        summaryPage = summaryPage.coerceIn(1, totalPages)
        val start = (summaryPage - 1) * summaryPageSize
        val end = (start + summaryPageSize).coerceAtMost(total)
        val pageItems = if (total > 0) filtered.subList(start, end) else emptyList()

        summaryContainer.removeAllViews()
        if (pageItems.isEmpty()) {
            summaryContainer.addView(TextView(this).apply {
                text = if (q.isNotBlank()) "Không tìm thấy sinh viên phù hợp" else "Chưa có sinh viên nào điểm danh trong buổi này"
                textSize = 12f
                setTextColor(Color.parseColor("#94A3B8"))
                setPadding(0, dp(12), 0, dp(12))
            })
        } else {
            for (i in pageItems.indices) {
                val r = pageItems[i]
                val stt = start + i + 1
                val rowText = if (summaryIsSingle) {
                    val t = formatIsoVn(r.checkInTime, true)
                    "$stt. ${r.fullName} (${r.studentNo})\n   ${r.department}  •  $t"
                } else {
                    val cin = formatIsoVn(r.checkInTime, false)
                    val cout = if (r.checkOutTime.isNotBlank()) formatIsoVn(r.checkOutTime, false) else "Chưa ra"
                    val badge = if (r.status == "COMPLETED") {
                        if (r.durationMinutes != null) "Đủ đầu & cuối ca (${r.durationMinutes}p)" else "Đủ đầu & cuối ca"
                    } else {
                        "Thiếu cuối ca"
                    }
                    "$stt. ${r.fullName} (${r.studentNo})\n   Vào: $cin  |  Ra: $cout  |  $badge"
                }
                val row = TextView(this).apply {
                    text = rowText
                    textSize = 12f
                    setTextColor(Color.parseColor(if (summaryIsSingle || r.status == "COMPLETED") "#065F46" else "#92400E"))
                    setPadding(0, dp(6), 0, dp(6))
                }
                summaryContainer.addView(row)
            }
        }

        paginationRow.visibility = if (total > 0) View.VISIBLE else View.GONE
        lblPageInfo.text = "Trang $summaryPage / $totalPages  (${if (total == 0) 0 else start + 1}–$end / $total SV)"
        btnPrevPage.isEnabled = summaryPage > 1
        btnNextPage.isEnabled = summaryPage < totalPages
    }

    override fun onTagDiscovered(tag: Tag?) {
        val bytes = tag?.id ?: return
        val uid = bytes.joinToString("") { "%02X".format(it) }
        val now = System.currentTimeMillis()
        val rid = selectedRoundId ?: ""
        if (uid == lastUid && rid == lastUidRound && now - lastUidTime < 3000) return
        lastUid = uid
        lastUidRound = rid
        lastUidTime = now
        sendScan("NFC", uid)
    }

    private fun submitManualMssv() {
        val raw = inputCode.text.toString().trim()
        if (raw.isBlank()) return
        inputCode.setText("")
        sendScan("MSSV", raw)
    }

    private fun sendScan(mode: String, value: String) {
        if (!isLoggedIn) {
            uiHandler.post { showAuthDialog() }
            return
        }
        val sid = selectedSessionId
        val rid = selectedRoundId
        ioExecutor.execute {
            try {
                val payload = JSONObject()
                    .put("platform", "ANDROID_${Build.VERSION.RELEASE}")
                    .put("requestId", UUID.randomUUID().toString())
                if (!sid.isNullOrBlank()) payload.put("sessionId", sid)
                if (!rid.isNullOrBlank()) payload.put("roundId", rid)

                val endpoint = if (mode == "NFC") {
                    payload.put("uid", value)
                    "/api/scan/nfc"
                } else {
                    payload.put("studentNo", value)
                    "/api/scan/student-no"
                }
                val rb = Request.Builder()
                    .url("$serverUrl$endpoint")
                    .post(payload.toString().toRequestBody(jsonType))
                deviceToken?.let { rb.header("x-device-token", it) }

                httpClient.newCall(rb.build()).execute().use { res ->
                    val data = JSONObject(res.body?.string() ?: "{}")
                    uiHandler.post { renderScanResult(mode, value, data) }
                }
            } catch (e: Exception) {
                uiHandler.post {
                    renderScanResult(mode, value, JSONObject().put("status", "ERROR").put("message", "Lỗi kết nối: ${e.message}"))
                }
            }
        }
    }

    private fun vibrate(ms: Long) {
        try {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(ms)
            }
        } catch (_: Exception) {
        }
    }

    private fun renderScanResult(mode: String, raw: String, data: JSONObject) {
        val att = data.optJSONObject("attendance")
        val attStatus = att?.optString("status", "")?.uppercase(Locale.US) ?: ""
        val roundName = att?.optString("roundName", "") ?: ""
        val status = attStatus.ifBlank { data.optString("status", if (data.optBoolean("success")) "SUCCESS" else "ERROR").uppercase(Locale.US) }
        val baseMsg = att?.optString("message", "")?.ifBlank { null } ?: data.optString("message", "")
        val message = if (roundName.isNotBlank()) "[$roundName] $baseMsg" else baseMsg
        val student = data.optJSONObject("student")
        val fullName = student?.optString("fullName", "—") ?: "—"
        val studentNo = student?.optString("studentNo", raw) ?: raw

        val isDup = status.contains("DUPLICATE")
        val isBlocked = status in listOf("MISSING_CHECK_IN", "ROUND_CLOSED", "SESSION_CLOSED", "NOT_REGISTERED")
        val isOk = !isDup && !isBlocked && (status in listOf("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") || data.optBoolean("success"))

        if (isDup) {
            vibrate(140)
            resultCard.background = cardBg("#FFFBEB", "#F59E0B")
            lblResultBadge.text = "ĐÃ ĐIỂM DANH LƯỢT NÀY"
            lblResultBadge.setTextColor(Color.parseColor("#D97706"))
            lblResultName.text = "$fullName ($studentNo)"
        } else if (isOk) {
            vibrate(80)
            resultCard.background = cardBg("#F0FDF4", "#22C55E")
            lblResultBadge.text = "ĐIỂM DANH THÀNH CÔNG"
            lblResultBadge.setTextColor(Color.parseColor("#059669"))
            lblResultName.text = "$fullName ($studentNo)"
            fetchSessionSummary()
        } else {
            vibrate(280)
            resultCard.background = cardBg("#FEF2F2", "#EF4444")
            lblResultBadge.text = if (status == "MISSING_CHECK_IN") "CHƯA ĐIỂM DANH ĐẦU CA" else "KHÔNG THÀNH CÔNG"
            lblResultBadge.setTextColor(Color.parseColor("#DC2626"))
            lblResultName.text = if (fullName != "—") "$fullName ($studentNo)" else raw
        }

        lblResultDetail.text = message

        val timeStr = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val statusVi = when (status) {
            "SUCCESS", "RECORDED" -> "Thành công"
            "DUPLICATE" -> "Đã điểm danh"
            "MISSING_CHECK_IN" -> "Chưa vào ca"
            else -> "Không thành công"
        }
        val row = TextView(this).apply {
            text = "[$timeStr] [$mode] $studentNo — $fullName ($statusVi)\n   $message"
            textSize = 12f
            setTextColor(Color.parseColor("#1E293B"))
            setPadding(0, dp(6), 0, dp(6))
        }
        historyContainer.addView(row, 0)
        if (historyContainer.childCount > 50) {
            historyContainer.removeViewAt(historyContainer.childCount - 1)
        }
    }
}
