package app.igseek.mobile.data.local

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Keeps generated / attached images out of SQLite rows.
 *
 * Android's CursorWindow holds at most ~2 MB per row. Generated photos arrive as multi-megabyte
 * base64 data URLs and were stored twice per message (in `images_json` and in the swipe
 * `variants_json`), so reading such a message threw `SQLiteBlobTooBigException` and the app crashed
 * (and kept crashing every time that chat was opened). Images are now written to app-private files
 * and the DB only keeps a short `igseek-file:<name>` reference.
 */
object ImageBlobStore {
    const val FILE_PREFIX = "igseek-file:"
    private const val DIR = "igseek_images"
    private const val EXTERNALIZE_MIN_CHARS = 32_000

    @Volatile
    private var baseDir: File? = null

    fun init(context: Context) {
        if (baseDir != null) return
        baseDir = runCatching {
            File(context.applicationContext.filesDir, DIR).apply { mkdirs() }
        }.getOrNull()
    }

    /** Converts a (large) data URL into a file reference. Small or non-data values are returned as-is. */
    fun externalize(value: String): String {
        if (!value.startsWith("data:") || value.length < EXTERNALIZE_MIN_CHARS) return value
        val dir = baseDir ?: return value
        return try {
            val mime = value.substringAfter("data:", "").substringBefore(";", "image/jpeg")
            val b64 = value.substringAfter("base64,", "")
            if (b64.isBlank()) return value
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val name = sha1(bytes) + "." + extForMime(mime)
            val file = File(dir, name)
            if (!file.exists() || file.length() != bytes.size.toLong()) {
                val tmp = File(dir, "$name.tmp")
                tmp.writeBytes(bytes)
                if (!tmp.renameTo(file)) {
                    file.writeBytes(bytes)
                    tmp.delete()
                }
            }
            FILE_PREFIX + name
        } catch (_: Throwable) {
            value
        }
    }

    /** Turns a stored value back into a data URL (or returns the original http/data value). */
    fun resolve(stored: String): String {
        if (!stored.startsWith(FILE_PREFIX)) return stored
        val dir = baseDir ?: return ""
        return try {
            val name = stored.removePrefix(FILE_PREFIX).substringAfterLast('/')
            val file = File(dir, name)
            if (!file.exists()) return ""
            val bytes = file.readBytes()
            "data:${mimeForName(name)};base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Throwable) {
            ""
        }
    }

    /**
     * Re-encodes a data URL as JPEG so that it is at most [maxChars] long, scaling it down to
     * [maxDim] px if needed. Returns the original value when it is already small enough or when it
     * cannot be decoded.
     */
    fun compressDataUrl(dataUrl: String, maxDim: Int = 1600, maxChars: Int = 600_000): String {
        if (!dataUrl.startsWith("data:image/") || dataUrl.length <= maxChars) return dataUrl
        return try {
            val b64 = dataUrl.substringAfter("base64,", "")
            if (b64.isBlank()) return dataUrl
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            var dim = maxDim
            var bitmap = decodeSampled(bytes, dim) ?: return dataUrl
            var best: String? = null
            for (attempt in 0 until 4) {
                for (quality in intArrayOf(88, 78, 68, 58)) {
                    val out = ByteArrayOutputStream()
                    bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
                    val encoded = "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    if (best == null || encoded.length < best.length) best = encoded
                    if (encoded.length <= maxChars) {
                        bitmap.recycle()
                        return encoded
                    }
                }
                dim = (dim * 0.72f).toInt().coerceAtLeast(320)
                bitmap.recycle()
                bitmap = decodeSampled(bytes, dim) ?: break
            }
            best ?: dataUrl
        } catch (_: Throwable) {
            dataUrl
        }
    }

    /**
     * Decodes any supported image reference (data URL, `igseek-file:` reference, http(s) URL)
     * into a bitmap no larger than [maxDim] px. Never throws (OOM included). Call off the main thread.
     */
    fun decodeBitmap(value: String?, maxDim: Int = 1280): Bitmap? {
        if (value.isNullOrBlank()) return null
        return try {
            when {
                value.startsWith(FILE_PREFIX) -> {
                    val dir = baseDir ?: return null
                    val file = File(dir, value.removePrefix(FILE_PREFIX).substringAfterLast('/'))
                    if (!file.exists()) null else decodeSampled(file.readBytes(), maxDim)
                }
                value.startsWith("data:") -> {
                    val b64 = value.substringAfter("base64,", "")
                    if (b64.isBlank()) null else decodeSampled(Base64.decode(b64, Base64.DEFAULT), maxDim)
                }
                value.startsWith("http://") || value.startsWith("https://") -> {
                    val conn = (URL(value).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 15_000
                        readTimeout = 30_000
                        instanceFollowRedirects = true
                    }
                    try {
                        if (conn.responseCode !in 200..299) null
                        else decodeSampled(conn.inputStream.use { it.readBytes() }, maxDim)
                    } finally {
                        conn.disconnect()
                    }
                }
                else -> null
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun decodeSampled(bytes: ByteArray, maxDim: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= maxDim || bounds.outHeight / (sample * 2) >= maxDim) {
            sample *= 2
        }
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) ?: return null
        val longest = maxOf(decoded.width, decoded.height)
        if (longest <= maxDim) return decoded
        val scale = maxDim.toFloat() / longest
        val scaled = Bitmap.createScaledBitmap(
            decoded,
            (decoded.width * scale).toInt().coerceAtLeast(1),
            (decoded.height * scale).toInt().coerceAtLeast(1),
            true
        )
        if (scaled !== decoded) decoded.recycle()
        return scaled
    }

    private fun sha1(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(bytes)
        return digest.joinToString("") { "%02x".format(it) }
    }

    private fun extForMime(mime: String): String = when {
        mime.contains("png", ignoreCase = true) -> "png"
        mime.contains("webp", ignoreCase = true) -> "webp"
        mime.contains("gif", ignoreCase = true) -> "gif"
        else -> "jpg"
    }

    private fun mimeForName(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "png" -> "image/png"
        "webp" -> "image/webp"
        "gif" -> "image/gif"
        else -> "image/jpeg"
    }
}
