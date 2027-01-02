package com.igseek.app

import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.core.view.WindowInsetsControllerCompat
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class ChromeTest {
    // Exercise the branch build, never depend on the version currently in production.
    @Test fun rendersWorkspaceAndWaveInBothThemes() {
        val assets = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().context.assets
        org.junit.Assume.assumeTrue("Run the CI frontend packaging step first",
            assets.list("site")?.contains("index.html") == true)
        val index = assets.open("site/index.html").bufferedReader().use { it.readText() }
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            fun evaluate(js: String): String {
                val done = CountDownLatch(1)
                var result = ""
                scenario.onActivity { activity ->
                    val view = requireNotNull(findWebView(activity.window.decorView))
                    view.evaluateJavascript(js) { result = it.orEmpty(); done.countDown() }
                }
                check(done.await(10, TimeUnit.SECONDS))
                return result
            }
            fun waitFor(js: String) {
                repeat(100) {
                    if (evaluate("!!($js)") == "true") return
                    Thread.sleep(200)
                }
                fail("Timed out waiting for $js " + evaluate("[document.documentElement.className,navigator.userAgent,location.pathname,document.body?.innerText.slice(0,200),window.testError]"))
            }
            val bootstrap = """
                <script>
                window.testWorkspace = true;
                window.addEventListener('error', e => window.testError = e.message);
                for (const [k,v] of Object.entries({
                    clean_slate_v6:'1', lang:'en', theme:'dark', accent:'default', has_logged_in:'1',
                    local_user:JSON.stringify({uid:'fixture_remote_android',displayName:'Test',email:'test@example.invalid',token:'fixture_android_token'})
                })) localStorage.setItem('igseek:'+k, v);
                // The subscription hook correctly forces any local_* fallback UID to Free.
                // Use a fake remote-style ID for the intercepted, offline Pro UI fixture.
                // This is not a real signed-in account; all network requests below are intercepted.
                localStorage.setItem('igseek:sub_cache_v1:fixture_remote_android', JSON.stringify({
                    subscription:{plan:'pro',isPro:true,isUltra:false,status:'active',startedAt:new Date().toISOString(),
                        expiresAt:new Date(Date.now()+86400000).toISOString(),durationDays:30,daysLeft:1,lastKeyId:'fixture'},
                    cachedAt:Date.now()
                }));
                </script>
            """.trimIndent()
            val html = index.replace("<head>", "<head>$bootstrap")
            scenario.onActivity { activity ->
                val view = requireNotNull(findWebView(activity.window.decorView))
                view.stopLoading()
                view.webViewClient = object : android.webkit.WebViewClient() {
                    override fun shouldInterceptRequest(v: WebView, r: android.webkit.WebResourceRequest): android.webkit.WebResourceResponse {
                        val path = r.url.path.orEmpty().removePrefix("/")
                        val mime = when (path.substringAfterLast('.')) {
                            "js", "mjs" -> "text/javascript"
                            "css" -> "text/css"
                            "svg" -> "image/svg+xml"
                            "png" -> "image/png"
                            "woff2" -> "font/woff2"
                            else -> "application/octet-stream"
                        }
                        if (r.url.host == "igseekai.vercel.app" && !path.contains("..")) {
                            if (path == "app") return android.webkit.WebResourceResponse("text/html", "utf-8", html.byteInputStream())
                            if (path == "api/subscription") {
                                val subscription = org.json.JSONObject()
                                    .put("plan", "pro").put("isPro", true).put("isUltra", false)
                                    .put("status", "active").put("startedAt", java.time.Instant.now().toString())
                                    .put("expiresAt", java.time.Instant.now().plusSeconds(86400).toString())
                                    .put("daysLeft", 1).put("durationDays", 30).put("lastKeyId", "fixture")
                                return android.webkit.WebResourceResponse("application/json", "utf-8", 200, "OK",
                                    mapOf("Cache-Control" to "no-store"), subscription.toString().byteInputStream())
                            }
                            try {
                                return android.webkit.WebResourceResponse(mime, "utf-8", assets.open("site/$path"))
                            } catch (_: java.io.IOException) { }
                        }
                        return android.webkit.WebResourceResponse("application/json", "utf-8", 404, "Not Found",
                            emptyMap(), "{}".byteInputStream())
                    }
                }
                view.loadUrl("https://igseekai.vercel.app/app?workspaceTest=1")
            }
            // Check the Android message round trip without requesting permission or sending user data.
            waitFor("window.testWorkspace && window.IGseekDevice")
            evaluate("""
                window.IGseekDevice.addEventListener('message', e => {
                    const reply = JSON.parse(e.data);
                    if (reply.id === 'permission-test') window.bridgeStatus = reply.status;
                });
                window.IGseekDevice.postMessage(JSON.stringify({id:'permission-test',action:'permission'}));
            """.trimIndent())
            waitFor("['default','granted','denied'].includes(window.bridgeStatus)")
            // Keep the installed frontend running for the whole test. A second
            // navigation might be served by a service worker outside this test client.
            for (mode in listOf("light", "dark")) {
                if (mode == "dark") {
                    waitFor("document.querySelector('.ig-wave-page > .ig-wave-buttons > button:last-child')")
                    evaluate("document.querySelector('.ig-wave-page > .ig-wave-buttons > button:last-child').click()")
                    waitFor("!document.querySelector('.ig-wave-page')")
                }
                waitFor("window.testWorkspace && document.querySelector('[aria-label=Menu]')")
                evaluate("document.querySelector('[aria-label=Menu]').click()")
                waitFor("document.querySelector('.seek-drawer button.seek-config')")
                evaluate("document.querySelector('.seek-drawer button.seek-config').click()")
                val appearance = "[...document.querySelectorAll('.seek-settings button span')].find(e => e.textContent === 'Interface')"
                waitFor(appearance)
                evaluate("($appearance).click()")
                waitFor("document.querySelector('.apk-theme-preview.is-$mode')")
                evaluate("document.querySelector('.apk-theme-preview.is-$mode').click()")
                waitFor("document.documentElement.matches('.apk-shell.$mode') && document.querySelector('.apk-theme-preview.is-$mode.is-selected')")
                assertEquals("true", evaluate("document.querySelectorAll('.ig-switch').length >= 4 && [...document.querySelectorAll('.ig-switch')].every(e => e.offsetWidth === 46 && getComputedStyle(e,'::before').height === '26px')"))
                evaluate("document.querySelector('.apk-settings-close').click()")
                waitFor("!document.querySelector('.apk-settings-screen') && document.querySelector('.seek-wave')")
                evaluate("document.querySelector('.seek-settings [aria-label=Back]')?.click()")
                waitFor("!document.querySelector('.seek-settings') && document.querySelector('.seek-wave')")
                evaluate("document.querySelector('.seek-wave').click()")
                waitFor("document.querySelector('.ig-ux-waveform[data-mode=idle]') && document.querySelector('.ig-wave-primary')")
                assertEquals("28", evaluate("document.querySelectorAll('.ig-ux-waveform span').length"))
                assertEquals("true", evaluate("document.querySelector('.ig-wave-primary').getBoundingClientRect().right <= innerWidth + 1"))
                val light = mode == "light"
                if (!light) {
                    assertEquals("\"rgb(0, 0, 0)\"", evaluate("getComputedStyle(document.querySelector('.seek-root')).backgroundColor"))
                }
                // The default Wave action follows the neutral text color.
                val expected = if (light) "rgb(25, 27, 32)" else "rgb(247, 247, 247)"
                assertEquals("\"$expected\"", evaluate("getComputedStyle(document.querySelector('.ig-wave-primary')).backgroundColor"))
                scenario.onActivity { activity ->
                    val color = if (light) Color.parseColor("#F8F8FA") else Color.BLACK
                    assertEquals(color, activity.window.statusBarColor)
                    assertEquals(color, activity.window.navigationBarColor)
                }
                assertSystemBarsVisible(scenario, "Wave $mode")
            }
        }
    }

    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) {
            findWebView(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    @Test fun followsWebThemeAndRestoresItAfterRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            fun evaluate(js: String): String? {
                val done = CountDownLatch(1)
                var result: String? = null
                scenario.onActivity { activity ->
                    val view = requireNotNull(findWebView(activity.window.decorView))
                    view.evaluateJavascript(js) { result = it; done.countDown() }
                }
                return if (done.await(3, TimeUnit.SECONDS)) result else null
            }
            fun loadFixture(marker: String): java.util.concurrent.atomic.AtomicBoolean {
                val url = "https://igseek-theme-test.invalid/$marker"
                val served = java.util.concurrent.atomic.AtomicBoolean(false)
                val html = "<!doctype html><meta charset='utf-8'><body id='$marker'>IGseek</body>"
                scenario.onActivity { activity ->
                    val view = requireNotNull(findWebView(activity.window.decorView))
                    view.stopLoading()
                    // Use the same intercepted HTTP navigation as the workspace test.
                    // This origin has no production/service-worker cache. Supply HTML
                    // directly for this main-frame URL; deny any other resource load.
                    view.webViewClient = object : android.webkit.WebViewClient() {
                        override fun shouldInterceptRequest(v: WebView, r: android.webkit.WebResourceRequest): android.webkit.WebResourceResponse {
                            if (r.isForMainFrame && r.url.toString() == url) {
                                served.set(true)
                                return android.webkit.WebResourceResponse("text/html", "utf-8", 200, "OK",
                                    mapOf("Cache-Control" to "no-store"), html.byteInputStream())
                            }
                            return android.webkit.WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                                emptyMap<String, String>(), "".byteInputStream())
                        }
                    }
                    view.loadUrl(url)
                }
                return served
            }
            fun awaitBridge(marker: String, mode: String, setTheme: Boolean, served: java.util.concurrent.atomic.AtomicBoolean) {
                val changeTheme = if (setTheme) "bridge.setTheme('$mode');" else ""
                val script = """
                    (() => {
                        if (document.body?.id !== '$marker' || document.readyState !== 'complete') {
                            return 'page not ready: ' + JSON.stringify({
                                origin: location.origin, path: location.pathname, state: document.readyState,
                                marker: document.body?.id
                            });
                        }
                        const bridge = window.IGseekNativeBridge;
                        if (!bridge || bridge.getRuntime() !== 'apk') return 'bridge not ready';
                        $changeTheme
                        bridge.pageReady();
                        return bridge.getItem('igseek:theme');
                    })()
                """.trimIndent()
                val deadline = android.os.SystemClock.elapsedRealtime() + 30_000L
                var observed: String?
                do {
                    observed = evaluate(script)
                    if (served.get() && observed == "\"$mode\"") return
                    Thread.sleep(100)
                } while (android.os.SystemClock.elapsedRealtime() < deadline)
                fail("$marker: expected native bridge theme $mode, intercepted HTML=${served.get()}, got $observed")
            }
            fun assertWindowTheme(mode: String) {
                val expectedLight = mode == "light"
                val expectedColor = if (expectedLight) Color.parseColor("#F8F8FA") else Color.BLACK
                val deadline = android.os.SystemClock.elapsedRealtime() + 8_000L
                var observed = ""
                do {
                    var ok = false
                    scenario.onActivity { activity ->
                        val window = activity.window
                        val controller = WindowInsetsControllerCompat(window, window.decorView)
                        val status = window.statusBarColor
                        val navigation = window.navigationBarColor
                        val statusLight = controller.isAppearanceLightStatusBars
                        val navigationLight = controller.isAppearanceLightNavigationBars
                        observed = "status=$status navigation=$navigation lightStatus=$statusLight lightNav=$navigationLight"
                        ok = status == expectedColor && navigation == expectedColor &&
                            statusLight == expectedLight && navigationLight == expectedLight
                    }
                    if (ok) return
                    Thread.sleep(100)
                } while (android.os.SystemClock.elapsedRealtime() < deadline)
                fail("Expected $mode window, got $observed")
            }
            for (mode in listOf("light", "dark")) {
                awaitBridge("apply-$mode", mode, setTheme = true, served = loadFixture("apply-$mode"))
                assertWindowTheme(mode)
                assertSystemBarsVisible(scenario, "Theme $mode before recreation")

                scenario.recreate()
                // Load a read-only fixture on the new WebView. Do not write a second time.
                awaitBridge("restore-$mode", mode, setTheme = false, served = loadFixture("restore-$mode"))
                assertWindowTheme(mode)
                assertSystemBarsVisible(scenario, "Theme $mode after recreation")
            }
        }
    }
}
