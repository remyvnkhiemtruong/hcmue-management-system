package vn.edu.hcmue.attendance

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.ProgressBar
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import okhttp3.Call
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

object AppUpdater {
    private val checkInFlight = AtomicBoolean(false)
    private val downloadInFlight = AtomicBoolean(false)

    private fun runIfAlive(activity: AppCompatActivity, api: ApiClient, block: () -> Unit) {
        api.onUi {
            if (!activity.isFinishing && !activity.isDestroyed) {
                block()
            }
        }
    }

    private fun attachDismissOnDestroy(activity: AppCompatActivity, dlg: AlertDialog, onDestroyExtra: (() -> Unit)? = null): DefaultLifecycleObserver {
        val obs = object : DefaultLifecycleObserver {
            override fun onDestroy(owner: LifecycleOwner) {
                onDestroyExtra?.invoke()
                try {
                    if (dlg.isShowing) dlg.dismiss()
                } catch (_: Exception) {
                }
                owner.lifecycle.removeObserver(this)
            }
        }
        activity.lifecycle.addObserver(obs)
        dlg.setOnDismissListener {
            activity.lifecycle.removeObserver(obs)
        }
        return obs
    }

    fun checkForUpdates(activity: AppCompatActivity, api: ApiClient, silent: Boolean = false) {
        if (!checkInFlight.compareAndSet(false, true)) {
            if (!silent) UiKit.toast(activity, "Đang kiểm tra cập nhật...")
            return
        }
        val currentVersion = api.appVersion
        api.runAsync {
            try {
                val res = api.get("/app-version")
                runIfAlive(activity, api) {
                    if (!res.ok) {
                        if (!silent) UiKit.toast(activity, "Không thể kiểm tra cập nhật: ${res.message}")
                        return@runIfAlive
                    }
                    val latest = res.json.optStr("latestVersion")
                    val releaseDate = res.json.optStr("releaseDate")
                    val notes = res.json.optStr("releaseNotes")
                    val apkUrl = res.json.optJSONObject("downloads")?.optStr("android") ?: ""

                    if (latest.isBlank() || compareSemver(latest, currentVersion) <= 0) {
                        if (!silent) UiKit.toast(activity, "Bạn đang dùng phiên bản mới nhất (v$currentVersion)")
                        return@runIfAlive
                    }
                    if (apkUrl.isBlank()) {
                        if (!silent) UiKit.toast(activity, "Có phiên bản mới v$latest nhưng chưa có tệp APK")
                        return@runIfAlive
                    }

                    val msg = buildString {
                        append("Phiên bản hiện tại: v$currentVersion\n")
                        append("Phiên bản mới: v$latest")
                        if (releaseDate.isNotBlank()) append(" (${UiKit.formatDateVN(releaseDate)})")
                        if (notes.isNotBlank()) {
                            append("\n\nNội dung cập nhật:\n$notes")
                        }
                    }
                    val dlg = UiKit.dialogBuilder(activity)
                        .setTitle("Có bản cập nhật mới v$latest")
                        .setMessage(msg)
                        .setPositiveButton("Cập nhật ngay") { _, _ ->
                            startDownloadAndInstall(activity, api, apkUrl, latest)
                        }
                        .setNegativeButton("Để sau", null)
                        .create()
                    attachDismissOnDestroy(activity, dlg)
                    dlg.show()
                }
            } finally {
                checkInFlight.set(false)
            }
        }
    }

