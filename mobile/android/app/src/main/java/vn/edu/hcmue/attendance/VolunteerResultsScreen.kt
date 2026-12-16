package vn.edu.hcmue.attendance

import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

class VolunteerResultsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var statsBox: LinearLayout
    private lateinit var listBox: LinearLayout
    private var searchQuery = ""
    private var page = 1

    override fun buildView(): View {
        swipe = SwipeRefreshLayout(ctx)
        val scroll = ScrollView(ctx).apply { setBackgroundColor(UiKit.BG) }
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 14)
            setPadding(p, p, p, p)
        }

        val isRealAdmin = host.api.session?.isRealAdmin == true
        val header = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Kết quả & Ngày tình nguyện", 15.5f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (isRealAdmin) {
            top.addView(UiKit.outlineBtn(ctx, "Excel") {
                UiKit.downloadAndShareExcel(host, "/volunteer/export", "ket-qua-tinh-nguyen-hcmue.xlsx")
            }.apply {
                layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    marginEnd = UiKit.dp(ctx, 6)
                }
            })
            top.addView(UiKit.primaryBtn(ctx, "+ Cộng ngày") { showAddRecordDialog() })
        }
        header.addView(top)
        header.addView(UiKit.spacer(ctx, 8))
        val searchIn = UiKit.input(ctx, "Tìm theo MSSV, họ tên, tên hoạt động...")
        header.addView(searchIn)
        val btnRow = UiKit.hRow(ctx)
        btnRow.addView(UiKit.primaryBtn(ctx, "Tra cứu kết quả") {
            searchQuery = searchIn.text.toString().trim()
            page = 1
            load()
        }.apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6)
            }
        })
        btnRow.addView(UiKit.outlineBtn(ctx, "Xóa lọc") {
            searchIn.setText("")
            searchQuery = ""
            page = 1
            load()
        })
        header.addView(btnRow)
        root.addView(header)

        statsBox = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
        root.addView(statsBox)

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
        val canViewStats = host.api.session?.canManageVolunteer == true
        host.api.runAsync {
            val res = host.api.get("/volunteer/records?page=$page&limit=25&search=$q")
            val statsRes = if (canViewStats) host.api.get("/volunteer/statistics") else null
            host.runOnUiAlive {
                swipe.isRefreshing = false
                renderStats(statsRes)
                renderRecords(res)
            }
        }
    }

    private fun renderStats(statsRes: ApiResult?) {
        statsBox.removeAllViews()
        if (statsRes == null || !statsRes.ok) return
        val totalDays = statsRes.json.optDouble("totalVolunteerDays", 0.0)
        val totalRecs = statsRes.json.optInt("totalRecords", 0)
        val byDept = statsRes.json.optJSONArray("byDepartment") ?: JSONArray()

        val row = UiKit.hRow(ctx)
        val c1 = UiKit.card(ctx, 12).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = UiKit.dp(ctx, 6); bottomMargin = UiKit.dp(ctx, 8)
            }
            addView(UiKit.mutedText(ctx, "Tổng ngày tình nguyện", 11.5f))
            addView(UiKit.titleText(ctx, "%.1f".format(totalDays), 20f, UiKit.EMERALD))
            addView(UiKit.mutedText(ctx, "Toàn trường đã duyệt", 11f))
        }
        val c2 = UiKit.card(ctx, 12).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                bottomMargin = UiKit.dp(ctx, 8)
            }
            addView(UiKit.mutedText(ctx, "Tổng lượt cộng ngày", 11.5f))
            addView(UiKit.titleText(ctx, "%,d".format(totalRecs), 20f, UiKit.ACCENT_TEXT))
            addView(UiKit.mutedText(ctx, "${byDept.length()} đơn vị tham gia", 11f))
        }
        row.addView(c1)
        row.addView(c2)
        statsBox.addView(row)

        if (byDept.length() > 0) {
            val dCard = UiKit.card(ctx, 12)
            dCard.addView(UiKit.titleText(ctx, "Top đơn vị đóng góp ngày tình nguyện", 13.5f))
            dCard.addView(UiKit.spacer(ctx, 6))
            for (i in 0 until minOf(byDept.length(), 5)) {
                val item = byDept.getJSONObject(i)
                val r = UiKit.hRow(ctx)
                r.setPadding(0, UiKit.dp(ctx, 3), 0, UiKit.dp(ctx, 3))
                r.addView(UiKit.bodyText(ctx, "${i + 1}. ${item.optStr("department", "Chưa rõ")}", 12f).apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                })
                r.addView(UiKit.mutedText(ctx, "${item.optDouble("totalDays", 0.0)} ngày (${item.optInt("studentCount", 0)} SV)", 11.5f))
                dCard.addView(r)
            }
            statsBox.addView(dCard)
        }
    }

    private fun renderRecords(res: ApiResult) {
        listBox.removeAllViews()
        if (!res.ok) {
            val err = UiKit.card(ctx)
            err.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
            listBox.addView(err)
            return
        }
        val arr = res.json.optJSONArray("data") ?: JSONArray()
        val pg = res.json.optJSONObject("pagination")
        val total = pg?.optInt("total", arr.length()) ?: arr.length()
        val totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)

        listBox.addView(UiKit.mutedText(ctx, "Tìm thấy %,d bản ghi • Trang $page / $totalPages".format(total)))
        listBox.addView(UiKit.spacer(ctx, 8))

        if (arr.length() == 0) {
            val empty = UiKit.card(ctx)
            empty.addView(UiKit.mutedText(ctx, "Chưa có kết quả tình nguyện nào phù hợp."))
            listBox.addView(empty)
            return
        }

        val isRealAdmin = host.api.session?.isRealAdmin == true
        for (i in 0 until arr.length()) {
            val r = arr.getJSONObject(i)
            val stu = r.optJSONObject("student")
            val c = UiKit.card(ctx, 12)
            val row = UiKit.hRow(ctx)
            row.addView(UiKit.titleText(ctx, stu?.optStr("fullName").orEmpty().ifBlank { "—" }, 13.5f).apply {
                layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
            })
            row.addView(UiKit.badge(ctx, "+${r.optDouble("volunteerDays", 0.0)} ngày", UiKit.EMERALD_BG, UiKit.EMERALD))
            c.addView(row)
            c.addView(
                UiKit.mutedText(
                    ctx,
                    "${stu?.optStr("studentNo").orEmpty().ifBlank { "—" }} • ${stu?.optStr("department").orEmpty().ifBlank { "—" }}"
                )
            )
            c.addView(UiKit.bodyText(ctx, r.optStr("activityName", "—"), 12.5f))
            val foot = UiKit.hRow(ctx)
            foot.addView(
                UiKit.mutedText(ctx, "${UiKit.formatDateVN(r.optStr("activityDate"))} • ${UiKit.vnStatus(r.optStr("source"))}").apply {
                    layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                }
            )
            if (isRealAdmin) {
                foot.addView(UiKit.dangerBtn(ctx, "Xóa") {
                    UiKit.confirm(ctx, "Xóa bản ghi", "Xóa kết quả tình nguyện này?") {
                        host.api.runAsync {
                            val del = host.api.delete("/volunteer/records/${r.optStr("id")}")
                            host.runOnUiAlive {
                                UiKit.toast(ctx, del.message)
                                if (del.ok) load()
                            }
                        }
                    }
                })
            }
            c.addView(UiKit.spacer(ctx, 4))
            c.addView(foot)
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

    private fun showAddRecordDialog() {
        val mssvIn = UiKit.input(ctx, "MSSV *")
        val actIn = UiKit.input(ctx, "Tên hoạt động *")
        val daysIn = UiKit.input(ctx, "Số ngày tình nguyện *", "1", InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        var pickedDateIso = UiKit.todayIsoVN()
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn)
            addView(actIn)
            addView(daysIn)
            addView(UiKit.datePickerField(ctx, "Ngày hoạt động", pickedDateIso) { pickedDateIso = it })
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Ghi nhận ngày tình nguyện thủ công")
            .setView(box)
            .setPositiveButton("Lưu", null)
            .setNegativeButton("Hủy", null)
            .create()
        dlg.show()

        dlg.getButton(androidx.appcompat.app.AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val mssv = mssvIn.text.toString().trim()
            val actName = actIn.text.toString().trim()
            val days = daysIn.text.toString().trim().toDoubleOrNull()
            if (mssv.isEmpty() || actName.isEmpty() || days == null || days <= 0.0 || days > 365.0) {
                UiKit.toast(ctx, "Vui lòng nhập đầy đủ MSSV, tên hoạt động và số ngày hợp lệ")
                return@setOnClickListener
            }
            val body = JSONObject()
                .put("studentNo", mssv)
                .put("activityName", actName)
                .put("volunteerDays", days)
                .put("activityDate", pickedDateIso.ifEmpty { JSONObject.NULL })
            host.api.runAsync {
                val r = host.api.post("/volunteer/records", body)
                host.runOnUiAlive {
                    UiKit.toast(ctx, r.message)
                    if (r.ok) {
                        dlg.dismiss()
                        load()
                    }
                }
            }
        }
    }
}
