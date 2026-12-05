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
import android.widget.AdapterView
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
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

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
    val activityId: String?,
    val rounds: List<RoundItem>
)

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
            .readTimeout(15, TimeUnit.SECONDS)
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
    private var lastUidRound = ""
    private var lastUidTime = 0L

    private var serverUrl = defaultServer
    private var deviceToken: String? = null
    private var isLoggedIn = false
    private var isAdminSession = false

    private val sessionsList = mutableListOf<SessionItem>()
    private var selectedSessionId: String? = null
    private var selectedRoundId: String? = null
    private var showingSummaryTab = true

    private lateinit var lblAccount: TextView
    private lateinit var lblOpenCount: TextView
    private lateinit var lblNfcStatus: TextView
    private lateinit var sessionSpinner: Spinner
    private lateinit var btnRoundIn: Button
    private lateinit var btnRoundOut: Button
    private lateinit var lblActiveRound: TextView
    private lateinit var inputCode: EditText
    private lateinit var resultCard: LinearLayout
    private lateinit var lblResultBadge: TextView
    private lateinit var lblResultName: TextView
    private lateinit var lblResultDetail: TextView
    private lateinit var lblStats: TextView
    private lateinit var btnApproveCompleted: Button
    private lateinit var btnTabSummary: Button
    private lateinit var btnTabHistory: Button
    private lateinit var summaryContainer: LinearLayout
    private lateinit var historyContainer: LinearLayout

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
            isAdminSession = false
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
            text = "HCMUE — Điểm danh Đầu / Cuối ca"
            textSize = 17f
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

        // Session & Check-in / Check-out Selector Card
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
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                    val sess = sessionsList.getOrNull(position)
                    selectedSessionId = sess?.id
                    if (sess != null) {
                        val hasCurrent = sess.rounds.any { it.id == selectedRoundId }
                        if (!hasCurrent) {
                            selectedRoundId = sess.rounds.firstOrNull { it.status == "OPEN" }?.id ?: sess.rounds.firstOrNull()?.id
                        }
                        syncRoundButtons()
                        fetchSessionSummary()
                    } else {
                        selectedRoundId = null
                        syncRoundButtons()
                    }
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
        sessCard.addView(sessionSpinner)

        // Prominent Đầu ca / Cuối ca toggle buttons
        val roundRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        btnRoundIn = Button(this).apply {
            text = "Đầu ca (Check-in)"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            isAllCaps = false
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginEnd = dp(6) }
            setOnClickListener { selectRoundKind(false) }
        }
        btnRoundOut = Button(this).apply {
            text = "Cuối ca (Check-out)"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            isAllCaps = false
            layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply { marginStart = dp(6) }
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

        // MSSV manual entry (camera-free)
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        inputCode = EditText(this).apply {
            hint = "Hoặc nhập MSSV..."
            textSize = 14f
            setSingleLine(true)
            background = cardBg("#FFFFFF", "#CBD5E1", 8)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val btnScan = Button(this).apply {
            text = "Điểm danh"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = cardBg("#1E3A5F", "#1E3A5F", 8)
            setPadding(dp(14), dp(10), dp(14), dp(10))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = dp(8) }
            setOnClickListener { submitManualMssv() }
        }
        inputRow.addView(inputCode)
        inputRow.addView(btnScan)
        sessCard.addView(inputRow)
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
            text = "Chọn lượt Đầu ca hoặc Cuối ca trước khi chạm thẻ."
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        resultCard.addView(lblResultBadge)
        resultCard.addView(lblResultName)
        resultCard.addView(lblResultDetail)
        root.addView(resultCard)

        // Live 4-KPI Stats Bar + Approve Completed Volunteer Days Button
        lblStats = TextView(this).apply {
            text = "Đầu ca: 0  •  Cuối ca: 0  •  Đủ Vào/Ra: 0  •  Thiếu ra: 0"
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#1E293B"))
            setPadding(dp(4), dp(12), dp(4), dp(6))
        }
        root.addView(lblStats)

        btnApproveCompleted = Button(this).apply {
            text = "Duyệt & Cộng ngày TN (0 SV đủ Đầu/Cuối ca)"
            isAllCaps = false
            textSize = 13f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = cardBg("#059669", "#059669", 10)
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(44)
            ).apply { bottomMargin = dp(10) }
            setOnClickListener { approveCompletedStudents() }
        }
        root.addView(btnApproveCompleted)

        // 2-Tab Switcher: Paired Summary vs Scan History
        val tabRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(8) }
        }
        btnTabSummary = Button(this).apply {
            text = "Tổng hợp Đầu / Cuối ca"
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

        summaryContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(14), dp(10), dp(14), dp(10))
        }
        root.addView(summaryContainer)

        historyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardBg("#FFFFFF", "#E2E8F0")
            setPadding(dp(14), dp(10), dp(14), dp(10))
            visibility = View.GONE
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

        syncRoundButtons()
        switchListTab(true)

        scroll.addView(root)
        return scroll
    }

    private fun switchListTab(summary: Boolean) {
        showingSummaryTab = summary
        summaryContainer.visibility = if (summary) View.VISIBLE else View.GONE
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

    private fun isRoundCheckOut(r: RoundItem): Boolean {
        val rt = r.roundType.uppercase(Locale.US)
        if (rt == "CHECK_OUT") return true
        if (rt == "CHECK_IN") return false
        val name = r.roundName.lowercase(Locale.getDefault())
        return r.roundNumber == 2 || name.contains("cuối ca") || name.contains("check-out") || name.contains("(ra)")
    }

    private fun currentSession(): SessionItem? = sessionsList.firstOrNull { it.id == selectedSessionId }

    private fun selectRoundKind(wantOut: Boolean) {
        val sess = currentSession() ?: return
        val match = sess.rounds.firstOrNull { isRoundCheckOut(it) == wantOut } ?: return
        selectedRoundId = match.id
        syncRoundButtons()
    }

    private fun syncRoundButtons() {
        val sess = currentSession()
        val isSingle = sess != null && (
            sess.sessionType.equals("SINGLE_ROUND", true) ||
                sess.sessionType.equals("FREE", true) ||
                sess.rounds.size <= 1
            )
        if (isSingle) {
            btnRoundIn.text = "Điểm danh (1 lượt)"
            btnRoundIn.background = cardBg("#1E3A5F", "#1E3A5F", 10)
            btnRoundIn.setTextColor(Color.WHITE)
            btnRoundOut.visibility = View.GONE
            lblActiveRound.text = "Chế độ: Điểm danh 1 lượt"
            return
        }
        btnRoundIn.text = "Đầu ca (Check-in)"
        btnRoundOut.visibility = View.VISIBLE
        val active = sess?.rounds?.firstOrNull { it.id == selectedRoundId }
        val isOut = active != null && isRoundCheckOut(active)
        if (isOut) {
            btnRoundIn.background = cardBg("#FFFFFF", "#CBD5E1", 10)
            btnRoundIn.setTextColor(Color.parseColor("#475569"))
            btnRoundOut.background = cardBg("#4F46E5", "#4F46E5", 10)
            btnRoundOut.setTextColor(Color.WHITE)
        } else {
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
        } else if (!adapter.isEnabled) {
            lblNfcStatus.text = "● NFC: Đang tắt (hãy bật NFC trong Cài đặt)"
            lblNfcStatus.setTextColor(Color.parseColor("#D97706"))
        } else {
            lblNfcStatus.text = "● NFC: Sẵn sàng quét thẻ sinh viên"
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
                            isAdminSession = true
                            deviceToken = null
                            prefs.edit().remove("device_token").putString("last_username", username).apply()
                            val name = data.optJSONObject("admin")?.optString("fullName")
                                ?: studentObj?.optString("fullName")
                                ?: username
                            lblAccount.text = "$name ($username) • $serverUrl"
                            Toast.makeText(this, "Đăng nhập thành công", Toast.LENGTH_SHORT).show()
                            fetchOpenSessions()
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
                            isAdminSession = false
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
                        val actId = obj.optString("activityId", "").ifBlank { null }
                        val stype = obj.optString("sessionType", "CHECK_IN_OUT")
                        parsed.add(SessionItem(obj.optString("id"), obj.optString("name"), stype, actId, rounds))
                    }
                    val now = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
                    uiHandler.post {
                        val prevId = selectedSessionId
                        sessionsList.clear()
                        sessionsList.addAll(parsed)
                        lblOpenCount.text = "Đang mở: ${parsed.size} buổi ($now)"
                        val labels = if (parsed.isEmpty()) listOf("— Chưa có buổi điểm danh đang mở —") else parsed.map { it.name }
                        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, labels)
                        sessionSpinner.adapter = adapter
                        val idx = if (prevId != null) parsed.indexOfFirst { it.id == prevId }.coerceAtLeast(0) else 0
                        if (parsed.isNotEmpty()) {
                            sessionSpinner.setSelection(idx)
                            selectedSessionId = parsed[idx].id
                            if (parsed[idx].rounds.none { it.id == selectedRoundId }) {
                                selectedRoundId = parsed[idx].rounds.firstOrNull { it.status == "OPEN" }?.id
                                    ?: parsed[idx].rounds.firstOrNull()?.id
                            }
                            syncRoundButtons()
                            fetchSessionSummary()
                        }
                    }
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

                    uiHandler.post {
                        lblStats.text = if (isSingleMode) {
                            "Chế độ 1 lượt  •  Đã điểm danh: $cDone SV"
                        } else {
                            "Đầu ca: $cIn  •  Cuối ca: $cOut  •  Đủ Vào/Ra: $cDone  •  Thiếu ra: $cMiss"
                        }
                        val sess = currentSession()
                        val showApprove = !isSingleMode && isAdminSession && !sess?.activityId.isNullOrBlank()
                        btnApproveCompleted.visibility = if (showApprove) View.VISIBLE else View.GONE
                        btnApproveCompleted.text = "Duyệt & Cộng ngày TN ($cDone SV đủ Đầu/Cuối ca)"
                        btnApproveCompleted.isEnabled = cDone > 0

                        summaryContainer.removeAllViews()
                        if (arr.length() == 0) {
                            summaryContainer.addView(TextView(this).apply {
                                text = "Chưa có sinh viên nào điểm danh trong buổi này"
                                textSize = 12f
                                setTextColor(Color.parseColor("#94A3B8"))
                                setPadding(0, dp(10), 0, dp(10))
                            })
                        } else {
                            for (i in 0 until arr.length()) {
                                val r = arr.getJSONObject(i)
                                val mssv = r.optString("studentNo")
                                val name = r.optString("fullName")
                                val cin = r.optString("checkInTime", "").let { if (it.length >= 19) it.substring(11, 19) else "—" }
                                val cout = r.optString("checkOutTime", "").let { if (it.length >= 19) it.substring(11, 19) else "Chưa ra" }
                                val status = r.optString("status")
                                val approved = r.optBoolean("approvedVolunteer", false)
                                val rowText = if (isSingleMode) {
                                    "${i + 1}. $name ($mssv)\n   Thời gian: $cin  |  ✓ Đã điểm danh"
                                } else {
                                    val badge = if (status == "COMPLETED") {
                                        if (approved) "✓ Đủ Vào/Ra • Đã cộng TN" else "✓ Đủ Vào/Ra"
                                    } else {
                                        "⏳ Thiếu Cuối ca"
                                    }
                                    "${i + 1}. $name ($mssv)\n   Vào: $cin  |  Ra: $cout  |  $badge"
                                }
                                val row = TextView(this).apply {
                                    text = rowText
                                    textSize = 12f
                                    setTextColor(Color.parseColor(if (isSingleMode || status == "COMPLETED") "#065F46" else "#92400E"))
                                    setPadding(0, dp(6), 0, dp(6))
                                }
                                summaryContainer.addView(row)
                            }
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun approveCompletedStudents() {
        val sid = selectedSessionId ?: return
        ioExecutor.execute {
            try {
                val req = Request.Builder()
                    .url("$serverUrl/api/attendance/sessions/$sid/approve-completed")
                    .post("{}".toRequestBody(jsonType))
                    .build()
                httpClient.newCall(req).execute().use { res ->
                    val data = JSONObject(res.body?.string() ?: "{}")
                    uiHandler.post {
                        Toast.makeText(
                            this,
                            data.optString("message", if (res.isSuccessful) "Đã duyệt & cộng ngày TN" else "Không thể duyệt"),
                            Toast.LENGTH_LONG
                        ).show()
                        if (res.isSuccessful) fetchSessionSummary()
                    }
                }
            } catch (e: Exception) {
                uiHandler.post { Toast.makeText(this, "Lỗi: ${e.message}", Toast.LENGTH_LONG).show() }
            }
        }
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
            lblResultBadge.text = if (status == "MISSING_CHECK_IN") "CHƯA ĐIỂM DANH ĐẦU CA" else "KHÔNG THÀNH CÔNG ($mode)"
            lblResultBadge.setTextColor(Color.parseColor("#DC2626"))
            lblResultName.text = if (fullName != "—") "$fullName ($studentNo)" else raw
        }

        lblResultDetail.text = message

        val timeStr = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val row = TextView(this).apply {
            text = "[$timeStr] [$mode] $studentNo — $fullName ($status)\n   $message"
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
