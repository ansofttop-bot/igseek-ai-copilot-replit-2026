package com.igseek.app

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.service.voice.VoiceInteractionService
import android.view.View
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class AssistTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext

    @Test fun resolvesAssistantSeparatelyFromLauncherAndDeclaresProtectedServices() {
        val pm = context.packageManager
        val assist = pm.queryIntentActivities(Intent(Intent.ACTION_ASSIST).setPackage(context.packageName), PackageManager.MATCH_DEFAULT_ONLY)
        assertTrue(assist.any { it.activityInfo.name == AssistOverlayActivity::class.java.name })
        assertFalse(assist.any { it.activityInfo.name == MainActivity::class.java.name })
        val voice = pm.queryIntentServices(Intent(VoiceInteractionService.SERVICE_INTERFACE).setPackage(context.packageName), PackageManager.GET_META_DATA)
        val info = voice.single { it.serviceInfo.name == IGseekVoiceService::class.java.name }.serviceInfo
        assertEquals(Manifest.permission.BIND_VOICE_INTERACTION, info.permission)
        assertNotNull(info.loadXmlMetaData(pm, VoiceInteractionService.SERVICE_META_DATA))
        val session = pm.getServiceInfo(ComponentName(context, IGseekVoiceSessionService::class.java), 0)
        assertEquals(Manifest.permission.BIND_VOICE_INTERACTION, session.permission)
        val launcher = pm.getLaunchIntentForPackage(context.packageName)
        assertEquals(MainActivity::class.java.name, launcher?.component?.className)
    }

    @Test fun legacyAssistOpensNativeSheetWithNoWebView() {
        ActivityScenario.launch<AssistOverlayActivity>(AssistOverlayActivity.intent(context)).use { scenario ->
            scenario.onActivity { activity ->
                val root = activity.window.decorView
                fun containsWebView(v: View): Boolean = v is WebView ||
                    (v is android.view.ViewGroup && (0 until v.childCount).any { containsWebView(v.getChildAt(it)) })
                assertFalse(containsWebView(root))
                fun containsEdit(v: View): Boolean = v is android.widget.EditText ||
                    (v is android.view.ViewGroup && (0 until v.childCount).any { containsEdit(v.getChildAt(it)) })
                assertTrue(containsEdit(root))
            }
        }
    }

    @Test fun aTextRequestDoesNotShareScreenAndScreenshotRequiresReview() {
        instrumentation.runOnMainSync {
            val panel = AssistPanel(context, {}, {}, {}, true)
            val sent = mutableListOf<Pair<String, Boolean>>()
            panel.onSubmitForTest = { text, image -> sent.add(text to image) }
            val bitmap = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }
            panel.offerScreen(bitmap)
            panel.input.setText("test")
            panel.confirmScreen.performClick() // prefetched pixels alone are not authorization
            assertTrue(sent.isEmpty())
            panel.screenButton.performClick()
            panel.sendButton.performClick() // text submit never carries the screenshot
            assertEquals(listOf("test" to false), sent)
            panel.screenButton.performClick()
            panel.confirmScreen.performClick()
            assertEquals(listOf("test" to false, "test" to true), sent)
            panel.suspend()
            panel.confirmScreen.performClick()
            assertEquals(2, sent.size)
            panel.close()
            assertFalse(bitmap.isRecycled) // the framework owns the input
            bitmap.recycle()
        }
    }

    @Test fun noScreenshotIsInventedWhenAndroidDisallowsIt() {
        instrumentation.runOnMainSync {
            val panel = AssistPanel(context, {}, {}, {}, true)
            var submitted = false
            panel.onSubmitForTest = { _, _ -> submitted = true }
            panel.offerScreen(null)
            panel.screenButton.performClick()
            panel.confirmScreen.performClick()
            assertFalse(submitted)
            assertTrue(panel.status.text.isNotBlank())
            panel.close()
        }
    }

    @Test fun streamingRequiresCompletionAndDoesNotInterpretImagesOrToolEventsAsText() {
        val stream = "event: delta\ndata: \"A\"\n\nevent: artifact\ndata: {\"text\":\"not a reply\"}\n\nevent: delta\ndata: {\"text\":\"B\"}\n\nevent: done\ndata: 1\n\n"
        val updates = mutableListOf<String>()
        assertEquals("AB", AssistQuickClient.readAnswer(stream.byteInputStream(), { false }) { updates.add(it) })
        assertEquals(listOf("A", "AB"), updates)
        assertTrue(runCatching { AssistQuickClient.readAnswer("event: delta\ndata: \"partial\"\n\n".byteInputStream(), { false }, {}) }.isFailure)
        assertTrue(runCatching { AssistQuickClient.readAnswer(stream.byteInputStream(), { true }, {}) }.isFailure)
    }
}
