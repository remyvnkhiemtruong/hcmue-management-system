package vn.edu.hcmue.attendance

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.Looper
import okhttp3.Call
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

data class UserSession(
    val username: String,
    val fullName: String,
    val role: String,
    val mustChangePassword: Boolean = false,
    val isStudent: Boolean = false,
    val isDelegatedStudent: Boolean = false,
    val permissions: Map<String, Boolean> = emptyMap(),
) {
    val isRealAdmin: Boolean
        get() = !isStudent && !isDelegatedStudent && !role.equals("SINH_VIEN", ignoreCase = true)

    val isSuperAdmin: Boolean
        get() = isRealAdmin && (
            username == "admin" ||
                role.uppercase(Locale.ROOT) in setOf("ADMIN", "SUPER_ADMIN", "QUAN_TRI")
            )

    fun hasPerm(key: String): Boolean = if (isSuperAdmin) true else permissions[key] == true

    val canManageAttendance: Boolean get() = hasPerm("canManageAttendance")
    val canManageVolunteer: Boolean get() = hasPerm("canManageVolunteer")
    val canCreateActivity: Boolean get() = hasPerm("canCreateActivity") || canManageVolunteer
    val canManageStudents: Boolean get() = isRealAdmin && (isSuperAdmin || canManageAttendance)
}

data class ApiResult(
    val ok: Boolean,
    val code: Int,
    val json: JSONObject,
    val message: String,
)

class ApiClient private constructor(context: Context) {
    companion object {
        const val DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
        private const val FALLBACK_VERSION = "2.4.0"
        private const val SESSION_COOKIE_NAME = "hcmue_session"
        const val NO_ATTENDANCE_PERM_MSG =
            "Tài khoản này chưa được cấp quyền Điểm danh. Vui lòng dùng tài khoản có quyền Điểm danh hoặc truy cập phiên bản Web."

        @Volatile
        private var INSTANCE: ApiClient? = null

        fun getInstance(context: Context): ApiClient {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: ApiClient(context.applicationContext).also { INSTANCE = it }
            }
        }

