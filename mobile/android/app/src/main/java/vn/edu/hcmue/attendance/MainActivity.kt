package vn.edu.hcmue.attendance

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.media.AudioManager
import android.media.ToneGenerator
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.NfcV
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.TextUtils
import android.text.style.StyleSpan
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.appcompat.widget.PopupMenu
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import java.util.Locale

class MainActivity : AppCompatActivity(), AppHost, NfcAdapter.ReaderCallback {
    companion object {
        private const val KEY_UPDATE_CHECKED = "update_checked"
        private const val KEY_NOTIF_REQUESTED = "notif_requested"
    }

    override val ctx: AppCompatActivity get() = this
    override lateinit var api: ApiClient

    private val nfcLock = Any()
    private val toneLock = Any()
    private var toneGenerator: ToneGenerator? = null
    private var nfcAdapter: NfcAdapter? = null
    private var nfcReceiverRegistered = false

    @Volatile
    private var nfcHandler: ((String) -> Unit)? = null
    private var continuousQrClosedCallback: ((Int) -> Unit)? = null
    private var pendingCameraAction: (() -> Unit)? = null

    private var lastNfcUid = ""
    private var lastNfcTime = 0L
    private var lastBackPressTime = 0L
    private var updateChecked = false
    private var notifRequested = false
    @Volatile
    private var changePasswordDialogShowing = false
    private var qrLaunchInFlight = false
    private var isLoggingOut = false

    private var contentContainer: FrameLayout? = null
    private var currentScreen: FeatureScreen? = null
    private var modeAttBtn: Button? = null
    private var modeConfBtn: Button? = null
    private var currentMode: String = "ATTENDANCE"
    private val activeDialogs = mutableListOf<AlertDialog>()
    private var activePopup: PopupMenu? = null

