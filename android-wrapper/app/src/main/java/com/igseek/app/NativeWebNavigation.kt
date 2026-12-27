package com.igseek.app

import android.content.Intent
import android.net.Uri
import java.net.URI

/** Treat WebView URLs as data, not Android commands. The native installer
 * permission must not make popup/deep links an alternative install channel. */
internal object NativeWebNavigation {
    fun webUrl(value: String?): String? = try {
        if (value.isNullOrBlank() || value.length > 32_768) null
        else URI(value).let { uri ->
            if ((uri.scheme == "https" || uri.scheme == "http") && !uri.host.isNullOrEmpty() &&
                uri.userInfo == null && (uri.port == -1 || uri.port in 1..65535)) value else null
        }
    } catch (_: Exception) { null }

    /** Browser auth handoffs may embed an HTTPS target/fallback. Extract only
     * that web URL and NEVER execute or forward the parsed Android Intent. */
    fun webFallback(value: String): String? = try {
        require(value.startsWith("intent:", true) && value.length <= 32_768)
        val parsed = Intent.parseUri(value, Intent.URI_INTENT_SCHEME)
        require(parsed.action == Intent.ACTION_VIEW && parsed.component == null &&
            parsed.selector == null && parsed.type == null && parsed.clipData == null)
        require(parsed.`package` == null || parsed.`package` == "com.android.chrome")
        require(parsed.flags == 0 && parsed.categories.orEmpty().all {
            it == Intent.CATEGORY_BROWSABLE || it == Intent.CATEGORY_DEFAULT
        })
        // A non-web data URI could target Android settings/content; do not
        // accept it even if an attacker supplied an innocent fallback.
        require(parsed.data == null || webUrl(parsed.dataString) != null)
        webUrl(parsed.dataString) ?: webUrl(parsed.getStringExtra("browser_fallback_url"))
    } catch (_: Exception) { null }

    /** Construct fresh harmless implicit intents. No extras, explicit package,
     * selector, URI grants or flags originating from the page survive. */
    fun externalIntent(raw: String): Intent? {
        val safeWeb = webUrl(raw)
        if (safeWeb != null) return Intent(Intent.ACTION_VIEW, Uri.parse(safeWeb))
            .addCategory(Intent.CATEGORY_BROWSABLE)
        if (raw.length > 32_768 || raw.any { it.code < 32 || it.code == 127 }) return null
        val uri = Uri.parse(raw)
        if (uri.schemeSpecificPart.isNullOrBlank()) return null
        return when (uri.scheme) {
            "mailto" -> Intent(Intent.ACTION_SENDTO, uri)
            "tel" -> Intent(Intent.ACTION_DIAL, uri)
            else -> null
        }
    }
}
