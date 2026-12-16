package vn.edu.hcmue.attendance

import android.graphics.BitmapFactory
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

class StudentsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var listBox: LinearLayout
    private var searchQuery = ""
    private var selectedDept = ""
    private var departments = listOf<String>()
    private var page = 1
    private var totalPages = 1
    private var totalCount = 0
    private var items = listOf<JSONObject>()

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }

        val headerCard = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Danh sách sinh viên", 16f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (host.api.session?.canManageAttendance == true) {
            top.addView(UiKit.primaryBtn(ctx, "+ Thêm SV") { showCreateStudentDialog() })
        }
        headerCard.addView(top)
        headerCard.addView(UiKit.spacer(ctx, 8))

        val searchInput = UiKit.input(ctx, "Tìm MSSV, họ tên, CCCD, RFID...")
        headerCard.addView(searchInput)
        val actionRow = UiKit.hRow(ctx)
        actionRow.addView(UiKit.primaryBtn(ctx, "Tìm kiếm") {
            searchQuery = searchInput.text.toString().trim()
            page = 1
            loadStudents()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        actionRow.addView(UiKit.outlineBtn(ctx, "Lọc đơn vị") {
            val opts = (listOf("Tất cả đơn vị") + departments).toTypedArray()
            AlertDialog.Builder(ctx)
                .setTitle("Lọc theo đơn vị")
                .setItems(opts) { _, idx ->
                    selectedDept = if (idx == 0) "" else departments[idx - 1]
                    page = 1
                    loadStudents()
                }
                .show()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        actionRow.addView(UiKit.outlineBtn(ctx, "Quét QR") {
            host.launchQrScanner { qr ->
                searchInput.setText(qr)
                searchQuery = qr
                page = 1
                loadStudents()
            }
        })
        headerCard.addView(actionRow)
        root.addView(headerCard)

        listBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(listBox)

        scroll.addView(root)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { loadStudents() }
        host.api.runAsync {
            val fRes = host.api.get("/students/filters")
            if (fRes.ok) {
                val dArr = fRes.json.optJSONObject("data")?.optJSONArray("departments")
                    ?: fRes.json.optJSONArray("departments")
                    ?: JSONArray()
                departments = (0 until dArr.length()).map { dArr.optString(it) }.filter { it.isNotBlank() }
            }
        }
        loadStudents()
        return swipe
    }

    private fun loadStudents() {
        swipe.isRefreshing = true
        val q = URLEncoder.encode(searchQuery, "UTF-8")
        val d = URLEncoder.encode(selectedDept, "UTF-8")
        host.api.runAsync {
            val res = host.api.get("/students?page=$page&limit=20&search=$q${if (selectedDept.isNotBlank()) "&department=$d" else ""}")
            host.api.onUi {
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val pg = res.json.optJSONObject("pagination")
                totalCount = pg?.optInt("total", arr.length()) ?: arr.length()
                totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)
                val list = mutableListOf<JSONObject>()
                for (i in 0 until arr.length()) list.add(arr.getJSONObject(i))
                items = list
                renderList()
            }
        }
    }

    private fun renderList() {
        listBox.removeAllViews()
        listBox.addView(UiKit.mutedText(ctx, "Tổng cộng: %,d sinh viên • Trang $page / $totalPages".format(totalCount)))
        listBox.addView(UiKit.spacer(ctx, 8))

        if (items.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Không tìm thấy sinh viên phù hợp."))
            listBox.addView(empty)
            return
        }

        for (st in items) {
            val c = UiKit.card(ctx, 12)
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, st.optString("fullName"), 14f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val hasRfid = st.optString("rfid").isNotBlank()
            row.addView(
                UiKit.badge(
                    ctx,
                    if (hasRfid) "Có thẻ" else "Chưa thẻ",
                    if (hasRfid) UiKit.EMERALD_BG else UiKit.SLATE_100,
                    if (hasRfid) UiKit.EMERALD else UiKit.SLATE_500
                )
            )
            c.addView(row)
            c.addView(UiKit.mutedText(ctx, "${st.optString("studentNo")} • ${st.optString("department").ifBlank { "Chưa rõ đơn vị" }}"))
            val cohort = st.optString("cohort")
            if (cohort.isNotBlank()) c.addView(UiKit.mutedText(ctx, "Khóa: $cohort"))
            c.setOnClickListener { openStudentDetail(st.optString("studentNo")) }
            listBox.addView(c)
        }

        val pager = UiKit.hRow(ctx)
        pager.addView(UiKit.outlineBtn(ctx, "← Trang trước") {
            if (page > 1) { page--; loadStudents() }
        })
        pager.addView(UiKit.mutedText(ctx, "$page / $totalPages").apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            textAlignment = View.TEXT_ALIGNMENT_CENTER
        })
        pager.addView(UiKit.outlineBtn(ctx, "Trang sau →") {
            if (page < totalPages) { page++; loadStudents() }
        })
        listBox.addView(pager)
    }

    private fun openStudentDetail(studentNo: String) {
        val enc = URLEncoder.encode(studentNo, "UTF-8")
        host.api.runAsync {
            val res = host.api.get("/students/$enc")
            val photoBytes = host.api.getBytes("/students/photo/$enc")
            val volRes = host.api.get("/students/$enc/volunteer")
            val attRes = host.api.get("/students/$enc/attendance")
            host.api.onUi {
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@onUi
                }
                val st = res.json.optJSONObject("data") ?: return@onUi
                val volArr = volRes.json.optJSONArray("data") ?: JSONArray()
                val attArr = attRes.json.optJSONArray("data") ?: JSONArray()
                showStudentDetailDialog(st, photoBytes, volArr, attArr)
            }
        }
    }

    private fun showStudentDetailDialog(st: JSONObject, photoBytes: ByteArray?, volArr: JSONArray, attArr: JSONArray) {
        val studentNo = st.optString("studentNo")
        val scroll = ScrollView(ctx)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 16)
            setPadding(p, p, p, p)
        }

        // Photo + Basic info
        val header = UiKit.hRow(ctx, Gravity.CENTER_VERTICAL)
        if (photoBytes != null && photoBytes.isNotEmpty()) {
            val bmp = BitmapFactory.decodeByteArray(photoBytes, 0, photoBytes.size)
            if (bmp != null) {
                header.addView(ImageView(ctx).apply {
                    setImageBitmap(bmp)
                    scaleType = ImageView.ScaleType.CENTER_CROP
                    layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 72), UiKit.dp(ctx, 96)).apply {
                        marginEnd = UiKit.dp(ctx, 12)
                    }
                })
            }
        }
        val infoCol = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        infoCol.addView(UiKit.titleText(ctx, st.optString("fullName"), 16f, UiKit.NAVY))
        infoCol.addView(UiKit.bodyText(ctx, "MSSV: $studentNo"))
        infoCol.addView(UiKit.mutedText(ctx, "Đơn vị: ${st.optString("department").ifBlank { "—" }}"))
        infoCol.addView(UiKit.mutedText(ctx, "Khóa: ${st.optString("cohort").ifBlank { "—" }}"))
        infoCol.addView(UiKit.mutedText(ctx, "RFID: ${st.optString("rfid").ifBlank { "Chưa gán" }}"))
        header.addView(infoCol)
        box.addView(header)
        box.addView(UiKit.divider(ctx))

        // Editable fields (cardNumber & cardIssuedDate are read-only per business rule)
        val fullNameIn = UiKit.input(ctx, "Họ và tên", st.optString("fullName"))
        val deptIn = UiKit.input(ctx, "Đơn vị", st.optString("department"))
        val cohortIn = UiKit.input(ctx, "Khóa", st.optString("cohort"))
        val dobIn = UiKit.input(ctx, "Ngày sinh (dd/MM/yyyy)", st.optString("dob"))
        val genderIn = UiKit.input(ctx, "Giới tính (Nam/Nữ)", st.optString("gender"))
        val cccdIn = UiKit.input(ctx, "CCCD", st.optString("cccd"))
        val emailIn = UiKit.input(ctx, "Email", st.optString("email"), InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
        val phoneIn = UiKit.input(ctx, "Số điện thoại", st.optString("phone"), InputType.TYPE_CLASS_PHONE)

        box.addView(UiKit.mutedText(ctx, "Họ và tên")); box.addView(fullNameIn)
        box.addView(UiKit.mutedText(ctx, "Đơn vị")); box.addView(deptIn)
        box.addView(UiKit.mutedText(ctx, "Khóa")); box.addView(cohortIn)
        box.addView(UiKit.mutedText(ctx, "Ngày sinh (dd/MM/yyyy)")); box.addView(dobIn)
        box.addView(UiKit.mutedText(ctx, "Giới tính")); box.addView(genderIn)
        box.addView(UiKit.mutedText(ctx, "CCCD")); box.addView(cccdIn)
        box.addView(UiKit.mutedText(ctx, "Email")); box.addView(emailIn)
        box.addView(UiKit.mutedText(ctx, "Số điện thoại")); box.addView(phoneIn)
        box.addView(UiKit.mutedText(ctx, "Số thẻ (chỉ xem): ${st.optString("cardNumber").ifBlank { "—" }}"))
        box.addView(UiKit.mutedText(ctx, "Ngày cấp thẻ (chỉ xem): ${st.optString("cardIssuedDate").ifBlank { "—" }}"))
        box.addView(UiKit.divider(ctx))

        // RFID update section (supports live NFC tap!)
        val rfidIn = UiKit.input(ctx, "Chạm thẻ NFC hoặc nhập UID thẻ...", st.optString("rfid"))
        box.addView(UiKit.titleText(ctx, "Thẻ NFC / RFID", 13.5f))
        box.addView(UiKit.mutedText(ctx, "Chạm thẻ NFC vào mặt lưng điện thoại để điền tự động UID."))
        box.addView(UiKit.spacer(ctx, 4))
        box.addView(rfidIn)

        val rfidRow = UiKit.hRow(ctx)
        rfidRow.addView(UiKit.primaryBtn(ctx, "Lưu thẻ RFID") {
            val uid = rfidIn.text.toString().trim()
            if (uid.isEmpty()) {
                UiKit.toast(ctx, "Vui lòng nhập hoặc chạm thẻ RFID")
                return@primaryBtn
            }
            host.api.runAsync {
                val r = host.api.patch("/students/${URLEncoder.encode(studentNo, "UTF-8")}/rfid", JSONObject().put("rfid", uid))
                host.api.onUi {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) loadStudents()
                }
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        if (st.optString("rfid").isNotBlank()) {
            rfidRow.addView(UiKit.dangerBtn(ctx, "Gỡ thẻ") {
                host.api.runAsync {
                    val r = host.api.delete("/students/${URLEncoder.encode(studentNo, "UTF-8")}/rfid")
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) {
                            rfidIn.setText("")
                            loadStudents()
                        }
                    }
                }
            })
        }
        box.addView(rfidRow)
        if (volArr.length() > 0) {
            box.addView(UiKit.divider(ctx))
            box.addView(UiKit.titleText(ctx, "Lịch sử ngày tình nguyện (${volArr.length()})", 13.5f))
            for (i in 0 until minOf(volArr.length(), 10)) {
                val v = volArr.getJSONObject(i)
                box.addView(UiKit.mutedText(ctx, "• ${v.optString("activityName")} (+${v.optDouble("volunteerDays", 0.0)} ngày — ${UiKit.formatDateVN(v.optString("activityDate"))})"))
            }
        }
        if (attArr.length() > 0) {
            box.addView(UiKit.divider(ctx))
            box.addView(UiKit.titleText(ctx, "Lịch sử điểm danh (${attArr.length()})", 13.5f))
            for (i in 0 until minOf(attArr.length(), 10)) {
                val a = attArr.getJSONObject(i)
                val sessName = a.optJSONObject("session")?.optString("name") ?: "—"
                box.addView(UiKit.mutedText(ctx, "• $sessName (${UiKit.formatDateTimeVN(a.optString("attendanceTime"))})"))
            }
        }
        scroll.addView(box)

        host.setNfcHandler { uid ->
            rfidIn.setText(uid)
            host.vibrate(true)
            UiKit.toast(ctx, "Đã đọc UID thẻ: $uid")
        }

        val dlg = AlertDialog.Builder(ctx)
            .setTitle("Hồ sơ sinh viên")
            .setView(scroll)
            .setPositiveButton("Lưu thông tin") { _, _ ->
                val payload = JSONObject()
                    .put("fullName", fullNameIn.text.toString().trim())
                    .put("department", deptIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("cohort", cohortIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("dob", dobIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("gender", genderIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("cccd", cccdIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("email", emailIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("phone", phoneIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                host.api.runAsync {
                    val r = host.api.patch("/students/${URLEncoder.encode(studentNo, "UTF-8")}", payload)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadStudents()
                    }
                }
            }
            .setNegativeButton("Đóng", null)
            .create()
        dlg.setOnDismissListener { host.setNfcHandler(null) }
        dlg.show()
    }

    private fun showCreateStudentDialog() {
        val mssvIn = UiKit.input(ctx, "MSSV *")
        val nameIn = UiKit.input(ctx, "Họ và tên *")
        val deptIn = UiKit.input(ctx, "Đơn vị / Khoa")
        val cohortIn = UiKit.input(ctx, "Khóa (VD: K50)")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn); addView(nameIn); addView(deptIn); addView(cohortIn)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Thêm sinh viên mới")
            .setView(box)
            .setPositiveButton("Tạo mới") { _, _ ->
                val body = JSONObject()
                    .put("studentNo", mssvIn.text.toString().trim())
                    .put("fullName", nameIn.text.toString().trim())
                    .put("department", deptIn.text.toString().trim())
                    .put("cohort", cohortIn.text.toString().trim())
                host.api.runAsync {
                    val r = host.api.post("/students", body)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) loadStudents()
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}

class RfidHistoryScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var listBox: LinearLayout

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        listBox = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(listBox)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        host.api.runAsync {
            val res = host.api.get("/rfid/history?limit=100")
            host.api.onUi {
                swipe.isRefreshing = false
                listBox.removeAllViews()
                listBox.addView(UiKit.titleText(ctx, "Lịch sử cập nhật thẻ", 17f))
                listBox.addView(UiKit.spacer(ctx, 10))
                if (!res.ok) {
                    listBox.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                if (arr.length() == 0) {
                    listBox.addView(UiKit.mutedText(ctx, "Chưa có lịch sử cập nhật thẻ."))
                    return@onUi
                }
                for (i in 0 until arr.length()) {
                    val row = arr.getJSONObject(i)
                    val stu = row.optJSONObject("student")
                    val c = UiKit.card(ctx, 12)
                    val top = UiKit.hRow(ctx)
                    top.addView(UiKit.titleText(ctx, stu?.optString("fullName") ?: "—", 13.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    top.addView(UiKit.badge(ctx, row.optString("updateType"), UiKit.SKY_BG, UiKit.NAVY))
                    c.addView(top)
                    c.addView(UiKit.mutedText(ctx, "MSSV: ${stu?.optString("studentNo") ?: "—"} • ${UiKit.formatDateTimeVN(row.optString("createdAt"))}"))
                    c.addView(UiKit.bodyText(ctx, "Thẻ cũ: ${row.optString("oldRfid").ifBlank { "—" }} → Mới: ${row.optString("newRfid").ifBlank { "—" }}", 12.5f))
                    listBox.addView(c)
                }
            }
        }
    }
}
