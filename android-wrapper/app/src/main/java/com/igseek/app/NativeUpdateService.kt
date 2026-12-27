package com.igseek.app

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.URI
import java.net.URL
import java.security.MessageDigest
import java.security.cert.CertificateFactory
import javax.net.ssl.HttpsURLConnection

internal object NativeUpdateService {
    private const val CONNECT_TIMEOUT_MS = 8_000
    private const val READ_TIMEOUT_MS = 15_000
    private const val MAX_REDIRECTS = 5
    private fun monotonicMs() = System.nanoTime() / 1_000_000L

    @Suppress("DEPRECATION")
    private fun signingFlags(): Int = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES
        else PackageManager.GET_SIGNATURES

    @Suppress("DEPRECATION")
    private fun currentSigner(info: PackageInfo): ByteArray? {
        val signers = if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures
        return signers?.singleOrNull()?.toByteArray()
    }

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

    @Suppress("DEPRECATION")
    fun identity(context: Context): UpdateIdentity? = try {
        val info = context.packageManager.getPackageInfo(context.packageName, signingFlags())
        val cert = currentSigner(info)
        if (info.packageName != NativeUpdatePolicy.PACKAGE || cert == null) null
        else UpdateIdentity(info.packageName, versionCode(info), NativeUpdatePolicy.sha256(cert),
            CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(cert)).publicKey)
    } catch (_: Exception) { null }

    /** Bounded native HTTPS transport with explicit redirect validation.
     * No user account identifiers, auth tokens or WebView cookies are needed. */
    private fun <T> readRelease(manifest: NativeUpdateManifest?,
                                consume: (InputStream, Long?) -> T): T {
        var url = URL(manifest?.apkUrl ?: NativeUpdatePolicy.MANIFEST_URL)
        val started = monotonicMs()
        for (redirect in 0..MAX_REDIRECTS) {
            require(!Thread.currentThread().isInterrupted)
            require(NativeUpdatePolicy.allowedDownloadUri(URI(url.toString()), manifest))
            require(monotonicMs() - started <= 90_000L)
            val conn = url.openConnection() as HttpsURLConnection
            try {
                conn.connectTimeout = CONNECT_TIMEOUT_MS
                conn.readTimeout = READ_TIMEOUT_MS
                conn.instanceFollowRedirects = false
                conn.useCaches = false
                conn.requestMethod = "GET"
                conn.setRequestProperty("Accept-Encoding", "identity")
                conn.setRequestProperty("Accept", if (manifest == null) "application/json, application/octet-stream" else "application/octet-stream")
                val status = conn.responseCode
                if (status in setOf(301, 302, 303, 307, 308)) {
                    require(redirect < MAX_REDIRECTS)
                    val location = conn.getHeaderField("Location") ?: error("Missing redirect")
                    require(location.length <= 8192)
                    url = URL(url, location)
                    continue
                }
                require(status == 200)
                require(conn.contentEncoding == null || conn.contentEncoding.equals("identity", true))
                val lengthHeader = conn.getHeaderField("Content-Length")
                val length = lengthHeader?.toLongOrNull()
                require(lengthHeader == null || length != null)
                require(length == null || length > 0)
                if (manifest == null) require(length == null || length <= NativeUpdatePolicy.MAX_METADATA_BYTES)
                else require(length == null || length == manifest.sizeBytes)
                return conn.inputStream.use { consume(it, length) }
            } finally { conn.disconnect() }
        }
        error("Too many redirects")
    }

    internal fun copyBounded(input: InputStream, output: OutputStream, limit: Long,
                             exact: Long? = null, deadlineMs: Long = 120_000L,
                             progress: ((Long) -> Unit)? = null): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(32 * 1024)
        val started = monotonicMs()
        var bytes = 0L
        while (true) {
            require(!Thread.currentThread().isInterrupted && monotonicMs() - started <= deadlineMs)
            val count = input.read(buffer)
            if (count < 0) break
            if (count == 0) continue
            bytes += count
            require(bytes <= limit)
            digest.update(buffer, 0, count)
            output.write(buffer, 0, count)
            progress?.invoke(bytes)
        }
        require(exact == null || bytes == exact)
        return NativeUpdatePolicy.digestHex(digest.digest())
    }

    fun check(context: Context, highestVerified: Long): NativeUpdateManifest? {
        val installed = identity(context) ?: return null
        return try {
            val bytes = readRelease(null) { input, length ->
                val out = ByteArrayOutputStream()
                copyBounded(input, out, NativeUpdatePolicy.MAX_METADATA_BYTES.toLong(), length, 30_000L)
                out.toByteArray()
            }
            NativeUpdatePolicy.parseSigned(bytes, installed, Build.VERSION.SDK_INT, highestVerified)
        } catch (_: Exception) { null }
    }

    @Suppress("DEPRECATION")
    fun verifyArchive(context: Context, manifest: NativeUpdateManifest, file: File): Boolean = try {
        val installed = identity(context)
        val info = context.packageManager.getPackageArchiveInfo(file.absolutePath, signingFlags())
        val signer = info?.let(::currentSigner)
        installed != null && info != null && signer != null && file.length() == manifest.sizeBytes &&
            info.packageName == installed.packageName && info.packageName == manifest.packageName &&
            versionCode(info) == manifest.versionCode && manifest.versionCode > installed.versionCode &&
            info.versionName == manifest.versionName && info.applicationInfo?.minSdkVersion == manifest.minSdk &&
            NativeUpdatePolicy.sha256(signer) == manifest.signerSha256 &&
            manifest.signerSha256 == installed.signerSha256
    } catch (_: Exception) { false }

    fun download(context: Context, manifest: NativeUpdateManifest, progress: (Long) -> Unit): File {
        val dir = File(context.cacheDir, "igseek-native-update").apply { mkdirs() }
        require(dir.isDirectory && dir.usableSpace >= manifest.sizeBytes + 16 * 1024 * 1024)
        val part = File.createTempFile("update-", ".part", dir)
        val apk = File(dir, part.name.removeSuffix(".part") + ".apk")
        var verified = false
        try {
            val digest = readRelease(manifest) { input, _ ->
                part.outputStream().use { output ->
                    copyBounded(input, output, manifest.sizeBytes, manifest.sizeBytes, progress = progress)
                }
            }
            require(digest == manifest.sha256)
            require(!Thread.currentThread().isInterrupted && part.renameTo(apk))
            require(verifyArchive(context, manifest, apk))
            verified = true
            return apk
        } finally {
            part.delete()
            if (!verified) apk.delete()
        }
    }

    fun pruneOldDownloads(context: Context) {
        File(context.cacheDir, "igseek-native-update").listFiles()?.forEach {
            if (it.isFile && it.name.startsWith("update-") && (it.name.endsWith(".part") || it.name.endsWith(".apk")) &&
                System.currentTimeMillis() - it.lastModified() > 24 * 60 * 60 * 1000L) it.delete()
        }
    }
}
