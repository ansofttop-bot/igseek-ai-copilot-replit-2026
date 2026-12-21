package com.igseek.app

import android.app.Activity
import android.app.Instrumentation
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@RunWith(AndroidJUnit4::class)
class ZipExportTest {
    private fun sampleZip(name: String = "test.txt"): ByteArray = ByteArrayOutputStream().use { output ->
        ZipOutputStream(output).use { zip ->
            zip.putNextEntry(ZipEntry(name))
            zip.write("Первая строка 📦\n".toByteArray())
            zip.closeEntry()
        }
        output.toByteArray()
    }

    @Test fun validatesTheZipContainerWithoutExtracting() {
        val zip = sampleZip()
        assertTrue(ArchiveZip.validContainer(zip))
        assertFalse(ArchiveZip.validContainer(zip.copyOf(zip.size - 1)))
        assertFalse(ArchiveZip.validContainer(zip + byteArrayOf(1)))
        assertFalse(ArchiveZip.validContainer(sampleZip("../escaped.txt")))
        assertFalse(ArchiveZip.validContainer(sampleZip("/absolute.txt")))
        assertFalse(ArchiveZip.validName("../../note.zip"))
        assertTrue(ArchiveZip.validName("Архив.zip"))
    }

    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) findWebView(view.getChildAt(i))?.let { return it }
        return null
    }

    @Test fun aScopedWebRequestCanOnlyWriteTheChosenDocumentAfterNativeConsent() {
        // Test a materialized, disposable fixture only. No user file or directory is opened.
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
        val inst = InstrumentationRegistry.getInstrumentation()
        val context = inst.targetContext
        val resolver = context.contentResolver
        val doc = requireNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "igseek-zip-test-${UUID.randomUUID()}.zip")
            put(MediaStore.MediaColumns.MIME_TYPE, "application/zip")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }))
        val original = byteArrayOf(17, 18, 19, 20)
        // Inserting a pending MediaStore row does not create its file until first writing it.
        requireNotNull(resolver.openOutputStream(doc, "wt")).use { it.write(original) }
        fun readDocument() = requireNotNull(resolver.openInputStream(doc)).use { it.readBytes() }

        val result = AtomicReference(Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null))
        val launches = AtomicInteger()
        val launched = AtomicReference<Intent>()
        val monitor = object : Instrumentation.ActivityMonitor() {
            override fun onStartActivity(intent: Intent?): Instrumentation.ActivityResult? {
                if (intent?.action != Intent.ACTION_CREATE_DOCUMENT) return null
                launches.incrementAndGet()
                launched.set(Intent(intent))
                return result.get()
            }
        }
        val html = """
            <!doctype html><meta charset="utf-8"><script>
            window.replies={};window.childPort='pending';
            if(window.IGseekSaveZip) IGseekSaveZip.addEventListener('message', e => {
                const r=JSON.parse(e.data);window.replies[r.id]=r.status;
            });
            window.addEventListener('message', e => {
                if (e.origin === 'https://other.invalid') window.childPort=e.data;
            });
            </script><body><iframe src="https://other.invalid/child"></iframe>
            <iframe id="same" src="/same"></iframe></body>
        """.trimIndent()

        try {
            inst.addMonitor(monitor)
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                fun evaluate(js: String): String {
                    val done = CountDownLatch(1)
                    val value = AtomicReference("")
                    scenario.onActivity { activity ->
                        requireNotNull(findWebView(activity.window.decorView)).evaluateJavascript(js) {
                            value.set(it.orEmpty()); done.countDown()
                        }
                    }
                    assertTrue(done.await(10, TimeUnit.SECONDS))
                    return value.get()
                }
                fun awaitJs(js: String) {
                    repeat(100) {
                        if (evaluate("!!($js)") == "true") return
                        Thread.sleep(100)
                    }
                    fail("Timed out: $js")
                }
                fun clickNative(text: String) {
                    repeat(100) {
                        val buttons = inst.uiAutomation.rootInActiveWindow?.findAccessibilityNodeInfosByText(text).orEmpty()
                        val button = buttons.firstOrNull { it.isClickable && it.text?.toString()?.equals(text, ignoreCase = true) == true }
                        if (button?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) return
                        Thread.sleep(100)
                    }
                    fail("Missing native button: $text")
                }
                scenario.onActivity { activity ->
                    val view = requireNotNull(findWebView(activity.window.decorView))
                    view.stopLoading()
                    view.webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
                            val body = when {
                                r.url.host == "other.invalid" -> "<script>parent.postMessage(typeof IGseekSaveZip,'*')</script>"
                                r.url.path == "/same" -> """<script>
                                    window.ready=false;
                                    IGseekSaveZip.postMessage(JSON.stringify({id:'subframe',action:'start',filename:'x.zip',size:22}));
                                    window.ready=true;
                                </script>"""
                                else -> html
                            }
                            return WebResourceResponse("text/html", "utf-8", body.byteInputStream())
                        }
                    }
                    view.loadUrl("https://igseekai.vercel.app/__zip_save_test")
                }

                awaitJs("window.IGseekSaveZip && window.childPort==='undefined' && document.querySelector('#same')?.contentWindow.ready")
                fun send(id: String, data: ByteArray, expected: String) {
                    fun post(value: JSONObject) {
                        evaluate("IGseekSaveZip.postMessage(${JSONObject.quote(value.toString())})")
                    }
                    post(JSONObject().put("action", "start").put("id", id).put("filename", "fixture.zip").put("size", data.size))
                    awaitJs("replies['$id']==='ready'")
                    var i = 0
                    while (i < data.size) {
                        val next = minOf(data.size, i + ArchiveZip.CHUNK_BYTES)
                        val part = Base64.encodeToString(data.copyOfRange(i, next), Base64.NO_WRAP)
                        post(JSONObject().put("action", "chunk").put("id", id).put("offset", i).put("data", part))
                        i = next
                    }
                    awaitJs("replies['$id']==='$expected'")
                }
                val choose = context.getString(R.string.zip_export_choose)
                val zip = sampleZip()
                send("wrong-file", ByteArray(31), "invalid")
                assertEquals(0, launches.get())
                send("cancel-dialog", zip, "awaiting-user")
                clickNative(context.getString(android.R.string.cancel))
                awaitJs("replies['cancel-dialog']==='cancelled'")
                assertEquals(0, launches.get())
                assertArrayEquals(original, readDocument())

                send("cancel-picker", zip, "awaiting-user")
                clickNative(choose)
                awaitJs("replies['cancel-picker']==='cancelled'")
                assertEquals(1, launches.get())
                assertArrayEquals(original, readDocument())
                val intent = requireNotNull(launched.get())
                assertEquals("application/zip", intent.type)
                assertEquals("fixture.zip", intent.getStringExtra(Intent.EXTRA_TITLE))
                assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE))

                result.set(Instrumentation.ActivityResult(Activity.RESULT_OK,
                    Intent().setData(Uri.parse("file:///nonexistent-test-only.zip")).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)))
                send("reject-uri", zip, "awaiting-user")
                clickNative(choose)
                awaitJs("replies['reject-uri']==='error'")
                assertArrayEquals(original, readDocument())

                result.set(Instrumentation.ActivityResult(Activity.RESULT_OK,
                    Intent().setData(doc).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)))
                send("write", zip, "awaiting-user")
                assertArrayEquals(original, readDocument())
                clickNative(choose)
                awaitJs("replies.write==='saved'")
                assertArrayEquals(zip, readDocument())
                assertEquals(3, launches.get())
            }
        } finally {
            inst.removeMonitor(monitor)
            resolver.delete(doc, null, null)
        }
    }
}
