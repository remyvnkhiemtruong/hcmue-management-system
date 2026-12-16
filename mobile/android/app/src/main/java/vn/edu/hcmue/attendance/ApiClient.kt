package vn.edu.hcmue.attendance

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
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

data class UserSession(
    val id: String,
    val username: String,
    val fullName: String,
    val role: String,
    val department: String = "",
    val cohort: String = "",
    val isStudent: Boolean = false,
    val isDelegatedStudent: Boolean = false,
    val permissions: Map<String, Boolean> = emptyMap(),
) {
    val isRealAdmin: Boolean
        get() = !isStudent && !isDelegatedStudent && (
            username.equals("admin", ignoreCase = true) ||
                role.equals("ADMIN", ignoreCase = true) ||
                role.equals("SUPER_ADMIN", ignoreCase = true) ||
                role.equals("STAFF", ignoreCase = true)
            )

    val isSuperAdmin: Boolean
        get() = !isStudent && !isDelegatedStudent && (
            username.equals("admin", ignoreCase = true) ||
                role.equals("SUPER_ADMIN", ignoreCase = true) ||
                role.equals("ADMIN", ignoreCase = true)
            )

    fun hasPerm(key: String): Boolean {
        if (isRealAdmin) return true
        return permissions[key] == true
    }

    val canManageAttendance: Boolean get() = hasPerm("canManageAttendance")
    val canManageVolunteer: Boolean get() = hasPerm("canManageVolunteer")
    val canCreateActivity: Boolean get() = hasPerm("canCreateActivity") || canManageVolunteer
    val canManageStudents: Boolean get() = isRealAdmin || hasPerm("canManageAttendance") || hasPerm("canManageVolunteer")
    val canManageRooms: Boolean get() = isRealAdmin || hasPerm("canManageRooms")
}

data class ApiResult(
    val ok: Boolean,
    val code: Int,
    val json: JSONObject,
    val message: String,
)

class ApiClient(context: Context) {
    companion object {
        const val DEFAULT_SERVER = "https://tinhnguyen.tmkhiem.id.vn"
        const val APP_VERSION = "2.0.0"
    }

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
    private val io = Executors.newFixedThreadPool(3)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val cookieStore = mutableMapOf<String, MutableList<Cookie>>()

    var session: UserSession? = null
    var volunteerLookupEnabled: Boolean = true

    var serverUrl: String
        get() = prefs.getString("server_url", DEFAULT_SERVER)?.trim()?.trimEnd('/')?.ifEmpty { DEFAULT_SERVER }
            ?: DEFAULT_SERVER
        set(value) {
            prefs.edit().putString("server_url", value.trim().trimEnd('/').ifEmpty { DEFAULT_SERVER }).apply()
        }

    var savedUsername: String
        get() = prefs.getString("saved_username", "") ?: ""
        set(value) = prefs.edit().putString("saved_username", value).apply()

