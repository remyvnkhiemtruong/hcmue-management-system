package vn.edu.hcmue.attendance

import android.view.View
import androidx.appcompat.app.AppCompatActivity

enum class NfcStatus { READY, DISABLED, UNSUPPORTED }

interface AppHost {
    val ctx: AppCompatActivity
    val api: ApiClient
    fun setNfcHandler(handler: ((String) -> Unit)?)
    fun nfcStatus(): NfcStatus
    fun openNfcSettings()
    fun launchContinuousQrScanner(
        sessionId: String,
        roundId: String?,
        sessionName: String,
        roundName: String,
        onClosed: (Int) -> Unit
    )
    fun launchConferenceQrScanner(
        conferenceId: String,
        conferenceName: String,
        onClosed: (Int) -> Unit
    )
    fun runOnUiAlive(block: () -> Unit)
    fun vibrate(success: Boolean)
    fun toast(message: String)
}

interface FeatureScreen {
    fun buildView(): View
    fun onResume() {}
    fun onPause() {}
    fun onNfcStatusChanged() {}
    fun onQrScannerResult(count: Int) {}
    fun onDestroy() {}
}
