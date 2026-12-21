package com.igseek.app

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebMessageCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.UUID
import kotlin.concurrent.thread

/** One explicit system document picker per text export. No path, URL, intent or storage permission from JS. */
internal class ArtifactSaver(private val activity: AppCompatActivity) {
    private data class Export(val id: String, val bytes: ByteArray, val reply: JavaScriptReplyProxy)
    private var pending: Export? = null
    private var busy = false

    // A result from a destroyed Activity must never be associated with a new page's export.
    private val picker = activity.activityResultRegistry.register("artifact-save-" + UUID.randomUUID(),
        activity, ActivityResultContracts.StartActivityForResult()) { result ->
        val job = pending
        val uri = result.data?.data
        if (job == null || result.resultCode != Activity.RESULT_OK) {
            finish(job, "cancelled")
        } else if (uri?.scheme != ContentResolver.SCHEME_CONTENT || uri.authority.isNullOrBlank()) {
            finish(job, "error")
        } else {
            val resolver = activity.applicationContext.contentResolver
            thread(name = "igseek-save-text") {
                val status = try {
                    val stream = resolver.openOutputStream(uri, "wt") ?: throw java.io.IOException()
                    stream.use { it.write(job.bytes) }
                    "saved"
                } catch (_: Exception) { "error" }
                activity.runOnUiThread { finish(job, status) }
            }
        }
    }

    private fun respond(reply: JavaScriptReplyProxy, id: String, status: String) {
        runCatching { reply.postMessage(JSONObject().put("id", id).put("status", status).toString()) }
    }

    private fun finish(job: Export?, status: String) {
        busy = false
        if (job != null && pending === job) respond(job.reply, job.id, status)
        pending = null
    }

    fun documentChanged() {
        // Keep the slot occupied until the old picker returns; never give its URI to a new request.
        pending?.let { respond(it.reply, it.id, "cancelled") }
        pending = null
    }

    fun attach(view: WebView, site: Uri) {
        if (site.scheme != "https" || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        fun isSite(uri: Uri) = uri.scheme == "https" && uri.host == site.host && uri.userInfo == null &&
            (if (uri.port == -1) 443 else uri.port) == (if (site.port == -1) 443 else site.port)
        WebViewCompat.addWebMessageListener(view, "IGseekSaveText", setOf("https://${site.authority}")) {
                sender, message, origin, mainFrame, reply ->
            if (!mainFrame || !isSite(origin) || !isSite(Uri.parse(sender.url.orEmpty()))) return@addWebMessageListener
            if (message.type != WebMessageCompat.TYPE_STRING) return@addWebMessageListener
            val raw = message.data ?: return@addWebMessageListener
            if (raw.length > MAX_BYTES * 6 + 2048) return@addWebMessageListener
            val data = runCatching { JSONObject(raw) }.getOrNull() ?: return@addWebMessageListener
            val id = data.opt("id") as? String ?: return@addWebMessageListener
            if (!REQUEST_ID.matches(id)) return@addWebMessageListener
            val name = data.opt("name") as? String
            val text = data.opt("text") as? String
            if (busy) return@addWebMessageListener respond(reply, id, "busy")
            if (name == null || name.length !in 1..160 || text == null)
                return@addWebMessageListener respond(reply, id, "error")
            if (text.length > MAX_BYTES) return@addWebMessageListener respond(reply, id, "too-large")
            val bytes = text.toByteArray(Charsets.UTF_8)
            if (bytes.size > MAX_BYTES) return@addWebMessageListener respond(reply, id, "too-large")
            val job = Export(id, bytes, reply)
            pending = job
            busy = true
            try {
                picker.launch(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "text/plain"
                    putExtra(Intent.EXTRA_TITLE, suggestedName(name))
                })
            } catch (_: RuntimeException) { finish(job, "error") }
        }
    }

    private companion object {
        const val MAX_BYTES = 96 * 1024
        val REQUEST_ID = Regex("[a-zA-Z0-9-]{1,64}")
        // A suggestion, never a path. Script and markup extensions stay inert (.txt).
        fun suggestedName(name: String): String {
            val safe = name.replace(Regex("[^\\p{L}\\p{N}._ -]"), "_").trim('.', ' ').take(100)
            val ext = safe.substringAfterLast('.', "").lowercase()
            return when {
                safe.isBlank() -> "artifact.txt"
                ext in setOf("txt", "md", "csv", "json") -> safe
                else -> "$safe.txt"
            }
        }
    }
}
