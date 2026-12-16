package vn.edu.hcmue.attendance

import android.content.Context
import android.content.Intent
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
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class QrScannerActivity : AppCompatActivity() {

    private lateinit var api: ApiClient
    private val cameraExecutor = Executors.newSingleThreadExecutor()
    private val uiHandler = Handler(Looper.getMainLooper())
    private val isProcessing = AtomicBoolean(false)

    private lateinit var previewView: PreviewView
    private lateinit var lblHint: TextView
    private lateinit var lblCounter: TextView
    private lateinit var btnFlash: Button
    private lateinit var overlayCard: LinearLayout
    private lateinit var lblBadge: TextView
    private lateinit var lblStudentName: TextView
    private lateinit var lblStudentMeta: TextView
    private lateinit var lblMessage: TextView

    private var cameraControlRef: Camera? = null
    private var cameraProviderRef: ProcessCameraProvider? = null
    private var barcodeScanner: BarcodeScanner? = null
    private var torchOn = false

    private var sessionId: String? = null
    private var roundId: String? = null
    private var lastQr = ""
    private var lastQrTime = 0L
    @Volatile
    private var scannedCount = 0

    private val hideOverlayRunnable = Runnable {
        if (!isFinishing && !isDestroyed) {
            overlayCard.visibility = View.GONE
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        api = ApiClient.getInstance(this)

        sessionId = intent.getStringExtra("sessionId")
        roundId = intent.getStringExtra("roundId")
        val sessionName = intent.getStringExtra("sessionName") ?: "Đang quét mã QR"
        val roundName = intent.getStringExtra("roundName") ?: ""

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                finishWithCount()
            }
        })

        setContentView(buildScannerUi(sessionName, roundName))
        startCamera()
    }

    private fun finishWithCount() {
        if (!sessionId.isNullOrBlank()) {
            setResult(RESULT_OK, Intent().putExtra("SCANNED_COUNT", scannedCount))
        }
        finish()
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
        val titleLine = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        titleLine.addView(TextView(this).apply {
            text = "Quét mã QR"
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        lblCounter = TextView(this).apply {
            text = "Đã quét: 0"
            textSize = 11f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#6EE7B7"))
            background = roundedBg("#064E3B", "#10B981", 99, 1)
            setPadding(dp(8), dp(2), dp(8), dp(2))
            visibility = if (!sessionId.isNullOrBlank()) View.VISIBLE else View.GONE
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { marginStart = dp(8) }
        }
        titleLine.addView(lblCounter)
        titleCol.addView(titleLine)
        titleCol.addView(TextView(this).apply {
            text = if (roundName.isNotBlank()) "$sessionName • $roundName" else sessionName
            textSize = 12f
            setTextColor(Color.parseColor("#CBD5E1"))
        })

        btnFlash = Button(this).apply {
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
                val cam = cameraControlRef
                if (cam == null || !cam.cameraInfo.hasFlashUnit()) {
                    UiKit.toast(this@QrScannerActivity, "Thiết bị không có đèn flash")
                    return@setOnClickListener
                }
                torchOn = !torchOn
                cam.cameraControl.enableTorch(torchOn)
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
            setOnClickListener { finishWithCount() }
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

        val basePad = dp(14)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            topBar.setPadding(basePad + bars.left, basePad + bars.top, basePad + bars.right, basePad)
            val lp = overlayCard.layoutParams as FrameLayout.LayoutParams
            lp.bottomMargin = dp(28) + bars.bottom
            overlayCard.layoutParams = lp
            insets
        }

        return root
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            if (isFinishing || isDestroyed) return@addListener
            try {
                val provider = future.get()
                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val options = BarcodeScannerOptions.Builder()
                    .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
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
                provider.unbindAll()
                cameraProviderRef = provider
                val cam = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                cameraControlRef = cam
                btnFlash.visibility = if (cam.cameraInfo.hasFlashUnit()) View.VISIBLE else View.GONE
            } catch (e: Exception) {
                if (!isFinishing && !isDestroyed) {
                    lblHint.text = "Không thể khởi động Camera: ${e.message ?: "Lỗi phần cứng"}"
                }
            }
        }, ContextCompat.getMainExecutor(this))
    }

    @OptIn(ExperimentalGetImage::class)
    private fun processFrame(imageProxy: ImageProxy, scanner: BarcodeScanner) {
        val mediaImage = imageProxy.image
        if (mediaImage == null) {
            imageProxy.close()
            return
        }
        val image = InputImage.fromMediaImage(mediaImage, imageProxy.imageInfo.rotationDegrees)
        try {
            scanner.process(image)
                .addOnSuccessListener { barcodes ->
                    val b = barcodes.firstOrNull()
                    val raw = (b?.rawValue ?: b?.displayValue ?: b?.rawBytes?.let { String(it, Charsets.UTF_8) })?.trim()
                    if (!raw.isNullOrEmpty()) {
                        val now = System.currentTimeMillis()
                        if ((raw != lastQr || now - lastQrTime > 2500L) && isProcessing.compareAndSet(false, true)) {
                            lastQr = raw
                            lastQrTime = now
                            vibrateShort(true)
                            if (sessionId.isNullOrBlank()) {
                                uiHandler.post {
                                    setResult(RESULT_OK, Intent().putExtra("QR_RESULT", raw))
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
        } catch (_: Exception) {
            imageProxy.close()
        }
    }

    private fun sendQrToServer(qrValue: String) {
        api.runAsync {
            try {
                val payload = JSONObject().apply {
                    put("qr", qrValue)
                    if (!sessionId.isNullOrBlank()) put("sessionId", sessionId)
                    if (!roundId.isNullOrBlank()) put("roundId", roundId)
                    put("platform", "ANDROID")
                    put("requestId", UUID.randomUUID().toString())
                }
                // Skip stale device_token when valid session cookies exist
                val headers = if (!api.hasSessionCookies() && !api.deviceToken.isNullOrBlank()) {
                    mapOf("x-device-token" to api.deviceToken!!)
                } else {
                    emptyMap()
                }
                val res = api.post("/scan/qr", payload, headers)
                val body = res.json
                val student = body.optJSONObject("student")
                val att = body.optJSONObject("attendance")
                val fullName = student?.optStr("fullName") ?: ""
                val studentNo = student?.optStr("studentNo") ?: ""
                val dept = student?.optStr("department") ?: ""
                val attStatus = att?.optStr("status")?.ifBlank { null } ?: body.optStr("status")
                val msg = att?.optStr("message")?.ifBlank { null }
                    ?: body.optStr("message").ifBlank {
                        if (res.ok) "Điểm danh thành công" else res.message
                    }
                if (res.ok && attStatus != "DUPLICATE") {
                    scannedCount++
                } else if (!res.ok) {
                    vibrateShort(false)
                }
                showStudentOverlayFor3s(res.ok, attStatus, fullName, studentNo, dept, msg)
            } catch (_: Exception) {
                vibrateShort(false)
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
            lblCounter.text = "Đã quét: $scannedCount"
            val stUpper = status.uppercase()
            val (borderHex, badgeText) = when {
                stUpper == "DUPLICATE" -> "#D97706" to "ĐÃ ĐIỂM DANH TRƯỚC ĐÓ"
                stUpper == "MISSING_CHECK_IN" -> "#DC2626" to "CHƯA ĐIỂM DANH ĐẦU CA"
                stUpper == "ROUND_CLOSED" -> "#DC2626" to "LƯỢT ĐIỂM DANH ĐÃ ĐÓNG"
                stUpper == "SESSION_CLOSED" -> "#DC2626" to "BUỔI ĐIỂM DANH ĐÃ ĐÓNG"
                stUpper == "NOT_REGISTERED" -> "#DC2626" to "CHƯA ĐĂNG KÝ HOẠT ĐỘNG"
                ok -> "#059669" to "ĐIỂM DANH THÀNH CÔNG"
                else -> "#DC2626" to "KHÔNG NHẬN DIỆN ĐƯỢC"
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

    private fun vibrateShort(success: Boolean) {
        try {
            @Suppress("DEPRECATION")
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            val ms = if (success) 60L else 200L
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(ms)
            }
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        uiHandler.removeCallbacksAndMessages(null)
        try {
            cameraProviderRef?.unbindAll()
        } catch (_: Exception) {
        }
        cameraProviderRef = null
        cameraControlRef = null
        cameraExecutor.shutdownNow()
        super.onDestroy()
        try {
            barcodeScanner?.close()
        } catch (_: Exception) {
        }
        barcodeScanner = null
    }
}
