package vn.edu.hcmue.attendance

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.Handler
import android.os.Looper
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
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

data class UserSession(
    val id: String,
    val username: String,
    val fullName: String,
    val role: String,
    val department: String = "",
    val cohort: String = "",
    val staffCode: String = "",
    val position: String = "",
    val email: String = "",
    val phone: String = "",
    val mustChangePassword: Boolean = false,
    val isStudent: Boolean = false,
    val isDelegatedStudent: Boolean = false,
    val permissions: Map<String, Boolean> = emptyMap(),
) {
    val isRealAdmin: Boolean
        get() = !isStudent && !isDelegatedStudent && !role.equals("SINH_VIEN", ignoreCase = true)

    val isSuperAdmin: Boolean
        get() = isRealAdmin && (
            username.equals("admin", ignoreCase = true) ||
                role.uppercase() in setOf("ADMIN", "SUPER_ADMIN", "QUAN_TRI")
            )

    fun hasPerm(key: String): Boolean = if (isSuperAdmin) true else permissions[key] == true

    val canManageAttendance: Boolean get() = hasPerm("canManageAttendance")
    val canManageVolunteer: Boolean get() = hasPerm("canManageVolunteer")
    val canCreateActivity: Boolean get() = hasPerm("canCreateActivity") || canManageVolunteer
    val canBookRoom: Boolean get() = isSuperAdmin || hasPerm("canBookRoom")
    val canManageRooms: Boolean get() = isRealAdmin && (isSuperAdmin || hasPerm("canManageRooms"))
    val canViewStudentDirectory: Boolean get() = isRealAdmin && (isSuperAdmin || canManageAttendance || canManageVolunteer)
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
        private const val FALLBACK_VERSION = "2.2.0"

        @Volatile
        private var INSTANCE: ApiClient? = null

        fun getInstance(context: Context): ApiClient {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: ApiClient(context.applicationContext).also { INSTANCE = it }
            }
        }

        private val AUTH_PROBE_PATHS = setOf(
            "/auth/me",
            "/auth/student/me",
            "/auth/login",
            "/auth/student/login",
            "/auth/logout",
            "/auth/student/logout",
        )
    }

    private val appContext: Context = context.applicationContext
    private val prefs: SharedPreferences =
        appContext.getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
    private val io = Executors.newFixedThreadPool(4)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val cookieList = mutableListOf<Cookie>()
    private val unauthorizedFired = AtomicBoolean(false)

    val appVersion: String = resolvePackageVersion(appContext)

    @Volatile
    var session: UserSession? = null

    @Volatile
    var volunteerLookupEnabled: Boolean = true

    @Volatile
    var onUnauthorized: (() -> Unit)? = null

    var serverUrl: String
        get() = prefs.getString("server_url", DEFAULT_SERVER)?.trim()?.trimEnd('/')?.ifEmpty { DEFAULT_SERVER }
            ?: DEFAULT_SERVER
        set(value) {
            prefs.edit().putString("server_url", value.trim().trimEnd('/').ifEmpty { DEFAULT_SERVER }).apply()
        }

    var savedUsername: String
        get() = prefs.getString("saved_username", "") ?: ""
        set(value) = prefs.edit().putString("saved_username", value).apply()

    var darkMode: Boolean
        get() = prefs.getBoolean("dark_mode", false)
        set(value) = prefs.edit().putBoolean("dark_mode", value).apply()

    var deviceToken: String?
        get() = prefs.getString("device_token", null)?.takeIf { it.isNotBlank() }
        set(value) {
            if (value.isNullOrBlank()) prefs.edit().remove("device_token").apply()
            else prefs.edit().putString("device_token", value.trim()).apply()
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

    fun hasSessionCookies(targetUrl: String = serverUrl): Boolean {
        val httpUrl = "$targetUrl/api/auth/me".toHttpUrlOrNull() ?: return false
        // Ensure cookies are loaded
        client
        synchronized(cookieList) {
            val now = System.currentTimeMillis()
            return cookieList.any { it.expiresAt > now && it.matches(httpUrl) }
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
            // Legacy migration from v2.1.0 saved_cookies format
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
        prefs.edit().remove("saved_cookies").remove("saved_cookies_v2").apply()
    }

    fun runAsync(task: () -> Unit) {
        io.execute {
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

    private fun isStudentOnlyPortalPath(path: String): Boolean {
        val clean = path.substringBefore("?").trim()
        return clean == "/activities/public/my-registrations" ||
            clean.startsWith("/activities/public/shifts/") ||
            (clean.startsWith("/activities/public/") &&
                (clean.endsWith("/register") || clean.endsWith("/shifts/register")))
    }

    private fun handleUnauthorizedIfNeeded(path: String) {
        if (isAuthProbePath(path)) return
        val cur = session ?: return
        if (cur.isRealAdmin && isStudentOnlyPortalPath(path)) return
        clearSession()
        if (unauthorizedFired.compareAndSet(false, true)) {
            onUi { onUnauthorized?.invoke() }
        }
    }

    fun request(
        method: String,
        path: String,
        body: JSONObject? = null,
        extraHeaders: Map<String, String> = emptyMap()
    ): ApiResult {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val builder = Request.Builder().url(url).header("Accept", "application/json")
            for ((k, v) in extraHeaders) {
                builder.header(k, v)
            }
            val reqBody = body?.toString()?.toRequestBody(jsonMedia)
            when (method.uppercase()) {
                "GET" -> builder.get()
                "POST" -> builder.post(reqBody ?: "{}".toRequestBody(jsonMedia))
                "PATCH" -> builder.patch(reqBody ?: "{}".toRequestBody(jsonMedia))
                "PUT" -> builder.put(reqBody ?: "{}".toRequestBody(jsonMedia))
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

                // Never treat HTML-200 or non-JSON 200 (except 204 No Content) as ok = true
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
            ApiResult(false, 0, JSONObject(), e.message ?: "Không thể kết nối máy chủ")
        }
    }

    fun get(path: String): ApiResult = request("GET", path)
    fun post(path: String, body: JSONObject? = null, extraHeaders: Map<String, String> = emptyMap()): ApiResult =
        request("POST", path, body, extraHeaders)
    fun patch(path: String, body: JSONObject? = null): ApiResult = request("PATCH", path, body)
    fun put(path: String, body: JSONObject? = null): ApiResult = request("PUT", path, body)
    fun delete(path: String, body: JSONObject? = null): ApiResult = request("DELETE", path, body)

    fun getBytes(path: String): ByteArray? {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val req = Request.Builder().url(url).get().build()
            client.newCall(req).execute().use { resp ->
                if (resp.code == 401) {
                    handleUnauthorizedIfNeeded(path)
                    return null
                }
                if (!resp.isSuccessful) return null
                val ct = resp.header("Content-Type").orEmpty().lowercase()
                if (ct.contains("text/html") || ct.contains("application/json")) return null
                resp.body?.bytes()
            }
        } catch (_: Exception) {
            null
        }
    }

    fun downloadFile(url: String, destFile: File, onProgress: (Int) -> Unit): Boolean {
        return try {
            val fullUrl = if (url.startsWith("http")) url else "$serverUrl/${url.trimStart('/')}"
            val req = Request.Builder().url(fullUrl).get().build()
            val dlClient = client.newBuilder()
                .readTimeout(120, TimeUnit.SECONDS)
                .build()
            dlClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return false
                val ct = resp.header("Content-Type").orEmpty().lowercase()
                if (ct.contains("text/html")) return false
                val body = resp.body ?: return false
                val total = body.contentLength()
                destFile.parentFile?.mkdirs()
                val tmp = File(destFile.parentFile, "${destFile.name}.part")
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
                            if (total > 0) {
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
                true
            }
        } catch (_: Exception) {
            false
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
            id = adminObj.optStr("id"),
            username = adminObj.optStr("username"),
            fullName = adminObj.optStr("fullName").ifBlank { adminObj.optStr("username") },
            role = role,
            department = adminObj.optStr("department"),
            cohort = adminObj.optStr("cohort"),
            staffCode = adminObj.optStr("staffCode"),
            position = adminObj.optStr("position"),
            email = adminObj.optStr("email"),
            phone = adminObj.optStr("phone"),
            mustChangePassword = adminObj.optBoolean("mustChangePassword", false),
            isStudent = delegated,
            isDelegatedStudent = delegated,
            permissions = parsePerms(adminObj.optJSONObject("permissions")),
        )
    }

    fun parseStudentSession(studentObj: JSONObject): UserSession {
        return UserSession(
            id = studentObj.optStr("id"),
            username = studentObj.optStr("studentNo"),
            fullName = studentObj.optStr("fullName").ifBlank { studentObj.optStr("studentNo") },
            role = "SINH_VIEN",
            department = studentObj.optStr("department"),
            cohort = studentObj.optStr("cohort"),
            staffCode = studentObj.optStr("studentNo"),
            mustChangePassword = !studentObj.optBoolean("hasCustomPassword", true),
            isStudent = true,
            isDelegatedStudent = false,
            permissions = parsePerms(studentObj.optJSONObject("permissions")),
        )
    }

    /** Check existing cookie session (admin/delegated first, then student; short-circuit when offline) */
    fun restoreSession(): UserSession? {
        val adminRes = get("/auth/me")
        if (adminRes.code == 0) {
            return null
        }
        if (adminRes.ok) {
            val a = adminRes.json.optJSONObject("admin")
            if (a != null) {
                val s = parseAdminSession(a)
                session = s
                unauthorizedFired.set(false)
                refreshLookupFlag()
                return s
            }
        }
        val stuRes = get("/auth/student/me")
        if (stuRes.code == 0) {
            return null
        }
        if (stuRes.ok) {
            val st = stuRes.json.optJSONObject("student")
            if (st != null) {
                val s = parseStudentSession(st)
                session = s
                unauthorizedFired.set(false)
                refreshLookupFlag()
                return s
            }
        }
        session = null
        return null
    }

    /**
     * Unified login: calls ONLY POST /auth/login (backend handles both Admin/Staff & all Students
     * including locked-student checks), then immediately fetches canonical GET /auth/me via restoreSession().
     */
    fun loginUnified(username: String, password: String): Pair<UserSession?, String> {
        val cleanUser = username.trim()
        val payload = JSONObject().put("username", cleanUser).put("password", password)
        val res = post("/auth/login", payload)
        if (!res.ok) {
            return null to res.message.ifBlank { "Sai tài khoản hoặc mật khẩu" }
        }
        val canonical = restoreSession()
        if (canonical != null) {
            savedUsername = cleanUser
            unauthorizedFired.set(false)
            return canonical to "Đăng nhập thành công"
        }
        return null to "Không thể tải thông tin phiên đăng nhập"
    }

    fun logout() {
        try {
            if (session?.isStudent == true && session?.isDelegatedStudent != true) {
                post("/auth/student/logout")
            } else {
                post("/auth/logout")
                post("/auth/student/logout")
            }
        } catch (_: Exception) {
        }
        clearSession()
        unauthorizedFired.set(false)
    }

    private fun refreshLookupFlag() {
        try {
            val res = get("/settings/volunteer-lookup")
            if (res.ok) {
                volunteerLookupEnabled = res.json.optBoolean("enabled", true)
            }
        } catch (_: Exception) {
        }
    }
}
