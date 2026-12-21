package com.igseek.app

import android.app.Activity
import android.app.Instrumentation
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.view.View
import android.view.ViewGroup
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
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class ArtifactSaverTest {
    private fun webView(v: View): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) webView(v.getChildAt(i))?.let { return it }
        return null
    }

    @Test fun chooserIsScopedAndAcknowledgesOnlyCommittedBytes() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
        val inst = InstrumentationRegistry.getInstrumentation()
        val resolver = inst.targetContext.contentResolver
        // Disposable, private pending row. Do not select or inspect user files.
        val doc = requireNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "igseek-test-${UUID.randomUUID()}.txt")
            put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }))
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
        try {
            inst.addMonitor(monitor)
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                fun evaluate(js: String): String {
                    val done = CountDownLatch(1)
                    val value = AtomicReference("")
                    scenario.onActivity { activity ->
                        requireNotNull(webView(activity.window.decorView)).evaluateJavascript(js) {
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
                val html = """
                    <!doctype html><meta charset=utf-8><title>save test</title><script>
                    window.replies={};window.childPort='pending';
                    if(window.IGseekSaveText)IGseekSaveText.addEventListener('message',e=>{
                        const r=JSON.parse(e.data);window.replies[r.id]=r.status;
                    });
                    window.addEventListener('message',e=>{if(e.origin==='https://other.invalid')window.childPort=e.data;});
                    </script><iframe src='https://other.invalid/child'></iframe>
                    <iframe id='same' src='/same'></iframe>
                """.trimIndent()
                scenario.onActivity { activity ->
                    val view = requireNotNull(webView(activity.window.decorView))
                    view.stopLoading()
                    view.webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
                            val body = when {
                                r.url.host == "other.invalid" -> "<script>parent.postMessage(typeof IGseekSaveText,'*')</script>"
                                r.url.path == "/same" -> """<script>
                                    window.ready=false;
                                    IGseekSaveText.postMessage(JSON.stringify({id:'subframe',name:'x.txt',text:'not allowed'}));
                                    window.ready=true;
                                </script>"""
                                else -> html
                            }
                            return WebResourceResponse("text/html", "utf-8", body.byteInputStream())
                        }
                    }
                    view.loadUrl("https://igseekai.vercel.app/__save_test")
                }

                awaitJs("window.IGseekSaveText && window.childPort==='undefined' && document.querySelector('#same')?.contentWindow.ready")
                fun send(id: String, name: String, text: String) {
                    val request = JSONObject().put("id", id).put("name", name).put("text", text).toString()
                    evaluate("IGseekSaveText.postMessage(${JSONObject.quote(request)})")
                }
                evaluate("IGseekSaveText.postMessage(JSON.stringify({id:'large',name:'x.txt',text:'a'.repeat(98305)}))")
                awaitJs("replies.large==='too-large'")
                assertEquals(0, launches.get())

                send("cancel", "../../run.sh", "Never store")
                awaitJs("replies.cancel==='cancelled'")
                assertEquals(1, launches.get())
                val intent = requireNotNull(launched.get())
                assertEquals("text/plain", intent.type)
                assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE))
                val suggestion = requireNotNull(intent.getStringExtra(Intent.EXTRA_TITLE))
                assertFalse(suggestion.contains('/'))
                assertTrue(suggestion.endsWith(".sh.txt"))
                assertEquals(0, resolver.openInputStream(doc)!!.use { it.readBytes().size })

                // A returned file:// URI is not a SAF choice. No success, no attempted write.
                result.set(Instrumentation.ActivityResult(Activity.RESULT_OK,
                    Intent().setData(Uri.parse("file:///nonexistent-synthetic-test.txt"))))
                send("invalid", "result.txt", "ignored")
                awaitJs("replies.invalid==='error'")

                result.set(Instrumentation.ActivityResult(Activity.RESULT_OK, Intent().setData(doc)))
                val body = "Ответ телефона 📱\n\uFEFFстрока\r\n"
                send("good", "result.txt", body)
                awaitJs("replies.good==='saved'")
                assertArrayEquals(body.toByteArray(Charsets.UTF_8), resolver.openInputStream(doc)!!.use { it.readBytes() })
                assertEquals(3, launches.get())
            }
        } finally {
            inst.removeMonitor(monitor)
            resolver.delete(doc, null, null)
        }
    }
}
