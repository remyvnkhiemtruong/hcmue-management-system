package vn.edu.hcmue.attendance

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Size
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class QrScannerActivity : AppCompatActivity() {

    private val cameraExecutor = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val isProcessing = AtomicBoolean(false)

    private lateinit var previewView: PreviewView
    private lateinit var lblHint: TextView
    private lateinit var overlayCard: LinearLayout
    private lateinit var lblBadge: TextView
    private lateinit var lblStudentName: TextView
    private lateinit var lblStudentMeta: TextView
    private lateinit var lblMessage: TextView
    private var cameraControlRef: Camera? = null
    private var torchOn = false

    private var serverUrl = "https://tinhnguyen.tmkhiem.id.vn"
    private var deviceToken: String? = null
    private var sessionId: String? = null
    private var roundId: String? = null
    private var lastQr = ""
    private var lastQrTime = 0L

    private val hideOverlayRunnable = Runnable {
        if (!isFinishing && !isDestroyed) {
            overlayCard.visibility = View.GONE
        }
    }

    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()
    private val httpClient: OkHttpClient by lazy {
        loadCookiesFromPrefs()
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .cookieJar(object : CookieJar {
                override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {}
                override fun loadForRequest(url: HttpUrl): List<Cookie> = cookieStore[url.host] ?: emptyList()
            })
            .build()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val prefs = getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
        serverUrl = (prefs.getString("server_url", serverUrl) ?: serverUrl).trimEnd('/')
        deviceToken = prefs.getString("device_token", null)
        sessionId = intent.getStringExtra("sessionId")
        roundId = intent.getStringExtra("roundId")
        val sessionName = intent.getStringExtra("sessionName") ?: "Đang quét mã QR"
        val roundName = intent.getStringExtra("roundName") ?: ""

        setContentView(buildScannerUi(sessionName, roundName))
        startCamera()
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun roundedBg(fillHex: String, strokeHex: String, radiusDp: Int = 14, strokeDp: Int = 2): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(fillHex))
            setStroke(dp(strokeDp), Color.parseColor(strokeHex))
            cornerRadius = dp(radiusDp).toFloat()
        }
    }

    private fun buildScannerUi(sessionName: String, roundName: String): View {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }

        previewView = PreviewView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
        root.addView(previewView)

        // Centered QR reticle frame
        val frameGuide = View(this).apply {
            background = GradientDrawable().apply {
                setColor(Color.TRANSPARENT)
                setStroke(dp(3), Color.parseColor("#38BDF8"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = FrameLayout.LayoutParams(dp(260), dp(260), Gravity.CENTER)
        }
        root.addView(frameGuide)

        lblHint = TextView(this).apply {
            text = "Đưa mã QR vào khung • Chạm màn hình để lấy nét"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg("#990F172A", "#38BDF8", 99, 1)
            setPadding(dp(14), dp(6), dp(14), dp(6))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ).apply {
                topMargin = dp(165)
            }
        }
        root.addView(lblHint)

        previewView.setOnTouchListener { _, event ->
            if (event.action == MotionEvent.ACTION_UP) {
                val factory = previewView.meteringPointFactory
                val pt = factory.createPoint(event.x, event.y)
                cameraControlRef?.cameraControl?.startFocusAndMetering(
                    FocusMeteringAction.Builder(pt).build()
                )
            }
            true
        }

        // Top Bar
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#CC0F172A"))
            setPadding(dp(14), dp(14), dp(14), dp(14))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            )
        }
        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(TextView(this).apply {
            text = "Quét mã QR"
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        titleCol.addView(TextView(this).apply {
            text = if (roundName.isNotBlank()) "$sessionName • $roundName" else sessionName
            textSize = 12f
            setTextColor(Color.parseColor("#CBD5E1"))
        })
        val btnFlash = Button(this).apply {
            text = "Đèn"
            isAllCaps = false
            stateListAnimator = null
            textSize = 12f
            setTextColor(Color.WHITE)
            background = roundedBg("#1E3A5F", "#38BDF8", 10, 1)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginEnd = dp(8) }
            setOnClickListener {
                torchOn = !torchOn
                cameraControlRef?.cameraControl?.enableTorch(torchOn)
                text = if (torchOn) "Tắt đèn" else "Đèn"
            }
        }
        val btnClose = Button(this).apply {
            text = "Đóng"
            isAllCaps = false
            stateListAnimator = null
            textSize = 12f
            setTextColor(Color.WHITE)
            background = roundedBg("#DC2626", "#DC2626", 10, 0)
            setPadding(dp(14), dp(8), dp(14), dp(8))
            setOnClickListener { finish() }
        }
        topBar.addView(titleCol)
        topBar.addView(btnFlash)
        topBar.addView(btnClose)
        root.addView(topBar)

        // Bottom 3-Second Student Info Overlay Card
        overlayCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBg("#FFFFFF", "#059669", 16, 2)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            visibility = View.GONE
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            ).apply {
                setMargins(dp(16), dp(16), dp(16), dp(28))
            }
        }
        lblBadge = TextView(this).apply {
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
        }
        lblStudentName = TextView(this).apply {
            textSize = 18f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(0, dp(4), 0, dp(2))
        }
        lblStudentMeta = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#334155"))
        }
        lblMessage = TextView(this).apply {
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
            setPadding(0, dp(4), 0, 0)
        }
        overlayCard.addView(lblBadge)
        overlayCard.addView(lblStudentName)
        overlayCard.addView(lblStudentMeta)
        overlayCard.addView(lblMessage)
        root.addView(overlayCard)

        return root
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = future.get()
            val preview = Preview.Builder().build().also {
                it.setSurfaceProvider(previewView.surfaceProvider)
            }
            val options = BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
                .build()
            val scanner = BarcodeScanning.getClient(options)
            @Suppress("DEPRECATION")
            val analysis = ImageAnalysis.Builder()
                .setTargetResolution(Size(1280, 720))
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
            analysis.setAnalyzer(cameraExecutor) { imageProxy ->
                processFrame(imageProxy, scanner)
            }
            try {
                provider.unbindAll()
                cameraControlRef = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            } catch (_: Exception) {
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @OptIn(ExperimentalGetImage::class)
    private fun processFrame(imageProxy: ImageProxy, scanner: com.google.mlkit.vision.barcode.BarcodeScanner) {
        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            imageProxy.close()
            return
        }
        val image = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
        scanner.process(image)
            .addOnSuccessListener { barcodes ->
                val b = barcodes.firstOrNull()
                val raw = (b?.rawValue ?: b?.displayValue ?: b?.rawBytes?.let { String(it, Charsets.UTF_8) })?.trim()
                if (!raw.isNullOrEmpty()) {
                    val now = System.currentTimeMillis()
                    if ((raw != lastQr || now - lastQrTime > 3000L) && isProcessing.compareAndSet(false, true)) {
                        lastQr = raw
                        lastQrTime = now
                        vibrateShort()
                        if (sessionId.isNullOrBlank()) {
                            uiHandler.post {
                                setResult(RESULT_OK, android.content.Intent().putExtra("QR_RESULT", raw))
                                finish()
                            }
                            return@addOnSuccessListener
                        }
                        uiHandler.post {
                            if (!isFinishing && !isDestroyed) {
                                lblHint.text = "Đã nhận mã QR — đang tra cứu..."
                            }
                        }
                        sendQrToServer(raw)
                    }
                }
            }
            .addOnFailureListener {
                // Keep scanning on frame decode error
            }
            .addOnCompleteListener {
                imageProxy.close()
            }
    }

    private fun sendQrToServer(qrValue: String) {
        ioExecutor.execute {
            try {
                val payload = JSONObject().apply {
                    put("qr", qrValue)
                    if (!sessionId.isNullOrBlank()) put("sessionId", sessionId)
                    if (!roundId.isNullOrBlank()) put("roundId", roundId)
                    put("source", "ANDROID_QR")
                }
                val rb = Request.Builder()
                    .url("$serverUrl/api/scan/qr")
                    .post(payload.toString().toRequestBody(jsonType))
                deviceToken?.let { rb.header("x-device-token", it) }
                httpClient.newCall(rb.build()).execute().use { resp ->
                    val body = JSONObject(resp.body?.string() ?: "{}")
                    val ok = resp.isSuccessful && body.optBoolean("success", false)
                    val student = body.optJSONObject("student")
                    val att = body.optJSONObject("attendance")
                    val fullName = student?.optString("fullName", "") ?: ""
                    val studentNo = student?.optString("studentNo", "") ?: ""
                    val dept = student?.optString("department", "") ?: ""
                    val msg = att?.optString("message")?.ifBlank { null }
                        ?: body.optString("message", if (ok) "Điểm danh thành công" else "Không tìm thấy sinh viên")
                    val status = att?.optString("status", "") ?: ""
                    showStudentOverlayFor3s(ok, status, fullName, studentNo, dept, msg)
                }
            } catch (_: Exception) {
                showStudentOverlayFor3s(false, "ERROR", "Lỗi kết nối máy chủ", "", "", "Vui lòng kiểm tra mạng và thử lại.")
            } finally {
                uiHandler.postDelayed({ isProcessing.set(false) }, 1200L)
            }
        }
    }

    private fun showStudentOverlayFor3s(
        ok: Boolean,
        status: String,
        fullName: String,
        studentNo: String,
        dept: String,
        message: String
    ) {
        uiHandler.post {
            if (isFinishing || isDestroyed) return@post
            val isDup = status == "DUPLICATE"
            val borderHex = when {
                isDup -> "#D97706"
                ok -> "#059669"
                else -> "#DC2626"
            }
            val badgeText = when {
                isDup -> "ĐÃ ĐIỂM DANH TRƯỚC ĐÓ"
                ok -> "ĐIỂM DANH THÀNH CÔNG"
                else -> "KHÔNG NHẬN DIỆN ĐƯỢC"
            }
            overlayCard.background = roundedBg("#FFFFFF", borderHex, 16, 2)
            lblBadge.text = badgeText
            lblBadge.setTextColor(Color.parseColor(borderHex))
            lblStudentName.text = fullName.ifBlank { "Không tìm thấy sinh viên" }
            lblStudentMeta.text = listOf(studentNo, dept).filter { it.isNotBlank() }.joinToString(" • ")
            lblStudentMeta.visibility = if (lblStudentMeta.text.isNotBlank()) View.VISIBLE else View.GONE
            lblMessage.text = message
            overlayCard.visibility = View.VISIBLE
            lblHint.text = "Đưa mã QR vào khung • Chạm màn hình để lấy nét"

            uiHandler.removeCallbacks(hideOverlayRunnable)
            uiHandler.postDelayed(hideOverlayRunnable, 3000L)
        }
    }

    private fun vibrateShort() {
        try {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(60)
            }
        } catch (_: Exception) {
        }
    }

    private fun loadCookiesFromPrefs() {
        try {
            val prefs = getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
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

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        cameraExecutor.shutdownNow()
        ioExecutor.shutdownNow()
        super.onDestroy()
    }
}
