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
    private fun findWebView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) for (i in 0 until view.childCount) {
            findWebView(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    @Test fun followsWebThemeAndRestoresItAfterRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            for (mode in listOf("light", "dark")) {
                val loaded = CountDownLatch(1)
                scenario.onActivity { activity ->
                    val view = requireNotNull(findWebView(activity.window.decorView))
                    view.stopLoading()
                    view.webViewClient = object : android.webkit.WebViewClient() {
                        override fun onPageFinished(v: WebView, url: String) {
                            if (url.endsWith("/chrome-test")) {
                                v.evaluateJavascript("window.IGseekNativeBridge.setTheme('$mode')") {
                                    loaded.countDown()
                                }
                            }
                        }
                    }
                    view.loadDataWithBaseURL("https://igseekai.vercel.app/chrome-test",
                        "<!doctype html><body>IGseek</body>", "text/html", "utf-8", null)
                }
                assertTrue(loaded.await(15, TimeUnit.SECONDS))
                repeat(2) { pass ->
                    if (pass == 1) scenario.recreate()
                    scenario.onActivity { activity ->
                        val window = activity.window
                        val light = mode == "light"
                        val expected = Color.parseColor(if (light) "#F8F8FA" else "#09090B")
                        assertEquals(expected, window.statusBarColor)
                        assertEquals(expected, window.navigationBarColor)
                        val controller = WindowInsetsControllerCompat(window, window.decorView)
                        assertEquals(light, controller.isAppearanceLightStatusBars)
                        assertEquals(light, controller.isAppearanceLightNavigationBars)
                    }
                }
            }
        }
    }
}
