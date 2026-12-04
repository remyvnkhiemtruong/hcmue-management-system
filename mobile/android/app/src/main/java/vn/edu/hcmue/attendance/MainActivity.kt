package vn.edu.hcmue.attendance

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class MainActivity : AppCompatActivity(), NfcAdapter.ReaderCallback {

    private val defaultServer = "https://tinhnguyen.tmkhiem.id.vn"
    private val prefs by lazy { getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE) }
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())
    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .cookieJar(object : CookieJar {
                override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                    cookieStore[url.host] = cookies.toMutableList()
                }
                override fun loadForRequest(url: HttpUrl): List<Cookie> {
                    return cookieStore[url.host] ?: emptyList()
                }
            })
            .build()
    }

    private var nfcAdapter: NfcAdapter? = null
    private var lastUid = ""
    private var lastUidTime = 0L

    private var serverUrl = defaultServer
    private var deviceToken: String? = null
    private var isLoggedIn = false
    private val sessionIds = mutableListOf<String?>()
    private val sessionLabels = mutableListOf<String>()

    private lateinit var lblAccount: TextView
    private lateinit var lblOpenCount: TextView
    private lateinit var lblNfcStatus: TextView
    private lateinit var sessionSpinner: Spinner
    private lateinit var inputCode: EditText
    private lateinit var resultCard: LinearLayout
    private lateinit var lblResultBadge: TextView
    private lateinit var lblResultName: TextView
    private lateinit var lblResultDetail: TextView
    private lateinit var lblStats: TextView
    private lateinit var historyContainer: LinearLayout

    private var countOk = 0
    private var countDup = 0
    private var countErr = 0

    private val qrLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents?.trim()
        if (!contents.isNullOrBlank()) {
            sendScan("QR", contents)
        }
    }

    private val pollRunnable = object : Runnable {
        override fun run() {
            if (isLoggedIn) fetchOpenSessions()
            uiHandler.postDelayed(this, 10_000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        serverUrl = prefs.getString("server_url", defaultServer) ?: defaultServer
        deviceToken = prefs.getString("device_token", null)
        nfcAdapter = NfcAdapter.getDefaultAdapter(this)

        setContentView(buildMainUi())
        updateNfcStatusLabel()

        if (!deviceToken.isNullOrBlank()) {
            isLoggedIn = true
            lblAccount.text = "Thiết bị đã ghép nối • $serverUrl"
            fetchOpenSessions()
        } else {
            showAuthDialog()
        }
    }

    override fun onResume() {
        super.onResume()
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

    private fun cardBg(fillHex: String, strokeHex: String, radiusDp: Int = 12): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(fillHex))
            setStroke(dp(1), Color.parseColor(strokeHex))
            cornerRadius = dp(radiusDp).toFloat()
        }
    }

    private fun buildMainUi(): View {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F8FAFC"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(16), dp(16), dp(24))
        }

        // Header Card
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(16), dp(14), dp(16), dp(14))
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "HCMUE — Điểm danh"
            textSize = 18f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val btnAuth = Button(this).apply {
            text = "Tài khoản"
            textSize = 12f
            setOnClickListener { showAuthDialog() }
        }
        titleRow.addView(title)
        titleRow.addView(btnAuth)
        header.addView(titleRow)

        lblAccount = TextView(this).apply {
            text = "Chưa đăng nhập"
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        header.addView(lblAccount)

        lblNfcStatus = TextView(this).apply {
            textSize = 12f
            setPadding(0, dp(4), 0, 0)
        }
        header.addView(lblNfcStatus)
        root.addView(header)

        // Session Selector Card
        val sessCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(16), dp(14), dp(16), dp(14))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(12) }
        }
        lblOpenCount = TextView(this).apply {
            text = "Đang mở: 0 buổi"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#059669"))
        }
        sessCard.addView(lblOpenCount)

        sessionSpinner = Spinner(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(6) }
        }
        sessCard.addView(sessionSpinner)

        // Unified QR / MSSV input
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        inputCode = EditText(this).apply {
            hint = "Quét mã QR hoặc nhập MSSV..."
            textSize = 14f
            setSingleLine(true)
            background = cardBg("#FFFFFF", "#CBD5E1", 8)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val btnScan = Button(this).apply {
            text = "Điểm danh"
            setTextColor(Color.WHITE)
            background = cardBg("#1E3A5F", "#1E3A5F", 8)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = dp(8) }
            setOnClickListener { submitManualOrQr() }
        }
        inputRow.addView(inputCode)
        inputRow.addView(btnScan)
        sessCard.addView(inputRow)

        val btnCameraQr = Button(this).apply {
            text = "Quét mã QR bằng Camera"
            setTextColor(Color.WHITE)
            background = cardBg("#0F766E", "#0F766E", 8)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
            setOnClickListener {
                val opts = ScanOptions().apply {
                    setPrompt("Đưa mã QR / Barcode trên thẻ sinh viên vào khung quét")
                    setBeepEnabled(true)
                    setOrientationLocked(true)
                }
                qrLauncher.launch(opts)
            }
        }
        sessCard.addView(btnCameraQr)
        root.addView(sessCard)

        // Result Card
        resultCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(16), dp(14), dp(16), dp(14))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(12) }
        }
        lblResultBadge = TextView(this).apply {
            text = "SẴN SÀNG"
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#64748B"))
        }
        lblResultName = TextView(this).apply {
            text = "Chạm thẻ NFC hoặc nhập MSSV"
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(0, dp(4), 0, dp(2))
        }
        lblResultDetail = TextView(this).apply {
            text = "Hệ thống sẵn sàng ghi nhận điểm danh."
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        resultCard.addView(lblResultBadge)
        resultCard.addView(lblResultName)
        resultCard.addView(lblResultDetail)
        root.addView(resultCard)

        // Stats
        lblStats = TextView(this).apply {
            text = "Thành công: 0  •  Trùng: 0  •  Lỗi: 0"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#1E293B"))
            setPadding(dp(4), dp(12), dp(4), dp(6))
        }
        root.addView(lblStats)

        // History Card
        historyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        root.addView(historyContainer)

        val footer = TextView(this).apply {
            text = "© Copyright by Truong Minh Khiem"
            textSize = 11f
            gravity = Gravity.CENTER
            setTextColor(Color.parseColor("#94A3B8"))
            setPadding(0, dp(16), 0, dp(4))
        }
        root.addView(footer)

        scroll.addView(root)
        return scroll
    }

    private fun updateNfcStatusLabel() {
        val adapter = nfcAdapter
        if (adapter == null) {
            lblNfcStatus.text = "● NFC: Thiết bị không hỗ trợ NFC"
            lblNfcStatus.setTextColor(Color.parseColor("#64748B"))
        } else if (!adapter.isEnabled) {
            lblNfcStatus.text = "● NFC: Đang tắt (hãy bật NFC trong Cài đặt)"
            lblNfcStatus.setTextColor(Color.parseColor("#D97706"))
        } else {
            lblNfcStatus.text = "● NFC: Sẵn sàng quét thẻ"
            lblNfcStatus.setTextColor(Color.parseColor("#059669"))
        }
    }

    private fun showAuthDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(14), dp(20), dp(8))
        }
        val edtServer = EditText(this).apply {
            hint = "Địa chỉ server"
            setText(serverUrl)
        }
        val edtUser = EditText(this).apply {
            hint = "Tên đăng nhập quản trị (hoặc để trống nếu dùng mã ghép nối)"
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
                    loginAdmin(edtUser.text.toString().trim(), edtPass.text.toString())
                }
            }
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun loginAdmin(username: String, password: String) {
        ioExecutor.execute {
            try {
                val body = JSONObject().put("username", username).put("password", password).toString()
                val req = Request.Builder()
                    .url("$serverUrl/api/auth/login")
                    .post(body.toRequestBody(jsonType))
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    val data = JSONObject(res.body?.string() ?: "{}")
                    uiHandler.post {
                        if (res.isSuccessful && data.optBoolean("success") && data.optString("accountType") == "ADMIN") {
                            isLoggedIn = true
                            deviceToken = null
                            prefs.edit().remove("device_token").putString("last_username", username).apply()
                            val name = data.optJSONObject("admin")?.optString("fullName") ?: username
                            lblAccount.text = "Quản trị: $name • $serverUrl"
                            Toast.makeText(this, "Đăng nhập thành công", Toast.LENGTH_SHORT).show()
                            fetchOpenSessions()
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
                            lblAccount.text = "Thiết bị: ${data.optString("name", Build.MODEL)} • $serverUrl"
                            Toast.makeText(this, "Ghép nối thành công", Toast.LENGTH_SHORT).show()
                            fetchOpenSessions()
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

    private fun fetchOpenSessions() {
        ioExecutor.execute {
            try {
                val rb = Request.Builder().url("$serverUrl/api/attendance/sessions?status=OPEN")
                deviceToken?.let { rb.header("x-device-token", it) }
                httpClient.newCall(rb.build()).execute().use { res ->
                    if (!res.isSuccessful) return@use
                    val data = JSONObject(res.body?.string() ?: "{}")
                    val arr = data.optJSONArray("data") ?: return@use
                    val ids = mutableListOf<String?>(null)
                    val labels = mutableListOf("— Tự động theo buổi đang mở gần nhất —")
                    for (i in 0 until arr.length()) {
                        val obj = arr.getJSONObject(i)
                        ids.add(obj.optString("id"))
                        labels.add(obj.optString("name"))
                    }
                    val now = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                    uiHandler.post {
                        val prevId = sessionIds.getOrNull(sessionSpinner.selectedItemPosition)
                        sessionIds.clear()
                        sessionIds.addAll(ids)
                        sessionLabels.clear()
                        sessionLabels.addAll(labels)
                        lblOpenCount.text = "Đang mở: ${arr.length()} buổi (cập nhật $now)"
                        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, sessionLabels)
                        sessionSpinner.adapter = adapter
                        val idx = if (prevId != null) sessionIds.indexOf(prevId).coerceAtLeast(0) else 0
                        sessionSpinner.setSelection(idx)
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    override fun onTagDiscovered(tag: Tag?) {
        val bytes = tag?.id ?: return
        val uid = bytes.joinToString("") { "%02X".format(it) }
        val now = System.currentTimeMillis()
        if (uid == lastUid && now - lastUidTime < 3000) return
        lastUid = uid
        lastUidTime = now
        sendScan("NFC", uid)
    }

    private fun submitManualOrQr() {
        val raw = inputCode.text.toString().trim()
        if (raw.isBlank()) return
        inputCode.setText("")
        val clean = raw.replace(".", "").replace(" ", "")
        val mode = if (clean.all { it.isDigit() } && clean.length in 8..12) "MSSV" else "QR"
        sendScan(mode, raw)
    }

    private fun sendScan(mode: String, value: String) {
        if (!isLoggedIn) {
            uiHandler.post { showAuthDialog() }
            return
        }
        val selectedSessionId = sessionIds.getOrNull(sessionSpinner.selectedItemPosition)
        ioExecutor.execute {
            try {
                val payload = JSONObject()
                    .put("platform", "ANDROID_${Build.VERSION.RELEASE}")
                    .put("requestId", UUID.randomUUID().toString())
                if (!selectedSessionId.isNullOrBlank()) payload.put("sessionId", selectedSessionId)

                val endpoint = when (mode) {
                    "NFC" -> {
                        payload.put("uid", value)
                        "/api/scan/nfc"
                    }
                    "QR" -> {
                        payload.put("qr", value)
                        "/api/scan/qr"
                    }
                    else -> {
                        payload.put("studentNo", value)
                        "/api/scan/student-no"
                    }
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
        val status = data.optString("status", if (data.optBoolean("success")) "SUCCESS" else "ERROR").uppercase(Locale.US)
        val message = data.optString("message", "")
        val student = data.optJSONObject("student")
        val fullName = student?.optString("fullName", "—") ?: "—"
        val studentNo = student?.optString("studentNo", raw) ?: raw

        val isDup = status.contains("DUPLICATE")
        val isOk = !isDup && (status in listOf("SUCCESS", "RECORDED", "OK", "RFID_REGISTERED", "RFID_REPLACED") || data.optBoolean("success"))

        if (isDup) {
            countDup++
            vibrate(140)
            resultCard.background = cardBg("#FFFBEB", "#F59E0B")
            lblResultBadge.text = "ĐÃ ĐIỂM DANH TRƯỚC ĐÓ"
            lblResultBadge.setTextColor(Color.parseColor("#D97706"))
            lblResultName.text = "$fullName ($studentNo)"
        } else if (isOk) {
            countOk++
            vibrate(80)
            resultCard.background = cardBg("#F0FDF4", "#22C55E")
            lblResultBadge.text = "ĐIỂM DANH THÀNH CÔNG"
            lblResultBadge.setTextColor(Color.parseColor("#059669"))
            lblResultName.text = "$fullName ($studentNo)"
        } else {
            countErr++
            vibrate(250)
            resultCard.background = cardBg("#FEF2F2", "#EF4444")
            lblResultBadge.text = "KHÔNG THÀNH CÔNG ($mode)"
            lblResultBadge.setTextColor(Color.parseColor("#DC2626"))
            lblResultName.text = raw
        }

        lblResultDetail.text = message
        lblStats.text = "Thành công: $countOk  •  Trùng: $countDup  •  Lỗi: $countErr"

        val timeStr = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val row = TextView(this).apply {
            text = "[$timeStr] [$mode] $studentNo — $fullName ($status)"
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
