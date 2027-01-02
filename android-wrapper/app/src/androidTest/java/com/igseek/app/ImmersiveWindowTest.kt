package com.igseek.app

import android.content.res.Configuration
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.WebView
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.roundToInt

/** Wait for actual system bar visibility and confirm the content respects both edges. */
internal fun assertSystemBarsVisible(scenario: ActivityScenario<MainActivity>, stage: String) {
    var observed = "unattached window"
    val deadline = SystemClock.elapsedRealtime() + 8_000L
    do {
        var ok = false
        scenario.onActivity { activity ->
            val window = activity.window
            val decor = window.decorView
            val controller = WindowInsetsControllerCompat(window, decor)
            if (!activity.hasWindowFocus()) { observed = "window not focused"; return@onActivity }
            val (status, navigation) = if (Build.VERSION.SDK_INT >= 30) {
                val insets = decor.rootWindowInsets ?: return@onActivity
                Pair(insets.isVisible(WindowInsets.Type.statusBars()), insets.isVisible(WindowInsets.Type.navigationBars()))
            } else {
                // Android < 11 does not report authoritative type visibility. Check the platform requests instead.
                @Suppress("DEPRECATION") val flags = decor.systemUiVisibility
                @Suppress("DEPRECATION") Pair(flags and View.SYSTEM_UI_FLAG_FULLSCREEN == 0,
                    flags and View.SYSTEM_UI_FLAG_HIDE_NAVIGATION == 0)
            }
            val swipe = controller.systemBarsBehavior == WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            observed = "status=$status, navigation=$navigation, transientSwipe=$swipe"
            val boundsOk = if (Build.VERSION.SDK_INT >= 30) {
                val bars = (decor.rootWindowInsets ?: return@onActivity).getInsets(WindowInsets.Type.systemBars())
                val root = activity.findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
                root != null && root.paddingTop >= bars.top && root.paddingBottom >= bars.bottom &&
                    root.paddingLeft >= bars.left && root.paddingRight >= bars.right
            } else true
            observed += ", padded=$boundsOk"
            ok = status && navigation && !swipe && boundsOk
        }
        if (ok) return
        SystemClock.sleep(100)
    } while (SystemClock.elapsedRealtime() < deadline)
    fail("$stage: expected visible system bars and safe content bounds; $observed")
}

