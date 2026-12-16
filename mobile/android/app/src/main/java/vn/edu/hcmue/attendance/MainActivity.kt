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
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.GravityCompat
import androidx.drawerlayout.widget.DrawerLayout

class MainActivity : AppCompatActivity(), AppHost, NfcAdapter.ReaderCallback {
    override val activity: AppCompatActivity get() = this
    override lateinit var api: ApiClient

    private var nfcAdapter: NfcAdapter? = null
    private var nfcHandler: ((String) -> Unit)? = null
    private var qrCallback: ((String) -> Unit)? = null

    private var drawerLayout: DrawerLayout? = null
    private var contentContainer: FrameLayout? = null
    private var toolbarTitle: TextView? = null
    private var drawerMenuBox: LinearLayout? = null
    private var currentScreen: FeatureScreen? = null
    private var currentRoute: NavRoute? = null

    private val qrLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == RESULT_OK) {
            val code = res.data?.getStringExtra("QR_RESULT")?.trim()
            if (!code.isNullOrEmpty()) {
                qrCallback?.invoke(code)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        api = ApiClient(this)
        nfcAdapter = NfcAdapter.getDefaultAdapter(this)

        showSplashLoading()
        api.runAsync {
            val restored = api.restoreSession()
            api.onUi {
                if (restored != null) {
                    buildMainShell()
                } else {
                    buildLoginScreen()
                }
            }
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

    private fun enableNfcReader() {
        try {
            val adapter = nfcAdapter ?: return
            if (!adapter.isEnabled) return
            val flags = NfcAdapter.FLAG_READER_NFC_A or
                NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or
                NfcAdapter.FLAG_READER_NFC_V or
                NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS
            adapter.enableReaderMode(this, this, flags, null)
        } catch (_: Exception) {
        }
    }

    override fun onTagDiscovered(tag: Tag?) {
        val rawId = tag?.id ?: return
        val uid = rawId.joinToString("") { "%02X".format(it) }
        api.onUi {
            nfcHandler?.invoke(uid)
        }
    }

    override fun setNfcHandler(handler: ((String) -> Unit)?) {
        nfcHandler = handler
    }

    override fun launchQrScanner(onResult: (String) -> Unit) {
        qrCallback = onResult
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), 1001)
            UiKit.toast(this, "Vui lòng cấp quyền Camera rồi bấm Quét QR lại")
            return
        }
        qrLauncher.launch(Intent(this, QrScannerActivity::class.java))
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
        currentScreen?.onDestroy()
        currentScreen = null
        currentRoute = null
        buildLoginScreen()
    }

    private fun showSplashLoading() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(UiKit.NAVY)
            addView(UiKit.titleText(this@MainActivity, "HCMUE", 26f, UiKit.WHITE))
            addView(UiKit.spacer(this@MainActivity, 6))
            addView(UiKit.bodyText(this@MainActivity, "Quản lý Hoạt động Sinh viên", 14f, UiKit.SKY_BG))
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
            addView(UiKit.bodyText(this@MainActivity, "Quản lý Hoạt động Sinh viên", 13.5f, UiKit.SKY_BG))
            addView(UiKit.mutedText(this@MainActivity, "Phiên bản Native Android v${ApiClient.APP_VERSION}", 11.5f).apply {
                setTextColor(Color.parseColor("#94A3B8"))
            })
        }
        root.addView(brandCard)

        val formCard = UiKit.card(this, 18)
        formCard.addView(UiKit.titleText(this, "Đăng nhập hệ thống", 16f))
        formCard.addView(UiKit.mutedText(this, "Hỗ trợ cả tài khoản Quản trị viên và Sinh viên (MSSV)"))
        formCard.addView(UiKit.spacer(this, 12))

        val userIn = UiKit.input(this, "Tên đăng nhập / MSSV", api.savedUsername)
        val passIn = UiKit.input(this, "Mật khẩu", "", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val statusTv = UiKit.mutedText(this, "", 12.5f).apply { setTextColor(UiKit.ROSE) }

        formCard.addView(userIn)
        formCard.addView(passIn)
        formCard.addView(statusTv)
        formCard.addView(UiKit.spacer(this, 8))

        val loginBtn = UiKit.primaryBtn(this, "Đăng nhập") {
            val u = userIn.text.toString().trim()
            val p = passIn.text.toString()
            if (u.isEmpty() || p.isEmpty()) {
                statusTv.text = "Vui lòng nhập đầy đủ tài khoản và mật khẩu"
                return@primaryBtn
            }
            statusTv.setTextColor(UiKit.SLATE_500)
            statusTv.text = "Đang xác thực..."
            api.runAsync {
                val (sess, msg) = api.loginUnified(u, p)
                api.onUi {
                    if (sess != null) {
                        UiKit.toast(this, "Xin chào ${sess.fullName}")
                        buildMainShell()
                    } else {
                        statusTv.setTextColor(UiKit.ROSE)
                        statusTv.text = msg
                    }
                }
            }
        }
        loginBtn.layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        )
        formCard.addView(loginBtn)
        root.addView(formCard)

        scroll.addView(root)
        setContentView(scroll)
    }

    private fun allowedRoutes(): List<NavRoute> {
        val s = api.session ?: return emptyList()
        val list = mutableListOf<NavRoute>()
        if (s.isRealAdmin) {
            list.add(NavRoute.DASHBOARD)
            list.add(NavRoute.STUDENTS)
            list.add(NavRoute.RFID_HISTORY)
            list.add(NavRoute.ATTENDANCE)
            list.add(NavRoute.ACTIVITIES)
            list.add(NavRoute.VOLUNTEER_RESULTS)
            list.add(NavRoute.ROOMS)
            list.add(NavRoute.DEVICES)
            if (s.isSuperAdmin) {
                list.add(NavRoute.AUDIT_LOGS)
                list.add(NavRoute.ACCOUNTS)
            }
            list.add(NavRoute.SETTINGS)
        } else {
            // Student (regular or delegated)
            list.add(NavRoute.PORTAL)
            if (api.volunteerLookupEnabled) list.add(NavRoute.VOLUNTEER_LOOKUP)
            list.add(NavRoute.ROOMS)
            if (s.canManageAttendance) list.add(NavRoute.ATTENDANCE)
            if (s.canManageVolunteer || s.canCreateActivity) list.add(NavRoute.ACTIVITIES)
            if (s.canManageVolunteer) list.add(NavRoute.VOLUNTEER_RESULTS)
            list.add(NavRoute.SETTINGS)
        }
        return list
    }

    private fun buildMainShell() {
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
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        toolbarTitle = titleTv
        val themeBtn = TextView(this).apply {
            text = if (UiKit.darkMode) "☀" else "☾"
            textSize = 19f
            setTextColor(UiKit.WHITE)
            setPadding(UiKit.dp(this@MainActivity, 12), 0, UiKit.dp(this@MainActivity, 6), 0)
            setOnClickListener {
                UiKit.darkMode = !UiKit.darkMode
                val cur = currentRoute
                buildMainShell()
                if (cur != null) navigateTo(cur)
            }
        }
        topBar.addView(menuBtn)
        topBar.addView(titleTv)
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
                UiKit.dp(this@MainActivity, 280),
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
                setTextColor(UiKit.SKY_BG)
            })
            brandRow.addView(brandTexts)
            addView(brandRow)
            addView(UiKit.spacer(this@MainActivity, 12))
            addView(UiKit.titleText(this@MainActivity, s?.fullName ?: "", 14f, UiKit.WHITE))
            addView(UiKit.mutedText(this@MainActivity, "@${s?.username ?: ""}", 12f).apply {
                setTextColor(Color.parseColor("#CBD5E1"))
            })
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

        setContentView(drawer)

        val routes = allowedRoutes()
        if (routes.isNotEmpty()) {
            navigateTo(routes.first())
        }
    }

    private fun refreshDrawerMenu() {
        val box = drawerMenuBox ?: return
        box.removeAllViews()
        val allowed = allowedRoutes().toSet()
        val groups = listOf(
            "TỔNG QUAN" to listOf(NavRoute.DASHBOARD),
            "SINH VIÊN" to listOf(NavRoute.STUDENTS, NavRoute.RFID_HISTORY),
            "ĐIỂM DANH" to listOf(NavRoute.ATTENDANCE),
            "TÌNH NGUYỆN" to listOf(NavRoute.ACTIVITIES, NavRoute.VOLUNTEER_RESULTS, NavRoute.PORTAL, NavRoute.VOLUNTEER_LOOKUP),
            "TIỆN ÍCH" to listOf(NavRoute.ROOMS),
            "QUẢN TRỊ" to listOf(NavRoute.DEVICES, NavRoute.AUDIT_LOGS, NavRoute.ACCOUNTS, NavRoute.SETTINGS),
        )
        for ((sectionTitle, routes) in groups) {
            val visible = routes.filter { it in allowed }
            if (visible.isEmpty()) continue
            box.addView(TextView(this).apply {
                text = sectionTitle
                textSize = 10.5f
                setTypeface(null, Typeface.BOLD)
                setTextColor(UiKit.SLATE_500)
                setPadding(UiKit.dp(this@MainActivity, 12), UiKit.dp(this@MainActivity, 10), 0, UiKit.dp(this@MainActivity, 4))
            })
            for (route in visible) {
                val active = route == currentRoute
                val item = TextView(this).apply {
                    text = route.title
                    textSize = 13.5f
                    setTypeface(null, if (active) Typeface.BOLD else Typeface.NORMAL)
                    setTextColor(if (active) UiKit.WHITE else UiKit.SLATE_700)
                    background = if (active) UiKit.roundedBg(UiKit.NAVY, 10, this@MainActivity) else null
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
                    api.onUi { onLoggedOut() }
                }
            }
        }
        box.addView(logoutItem)
    }

    override fun navigateTo(route: NavRoute) {
        currentScreen?.onDestroy()
        setNfcHandler(null)
        currentRoute = route
        toolbarTitle?.text = route.title

        val screen: FeatureScreen = when (route) {
            NavRoute.DASHBOARD -> DashboardScreen(this)
            NavRoute.STUDENTS -> StudentsScreen(this)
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
