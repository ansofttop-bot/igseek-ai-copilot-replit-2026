package com.igseek.app

import android.Manifest
import android.accessibilityservice.AccessibilityService
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Rect
import android.text.InputType
import android.view.accessibility.AccessibilityNodeInfo as Node
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class PhoneAppTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun routineStatusCanBeRecordedButPrivatePanelsRemainSecure() {
        val secure = android.view.WindowManager.LayoutParams.FLAG_SECURE
        val notFocusable = android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        val notTouchModal = android.view.WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
        val routine = PhoneAppService.panelFlags(privateContent = false)
        val approval = PhoneAppService.panelFlags(privateContent = true)
        assertEquals(0, routine and secure)
        assertEquals(secure, approval and secure)
        assertEquals(notFocusable or notTouchModal, routine and (notFocusable or notTouchModal))
        assertEquals(routine or secure, approval)
    }

    @Test fun serviceIsProtectedAndDormant() {
        val pm = context.packageManager
        val match = pm.queryIntentServices(Intent(AccessibilityService.SERVICE_INTERFACE)
            .setPackage(context.packageName), PackageManager.GET_META_DATA).single()
        assertEquals(Manifest.permission.BIND_ACCESSIBILITY_SERVICE, match.serviceInfo.permission)
        assertEquals(PhoneAppService::class.java.name, match.serviceInfo.name)
        assertNotNull(match.serviceInfo.loadXmlMetaData(pm, AccessibilityService.SERVICE_META_DATA))
        assertNull(PhoneAppService.connected)
    }

    @Suppress("DEPRECATION")
    @Test fun screenIsPackageBoundAndWithholdsProtectedData() {
        val node = Node.obtain().apply {
            packageName = "example.notes"
            className = "android.widget.Button"
            text = "Search"
            isVisibleToUser = true
            isEnabled = true
            isClickable = true
            addAction(Node.ACTION_CLICK)
        }
        assertNull(PhoneScreen.read(node, "example.other"))
        val screen = PhoneScreen.read(node, "example.notes")!!.first
        assertEquals("Search", screen.rows.single().label)
        assertEquals(listOf("tap"), screen.rows.single().actions)
        node.text = "Delete"
        assertTrue(PhoneScreen.read(node, "example.notes")!!.first.rows.single().actions.isEmpty())
        node.isPassword = true
        assertNull(PhoneScreen.read(node, "example.notes"))
        assertTrue(PhoneScreen.sensitive(InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD, ""))
        assertTrue(PhoneScreen.sensitive(0, "Код подтверждения"))
        assertFalse(PhoneAppSession.canInspect("com.android.settings"))
        assertFalse(PhoneAppSession.canInspect("com.example.bank"))
        assertTrue(PhoneAppSession.canInspect("org.telegram.messenger"))
    }

    // Use real accessibility nodes from our own disposable test window. No settings changes,
    // third-party apps, private user data, account or model calls.
    @Test fun reviewAndExecuteOnAndroidWidgets() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val automation = instrumentation.uiAutomation
        val clicked = java.util.concurrent.CountDownLatch(1)
        ActivityScenario.launch<AssistOverlayActivity>(AssistOverlayActivity.intent(context)).use { scenario ->
            lateinit var editor: EditText
            scenario.onActivity { activity ->
                editor = EditText(activity).apply { hint = "Search"; setText("private draft") }
                val button = Button(activity).apply {
                    text = "Find"
                    setOnClickListener { clicked.countDown() }
                }
                activity.setContentView(LinearLayout(activity).apply {
                    orientation = LinearLayout.VERTICAL
                    addView(editor)
                    addView(button)
                })
            }
            fun act(op: String) {
                val deadline = android.os.SystemClock.elapsedRealtime() + 5000
                while (android.os.SystemClock.elapsedRealtime() < deadline) {
                    instrumentation.waitForIdleSync()
                    val root = automation.rootInActiveWindow
                    val screen = root?.let { PhoneScreen.read(it, context.packageName)?.first }
                    val id = screen?.rows?.indexOfFirst { op in it.actions &&
                        (op == "type" || it.label.equals("Find", true)) } ?: -1
                    if (screen != null && id >= 0) {
                        assertFalse(screen.json().toString().contains("private draft"))
                        val json = JSONObject().put("op", op).put("id", id)
                        if (op == "type") json.put("text", "oranges")
                        val action = requireNotNull(PhoneAction.parse(json, screen, "Find oranges"))
                        val next = requireNotNull(PhoneScreen.read(requireNotNull(root), context.packageName, id))
                        assertEquals(screen, next.first)
                        assertTrue(action.execute(requireNotNull(next.second)))
                        return
                    }
                    Thread.sleep(100)
                }
                fail("No matching widget for $op")
            }
            act("type")
            scenario.onActivity { assertEquals("oranges", editor.text.toString()) }
            act("tap")
            assertTrue(clicked.await(3, java.util.concurrent.TimeUnit.SECONDS))
        }
    }

    @Test fun launcherDoesNotConfuseToolPrefixWithTheDialer() {
        fun matches(request: String, label: String) =
            PhoneAppSession.matchesLabel(PhoneAppSession.appQuery(request), label)
        assertFalse(matches("IGseek Action: открыть заметки", "Action"))
        assertFalse(matches("На телефоне: открой Мой дневник", "Телефон"))
        assertFalse(matches("On my phone: launch Notes", "Phone"))
        assertFalse(matches("Open Notes on my phone", "Phone"))
        assertFalse(matches("Launch WhatsApp", "App"))
        assertTrue(matches("Открой «Телефон» и проверь вызовы", "Телефон"))
        assertTrue(matches("На телефоне: запусти Telegram", "Telegram"))
    }

    @Test fun resolvesAliasesAndAnyInstalledAppWithoutPicker() {
        val telegram = "Telegram" to ComponentName("org.telegram.messenger", "Launch")
        val whatsapp = "WhatsApp" to ComponentName("com.whatsapp", "Launch")
        val arbitrary = "MyTracker" to ComponentName("com.example.tracker", "Start")
        val telegramX = "Telegram X" to ComponentName("org.thunderdog.challegram", "Main")
        val apps = listOf(telegram, whatsapp, arbitrary, telegramX)
        assertEquals(listOf(telegram), PhoneAppSession.bestMatches("В тг открой любой чат", apps))
        assertEquals(listOf(telegram), PhoneAppSession.bestMatches("Открой телеграмм и найди WhatsApp", apps))
        assertEquals(listOf(arbitrary), PhoneAppSession.bestMatches("В MyTracker открой задачу", apps))
        assertEquals(listOf(telegramX), PhoneAppSession.bestMatches("Открой Telegram X", apps))
        assertTrue(PhoneAppSession.openOnly("Открой телеграмм", telegram.first, telegram.second.packageName))
        assertTrue(PhoneAppSession.openOnly("IGseek Action: Открой MyTracker", arbitrary.first, arbitrary.second.packageName))
        assertFalse(PhoneAppSession.openOnly("В тг открой любой чат", telegram.first, telegram.second.packageName))
        assertFalse(PhoneAppSession.openOnly("Открой Telegram и зайди в чат", telegram.first, telegram.second.packageName))
    }

    @Test fun ordinaryNavigationRunsWithoutConfirmation() {
        val row = PhoneRow("Чат Анна", "View", listOf("tap"), Rect(), "chat_cell", "0", null)
        assertFalse(PhoneAppSession.requiresConfirmation(PhoneAction("tap",0,""), row))
        assertFalse(PhoneAppSession.requiresConfirmation(PhoneAction("forward",0,""), row))
        assertFalse(PhoneAppSession.requiresConfirmation(PhoneAction("type",0,"поиск"), row))
        assertTrue(PhoneAppSession.requiresConfirmation(PhoneAction("tap",0,""), row.copy(label="Отправить")))
        assertTrue(PhoneAppSession.requiresConfirmation(PhoneAction("tap",0,""), row.copy(label="Send",viewId="app:id/send_button")))
    }

    @Test fun noArbitraryTextOrUnreviewedCommands() {
        val screen = PhoneScreen(10, listOf(PhoneRow("Search", "EditText", listOf("type"),
            Rect(0, 0, 120, 55), "search", "0", null)))
        fun read(raw: String) = PhoneAction.parse(JSONObject(raw), screen, "Find oranges")
        assertNotNull(read("""{"op":"type","id":0,"text":"oranges"}"""))
        assertNull(read("""{"op":"type","id":0,"text":"secret"}"""))
        assertNull(read("""{"op":"type","id":0,"text":"oranges","extra":true}"""))
        assertNull(read("""{"op":"tap","id":0}"""))
        assertNull(read("""{"op":"type","id":1,"text":"oranges"}"""))
        assertNull(read("""{"op":"intent","id":0}"""))
        assertNotEquals(screen, screen.copy(window = 11))
    }
}
