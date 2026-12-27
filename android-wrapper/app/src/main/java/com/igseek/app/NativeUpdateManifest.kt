package com.igseek.app

import android.util.Base64
import org.json.JSONObject
import java.net.URI
import java.security.MessageDigest
import java.security.PublicKey
import java.security.Signature

internal data class UpdateIdentity(val packageName: String, val versionCode: Long,
    val signerSha256: String, val signingPublicKey: PublicKey)

internal data class NativeUpdateManifest(val packageName: String, val versionCode: Long,
    val versionName: String, val minSdk: Int, val sha256: String, val signerSha256: String,
    val sizeBytes: Long, val apkUrl: String, val releaseNotes: String?)

/** The installed APK's certificate authenticates native release metadata.
 * The WebView is not a trusted source of installer commands. */
internal object NativeUpdatePolicy {
    const val PACKAGE = "com.igseek.mobile"
    const val REPO = "ansofttop-bot/igseek-ai-copilot-replit-2026"
    const val MANIFEST_URL = "https://github.com/$REPO/releases/latest/download/android-update.json"
    const val SIGNING_PREFIX = "IGseek Android update manifest v1\n"
    const val MAX_METADATA_BYTES = 64 * 1024
    const val MAX_PAYLOAD_BYTES = 32 * 1024
    const val MAX_APK_BYTES = 100L * 1024 * 1024
    const val MAX_VERSION_CODE = 2_100_000_000L
    private val versionPattern = Regex("[0-9]{1,6}(\\.[0-9]{1,6}){1,3}")
    private val digestPattern = Regex("[a-f0-9]{64}")
    private val assetHosts = setOf("release-assets.githubusercontent.com", "objects.githubusercontent.com")
    private val payloadFields = setOf("schemaVersion", "packageName", "versionCode", "versionName",
        "minSdk", "sha256", "signerSha256", "sizeBytes", "apkUrl")

    fun apkUrl(versionName: String, versionCode: Long): String =
        "https://github.com/$REPO/releases/download/android-v$versionName-$versionCode/IGseek-$versionName-$versionCode.apk"

    private fun JSONObject.fields(): Set<String> = keys().asSequence().toSet()
    private fun JSONObject.strictString(key: String): String = get(key) as? String
        ?: throw IllegalArgumentException("Expected string")
    private fun JSONObject.strictInteger(key: String): Long = when (val value = get(key)) {
        is Int -> value.toLong()
        is Long -> value
        else -> throw IllegalArgumentException("Expected integer")
    }

    private fun canonicalBase64(value: String, maxBytes: Int): ByteArray {
        require(value.length <= ((maxBytes + 2) / 3) * 4)
        val decoded = Base64.decode(value, Base64.NO_WRAP)
        require(decoded.isNotEmpty() && decoded.size <= maxBytes &&
            Base64.encodeToString(decoded, Base64.NO_WRAP) == value)
        return decoded
    }

    fun parseSigned(bytes: ByteArray, installed: UpdateIdentity, deviceSdk: Int,
                    highestVerifiedVersion: Long = installed.versionCode): NativeUpdateManifest? = try {
        require(bytes.isNotEmpty() && bytes.size <= MAX_METADATA_BYTES)
        require(installed.packageName == PACKAGE && installed.signingPublicKey.algorithm == "RSA")
        val envelope = JSONObject(bytes.toString(Charsets.UTF_8))
        require(envelope.fields() == setOf("payloadB64", "signatureB64"))
        val payload = canonicalBase64(envelope.strictString("payloadB64"), MAX_PAYLOAD_BYTES)
        val signature = canonicalBase64(envelope.strictString("signatureB64"), 1024)
        require(Signature.getInstance("SHA256withRSA").run {
            initVerify(installed.signingPublicKey)
            update(SIGNING_PREFIX.toByteArray(Charsets.UTF_8))
            update(payload)
            verify(signature)
        })
        // No display or download fields are used before authentication.
        val json = JSONObject(payload.toString(Charsets.UTF_8))
        require(json.fields() == payloadFields || json.fields() == payloadFields + "releaseNotes")
        require(json.strictInteger("schemaVersion") == 1L)
        val packageName = json.strictString("packageName")
        require(packageName == PACKAGE && packageName == installed.packageName)
        val versionCode = json.strictInteger("versionCode")
        require(versionCode > installed.versionCode && versionCode >= highestVerifiedVersion &&
            versionCode <= MAX_VERSION_CODE)
        val versionName = json.strictString("versionName")
        require(versionPattern.matches(versionName))
        val minSdk = json.strictInteger("minSdk")
        require(minSdk in 24L..deviceSdk.toLong())
        val sha256 = json.strictString("sha256")
        val signerSha256 = json.strictString("signerSha256")
        require(digestPattern.matches(sha256) && digestPattern.matches(signerSha256) &&
            signerSha256 == installed.signerSha256)
        val size = json.strictInteger("sizeBytes")
        require(size in 1..MAX_APK_BYTES)
        val url = json.strictString("apkUrl")
        require(url == apkUrl(versionName, versionCode))
        val notes = if (json.has("releaseNotes")) json.strictString("releaseNotes") else null
        require(notes == null || notes.length <= 1500)
        NativeUpdateManifest(packageName, versionCode, versionName, minSdk.toInt(), sha256,
            signerSha256, size, url, notes)
    } catch (_: Exception) { null }

    /** GitHub may redirect its 'latest' alias to a versioned release then CDN.
     * Reject every other repository, arbitrary protocol, port or host. */
    fun allowedDownloadUri(uri: URI, manifest: NativeUpdateManifest?): Boolean {
        if (uri.scheme != "https" || uri.host == null || uri.userInfo != null ||
            uri.fragment != null || (uri.port != -1 && uri.port != 443)) return false
        if (uri.host in assetHosts) return true
        if (uri.host != "github.com" || uri.rawQuery != null || uri.port != -1) return false
        if (manifest != null) return uri.toString() == manifest.apkUrl
        if (uri.toString() == MANIFEST_URL) return true
        val prefix = "/$REPO/releases/download/android-v"
        val suffix = "/android-update.json"
        val path = uri.rawPath ?: return false
        if (!path.startsWith(prefix) || !path.endsWith(suffix)) return false
        val tag = path.substring(prefix.length, path.length - suffix.length)
        val name = tag.substringBeforeLast('-', "")
        val code = tag.substringAfterLast('-', "").toLongOrNull() ?: return false
        return versionPattern.matches(name) && code in 1..MAX_VERSION_CODE && tag == "$name-$code"
    }

    fun sha256(bytes: ByteArray): String = digestHex(MessageDigest.getInstance("SHA-256").digest(bytes))
    fun digestHex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
}
