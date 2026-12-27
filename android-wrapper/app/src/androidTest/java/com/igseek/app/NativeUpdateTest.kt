package com.igseek.app

import android.Manifest
import android.content.ComponentName
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.URI
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature

@RunWith(AndroidJUnit4::class)
class NativeUpdateTest {
    // Random keys exist only in this test process; never release/sign APKs.
    private val key: KeyPair = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
    private val trusted = UpdateIdentity(NativeUpdatePolicy.PACKAGE, 7L, "a".repeat(64), key.public)
    private fun payload(): JSONObject = JSONObject()
        .put("schemaVersion", 1)
        .put("packageName", NativeUpdatePolicy.PACKAGE)
        .put("versionCode", 8)
        .put("versionName", "2.2.3")
        .put("minSdk", 24)
        .put("sha256", "b".repeat(64))
        .put("signerSha256", trusted.signerSha256)
        .put("sizeBytes", 1234)
        .put("apkUrl", NativeUpdatePolicy.apkUrl("2.2.3", 8L))
        .put("releaseNotes", "Local signed fixture")
    private fun envelope(payload: JSONObject, signer: KeyPair = key,
                         prefix: String = NativeUpdatePolicy.SIGNING_PREFIX): ByteArray {
        val bytes = payload.toString().toByteArray(Charsets.UTF_8)
        val sig = Signature.getInstance("SHA256withRSA").run {
            initSign(signer.private)
            update(prefix.toByteArray(Charsets.UTF_8))
            update(bytes)
            sign()
        }
        return JSONObject().put("payloadB64", Base64.encodeToString(bytes, Base64.NO_WRAP))
            .put("signatureB64", Base64.encodeToString(sig, Base64.NO_WRAP))
            .toString().toByteArray(Charsets.UTF_8)
    }
    private fun parse(payload: JSONObject = payload(), highest: Long = 7L): NativeUpdateManifest? =
        NativeUpdatePolicy.parseSigned(envelope(payload), trusted, 34, highest)

    @Test fun onlyAuthenticNativeReleaseForCurrentPackageAdvancesVersion() {
        val accepted = requireNotNull(parse())
        assertEquals(8L, accepted.versionCode)
        assertEquals("2.2.3", accepted.versionName)
        assertEquals("Local signed fixture", accepted.releaseNotes)
        assertNull(parse(payload().put("packageName", "com.igseek.app")))
        assertNull(parse(payload().put("versionCode", 7)))
        assertNull(parse(payload().put("versionCode", 6)))
        assertNull(parse(payload().put("versionCode", 2_100_000_001)))
        assertNull(parse(payload().put("versionCode", "8")))
        assertNull(parse(payload().put("versionName", "../2.2.3")))
        assertNull(parse(payload().put("minSdk", 35)))
        assertNull(parse(payload().put("signerSha256", "c".repeat(64))))
        assertNull(parse(payload().put("sha256", "bad")))
        assertNull(parse(payload().put("sizeBytes", 0)))
        assertNull(parse(payload().put("sizeBytes", NativeUpdatePolicy.MAX_APK_BYTES + 1)))
        assertNull(parse(payload().put("apkUrl", "https://example.invalid/igseek.apk")))
        assertNull(parse(payload().put("apkUrl", NativeUpdatePolicy.apkUrl("2.2.3", 9L))))
        assertNull(parse(payload().put("schemaVersion", 2)))
        assertNull(parse(payload().put("unknown", true)))
        assertNull(parse(payload().put("releaseNotes", "x".repeat(1501))))
        assertNull(parse(highest = 9))
        assertNotNull(parse(highest = 8))
    }

