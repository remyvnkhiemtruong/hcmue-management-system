package vn.edu.hcmue.attendance

import android.text.InputType
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ScrollView
import androidx.appcompat.app.AlertDialog
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

class VolunteerResultsScreen(private val host: AppHost) : FeatureScreen {
    private val ctx get() = host.activity
    private lateinit var swipe: SwipeRefreshLayout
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

        val header = UiKit.card(ctx)
        val top = UiKit.hRow(ctx)
        top.addView(UiKit.titleText(ctx, "Kết quả & Ngày tình nguyện", 16f).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        if (host.api.session?.isRealAdmin == true) {
            top.addView(UiKit.primaryBtn(ctx, "+ Cộng ngày") { showAddRecordDialog() })
        }
        header.addView(top)
        header.addView(UiKit.spacer(ctx, 8))
        val searchIn = UiKit.input(ctx, "Tìm theo MSSV, họ tên, tên hoạt động...")
        header.addView(searchIn)
        header.addView(UiKit.primaryBtn(ctx, "Tra cứu kết quả") {
            searchQuery = searchIn.text.toString().trim()
            page = 1
            load()
        })
        root.addView(header)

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
        host.api.runAsync {
            val res = host.api.get("/volunteer/records?page=$page&limit=25&search=$q")
            host.api.onUi {
                swipe.isRefreshing = false
                listBox.removeAllViews()
                if (!res.ok) {
                    listBox.addView(UiKit.bodyText(ctx, res.message, color = UiKit.ROSE))
                    return@onUi
                }
                val arr = res.json.optJSONArray("data") ?: JSONArray()
                val pg = res.json.optJSONObject("pagination")
                val total = pg?.optInt("total", arr.length()) ?: arr.length()
                val totalPages = maxOf(1, pg?.optInt("totalPages", 1) ?: 1)

                listBox.addView(UiKit.mutedText(ctx, "Tìm thấy %,d bản ghi • Trang $page / $totalPages".format(total)))
                listBox.addView(UiKit.spacer(ctx, 8))

                for (i in 0 until arr.length()) {
                    val r = arr.getJSONObject(i)
                    val stu = r.optJSONObject("student")
                    val c = UiKit.card(ctx, 12)
                    val row = UiKit.hRow(ctx)
                    row.addView(UiKit.titleText(ctx, stu?.optString("fullName") ?: "—", 13.5f).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    row.addView(UiKit.badge(ctx, "+${r.optDouble("volunteerDays", 0.0)} ngày", UiKit.EMERALD_BG, UiKit.EMERALD))
                    c.addView(row)
                    c.addView(UiKit.mutedText(ctx, "${stu?.optString("studentNo") ?: "—"} • ${stu?.optString("department") ?: "—"}"))
                    c.addView(UiKit.bodyText(ctx, r.optString("activityName"), 12.5f))
                    val foot = UiKit.hRow(ctx)
                    foot.addView(UiKit.mutedText(ctx, UiKit.formatDateVN(r.optString("activityDate"))).apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                    })
                    if (host.api.session?.isRealAdmin == true) {
                        foot.addView(UiKit.dangerBtn(ctx, "Xóa") {
                            UiKit.confirm(ctx, "Xóa bản ghi", "Xóa kết quả tình nguyện này?") {
                                host.api.runAsync {
                                    val del = host.api.delete("/volunteer/records/${r.optString("id")}")
                                    host.api.onUi {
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
                    pager.addView(UiKit.outlineBtn(ctx, "← Trước") { if (page > 1) { page--; load() } })
                    pager.addView(UiKit.mutedText(ctx, "$page / $totalPages").apply {
                        layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
                        textAlignment = View.TEXT_ALIGNMENT_CENTER
                    })
                    pager.addView(UiKit.outlineBtn(ctx, "Sau →") { if (page < totalPages) { page++; load() } })
                    listBox.addView(pager)
                }
            }
        }
    }

    private fun showAddRecordDialog() {
        val mssvIn = UiKit.input(ctx, "MSSV *")
        val actIn = UiKit.input(ctx, "Tên hoạt động *")
        val daysIn = UiKit.input(ctx, "Số ngày tình nguyện", "1", InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL)
        val dateIn = UiKit.input(ctx, "Ngày hoạt động (YYYY-MM-DD)")
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(UiKit.dp(ctx, 18), UiKit.dp(ctx, 10), UiKit.dp(ctx, 18), 0)
            addView(mssvIn); addView(actIn); addView(daysIn); addView(dateIn)
        }
        AlertDialog.Builder(ctx)
            .setTitle("Ghi nhận ngày tình nguyện thủ công")
            .setView(box)
            .setPositiveButton("Lưu") { _, _ ->
                val body = JSONObject()
                    .put("studentNo", mssvIn.text.toString().trim())
                    .put("activityName", actIn.text.toString().trim())
                    .put("volunteerDays", daysIn.text.toString().toDoubleOrNull() ?: 1.0)
                    .put("activityDate", dateIn.text.toString().trim().ifEmpty { JSONObject.NULL })
                host.api.runAsync {
                    val r = host.api.post("/volunteer/records", body)
                    host.api.onUi {
                        UiKit.toast(ctx, r.message)
                        if (r.ok) load()
                    }
                }
            }
            .setNegativeButton("Hủy", null)
            .show()
    }
}