    private fun startDownloadAndInstall(
        activity: AppCompatActivity,
        api: ApiClient,
        apkUrl: String,
        version: String
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
            val permDlg = UiKit.dialogBuilder(activity)
                .setTitle("Cần cấp quyền cài đặt ứng dụng")
                .setMessage("Vui lòng bật cho phép cài đặt ứng dụng từ nguồn này cho Điểm danh HCMUE, sau đó bấm Kiểm tra cập nhật lại.")
                .setPositiveButton("Mở Cài đặt") { _, _ ->
                    try {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:${activity.packageName}")
                        )
                        activity.startActivity(intent)
                    } catch (_: Exception) {
                        UiKit.toast(activity, "Không thể mở trang cài đặt quyền")
                    }
                }
                .setNegativeButton("Đóng", null)
                .create()
            attachDismissOnDestroy(activity, permDlg)
            permDlg.show()
            return
        }

        if (!downloadInFlight.compareAndSet(false, true)) {
            UiKit.toast(activity, "Đang tải bản cập nhật...")
            return
        }

        val appCtx = activity.applicationContext
        val cancelled = AtomicBoolean(false)
        val activeCall = AtomicReference<Call?>(null)

        val pb = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            isIndeterminate = true
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }
        val statusTv = UiKit.mutedText(activity, "Đang tải bản cập nhật v$version...", 13f)
        val box = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            val p = UiKit.dp(activity, 20)
            setPadding(p, UiKit.dp(activity, 14), p, UiKit.dp(activity, 10))
            addView(statusTv)
            addView(UiKit.spacer(activity, 10))
            addView(pb)
        }
        val dlg = UiKit.dialogBuilder(activity)
            .setTitle("Đang tải cập nhật")
            .setView(box)
            .setCancelable(false)
            .setNegativeButton("Hủy tải") { _, _ ->
                cancelled.set(true)
                try {
                    activeCall.get()?.cancel()
                } catch (_: Exception) {
                }
            }
            .create()
        val lifecycleObs = attachDismissOnDestroy(activity, dlg) {
            cancelled.set(true)
            try {
                activeCall.get()?.cancel()
            } catch (_: Exception) {
            }
        }
        dlg.show()

        api.runAsync {
            try {
                val updatesDir = File(appCtx.cacheDir, "updates").apply { mkdirs() }
                val apkFile = File(updatesDir, "hcmue-update.apk")
                val (ok, errMsg) = api.downloadFile(
                    url = apkUrl,
                    destFile = apkFile,
                    onCallCreated = { call ->
                        activeCall.set(call)
                        if (cancelled.get()) {
                            try {
                                call.cancel()
                            } catch (_: Exception) {
                            }
                        }
                    }
                ) { pct ->
                    runIfAlive(activity, api) {
                        if (cancelled.get()) return@runIfAlive
                        if (pct < 0) {
                            pb.isIndeterminate = true
                            statusTv.text = "Đang tải bản cập nhật v$version..."
                        } else {
                            pb.isIndeterminate = false
                            pb.progress = pct
                            statusTv.text = "Đang tải bản cập nhật v$version ($pct%)..."
                        }
                    }
                }
                runIfAlive(activity, api) {
                    activity.lifecycle.removeObserver(lifecycleObs)
                    try {
                        if (dlg.isShowing) dlg.dismiss()
                    } catch (_: Exception) {
                    }
                    if (cancelled.get()) {
                        UiKit.toast(activity, "Đã hủy tải bản cập nhật")
                        return@runIfAlive
                    }
                    if (!ok || !apkFile.exists() || apkFile.length() <= 0L) {
                        UiKit.toast(activity, errMsg.ifBlank { "Tải bản cập nhật thất bại, vui lòng thử lại" })
                        return@runIfAlive
                    }
                    scheduleInstallApk(activity, apkFile)
                }
            } finally {
                activeCall.set(null)
                downloadInFlight.set(false)
            }
        }
    }

    private fun scheduleInstallApk(activity: AppCompatActivity, apkFile: File) {
        if (activity.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            installApk(activity, apkFile)
            return
        }
        val deferred = object : DefaultLifecycleObserver {
            override fun onStart(owner: LifecycleOwner) {
                owner.lifecycle.removeObserver(this)
                if (!activity.isFinishing && !activity.isDestroyed) {
                    installApk(activity, apkFile)
                }
            }

            override fun onDestroy(owner: LifecycleOwner) {
                owner.lifecycle.removeObserver(this)
            }
        }
        activity.lifecycle.addObserver(deferred)
    }

    private fun installApk(activity: AppCompatActivity, apkFile: File) {
        try {
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", apkFile)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
        } catch (_: Exception) {
            UiKit.toast(activity, "Không thể mở trình cài đặt APK. Vui lòng thử lại.")
        }
    }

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
