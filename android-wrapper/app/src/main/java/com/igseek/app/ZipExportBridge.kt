package com.igseek.app

import android.app.Activity
import android.app.AlertDialog
import android.content.ComponentName
import android.content.ContentResolver
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.UUID
import kotlin.concurrent.thread

/** Scope a write to one confirmed ZIP and the URI returned by Android's system document picker. */
internal class ZipExportBridge(
    private val activity: AppCompatActivity,
    private val activityUnlocked: () -> Boolean,
) {
    private enum class Phase { RECEIVING, CONFIRMING, PICKING }
    private class Transfer(
        val id: String, val filename: String, val bytes: ByteArray, val reply: JavaScriptReplyProxy,
    ) {
        var phase = Phase.RECEIVING
        var offset = 0
    }

    private var transfer: Transfer? = null
    private var confirmation: AlertDialog? = null
    private var pickerOutstanding = false
    private var writing = false
    private val main = Handler(Looper.getMainLooper())
    private val transferTimeout = Runnable { transfer?.takeIf { it.phase == Phase.RECEIVING }?.let { complete(it, "error") } }

    // Do not associate a stale result from a destroyed Activity with a new request.
    private val picker = activity.activityResultRegistry.register(
        "igseek-zip-" + UUID.randomUUID(), activity,
        ActivityResultContracts.StartActivityForResult(),
    ) { result ->
        pickerOutstanding = false
        val request = transfer?.takeIf { it.phase == Phase.PICKING } ?: return@register
        val uri = result.data?.data
        when {
            result.resultCode != Activity.RESULT_OK -> complete(request, "cancelled")
            uri == null || uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority.isNullOrBlank() ||
                result.data?.flags?.and(Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == 0 -> complete(request, "error")
            else -> writeDocument(request, uri)
        }
    }

    private fun writeDocument(request: Transfer, destination: Uri) {
        writing = true
        val resolver = activity.applicationContext.contentResolver
        thread(name = "igseek-save-zip") {
            val status = try {
                val stream = resolver.openOutputStream(destination, "wt") ?: throw java.io.IOException()
                stream.use { it.write(request.bytes) }
                "saved"
            } catch (_: Exception) { "error" }
            main.post {
                writing = false
                complete(request, status)
            }
        }
    }

    private fun respond(reply: JavaScriptReplyProxy, id: String, status: String) {
        runCatching { reply.postMessage(JSONObject().put("id", id).put("status", status).toString()) }
    }

    private fun complete(request: Transfer, status: String) {
        if (transfer !== request) return
        transfer = null
        main.removeCallbacks(transferTimeout)
        val dialog = confirmation
        confirmation = null
        dialog?.setOnDismissListener(null)
        dialog?.dismiss()
        respond(request.reply, request.id, status)
    }

    fun documentChanged() {
        // Pending chooser URI is discarded after navigation; an already approved write may finish.
        transfer?.let { complete(it, "cancelled") }
    }

    fun attach(view: WebView, site: Uri) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        if (site.scheme != "https" || site.host == null || site.userInfo != null) return
        fun isSite(uri: Uri): Boolean = uri.scheme == "https" && uri.userInfo == null && uri.host == site.host &&
            (if (uri.port < 0) 443 else uri.port) == (if (site.port < 0) 443 else site.port)
        WebViewCompat.addWebMessageListener(view, "IGseekSaveZip", setOf("https://${site.authority}")) {
                sender, message, origin, mainFrame, reply ->
            if (!mainFrame || !isSite(origin) || !isSite(Uri.parse(sender.url.orEmpty())) ||
                message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
            val raw = message.data ?: return@addWebMessageListener
            if (raw.length > BASE64_CHUNK_LIMIT + 256) return@addWebMessageListener
            val payload = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
            val id = payload.opt("id") as? String ?: return@addWebMessageListener
            if (!ID.matches(id)) return@addWebMessageListener
            when (payload.opt("action")) {
                "start" -> begin(payload, id, reply)
                "chunk" -> accept(payload, id)
            }
        }
    }

    private fun begin(payload: JSONObject, id: String, reply: JavaScriptReplyProxy) {
        if (transfer != null || pickerOutstanding || writing) return respond(reply, id, "busy")
        if (activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() || !activityUnlocked()) return respond(reply, id, "cancelled")
        val filename = payload.opt("filename") as? String
        val size = payload.opt("size") as? Int
        if (filename == null || !ArchiveZip.validName(filename) || size == null || size < ArchiveZip.MIN_BYTES)
            return respond(reply, id, "invalid")
        if (size > ArchiveZip.MAX_BYTES) return respond(reply, id, "too-large")
        transfer = Transfer(id, filename, ByteArray(size), reply)
        main.postDelayed(transferTimeout, 15_000)
        respond(reply, id, "ready")
    }

    private fun accept(payload: JSONObject, id: String) {
        val request = transfer?.takeIf { it.id == id && it.phase == Phase.RECEIVING } ?: return
        val offset = payload.opt("offset") as? Int
        val encoded = payload.opt("data") as? String
        val expected = minOf(request.bytes.size - request.offset, ArchiveZip.CHUNK_BYTES)
        if (offset != request.offset || encoded == null || encoded.length != (expected + 2) / 3 * 4 ||
            !BASE64.matches(encoded)) return complete(request, "invalid")
        val chunk = runCatching { Base64.decode(encoded, Base64.NO_WRAP) }.getOrNull()
        if (chunk == null || chunk.size != expected) return complete(request, "invalid")
        chunk.copyInto(request.bytes, request.offset)
        request.offset += expected
        if (request.offset == request.bytes.size) {
            main.removeCallbacks(transferTimeout)
            if (!ArchiveZip.validContainer(request.bytes)) return complete(request, "invalid")
            showConfirmation(request)
        }
    }

    private fun showConfirmation(request: Transfer) {
        if (activity.isFinishing || activity.isDestroyed || !activity.hasWindowFocus() || !activityUnlocked()) return complete(request, "cancelled")
        request.phase = Phase.CONFIRMING
        // WebView messages do not provide a native user-gesture bit. This native confirmation
        // guarantees that even a direct request from the trusted document cannot write a file.
        try {
            confirmation = AlertDialog.Builder(activity)
                .setTitle(R.string.zip_export_title)
                .setMessage(request.filename)
                .setNegativeButton(android.R.string.cancel) { _, _ -> complete(request, "cancelled") }
                .setPositiveButton(R.string.zip_export_choose) { _, _ -> launchPicker(request) }
                .create().apply {
                    setOnCancelListener { complete(request, "cancelled") }
                    show()
                }
            respond(request.reply, request.id, "awaiting-user")
        } catch (_: RuntimeException) { complete(request, "error") }
    }

    private fun launchPicker(request: Transfer) {
        if (transfer !== request || request.phase != Phase.CONFIRMING) return
        if (!activityUnlocked()) return complete(request, "cancelled")
        confirmation = null
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "application/zip"
            putExtra(Intent.EXTRA_TITLE, request.filename)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        }
        try {
            // Do not accept a spoofed Activity's chosen URI. Only installed system file pickers
            // are eligible; the picker itself may offer different document providers.
            val pickers = activity.packageManager.queryIntentActivities(
                intent, PackageManager.MATCH_DEFAULT_ONLY or PackageManager.MATCH_SYSTEM_ONLY,
            )
            val info = (pickers.firstOrNull {
                it.activityInfo.packageName in setOf("com.android.documentsui", "com.google.android.documentsui")
            } ?: pickers.firstOrNull())?.activityInfo ?: return complete(request, "error")
            intent.component = ComponentName(info.packageName, info.name)
            request.phase = Phase.PICKING
            pickerOutstanding = true
            picker.launch(intent)
        } catch (_: RuntimeException) {
            pickerOutstanding = false
            complete(request, "error")
        }
    }

    private companion object {
        const val BASE64_CHUNK_LIMIT = ArchiveZip.CHUNK_BYTES * 4 / 3
        val ID = Regex("[A-Za-z0-9-]{1,64}")
        val BASE64 = Regex("[A-Za-z0-9+/]+={0,2}")
    }
}