    val client: OkHttpClient by lazy {
        loadCookies()
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .cookieJar(object : CookieJar {
                override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
                    synchronized(cookieStore) {
                        val list = cookieStore[url.host]?.toMutableList() ?: mutableListOf()
                        for (c in cookies) {
                            list.removeAll { it.name == c.name }
                            if (c.value.isNotEmpty() && c.expiresAt > System.currentTimeMillis()) {
                                list.add(c)
                            }
                        }
                        cookieStore[url.host] = list
                        saveCookies()
                    }
                }

                override fun loadForRequest(url: HttpUrl): List<Cookie> {
                    synchronized(cookieStore) {
                        val now = System.currentTimeMillis()
                        val list = cookieStore[url.host]?.filter { it.expiresAt > now } ?: emptyList()
                        return list
                    }
                }
            })
            .build()
    }

    private fun saveCookies() {
        try {
            val root = JSONObject()
            for ((host, list) in cookieStore) {
                val arr = JSONArray()
                for (c in list) {
                    val o = JSONObject()
                    o.put("name", c.name)
                    o.put("value", c.value)
                    o.put("domain", c.domain)
                    o.put("path", c.path)
                    o.put("expiresAt", c.expiresAt)
                    o.put("secure", c.secure)
                    o.put("httpOnly", c.httpOnly)
                    arr.put(o)
                }
                root.put(host, arr)
            }
            prefs.edit().putString("saved_cookies", root.toString()).apply()
        } catch (_: Exception) {
        }
    }

    private fun loadCookies() {
        try {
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
                        .expiresAt(o.optLong("expiresAt", System.currentTimeMillis() + 86400_000L * 30))
                    if (o.optBoolean("secure", true)) b.secure()
                    if (o.optBoolean("httpOnly", false)) b.httpOnly()
                    list.add(b.build())
                }
                cookieStore[host] = list
            }
        } catch (_: Exception) {
        }
    }

    fun clearSession() {
        session = null
        synchronized(cookieStore) {
            cookieStore.clear()
        }
        prefs.edit().remove("saved_cookies").apply()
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

    fun request(method: String, path: String, body: JSONObject? = null): ApiResult {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val builder = Request.Builder().url(url).header("Accept", "application/json")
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
                val raw = resp.body?.string().orEmpty()
                val json = try {
                    if (raw.trim().startsWith("{")) JSONObject(raw) else JSONObject().put("raw", raw)
                } catch (_: Exception) {
                    JSONObject().put("raw", raw)
                }
                val ok = resp.isSuccessful && json.optBoolean("success", true)
                val msg = json.optString("message").ifBlank {
                    if (ok) "Thành công" else "Lỗi máy chủ (${resp.code})"
                }
                ApiResult(ok, resp.code, json, msg)
            }
        } catch (e: Exception) {
            ApiResult(false, 0, JSONObject(), e.message ?: "Không thể kết nối máy chủ")
        }
    }

    fun get(path: String): ApiResult = request("GET", path)
    fun post(path: String, body: JSONObject? = null): ApiResult = request("POST", path, body)
    fun patch(path: String, body: JSONObject? = null): ApiResult = request("PATCH", path, body)
    fun put(path: String, body: JSONObject? = null): ApiResult = request("PUT", path, body)
    fun delete(path: String, body: JSONObject? = null): ApiResult = request("DELETE", path, body)

    fun getBytes(path: String): ByteArray? {
        return try {
            val url = if (path.startsWith("http")) path else "$serverUrl/api$path"
            val req = Request.Builder().url(url).get().build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) null else resp.body?.bytes()
            }
        } catch (_: Exception) {
            null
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
        val role = adminObj.optString("role", "ADMIN")
        val delegated = adminObj.optBoolean("isDelegatedStudent", false) || role.equals("SINH_VIEN", ignoreCase = true)
        return UserSession(
            id = adminObj.optString("id"),
            username = adminObj.optString("username"),
            fullName = adminObj.optString("fullName").ifBlank { adminObj.optString("username") },
            role = role,
            department = adminObj.optString("department"),
            isStudent = delegated,
            isDelegatedStudent = delegated,
            permissions = parsePerms(adminObj.optJSONObject("permissions")),
        )
    }

    fun parseStudentSession(studentObj: JSONObject): UserSession {
        return UserSession(
            id = studentObj.optString("id"),
            username = studentObj.optString("studentNo"),
            fullName = studentObj.optString("fullName").ifBlank { studentObj.optString("studentNo") },
            role = "SINH_VIEN",
            department = studentObj.optString("department"),
            cohort = studentObj.optString("cohort"),
            isStudent = true,
            isDelegatedStudent = false,
            permissions = parsePerms(studentObj.optJSONObject("permissions")),
        )
    }

    /** Check existing cookie session (admin/delegated first, then student) */
    fun restoreSession(): UserSession? {
        val adminRes = get("/auth/me")
        if (adminRes.ok) {
            val a = adminRes.json.optJSONObject("admin")
            if (a != null) {
                val s = parseAdminSession(a)
                session = s
                refreshLookupFlag()
                return s
            }
        }
        val stuRes = get("/auth/student/me")
        if (stuRes.ok) {
            val st = stuRes.json.optJSONObject("student")
            if (st != null) {
                val s = parseStudentSession(st)
                session = s
                refreshLookupFlag()
                return s
            }
        }
        session = null
        return null
    }

    /** Unified login: tries /auth/login (handles both admin & delegated student), then /auth/student/login */
    fun loginUnified(username: String, password: String): Pair<UserSession?, String> {
        val payload = JSONObject().put("username", username.trim()).put("password", password)
        val adminRes = post("/auth/login", payload)
        if (adminRes.ok) {
            val a = adminRes.json.optJSONObject("admin")
            if (a != null) {
                val s = parseAdminSession(a)
                session = s
                savedUsername = username.trim()
                refreshLookupFlag()
                return s to "Đăng nhập thành công"
            }
        }
        // Try student portal login
        val stuPayload = JSONObject().put("studentNo", username.trim()).put("password", password)
        val stuRes = post("/auth/student/login", stuPayload)
        if (stuRes.ok) {
            val st = stuRes.json.optJSONObject("student")
            if (st != null) {
                val s = parseStudentSession(st)
                session = s
                savedUsername = username.trim()
                refreshLookupFlag()
                return s to "Đăng nhập thành công"
            }
        }
        val errMsg = if (stuRes.code in listOf(400, 401, 403)) stuRes.message else adminRes.message
        return null to errMsg.ifBlank { "Sai tài khoản hoặc mật khẩu" }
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
