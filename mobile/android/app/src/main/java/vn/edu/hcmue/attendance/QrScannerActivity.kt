package vn.edu.hcmue.attendance

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.ToneGenerator
import android.nfc.NfcAdapter
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.text.TextUtils
import android.util.Size
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.TorchState
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import org.json.JSONObject
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class QrScannerActivity : AppCompatActivity() {

    companion object {
        private const val KEY_SCANNED_COUNT = "scanned_count"
    }

    private lateinit var api: ApiClient
    private val cameraExecutor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())
    private val isProcessing = AtomicBoolean(false)
    private val isClosing = AtomicBoolean(false)
    private val scannedCount = AtomicInteger(0)
    private val toneLock = Any()

    private lateinit var previewView: PreviewView
    private lateinit var lblHint: TextView
    private lateinit var lblCounter: TextView
    private lateinit var btnFlash: Button
    private lateinit var overlayCard: LinearLayout
    private lateinit var overlayHeaderStrip: LinearLayout
    private lateinit var lblBadge: TextView
    private lateinit var lblStudentName: TextView
    private lateinit var lblStudentMeta: TextView
    private lateinit var lblMessage: TextView

    private var nfcAdapter: NfcAdapter? = null
    private var toneGenerator: ToneGenerator? = null
    private var cameraControlRef: Camera? = null
    private var cameraProviderRef: ProcessCameraProvider? = null
    private var imageAnalysisRef: ImageAnalysis? = null
    private var barcodeScanner: BarcodeScanner? = null
    private var torchOn = false

    private var sessionId: String = ""
    private var conferenceId: String = ""
    private var roundId: String? = null
    @Volatile
    private var lastQr = ""
    @Volatile
    private var lastQrTime = 0L

    private val hideOverlayRunnable = Runnable {
        if (!isClosing.get() && !isFinishing && !isDestroyed) {
            overlayCard.visibility = View.GONE
            lblHint.visibility = View.VISIBLE
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Edge-to-edge + display cutout support
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        try {
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = false
            controller.isAppearanceLightNavigationBars = false
        } catch (_: Exception) {
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            UiKit.toast(this, "Cần cấp quyền Camera để quét mã QR")
            finish()
            return
        }

        api = ApiClient.getInstance(this)
        UiKit.darkMode = api.darkMode
        nfcAdapter = try {
            NfcAdapter.getDefaultAdapter(this)
        } catch (_: Exception) {
            null
        }

        val sid = intent.getStringExtra("sessionId")?.trim().orEmpty()
        val cid = intent.getStringExtra("conferenceId")?.trim().orEmpty()
        if (sid.isBlank() && cid.isBlank()) {
            UiKit.toast(this, "Thiếu thông tin buổi điểm danh / Hội nghị")
            finish()
            return
        }
        sessionId = sid
        conferenceId = cid
        roundId = intent.getStringExtra("roundId")?.trim()?.takeIf { it.isNotEmpty() }
        val sessionName = intent.getStringExtra("sessionName") ?: if (cid.isNotBlank()) "Điểm danh Hội nghị" else "Đang quét mã QR"
        val roundName = intent.getStringExtra("roundName") ?: if (cid.isNotBlank()) "Hội nghị (SV & Cán bộ)" else ""

        val restoredCount = savedInstanceState?.getInt(KEY_SCANNED_COUNT, 0) ?: 0
        scannedCount.set(restoredCount)
        publishResultCount(restoredCount)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                finishWithCount()
            }
        })

        setContentView(buildScannerUi(sessionName, roundName))
        ViewCompat.requestApplyInsets(window.decorView)
        lblCounter.text = "Đã quét: ${scannedCount.get()}"
        startCamera()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(KEY_SCANNED_COUNT, scannedCount.get())
    }

    override fun onResume() {
        super.onResume()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        // Suppress Android system "New tag collected" sheet if dual-interface card touches phone while scanning QR
        try {
            val adapter = nfcAdapter
            if (adapter != null && adapter.isEnabled) {
                val flags = NfcAdapter.FLAG_READER_NFC_A or
                    NfcAdapter.FLAG_READER_NFC_B or
                    NfcAdapter.FLAG_READER_NFC_F or
                    NfcAdapter.FLAG_READER_NFC_V or
                    NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
                    NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
                adapter.enableReaderMode(this, { /* intentionally suppressed over camera */ }, flags, null)
            }
        } catch (_: Exception) {
        }
    }

    override fun onPause() {
        super.onPause()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        try {
            nfcAdapter?.disableReaderMode(this)
        } catch (_: Exception) {
        }
        releaseToneGenerator()
    }

    private fun publishResultCount(count: Int) {
        setResult(RESULT_OK, Intent().putExtra("SCANNED_COUNT", count))
    }

    private fun finishWithCount() {
        isClosing.set(true)
        publishResultCount(scannedCount.get())
        finish()
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun roundedBg(fillColor: Int, strokeColor: Int, radiusDp: Int = 14, strokeDp: Int = 2): GradientDrawable {
        return GradientDrawable().apply {
            setColor(fillColor)
            if (strokeDp > 0) setStroke(dp(strokeDp), strokeColor)
            cornerRadius = dp(radiusDp).toFloat()
        }
    }

    private fun topRoundedBg(fillColor: Int, radiusDp: Int = 14): GradientDrawable {
        val r = dp(radiusDp).toFloat()
        return GradientDrawable().apply {
            setColor(fillColor)
            cornerRadii = floatArrayOf(r, r, r, r, 0f, 0f, 0f, 0f)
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

        val frameGuide = View(this).apply {
            background = GradientDrawable().apply {
                setColor(Color.TRANSPARENT)
                setStroke(dp(3), Color.parseColor("#38BDF8"))
                cornerRadius = dp(18).toFloat()
            }
            layoutParams = FrameLayout.LayoutParams(dp(252), dp(252), Gravity.CENTER)
        }
        root.addView(frameGuide)

        lblHint = TextView(this).apply {
            text = "Đưa mã QR vào khung • Chạm để lấy nét"
            textSize = 12.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg(Color.parseColor("#B30F172A"), Color.parseColor("#38BDF8"), 99, 1)
            setPadding(dp(14), dp(7), dp(14), dp(7))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            ).apply {
                topMargin = dp(164)
            }
        }
        root.addView(lblHint)

        previewView.setOnTouchListener { v, event ->
            if (event.action == MotionEvent.ACTION_UP) {
                v.performClick()
                try {
                    val factory = previewView.meteringPointFactory
                    val pt = factory.createPoint(event.x, event.y)
                    cameraControlRef?.cameraControl?.startFocusAndMetering(
                        FocusMeteringAction.Builder(pt).build()
                    )
                } catch (_: Exception) {
                }
            }
            true
        }

        // Top Bar (Status & session context only)
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#CC0F172A"))
            setPadding(dp(14), dp(12), dp(14), dp(12))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            )
        }
        val titleLine = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        titleLine.addView(TextView(this).apply {
            text = "Quét mã QR liên tục"
            textSize = 15.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        lblCounter = TextView(this).apply {
            text = "Đã quét: 0"
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg(Color.parseColor("#047857"), Color.parseColor("#34D399"), 99, 1)
            setPadding(dp(10), dp(4), dp(10), dp(4))
        }
        titleLine.addView(lblCounter)
        topBar.addView(titleLine)
        topBar.addView(TextView(this).apply {
            text = if (roundName.isNotBlank()) "$sessionName • $roundName" else sessionName
            textSize = 12.5f
            setTextColor(Color.parseColor("#CBD5E1"))
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(3), 0, 0)
        })
        root.addView(topBar)

        // Bottom Container: Overlay Card + One-Handed Thumb-Zone Controls
        val bottomDock = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
        }

        // High-Contrast 3s Student Info Overlay Card (DayNight surface + solid colored header strip)
        overlayCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = roundedBg(UiKit.SURFACE, Color.parseColor("#047857"), 16, 2)
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                setMargins(dp(14), 0, dp(14), dp(10))
            }
        }
        overlayHeaderStrip = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            background = topRoundedBg(Color.parseColor("#047857"), 14)
            setPadding(dp(14), dp(8), dp(14), dp(8))
        }
        lblBadge = TextView(this).apply {
            textSize = 12f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
        }
        overlayHeaderStrip.addView(lblBadge)
        overlayCard.addView(overlayHeaderStrip)

        val overlayBody = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(12))
        }
        lblStudentName = TextView(this).apply {
            textSize = 18f
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.SLATE_900)
        }
        lblStudentMeta = TextView(this).apply {
            textSize = 13f
            setTextColor(UiKit.SLATE_700)
            setPadding(0, dp(3), 0, 0)
        }
        lblMessage = TextView(this).apply {
            textSize = 12.5f
            setTextColor(UiKit.SLATE_500)
            setPadding(0, dp(4), 0, 0)
        }
        overlayBody.addView(lblStudentName)
        overlayBody.addView(lblStudentMeta)
        overlayBody.addView(lblMessage)
        overlayCard.addView(overlayBody)
        bottomDock.addView(overlayCard)

        // One-Handed Bottom Control Bar (48dp tall buttons in thumb zone)
        val controlBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#CC0F172A"))
            setPadding(dp(14), dp(10), dp(14), dp(12))
        }
        btnFlash = Button(this).apply {
            text = "Bật đèn"
            isAllCaps = false
            stateListAnimator = null
            textSize = 13.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg(Color.parseColor("#1E3A5F"), Color.parseColor("#38BDF8"), 12, 1)
            minHeight = dp(48)
            minimumHeight = dp(48)
            visibility = View.GONE
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = dp(10)
            }
            setOnClickListener {
                val cam = cameraControlRef
                if (cam == null || !cam.cameraInfo.hasFlashUnit()) {
                    UiKit.toast(this@QrScannerActivity, "Thiết bị không có đèn flash")
                    return@setOnClickListener
                }
                cam.cameraControl.enableTorch(!torchOn)
            }
        }
        val btnClose = Button(this).apply {
            text = "Đóng camera"
            isAllCaps = false
            stateListAnimator = null
            textSize = 13.5f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
            background = roundedBg(Color.parseColor("#B91C1C"), Color.parseColor("#B91C1C"), 12, 0)
            minHeight = dp(48)
            minimumHeight = dp(48)
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
            setOnClickListener { finishWithCount() }
        }
        controlBar.addView(btnFlash)
        controlBar.addView(btnClose)
        bottomDock.addView(controlBar)
        root.addView(bottomDock)

        val baseX = dp(14)
        val baseY = dp(12)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            topBar.setPadding(baseX + bars.left, baseY + bars.top, baseX + bars.right, baseY)
            controlBar.setPadding(baseX + bars.left, dp(10), baseX + bars.right, dp(12) + bars.bottom)
            insets
        }

        return root
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            if (isClosing.get() || isFinishing || isDestroyed) return@addListener
            try {
                val provider = future.get()
                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val options = BarcodeScannerOptions.Builder()
                    .setBarcodeFormats(
                        Barcode.FORMAT_QR_CODE,
                        Barcode.FORMAT_CODE_128,
                        Barcode.FORMAT_CODE_39
                    )
                    .build()
                val scanner = BarcodeScanning.getClient(options)
                barcodeScanner?.close()
                barcodeScanner = scanner
                @Suppress("DEPRECATION")
                val analysis = ImageAnalysis.Builder()
                    .setTargetResolution(Size(1280, 720))
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()
                analysis.setAnalyzer(cameraExecutor) { imageProxy ->
                    processFrame(imageProxy, scanner)
                }
                imageAnalysisRef = analysis
                provider.unbindAll()
                cameraProviderRef = provider
                val cam = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                cameraControlRef = cam
                if (cam.cameraInfo.hasFlashUnit()) {
                    btnFlash.visibility = View.VISIBLE
                    cam.cameraInfo.torchState.observe(this) { state ->
                        torchOn = (state == TorchState.ON)
                        btnFlash.text = if (torchOn) "Tắt đèn" else "Bật đèn"
                    }
                } else {
                    btnFlash.visibility = View.GONE
                }
            } catch (_: Exception) {
                if (!isClosing.get() && !isFinishing && !isDestroyed) {
                    lblHint.text = "Không thể khởi động Camera. Vui lòng thử lại."
                }
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @OptIn(ExperimentalGetImage::class)
    private fun processFrame(imageProxy: ImageProxy, scanner: BarcodeScanner) {
        if (isClosing.get() || isProcessing.get()) {
            try {
                imageProxy.close()
            } catch (_: Exception) {
            }
            return
        }
        var handedToMlKit = false
        try {
            val mediaImage = imageProxy.image ?: return
            val image = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
            scanner.process(image)
                .addOnSuccessListener { barcodes ->
                    if (isClosing.get() || isFinishing || isDestroyed) return@addOnSuccessListener
                    val b = barcodes
                        .sortedByDescending { it.format == Barcode.FORMAT_QR_CODE }
                        .firstOrNull()
                    val raw = (b?.rawValue ?: b?.displayValue ?: b?.rawBytes?.let { String(it, Charsets.UTF_8) })?.trim()
                    if (!raw.isNullOrEmpty()) {
                        val now = SystemClock.elapsedRealtime()
                        if ((raw != lastQr || now - lastQrTime > 3500L) && isProcessing.compareAndSet(false, true)) {
                            lastQr = raw
                            lastQrTime = now
                            uiHandler.post {
                                if (!isClosing.get() && !isFinishing && !isDestroyed) {
                                    lblHint.text = "⏳ Đang tra cứu mã QR..."
                                    lblHint.visibility = View.VISIBLE
                                }
                            }
                            sendQrToServer(raw)
                        }
                    }
                }
                .addOnFailureListener {
                    // Keep scanning on transient frame decode error
                }
                .addOnCompleteListener {
                    try {
                        imageProxy.close()
                    } catch (_: Exception) {
                    }
                }
            handedToMlKit = true
        } catch (_: Exception) {
            // Guaranteed cleanup in finally
        } finally {
            if (!handedToMlKit) {
                try {
                    imageProxy.close()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun sendQrToServer(qrValue: String) {
        api.runScanAsync {
            try {
                if (isClosing.get() || isFinishing || isDestroyed) return@runScanAsync
                if (conferenceId.isNotBlank()) {
                    val payload = JSONObject().apply {
                        put("input", qrValue)
                        put("platform", "ANDROID")
                        put("requestId", UUID.randomUUID().toString())
                    }
                    val res = api.post("/conferences/${android.net.Uri.encode(conferenceId)}/scan/auto", payload)
                    if (isClosing.get() || isFinishing || isDestroyed) return@runScanAsync
                    if (res.code == 401) {
                        isClosing.set(true)
                        uiHandler.post {
                            if (!isFinishing && !isDestroyed) {
                                UiKit.toast(this, "Phiên đăng nhập đã hết hạn")
                                finishWithCount()
                            }
                        }
                        return@runScanAsync
                    }
                    if (res.code == 0) {
                        lastQr = ""
                        lastQrTime = 0L
                        feedback(false)
                        showStudentOverlayFor3s("NETWORK_ERROR", "Mất kết nối mạng", "", "", res.message)
                        return@runScanAsync
                    }
                    lastQrTime = SystemClock.elapsedRealtime()
                    val body = res.json
                    val p = body.optJSONObject("participant")
                    val pType = p?.optStr("personType").orEmpty().ifBlank { body.optStr("personType") }.uppercase(Locale.ROOT)
                    val isStaff = pType == "CAN_BO" || pType == "GIANG_VIEN_CBNV"
                    val rawName = p?.optStr("fullName").orEmpty()
                    val fullName = if (rawName.isNotBlank() && isStaff) "$rawName [Cán bộ]" else rawName
                    val code = p?.optStr("personCode").orEmpty()
                    val dept = p?.optStr("department").orEmpty()
                    val seat = p?.optStr("seatCode").orEmpty()
                    val seatPart = if (seat.isNotBlank()) "GHẾ: $seat" else ""
                    val meta = listOf(seatPart, code, dept).filter { it.isNotBlank() }.joinToString(" • ")
                    val topUpper = body.optStr("status").uppercase(Locale.ROOT)
                    val accepted = res.ok && topUpper == "RECORDED"
                    val effStatus = when {
                        accepted -> "SUCCESS"
                        topUpper == "DUPLICATE" -> "DUPLICATE"
                        topUpper == "PERSON_NOT_REGISTERED_FOR_CONFERENCE" -> "NOT_REGISTERED"
                        topUpper == "CONFERENCE_CLOSED" -> "SESSION_CLOSED"
                        topUpper == "CONFERENCE_NOT_FOUND" -> "SESSION_NOT_FOUND"
                        topUpper == "NOT_FOUND" || topUpper == "PERSON_NOT_IN_DB" -> "NOT_FOUND"
                        else -> "SERVER_ERROR"
                    }
                    val msg = body.optStr("message").ifBlank { res.message }
                    if (accepted) {
                        val nextCount = scannedCount.incrementAndGet()
                        uiHandler.post { if (!isFinishing && !isDestroyed) publishResultCount(nextCount) }
                        feedback(true)
                    } else {
                        feedback(false)
                    }
                    showStudentOverlayFor3s(effStatus, fullName, meta, "", msg)
                    return@runScanAsync
                }
                val payload = JSONObject().apply {
                    put("qr", qrValue)
                    put("sessionId", sessionId)
                    if (!roundId.isNullOrBlank()) put("roundId", roundId)
                    put("platform", "ANDROID")
                    put("requestId", UUID.randomUUID().toString())
                }
                val res = api.post("/scan/qr", payload)
                if (isClosing.get() || isFinishing || isDestroyed) return@runScanAsync

                if (res.code == 401) {
                    isClosing.set(true)
                    uiHandler.post {
                        if (!isFinishing && !isDestroyed) {
                            UiKit.toast(this, "Phiên đăng nhập đã hết hạn")
                            finishWithCount()
                        }
                    }
                    return@runScanAsync
                }

                if (res.code == 0) {
                    lastQr = ""
                    lastQrTime = 0L
                    feedback(false)
                    showStudentOverlayFor3s(
                        status = "NETWORK_ERROR",
                        fullName = "Mất kết nối mạng",
                        studentNo = "",
                        dept = "",
                        message = res.message
                    )
                    return@runScanAsync
                }

                lastQrTime = SystemClock.elapsedRealtime()
                val body = res.json
                val student = body.optJSONObject("student")
                val att = body.optJSONObject("attendance")
                val rawFullName = student?.optStr("fullName") ?: ""
                val pType = student?.optStr("personType").orEmpty().uppercase(Locale.ROOT)
                val fullName = if (rawFullName.isNotBlank() && (pType == "CAN_BO" || pType == "GIANG_VIEN_CBNV")) "$rawFullName [Cán bộ]" else rawFullName
                val studentNo = student?.optStr("studentNo") ?: ""
                val dept = student?.optStr("department") ?: ""
                val attUpper = att?.optStr("status").orEmpty().uppercase(Locale.ROOT)
                val topUpper = body.optStr("status").uppercase(Locale.ROOT)
                val rfidUpdated = body.optBoolean("rfidUpdated", false)

                val accepted = res.ok &&
                    (attUpper == "RECORDED" || attUpper == "MANUAL") &&
                    topUpper in setOf("SUCCESS", "RFID_REGISTERED", "RFID_REPLACED")

                val effectiveStatus = when {
                    accepted && topUpper == "RFID_REGISTERED" -> "RFID_REGISTERED"
                    accepted && topUpper == "RFID_REPLACED" -> "RFID_REPLACED"
                    accepted -> "SUCCESS"
                    attUpper in setOf(
                        "DUPLICATE", "MISSING_CHECK_IN", "ROUND_CLOSED", "ROUND_NOT_FOUND",
                        "SESSION_CLOSED", "SESSION_NOT_FOUND", "NOT_REGISTERED", "NOT_FOUND"
                    ) -> attUpper
                    topUpper in setOf(
                        "DUPLICATE", "MISSING_CHECK_IN", "ROUND_CLOSED", "ROUND_NOT_FOUND",
                        "SESSION_CLOSED", "SESSION_NOT_FOUND", "NOT_REGISTERED",
                        "NOT_FOUND", "STUDENT_NOT_IN_DB", "RFID_CONFLICT", "INVALID_UID"
                    ) -> topUpper
                    else -> "SERVER_ERROR"
                }

                val msg = if (rfidUpdated && body.optStr("message").isNotBlank()) {
                    body.optStr("message")
                } else {
                    att?.optStr("message")?.ifBlank { null }
                        ?: body.optStr("message").ifBlank { res.message }
                }

                if (accepted) {
                    val nextCount = scannedCount.incrementAndGet()
                    uiHandler.post {
                        if (!isFinishing && !isDestroyed) publishResultCount(nextCount)
                    }
                    feedback(true)
                } else {
                    feedback(false)
                }

                showStudentOverlayFor3s(effectiveStatus, fullName, studentNo, dept, msg)
            } catch (_: Exception) {
                if (!isClosing.get() && !isFinishing && !isDestroyed) {
                    lastQr = ""
                    lastQrTime = 0L
                    feedback(false)
                    showStudentOverlayFor3s(
                        status = "NETWORK_ERROR",
                        fullName = "Mất kết nối mạng",
                        studentNo = "",
                        dept = "",
                        message = "Vui lòng kiểm tra Wi-Fi / 4G và thử lại."
                    )
                }
            } finally {
                if (!isClosing.get() && !isFinishing && !isDestroyed) {
                    uiHandler.postDelayed({ isProcessing.set(false) }, 300L)
                } else {
                    isProcessing.set(false)
                }
            }
        }
    }

    private fun showStudentOverlayFor3s(
        status: String,
        fullName: String,
        studentNo: String,
        dept: String,
        message: String
    ) {
        uiHandler.post {
            if (isClosing.get() || isFinishing || isDestroyed) return@post
            lblCounter.text = "Đã quét: ${scannedCount.get()}"
            val (accentHex, badgeText, defaultTitle) = when (status) {
                "SUCCESS" -> Triple("#047857", "✓ ĐIỂM DANH THÀNH CÔNG", "Đã ghi nhận")
                "RFID_REGISTERED" -> Triple("#047857", "✓ THÀNH CÔNG • ĐÃ BỔ SUNG THẺ NFC", "Đã ghi nhận")
                "RFID_REPLACED" -> Triple("#0369A1", "✓ THÀNH CÔNG • ĐÃ THAY THẾ THẺ NFC", "Đã ghi nhận")
                "DUPLICATE" -> Triple("#B45309", "⚠ ĐÃ ĐIỂM DANH TRƯỚC ĐÓ", "Đã điểm danh")
                "MISSING_CHECK_IN" -> Triple("#B91C1C", "✗ CHƯA ĐIỂM DANH ĐẦU CA", "Thiếu lượt Vào")
                "ROUND_CLOSED" -> Triple("#B91C1C", "✗ LƯỢT ĐIỂM DANH ĐÃ ĐÓNG", "Lượt đã khóa")
                "ROUND_NOT_FOUND" -> Triple("#B91C1C", "✗ KHÔNG TÌM THẤY LƯỢT ĐIỂM DANH", "Lỗi lượt điểm danh")
                "SESSION_CLOSED" -> Triple("#B91C1C", "✗ BUỔI ĐIỂM DANH ĐÃ ĐÓNG", "Buổi đã kết thúc")
                "SESSION_NOT_FOUND" -> Triple("#B91C1C", "✗ KHÔNG TÌM THẤY BUỔI ĐIỂM DANH", "Lỗi buổi điểm danh")
                "NOT_REGISTERED" -> Triple("#B91C1C", "✗ CHƯA ĐĂNG KÝ HOẠT ĐỘNG", "Chưa đăng ký")
                "NOT_FOUND", "STUDENT_NOT_IN_DB" -> Triple("#B91C1C", "✗ KHÔNG TÌM THẤY SINH VIÊN", "Không tìm thấy sinh viên")
                "RFID_CONFLICT" -> Triple("#B91C1C", "✗ THẺ NFC BỊ TRÙNG LẶP", "Xung đột thẻ NFC")
                "INVALID_UID" -> Triple("#B91C1C", "✗ MÃ KHÔNG HỢP LỆ", "Mã không hợp lệ")
                "NETWORK_ERROR" -> Triple("#B91C1C", "✗ LỖI KẾT NỐI MẠNG", "Mất kết nối mạng")
                else -> Triple("#B91C1C", "✗ KHÔNG THỂ ĐIỂM DANH", "Lỗi máy chủ")
            }
            val accentColor = Color.parseColor(accentHex)
            overlayCard.background = roundedBg(UiKit.SURFACE, accentColor, 16, 2)
            overlayHeaderStrip.background = topRoundedBg(accentColor, 14)
            lblBadge.text = badgeText
            lblStudentName.text = fullName.ifBlank { defaultTitle }
            lblStudentMeta.text = listOf(studentNo, dept).filter { it.isNotBlank() }.joinToString(" • ")
            lblStudentMeta.visibility = if (lblStudentMeta.text.isNotBlank()) View.VISIBLE else View.GONE
            lblMessage.text = message
            lblMessage.visibility = if (message.isNotBlank()) View.VISIBLE else View.GONE

            lblHint.visibility = View.GONE
            overlayCard.visibility = View.VISIBLE
            lblHint.text = "Đưa mã QR vào khung • Chạm để lấy nét"

            uiHandler.removeCallbacks(hideOverlayRunnable)
            uiHandler.postDelayed(hideOverlayRunnable, 3000L)
        }
    }

    private fun feedback(success: Boolean) {
        if (isClosing.get() || isFinishing || isDestroyed) return
        try {
            val vibrator: Vibrator? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            if (vibrator != null && vibrator.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if (success) {
                        vibrator.vibrate(VibrationEffect.createOneShot(70L, VibrationEffect.DEFAULT_AMPLITUDE))
                    } else {
                        vibrator.vibrate(VibrationEffect.createWaveform(longArrayOf(0L, 120L, 60L, 120L), -1))
                    }
                } else {
                    @Suppress("DEPRECATION")
                    if (success) vibrator.vibrate(70L) else vibrator.vibrate(longArrayOf(0L, 120L, 60L, 120L), -1)
                }
            }
        } catch (_: Exception) {
        }
        playTone(success)
    }

    private fun playTone(success: Boolean) {
        try {
            if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (am.ringerMode != AudioManager.RINGER_MODE_NORMAL) return
            synchronized(toneLock) {
                if (isClosing.get() || isFinishing || isDestroyed || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
                val tg = toneGenerator ?: ToneGenerator(AudioManager.STREAM_NOTIFICATION, 65).also {
                    toneGenerator = it
                }
                tg.stopTone()
                if (success) {
                    tg.startTone(ToneGenerator.TONE_PROP_BEEP, 90)
                } else {
                    tg.startTone(ToneGenerator.TONE_PROP_NACK, 180)
                }
            }
        } catch (_: Exception) {
        }
    }

    private fun releaseToneGenerator() {
        synchronized(toneLock) {
            try {
                toneGenerator?.release()
            } catch (_: Exception) {
            }
            toneGenerator = null
        }
    }

    override fun onDestroy() {
        isClosing.set(true)
        uiHandler.removeCallbacksAndMessages(null)
        releaseToneGenerator()
        try {
            imageAnalysisRef?.clearAnalyzer()
        } catch (_: Exception) {
        }
        imageAnalysisRef = null
        try {
            cameraProviderRef?.unbindAll()
        } catch (_: Exception) {
        }
        cameraProviderRef = null
        cameraControlRef = null
        val scannerToClose = barcodeScanner
        barcodeScanner = null
        try {
            cameraExecutor.execute {
                try {
                    scannerToClose?.close()
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
            try {
                scannerToClose?.close()
            } catch (_: Exception) {
            }
        }
        cameraExecutor.shutdown()
        super.onDestroy()
    }
}
