package vn.edu.hcmue.attendance

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.content.FileProvider
import java.io.File

class AppUpdater(private val host: AppHost) {
    private val ctx get() = host.activity

    fun checkForUpdate(silent: Boolean = false) {
        val currentVersion = host.api.appVersion
        host.api.runAsync {
            val res = host.api.get("/app-version")
            host.runOnUiAlive {
                if (!res.ok) {
                    if (!silent) UiKit.toast(ctx, "Không thể kiểm tra cập nhật: ${res.message}")
                    return@runOnUiAlive
                }
                val latest = res.json.optStr("latestVersion")
                val releaseDate = res.json.optStr("releaseDate")
                val notes = res.json.optStr("releaseNotes")
                val apkUrl = res.json.optJSONObject("downloads")?.optStr("android") ?: ""

                if (latest.isBlank() || compareSemver(latest, currentVersion) <= 0) {
                    if (!silent) UiKit.toast(ctx, "Bạn đang dùng phiên bản mới nhất (v$currentVersion)")
                    return@runOnUiAlive
                }
                if (apkUrl.isBlank()) {
                    if (!silent) UiKit.toast(ctx, "Có phiên bản mới v$latest nhưng chưa có tệp APK")
                    return@runOnUiAlive
                }

                val msg = buildString {
                    append("Phiên bản hiện tại: v$currentVersion\n")
                    append("Phiên bản mới: v$latest")
                    if (releaseDate.isNotBlank()) append(" (${UiKit.formatDateVN(releaseDate)})")
                    if (notes.isNotBlank()) {
                        append("\n\nNội dung cập nhật:\n$notes")
                    }
                }
                UiKit.dialogBuilder(ctx)
                    .setTitle("Có bản cập nhật mới v$latest")
                    .setMessage(msg)
                    .setPositiveButton("Cập nhật ngay") { _, _ -> startDownloadAndInstall(apkUrl, latest) }
                    .setNegativeButton("Để sau", null)
                    .show()
            }
        }
    }

    private fun startDownloadAndInstall(apkUrl: String, version: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.packageManager.canRequestPackageInstalls()) {
            UiKit.dialogBuilder(ctx)
                .setTitle("Cần cấp quyền cài đặt ứng dụng")
                .setMessage("Vui lòng bật cho phép cài đặt ứng dụng từ nguồn này cho HCMUE, sau đó bấm Kiểm tra cập nhật lại.")
                .setPositiveButton("Mở Cài đặt") { _, _ ->
                    try {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${ctx.packageName}")
                        )
                        ctx.startActivity(intent)
                    } catch (_: Exception) {
                        UiKit.toast(ctx, "Không thể mở trang cài đặt quyền")
                    }
                }
                .setNegativeButton("Đóng", null)
                .show()
            return
        }

        val pb = ProgressBar(ctx, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        val statusTv = UiKit.mutedText(ctx, "Đang tải bản cập nhật v$version (0%)...", 13f)
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(ctx, 20)
            setPadding(p, UiKit.dp(ctx, 14), p, UiKit.dp(ctx, 10))
            addView(statusTv)
            addView(UiKit.spacer(ctx, 10))
            addView(pb)
        }
        val dlg = UiKit.dialogBuilder(ctx)
            .setTitle("Đang tải cập nhật")
            .setView(box)
            .setCancelable(false)
            .create()
        dlg.show()

        host.api.runAsync {
            val updatesDir = File(ctx.cacheDir, "updates").apply { mkdirs() }
            val apkFile = File(updatesDir, "hcmue-update.apk")
            val ok = host.api.downloadFile(apkUrl, apkFile) { pct ->
                host.runOnUiAlive {
                    pb.progress = pct
                    statusTv.text = "Đang tải bản cập nhật v$version ($pct%)..."
                }
            }
            host.runOnUiAlive {
                try {
                    dlg.dismiss()
                } catch (_: Exception) {
                }
                if (!ok || !apkFile.exists() || apkFile.length() <= 0L) {
                    UiKit.toast(ctx, "Tải bản cập nhật thất bại, vui lòng thử lại")
                    return@runOnUiAlive
                }
                installApk(apkFile)
            }
        }
    }

    private fun installApk(apkFile: File) {
        try {
            val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
        } catch (e: Exception) {
            UiKit.toast(ctx, "Không thể mở trình cài đặt APK: ${e.message}")
        }
    }

    companion object {
        fun compareSemver(a: String, b: String): Int {
            val pa = a.trim().removePrefix("v").split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
            val pb = b.trim().removePrefix("v").split(".").map { it.filter(Char::isDigit).toIntOrNull() ?: 0 }
            val len = maxOf(pa.size, pb.size)
            for (i in 0 until len) {
                val va = pa.getOrElse(i) { 0 }
                val vb = pb.getOrElse(i) { 0 }
                if (va != vb) return va.compareTo(vb)
            }
            return 0
        }
    }
}
