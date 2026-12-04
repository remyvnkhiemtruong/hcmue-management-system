package vn.edu.hcmue.nfccompanion

import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.UUID

/**
 * HCMUE MS - Android NFC Companion Activity
 * Reads raw NFC Tag UID via Tag.getId() (no USB reader needed) and sends it over HTTPS
 * to POST /api/scan/nfc using the paired device token.
 * Note: Build in Android Studio (minSdk 24, targetSdk 35) with OkHttp dependency.
 */
class MainActivity : AppCompatActivity(), NfcAdapter.ReaderCallback {
    private var nfcAdapter: NfcAdapter? = null
    private val httpClient = OkHttpClient()

    var serverUrl: String = "https://160.191.242.238:8443"
    var deviceToken: String = ""
    var sessionId: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        nfcAdapter = NfcAdapter.getDefaultAdapter(this)
    }

    override fun onResume() {
        super.onResume()
        nfcAdapter?.enableReaderMode(
            this,
            this,
            NfcAdapter.FLAG_READER_NFC_A or
                NfcAdapter.FLAG_READER_NFC_B or
                NfcAdapter.FLAG_READER_NFC_F or
                NfcAdapter.FLAG_READER_NFC_V,
            null
        )
    }

    override fun onPause() {
        super.onPause()
        nfcAdapter?.disableReaderMode(this)
    }

    override fun onTagDiscovered(tag: Tag?) {
        val idBytes = tag?.id ?: return
        val uidHex = idBytes.joinToString("") { "%02X".format(it) }
        sendUidToBackend(uidHex)
    }

    private fun sendUidToBackend(uid: String) {
        if (deviceToken.isBlank()) return
        val payload = JSONObject().apply {
            put("uid", uid)
            put("platform", "ANDROID_COMPANION")
            put("requestId", UUID.randomUUID().toString())
            if (!sessionId.isNullOrBlank()) put("sessionId", sessionId)
        }
        val req = Request.Builder()
            .url("${serverUrl.trimEnd('/')}/api/scan/nfc")
            .addHeader("x-device-token", deviceToken)
            .post(payload.toString().toRequestBody("application/json".toMediaType()))
            .build()

        Thread {
            try {
                httpClient.newCall(req).execute().use { /* Handle response on UI thread */ }
            } catch (_: Exception) {
            }
        }.start()
    }
}