    private val nfcStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != NfcAdapter.ACTION_ADAPTER_STATE_CHANGED) return
            val state = intent.getIntExtra(NfcAdapter.EXTRA_ADAPTER_STATE, NfcAdapter.STATE_OFF)
            if (state == NfcAdapter.STATE_ON) {
                enableNfcReader()
            }
            runOnUiAlive {
                currentScreen?.onNfcStatusChanged()
            }
        }
    }

    private val continuousQrLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
            qrLaunchInFlight = false
            val count = res.data?.getIntExtra("SCANNED_COUNT", 0) ?: 0
            val cb = continuousQrClosedCallback
            continuousQrClosedCallback = null
            if (cb != null) {
                cb.invoke(count)
            } else {
                currentScreen?.onQrScannerResult(count)
            }
        }

    private val cameraPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val action = pendingCameraAction
            pendingCameraAction = null
            if (granted) {
                action?.invoke()
            } else {
                qrLaunchInFlight = false
                toast("Cần cấp quyền Camera để quét mã QR")
            }
        }

    private val notifPermLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* optional notification permission */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        api = ApiClient.getInstance(this)
        UiKit.darkMode = api.darkMode
        val desiredNightMode =
            if (UiKit.darkMode) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        if (AppCompatDelegate.getDefaultNightMode() != desiredNightMode) {
            AppCompatDelegate.setDefaultNightMode(desiredNightMode)
        }
        super.onCreate(savedInstanceState)

        // Edge-to-edge + display cutout support
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }

        nfcAdapter = try {
            NfcAdapter.getDefaultAdapter(this)
        } catch (_: Exception) {
            null
        }
        updateChecked = savedInstanceState?.getBoolean(KEY_UPDATE_CHECKED, false) ?: false
        notifRequested = savedInstanceState?.getBoolean(KEY_NOTIF_REQUESTED, false) ?: false

        api.onUnauthorized = {
            runOnUiAlive {
                toast("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại")
                handleLoggedOutUi()
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val now = System.currentTimeMillis()
                if (now - lastBackPressTime < 2000L) {
                    finish()
                } else {
                    lastBackPressTime = now
                    toast("Bấm Quay lại lần nữa để thoát")
                }
            }
        })

        // Reuse live in-memory session (e.g. after Light/Dark recreate) without redundant network fetch
        val live = api.session
        if (live != null) {
            if (live.canManageAttendance) {
                buildMainShell()
            } else {
                api.logout()
                toast(ApiClient.NO_ATTENDANCE_PERM_MSG)
                buildLoginScreen(initialError = ApiClient.NO_ATTENDANCE_PERM_MSG)
            }
            return
        }

        // Cold-start fast-path: skip /auth/me probe when no valid hcmue_session cookie exists
        if (!api.hasSessionCookies()) {
            buildLoginScreen()
            return
        }

        showSplashLoading()
        api.runAsync {
            val restored = api.restoreSession()
            if (restored != null && !restored.canManageAttendance) {
                api.logout()
                runOnUiAlive {
                    toast(ApiClient.NO_ATTENDANCE_PERM_MSG)
                    buildLoginScreen(initialError = ApiClient.NO_ATTENDANCE_PERM_MSG)
                }
                return@runAsync
            }
            runOnUiAlive {
                if (restored != null) {
                    buildMainShell()
                } else {
                    buildLoginScreen()
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(KEY_UPDATE_CHECKED, updateChecked)
        outState.putBoolean(KEY_NOTIF_REQUESTED, notifRequested)
    }

    private fun applySystemBars(lightStatusBar: Boolean, lightNavBar: Boolean = !UiKit.darkMode) {
        try {
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = lightStatusBar
            controller.isAppearanceLightNavigationBars = lightNavBar
        } catch (_: Exception) {
        }
    }

    private fun toggleTheme() {
        UiKit.darkMode = !UiKit.darkMode
        api.darkMode = UiKit.darkMode
        val targetMode =
            if (UiKit.darkMode) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        AppCompatDelegate.setDefaultNightMode(targetMode)
    }

    override fun onResume() {
        super.onResume()
        registerNfcReceiver()
        enableNfcReader()
        currentScreen?.onResume()
        currentScreen?.onNfcStatusChanged()
    }

    override fun onPause() {
        super.onPause()
        unregisterNfcReceiver()
        try {
            nfcAdapter?.disableReaderMode(this)
        } catch (_: Exception) {
        }
        releaseToneGenerator()
        currentScreen?.onPause()
    }

    override fun onDestroy() {
        dismissTrackedOverlays()
        releaseToneGenerator()
        currentScreen?.onDestroy()
        currentScreen = null
        nfcHandler = null
        continuousQrClosedCallback = null
        pendingCameraAction = null
        qrLaunchInFlight = false
        if (!isChangingConfigurations) {
            api.onUnauthorized = null
            KeepAliveService.stop(this)
        }
        super.onDestroy()
    }

    private fun registerNfcReceiver() {
        if (nfcReceiverRegistered || nfcAdapter == null) return
        try {
            ContextCompat.registerReceiver(
                this,
                nfcStateReceiver,
                IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED),
                ContextCompat.RECEIVER_EXPORTED
            )
            nfcReceiverRegistered = true
        } catch (_: Exception) {
        }
    }

    private fun unregisterNfcReceiver() {
        if (!nfcReceiverRegistered) return
        try {
            unregisterReceiver(nfcStateReceiver)
        } catch (_: Exception) {
        }
        nfcReceiverRegistered = false
    }

    private fun trackDialog(dlg: AlertDialog) {
        activeDialogs.add(dlg)
        dlg.setOnDismissListener { activeDialogs.remove(dlg) }
    }

    private fun dismissTrackedOverlays() {
        try {
            activePopup?.dismiss()
        } catch (_: Exception) {
        }
        activePopup = null
        val snapshot = activeDialogs.toList()
        activeDialogs.clear()
        for (d in snapshot) {
            try {
                if (d.isShowing) d.dismiss()
            } catch (_: Exception) {
            }
        }
        changePasswordDialogShowing = false
    }

    override fun runOnUiAlive(block: () -> Unit) {
        api.onUi {
            if (!isFinishing && !isDestroyed) {
                block()
            }
        }
    }

    override fun toast(message: String) {
        UiKit.toast(this, message)
    }

    override fun nfcStatus(): NfcStatus {
        val adapter = nfcAdapter ?: return NfcStatus.UNSUPPORTED
        return try {
            if (adapter.isEnabled) NfcStatus.READY else NfcStatus.DISABLED
        } catch (_: Exception) {
            NfcStatus.UNSUPPORTED
        }
    }

    override fun openNfcSettings() {
        try {
            startActivity(Intent(Settings.ACTION_NFC_SETTINGS))
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_SETTINGS))
            } catch (_: Exception) {
                toast("Không thể mở Cài đặt NFC")
            }
        }
    }

    private fun enableNfcReader() {
        try {
            val adapter = nfcAdapter ?: return
            if (!adapter.isEnabled) return
            val flags = NfcAdapter.FLAG_READER_NFC_A or
                NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or
                NfcAdapter.FLAG_READER_NFC_V or
                NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK or
                NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
            val extras = Bundle().apply {
                putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 500)
            }
            adapter.enableReaderMode(this, this, flags, extras)
        } catch (_: Exception) {
        }
    }

    override fun onTagDiscovered(tag: Tag?) {
        if (changePasswordDialogShowing || api.session?.mustChangePassword == true) return
        val handler = nfcHandler ?: return
        val rawId = tag?.id ?: return
        if (rawId.isEmpty()) return

        // NfcV (ISO 15693) returns 8-byte UID in LSB-first order (ending with 0xE0) on Android;
        // reverse strictly for NfcV to MSB-first to match ACR1252U PC/SC output without corrupting NfcF IDm.
        val isNfcV = tag.techList?.any { it == NfcV::class.java.name } == true
        val normalizedBytes = if (isNfcV && rawId.size == 8 && rawId[7] == 0xE0.toByte()) {
            rawId.reversedArray()
        } else {
            rawId
        }
        val uid = normalizedBytes.joinToString("") { "%02X".format(Locale.US, it) }
        val now = SystemClock.elapsedRealtime()
        synchronized(nfcLock) {
            if (uid == lastNfcUid && now - lastNfcTime < 350L) return
            lastNfcUid = uid
            lastNfcTime = now
        }
        runOnUiAlive {
            if (!changePasswordDialogShowing && api.session?.mustChangePassword != true) {
                handler.invoke(uid)
            }
        }
    }

    override fun setNfcHandler(handler: ((String) -> Unit)?) {
        nfcHandler = handler
    }

    private fun ensureCameraAndRun(action: () -> Unit) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            action()
        } else {
            pendingCameraAction = action
            cameraPermLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun launchContinuousQrScanner(
        sessionId: String,
        roundId: String?,
        sessionName: String,
        roundName: String,
        onClosed: (Int) -> Unit
    ) {
        if (qrLaunchInFlight) return
        qrLaunchInFlight = true
        ensureCameraAndRun {
            continuousQrClosedCallback = onClosed
            val intent = Intent(this, QrScannerActivity::class.java).apply {
                putExtra("sessionId", sessionId)
                if (!roundId.isNullOrBlank()) putExtra("roundId", roundId)
                putExtra("sessionName", sessionName)
                putExtra("roundName", roundName)
            }
            try {
                continuousQrLauncher.launch(intent)
            } catch (_: Exception) {
                qrLaunchInFlight = false
                continuousQrClosedCallback = null
                toast("Không thể mở Camera quét mã QR")
            }
        }
    }

    override fun launchConferenceQrScanner(
        conferenceId: String,
        conferenceName: String,
        onClosed: (Int) -> Unit
    ) {
        if (qrLaunchInFlight) return
        qrLaunchInFlight = true
        ensureCameraAndRun {
            continuousQrClosedCallback = onClosed
            val intent = Intent(this, QrScannerActivity::class.java).apply {
                putExtra("conferenceId", conferenceId)
                putExtra("sessionName", conferenceName)
                putExtra("roundName", "Hội nghị (SV & Cán bộ)")
            }
            try {
                continuousQrLauncher.launch(intent)
            } catch (_: Exception) {
                qrLaunchInFlight = false
                continuousQrClosedCallback = null
                toast("Không thể mở Camera quét mã QR")
            }
        }
    }

    override fun vibrate(success: Boolean) {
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
        playFeedbackTone(success)
    }

    private fun playFeedbackTone(success: Boolean) {
        try {
            if (!lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
            val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (am.ringerMode != AudioManager.RINGER_MODE_NORMAL) return
            synchronized(toneLock) {
                if (isFinishing || isDestroyed || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) return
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

    private fun handleLoggedOutUi(initialError: String? = null) {
        dismissTrackedOverlays()
        KeepAliveService.stop(this)
        currentScreen?.onDestroy()
        currentScreen = null
        nfcHandler = null
        continuousQrClosedCallback = null
        pendingCameraAction = null
        qrLaunchInFlight = false
        contentContainer = null
        buildLoginScreen(initialError = initialError)
    }

    private fun performLogout() {
        if (isLoggingOut) return
        isLoggingOut = true
        api.logout()
        handleLoggedOutUi()
        isLoggingOut = false
    }

    private fun showSplashLoading() {
        applySystemBars(lightStatusBar = false, lightNavBar = false)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(UiKit.NAVY)
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                layoutParams = LinearLayout.LayoutParams(
                    UiKit.dp(this@MainActivity, 64),
                    UiKit.dp(this@MainActivity, 64)
                ).apply { bottomMargin = UiKit.dp(this@MainActivity, 12) }
            })
            addView(UiKit.titleText(this@MainActivity, "Điểm danh HCMUE", 22f, UiKit.WHITE))
            addView(UiKit.spacer(this@MainActivity, 4))
            addView(UiKit.bodyText(this@MainActivity, "Trường Đại học Sư phạm TP.HCM", 13.5f, UiKit.ON_NAVY_SUBTEXT))
            addView(UiKit.spacer(this@MainActivity, 14))
            addView(UiKit.mutedText(this@MainActivity, "Đang kiểm tra phiên đăng nhập...", 12.5f).apply {
                setTextColor(Color.parseColor("#CBD5E1"))
            })
        }
        setContentView(root)
    }

    private fun boldLabelLine(label: String, value: String): TextView {
        val sb = SpannableStringBuilder().apply {
            append(label)
            setSpan(StyleSpan(Typeface.BOLD), 0, label.length, Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
            append(" ")
            append(value)
        }
        return TextView(this).apply {
            text = sb
            textSize = 12.5f
            setTextColor(UiKit.SLATE_900)
            setPadding(0, UiKit.dp(this@MainActivity, 2), 0, 0)
        }
    }

    private fun buildLoginScreen(initialError: String? = null) {
        applySystemBars(lightStatusBar = !UiKit.darkMode)
        val scroll = ScrollView(this).apply {
            setBackgroundColor(UiKit.BG)
            isFillViewport = true
            clipToPadding = false
        }
        val outer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val px = UiKit.dp(this@MainActivity, 20)
            val py = UiKit.dp(this@MainActivity, 14)
            setPadding(px, py, px, py)
        }
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { v, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        // Top right theme toggle button
        val topActionRow = UiKit.hRow(this, Gravity.END).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(this@MainActivity, 10) }
        }
        topActionRow.addView(
            UiKit.outlineBtn(
                this,
                if (UiKit.darkMode) "☀ Sáng" else "☾ Tối",
                UiKit.ACCENT_TEXT,
                UiKit.SLATE_200
            ) { toggleTheme() }
        )
        outer.addView(topActionRow)

        val centerBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        val card = UiKit.card(this, 20)
        val headerBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(this@MainActivity, 14) }
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                layoutParams = LinearLayout.LayoutParams(
                    UiKit.dp(this@MainActivity, 64),
                    UiKit.dp(this@MainActivity, 64)
                ).apply { bottomMargin = UiKit.dp(this@MainActivity, 10) }
            })
            addView(UiKit.titleText(this@MainActivity, "Điểm danh HCMUE", 20f, UiKit.ACCENT_TEXT))
            addView(UiKit.spacer(this@MainActivity, 2))
            addView(UiKit.mutedText(this@MainActivity, "Trường Đại học Sư phạm TP.HCM", 13f))
        }
        card.addView(headerBox)
        card.addView(UiKit.divider(this))
        card.addView(UiKit.spacer(this, 6))

        val userIn = UiKit.input(this, "Tên đăng nhập / MSSV", api.savedUsername).apply {
            imeOptions = EditorInfo.IME_ACTION_NEXT
            setSingleLine(true)
        }
        val (passWrap, passIn) = UiKit.passwordInput(this, "Mật khẩu")
        passIn.imeOptions = EditorInfo.IME_ACTION_DONE

        val errorBanner = TextView(this).apply {
            textSize = 12.5f
            setTextColor(UiKit.ROSE)
            background = UiKit.roundedBg(UiKit.ROSE_BG, 10, this@MainActivity, UiKit.ROSE, 1)
            setPadding(
                UiKit.dp(this@MainActivity, 12),
                UiKit.dp(this@MainActivity, 9),
                UiKit.dp(this@MainActivity, 12),
                UiKit.dp(this@MainActivity, 9)
            )
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = UiKit.dp(this@MainActivity, 2)
                bottomMargin = UiKit.dp(this@MainActivity, 10)
            }
            if (!initialError.isNullOrBlank()) {
                text = initialError
                visibility = View.VISIBLE
            } else {
                visibility = View.GONE
            }
        }

        fun showError(msg: String?) {
            if (msg.isNullOrBlank()) {
                errorBanner.text = ""
                errorBanner.visibility = View.GONE
            } else {
                errorBanner.text = msg
                errorBanner.visibility = View.VISIBLE
            }
        }

        card.addView(userIn)
        card.addView(passWrap)
        card.addView(errorBanner)

        lateinit var loginBtn: Button
        fun performLogin() {
            if (!loginBtn.isEnabled) return
            val u = userIn.text.toString().trim()
            val p = passIn.text.toString()
            if (u.isEmpty() || p.isEmpty()) {
                showError("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu")
                return
            }
            showError(null)
            loginBtn.isEnabled = false
            loginBtn.alpha = 0.6f
            loginBtn.text = "Đang đăng nhập..."

            api.runAsync {
                val (sess, msg) = api.loginUnified(u, p)
                runOnUiAlive {
                    if (sess != null) {
                        toast("Xin chào ${sess.fullName}")
                        buildMainShell()
                    } else {
                        loginBtn.isEnabled = true
                        loginBtn.alpha = 1.0f
                        loginBtn.text = "Đăng nhập"
                        showError(msg)
                        if (msg == ApiClient.NO_ATTENDANCE_PERM_MSG) {
                            toast(msg)
                        }
                    }
                }
            }
        }

        loginBtn = UiKit.primaryBtn(this, "Đăng nhập") { performLogin() }.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = UiKit.dp(this@MainActivity, 2) }
        }
        passIn.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                performLogin()
                true
            } else {
                false
            }
        }
        card.addView(loginBtn)

        // Compact student first-login info card directly below Login button (verbatim copy)
        val guideCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = UiKit.roundedBg(UiKit.SKY_BG, 12, this@MainActivity, UiKit.SKY_BORDER, 1)
            setPadding(
                UiKit.dp(this@MainActivity, 13),
                UiKit.dp(this@MainActivity, 11),
                UiKit.dp(this@MainActivity, 13),
                UiKit.dp(this@MainActivity, 11)
            )
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = UiKit.dp(this@MainActivity, 12) }
            addView(UiKit.titleText(this@MainActivity, "Đối với sinh viên đăng nhập lần đầu", 12.5f, UiKit.ACCENT_TEXT))
            addView(UiKit.spacer(this@MainActivity, 4))
            addView(boldLabelLine("Tên đăng nhập:", "Mã số sinh viên"))
            addView(boldLabelLine("Mật khẩu:", "Mã số sinh viên"))
        }
        card.addView(guideCard)

        centerBox.addView(card)
        centerBox.addView(
            UiKit.mutedText(this, "Phiên bản v${api.appVersion}", 11.5f).apply {
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = UiKit.dp(this@MainActivity, 4) }
            }
        )
        outer.addView(centerBox)
        scroll.addView(outer)
        setContentView(scroll)
        ViewCompat.requestApplyInsets(scroll)
    }

    private fun updateModeTabsUi() {
        val isAtt = currentMode == "ATTENDANCE"
        modeAttBtn?.let {
            it.background = UiKit.roundedBg(if (isAtt) UiKit.PRIMARY_FILL else UiKit.SURFACE, 10, this, if (isAtt) UiKit.PRIMARY_FILL else UiKit.SLATE_200, 1)
            it.setTextColor(if (isAtt) UiKit.WHITE else UiKit.SLATE_700)
        }
        modeConfBtn?.let {
            it.background = UiKit.roundedBg(if (!isAtt) UiKit.PRIMARY_FILL else UiKit.SURFACE, 10, this, if (!isAtt) UiKit.PRIMARY_FILL else UiKit.SLATE_200, 1)
            it.setTextColor(if (!isAtt) UiKit.WHITE else UiKit.SLATE_700)
        }
    }

    private fun mountActiveMode(mode: String = api.lastAppMode) {
        val container = contentContainer ?: return
        currentMode = if (mode == "CONFERENCE") "CONFERENCE" else "ATTENDANCE"
        api.lastAppMode = currentMode
        updateModeTabsUi()
        currentScreen?.onDestroy()
        currentScreen = null
        setNfcHandler(null)
        container.removeAllViews()
        val screen: FeatureScreen = if (currentMode == "CONFERENCE") ConferenceScreen(this) else AttendanceScreen(this)
        currentScreen = screen
        container.addView(screen.buildView())
    }

    private fun mountAttendanceScreen() {
        mountActiveMode(api.lastAppMode)
    }

    private fun buildMainShell() {
        applySystemBars(lightStatusBar = false)
        dismissTrackedOverlays()
        currentScreen?.onDestroy()
        currentScreen = null
        setNfcHandler(null)

        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !notifRequested &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifRequested = true
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(UiKit.BG)
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        // Sleek Attendance Top App Bar (zero navigation drawer, zero hamburger icon)
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(UiKit.NAVY)
            val px = UiKit.dp(this@MainActivity, 14)
            val py = UiKit.dp(this@MainActivity, 8)
            setPadding(px, py, px, py)
        }

        topBar.addView(ImageView(this).apply {
            setImageResource(R.mipmap.ic_launcher)
            layoutParams = LinearLayout.LayoutParams(
                UiKit.dp(this@MainActivity, 34),
                UiKit.dp(this@MainActivity, 34)
            ).apply { marginEnd = UiKit.dp(this@MainActivity, 10) }
        })

        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(UiKit.titleText(this, "Điểm danh", 16.5f, UiKit.WHITE).apply {
            setSingleLine(true)
        })
        titleCol.addView(TextView(this).apply {
            text = api.session?.fullName ?: ""
            textSize = 12f
            setTextColor(UiKit.ON_NAVY_SUBTEXT)
            setSingleLine(true)
            ellipsize = TextUtils.TruncateAt.END
        })
        topBar.addView(titleCol)

        val rippleRes = UiKit.rippleBorderlessRes(this)
        val iconSize = UiKit.dp(this, 48)

        val themeBtn = TextView(this).apply {
            text = if (UiKit.darkMode) "☀" else "☾"
            textSize = 19f
            gravity = Gravity.CENTER
            contentDescription = "Chuyển giao diện Sáng / Tối"
            setTextColor(UiKit.WHITE)
            if (rippleRes != 0) setBackgroundResource(rippleRes)
            layoutParams = LinearLayout.LayoutParams(iconSize, iconSize).apply {
                marginEnd = UiKit.dp(this@MainActivity, 4)
            }
            setOnClickListener { toggleTheme() }
        }
        topBar.addView(themeBtn)

        val overflowBtn = TextView(this).apply {
            text = "⋮"
            textSize = 22f
            gravity = Gravity.CENTER
            contentDescription = "Tùy chọn tài khoản"
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.WHITE)
            if (rippleRes != 0) setBackgroundResource(rippleRes)
            layoutParams = LinearLayout.LayoutParams(iconSize, iconSize)
            setOnClickListener { anchor -> showOverflowMenu(anchor) }
        }
        topBar.addView(overflowBtn)
        root.addView(topBar)

        // Compact Mode Bar: Buổi điểm danh | Hội nghị
        val modeBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(UiKit.SURFACE)
            val px = UiKit.dp(this@MainActivity, 14)
            val py = UiKit.dp(this@MainActivity, 8)
            setPadding(px, py, px, py)
        }
        val btnAtt = UiKit.outlineBtn(this, "Buổi điểm danh") {
            if (currentMode != "ATTENDANCE" && api.session?.mustChangePassword != true) {
                mountActiveMode("ATTENDANCE")
            }
        }.apply {
            minHeight = UiKit.dp(this@MainActivity, 40)
            minimumHeight = UiKit.dp(this@MainActivity, 40)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(this@MainActivity, 8)
            }
        }
        val btnConf = UiKit.outlineBtn(this, "Hội nghị") {
            if (currentMode != "CONFERENCE" && api.session?.mustChangePassword != true) {
                mountActiveMode("CONFERENCE")
            }
        }.apply {
            minHeight = UiKit.dp(this@MainActivity, 40)
            minimumHeight = UiKit.dp(this@MainActivity, 40)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        modeAttBtn = btnAtt
        modeConfBtn = btnConf
        modeBar.addView(btnAtt)
        modeBar.addView(btnConf)
        currentMode = api.lastAppMode
        updateModeTabsUi()
        root.addView(modeBar)

        val container = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        contentContainer = container
        root.addView(container)

        val baseTopX = UiKit.dp(this, 14)
        val baseTopY = UiKit.dp(this, 8)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val bottomPad = maxOf(sysBars.bottom, ime.bottom)
            topBar.setPadding(baseTopX + sysBars.left, baseTopY + sysBars.top, baseTopX + sysBars.right, baseTopY)
            container.setPadding(sysBars.left, 0, sysBars.right, bottomPad)
            insets
        }

        setContentView(root)
        ViewCompat.requestApplyInsets(root)

        if (api.session?.mustChangePassword == true) {
            // Defer mounting AttendanceScreen until mandatory first-login password change completes
            val lockBox = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                val p = UiKit.dp(this@MainActivity, 24)
                setPadding(p, p, p, p)
                addView(UiKit.titleText(this@MainActivity, "Yêu cầu đổi mật khẩu lần đầu", 16f))
                addView(UiKit.spacer(this@MainActivity, 6))
                addView(UiKit.mutedText(this@MainActivity, "Vui lòng đổi mật khẩu mặc định trước khi bắt đầu điểm danh.", 13f).apply {
                    gravity = Gravity.CENTER
                })
                addView(UiKit.spacer(this@MainActivity, 14))
                addView(UiKit.primaryBtn(this@MainActivity, "Đổi mật khẩu ngay") {
                    showChangePasswordDialog(forced = true)
                })
            }
            container.addView(lockBox)
            showChangePasswordDialog(forced = true)
        } else {
            mountAttendanceScreen()
        }

        if (!updateChecked) {
            updateChecked = true
            AppUpdater.checkForUpdates(this, api, silent = true)
        }
    }

    private fun showOverflowMenu(anchor: View) {
        try {
            activePopup?.dismiss()
        } catch (_: Exception) {
        }
        val popup = PopupMenu(this, anchor)
        activePopup = popup
        popup.menu.add(0, 1, 0, "Đổi mật khẩu")
        popup.menu.add(0, 2, 1, "Kiểm tra cập nhật (v${api.appVersion})")
        popup.menu.add(0, 3, 2, "Đăng xuất")
        popup.setOnDismissListener {
            if (activePopup === popup) activePopup = null
        }
        popup.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                1 -> {
                    showChangePasswordDialog(forced = false)
                    true
                }
                2 -> {
                    AppUpdater.checkForUpdates(this, api, silent = false)
                    true
                }
                3 -> {
                    performLogout()
                    true
                }
                else -> false
            }
        }
        popup.show()
    }

    private fun showChangePasswordDialog(forced: Boolean) {
        if (changePasswordDialogShowing) return
        val sess = api.session ?: return
        changePasswordDialogShowing = true

        val (curWrap, curIn) = UiKit.passwordInput(this, "Mật khẩu hiện tại")
        val (newWrap, newIn) = UiKit.passwordInput(this, "Mật khẩu mới (tối thiểu 8 ký tự)")
        val (confWrap, confIn) = UiKit.passwordInput(this, "Xác nhận mật khẩu mới")
        val errTv = UiKit.mutedText(this, "", 12.5f).apply {
            setTextColor(UiKit.ROSE)
            visibility = View.GONE
        }

        val inner = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 20), UiKit.dp(this@MainActivity, 10), UiKit.dp(this@MainActivity, 20), 0)
            if (forced) {
                addView(
                    UiKit.bodyText(
                        this@MainActivity,
                        "Tài khoản ${sess.fullName} (${sess.username}) đang sử dụng mật khẩu mặc định. Vui lòng đổi mật khẩu mới để tiếp tục sử dụng.",
                        12.5f
                    )
                )
                addView(UiKit.spacer(this@MainActivity, 10))
            }
            addView(curWrap)
            addView(newWrap)
            addView(confWrap)
            addView(errTv)
        }
        val scrollBox = ScrollView(this).apply { addView(inner) }

        val builder = UiKit.dialogBuilder(this)
            .setTitle(if (forced) "Yêu cầu đổi mật khẩu lần đầu" else "Đổi mật khẩu")
            .setView(scrollBox)
            .setCancelable(!forced)
            .setPositiveButton("Đổi mật khẩu", null)

        if (forced) {
            builder.setNegativeButton("Đăng xuất") { _, _ ->
                changePasswordDialogShowing = false
                performLogout()
            }
        } else {
            builder.setNegativeButton("Hủy", null)
        }

        val dlg = builder.create()
        trackDialog(dlg)
        dlg.setOnDismissListener {
            activeDialogs.remove(dlg)
            changePasswordDialogShowing = false
        }
        dlg.show()

        val posBtn = dlg.getButton(AlertDialog.BUTTON_POSITIVE)
        posBtn.setOnClickListener {
            val cur = curIn.text.toString()
            val nw = newIn.text.toString()
            val cf = confIn.text.toString()
            if (cur.isBlank()) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Vui lòng nhập mật khẩu hiện tại"
                errTv.visibility = View.VISIBLE
                return@setOnClickListener
            }
            if (nw.trim().length < 8) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Mật khẩu mới phải có ít nhất 8 ký tự (không tính khoảng trắng thừa)"
                errTv.visibility = View.VISIBLE
                return@setOnClickListener
            }
            if (nw != cf) {
                errTv.setTextColor(UiKit.ROSE)
                errTv.text = "Xác nhận mật khẩu không khớp"
                errTv.visibility = View.VISIBLE
                return@setOnClickListener
            }
            posBtn.isEnabled = false
            errTv.setTextColor(UiKit.SLATE_500)
            errTv.text = "Đang cập nhật..."
            errTv.visibility = View.VISIBLE
            api.runAsync {
                val r = api.changePassword(cur, nw.trim())
                runOnUiAlive {
                    if (r.ok) {
                        changePasswordDialogShowing = false
                        try {
                            if (dlg.isShowing) dlg.dismiss()
                        } catch (_: Exception) {
                        }
                        toast(r.message)
                        if (forced && currentScreen == null) {
                            mountAttendanceScreen()
                        }
                    } else {
                        posBtn.isEnabled = true
                        errTv.setTextColor(UiKit.ROSE)
                        errTv.text = r.message
                        errTv.visibility = View.VISIBLE
                    }
                }
            }
        }
    }
}
