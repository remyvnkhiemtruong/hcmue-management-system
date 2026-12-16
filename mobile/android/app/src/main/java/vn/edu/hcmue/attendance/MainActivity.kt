package vn.edu.hcmue.attendance

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.content.ContextCompat
import androidx.core.view.GravityCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.drawerlayout.widget.DrawerLayout
import org.json.JSONObject

class MainActivity : AppCompatActivity(), AppHost, NfcAdapter.ReaderCallback {
    companion object {
        private const val KEY_ROUTE = "current_route"
        private const val KEY_UPDATE_CHECKED = "update_checked"
    }

    override val activity: AppCompatActivity get() = this
    override lateinit var api: ApiClient

    private var nfcAdapter: NfcAdapter? = null
    private var nfcHandler: ((String) -> Unit)? = null
    private var qrCallback: ((String) -> Unit)? = null
    private var continuousQrClosedCallback: ((Int) -> Unit)? = null
    private var pendingCameraAction: (() -> Unit)? = null

    private var lastNfcUid = ""
    private var lastNfcTime = 0L
    private var lastBackPressTime = 0L
    private var updateChecked = false
    private var mustChangeDialogShowing = false

    private var drawerLayout: DrawerLayout? = null
    private var contentContainer: FrameLayout? = null
    private var toolbarTitle: TextView? = null
    private var drawerMenuBox: LinearLayout? = null
    private var drawerNameTv: TextView? = null
    private var drawerUserTv: TextView? = null
    private var currentScreen: FeatureScreen? = null
    private var currentRoute: NavRoute? = null

