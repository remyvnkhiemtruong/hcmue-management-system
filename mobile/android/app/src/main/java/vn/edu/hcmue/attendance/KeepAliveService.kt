package vn.edu.hcmue.attendance

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class KeepAliveService : Service() {

    companion object {
        const val CHANNEL_ID = "hcmue_keep_alive_channel"
        const val NOTIF_ID = 1001
        const val ACTION_STOP = "vn.edu.hcmue.attendance.STOP_KEEP_ALIVE"

        fun start(context: Context) {
            try {
                val intent = Intent(context.applicationContext, KeepAliveService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.applicationContext.startForegroundService(intent)
                } else {
                    context.applicationContext.startService(intent)
                }
            } catch (_: Exception) {
                // Ignore ForegroundServiceStartNotAllowedException on restricted background starts
            }
        }

        fun stop(context: Context) {
            try {
                context.applicationContext.stopService(Intent(context.applicationContext, KeepAliveService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    private var scheduler: ScheduledExecutorService? = null
    private var httpClient: OkHttpClient? = null

    private fun getClient(): OkHttpClient {
        val existing = httpClient
        if (existing != null) return existing
        return OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(10, TimeUnit.SECONDS)
            .build()
            .also { httpClient = it }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val notif = buildNotification("Đang giữ kết nối máy chủ HCMUE")
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIF_ID, notif)
            }
        } catch (_: Exception) {
            stopSelf()
            return START_NOT_STICKY
        }

        startHeartbeatLoop()
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int) {
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun startHeartbeatLoop() {
        if (scheduler != null && !scheduler!!.isShutdown) return
        scheduler = Executors.newSingleThreadScheduledExecutor()
        scheduler?.scheduleWithFixedDelay({
            try {
                val prefs = getSharedPreferences("hcmue_attendance", Context.MODE_PRIVATE)
                val base = (prefs.getString("server_url", ApiClient.DEFAULT_SERVER)
                    ?: ApiClient.DEFAULT_SERVER).trimEnd('/')
                val deviceToken = prefs.getString("device_token", null)
                val rb = Request.Builder().url("$base/api/health").get()
                if (!deviceToken.isNullOrBlank()) {
                    rb.header("x-device-token", deviceToken)
                }
                getClient().newCall(rb.build()).execute().use { /* keep connection alive */ }
            } catch (_: Exception) {
                // Ignore transient offline errors; retry on next tick
            }
        }, 5, 60, TimeUnit.SECONDS)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Giữ kết nối HCMUE",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Duy trì kết nối điểm danh khi chạy nền"
                setShowBadge(false)
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = Intent(this, KeepAliveService::class.java).apply { action = ACTION_STOP }
        val stopPi = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("HCMUE — Điểm danh NFC")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(pi)
            .addAction(0, "Dừng", stopPi)
            .build()
    }

    override fun onDestroy() {
        scheduler?.shutdownNow()
        scheduler = null
        httpClient?.let { c ->
            try {
                c.dispatcher.executorService.shutdown()
                c.connectionPool.evictAll()
            } catch (_: Exception) {
            }
        }
        httpClient = null
        super.onDestroy()
    }
}