@RunWith(AndroidJUnit4::class)
class SystemBarsWindowTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()

    @Test fun showsBothBarsOnLaunchReturnAndRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            assertSystemBarsVisible(scenario, "launch")
            scenario.moveToState(Lifecycle.State.CREATED)
            scenario.moveToState(Lifecycle.State.RESUMED)
            assertSystemBarsVisible(scenario, "resume")
            scenario.recreate()
            assertSystemBarsVisible(scenario, "recreate")
        }
    }

    private fun findWebView(v: View): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) findWebView(v.getChildAt(i))?.let { return it }
        return null
    }

    private fun js(scenario: ActivityScenario<MainActivity>, script: String): String {
        val done = CountDownLatch(1)
        var result = ""
        scenario.onActivity { a -> requireNotNull(findWebView(a.window.decorView)).evaluateJavascript(script) {
            result = it.orEmpty(); done.countDown()
        } }
        assertTrue("WebView evaluation timed out", done.await(5, TimeUnit.SECONDS))
        return result
    }

    private fun awaitState(stage: String, ready: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 8_000L
        do { if (ready()) return; SystemClock.sleep(100) } while (SystemClock.elapsedRealtime() < deadline)
        fail(stage)
    }

    /**
     * Optional device smoke: run connectedDebugAndroidTest with
     * -Pandroid.testInstrumentationRunnerArguments.igseekImeSmoke=true on an unlocked
     * test device with a soft keyboard enabled and system prompts dismissed.
     * The fixture has no external resources and does not send its draft.
     */
    @SdkSuppress(minSdkVersion = 30)
    @Test fun composerRemainsAboveImeAndBackReturnsToWebView() {
        assumeTrue("This smoke requires an explicitly configured keyboard/device",
            InstrumentationRegistry.getArguments().getString("igseekImeSmoke") == "true")
        val context = instrumentation.targetContext
        val config = context.resources.configuration
        assumeTrue("This emulator/device must have a software keyboard enabled",
            config.keyboard == Configuration.KEYBOARD_NOKEYS || config.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_YES ||
            Settings.Secure.getInt(context.contentResolver, "show_ime_with_hard_keyboard", 0) != 0)
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            assertSystemBarsVisible(scenario, "before editing")
            val point = IntArray(2)
            scenario.onActivity { a ->
                val view = requireNotNull(findWebView(a.window.decorView))
                view.stopLoading()
                view.loadDataWithBaseURL("https://example.invalid/fixture", """<!doctype html>
                    <meta name="viewport" content="width=device-width,initial-scale=1">
                    <style>*{box-sizing:border-box;margin:0}textarea{position:fixed;inset:0;width:100%;height:100%;font-size:20px}</style>
                    <textarea id="field" aria-label="Test input"></textarea>""", "text/html", "UTF-8", null)
            }
            awaitState("Local composer fixture or splash not ready") {
                var ready = false
                scenario.onActivity { a ->
                    val w = requireNotNull(findWebView(a.window.decorView))
                    val bounds = Rect()
                    if (!w.getGlobalVisibleRect(bounds) || bounds.isEmpty) return@onActivity
                    point[0] = bounds.centerX(); point[1] = bounds.centerY()
                    // Wait for the launch overlay, not a specific number of sibling views.
                    val parent = w.parent as? ViewGroup ?: return@onActivity
                    ready = ((parent.indexOfChild(w) + 1) until parent.childCount).none { i ->
                        val sibling = parent.getChildAt(i)
                        val covered = Rect()
                        sibling.isClickable && sibling.isShown && sibling.alpha > 0f &&
                            sibling.getGlobalVisibleRect(covered) && covered.contains(point[0], point[1])
                    }
                }
                ready && js(scenario, "Boolean(document.getElementById('field'))") == "true"
            }
            val down = SystemClock.uptimeMillis()
            for (action in intArrayOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
                val ev = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, point[0].toFloat(), point[1].toFloat(), 0)
                ev.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
                try { instrumentation.sendPointerSync(ev) } finally { ev.recycle() }
            }
            awaitState("IME not visible or WebView ends too far from the top of the keyboard") {
                var fits = false
                scenario.onActivity { a ->
                    val w = requireNotNull(findWebView(a.window.decorView))
                    val insets = a.window.decorView.rootWindowInsets ?: return@onActivity
                    val ime = WindowInsets.Type.ime()
                    val imeHeight = insets.getInsets(ime).bottom
                    val protectedBottom = insets.getInsets(ime or WindowInsets.Type.displayCutout() or WindowInsets.Type.systemBars()).bottom
                    val expectedBottom = a.windowManager.currentWindowMetrics.bounds.bottom - protectedBottom
                    val tolerance = (8f * a.resources.displayMetrics.density).roundToInt()
                    w.getLocationOnScreen(point)
                    fits = insets.isVisible(ime) && imeHeight > 0 && w.height > 0 &&
                        abs(point[1] + w.height - expectedBottom) <= tolerance
                }
                fits
            }
            instrumentation.sendStringSync("hello")
            awaitState("Text did not reach the composer") {
                js(scenario, "document.getElementById('field').value") == "\"hello\""
            }
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
            awaitState("Back must dismiss the keyboard, not exit the chat") {
                var closed = false
                scenario.onActivity { a -> closed = a.window.decorView.rootWindowInsets?.isVisible(WindowInsets.Type.ime()) == false }
                closed
            }
            assertSystemBarsVisible(scenario, "after Back dismisses IME")
            assertEquals("\"hello\"", js(scenario, "document.getElementById('field').value"))
        }
    }
}