        private val AUTH_PROBE_PATHS = setOf(
            "/auth/me",
            "/auth/login",
            "/auth/logout",
        )
    }

    private val appContext: Context = context.applicationContext
    private val prefs: SharedPreferences =
        appContext.getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
    private val io = Executors.newFixedThreadPool(6)
    private val scanIo = Executors.newFixedThreadPool(2)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val cookieList = mutableListOf<Cookie>()
    private val unauthorizedFired = AtomicBoolean(false)

    val serverUrl: String = DEFAULT_SERVER
    val appVersion: String = resolvePackageVersion(appContext)

    @Volatile
    var session: UserSession? = null

    @Volatile
    var onUnauthorized: (() -> Unit)? = null

    var savedUsername: String
        get() = prefs.getString("saved_username", "") ?: ""
        set(value) = prefs.edit().putString("saved_username", value).apply()

    var darkMode: Boolean
        get() = prefs.getBoolean("dark_mode", false)
        set(value) = prefs.edit().putBoolean("dark_mode", value).apply()

    var lastSelectedSessionId: String?
        get() = prefs.getString("last_session_id", null)?.takeIf { it.isNotBlank() }
        set(value) {
            if (value.isNullOrBlank()) prefs.edit().remove("last_session_id").apply()
            else prefs.edit().putString("last_session_id", value).apply()
        }

    var lastSelectedRoundId: String?
        get() = prefs.getString("last_round_id", null)?.takeIf { it.isNotBlank() }
        set(value) {
            if (value.isNullOrBlank()) prefs.edit().remove("last_round_id").apply()
            else prefs.edit().putString("last_round_id", value).apply()
        }

    var lastActiveTab: String
        get() = prefs.getString("last_active_tab", "SUMMARY")?.takeIf { it == "SUMMARY" || it == "LOGS" } ?: "SUMMARY"
        set(value) {
            val safe = if (value == "LOGS") "LOGS" else "SUMMARY"
            prefs.edit().putString("last_active_tab", safe).apply()
        }

    var lastAppMode: String
        get() = prefs.getString("last_app_mode", "ATTENDANCE")?.takeIf { it == "ATTENDANCE" || it == "CONFERENCE" } ?: "ATTENDANCE"
        set(value) {
            val safe = if (value == "CONFERENCE") "CONFERENCE" else "ATTENDANCE"
            prefs.edit().putString("last_app_mode", safe).apply()
        }

    var lastSelectedConferenceId: String?
        get() = prefs.getString("last_conference_id", null)?.takeIf { it.isNotBlank() }
        set(value) {
            if (value.isNullOrBlank()) prefs.edit().remove("last_conference_id").apply()
            else prefs.edit().putString("last_conference_id", value).apply()
        }

    private fun resolvePackageVersion(ctx: Context): String {
        return try {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.packageManager.getPackageInfo(
                    ctx.packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                ctx.packageManager.getPackageInfo(ctx.packageName, 0)
            }
            info.versionName?.takeIf { it.isNotBlank() } ?: FALLBACK_VERSION
        } catch (_: Exception) {
            FALLBACK_VERSION
        }
    }

    val client: OkHttpClient by lazy {
        loadCookies()
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .cookieJar(object : CookieJar {
                override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                    synchronized(cookieList) {
                        val now = System.currentTimeMillis()
                        for (c in cookies) {
                            cookieList.removeAll { it.name == c.name && it.domain == c.domain && it.path == c.path }
                            if (c.value.isNotEmpty() && c.expiresAt > now) {
                                cookieList.add(c)
                            }
                        }
                        cookieList.removeAll { it.expiresAt <= now }
                        saveCookiesLocked()
                    }
                }

                override fun loadForRequest(url: HttpUrl): List<Cookie> {
                    synchronized(cookieList) {
                        val now = System.currentTimeMillis()
                        val expiredRemoved = cookieList.removeAll { it.expiresAt <= now }
                        if (expiredRemoved) saveCookiesLocked()
                        return cookieList.filter { it.matches(url) }
                    }
                }
            })
            .build()
    }

    private val logoutClient: OkHttpClient by lazy {
        client.newBuilder()
            .cookieJar(CookieJar.NO_COOKIES)
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()
    }

    fun hasSessionCookies(): Boolean {
        val httpUrl = "$serverUrl/api/auth/me".toHttpUrlOrNull() ?: return false
        client
        synchronized(cookieList) {
            val now = System.currentTimeMillis()
            val expiredRemoved = cookieList.removeAll { it.expiresAt <= now }
            if (expiredRemoved) saveCookiesLocked()
            return cookieList.any {
                it.name == SESSION_COOKIE_NAME &&
                    it.value.isNotBlank() &&
                    it.expiresAt > now &&
                    it.matches(httpUrl)
            }
        }
    }

    private fun snapshotCookieHeader(): String {
        val httpUrl = "$serverUrl/api/auth/logout".toHttpUrlOrNull() ?: return ""
        client
        synchronized(cookieList) {
            val now = System.currentTimeMillis()
            return cookieList
                .filter { it.expiresAt > now && it.matches(httpUrl) }
                .joinToString("; ") { "${it.name}=${it.value}" }
        }
    }

    private fun saveCookiesLocked() {
        try {
            val arr = JSONArray()
            val now = System.currentTimeMillis()
            for (c in cookieList) {
                if (!c.persistent || c.expiresAt <= now) continue
                val o = JSONObject()
                o.put("name", c.name)
                o.put("value", c.value)
                o.put("domain", c.domain)
                o.put("hostOnly", c.hostOnly)
                o.put("path", c.path)
                o.put("expiresAt", c.expiresAt)
                o.put("secure", c.secure)
                o.put("httpOnly", c.httpOnly)
                arr.put(o)
            }
            prefs.edit().putString("saved_cookies_v2", arr.toString()).remove("saved_cookies").apply()
        } catch (_: Exception) {
        }
    }

    private fun loadCookies() {
        synchronized(cookieList) {
            cookieList.clear()
            val now = System.currentTimeMillis()
            val rawV2 = prefs.getString("saved_cookies_v2", null)
            if (rawV2 != null) {
                try {
                    val arr = JSONArray(rawV2)
                    for (i in 0 until arr.length()) {
                        try {
                            val o = arr.getJSONObject(i)
                            val exp = o.optLong("expiresAt", 0L)
                            if (exp <= now) continue
                            val domain = o.optStr("domain")
                            if (domain.isBlank()) continue
                            val b = Cookie.Builder()
                                .name(o.getString("name"))
                                .value(o.getString("value"))
                                .path(o.optStr("path", "/"))
                                .expiresAt(exp)
                            if (o.optBoolean("hostOnly", false)) b.hostOnlyDomain(domain) else b.domain(domain)
                            if (o.optBoolean("secure", true)) b.secure()
                            if (o.optBoolean("httpOnly", false)) b.httpOnly()
                            cookieList.add(b.build())
                        } catch (_: Exception) {
                        }
                    }
                } catch (_: Exception) {
                }
                return
            }
            val rawLegacy = prefs.getString("saved_cookies", null) ?: return
            try {
                val root = JSONObject(rawLegacy)
                val keys = root.keys()
                while (keys.hasNext()) {
                    val host = keys.next()
                    val arr = root.optJSONArray(host) ?: continue
                    for (i in 0 until arr.length()) {
                        try {
                            val o = arr.getJSONObject(i)
                            val exp = o.optLong("expiresAt", 0L)
                            if (exp <= now) continue
                            val domain = o.optStr("domain", host)
                            val b = Cookie.Builder()
                                .name(o.getString("name"))
                                .value(o.getString("value"))
                                .hostOnlyDomain(domain)
                                .path(o.optStr("path", "/"))
                                .expiresAt(exp)
                            if (o.optBoolean("secure", true)) b.secure()
                            if (o.optBoolean("httpOnly", false)) b.httpOnly()
                            cookieList.add(b.build())
                        } catch (_: Exception) {
                        }
                    }
                }
                saveCookiesLocked()
            } catch (_: Exception) {
            }
        }
    }

    fun clearSession() {
        session = null
        synchronized(cookieList) {
            cookieList.clear()
        }
        prefs.edit()
            .remove("saved_cookies")
            .remove("saved_cookies_v2")
            .remove("device_token")
            .remove("last_session_id")
            .remove("last_round_id")
            .remove("last_active_tab")
            .remove("last_conference_id")
            .remove("last_app_mode")
            .apply()
        runAsync {
            try {
                val exportsDir = File(appContext.cacheDir, "exports")
                if (exportsDir.isDirectory) {
                    exportsDir.listFiles()?.forEach { f ->
                        try {
                            f.delete()
                        } catch (_: Exception) {
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }
    }

    fun runAsync(task: () -> Unit) {
        io.execute {
            try {
                task()
            } catch (_: Exception) {
            }
        }
    }

    fun runScanAsync(task: () -> Unit) {
        scanIo.execute {
            try {
                task()
            } catch (_: Exception) {
            }
        }
    }

    fun onUi(block: () -> Unit) {
        mainHandler.post(block)
    }

    private fun isAuthProbePath(path: String): Boolean {
        val clean = path.substringBefore("?").trim()
        return clean in AUTH_PROBE_PATHS
    }

    private fun handleUnauthorizedIfNeeded(path: String) {
        if (isAuthProbePath(path)) return
        if (session == null) return
        clearSession()
        if (unauthorizedFired.compareAndSet(false, true)) {
            onUi { onUnauthorized?.invoke() }
        }
    }

    private fun mapNetworkException(e: Throwable): String {
        return when (e) {
            is SocketTimeoutException -> "Hết thời gian chờ máy chủ. Vui lòng thử lại."
            is UnknownHostException -> "Không có kết nối mạng. Vui lòng kiểm tra Wi-Fi / 4G."
            is IOException -> "Mất kết nối máy chủ. Vui lòng thử lại."
            else -> "Không thể kết nối máy chủ. Vui lòng thử lại."
        }
    }

    fun request(method: String, path: String, body: JSONObject? = null): ApiResult {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val builder = Request.Builder().url(url).header("Accept", "application/json")
            val reqBody = body?.toString()?.toRequestBody(jsonMedia)
            when (method.uppercase()) {
                "GET" -> builder.get()
                "POST" -> builder.post(reqBody ?: "{}".toRequestBody(jsonMedia))
                "PATCH" -> builder.patch(reqBody ?: "{}".toRequestBody(jsonMedia))
                "DELETE" -> if (reqBody != null) builder.delete(reqBody) else builder.delete()
                else -> builder.get()
            }
            client.newCall(builder.build()).execute().use { resp ->
                if (resp.code == 401) {
                    handleUnauthorizedIfNeeded(path)
                }
                val raw = resp.body?.string().orEmpty()
                val trimmed = raw.trim()
                val contentType = resp.header("Content-Type").orEmpty().lowercase()
                var validJson = false
                val json = try {
                    when {
                        trimmed.startsWith("{") -> {
                            validJson = true
                            JSONObject(trimmed)
                        }
                        trimmed.startsWith("[") -> {
                            validJson = true
                            JSONObject().put("data", JSONArray(trimmed))
                        }
                        else -> JSONObject().put("raw", raw)
                    }
                } catch (_: Exception) {
                    validJson = false
                    JSONObject().put("raw", raw)
                }

                if (resp.isSuccessful && resp.code != 204 && (!validJson || contentType.contains("text/html"))) {
                    return ApiResult(
                        false,
                        resp.code,
                        json,
                        "Máy chủ trả về dữ liệu không hợp lệ (không phải JSON)"
                    )
                }

                val ok = resp.isSuccessful && json.optBoolean("success", true)
                val msg = json.optStr("message").ifBlank {
                    if (ok) "Thành công" else "Lỗi máy chủ (${resp.code})"
                }
                ApiResult(ok, resp.code, json, msg)
            }
        } catch (e: Exception) {
            ApiResult(false, 0, JSONObject(), mapNetworkException(e))
        }
    }

    fun get(path: String): ApiResult = request("GET", path)
    fun post(path: String, body: JSONObject? = null): ApiResult = request("POST", path, body)
    fun patch(path: String, body: JSONObject? = null): ApiResult = request("PATCH", path, body)
    fun delete(path: String, body: JSONObject? = null): ApiResult = request("DELETE", path, body)

    fun getBytesResult(path: String): Pair<ByteArray?, String> {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val req = Request.Builder().url(url).get().build()
            client.newCall(req).execute().use { resp ->
                if (resp.code == 401) {
                    handleUnauthorizedIfNeeded(path)
                    return null to "Phiên đăng nhập đã hết hạn"
                }
                if (!resp.isSuccessful) {
                    return null to "Không thể xuất tệp Excel (mã ${resp.code})"
                }
                val ct = resp.header("Content-Type").orEmpty().lowercase()
                if (ct.contains("text/html") || ct.contains("application/json")) {
                    return null to "Máy chủ trả về dữ liệu Excel không hợp lệ"
                }
                val bytes = resp.body?.bytes()
                if (bytes == null || bytes.isEmpty()) {
                    null to "Tệp Excel trống"
                } else {
                    bytes to "Thành công"
                }
            }
        } catch (e: Exception) {
            null to mapNetworkException(e)
        }
    }

    fun downloadFile(
        url: String,
        destFile: File,
        onCallCreated: ((Call) -> Unit)? = null,
        onProgress: (Int) -> Unit
    ): Pair<Boolean, String> {
        destFile.parentFile?.mkdirs()
        val tmp = File(destFile.parentFile, "${destFile.name}.part")
        return try {
            val fullUrl = if (url.startsWith("http")) url else "$serverUrl/${url.trimStart('/')}"
            val req = Request.Builder().url(fullUrl).get().build()
            val dlClient = client.newBuilder()
                .readTimeout(120, TimeUnit.SECONDS)
                .build()
            val call = dlClient.newCall(req)
            onCallCreated?.invoke(call)
            call.execute().use { resp ->
                if (!resp.isSuccessful) {
                    tmp.delete()
                    return false to "Không thể tải tệp cập nhật (mã ${resp.code})"
                }
                val ct = resp.header("Content-Type").orEmpty().lowercase()
                if (ct.contains("text/html")) {
                    tmp.delete()
                    return false to "Tệp tải về không hợp lệ"
                }
                val body = resp.body ?: run {
                    tmp.delete()
                    return false to "Không có dữ liệu tệp cập nhật"
                }
                val total = body.contentLength()
                if (total <= 0L) {
                    onProgress(-1)
                }
                body.byteStream().use { input ->
                    FileOutputStream(tmp).use { out ->
                        val buf = ByteArray(8192)
                        var downloaded = 0L
                        var lastPct = -1
                        while (true) {
                            val read = input.read(buf)
                            if (read == -1) break
                            out.write(buf, 0, read)
                            downloaded += read
                            if (total > 0L) {
                                val pct = ((downloaded * 100L) / total).toInt().coerceIn(0, 100)
                                if (pct != lastPct) {
                                    lastPct = pct
                                    onProgress(pct)
                                }
                            }
                        }
                        out.flush()
                    }
                }
                if (destFile.exists()) destFile.delete()
                if (!tmp.renameTo(destFile)) {
                    tmp.copyTo(destFile, overwrite = true)
                    tmp.delete()
                }
                onProgress(100)
                true to "Thành công"
            }
        } catch (e: Exception) {
            try {
                if (tmp.exists()) tmp.delete()
            } catch (_: Exception) {
            }
            false to mapNetworkException(e)
        }
    }

    private fun parsePerms(obj: JSONObject?): Map<String, Boolean> {
        if (obj == null) return emptyMap()
        val out = mutableMapOf<String, Boolean>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            out[k] = obj.optBoolean(k, false)
        }
        return out
    }

    fun parseAdminSession(adminObj: JSONObject): UserSession {
        val role = adminObj.optStr("role", "ADMIN")
        val delegated = adminObj.optBoolean("isDelegatedStudent", false) || role.equals("SINH_VIEN", ignoreCase = true)
        return UserSession(
            username = adminObj.optStr("username"),
            fullName = adminObj.optStr("fullName").ifBlank { adminObj.optStr("username") },
            role = role,
            mustChangePassword = adminObj.optBoolean("mustChangePassword", false),
            isStudent = delegated,
            isDelegatedStudent = delegated,
            permissions = parsePerms(adminObj.optJSONObject("permissions")),
        )
    }

    /** Check existing hcmue_session cookie via GET /auth/me (short-circuit when offline or transient 5xx) */
    fun restoreSession(): UserSession? {
        val adminRes = get("/auth/me")
        if (adminRes.code == 0 || adminRes.code >= 500) {
            return null
        }
        if (adminRes.ok) {
            val a = adminRes.json.optJSONObject("admin")
            if (a != null) {
                val s = parseAdminSession(a)
                session = s
                unauthorizedFired.set(false)
                return s
            }
        }
        session = null
        return null
    }

    /**
     * Unified login: POST /auth/login then GET /auth/me.
     * Enforces canManageAttendance gate and only persists savedUsername after gate passes.
     */
    fun loginUnified(username: String, password: String): Pair<UserSession?, String> {
        val cleanUser = username.trim()
        val payload = JSONObject().put("username", cleanUser).put("password", password)
        val res = post("/auth/login", payload)
        if (!res.ok) {
            return null to res.message.ifBlank { "Sai tài khoản hoặc mật khẩu" }
        }
        val canonical = restoreSession()
        if (canonical == null) {
            clearSession()
            return null to "Không thể tải thông tin phiên đăng nhập"
        }
        if (!canonical.canManageAttendance) {
            logout()
            return null to NO_ATTENDANCE_PERM_MSG
        }
        savedUsername = cleanUser
        unauthorizedFired.set(false)
        return canonical to "Đăng nhập thành công"
    }

    fun changePassword(currentPassword: String, newPassword: String): ApiResult {
        val payload = JSONObject()
            .put("currentPassword", currentPassword)
            .put("newPassword", newPassword)
        val res = post("/auth/change-password", payload)
        if (res.ok) {
            val updated = session?.copy(mustChangePassword = false)
            session = updated
            val meRes = get("/auth/me")
            if (meRes.ok) {
                meRes.json.optJSONObject("admin")?.let { a ->
                    session = parseAdminSession(a).copy(mustChangePassword = false)
                    unauthorizedFired.set(false)
                }
            } else if (meRes.code != 401 && updated != null) {
                session = updated
            }
        }
        return res
    }

    /**
     * Instant local logout: snapshots current Cookie header, clears local session/cookies immediately
     * so re-login or recreate() cannot race, then notifies POST /auth/logout asynchronously.
     */
    fun logout() {
        val cookieHeader = snapshotCookieHeader()
        clearSession()
        unauthorizedFired.set(false)
        if (cookieHeader.isNotBlank()) {
            runAsync {
                try {
                    val req = Request.Builder()
                        .url("$serverUrl/api/auth/logout")
                        .header("Accept", "application/json")
                        .header("Cookie", cookieHeader)
                        .post("{}".toRequestBody(jsonMedia))
                        .build()
                    logoutClient.newCall(req).execute().use { /* fire-and-forget server revoke */ }
                } catch (_: Exception) {
                }
            }
        }
    }
}
