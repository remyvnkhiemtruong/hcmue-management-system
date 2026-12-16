package vn.edu.hcmue.attendance

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

class StudentsScreen(
    private val host: AppHost,
    initialQuery: String? = null
) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var rootContainer: LinearLayout

    // List state
    private var searchQuery = initialQuery?.trim().orEmpty()
    private var selectedDept = ""
    private var selectedCohort = ""
    private var selectedHasRfid = "" // "" | "true" | "false"
    private var departments = listOf<String>()
    private var cohorts = listOf<String>()
    private var page = 1
    private var totalPages = 1
    private var totalCount = 0
    private var items = listOf<JSONObject>()

    // Detail state (4-tab in-screen detail view)
    private var detailStudentNo: String? = null
    private var detailTab = "INFO" // INFO | RFID | ATTENDANCE | VOLUNTEER
    private var detailStudent: JSONObject? = null
    private var detailPhotoBmp: Bitmap? = null
    private var detailRfidLogs = listOf<JSONObject>()
    private var detailAttLogs = listOf<JSONObject>()
    private var detailVolLogs = listOf<JSONObject>()
    @Volatile
    private var destroyed = false

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        rootContainer = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }
        scroll.addView(rootContainer)
        swipe.addView(scroll)
        swipe.setOnRefreshListener {
            val curNo = detailStudentNo
            if (curNo != null) openStudentDetail(curNo) else loadStudents()
        }

        host.api.runAsync {
            val fRes = host.api.get("/students/filters")
            if (fRes.ok) {
                val dataObj = fRes.json.optJSONObject("data") ?: fRes.json
                val dArr = dataObj.optJSONArray("departments") ?: JSONArray()
                val cArr = dataObj.optJSONArray("cohorts") ?: JSONArray()
                val deptList = (0 until dArr.length()).map { dArr.optString(it) }.filter { it.isNotBlank() && it != "null" }
                val cohortList = (0 until cArr.length()).map { cArr.optString(it) }.filter { it.isNotBlank() && it != "null" }
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    departments = deptList
                    cohorts = cohortList
                }
            }
        }
        loadStudents()
        return swipe
    }

    override fun onBackPressed(): Boolean {
        if (detailStudentNo != null) {
            closeDetail()
            return true
        }
        return false
    }

    override fun onDestroy() {
        destroyed = true
        host.setNfcHandler(null)
    }

    private fun closeDetail() {
        detailStudentNo = null
        detailStudent = null
        detailPhotoBmp = null
        host.setNfcHandler(null)
        renderListView()
    }

    private fun loadStudents() {
        swipe.isRefreshing = true
        val q = URLEncoder.encode(searchQuery, "UTF-8")
        val d = URLEncoder.encode(selectedDept, "UTF-8")
        val c = URLEncoder.encode(selectedCohort, "UTF-8")
        val query = buildString {
            append("/students?page=$page&limit=20&search=$q")
            if (selectedDept.isNotBlank()) append("&department=$d")
            if (selectedCohort.isNotBlank()) append("&cohort=$c")
            if (selectedHasRfid.isNotBlank()) append("&hasRfid=$selectedHasRfid")
        }
        host.api.runAsync {
            val res = host.api.get(query)
            host.runOnUiAlive {
                if (destroyed) return@runOnUiAlive
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val pg = res.json.optJSONObject("pagination")
                totalCount = pg?.optInt("total", arr.length()) ?: arr.length()
                totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)
                items = (0 until arr.length()).map { arr.getJSONObject(it) }
                if (detailStudentNo == null) renderListView()
            }
        }
    }

    private fun renderListView() {
        rootContainer.removeAllViews()
        val sess = host.api.session

        val headerCard = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Danh sách sinh viên", 16f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (sess?.isRealAdmin == true) {
            top.addView(UiKit.outlineBtn(ctx, "Excel") {
                UiKit.downloadAndShareExcel(host, "/students/export", "danh-sach-sinh-vien-hcmue.xlsx")
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
        }
        if (sess?.canManageStudents == true) {
            top.addView(UiKit.primaryBtn(ctx, "+ Thêm SV") { showCreateStudentDialog() })
        }
        headerCard.addView(top)
        headerCard.addView(UiKit.spacer(ctx, 8))

        val searchInput = UiKit.input(ctx, "Tìm MSSV, họ tên, CCCD, RFID...", searchQuery)
        headerCard.addView(searchInput)

        val searchRow = UiKit.hRow(ctx)
        searchRow.addView(UiKit.primaryBtn(ctx, "Tìm kiếm") {
            searchQuery = searchInput.text.toString().trim()
            page = 1
            loadStudents()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        searchRow.addView(UiKit.outlineBtn(ctx, "Quét QR") {
            host.launchQrScanner { qr ->
                searchQuery = qr
                page = 1
                loadStudents()
            }
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        if (searchQuery.isNotBlank() || selectedDept.isNotBlank() || selectedCohort.isNotBlank() || selectedHasRfid.isNotBlank()) {
            searchRow.addView(UiKit.dangerBtn(ctx, "Xóa lọc") {
                searchQuery = ""
                selectedDept = ""
                selectedCohort = ""
                selectedHasRfid = ""
                page = 1
                loadStudents()
            })
        }
        headerCard.addView(searchRow)
        headerCard.addView(UiKit.spacer(ctx, 8))

        // Filter row (Unit / Cohort / RFID)
        val filterScroll = HorizontalScrollView(ctx).apply { isHorizontalScrollBarEnabled = false }
        val filterRow = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }

        val deptLbl = if (selectedDept.isBlank()) "Đơn vị: Tất cả" else "Đơn vị: ${selectedDept.take(18)}"
        filterRow.addView(UiKit.outlineBtn(ctx, deptLbl) {
            val opts = (listOf("Tất cả đơn vị") + departments).toTypedArray()
            UiKit.dialogBuilder(ctx)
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

        val cohortLbl = if (selectedCohort.isBlank()) "Khóa: Tất cả" else "Khóa: $selectedCohort"
        filterRow.addView(UiKit.outlineBtn(ctx, cohortLbl) {
            val opts = (listOf("Tất cả khóa") + cohorts).toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Lọc theo khóa")
                .setItems(opts) { _, idx ->
                    selectedCohort = if (idx == 0) "" else cohorts[idx - 1]
                    page = 1
                    loadStudents()
                }
                .show()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })

        val rfidLbl = when (selectedHasRfid) {
            "true" -> "Thẻ: Đã có"
            "false" -> "Thẻ: Chưa có"
            else -> "Thẻ: Tất cả"
        }
        filterRow.addView(UiKit.outlineBtn(ctx, rfidLbl) {
            val labels = arrayOf("Tất cả", "Đã gắn thẻ RFID", "Chưa gắn thẻ RFID")
            val values = arrayOf("", "true", "false")
            UiKit.dialogBuilder(ctx)
                .setTitle("Lọc theo trạng thái thẻ")
                .setItems(labels) { _, idx ->
                    selectedHasRfid = values[idx]
                    page = 1
                    loadStudents()
                }
                .show()
        })

        filterScroll.addView(filterRow)
        headerCard.addView(filterScroll)
        rootContainer.addView(headerCard)

        rootContainer.addView(UiKit.mutedText(ctx, "Tổng cộng: %,d sinh viên • Trang $page / $totalPages".format(totalCount)))
        rootContainer.addView(UiKit.spacer(ctx, 8))

        if (items.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Không tìm thấy sinh viên phù hợp."))
            rootContainer.addView(empty)
            return
        }

        for (st in items) {
            val c = UiKit.card(ctx, 12)
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, st.optStr("fullName", "—"), 14f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val hasRfid = st.optStr("rfid").isNotBlank()
            row.addView(
                UiKit.badge(
                    ctx,
                    if (hasRfid) "Có thẻ" else "Chưa thẻ",
                    if (hasRfid) UiKit.EMERALD_BG else UiKit.SLATE_100,
                    if (hasRfid) UiKit.EMERALD else UiKit.SLATE_500
                )
            )
            c.addView(row)
            val mssv = st.optStr("studentNo")
            val dept = st.optStr("department").ifBlank { "Chưa rõ đơn vị" }
            val cohort = st.optStr("cohort")
            val volDays = st.optDouble("totalVolunteerDays", 0.0)
            c.addView(UiKit.mutedText(ctx, "$mssv • $dept"))
            val meta = buildString {
                if (cohort.isNotBlank()) append("Khóa: $cohort")
                if (volDays > 0.0) {
                    if (isNotEmpty()) append(" • ")
                    append("$volDays ngày TN")
                }
            }
            if (meta.isNotBlank()) c.addView(UiKit.mutedText(ctx, meta, 11.5f))
            c.setOnClickListener {
                detailTab = "INFO"
                openStudentDetail(mssv)
            }
            rootContainer.addView(c)
        }

        if (totalPages > 1) {
            val pager = UiKit.hRow(ctx)
            pager.addView(UiKit.outlineBtn(ctx, "← Trang trước") {
                if (page > 1) {
                    page--
                    loadStudents()
                }
            })
            pager.addView(UiKit.mutedText(ctx, "$page / $totalPages").apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                textAlignment = View.TEXT_ALIGNMENT_CENTER
            })
            pager.addView(UiKit.outlineBtn(ctx, "Trang sau →") {
                if (page < totalPages) {
                    page++
                    loadStudents()
                }
            })
            rootContainer.addView(pager)
        }
    }

    private fun openStudentDetail(studentNo: String) {
        detailStudentNo = studentNo
        swipe.isRefreshing = true
        val enc = Uri.encode(studentNo)
        host.api.runAsync {
            val res = host.api.get("/students/$enc")
            val photoBytes = host.api.getBytes("/students/photo/$enc")
            // Decode 3x4 bitmap on background thread (never UI thread!)
            val decodedBmp = if (photoBytes != null && photoBytes.isNotEmpty()) {
                try {
                    BitmapFactory.decodeByteArray(photoBytes, 0, photoBytes.size)
                } catch (_: Exception) {
                    null
                }
            } else null
            val rfidRes = host.api.get("/students/$enc/rfid-history")
            val attRes = host.api.get("/students/$enc/attendance")
            val volRes = host.api.get("/students/$enc/volunteer")

            host.runOnUiAlive {
                if (destroyed || detailStudentNo != studentNo) return@runOnUiAlive
                swipe.isRefreshing = false
                if (!res.ok) {
                    UiKit.toast(ctx, res.message)
                    closeDetail()
                    return@runOnUiAlive
                }
                detailStudent = res.json.optJSONObject("data")
                detailPhotoBmp = decodedBmp
                detailRfidLogs = toObjList(rfidRes.json.optJSONArray("data"))
                detailAttLogs = toObjList(attRes.json.optJSONArray("data"))
                detailVolLogs = toObjList(volRes.json.optJSONArray("data"))
                renderDetailView()
            }
        }
    }

    private fun toObjList(arr: JSONArray?): List<JSONObject> {
        if (arr == null) return emptyList()
        return (0 until arr.length()).map { arr.getJSONObject(it) }
    }

    private fun renderDetailView() {
        val st = detailStudent ?: return
        val studentNo = st.optStr("studentNo")
        val canEdit = host.api.session?.canManageStudents == true

        host.setNfcHandler(null)
        rootContainer.removeAllViews()

        val backRow = UiKit.hRow(ctx)
        backRow.addView(UiKit.outlineBtn(ctx, "← Danh sách sinh viên") { closeDetail() })
        rootContainer.addView(backRow)
        rootContainer.addView(UiKit.spacer(ctx, 8))

        // Summary Header Card with clickable 3x4 photo
        val headCard = UiKit.card(ctx)
        val header = UiKit.hRow(ctx, Gravity.CENTER_VERTICAL)
        val bmp = detailPhotoBmp
        if (bmp != null) {
            val iv = ImageView(ctx).apply {
                setImageBitmap(bmp)
                scaleType = ImageView.ScaleType.CENTER_CROP
                background = UiKit.roundedBg(UiKit.SLATE_100, 8, ctx, UiKit.SLATE_200, 1)
                layoutParams = LinearLayout.LayoutParams(UiKit.dp(ctx, 72), UiKit.dp(ctx, 96)).apply {
                    marginEnd = UiKit.dp(ctx, 12)
                }
                setOnClickListener { showZoomPhotoDialog(st.optStr("fullName"), bmp) }
            }
            header.addView(iv)
        }
        val infoCol = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        infoCol.addView(UiKit.titleText(ctx, st.optStr("fullName", "—"), 16f, UiKit.ACCENT_TEXT))
        infoCol.addView(UiKit.bodyText(ctx, "MSSV: $studentNo"))
        infoCol.addView(UiKit.mutedText(ctx, "Đơn vị: ${st.optStr("department").ifBlank { "—" }}"))
        infoCol.addView(UiKit.mutedText(ctx, "Khóa: ${st.optStr("cohort").ifBlank { "—" }} • ${st.optDouble("totalVolunteerDays", 0.0)} ngày TN"))
        val rfidStr = st.optStr("rfid")
        infoCol.addView(UiKit.mutedText(ctx, "RFID: ${rfidStr.ifBlank { "Chưa gán" }}"))
        if (bmp != null) {
            infoCol.addView(UiKit.mutedText(ctx, "Chạm ảnh để phóng to", 10.5f))
        }
        header.addView(infoCol)
        headCard.addView(header)
        rootContainer.addView(headCard)

        // 4-Tab Bar inside HorizontalScrollView
        val tabScroll = HorizontalScrollView(ctx).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = UiKit.dp(ctx, 10)
            }
        }
        val tabBar = LinearLayout(ctx).apply { orientation = LinearLayout.HORIZONTAL }
        val tabs = listOf(
            "INFO" to "Thông tin",
            "RFID" to "Lịch sử thẻ (${detailRfidLogs.size})",
            "ATTENDANCE" to "Điểm danh (${detailAttLogs.size})",
            "VOLUNTEER" to "Tình nguyện (${detailVolLogs.size})",
        )
        for ((k, lbl) in tabs) {
            val b = if (detailTab == k) {
                UiKit.primaryBtn(ctx, lbl) { detailTab = k; renderDetailView() }
            } else {
                UiKit.outlineBtn(ctx, lbl) { detailTab = k; renderDetailView() }
            }
            b.textSize = 12f
            b.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
            tabBar.addView(b)
        }
        tabScroll.addView(tabBar)
        rootContainer.addView(tabScroll)

        when (detailTab) {
            "INFO" -> renderDetailInfoTab(st, canEdit)
            "RFID" -> renderDetailRfidTab()
            "ATTENDANCE" -> renderDetailAttendanceTab()
            "VOLUNTEER" -> renderDetailVolunteerTab(st)
        }
    }

    private fun showZoomPhotoDialog(title: String, bmp: Bitmap) {
        val iv = ImageView(ctx).apply {
            setImageBitmap(bmp)
            adjustViewBounds = true
            scaleType = ImageView.ScaleType.FIT_CENTER
            val p = UiKit.dp(ctx, 12)
            setPadding(p, p, p, p)
        }
        UiKit.dialogBuilder(ctx)
            .setTitle("Ảnh thẻ: $title")
            .setView(iv)
            .setNegativeButton("Đóng", null)
            .show()
    }

    private fun renderDetailInfoTab(st: JSONObject, canEdit: Boolean) {
        val studentNo = st.optStr("studentNo")
        val c = UiKit.card(ctx)
        c.addView(UiKit.titleText(ctx, "Hồ sơ sinh viên", 14.5f))
        c.addView(UiKit.spacer(ctx, 8))

        val fullNameIn = UiKit.input(ctx, "Họ và tên", st.optStr("fullName")).apply { isEnabled = canEdit }
        val deptIn = UiKit.input(ctx, "Đơn vị", st.optStr("department")).apply { isEnabled = canEdit }
        val cohortIn = UiKit.input(ctx, "Khóa", st.optStr("cohort")).apply { isEnabled = canEdit }
        val rawDob = st.optStr("dob")
        var pickedDobIso = UiKit.normalizeToIsoDate(rawDob)
        var dobTouched = false
        var pickedGender = st.optStr("gender")
        var pickedEthnicity = st.optStr("ethnicity")
        val cccdIn = UiKit.input(ctx, "CCCD", st.optStr("cccd")).apply { isEnabled = canEdit }
        val phoneIn = UiKit.input(ctx, "Số điện thoại", st.optStr("phone"), InputType.TYPE_CLASS_PHONE).apply { isEnabled = canEdit }

        c.addView(UiKit.mutedText(ctx, "Họ và tên")); c.addView(fullNameIn)
        c.addView(UiKit.mutedText(ctx, "Đơn vị")); c.addView(deptIn)
        c.addView(UiKit.mutedText(ctx, "Khóa")); c.addView(cohortIn)

        if (canEdit) {
            c.addView(UiKit.datePickerField(ctx, "Ngày sinh", pickedDobIso, allowClear = true) {
                pickedDobIso = it
                dobTouched = true
            })
            if (rawDob.isNotBlank() && pickedDobIso.isBlank()) {
                c.addView(UiKit.mutedText(ctx, "Ngày sinh hiện lưu: $rawDob (giữ nguyên nếu không chọn lại)", 11f))
            }
        } else {
            c.addView(UiKit.bodyText(ctx, "Ngày sinh: ${rawDob.ifBlank { "—" }}"))
            c.addView(UiKit.spacer(ctx, 6))
        }

        val genderPickerBtn = UiKit.outlineBtn(ctx, "Giới tính: ${pickedGender.ifBlank { "Chưa chọn" }}") {}
        genderPickerBtn.isEnabled = canEdit
        genderPickerBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = UiKit.dp(ctx, 8)
        }
        genderPickerBtn.setOnClickListener {
            val opts = arrayOf("Nam", "Nữ", "Chưa chọn")
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn giới tính")
                .setItems(opts) { _, idx ->
                    pickedGender = if (idx == 2) "" else opts[idx]
                    genderPickerBtn.text = "Giới tính: ${pickedGender.ifBlank { "Chưa chọn" }}"
                }
                .show()
        }
        c.addView(genderPickerBtn)

        val ethPickerBtn = UiKit.outlineBtn(ctx, "Dân tộc: ${pickedEthnicity.ifBlank { "Chưa chọn" }}") {}
        ethPickerBtn.isEnabled = canEdit
        ethPickerBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            bottomMargin = UiKit.dp(ctx, 8)
        }
        ethPickerBtn.setOnClickListener {
            val opts = (listOf("Chưa chọn") + UiKit.VN_ETHNICITIES).toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Chọn dân tộc")
                .setItems(opts) { _, idx ->
                    pickedEthnicity = if (idx == 0) "" else UiKit.VN_ETHNICITIES[idx - 1]
                    ethPickerBtn.text = "Dân tộc: ${pickedEthnicity.ifBlank { "Chưa chọn" }}"
                }
                .show()
        }
        c.addView(ethPickerBtn)

        c.addView(UiKit.mutedText(ctx, "CCCD")); c.addView(cccdIn)
        c.addView(UiKit.mutedText(ctx, "Số điện thoại")); c.addView(phoneIn)
        c.addView(UiKit.mutedText(ctx, "Mã QR / Barcode (chỉ xem): ${st.optStr("qrBarcode").ifBlank { "—" }}"))
        c.addView(UiKit.mutedText(ctx, "Số thẻ (chỉ xem): ${st.optStr("cardNumber").ifBlank { "—" }}"))
        c.addView(UiKit.mutedText(ctx, "Ngày cấp thẻ (chỉ xem): ${st.optStr("cardIssuedDate").ifBlank { "—" }}"))

        if (canEdit) {
            c.addView(UiKit.spacer(ctx, 10))
            c.addView(UiKit.primaryBtn(ctx, "Lưu thông tin hồ sơ") {
                val fn = fullNameIn.text.toString().trim()
                if (fn.isEmpty()) {
                    UiKit.toast(ctx, "Họ và tên không được để trống")
                    return@primaryBtn
                }
                val payload = JSONObject()
                    .put("fullName", fn)
                    .put("department", deptIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("cohort", cohortIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("gender", pickedGender.ifEmpty { JSONObject.NULL })
                    .put("ethnicity", pickedEthnicity.ifEmpty { JSONObject.NULL })
                    .put("cccd", cccdIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                    .put("phone", phoneIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                if (dobTouched) {
                    payload.put("dob", if (pickedDobIso.isNotBlank()) UiKit.isoToDobVN(pickedDobIso) else JSONObject.NULL)
                }
                host.api.runAsync {
                    val r = host.api.patch("/students/${Uri.encode(studentNo)}", payload)
                    host.runOnUiAlive {
                        if (destroyed) return@runOnUiAlive
                        UiKit.toast(ctx, r.message)
                        if (r.ok) {
                            loadStudents()
                            openStudentDetail(studentNo)
                        }
                    }
                }
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            })
        }
        rootContainer.addView(c)

        // RFID Card Management
        val rfidCard = UiKit.card(ctx)
        rfidCard.addView(UiKit.titleText(ctx, "Thẻ NFC / RFID", 14f))
        val curRfid = st.optStr("rfid")
        if (canEdit) {
            rfidCard.addView(UiKit.mutedText(ctx, "Chạm thẻ NFC vào mặt lưng điện thoại để điền tự động UID."))
            rfidCard.addView(UiKit.spacer(ctx, 6))
            val rfidIn = UiKit.input(ctx, "Chạm thẻ NFC hoặc nhập UID thẻ...", curRfid)
            rfidCard.addView(rfidIn)
            host.setNfcHandler { uid ->
                if (destroyed) return@setNfcHandler
                rfidIn.setText(uid)
                host.vibrate(true)
                UiKit.toast(ctx, "Đã đọc UID thẻ: $uid")
            }
            val rfidRow = UiKit.hRow(ctx)
            rfidRow.addView(UiKit.primaryBtn(ctx, "Lưu thẻ RFID") {
                val uid = rfidIn.text.toString().trim()
                if (uid.isEmpty()) {
                    UiKit.toast(ctx, "Vui lòng nhập hoặc chạm thẻ RFID")
                    return@primaryBtn
                }
                host.api.runAsync {
                    val r = host.api.patch("/students/${Uri.encode(studentNo)}/rfid", JSONObject().put("rfid", uid))
                    host.runOnUiAlive {
                        if (destroyed) return@runOnUiAlive
                        UiKit.toast(ctx, r.message)
                        if (r.ok) {
                            loadStudents()
                            openStudentDetail(studentNo)
                        }
                    }
                }
            }.apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
            if (curRfid.isNotBlank()) {
                rfidRow.addView(UiKit.dangerBtn(ctx, "Gỡ thẻ") {
                    UiKit.confirm(ctx, "Gỡ thẻ RFID", "Bạn chắc chắn muốn gỡ liên kết thẻ $curRfid khỏi sinh viên ${st.optStr("fullName")}?") {
                        host.api.runAsync {
                            val r = host.api.delete("/students/${Uri.encode(studentNo)}/rfid")
                            host.runOnUiAlive {
                                if (destroyed) return@runOnUiAlive
                                UiKit.toast(ctx, r.message)
                                if (r.ok) {
                                    loadStudents()
                                    openStudentDetail(studentNo)
                                }
                            }
                        }
                    }
                })
            }
            rfidCard.addView(rfidRow)
        } else {
            rfidCard.addView(UiKit.bodyText(ctx, "UID hiện tại: ${curRfid.ifBlank { "Chưa gắn thẻ" }}"))
        }
        rootContainer.addView(rfidCard)
    }

    private fun renderDetailRfidTab() {
        if (detailRfidLogs.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Sinh viên chưa có lịch sử cập nhật thẻ RFID."))
            rootContainer.addView(empty)
            return
        }
        for (log in detailRfidLogs) {
            val c = UiKit.card(ctx, 12)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.badge(ctx, UiKit.vnStatus(log.optStr("updateType")), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
            top.addView(UiKit.mutedText(ctx, "  ${UiKit.formatDateTimeVN(log.optStr("createdAt"))}", 11.5f))
            c.addView(top)
            c.addView(UiKit.spacer(ctx, 4))
            val oldUid = log.optStr("oldRfid").ifBlank { "—" }
            val newUid = log.optStr("newRfid").ifBlank { "—" }
            c.addView(UiKit.bodyText(ctx, "Cũ: $oldUid  →  Mới: $newUid", 12.5f))
            val admName = log.optJSONObject("admin")?.optStr("fullName")
            val devName = log.optJSONObject("device")?.optStr("name")
            val reason = log.optStr("reason")
            val meta = listOfNotNull(
                UiKit.vnStatus(log.optStr("source")).takeIf { it != "—" },
                admName?.takeIf { it.isNotBlank() }?.let { "QT: $it" },
                devName?.takeIf { it.isNotBlank() }?.let { "TB: $it" },
                reason.takeIf { it.isNotBlank() }
            ).joinToString(" • ")
            if (meta.isNotBlank()) c.addView(UiKit.mutedText(ctx, meta, 11.5f))
            rootContainer.addView(c)
        }
    }

    private fun renderDetailAttendanceTab() {
        if (detailAttLogs.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Sinh viên chưa có lịch sử điểm danh."))
            rootContainer.addView(empty)
            return
        }
        for (a in detailAttLogs) {
            val c = UiKit.card(ctx, 12)
            val sessName = a.optJSONObject("session")?.optStr("name").orEmpty().ifBlank { "Buổi điểm danh" }
            val roundName = a.optJSONObject("round")?.optStr("roundName").orEmpty()
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, sessName, 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            top.addView(UiKit.badge(ctx, UiKit.vnStatus(a.optStr("scanType")), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
            c.addView(top)
            c.addView(UiKit.mutedText(ctx, listOf(roundName, UiKit.formatDateTimeVN(a.optStr("attendanceTime"))).filter { it.isNotBlank() }.joinToString(" • "), 12f))
            rootContainer.addView(c)
        }
    }

    private fun renderDetailVolunteerTab(st: JSONObject) {
        val summary = UiKit.card(ctx, 12)
        summary.addView(UiKit.titleText(ctx, "Tổng cộng: ${st.optDouble("totalVolunteerDays", 0.0)} ngày tình nguyện (${detailVolLogs.size} bản ghi)", 14f, UiKit.EMERALD))
        rootContainer.addView(summary)

        if (detailVolLogs.isEmpty()) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Sinh viên chưa có bản ghi ngày tình nguyện nào."))
            rootContainer.addView(empty)
            return
        }
        for (v in detailVolLogs) {
            val c = UiKit.card(ctx, 12)
            val top = UiKit.hRow(ctx)
            top.addView(UiKit.titleText(ctx, v.optStr("activityName", "—"), 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            val stCode = v.optStr("status", "APPROVED")
            top.addView(
                UiKit.badge(
                    ctx,
                    "+${v.optDouble("volunteerDays", 0.0)} ngày",
                    if (stCode == "APPROVED") UiKit.EMERALD_BG else UiKit.ROSE_BG,
                    if (stCode == "APPROVED") UiKit.EMERALD else UiKit.ROSE
                )
            )
            c.addView(top)
            c.addView(UiKit.mutedText(ctx, "${UiKit.formatDateVN(v.optStr("activityDate"))} • ${UiKit.vnStatus(stCode)} • ${UiKit.vnStatus(v.optStr("source"))}", 11.5f))
            rootContainer.addView(c)
        }
    }

    private fun showCreateStudentDialog() {
        val mssvIn = UiKit.input(ctx, "MSSV *")
        val nameIn = UiKit.input(ctx, "Họ và tên *")
        val deptIn = UiKit.input(ctx, "Đơn vị / Khoa")
        val cohortIn = UiKit.input(ctx, "Khóa (VD: K50)")
        var pickedDobIso = ""
        var pickedGender = ""
        var pickedEthnicity = "Kinh"
        val cccdIn = UiKit.input(ctx, "CCCD (tùy chọn)")
        val phoneIn = UiKit.input(ctx, "Số điện thoại (tùy chọn)", "", InputType.TYPE_CLASS_PHONE)
        val rfidIn = UiKit.input(ctx, "UID RFID (tùy chọn — chạm thẻ NFC để điền)")

        val scroll = ScrollView(ctx)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn)
            addView(nameIn)
            if (departments.isNotEmpty()) {
                addView(UiKit.outlineBtn(ctx, "Chọn nhanh Đơn vị...") {
                    UiKit.dialogBuilder(ctx)
                        .setTitle("Chọn đơn vị")
                        .setItems(departments.toTypedArray()) { _, idx -> deptIn.setText(departments[idx]) }
                        .show()
                }.apply {
                    layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 6) }
                })
            }
            addView(deptIn)
            addView(cohortIn)
            addView(UiKit.datePickerField(ctx, "Ngày sinh", "", allowClear = true) { pickedDobIso = it })

            val gBtn = UiKit.outlineBtn(ctx, "Giới tính: Chưa chọn") {}
            gBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }
            gBtn.setOnClickListener {
                val opts = arrayOf("Nam", "Nữ", "Chưa chọn")
                UiKit.dialogBuilder(ctx)
                    .setTitle("Chọn giới tính")
                    .setItems(opts) { _, idx ->
                        pickedGender = if (idx == 2) "" else opts[idx]
                        gBtn.text = "Giới tính: ${pickedGender.ifBlank { "Chưa chọn" }}"
                    }
                    .show()
            }
            addView(gBtn)

            val eBtn = UiKit.outlineBtn(ctx, "Dân tộc: Kinh") {}
            eBtn.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = UiKit.dp(ctx, 8) }
            eBtn.setOnClickListener {
                val opts = UiKit.VN_ETHNICITIES.toTypedArray()
                UiKit.dialogBuilder(ctx)
                    .setTitle("Chọn dân tộc")
                    .setItems(opts) { _, idx ->
                        pickedEthnicity = opts[idx]
                        eBtn.text = "Dân tộc: $pickedEthnicity"
                    }
                    .show()
            }
            addView(eBtn)

            addView(cccdIn)
            addView(phoneIn)
            addView(rfidIn)
        }
        scroll.addView(box)

        host.setNfcHandler { uid ->
            rfidIn.setText(uid)
            host.vibrate(true)
            UiKit.toast(ctx, "Đã đọc UID thẻ: $uid")
        }

        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Thêm sinh viên mới")
            .setView(scroll)
            .setPositiveButton("Tạo mới", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.setOnDismissListener { host.setNfcHandler(null) }
        dlg.show()

        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val mssv = mssvIn.text.toString().trim()
            val fullName = nameIn.text.toString().trim()
            if (mssv.length < 2 || fullName.isEmpty()) {
                UiKit.toast(ctx, "Vui lòng nhập đầy đủ MSSV và Họ tên")
                return@setOnClickListener
            }
            val body = JSONObject()
                .put("studentNo", mssv)
                .put("fullName", fullName)
                .put("department", deptIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("cohort", cohortIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("dob", if (pickedDobIso.isNotBlank()) UiKit.isoToDobVN(pickedDobIso) else JSONObject.NULL)
                .put("gender", pickedGender.ifEmpty { JSONObject.NULL })
                .put("ethnicity", pickedEthnicity.ifEmpty { JSONObject.NULL })
                .put("cccd", cccdIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("phone", phoneIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                .put("rfid", rfidIn.text.toString().trim().ifEmpty { JSONObject.NULL })
            host.api.runAsync {
                val r = host.api.post("/students", body)
                host.runOnUiAlive {
                    if (destroyed) return@runOnUiAlive
                    UiKit.toast(ctx, r.message)
                    if (r.ok) {
                        dlg.dismiss()
                        loadStudents()
                    }
                }
            }
        }
    }
}

class RfidHistoryScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var listBox: LinearLayout
    private lateinit var typeBtn: android.widget.Button
    private var searchQuery = ""
    private var selectedType = ""
    private var page = 1
    private var totalPages = 1
    private var totalCount = 0

    private val updateTypes = listOf(
        "" to "Tất cả loại",
        "AUTO_REGISTER" to UiKit.vnStatus("AUTO_REGISTER"),
        "AUTO_REPLACE" to UiKit.vnStatus("AUTO_REPLACE"),
        "ADMIN_UPDATE" to UiKit.vnStatus("ADMIN_UPDATE"),
        "ADMIN_REPLACE" to UiKit.vnStatus("ADMIN_REPLACE"),
        "ADMIN_REMOVE" to UiKit.vnStatus("ADMIN_REMOVE"),
        "ADMIN_RESTORE" to UiKit.vnStatus("ADMIN_RESTORE"),
        "EXCEL_IMPORT" to UiKit.vnStatus("EXCEL_IMPORT"),
        "GOOGLE_SHEETS_IMPORT" to UiKit.vnStatus("GOOGLE_SHEETS_IMPORT"),
    )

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
        top.addView(UiKit.titleText(ctx, "Lịch sử cập nhật thẻ", 16.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        top.addView(UiKit.outlineBtn(ctx, "Excel") {
            UiKit.downloadAndShareExcel(host, "/rfid/history/export", "lich-su-cap-nhat-rfid.xlsx")
        })
        headerCard.addView(top)
        headerCard.addView(UiKit.spacer(ctx, 8))

        val searchIn = UiKit.input(ctx, "Tìm MSSV, họ tên, UID thẻ cũ / mới...")
        headerCard.addView(searchIn)

        val btnRow = UiKit.hRow(ctx)
        btnRow.addView(UiKit.primaryBtn(ctx, "Tìm kiếm") {
            searchQuery = searchIn.text.toString().trim()
            page = 1
            load()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { marginEnd = UiKit.dp(ctx, 6) }
        })
        typeBtn = UiKit.outlineBtn(ctx, "Loại: Tất cả") {
            val labels = updateTypes.map { it.second }.toTypedArray()
            UiKit.dialogBuilder(ctx)
                .setTitle("Lọc theo loại cập nhật")
                .setItems(labels) { _, idx ->
                    selectedType = updateTypes[idx].first
                    typeBtn.text = if (selectedType.isBlank()) "Loại: Tất cả" else updateTypes[idx].second
                    page = 1
                    load()
                }
                .show()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { marginEnd = UiKit.dp(ctx, 6) }
        }
        btnRow.addView(typeBtn)
        btnRow.addView(UiKit.dangerBtn(ctx, "Xóa") {
            searchIn.setText("")
            searchQuery = ""
            selectedType = ""
            typeBtn.text = "Loại: Tất cả"
            page = 1
            load()
        })
        headerCard.addView(btnRow)
        root.addView(headerCard)

        listBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(listBox)

        scroll.addView(root)
        swipe.addView(scroll)
        swipe.setOnRefreshListener { load() }
        load()
        return swipe
    }

    private fun load() {
        swipe.isRefreshing = true
        val q = URLEncoder.encode(searchQuery, "UTF-8")
        val t = URLEncoder.encode(selectedType, "UTF-8")
        val path = "/rfid/history?page=$page&limit=25&search=$q${if (selectedType.isNotBlank()) "&updateType=$t" else ""}"
        host.api.runAsync {
            val res = host.api.get(path)
            host.runOnUiAlive {
                swipe.isRefreshing = false
                listBox.removeAllViews()
                if (!res.ok) {
                    val err = UiKit.card(ctx)
                    err.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    listBox.addView(err)
                    return@runOnUiAlive
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val pg = res.json.optJSONObject("pagination")
                totalCount = pg?.optInt("total", arr.length()) ?: arr.length()
                totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)

                listBox.addView(UiKit.mutedText(ctx, "Tổng cộng: %,d lượt cập nhật • Trang $page / $totalPages".format(totalCount)))
                listBox.addView(UiKit.spacer(ctx, 8))

                if (arr.length() == 0) {
                    val empty = UiKit.card(ctx)
                    empty.addView(UiKit.mutedText(ctx, "Không có lịch sử cập nhật thẻ phù hợp."))
                    listBox.addView(empty)
                    return@runOnUiAlive
                }

                for (i in 0 until arr.length()) {
                    val row = arr.getJSONObject(i)
                    val stu = row.optJSONObject("student")
                    val c = UiKit.card(ctx, 12)
                    val top = UiKit.hRow(ctx)
                    val name = stu?.optStr("fullName").orEmpty().ifBlank { row.optStr("studentNo", "—") }
                    top.addView(UiKit.titleText(ctx, name, 13.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    val updType = row.optStr("updateType")
                    top.addView(UiKit.badge(ctx, UiKit.vnStatus(updType), UiKit.SKY_BG, UiKit.ACCENT_TEXT))
                    c.addView(top)
                    val mssv = row.optStr("studentNo").ifBlank { stu?.optStr("studentNo").orEmpty().ifBlank { "—" } }
                    val dept = stu?.optStr("department").orEmpty()
                    c.addView(
                        UiKit.mutedText(
                            ctx,
                            "MSSV: $mssv${if (dept.isNotBlank()) " • $dept" else ""} • ${UiKit.formatDateTimeVN(row.optStr("createdAt"))}",
                            11.5f
                        )
                    )
                    val oldRfid = row.optStr("oldRfid").ifBlank { "—" }
                    val newRfid = row.optStr("newRfid").ifBlank { "—" }
                    c.addView(UiKit.bodyText(ctx, "Thẻ cũ: $oldRfid  →  Mới: $newRfid", 12.5f))
                    val reason = row.optStr("reason")
                    if (reason.isNotBlank()) {
                        c.addView(UiKit.mutedText(ctx, "Ghi chú: $reason", 11.5f))
                    }
                    listBox.addView(c)
                }

                if (totalPages > 1) {
                    val pager = UiKit.hRow(ctx)
                    pager.addView(UiKit.outlineBtn(ctx, "← Trước") {
                        if (page > 1) {
                            page--
                            load()
                        }
                    })
                    pager.addView(UiKit.mutedText(ctx, "$page / $totalPages").apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        textAlignment = View.TEXT_ALIGNMENT_CENTER
                    })
                    pager.addView(UiKit.outlineBtn(ctx, "Sau →") {
                        if (page < totalPages) {
                            page++
                            load()
                        }
                    })
                    listBox.addView(pager)
                }
            }
        }
    }
}
