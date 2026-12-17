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
import okhttp3.Call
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

        @Volatile
        private var isForeground: Boolean = false

        @Volatile
        private var startRequested: Boolean = false

        @Volatile
        private var pendingStop: Boolean = false

        fun start(context: Context) {
            synchronized(this) {
                pendingStop = false
                if (isForeground || startRequested) return
                startRequested = true
            }
            try {
                val intent = Intent(context.applicationContext, KeepAliveService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.applicationContext.startForegroundService(intent)
                } else {
                    context.applicationContext.startService(intent)
                }
            } catch (_: Exception) {
                synchronized(this) {
                    startRequested = false
                }
                // Ignore ForegroundServiceStartNotAllowedException on restricted background starts
            }
        }

        fun stop(context: Context) {
            val shouldCallStopService = synchronized(this) {
                if (isForeground) {
                    pendingStop = true
                    true
                } else if (startRequested) {
                    // Service is still starting; let onStartCommand() call startForeground() then stopSelf()
                    pendingStop = true
                    false
                } else {
                    false
                }
            }
            if (shouldCallStopService) {
                try {
                    context.applicationContext.stopService(Intent(context.applicationContext, KeepAliveService::class.java))
                } catch (_: Exception) {
                }
            }
        }
    }

    private val clientLock = Any()
    private var scheduler: ScheduledExecutorService? = null
    private var httpClient: OkHttpClient? = null
    @Volatile
    private var destroyed = false
    @Volatile
    private var activeCall: Call? = null

    private fun getClient(): OkHttpClient? {
        synchronized(clientLock) {
            if (destroyed) return null
            val existing = httpClient
            if (existing != null) return existing
            return OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .build()
                .also { httpClient = it }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        destroyed = false
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Always satisfy startForeground() first to prevent ForegroundServiceDidNotStartInTimeException
        // if ACTION_STOP or pendingStop arrived right after startForegroundService().
        val notif = buildNotification("Đang giữ kết nối buổi điểm danh")
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIF_ID, notif)
            }
            synchronized(Companion) {
                isForeground = true
                startRequested = false
            }
        } catch (_: Exception) {
            synchronized(Companion) {
                isForeground = false
                startRequested = false
            }
            stopSelf()
            return START_NOT_STICKY
        }

        val shouldStop = intent?.action == ACTION_STOP || synchronized(Companion) { pendingStop }
        if (shouldStop) {
            synchronized(Companion) {
                isForeground = false
                startRequested = false
                pendingStop = false
            }
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        startHeartbeatLoop()
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int) {
        synchronized(Companion) {
            isForeground = false
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun startHeartbeatLoop() {
        if (scheduler != null && !scheduler!!.isShutdown) return
        scheduler = Executors.newSingleThreadScheduledExecutor()
        scheduler?.scheduleWithFixedDelay({
            try {
                val req = Request.Builder()
                    .url("${ApiClient.DEFAULT_SERVER}/api/health")
                    .get()
                    .build()
                val call = synchronized(clientLock) {
                    if (destroyed) return@scheduleWithFixedDelay
                    val c = getClient() ?: return@scheduleWithFixedDelay
                    c.newCall(req).also { activeCall = it }
                }
                try {
                    call.execute().use { /* keep connection alive */ }
                } finally {
                    synchronized(clientLock) {
                        if (activeCall === call) activeCall = null
                    }
                }
            } catch (_: Exception) {
                // Ignore transient offline or cancellation errors
            }
        }, 5, 60, TimeUnit.SECONDS)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Giữ kết nối Điểm danh HCMUE",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Duy trì kết nối buổi điểm danh khi chạy nền"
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
            .setContentTitle("Điểm danh HCMUE")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .setContentIntent(pi)
            .addAction(0, "Dừng", stopPi)
            .build()
    }

    override fun onDestroy() {
        synchronized(Companion) {
            isForeground = false
            startRequested = false
        }
        scheduler?.shutdownNow()
        scheduler = null
        synchronized(clientLock) {
            destroyed = true
            try {
                activeCall?.cancel()
            } catch (_: Exception) {
            }
            activeCall = null
            httpClient?.let { c ->
                try {
                    c.dispatcher.cancelAll()
                    c.dispatcher.executorService.shutdownNow()
                    c.connectionPool.evictAll()
                } catch (_: Exception) {
                }
            }
            httpClient = null
        }
        super.onDestroy()
    }
}