    private val qrLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == RESULT_OK) {
            val code = res.data?.getStringExtra("QR_RESULT")?.trim()
            if (!code.isNullOrEmpty()) {
                qrCallback?.invoke(code)
            }
        }
        qrCallback = null
    }

    private val continuousQrLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val count = res.data?.getIntExtra("SCANNED_COUNT", 0) ?: 0
        continuousQrClosedCallback?.invoke(count)
        continuousQrClosedCallback = null
    }

    private val cameraPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val action = pendingCameraAction
        pendingCameraAction = null
        if (granted) {
            action?.invoke()
        } else {
            UiKit.toast(this, "Cần cấp quyền Camera để quét mã QR")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        api = ApiClient.getInstance(this)
        UiKit.darkMode = api.darkMode
        val desiredNightMode = if (UiKit.darkMode) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        if (AppCompatDelegate.getDefaultNightMode() != desiredNightMode) {
            AppCompatDelegate.setDefaultNightMode(desiredNightMode)
        }
        super.onCreate(savedInstanceState)
        applySystemBars()

        nfcAdapter = NfcAdapter.getDefaultAdapter(this)
        updateChecked = savedInstanceState?.getBoolean(KEY_UPDATE_CHECKED, false) ?: false
        val savedRouteName = savedInstanceState?.getString(KEY_ROUTE)
        val savedRoute = savedRouteName?.let { name -> NavRoute.entries.firstOrNull { it.name == name } }

        api.onUnauthorized = {
            runOnUiAlive {
                UiKit.toast(this, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại")
                onLoggedOut()
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (drawerLayout?.isDrawerOpen(GravityCompat.START) == true) {
                    drawerLayout?.closeDrawer(GravityCompat.START)
                    return
                }
                if (currentScreen?.onBackPressed() == true) {
                    return
                }
                val home = homeRoute()
                if (home != null && currentRoute != null && currentRoute != home) {
                    navigateTo(home)
                    return
                }
                val now = System.currentTimeMillis()
                if (now - lastBackPressTime < 2000L) {
                    finish()
                } else {
                    lastBackPressTime = now
                    UiKit.toast(this@MainActivity, "Bấm Quay lại lần nữa để thoát")
                }
            }
        })

        // Reuse live in-memory session (e.g. after theme switch recreate) without double-fetching
        if (api.session != null) {
            buildMainShell(initialRoute = savedRoute)
            return
        }

        showSplashLoading()
        api.runAsync {
            val restored = api.restoreSession()
            runOnUiAlive {
                if (restored != null) {
                    buildMainShell(initialRoute = savedRoute)
                } else {
                    buildLoginScreen()
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        currentRoute?.let { outState.putString(KEY_ROUTE, it.name) }
        outState.putBoolean(KEY_UPDATE_CHECKED, updateChecked)
    }

    private fun applySystemBars() {
        try {
            window.statusBarColor = UiKit.NAVY
            window.navigationBarColor = UiKit.BG
            val controller = WindowInsetsControllerCompat(window, window.decorView)
            controller.isAppearanceLightStatusBars = false
            controller.isAppearanceLightNavigationBars = !UiKit.darkMode
        } catch (_: Exception) {
        }
    }

    override fun onResume() {
        super.onResume()
        enableNfcReader()
    }

    override fun onPause() {
        super.onPause()
        try {
            nfcAdapter?.disableReaderMode(this)
        } catch (_: Exception) {
        }
    }

    override fun onDestroy() {
        currentScreen?.onDestroy()
        currentScreen = null
        nfcHandler = null
        qrCallback = null
        continuousQrClosedCallback = null
        pendingCameraAction = null
        if (!isChangingConfigurations) {
            api.onUnauthorized = null
            KeepAliveService.stop(this)
        }
        super.onDestroy()
    }

    override fun runOnUiAlive(block: () -> Unit) {
        api.onUi {
            if (!isFinishing && !isDestroyed) {
                block()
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
        val rawId = tag?.id ?: return
        if (rawId.isEmpty()) return
        // NfcV (ISO 15693) returns 8-byte UID in LSB-first order (ending with 0xE0) on Android;
        // reverse to MSB-first (starting with 0xE0) to match ACR1252U PC/SC output.
        val isNfcV = tag.techList.any { it.contains("NfcV", ignoreCase = true) }
        val normalizedBytes = if (
            rawId.size == 8 &&
            (isNfcV || rawId[7] == 0xE0.toByte()) &&
            rawId[0] != 0xE0.toByte()
        ) {
            rawId.reversedArray()
        } else {
            rawId
        }
        val uid = normalizedBytes.joinToString("") { "%02X".format(it) }
        val now = System.currentTimeMillis()
        if (uid == lastNfcUid && now - lastNfcTime < 1500L) return
        lastNfcUid = uid
        lastNfcTime = now
        runOnUiAlive {
            nfcHandler?.invoke(uid)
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

    override fun launchQrScanner(onResult: (String) -> Unit) {
        ensureCameraAndRun {
            qrCallback = onResult
            qrLauncher.launch(Intent(this, QrScannerActivity::class.java))
        }
    }

    override fun launchContinuousQrScanner(
        sessionId: String,
        roundId: String?,
        sessionName: String,
        roundName: String,
        onClosed: (Int) -> Unit
    ) {
        ensureCameraAndRun {
            continuousQrClosedCallback = onClosed
            val intent = Intent(this, QrScannerActivity::class.java).apply {
                putExtra("sessionId", sessionId)
                if (!roundId.isNullOrBlank()) putExtra("roundId", roundId)
                putExtra("sessionName", sessionName)
                putExtra("roundName", roundName)
            }
            continuousQrLauncher.launch(intent)
        }
    }

    override fun vibrate(success: Boolean) {
        try {
            @Suppress("DEPRECATION")
            val v = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            val ms = if (success) 70L else 220L
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(ms)
            }
        } catch (_: Exception) {
        }
    }

    override fun onLoggedOut() {
        KeepAliveService.stop(this)
        currentScreen?.onDestroy()
        currentScreen = null
        currentRoute = null
        nfcHandler = null
        mustChangeDialogShowing = false
        buildLoginScreen()
    }

    override fun refreshSessionHeader() {
        val s = api.session
        drawerNameTv?.text = s?.fullName ?: ""
        val sub = buildString {
            append("@${s?.username ?: ""}")
            if (!s?.position.isNullOrBlank()) append(" • ${s?.position}")
        }
        drawerUserTv?.text = sub
    }

    private fun showSplashLoading() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(UiKit.NAVY)
            addView(UiKit.titleText(this@MainActivity, "HCMUE", 26f, UiKit.WHITE))
            addView(UiKit.spacer(this@MainActivity, 6))
            addView(UiKit.bodyText(this@MainActivity, "Quản lý Hoạt động Sinh viên", 14f, UiKit.ON_NAVY_SUBTEXT))
            addView(UiKit.spacer(this@MainActivity, 14))
            addView(UiKit.mutedText(this@MainActivity, "Đang kiểm tra phiên đăng nhập...", 12.5f).apply {
                setTextColor(Color.parseColor("#CBD5E1"))
            })
        }
        setContentView(root)
    }

    private fun buildLoginScreen() {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(UiKit.BG)
            isFillViewport = true
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            val p = UiKit.dp(this@MainActivity, 24)
            setPadding(p, p, p, p)
        }
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        val brandCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = UiKit.roundedBg(UiKit.NAVY, 18, this@MainActivity)
            val p = UiKit.dp(this@MainActivity, 20)
            setPadding(p, p, p, p)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = UiKit.dp(this@MainActivity, 16) }
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(this@MainActivity, 56), UiKit.dp(this@MainActivity, 56)).apply {
                    bottomMargin = UiKit.dp(this@MainActivity, 8)
                }
            })
            addView(UiKit.titleText(this@MainActivity, "HCMUE", 22f, UiKit.WHITE))
            addView(UiKit.bodyText(this@MainActivity, "Quản lý Hoạt động Sinh viên", 13.5f, UiKit.ON_NAVY_SUBTEXT))
            addView(UiKit.mutedText(this@MainActivity, "Phiên bản Native Android v${api.appVersion}", 11.5f).apply {
                setTextColor(Color.parseColor("#CBD5E1"))
            })
        }
        root.addView(brandCard)

        val formCard = UiKit.card(this, 18)
        formCard.addView(UiKit.titleText(this, "Đăng nhập hệ thống", 16f))
        formCard.addView(UiKit.mutedText(this, "Hỗ trợ cả tài khoản Quản trị viên, Cán bộ và Sinh viên (MSSV)"))
        formCard.addView(UiKit.spacer(this, 12))

        val userIn = UiKit.input(this, "Tên đăng nhập / MSSV", api.savedUsername).apply {
            imeOptions = EditorInfo.IME_ACTION_NEXT
            setSingleLine(true)
        }
        val passIn = UiKit.input(this, "Mật khẩu", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD).apply {
            imeOptions = EditorInfo.IME_ACTION_DONE
            setSingleLine(true)
        }
        val statusTv = UiKit.mutedText(this, "", 12.5f).apply { setTextColor(UiKit.ROSE) }

        formCard.addView(userIn)
        formCard.addView(passIn)
        formCard.addView(statusTv)
        formCard.addView(UiKit.spacer(this, 8))

        lateinit var loginBtn: android.widget.Button
        fun performLogin() {
            if (!loginBtn.isEnabled) return
            val u = userIn.text.toString().trim()
            val p = passIn.text.toString()
            if (u.isEmpty() || p.isEmpty()) {
                statusTv.setTextColor(UiKit.ROSE)
                statusTv.text = "Vui lòng nhập đầy đủ tài khoản và mật khẩu"
                return
            }
            loginBtn.isEnabled = false
            loginBtn.alpha = 0.6f
            loginBtn.text = "Đang đăng nhập..."
            statusTv.setTextColor(UiKit.SLATE_500)
            statusTv.text = "Đang xác thực..."
            api.runAsync {
                val (sess, msg) = api.loginUnified(u, p)
                runOnUiAlive {
                    if (sess != null) {
                        UiKit.toast(this, "Xin chào ${sess.fullName}")
                        buildMainShell()
                    } else {
                        loginBtn.isEnabled = true
                        loginBtn.alpha = 1.0f
                        loginBtn.text = "Đăng nhập"
                        statusTv.setTextColor(UiKit.ROSE)
                        statusTv.text = msg
                    }
                }
            }
        }

        loginBtn = UiKit.primaryBtn(this, "Đăng nhập") { performLogin() }.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        passIn.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                performLogin()
                true
            } else {
                false
            }
        }
        formCard.addView(loginBtn)
        root.addView(formCard)

        scroll.addView(root)
        setContentView(scroll)
    }

    private fun allowedRoutes(): List<NavRoute> {
        val s = api.session ?: return emptyList()
        val list = mutableListOf<NavRoute>()
        if (s.isSuperAdmin) {
            list.add(NavRoute.DASHBOARD)
        }
        if (s.canViewStudentDirectory) {
            list.add(NavRoute.STUDENTS)
        }
        if (s.isRealAdmin && (s.isSuperAdmin || s.canManageAttendance)) {
            list.add(NavRoute.RFID_HISTORY)
        }
        if (s.isSuperAdmin || s.canManageAttendance) {
            list.add(NavRoute.ATTENDANCE)
        }
        if (s.isSuperAdmin || s.canCreateActivity || s.canManageVolunteer) {
            list.add(NavRoute.ACTIVITIES)
        }
        if (s.isSuperAdmin || s.canManageVolunteer) {
            list.add(NavRoute.VOLUNTEER_RESULTS)
        }
        if (!s.isSuperAdmin) {
            list.add(NavRoute.PORTAL)
            if (s.isStudent && api.volunteerLookupEnabled) {
                list.add(NavRoute.VOLUNTEER_LOOKUP)
            }
        }
        if (s.canBookRoom || s.canManageRooms) {
            list.add(NavRoute.ROOMS)
        }
        if (s.isSuperAdmin) {
            list.add(NavRoute.DEVICES)
            list.add(NavRoute.AUDIT_LOGS)
            list.add(NavRoute.ACCOUNTS)
        }
        list.add(NavRoute.SETTINGS)
        return list
    }

    private fun homeRoute(): NavRoute? {
        val allowed = allowedRoutes()
        if (allowed.isEmpty()) return null
        val s = api.session ?: return allowed.first()
        if (s.isSuperAdmin && NavRoute.DASHBOARD in allowed) {
            return NavRoute.DASHBOARD
        }
        if (s.isRealAdmin && !s.isSuperAdmin) {
            val staffPriority = listOf(
                NavRoute.ATTENDANCE,
                NavRoute.ACTIVITIES,
                NavRoute.STUDENTS,
                NavRoute.VOLUNTEER_RESULTS,
                NavRoute.ROOMS,
                NavRoute.PORTAL,
            )
            return staffPriority.firstOrNull { it in allowed } ?: allowed.first()
        }
        return if (NavRoute.PORTAL in allowed) NavRoute.PORTAL else allowed.first()
    }

    private fun buildMainShell(initialRoute: NavRoute? = null) {
        val drawer = DrawerLayout(this)
        drawerLayout = drawer

        // Main column (Top Bar + Screen Container)
        val mainCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = DrawerLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(UiKit.BG)
        }

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(UiKit.NAVY)
            val px = UiKit.dp(this@MainActivity, 12)
            val py = UiKit.dp(this@MainActivity, 12)
            setPadding(px, py, px, py)
        }
        val menuBtn = TextView(this).apply {
            text = "☰"
            textSize = 22f
            setTextColor(UiKit.WHITE)
            setPadding(UiKit.dp(this@MainActivity, 6), 0, UiKit.dp(this@MainActivity, 14), 0)
            setOnClickListener { drawer.openDrawer(GravityCompat.START) }
        }
        val titleTv = TextView(this).apply {
            text = "HCMUE"
            textSize = 16.5f
            setTextColor(UiKit.WHITE)
            setTypeface(null, Typeface.BOLD)
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        toolbarTitle = titleTv

        topBar.addView(menuBtn)
        topBar.addView(titleTv)

        if (api.session?.canViewStudentDirectory == true) {
            val searchBtn = TextView(this).apply {
                text = "🔍"
                textSize = 17f
                setTextColor(UiKit.WHITE)
                setPadding(UiKit.dp(this@MainActivity, 10), UiKit.dp(this@MainActivity, 2), UiKit.dp(this@MainActivity, 6), UiKit.dp(this@MainActivity, 2))
                setOnClickListener { showGlobalStudentSearchDialog() }
            }
            topBar.addView(searchBtn)
        }

        val themeBtn = TextView(this).apply {
            text = if (UiKit.darkMode) "☀" else "☾"
            textSize = 19f
            setTextColor(UiKit.WHITE)
            setPadding(UiKit.dp(this@MainActivity, 10), 0, UiKit.dp(this@MainActivity, 6), 0)
            setOnClickListener {
                UiKit.darkMode = !UiKit.darkMode
                api.darkMode = UiKit.darkMode
                val targetMode = if (UiKit.darkMode) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
                val cur = currentRoute
                applySystemBars()
                delegate.localNightMode = targetMode
                AppCompatDelegate.setDefaultNightMode(targetMode)
                val recreated = delegate.applyDayNight()
                if (!recreated) {
                    buildMainShell(initialRoute = cur)
                }
            }
        }
        topBar.addView(themeBtn)
        mainCol.addView(topBar)

        val container = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        contentContainer = container
        mainCol.addView(container)
        drawer.addView(mainCol)

        // Drawer Side Panel
        val drawerScroll = ScrollView(this).apply {
            setBackgroundColor(UiKit.SURFACE)
            layoutParams = DrawerLayout.LayoutParams(
                UiKit.dp(this@MainActivity, 286),
                ViewGroup.LayoutParams.MATCH_PARENT,
                GravityCompat.START
            )
        }
        val drawerCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        val s = api.session
        val drawerHeader = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(UiKit.NAVY)
            val p = UiKit.dp(this@MainActivity, 18)
            setPadding(p, UiKit.dp(this@MainActivity, 24), p, p)
            val brandRow = UiKit.hRow(this@MainActivity)
            brandRow.addView(ImageView(this@MainActivity).apply {
                setImageResource(R.mipmap.ic_launcher)
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(this@MainActivity, 38), UiKit.dp(this@MainActivity, 38)).apply {
                    marginEnd = UiKit.dp(this@MainActivity, 10)
                }
            })
            val brandTexts = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
            brandTexts.addView(UiKit.titleText(this@MainActivity, "HCMUE", 17f, UiKit.WHITE))
            brandTexts.addView(UiKit.mutedText(this@MainActivity, "Quản lý Hoạt động Sinh viên", 11f).apply {
                setTextColor(UiKit.ON_NAVY_SUBTEXT)
            })
            brandRow.addView(brandTexts)
            addView(brandRow)
            addView(UiKit.spacer(this@MainActivity, 12))
            val nameTv = UiKit.titleText(this@MainActivity, s?.fullName ?: "", 14f, UiKit.WHITE)
            drawerNameTv = nameTv
            addView(nameTv)
            val subText = buildString {
                append("@${s?.username ?: ""}")
                if (!s?.position.isNullOrBlank()) append(" • ${s?.position}")
            }
            val userTv = UiKit.mutedText(this@MainActivity, subText, 12f).apply {
                setTextColor(Color.parseColor("#CBD5E1"))
            }
            drawerUserTv = userTv
            addView(userTv)
        }
        drawerCol.addView(drawerHeader)

        val menuList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(this@MainActivity, 10)
            setPadding(p, p, p, p)
        }
        drawerMenuBox = menuList
        drawerCol.addView(menuList)
        drawerScroll.addView(drawerCol)
        drawer.addView(drawerScroll)

        // Apply edge-to-edge / system bar & IME insets cleanly
        val baseTopBarPad = UiKit.dp(this, 12)
        val baseHeaderPad = UiKit.dp(this, 18)
        val baseHeaderTop = UiKit.dp(this, 24)
        ViewCompat.setOnApplyWindowInsetsListener(drawer) { _, insets ->
            val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val bottomPad = maxOf(sysBars.bottom, ime.bottom)
            topBar.setPadding(baseTopBarPad + sysBars.left, baseTopBarPad + sysBars.top, baseTopBarPad + sysBars.right, baseTopBarPad)
            drawerHeader.setPadding(baseHeaderPad + sysBars.left, baseHeaderTop + sysBars.top, baseHeaderPad, baseHeaderPad)
            container.setPadding(sysBars.left, 0, sysBars.right, bottomPad)
            menuList.setPadding(UiKit.dp(this, 10), UiKit.dp(this, 10), UiKit.dp(this, 10), UiKit.dp(this, 10) + sysBars.bottom)
            insets
        }

        setContentView(drawer)

        val routes = allowedRoutes()
        val target = if (initialRoute != null && initialRoute in routes) initialRoute else homeRoute()
        if (target != null) {
            navigateTo(target)
        }

        if (api.session?.mustChangePassword == true) {
            showMustChangePasswordModal()
        }

        if (!updateChecked) {
            updateChecked = true
            AppUpdater(this).checkForUpdate(silent = true)
        }
    }

    private fun showGlobalStudentSearchDialog() {
        val searchIn = UiKit.input(this, "Nhập MSSV, họ tên, CCCD, RFID...").apply {
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEARCH
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 18), UiKit.dp(this@MainActivity, 10), UiKit.dp(this@MainActivity, 18), 0)
            addView(searchIn)
        }
        val dlg = UiKit.dialogBuilder(this)
            .setTitle("Tìm kiếm sinh viên toàn trường")
            .setView(box)
            .setPositiveButton("Tìm kiếm") { _, _ ->
                val q = searchIn.text.toString().trim()
                navigateTo(NavRoute.STUDENTS, initialQuery = q)
            }
            .setNegativeButton("Đóng", null)
            .create()
        searchIn.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                val q = searchIn.text.toString().trim()
                dlg.dismiss()
                navigateTo(NavRoute.STUDENTS, initialQuery = q)
                true
            } else {
                false
            }
        }
        dlg.show()
    }

    private fun showMustChangePasswordModal() {
        if (mustChangeDialogShowing) return
        val sess = api.session ?: return
        mustChangeDialogShowing = true
        val isPureStudent = sess.isStudent && !sess.isDelegatedStudent
        val minLen = if (isPureStudent) 6 else 8

        val curIn = UiKit.input(this, "Mật khẩu hiện tại", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val newIn = UiKit.input(this, "Mật khẩu mới (tối thiểu $minLen ký tự)", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val confIn = UiKit.input(this, "Xác nhận mật khẩu mới", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val errTv = UiKit.mutedText(this, "", 12f).apply { setTextColor(UiKit.ROSE) }

        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(this@MainActivity, 20), UiKit.dp(this@MainActivity, 10), UiKit.dp(this@MainActivity, 20), 0)
            addView(UiKit.bodyText(this@MainActivity, "Tài khoản ${sess.fullName} (${sess.username}) đang sử dụng mật khẩu mặc định. Vui lòng đổi mật khẩu để tiếp tục sử dụng.", 12.5f))
            addView(UiKit.spacer(this@MainActivity, 10))
            addView(curIn); addView(newIn); addView(confIn); addView(errTv)
        }

        val dlg = UiKit.dialogBuilder(this)
            .setTitle("Yêu cầu đổi mật khẩu lần đầu")
            .setView(box)
            .setCancelable(false)
            .setPositiveButton("Đổi mật khẩu", null)
            .setNegativeButton("Đăng xuất") { _, _ ->
                mustChangeDialogShowing = false
                api.runAsync {
                    api.logout()
                    runOnUiAlive { onLoggedOut() }
                }
            }
            .create()
        dlg.show()

        val posBtn = dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE)
        posBtn.setOnClickListener {
            val cur = curIn.text.toString()
            val nw = newIn.text.toString()
            val cf = confIn.text.toString()
            if (cur.isBlank()) {
                errTv.text = "Vui lòng nhập mật khẩu hiện tại"
                return@setOnClickListener
            }
            if (nw.length < minLen) {
                errTv.text = "Mật khẩu mới phải có ít nhất $minLen ký tự"
                return@setOnClickListener
            }
            if (nw != cf) {
                errTv.text = "Xác nhận mật khẩu không khớp"
                return@setOnClickListener
            }
            posBtn.isEnabled = false
            errTv.setTextColor(UiKit.SLATE_500)
            errTv.text = "Đang cập nhật..."
            val path = if (isPureStudent) "/auth/student/change-password" else "/auth/change-password"
            api.runAsync {
                val r = api.post(path, JSONObject().put("currentPassword", cur).put("newPassword", nw))
                if (r.ok) {
                    api.restoreSession()
                }
                runOnUiAlive {
                    if (r.ok) {
                        mustChangeDialogShowing = false
                        dlg.dismiss()
                        UiKit.toast(this, r.message)
                    } else {
                        posBtn.isEnabled = true
                        errTv.setTextColor(UiKit.ROSE)
                        errTv.text = r.message
                    }
                }
            }
        }
    }

    private fun refreshDrawerMenu() {
        val box = drawerMenuBox ?: return
        box.removeAllViews()
        val s = api.session
        val isSuper = s?.isSuperAdmin == true
        val allowed = allowedRoutes().toSet()

        val groups = mutableListOf(
            "TỔNG QUAN" to listOf(NavRoute.DASHBOARD to NavRoute.DASHBOARD.title),
            "SINH VIÊN" to listOf(
                NavRoute.STUDENTS to NavRoute.STUDENTS.title,
                NavRoute.RFID_HISTORY to NavRoute.RFID_HISTORY.title
            ),
            "ĐIỂM DANH" to listOf(NavRoute.ATTENDANCE to NavRoute.ATTENDANCE.title),
            "TÌNH NGUYỆN" to listOf(
                NavRoute.ACTIVITIES to NavRoute.ACTIVITIES.title,
                NavRoute.VOLUNTEER_RESULTS to NavRoute.VOLUNTEER_RESULTS.title,
                NavRoute.PORTAL to NavRoute.PORTAL.title,
                NavRoute.VOLUNTEER_LOOKUP to NavRoute.VOLUNTEER_LOOKUP.title,
            ),
            "TIỆN ÍCH" to listOf(NavRoute.ROOMS to NavRoute.ROOMS.title),
        )
        if (isSuper) {
            groups.add(
                "QUẢN TRỊ" to listOf(
                    NavRoute.DEVICES to NavRoute.DEVICES.title,
                    NavRoute.AUDIT_LOGS to NavRoute.AUDIT_LOGS.title,
                    NavRoute.ACCOUNTS to NavRoute.ACCOUNTS.title,
                    NavRoute.SETTINGS to "Cài đặt hệ thống",
                )
            )
        } else {
            groups.add(
                "TÀI KHOẢN" to listOf(
                    NavRoute.SETTINGS to "Tài khoản & Đổi mật khẩu",
                )
            )
        }

        for ((sectionTitle, items) in groups) {
            val visible = items.filter { it.first in allowed }
            if (visible.isEmpty()) continue
            box.addView(TextView(this).apply {
                text = sectionTitle
                textSize = 10.5f
                setTypeface(null, Typeface.BOLD)
                setTextColor(UiKit.SLATE_500)
                setPadding(UiKit.dp(this@MainActivity, 12), UiKit.dp(this@MainActivity, 10), 0, UiKit.dp(this@MainActivity, 4))
            })
            for ((route, label) in visible) {
                val active = route == currentRoute
                val item = TextView(this).apply {
                    text = label
                    textSize = 13.5f
                    setTypeface(null, if (active) Typeface.BOLD else Typeface.NORMAL)
                    setTextColor(if (active) UiKit.WHITE else UiKit.SLATE_700)
                    background = if (active) UiKit.roundedBg(if (UiKit.darkMode) UiKit.SKY else UiKit.NAVY, 10, this@MainActivity) else null
                    val px = UiKit.dp(this@MainActivity, 12)
                    val py = UiKit.dp(this@MainActivity, 10)
                    setPadding(px, py, px, py)
                    layoutParams = LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                    ).apply { bottomMargin = UiKit.dp(this@MainActivity, 3) }
                    setOnClickListener {
                        drawerLayout?.closeDrawer(GravityCompat.START)
                        navigateTo(route)
                    }
                }
                box.addView(item)
            }
        }
        box.addView(UiKit.divider(this))
        val logoutItem = TextView(this).apply {
            text = "Đăng xuất"
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setTextColor(UiKit.ROSE)
            val px = UiKit.dp(this@MainActivity, 12)
            val py = UiKit.dp(this@MainActivity, 11)
            setPadding(px, py, px, py)
            setOnClickListener {
                drawerLayout?.closeDrawer(GravityCompat.START)
                api.runAsync {
                    api.logout()
                    runOnUiAlive { onLoggedOut() }
                }
            }
        }
        box.addView(logoutItem)
    }

    override fun navigateTo(route: NavRoute, initialQuery: String?) {
        currentScreen?.onDestroy()
        setNfcHandler(null)
        currentRoute = route
        val isSuper = api.session?.isSuperAdmin == true
        toolbarTitle?.text = if (route == NavRoute.SETTINGS && !isSuper) "Tài khoản & Đổi mật khẩu" else route.title

        val screen: FeatureScreen = when (route) {
            NavRoute.DASHBOARD -> DashboardScreen(this)
            NavRoute.STUDENTS -> StudentsScreen(this, initialQuery)
            NavRoute.RFID_HISTORY -> RfidHistoryScreen(this)
            NavRoute.ATTENDANCE -> AttendanceScreen(this)
            NavRoute.ACTIVITIES -> ActivitiesScreen(this)
            NavRoute.VOLUNTEER_RESULTS -> VolunteerResultsScreen(this)
            NavRoute.PORTAL -> StudentPortalScreen(this)
            NavRoute.VOLUNTEER_LOOKUP -> VolunteerLookupScreen(this)
            NavRoute.ROOMS -> RoomsScreen(this)
            NavRoute.DEVICES -> DevicesScreen(this)
            NavRoute.AUDIT_LOGS -> AuditLogsScreen(this)
            NavRoute.ACCOUNTS -> AccountsScreen(this)
            NavRoute.SETTINGS -> SettingsScreen(this)
        }
        currentScreen = screen
        contentContainer?.removeAllViews()
        contentContainer?.addView(screen.buildView())
        refreshDrawerMenu()
    }
}