    @Test fun manifestTamperingWrongSignerOrPrefixAndPlainJsonFailClosed() {
        val other = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
        fun verify(raw: ByteArray) = NativeUpdatePolicy.parseSigned(raw, trusted, 34)
        assertNull(verify(envelope(payload(), other)))
        assertNull(verify(envelope(payload(), prefix = "another signing protocol\n")))
        assertNull(verify(payload().toString().toByteArray()))
        val tampered = JSONObject(envelope(payload()).toString(Charsets.UTF_8))
        tampered.put("payloadB64", Base64.encodeToString(payload().put("versionCode", 10).toString().toByteArray(), Base64.NO_WRAP))
        assertNull(verify(tampered.toString().toByteArray()))
        val noncanonical = JSONObject(envelope(payload()).toString(Charsets.UTF_8))
        noncanonical.put("signatureB64", " " + noncanonical.getString("signatureB64"))
        assertNull(verify(noncanonical.toString().toByteArray()))
        assertNull(verify(ByteArray(NativeUpdatePolicy.MAX_METADATA_BYTES + 1)))
    }

    @Test fun restrictsEveryReleaseRedirectAndVersionedApkUrl() {
        val manifest = requireNotNull(parse())
        fun allow(url: String, m: NativeUpdateManifest? = null) =
            NativeUpdatePolicy.allowedDownloadUri(URI(url), m)
        assertTrue(allow(NativeUpdatePolicy.MANIFEST_URL))
        assertTrue(allow("https://github.com/${NativeUpdatePolicy.REPO}/releases/download/android-v2.2.3-8/android-update.json"))
        assertTrue(allow(manifest.apkUrl, manifest))
        assertTrue(allow("https://release-assets.githubusercontent.com/github-production-release-asset/a?token=fixture", manifest))
        assertTrue(allow("https://objects.githubusercontent.com/github-production-release-asset/a", manifest))
        assertFalse(allow(manifest.apkUrl))
        assertFalse(allow(NativeUpdatePolicy.MANIFEST_URL, manifest))
        assertFalse(allow("https://github.com/other/repo/releases/latest/download/android-update.json"))
        assertFalse(allow("https://github.com/${NativeUpdatePolicy.REPO}/releases/download/web-v2.2.3/android-update.json"))
        assertFalse(allow("http://release-assets.githubusercontent.com/a", manifest))
        assertFalse(allow("https://release-assets.githubusercontent.com.evil.invalid/a", manifest))
        assertFalse(allow("https://release-assets.githubusercontent.com@evil.invalid/a", manifest))
        assertFalse(allow("https://user@release-assets.githubusercontent.com/a", manifest))
        assertFalse(allow("https://release-assets.githubusercontent.com:8443/a", manifest))
        assertFalse(allow("https://release-assets.githubusercontent.com/a#ignored", manifest))
    }

    @Test fun boundedTransferRejectsWrongLengthAndTruncationAndComputesDigest() {
        val bytes = "bounded APK fixture".toByteArray()
        val out = ByteArrayOutputStream()
        assertEquals(NativeUpdatePolicy.sha256(bytes), NativeUpdateService.copyBounded(
            ByteArrayInputStream(bytes), out, bytes.size.toLong(), bytes.size.toLong()))
        assertArrayEquals(bytes, out.toByteArray())
        for ((limit, exact) in listOf(4L to 4L, 100L to (bytes.size + 1L), 100L to 1L)) {
            var rejected = false
            try {
                NativeUpdateService.copyBounded(ByteArrayInputStream(bytes), ByteArrayOutputStream(), limit, exact)
            } catch (_: IllegalArgumentException) { rejected = true }
            assertTrue("size/length mismatch must be rejected", rejected)
        }
    }

    @Test fun productionIdentityIsSeparateAndInstallerReceiverIsPrivate() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val pm = context.packageManager
        assertEquals("com.igseek.mobile", context.packageName)
        assertEquals(context.packageName, NativeUpdateService.identity(context)?.packageName)
        @Suppress("DEPRECATION")
        val info = pm.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        assertTrue(info.requestedPermissions.orEmpty().contains(Manifest.permission.REQUEST_INSTALL_PACKAGES))
        val receiver = pm.getReceiverInfo(ComponentName(context, NativeUpdateResultReceiver::class.java), 0)
        assertFalse(receiver.exported)
        val launcher = pm.getLaunchIntentForPackage(context.packageName)
        assertEquals(context.packageName, launcher?.component?.packageName)
        assertEquals(MainActivity::class.java.name, launcher?.component?.className)
        assertTrue(Build.VERSION.SDK_INT >= 24)
    }
}
